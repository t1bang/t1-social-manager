// Sends Tone to Facebook to sign in and approve the IMA Page and Instagram account. Needs META_APP_ID set in Vercel.
import {loginUrl, newState, page, redirectUri} from '../../lib/connect.mjs';
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!process.env.META_APP_ID || !process.env.META_APP_SECRET) {
    res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(page('Connect Meta', `<h1>Connect Meta</h1><p>Add <code>META_APP_ID</code> and <code>META_APP_SECRET</code> from your Meta app to this project's Environment Variables in Vercel, redeploy, then press Connect Meta again.</p><p>Redirect address to add in the Meta app: <code>${redirectUri(req)}</code></p>`));
  }
  const state = newState();
  res.setHeader('Set-Cookie', `meta_state=${state}; Path=/api/meta; HttpOnly; Secure; SameSite=Lax; Max-Age=600`);
  res.writeHead(302, {Location: loginUrl(process.env.META_APP_ID, redirectUri(req), state)});
  res.end();
}
