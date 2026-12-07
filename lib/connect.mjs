// Helpers for the "Connect Meta" sign-in. Tone signs in and approves on Facebook himself; this only builds the links and reads back what he approved.
import crypto from 'node:crypto';
export const GRAPH = 'https://graph.facebook.com/v22.0';
export const SCOPES = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'instagram_basic', 'instagram_content_publish', 'business_management'];
export function redirectUri(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return `https://${host}/api/meta/callback`;
}
export function loginUrl(appId, redirect, state) {
  const q = new URLSearchParams({client_id: appId, redirect_uri: redirect, state, response_type: 'code', scope: SCOPES.join(',')});
  return `https://www.facebook.com/v22.0/dialog/oauth?${q}`;
}
export const newState = () => crypto.randomBytes(16).toString('hex');
export function readCookie(req, name) {
  const m = String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : '';
}
export const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
export function page(title, body) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;line-height:1.5}code,textarea{font-family:ui-monospace,monospace}textarea{width:100%;height:5rem}.card{border:1px solid #ccc;border-radius:8px;padding:1rem;margin:1rem 0}</style></head><body>${body}</body></html>`;
}
