// Tells the page whether the owner is signed in, and whether first-time setup is needed and allowed here.
import {getDb, isDbMissing} from '../../lib/db.mjs';
import {adminCount, adminFromRequest} from '../../lib/auth.mjs';
import {behindVercelSignIn, send} from '../../lib/http.mjs';
export default async function handler(req, res) {
  try {
    const db = await getDb();
    const admin = await adminFromRequest(db, req);
    const setupNeeded = (await adminCount(db)) === 0;
    return send(res, 200, {database: true, signedIn: !!admin, username: admin?.username || null, setupNeeded, setupAllowedHere: setupNeeded && behindVercelSignIn(req.headers)});
  } catch (e) {
    if (isDbMissing(e)) return send(res, 200, {database: false, signedIn: false, setupNeeded: false, error: e.message});
    console.error(e);
    return send(res, 500, {error: 'Something went wrong on the server.'});
  }
}
