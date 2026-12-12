// Shared request handling for the API routes: method checks, JSON bodies, same-site checks,
// admin sign-in and friendly errors when the database is not connected yet.
import {getDb, isDbMissing} from './db.mjs';
import {adminFromRequest} from './auth.mjs';

export function send(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(body);
}

export function hostsOf(headers = {}) {
  return [headers['x-forwarded-host'], headers.host].filter(Boolean).map(h => String(h).split(',')[0].trim().split(':')[0].toLowerCase());
}

// The .vercel.app addresses sit behind Vercel's own sign-in (team members only); custom domains do not.
export function behindVercelSignIn(headers = {}) {
  const hosts = hostsOf(headers);
  return hosts.length > 0 && hosts.every(h => h.endsWith('.vercel.app'));
}

export function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
}

// Blocks cross-site form posts: changes must be JSON and, when the browser says where it came from, from this site.
export function sameSiteJson(req) {
  if (!/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) return 'Send JSON.';
  const origin = req.headers.origin;
  if (origin) {
    let host = '';
    try { host = new URL(origin).hostname.toLowerCase(); } catch { return 'Bad origin.'; }
    if (!hostsOf(req.headers).includes(host)) return 'Cross-site request blocked.';
  }
  return null;
}

export function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch { return {}; }
}

// Wraps a route. options.methods: allowed methods. options.admin (default true): requires a signed-in admin.
export function route(fn, {methods = ['GET'], admin = true} = {}) {
  return async (req, res) => {
    try {
      if (!methods.includes(req.method)) { res.setHeader('Allow', methods.join(', ')); return send(res, 405, {error: 'Method not allowed.'}); }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const bad = sameSiteJson(req);
        if (bad) return send(res, 400, {error: bad});
      }
      const db = await getDb();
      let who = null;
      if (admin) {
        who = await adminFromRequest(db, req);
        if (!who) return send(res, 401, {error: 'Sign in first.'});
      }
      return await fn({req, res, db, admin: who, body: body(req)});
    } catch (e) {
      if (isDbMissing(e)) return send(res, 503, {error: e.message, code: 'DB_MISSING'});
      console.error(e);
      return send(res, 500, {error: 'Something went wrong on the server.'});
    }
  };
}
