// Connected Facebook Pages and Instagram accounts (tokens never leave the server) and the brand each one posts for.
import {route, send} from '../lib/http.mjs';
import {liveSwitch} from '../lib/meta.mjs';
export default route(async ({req, res, db, body}) => {
  if (req.method === 'PATCH') {
    const brand = body.brandId || null;
    try {
      const [a] = await db.query('UPDATE social_accounts SET brand_id = $2, updated_at = now() WHERE id = $1 RETURNING id, platform, name, brand_id', [body.id, brand]);
      if (!a) return send(res, 404, {error: 'Account not found.'});
      return send(res, 200, {account: a});
    } catch (e) {
      if (/social_accounts_one_per_brand|duplicate key/i.test(e.message)) return send(res, 409, {error: 'That brand already has an account on this platform. Unassign it first.'});
      if (/foreign key/i.test(e.message)) return send(res, 400, {error: 'Unknown brand.'});
      throw e;
    }
  }
  const brands = await db.query('SELECT id, name FROM brands ORDER BY name');
  const accounts = await db.query('SELECT id, platform, external_id, name, username, facebook_page_id, brand_id, connected_at FROM social_accounts ORDER BY platform, name');
  const cron = !!process.env.CRON_SECRET, key = Buffer.from(String(process.env.TOKEN_KEY || ''), 'base64').length === 32;
  return send(res, 200, {brands, accounts, settings: {livePosting: liveSwitch(), cronSecret: cron, tokenKey: key, metaApp: !!(process.env.META_APP_ID && process.env.META_APP_SECRET)}});
}, {methods: ['GET', 'PATCH']});
