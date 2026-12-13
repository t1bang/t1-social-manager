// Facebook sends the owner back here after approving. Saves each Page and its Instagram account with the
// Page token encrypted in the database. Nothing is shown on screen and nothing is posted.
import {route} from '../../lib/http.mjs';
import {GRAPH, esc, page, readCookie, redirectUri} from '../../lib/connect.mjs';
import {encryptToken} from '../../lib/secrets.mjs';
async function get(path, params, f) {
  const r = await f(`${GRAPH}/${path}?${new URLSearchParams(params)}`);
  const body = await r.json().catch(() => ({}));
  if (!r.ok || body.error) throw new Error(body.error?.message || `Meta returned ${r.status}`);
  return body;
}
// Owner's account map (docs/PROJECT_SPEC.md): which brands each Instagram account posts for.
// @djtonedaboss: music posts as Tone Da Boss (artist), DJ flyers and dates as DJ Tone Da Boss.
export const INSTAGRAM_BRANDS = {
  djtonedaboss: ['tone-da-boss', 'dj-tone-da-boss'],
  t1entertainment: ['t1-entertainment'],
  iowamusicawards: ['iowa-music-awards'],
  iowasummerjam: ['iowa-summer-jam']
};
export async function saveAccounts(db, pages) {
  const brands = await db.query('SELECT id, lower(name) AS name FROM brands');
  const brandFor = name => brands.find(b => b.name === String(name || '').toLowerCase())?.id || null;
  let saved = 0;
  for (const p of pages) {
    const enc = encryptToken(p.access_token);
    const rows = [{platform: 'facebook', external_id: p.id, name: p.name, username: null, page: null}];
    if (p.instagram_business_account?.id) rows.push({platform: 'instagram', external_id: p.instagram_business_account.id, name: p.name, username: p.instagram_business_account.username || null, page: p.id});
    for (const r of rows) {
      const [acct] = await db.query(`INSERT INTO social_accounts (platform, external_id, name, username, facebook_page_id, token_enc)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (platform, external_id) DO UPDATE SET name = EXCLUDED.name, username = EXCLUDED.username, facebook_page_id = EXCLUDED.facebook_page_id, token_enc = EXCLUDED.token_enc, updated_at = now()
        RETURNING id`, [r.platform, r.external_id, r.name, r.username, r.page, enc]);
      const known = r.platform === 'instagram' ? INSTAGRAM_BRANDS[String(r.username || '').toLowerCase()] : null;
      for (const brand of known || [brandFor(p.name)].filter(Boolean)) {
        await db.query('INSERT INTO brand_accounts (brand_id, platform, account_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [brand, r.platform, acct.id]);
      }
      saved++;
    }
  }
  return saved;
}
export default route(async ({req, res, db}) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Set-Cookie', 'meta_state=; Path=/api/meta; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
  const {code, state, error_description} = req.query || {};
  const fail = msg => res.status(400).send(page('Connect Meta', `<h1>Not connected</h1><p>${esc(msg)}</p><p><a href="/api/meta/login">Try again</a> · <a href="/">Back</a></p>`));
  if (error_description) return fail(error_description);
  if (!code || !state || state !== readCookie(req, 'meta_state')) return fail('The sign-in link expired or did not match. Press Connect Meta again.');
  try {
    const f = globalThis.fetch;
    const app = {client_id: process.env.META_APP_ID, client_secret: process.env.META_APP_SECRET};
    const short = await get('oauth/access_token', {...app, redirect_uri: redirectUri(req), code}, f);
    const long = await get('oauth/access_token', {...app, grant_type: 'fb_exchange_token', fb_exchange_token: short.access_token}, f);
    const pages = (await get('me/accounts', {fields: 'id,name,access_token,instagram_business_account{id,username}', limit: '100', access_token: long.access_token}, f)).data || [];
    if (!pages.length) return fail('Facebook did not share any Pages. Press Connect Meta again and tick the brand Pages and their Instagram accounts.');
    const saved = await saveAccounts(db, pages);
    res.writeHead(302, {Location: `/?connected=${saved}#accounts`});
    return res.end();
  } catch (e) { return fail(e.message); }
}, {admin: true});
