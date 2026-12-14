// Ideas board: rough ideas sorted into lists (e.g. "POP STAR rollout"), each with an optional brand,
// target platforms and a date (its own, or "same day as" another idea). An idea with a date, a brand and
// Facebook/Instagram among its platforms can be sent to the post queue as drafts for approval.
import {createPosts} from './queue.mjs';

export const IDEA_PLATFORMS = ['facebook', 'instagram', 'tiktok', 'youtube', 'x', 'threads'];
export const QUEUE_PLATFORMS = ['facebook', 'instagram']; // the ones the publisher can post to today
const LABEL = {facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', x: 'X', threads: 'Threads'};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = v => UUID.test(String(v || ''));

const SELECT = `SELECT i.id, i.title, i.notes, i.list_name, i.brand_id, i.kind, i.platforms, i.same_day_as, i.caption, i.tags, i.media_urls, i.status, i.sort_order, i.created_at, i.updated_at,
    to_char(i.due_date, 'YYYY-MM-DD') AS due_date, to_char(i.due_time, 'HH24:MI') AS due_time,
    to_char(COALESCE(i.due_date, l.due_date), 'YYYY-MM-DD') AS effective_date,
    to_char(CASE WHEN i.due_date IS NOT NULL THEN i.due_time ELSE COALESCE(i.due_time, l.due_time) END, 'HH24:MI') AS effective_time,
    l.title AS same_day_title
  FROM ideas i LEFT JOIN ideas l ON l.id = i.same_day_as`;

export async function listIdeas(db) {
  const ideas = await db.query(`${SELECT} ORDER BY (i.list_name = ''), lower(i.list_name), i.sort_order, i.created_at`);
  const lists = [...new Set(ideas.map(i => i.list_name).filter(Boolean))];
  return {ideas, lists};
}

export async function getIdea(db, id) {
  if (!isUuid(id)) return null;
  return (await db.query(`${SELECT} WHERE i.id = $1`, [id]))[0] || null;
}

// Checks and normalizes the editable fields. Returns {fields} or {error}.
async function clean(db, input, id = null) {
  const f = {};
  const str = (v, max) => String(v ?? '').trim().slice(0, max);
  if ('title' in input) { f.title = str(input.title, 200); if (!f.title) return {error: 'Give the idea a title.'}; }
  if ('notes' in input) f.notes = str(input.notes, 5000);
  if ('listName' in input) f.list_name = str(input.listName, 80);
  if ('caption' in input) f.caption = String(input.caption ?? '').slice(0, 5000);
  if ('tags' in input) f.tags = str(input.tags, 500);
  if ('kind' in input) { if (!['post', 'task'].includes(input.kind)) return {error: 'Kind must be post or task.'}; f.kind = input.kind; }
  if ('brandId' in input) {
    f.brand_id = input.brandId ? String(input.brandId) : null;
    if (f.brand_id && !(await db.query('SELECT 1 FROM brands WHERE id = $1', [f.brand_id])).length) return {error: 'Unknown brand.'};
  }
  if ('platforms' in input) {
    const p = [...new Set((Array.isArray(input.platforms) ? input.platforms : []).map(x => String(x).toLowerCase()))];
    if (p.some(x => !IDEA_PLATFORMS.includes(x))) return {error: 'Unknown platform.'};
    f.platforms = p;
  }
  if ('dueDate' in input) {
    f.due_date = input.dueDate ? String(input.dueDate) : null;
    if (f.due_date && !/^\d{4}-\d{2}-\d{2}$/.test(f.due_date)) return {error: 'Date must look like 2027-01-15.'};
  }
  if ('dueTime' in input) {
    f.due_time = input.dueTime ? String(input.dueTime) : null;
    if (f.due_time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(f.due_time)) return {error: 'Time must look like 18:00.'};
  }
  if ('sameDayAs' in input) {
    f.same_day_as = input.sameDayAs ? String(input.sameDayAs) : null;
    if (f.same_day_as) {
      if (!isUuid(f.same_day_as) || f.same_day_as === id) return {error: 'Pick another idea for "same day as".'};
      const [target] = await db.query('SELECT same_day_as FROM ideas WHERE id = $1', [f.same_day_as]);
      if (!target) return {error: 'That idea no longer exists.'};
      if (target.same_day_as) return {error: 'That idea already follows another idea\'s date. Link to the one with the date instead.'};
      if (id && (await db.query('SELECT 1 FROM ideas WHERE same_day_as = $1 LIMIT 1', [id])).length) return {error: 'Other ideas follow this one\'s date, so it needs a date of its own.'};
    }
  }
  if ('mediaUrls' in input) {
    const urls = (Array.isArray(input.mediaUrls) ? input.mediaUrls : String(input.mediaUrls || '').split(/\s+/)).map(u => String(u).trim()).filter(Boolean);
    if (urls.length > 10) return {error: 'At most 10 picture or video links.'};
    if (urls.some(u => !/^https:\/\/\S+$/.test(u))) return {error: 'Picture and video links must start with https://'};
    f.media_urls = JSON.stringify(urls);
  }
  if ('status' in input) {
    if (!['idea', 'done', 'dropped'].includes(input.status)) return {error: 'Status can be set to idea, done or dropped.'};
    f.status = input.status;
  }
  if ('sortOrder' in input) f.sort_order = Math.max(0, Math.min(100000, Number(input.sortOrder) || 0));
  return {fields: f};
}

export async function createIdea(db, input) {
  if (!String(input.title || '').trim()) return {status: 400, error: 'Give the idea a title.'};
  const c = await clean(db, input);
  if (c.error) return {status: 400, error: c.error};
  const keys = Object.keys(c.fields);
  const [row] = await db.query(`INSERT INTO ideas (${keys.join(', ')}) VALUES (${keys.map((k, i) => k === 'media_urls' ? `$${i + 1}::jsonb` : `$${i + 1}`).join(', ')}) RETURNING id`, keys.map(k => c.fields[k]));
  return {status: 201, idea: await getIdea(db, row.id)};
}

export async function updateIdea(db, id, input) {
  const idea = await getIdea(db, id);
  if (!idea) return {status: 404, error: 'Idea not found.'};
  const c = await clean(db, input, id);
  if (c.error) return {status: 400, error: c.error};
  const keys = Object.keys(c.fields);
  if (!keys.length) return {status: 200, idea};
  await db.query(`UPDATE ideas SET ${keys.map((k, i) => `${k} = $${i + 2}${k === 'media_urls' ? '::jsonb' : ''}`).join(', ')}, updated_at = now() WHERE id = $1`, [id, ...keys.map(k => c.fields[k])]);
  return {status: 200, idea: await getIdea(db, id)};
}

export async function deleteIdea(db, id) {
  if (!isUuid(id)) return {status: 404, error: 'Idea not found.'};
  const r = await db.query('DELETE FROM ideas WHERE id = $1 RETURNING id', [id]);
  return r.length ? {status: 200, deleted: true} : {status: 404, error: 'Idea not found.'};
}

// Turns an idea into draft posts (Facebook/Instagram) in the queue. Other platforms are listed as manual for now.
export async function sendToQueue(db, id) {
  const idea = await getIdea(db, id);
  if (!idea) return {status: 404, error: 'Idea not found.'};
  if (idea.kind !== 'post') return {status: 400, error: 'This idea is a task, not a post.'};
  if (!idea.brand_id) return {status: 400, error: 'Pick a brand first.'};
  if (!idea.effective_date) return {status: 400, error: idea.same_day_as ? `"${idea.same_day_title}" needs a date first.` : 'Pick a date first.'};
  const queuePlatforms = idea.platforms.filter(p => QUEUE_PLATFORMS.includes(p));
  const manual = idea.platforms.filter(p => !QUEUE_PLATFORMS.includes(p)).map(p => LABEL[p]);
  if (!queuePlatforms.length) return {status: 400, error: `The app can only post to Facebook and Instagram so far. ${manual.length ? `Post to ${manual.join(', ')} by hand.` : 'Tick Facebook or Instagram.'}`};
  const [brand] = await db.query('SELECT name FROM brands WHERE id = $1', [idea.brand_id]);
  const urls = Array.isArray(idea.media_urls) ? idea.media_urls : [];
  const caption = idea.caption || '';
  const r = await createPosts(db, {brand: brand.name, platforms: queuePlatforms, posts: [{
    category: idea.title, group: idea.list_name || null, caption, ideaId: idea.id,
    date: idea.effective_date, time: idea.effective_time || '18:00',
    ...(urls.length > 1 ? {mediaUrls: urls} : {mediaUrl: urls[0] || ''})
  }]});
  if (r.error) return {status: 400, error: r.error};
  await db.query(`UPDATE ideas SET status = 'queued', updated_at = now() WHERE id = $1`, [idea.id]);
  return {status: 200, created: r.created, skipped: r.skipped, manual, idea: await getIdea(db, id)};
}
