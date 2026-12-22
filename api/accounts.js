// Connected Facebook Pages and Instagram accounts (tokens never leave the server) and the brands each one posts for.
// One account can post for several brands (e.g. @djtonedaboss for Tone Da Boss and DJ Tone Da Boss),
// but each brand has at most one account per platform.
import {route, send} from '../lib/http.mjs';
import {liveSwitch} from '../lib/meta.mjs';
import {ASSISTANTS,listAssistantKeys,issueAssistantKey,revokeAssistantKey} from '../lib/assistant-keys.mjs';
export default route(async ({req, res, db, body, admin}) => {
  if (req.query?.assistantKeys==='1') {
    if (req.method==='GET') return send(res,200,{keys:await listAssistantKeys(db)});
    if (!ASSISTANTS.includes(body.name) || !['issue','revoke'].includes(body.action)) return send(res,400,{error:'Choose a valid assistant and action.'});
    // Only the production dashboard may mint or revoke credentials. Preview deployments can share production data.
    if (process.env.VERCEL_ENV && process.env.VERCEL_ENV!=='production') return send(res,403,{error:'Open the production dashboard to manage assistant connections.'});
    if (body.action==='revoke') {
      await revokeAssistantKey(db,body.name);
      return send(res,200,{keys:await listAssistantKeys(db)});
    }
    const key=await issueAssistantKey(db,body.name,admin.id);
    return send(res,200,{key,keys:await listAssistantKeys(db)});
  }
  if (req.method === 'PATCH') {
    const [a] = await db.query('SELECT id, platform FROM social_accounts WHERE id = $1', [/^[0-9a-f-]{36}$/i.test(String(body.id)) ? body.id : '00000000-0000-0000-0000-000000000000']);
    if (!a) return send(res, 404, {error: 'Account not found.'});
    const want = [...new Set((Array.isArray(body.brandIds) ? body.brandIds : []).map(String))];
    const known = new Set((await db.query('SELECT id FROM brands')).map(b => b.id));
    if (want.some(b => !known.has(b))) return send(res, 400, {error: 'Unknown brand.'});
    const taken = await db.query(`SELECT b.name, COALESCE('@' || s.username, s.name) AS account FROM brand_accounts ba JOIN brands b ON b.id = ba.brand_id JOIN social_accounts s ON s.id = ba.account_id
      WHERE ba.platform = $1 AND ba.brand_id = ANY($2) AND ba.account_id <> $3`, [a.platform, want, a.id]);
    if (taken.length) return send(res, 409, {error: `${taken.map(t => `${t.name} already posts through ${t.account}`).join('; ')} on this platform. Untick it there first.`});
    await db.transaction([
      {text: 'DELETE FROM brand_accounts WHERE account_id = $1', params: [a.id]},
      ...want.map(b => ({text: 'INSERT INTO brand_accounts (brand_id, platform, account_id) VALUES ($1, $2, $3)', params: [b, a.platform, a.id]}))
    ]);
    return send(res, 200, {account: {id: a.id, brandIds: want}});
  }
  const brands = await db.query('SELECT id, name FROM brands ORDER BY name');
  const accounts = await db.query(`SELECT s.id, s.platform, s.external_id, s.name, s.username, s.facebook_page_id, s.connected_at,
      COALESCE(array_agg(ba.brand_id ORDER BY ba.brand_id) FILTER (WHERE ba.brand_id IS NOT NULL), '{}') AS brand_ids
    FROM social_accounts s LEFT JOIN brand_accounts ba ON ba.account_id = s.id GROUP BY s.id ORDER BY s.platform, s.name`);
  const cron = !!process.env.CRON_SECRET, key = Buffer.from(String(process.env.TOKEN_KEY || ''), 'base64').length === 32;
  return send(res, 200, {brands, accounts, settings: {livePosting: liveSwitch(), cronSecret: cron, tokenKey: key, metaApp: !!(process.env.META_APP_ID && process.env.META_APP_SECRET)}});
}, {methods: ['GET', 'PATCH']});
