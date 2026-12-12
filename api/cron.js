// Publishes approved posts that are due. Called by Vercel cron and the GitHub Actions timer with
// "Authorization: Bearer <CRON_SECRET>", or by the signed-in owner pressing "Run publisher now".
import crypto from 'node:crypto';
import {getDb, isDbMissing} from '../lib/db.mjs';
import {adminFromRequest} from '../lib/auth.mjs';
import {sameSiteJson, send} from '../lib/http.mjs';
import {runWorker} from '../lib/worker.mjs';
function cronAuthorized(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const want = Buffer.from(`Bearer ${secret}`), got = Buffer.from(String(req.headers.authorization || ''));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
export default async function handler(req, res) {
  try {
    if (!['GET', 'POST'].includes(req.method)) return send(res, 405, {error: 'Method not allowed.'});
    const db = await getDb();
    let ok = cronAuthorized(req);
    if (!ok && req.method === 'POST' && !sameSiteJson(req)) ok = !!(await adminFromRequest(db, req));
    if (!ok) return send(res, 401, {error: 'Not authorized.'});
    return send(res, 200, await runWorker(db));
  } catch (e) {
    if (isDbMissing(e)) return send(res, 503, {error: e.message});
    console.error(e);
    return send(res, 500, {error: 'Publisher error.'});
  }
}
