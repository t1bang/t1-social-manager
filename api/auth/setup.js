// First-time setup: creates the one owner account. Only works while no account exists, and only on the
// .vercel.app address, which Vercel already limits to members of the T1 team.
import {route, send, behindVercelSignIn, clientIp} from '../../lib/http.mjs';
import {checkNewCredentials, createAdmin, createSession, sessionCookie} from '../../lib/auth.mjs';
export default route(async ({req, res, db, body}) => {
  if (!behindVercelSignIn(req.headers)) return send(res, 403, {error: 'Set up the owner account from t1-social-manager.vercel.app.'});
  const problem = checkNewCredentials(body.username, body.password);
  if (problem) return send(res, 400, {error: problem});
  const admin = await createAdmin(db, body.username, body.password);
  if (!admin) return send(res, 409, {error: 'The owner account already exists. Sign in instead.'});
  const token = await createSession(db, admin.id, req.headers['user-agent']);
  res.setHeader('Set-Cookie', sessionCookie(token));
  console.log('owner account created from', clientIp(req));
  return send(res, 201, {signedIn: true, username: admin.username});
}, {methods: ['POST'], admin: false});
