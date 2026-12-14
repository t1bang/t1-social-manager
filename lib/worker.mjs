// Publishes approved posts when they are due. Runs from /api/cron (Vercel cron and the GitHub Actions
// timer). Safe to run often and in parallel: each post is claimed with a single atomic UPDATE, and a post
// is never sent twice. When we can't tell whether Meta posted something (timeout, lost connection),
// the post becomes "needs_check" for the owner instead of being retried.
import {decryptToken} from './secrets.mjs';
import {MetaError, containerStatus, createInstagramContainer, liveSwitch, publishFacebook, publishInstagramContainer} from './meta.mjs';

export const MAX_ATTEMPTS = 3;
const STALE_MINUTES = 10;
const PROCESSING_LIMIT_MINUTES = 60;

async function log(db, postId, step, ok, extra = {}) {
  await db.query('INSERT INTO publish_attempts (post_id, step, ok, external_id, error) VALUES ($1, $2, $3, $4, $5)',
    [postId, step, ok, extra.externalId || null, extra.error ? String(extra.error).slice(0, 1000) : null]);
}

async function accountFor(db, post, env) {
  const [a] = await db.query('SELECT a.* FROM brand_accounts ba JOIN social_accounts a ON a.id = ba.account_id WHERE ba.brand_id = $1 AND ba.platform = $2', [post.brand_id, post.platform]);
  if (!a) throw new MetaError(`No ${post.platform} account is connected for this brand.`);
  return {account: a, token: decryptToken(a.token_enc, env)};
}

// Meta refused (nothing posted): try again later, up to MAX_ATTEMPTS, then mark failed.
async function retryLater(db, post, error, now, {keepProcessing = false} = {}) {
  const giveUp = post.attempts >= MAX_ATTEMPTS;
  const next = new Date(now.getTime() + 5 * 60000 * post.attempts);
  await db.query(`UPDATE posts SET status = $2, next_attempt_at = $3, last_error = $4, locked_at = NULL, updated_at = now() WHERE id = $1`,
    [post.id, giveUp ? 'failed' : (keepProcessing ? 'processing' : 'approved'), giveUp ? null : next.toISOString(), String(error.message || error).slice(0, 1000)]);
  return giveUp ? 'failed' : 'retrying';
}

async function needsCheck(db, post, error) {
  await db.query(`UPDATE posts SET status = 'needs_check', last_error = $2, locked_at = NULL, updated_at = now() WHERE id = $1`,
    [post.id, 'Not sure whether this went out (' + String(error.message || error).slice(0, 300) + '). Check the account, then confirm.']);
  return 'needs_check';
}

async function markPublished(db, post, externalId) {
  // Keeps the note when Instagram refused the collaborators/tags, so the owner sees it on the published post.
  await db.query(`UPDATE posts SET status = 'published', external_id = $2, published_at = now(), locked_at = NULL, updated_at = now(),
    last_error = CASE WHEN last_error LIKE 'Posted without collaborators%' THEN last_error ELSE NULL END WHERE id = $1`, [post.id, externalId]);
  return 'published';
}

// Instagram: publish a finished container. Claims the post first so two runs can't both publish it.
async function finishInstagram(db, post, account, token, f, now) {
  const [claimed] = await db.query(`UPDATE posts SET status = 'publishing', locked_at = now(), updated_at = now() WHERE id = $1 AND status = 'processing' RETURNING id`, [post.id]);
  if (!claimed) return 'skipped';
  try {
    const r = await publishInstagramContainer(post.container_id, account, token, f);
    await log(db, post.id, 'instagram_publish', true, {externalId: r.id});
    return markPublished(db, post, r.id);
  } catch (e) {
    await log(db, post.id, 'instagram_publish', false, {error: e.message});
    if (e instanceof MetaError) {
      const [p] = await db.query('UPDATE posts SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts', [post.id]);
      return retryLater(db, {...post, attempts: p.attempts}, e, now, {keepProcessing: true});
    }
    return needsCheck(db, post, e);
  }
}

async function checkProcessing(db, post, f, env, now) {
  let account, token;
  try { ({account, token} = await accountFor(db, post, env)); }
  catch (e) { return retryLater(db, post, e, now, {keepProcessing: true}); }
  let status;
  try { status = await containerStatus(post.container_id, token, f); }
  catch (e) { await log(db, post.id, 'instagram_status', false, {error: e.message}); return 'processing'; }
  if (status === 'FINISHED') return finishInstagram(db, post, account, token, f, now);
  if (status === 'ERROR' || status === 'EXPIRED') {
    await log(db, post.id, 'instagram_status', false, {error: status});
    await db.query(`UPDATE posts SET status = 'failed', container_id = NULL, last_error = $2, updated_at = now() WHERE id = $1`,
      [post.id, status === 'ERROR' ? 'Instagram could not process this media. Check the file (Reels: MP4/MOV, 3–90 seconds, 9:16).' : 'Instagram\'s upload expired before it was published.']);
    return 'failed';
  }
  if (now - new Date(post.updated_at) > PROCESSING_LIMIT_MINUTES * 60000) {
    await db.query(`UPDATE posts SET status = 'failed', container_id = NULL, last_error = 'Instagram was still processing the video after an hour.', updated_at = now() WHERE id = $1`, [post.id]);
    return 'failed';
  }
  return 'processing';
}

async function publishDue(db, post, f, env, now) {
  let account, token;
  try { ({account, token} = await accountFor(db, post, env)); }
  catch (e) { await log(db, post.id, 'account', false, {error: e.message}); return retryLater(db, post, e, now); }
  if (post.platform === 'facebook') {
    try {
      const r = await publishFacebook(post, account, token, f);
      await log(db, post.id, 'facebook_publish', true, {externalId: r.id});
      return markPublished(db, post, r.id);
    } catch (e) {
      await log(db, post.id, 'facebook_publish', false, {error: e.message});
      return e instanceof MetaError ? retryLater(db, post, e, now) : needsCheck(db, post, e);
    }
  }
  // Instagram: creating a container never posts anything, so any failure here is safe to retry.
  try {
    let c;
    try { c = await createInstagramContainer(post, account, token, f); }
    catch (e) {
      // A wrong or private username can make Instagram refuse the collaborators or tags. Post anyway,
      // without them, and say so on the post.
      if (!(e instanceof MetaError) || !(post.people || []).some(p => p.instagram)) throw e;
      await log(db, post.id, 'instagram_container', false, {error: 'With collaborators/tags: ' + e.message});
      c = await createInstagramContainer(post, account, token, f, {withPeople: false});
      await db.query(`UPDATE posts SET last_error = $2 WHERE id = $1`, [post.id, 'Posted without collaborators/tags: Instagram refused them (' + String(e.message).slice(0, 200) + '). Check the usernames.']);
    }
    await log(db, post.id, 'instagram_container', true, {externalId: c.containerId, error: c.track ? `music: ${c.track}` : null});
    await db.query(`UPDATE posts SET status = 'processing', container_id = $2, locked_at = NULL, updated_at = now() WHERE id = $1`, [post.id, c.containerId]);
    const fresh = {...post, status: 'processing', container_id: c.containerId, updated_at: now};
    if (!c.video) return checkProcessing(db, fresh, f, env, now);
    return 'processing';
  } catch (e) {
    await log(db, post.id, 'instagram_container', false, {error: e.message});
    return retryLater(db, post, e, now);
  }
}

export async function runWorker(db, {now = new Date(), env = process.env, fetch: f = fetch, limit = 10} = {}) {
  const summary = {live: liveSwitch(env), published: 0, processing: 0, retrying: 0, failed: 0, needs_check: 0, skipped: 0, due: 0, stale: 0};
  const [{n}] = await db.query(`SELECT count(*)::int AS n FROM posts WHERE status = 'approved' AND scheduled_at <= $1`, [now.toISOString()]);
  summary.due = n;
  if (!summary.live) return summary;

  // A run that died mid-publish: we can't know if Meta posted it.
  const stale = await db.query(`UPDATE posts SET status = 'needs_check', last_error = 'The publisher stopped mid-post. Check the account, then confirm.', locked_at = NULL, updated_at = now()
    WHERE status = 'publishing' AND locked_at < $1 RETURNING id`, [new Date(now.getTime() - STALE_MINUTES * 60000).toISOString()]);
  summary.stale = stale.length;
  summary.needs_check += stale.length;

  const count = r => { summary[r] = (summary[r] || 0) + 1; };
  for (const post of await db.query(`SELECT * FROM posts WHERE status = 'processing' AND container_id IS NOT NULL AND (next_attempt_at IS NULL OR next_attempt_at <= $1) ORDER BY scheduled_at LIMIT $2`, [now.toISOString(), limit])) {
    count(await checkProcessing(db, post, f, env, now));
  }
  const claimed = await db.query(`UPDATE posts SET status = 'publishing', locked_at = now(), attempts = attempts + 1, updated_at = now()
    WHERE id IN (
      SELECT p.id FROM posts p
      WHERE p.status = 'approved' AND p.scheduled_at <= $1 AND (p.next_attempt_at IS NULL OR p.next_attempt_at <= $1)
        AND EXISTS (SELECT 1 FROM brand_accounts ba WHERE ba.brand_id = p.brand_id AND ba.platform = p.platform)
      ORDER BY p.scheduled_at LIMIT $2 FOR UPDATE SKIP LOCKED)
    RETURNING *`, [now.toISOString(), limit]);
  for (const post of claimed) count(await publishDue(db, post, f, env, now));
  return summary;
}
