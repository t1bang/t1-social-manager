import {randomBytes,createHash} from 'node:crypto';

export const ASSISTANTS = ['Claude','ChatGPT','Muse'];
const valid = name=>ASSISTANTS.includes(name);
const hash = key=>createHash('sha256').update(key).digest('hex');

export async function listAssistantKeys(db) {
  const rows=await db.query('SELECT name, created_at, last_used_at FROM assistant_keys ORDER BY name');
  return ASSISTANTS.map(name=>({name,active:rows.some(r=>r.name===name),created_at:rows.find(r=>r.name===name)?.created_at||null,last_used_at:rows.find(r=>r.name===name)?.last_used_at||null}));
}

export async function issueAssistantKey(db,name,adminId) {
  if (!valid(name)) throw new Error('Unknown assistant.');
  const key='t1a_'+randomBytes(32).toString('base64url');
  await db.query(`INSERT INTO assistant_keys (name, key_hash, owner_id) VALUES ($1,$2,$3)
    ON CONFLICT (name) DO UPDATE SET key_hash=EXCLUDED.key_hash,owner_id=EXCLUDED.owner_id,created_at=now(),last_used_at=NULL`,
    [name,hash(key),adminId]);
  return key; // shown once in owner dashboard; never stored in plaintext
}

export async function revokeAssistantKey(db,name) {
  if (!valid(name)) throw new Error('Unknown assistant.');
  await db.query('DELETE FROM assistant_keys WHERE name=$1',[name]);
}

export function parseAssistantKey(header) {
  return /^Bearer (t1a_[A-Za-z0-9_-]{43})$/i.exec(String(header||''))?.[1]||null;
}

export async function authenticateAssistant(db,key) {
  if (!/^t1a_[A-Za-z0-9_-]{43}$/.test(String(key||''))) return null;
  const [row]=await db.query('UPDATE assistant_keys SET last_used_at=now() WHERE key_hash=$1 RETURNING name',[hash(key)]);
  return row?.name||null;
}
