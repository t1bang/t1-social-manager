// Sends the signed-in owner to Facebook to approve the brand Pages and Instagram accounts.
import {route, send} from '../../lib/http.mjs';
import {loginUrl, newState, page, redirectUri} from '../../lib/connect.mjs';
export default route(async ({req, res}) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!process.env.META_APP_ID || !process.env.META_APP_SECRET) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(page('Connect Meta', `<h1>Connect Meta</h1><p>Add <code>META_APP_ID</code> and <code>META_APP_SECRET</code> from your Meta app to this project's Environment Variables in Vercel, redeploy, then press Connect Meta again.</p><p>Redirect address to add in the Meta app: <code>${redirectUri(req)}</code></p><p><a href="/">Back</a></p>`));
  }
  if (Buffer.from(String(process.env.TOKEN_KEY || ''), 'base64').length !== 32) return send(res, 503, {error: 'TOKEN_KEY is not set in Vercel yet.'});
  const state = newState();
  res.setHeader('Set-Cookie', `meta_state=${state}; Path=/api/meta; HttpOnly; Secure; SameSite=Lax; Max-Age=600`);
  res.writeHead(302, {Location: loginUrl(process.env.META_APP_ID, redirectUri(req), state)});
  res.end();
});
