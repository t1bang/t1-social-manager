// Ends this browser's session.
import {route, send} from '../../lib/http.mjs';
import {endSession, sessionCookie} from '../../lib/auth.mjs';
export default route(async ({req, res, db}) => {
  await endSession(db, req);
  res.setHeader('Set-Cookie', sessionCookie('', 0));
  return send(res, 200, {signedIn: false});
}, {methods: ['POST'], admin: false});
