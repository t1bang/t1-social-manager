// Database access. Production: Postgres from the Neon integration in Vercel (DATABASE_URL or POSTGRES_URL).
// Tests and local dev: an in-memory Postgres (PGlite) passed to useDatabase().
// Every caller goes through getDb(), which also applies any pending migrations once per process.
import {migrations} from './migrations.mjs';

export class DatabaseMissing extends Error {
  constructor() { super('The database is not connected yet. Add a Neon Postgres database to this project in Vercel (Storage tab).'); this.code = 'DB_MISSING'; }
}

let current = null;
let ready = null;

// Wraps a PGlite instance (tests, local dev) in the same interface as the Neon driver.
export function pgliteAdapter(pg) {
  return {
    kind: 'pglite',
    query: async (text, params = []) => (await pg.query(text, params)).rows,
    transaction: async steps => pg.transaction(async tx => {
      const out = [];
      for (const s of steps) out.push((await tx.query(s.text, s.params || [])).rows);
      return out;
    })
  };
}

async function neonAdapter(url) {
  const {neon} = await import('@neondatabase/serverless');
  const sql = neon(url);
  return {
    kind: 'neon',
    query: (text, params = []) => sql.query(text, params),
    transaction: steps => sql.transaction(steps.map(s => sql.query(s.text, s.params || [])))
  };
}

export const databaseUrl = (env = process.env) => env.DATABASE_URL || env.NEON_DATABASE_URL || env.POSTGRES_URL || env.NEON_POSTGRES_URL || '';

export function useDatabase(adapter) { current = adapter; ready = null; }

export async function migrate(db) {
  try { await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())'); }
  catch (e) { if (!/already exists|duplicate key/i.test(e.message)) throw e; }
  const applied = new Set((await db.query('SELECT version FROM schema_migrations')).map(r => Number(r.version)));
  for (const m of migrations) {
    if (applied.has(m.version)) continue;
    try {
      await db.transaction([
        {text: 'SELECT pg_advisory_xact_lock(7411)'},
        {text: 'INSERT INTO schema_migrations (version, name) VALUES ($1, $2)', params: [m.version, m.name]},
        ...m.statements.map(text => ({text}))
      ]);
    } catch (e) {
      // Another instance applied it first: its insert wins and ours fails on the primary key.
      const now = new Set((await db.query('SELECT version FROM schema_migrations')).map(r => Number(r.version)));
      if (!now.has(m.version)) throw e;
    }
  }
}

export async function getDb() {
  if (!current) {
    const url = databaseUrl();
    if (!url) throw new DatabaseMissing();
    current = await neonAdapter(url);
  }
  if (!ready) ready = migrate(current).catch(e => { ready = null; throw e; });
  await ready;
  return current;
}

export const isDbMissing = e => e?.code === 'DB_MISSING';
