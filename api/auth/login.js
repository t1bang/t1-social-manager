// Owner sign-in with a rate limit on failed attempts.
import {route, send, clientIp} from '../../lib/http.mjs';
import {createSession, loginBlocked, recordLogin, sessionCookie, verifyPassword} from '../../lib/auth.mjs';
export default route(async ({req, res, db, body}) => {
  const ip = clientIp(req);
  if (await loginBlocked(db, ip)) return send(res, 429, {error: 'Too many failed sign-ins. Wait 15 minutes and try again.'});
  const [admin] = await db.query('SELECT id, username, password_hash FROM admins WHERE lower(username) = lower($1)', [String(body.username || '').trim()]);
  const ok = admin ? await verifyPassword(body.password || '', admin.password_hash) : (await verifyPassword('x', 'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='), false);
  await recordLogin(db, ip, ok);
  if (!ok) return send(res, 401, {error: 'Wrong username or password.'});
  const token = await createSession(db, admin.id, req.headers['user-agent']);
  res.setHeader('Set-Cookie', sessionCookie(token));
  return send(res, 200, {signedIn: true, username: admin.username});
}, {methods: ['POST'], admin: false});
