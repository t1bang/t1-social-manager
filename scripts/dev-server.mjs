// Local test server: serves the static files and runs api/*.js like Vercel does, on an in-memory
// Postgres (PGlite). Usage: node scripts/dev-server.mjs [port] [--as-vercel-app]
// --as-vercel-app makes requests look like they came through t1-social-manager.vercel.app, so the
// one-time owner setup can be tried locally. Never used in production.
import http from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {join, extname, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
import {databaseUrl, pgliteAdapter, useDatabase} from '../lib/db.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.argv[2]) || 3000;
const asVercel = process.argv.includes('--as-vercel-app');
if (!databaseUrl()) useDatabase(pgliteAdapter(new PGlite()));
// --seed-accounts: adds fake Pages/Instagram accounts (fake tokens) so the Accounts screen can be tried locally.
if (process.argv.includes('--seed-accounts') && !databaseUrl()) {
  process.env.TOKEN_KEY ||= Buffer.alloc(32, 7).toString('base64');
  const {getDb} = await import('../lib/db.mjs');
  const {saveAccounts} = await import('../api/meta/callback.js');
  await saveAccounts(await getDb(), [
    {id: 'p1', name: 'Tone Da Boss', access_token: 'fake', instagram_business_account: {id: 'i1', username: 'djtonedaboss'}},
    {id: 'p2', name: 'DJ Tone Da Boss', access_token: 'fake'},
    {id: 'p3', name: 'T1 Entertainment', access_token: 'fake', instagram_business_account: {id: 'i2', username: 't1entertainment'}},
    {id: 'p4', name: 'Iowa Music Awards', access_token: 'fake', instagram_business_account: {id: 'i3', username: 'iowamusicawards'}},
    {id: 'p5', name: 'Iowa Summer Jam', access_token: 'fake', instagram_business_account: {id: 'i4', username: 'iowasummerjam'}},
    {id: 'p6', name: 'Big Bang Foundation', access_token: 'fake'}]);
}
const types = {'.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.css': 'text/css'};

function vercelRes(res) {
  res.status = c => { res.statusCode = c; return res; };
  res.json = b => { if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(b)); return res; };
  res.send = b => { res.end(typeof b === 'string' ? b : JSON.stringify(b)); return res; };
  return res;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (asVercel) {
    req.headers['x-forwarded-host'] = req.headers.host = 't1-social-manager.vercel.app';
    if (req.headers.origin) req.headers.origin = 'https://t1-social-manager.vercel.app';
  }
  try {
    if (url.pathname.startsWith('/api/')) {
      const file = join(root, normalize(url.pathname).replace(/^\/+/, '') + '.js');
      if (!file.startsWith(join(root, 'api'))) { res.statusCode = 404; return res.end(); }
      const chunks = []; for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks).toString();
      req.body = /json/.test(req.headers['content-type'] || '') && raw ? JSON.parse(raw) : raw;
      req.query = Object.fromEntries(url.searchParams);
      const mod = await import(file);
      return await mod.default(req, vercelRes(res));
    }
    let path = join(root, normalize(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!path.startsWith(root)) { res.statusCode = 404; return res.end(); }
    await stat(path);
    res.setHeader('Content-Type', types[extname(path)] || 'application/octet-stream');
    res.end(await readFile(path));
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ERR_MODULE_NOT_FOUND') { res.statusCode = 404; return res.end('Not found'); }
    console.error(e); res.statusCode = 500; res.end('Server error');
  }
}).listen(port, () => console.log(`T1 Social Manager dev server on http://localhost:${port}${asVercel ? ' (as vercel.app)' : ''}`));
