// Encrypts Meta access tokens before they go into the database (AES-256-GCM).
// The key lives only in the TOKEN_KEY setting in Vercel: 32 random bytes, base64.
import crypto from 'node:crypto';

export class TokenKeyMissing extends Error {
  constructor() { super('TOKEN_KEY is not set in Vercel, so Meta tokens cannot be stored safely.'); this.code = 'TOKEN_KEY_MISSING'; }
}

function key(env = process.env) {
  const k = Buffer.from(String(env.TOKEN_KEY || ''), 'base64');
  if (k.length !== 32) throw new TokenKeyMissing();
  return k;
}

export function encryptToken(plain, env) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(env), iv);
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}

export function decryptToken(stored, env) {
  const [v, iv, tag, ct] = String(stored || '').split(':');
  if (v !== 'v1') throw new Error('Unknown token format.');
  const d = crypto.createDecipheriv('aes-256-gcm', key(env), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
}
