// The post queue: saving drafts, owner approval, edits and listing.
// Status flow: draft -> approved -> publishing -> (processing ->) published,
// with failed / needs_check / canceled on the side. Only approved posts are ever published.
import {sha256} from './auth.mjs';
import {centralToUtc} from './schedule.mjs';
import {checkPost, isVideoUrl} from './meta.mjs';

const PLATFORM = {facebook: 'Facebook', instagram: 'Instagram'};
const EDITABLE = ['draft', 'approved', 'failed'];

export async function brandId(db, nameOrId) {
  const [b] = await db.query('SELECT id FROM brands WHERE id = $1 OR lower(name) = lower($1)', [String(nameOrId || '')]);
  return b?.id || null;
}

const mediaType = (url, given) => given === 'video' || given === 'image' ? given : (url ? (isVideoUrl(url) ? 'video' : 'image') : null);

// A carousel is 2 or more picture links. One link is an ordinary picture or video post.
const urlList = list => (Array.isArray(list) ? list : []).map(u => String(u || '').trim()).filter(Boolean);
function media(single, list, given) {
  const urls = urlList(list);
  if (urls.length > 1) return {media_url: urls[0], media_urls: urls, media_type: 'carousel'};
  const url = urls[0] || String(single || '').trim();
  return {media_url: url, media_urls: [], media_type: mediaType(url, given)};
}

// People on a post: [{name, instagram, facebookPageId, collaborator}]. Instagram usernames are checked
// so a typo can't break the post; Facebook Page IDs are numbers.
export function cleanPeople(list) {
  return (Array.isArray(list) ? list : []).slice(0, 10).map(p => ({
    name: String(p?.name || '').trim().slice(0, 100),
    instagram: String(p?.instagram || '').trim().replace(/^@/, '').toLowerCase(),
    facebookPageId: String(p?.facebookPageId || '').trim(),
    collaborator: p?.collaborator !== false
  })).filter(p => p.name || p.instagram).map(p => ({...p,
    instagram: /^[a-z0-9._]{1,30}$/.test(p.instagram) ? p.instagram : '',
    facebookPageId: /^\d{5,25}$/.test(p.facebookPageId) ? p.facebookPageId : ''}));
}

export function dedupeKey(r) {
  const parts = [r.brand_id, r.platform, new Date(r.scheduled_at).toISOString(), r.caption, r.media_url, r.source?.category || ''];
  if (r.media_urls?.length) parts.push(r.media_urls.join(' '));
  return sha256(parts.join('\n'));
}

// Saves a planner draft ({brand, platforms, posts}) as one queue row per post per platform, all as drafts.
// Saving the same draft twice adds nothing the second time.
export async function createPosts(db, draft) {
  const brand = await brandId(db, draft.brand);
  if (!brand) return {error: 'Unknown brand.'};
  const platforms = (draft.platforms || []).map(p => String(p).toLowerCase()).filter(p => PLATFORM[p]);
  if (!platforms.length) return {error: 'Choose Facebook or Instagram.'};
  const posts = Array.isArray(draft.posts) ? draft.posts : [];
  if (!posts.length) return {error: 'No posts to save.'};
  if (posts.length * platforms.length > 500) return {error: 'Save at most 500 posts at a time.'};
  const rows = [];
  for (const p of posts) {
    const at = centralToUtc(String(p.date || ''), String(p.time || ''));
    if (isNaN(at)) return {error: `"${p.category || 'A post'}" has no valid date and time.`};
    const source = {category: String(p.category || '').slice(0, 200), group: p.group || null,
      song: p.song?.work ? {work: String(p.song.work).slice(0, 200), name: String(p.song.name || '').slice(0, 200), year: p.song.year || null} : null,
      entrants: Array.isArray(p.entrants) ? p.entrants.length : undefined, idea: p.ideaId || undefined};
    for (const platform of platforms) {
      const r = {brand_id: brand, platform, caption: String(p.caption || ''), ...media(p.mediaUrl, p.mediaUrls, p.mediaType),
        contains_family: !!p.containsFamily, scheduled_at: at.toISOString(), source, people: cleanPeople(p.people)};
      r.dedupe_key = dedupeKey(r);
      rows.push(r);
    }
  }
  // refresh: a post already in the queue with the same brand, platform and category is updated (and goes
  // back to draft for approval) instead of being added again. Used for the Winner Spotlight list.
  let updated = 0;
  const insert = [];
  for (const r of rows) {
    if (draft.refresh && r.source.category) {
      const [old] = await db.query(`SELECT id FROM posts WHERE brand_id = $1 AND platform = $2 AND source->>'category' = $3 AND status IN ('draft', 'approved', 'failed') ORDER BY created_at LIMIT 1`,
        [r.brand_id, r.platform, r.source.category]);
      if (old) {
        await db.query(`UPDATE posts SET caption = $2, media_url = $3, media_urls = $4::jsonb, media_type = $5, scheduled_at = $6, source = $7::jsonb, people = $8::jsonb,
          dedupe_key = $9, status = 'draft', approved_at = NULL, attempts = 0, next_attempt_at = NULL, last_error = NULL, updated_at = now() WHERE id = $1`,
          [old.id, r.caption, r.media_url, JSON.stringify(r.media_urls), r.media_type, r.scheduled_at, JSON.stringify(r.source), JSON.stringify(r.people), r.dedupe_key]);
        updated++;
        continue;
      }
    }
    insert.push(r);
  }
  const created = insert.length ? await db.query(`INSERT INTO posts (brand_id, platform, caption, media_url, media_urls, media_type, contains_family, scheduled_at, source, people, dedupe_key)
    SELECT brand_id, platform, caption, media_url, media_urls, media_type, contains_family, scheduled_at, source, people, dedupe_key
    FROM jsonb_to_recordset($1::jsonb) AS x(brand_id text, platform text, caption text, media_url text, media_urls jsonb, media_type text, contains_family boolean, scheduled_at timestamptz, source jsonb, people jsonb, dedupe_key text)
    ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`, [JSON.stringify(insert)]) : [];
  return {created: created.length, updated, skipped: insert.length - created.length};
}

export async function listPosts(db, {brand, status, from, to, limit = 300} = {}) {
  const where = [], params = [];
  if (brand) { params.push(brand); where.push(`p.brand_id = $${params.length}`); }
  if (status) { params.push(String(status).split(',')); where.push(`p.status = ANY($${params.length})`); }
  if (from) { params.push(from); where.push(`p.scheduled_at >= $${params.length}`); }
  if (to) { params.push(to); where.push(`p.scheduled_at < $${params.length}`); }
  params.push(Math.min(Number(limit) || 300, 1000));
  return db.query(`SELECT p.id, p.brand_id, b.name AS brand, p.platform, p.caption, p.media_url, p.media_urls, p.people, p.media_type, p.contains_family, p.scheduled_at,
      p.status, p.source, p.approved_at, p.attempts, p.next_attempt_at, p.external_id, p.published_at, p.last_error, p.updated_at,
      EXISTS (SELECT 1 FROM brand_accounts ba WHERE ba.brand_id = p.brand_id AND ba.platform = p.platform) AS account_ready
    FROM posts p JOIN brands b ON b.id = p.brand_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.scheduled_at, p.platform LIMIT $${params.length}`, params);
}

async function getPost(db, id) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id))) return null;
  const [p] = await db.query('SELECT * FROM posts WHERE id = $1', [id]);
  return p || null;
}

// Extra rules for posts made from a library asset: privacy, rights and per-platform allow lists.
async function assetProblems(db, post) {
  if (!post.media_asset_id) return [];
  const [a] = await db.query('SELECT privacy_class, rights_status, platform_allowlist FROM media_assets WHERE id = $1', [post.media_asset_id]);
  if (!a) return ['The linked media is missing from the library.'];
  const out = [];
  if (a.privacy_class === 'private') out.push('That media is marked private.');
  if (a.privacy_class === 'family' && post.platform === 'instagram') out.push('Family content never goes on Instagram.');
  if (a.rights_status === 'not_allowed') out.push('We do not have the rights to post that media.');
  if (a.platform_allowlist?.length && !a.platform_allowlist.includes(post.platform)) out.push(`That media is not cleared for ${PLATFORM[post.platform]}.`);
  return out;
}

export function approvalProblems(post, now = new Date()) {
  return checkPost({category: post.source?.category || 'post', caption: post.caption, mediaUrl: post.media_url, mediaUrls: post.media_urls, mediaType: post.media_type,
    containsFamily: post.contains_family, scheduledAt: post.scheduled_at, song: post.source?.song}, [PLATFORM[post.platform]], now);
}

// action: edit | approve | unapprove | cancel | retry | confirm_published | confirm_not_published
export async function updatePost(db, id, action, fields = {}, now = new Date()) {
  const post = await getPost(db, id);
  if (!post) return {status: 404, error: 'Post not found.'};
  const is = (...s) => s.includes(post.status);
  const done = async (sql, params) => ({status: 200, post: (await db.query(sql + ' RETURNING id, status', [id, ...params]))[0] || null});
  switch (action) {
    case 'edit': {
      if (!is(...EDITABLE)) return {status: 409, error: `A ${post.status} post can't be edited.`};
      const next = {...post};
      if ('caption' in fields) next.caption = String(fields.caption);
      if ('mediaUrls' in fields || 'mediaUrl' in fields) Object.assign(next, media(fields.mediaUrl, fields.mediaUrls, fields.mediaType));
      if ('containsFamily' in fields) next.contains_family = !!fields.containsFamily;
      if ('people' in fields) next.people = cleanPeople(fields.people);
      if (fields.date && fields.time) {
        const at = centralToUtc(fields.date, fields.time);
        if (isNaN(at)) return {status: 400, error: 'Date or time is not valid.'};
        next.scheduled_at = at;
      }
      const key = dedupeKey(next);
      try {
        const r = await done(`UPDATE posts SET caption = $2, media_url = $3, media_type = $4, contains_family = $5, scheduled_at = $6, dedupe_key = $7,
          media_urls = $9::jsonb, people = $10::jsonb, status = 'draft', approved_at = NULL, attempts = 0, next_attempt_at = NULL, last_error = NULL, updated_at = now() WHERE id = $1 AND status = ANY($8)`,
          [next.caption, next.media_url, next.media_type, next.contains_family, new Date(next.scheduled_at).toISOString(), key, EDITABLE, JSON.stringify(next.media_urls || []), JSON.stringify(next.people || [])]);
        return r.post ? r : {status: 409, error: 'The post changed while you were editing. Reload.'};
      } catch (e) {
        if (/dedupe_key|duplicate key/i.test(e.message)) return {status: 409, error: 'An identical post is already in the queue.'};
        throw e;
      }
    }
    case 'approve': {
      if (!is('draft')) return {status: 409, error: `Only drafts can be approved; this one is ${post.status}.`};
      const check = approvalProblems(post, now);
      const problems = [...check.problems, ...await assetProblems(db, post)];
      if (problems.length) return {status: 422, error: problems.join(' '), problems};
      return done(`UPDATE posts SET status = 'approved', approved_at = now(), updated_at = now() WHERE id = $1 AND status = 'draft'`, []);
    }
    case 'unapprove':
      if (!is('approved')) return {status: 409, error: 'Only approved posts can go back to draft.'};
      return done(`UPDATE posts SET status = 'draft', approved_at = NULL, updated_at = now() WHERE id = $1 AND status = 'approved'`, []);
    case 'cancel':
      if (!is('draft', 'approved', 'failed')) return {status: 409, error: `A ${post.status} post can't be canceled.`};
      return done(`UPDATE posts SET status = 'canceled', updated_at = now() WHERE id = $1 AND status IN ('draft', 'approved', 'failed')`, []);
    case 'retry':
      if (!is('failed')) return {status: 409, error: 'Only failed posts can be retried.'};
      return done(`UPDATE posts SET status = 'draft', attempts = 0, next_attempt_at = NULL, container_id = NULL, updated_at = now() WHERE id = $1 AND status = 'failed'`, []);
    case 'confirm_published':
      if (!is('needs_check')) return {status: 409, error: 'Only posts marked "needs check" can be confirmed.'};
      return done(`UPDATE posts SET status = 'published', published_at = COALESCE(published_at, now()), last_error = NULL, updated_at = now() WHERE id = $1 AND status = 'needs_check'`, []);
    case 'confirm_not_published':
      if (!is('needs_check')) return {status: 409, error: 'Only posts marked "needs check" can be confirmed.'};
      return done(`UPDATE posts SET status = 'failed', container_id = NULL, updated_at = now() WHERE id = $1 AND status = 'needs_check'`, []);
    default:
      return {status: 400, error: 'Unknown action.'};
  }
}
