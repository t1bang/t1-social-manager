// Owner sign-in: scrypt password hashes, random session tokens (only their SHA-256 is stored),
// and a login rate limit. No password or token is ever logged or returned.
import crypto from 'node:crypto';

const SCRYPT = {N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024};
export const SESSION_COOKIE = 't1s';
export const SESSION_DAYS = 30;
export const MIN_PASSWORD = 12;

const scrypt = (pw, salt, len, opts) => new Promise((ok, fail) => crypto.scrypt(pw, salt, len, opts, (e, k) => e ? fail(e) : ok(k)));

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(password).normalize('NFKC'), salt, 32, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password, stored) {
  const [kind, N, r, p, salt, key] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !key) return false;
  const want = Buffer.from(key, 'base64');
  const got = await scrypt(String(password).normalize('NFKC'), Buffer.from(salt, 'base64'), want.length, {N: +N, r: +r, p: +p, maxmem: SCRYPT.maxmem});
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

export const sha256 = t => crypto.createHash('sha256').update(String(t)).digest('hex');

export function checkNewCredentials(username, password) {
  const u = String(username || '').trim();
  if (!/^[A-Za-z0-9._-]{3,40}$/.test(u)) return 'Pick a username of 3 to 40 letters, numbers, dots, dashes or underscores.';
  if (String(password || '').length < MIN_PASSWORD) return `Use a password of at least ${MIN_PASSWORD} characters.`;
  if (String(password).length > 200) return 'That password is too long.';
  return null;
}

export async function adminCount(db) {
  return Number((await db.query('SELECT count(*)::int AS n FROM admins'))[0].n);
}

export async function createAdmin(db, username, password) {
  const hash = await hashPassword(password);
  const rows = await db.query('INSERT INTO admins (username, password_hash) SELECT $1, $2 WHERE NOT EXISTS (SELECT 1 FROM admins) RETURNING id, username', [String(username).trim(), hash]);
  return rows[0] || null;
}

export async function createSession(db, adminId, userAgent = '') {
  const token = crypto.randomBytes(32).toString('base64url');
  await db.query(`INSERT INTO sessions (token_hash, admin_id, expires_at, user_agent) VALUES ($1, $2, now() + interval '${SESSION_DAYS} days', $3)`, [sha256(token), adminId, String(userAgent).slice(0, 200)]);
  return token;
}

export function readCookie(req, name) {
  const m = String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : '';
}

export function sessionCookie(token, maxAgeSeconds = SESSION_DAYS * 86400) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export async function adminFromRequest(db, req) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token || token.length > 100) return null;
  const rows = await db.query('SELECT a.id, a.username FROM sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = $1 AND s.expires_at > now()', [sha256(token)]);
  return rows[0] || null;
}

export async function endSession(db, req) {
  const token = readCookie(req, SESSION_COOKIE);
  if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]);
}

// 5 failed tries per address, or 30 overall, in 15 minutes locks sign-in for the rest of that window.
export async function loginBlocked(db, ip) {
  const [r] = await db.query(`SELECT count(*) FILTER (WHERE ip = $1)::int AS mine, count(*)::int AS everyone FROM login_attempts WHERE NOT ok AND at > now() - interval '15 minutes'`, [ip]);
  return r.mine >= 5 || r.everyone >= 30;
}

export async function recordLogin(db, ip, ok) {
  await db.query('INSERT INTO login_attempts (ip, ok) VALUES ($1, $2)', [ip, ok]);
  await db.query(`DELETE FROM login_attempts WHERE at < now() - interval '1 day'`);
}
