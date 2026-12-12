// Test helpers: a fresh in-memory Postgres per test file, and fake Vercel request/response objects.
import crypto from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {pgliteAdapter, useDatabase, getDb} from '../lib/db.mjs';

export async function freshDb() {
  const pg = new PGlite();
  useDatabase(pgliteAdapter(pg));
  return getDb();
}

export const TEST_KEY = crypto.randomBytes(32).toString('base64');

export function req({method = 'GET', host = 't1-social-manager.vercel.app', body, cookie, origin, query, headers = {}} = {}) {
  const h = {host, ...headers};
  if (cookie) h.cookie = cookie;
  if (origin) h.origin = origin;
  if (body !== undefined && !h['content-type']) h['content-type'] = 'application/json';
  return {method, headers: h, body, query: query || {}, socket: {remoteAddress: '10.0.0.1'}};
}

export function res() {
  return {statusCode: 200, headers: {}, body: undefined,
    setHeader(k, v) { this.headers[k] = v; return this; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    send(b) { this.body = b; return this; },
    writeHead(c, h) { this.statusCode = c; Object.assign(this.headers, h); return this; },
    end() { return this; }};
}

export async function call(handler, options) {
  const r = res();
  await handler(req(options), r);
  return r;
}

export const cookieFrom = r => String(r.headers['Set-Cookie'] || '').split(';')[0];
