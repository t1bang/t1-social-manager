// Facebook sends Tone back here after he approves. Shows the Page and Instagram IDs and a long-lasting Page token for him to paste into Vercel.
// Nothing is stored and nothing is posted.
import {GRAPH, esc, page, readCookie, redirectUri} from '../../lib/connect.mjs';
async function get(path, params) {
  const r = await fetch(`${GRAPH}/${path}?${new URLSearchParams(params)}`);
  const body = await r.json().catch(() => ({}));
  if (!r.ok || body.error) throw new Error(body.error?.message || `Meta returned ${r.status}`);
  return body;
}
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Set-Cookie', 'meta_state=; Path=/api/meta; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
  const {code, state, error_description} = req.query || {};
  const fail = msg => res.status(400).send(page('Connect Meta', `<h1>Not connected</h1><p>${esc(msg)}</p><p><a href="/api/meta/login">Try again</a></p>`));
  if (error_description) return fail(error_description);
  if (!code || !state || state !== readCookie(req, 'meta_state')) return fail('The sign-in link expired or did not match. Press Connect Meta again.');
  try {
    const app = {client_id: process.env.META_APP_ID, client_secret: process.env.META_APP_SECRET};
    const short = await get('oauth/access_token', {...app, redirect_uri: redirectUri(req), code});
    const long = await get('oauth/access_token', {...app, grant_type: 'fb_exchange_token', fb_exchange_token: short.access_token});
    const pages = (await get('me/accounts', {fields: 'id,name,access_token,instagram_business_account{id,username}', access_token: long.access_token})).data || [];
    if (!pages.length) return fail('Facebook did not share any Pages. Press Connect Meta again and tick the IMA Page and its Instagram account.');
    const cards = pages.map(p => {
      const ig = p.instagram_business_account;
      return `<div class="card"><h2>${esc(p.name)}</h2>
<p><b>FB_PAGE_ID</b>: <code>${esc(p.id)}</code></p>
<p><b>IG_USER_ID</b>: ${ig ? `<code>${esc(ig.id)}</code> (@${esc(ig.username)})` : 'no Instagram professional account linked to this Page'}</p>
<p><b>META_PAGE_TOKEN</b> (keep private):</p><textarea readonly>${esc(p.access_token)}</textarea></div>`;
    }).join('');
    res.status(200).send(page('Meta connected', `<h1>Meta connected</h1><p>Pick the Iowa Music Awards Page below and paste its three values into this project's Environment Variables in Vercel. This page doesn't save them, and nothing gets posted until <code>LIVE_POSTING</code> is set to <code>on</code>.</p>${cards}`));
  } catch (e) { fail(e.message); }
}
