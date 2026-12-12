import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {buildCampaign, categoryKey, instagramHandle, tiktokHandle} from '../lib/ima.mjs';
import {schedulePosts, centralToUtc} from '../lib/schedule.mjs';
import {checkPost} from '../lib/meta.mjs';

const pub = JSON.parse(readFileSync(new URL('../data/ima-public.json', import.meta.url)));
const entrants = existsSync(new URL('../data/ima-entrants.json', import.meta.url)) ? JSON.parse(readFileSync(new URL('../data/ima-entrants.json', import.meta.url))) : null;

test('category names line up across years', () => {
  assert.equal(categoryKey('Best Hip Hop Artist'), 'hip-hop artist');
  assert.equal(categoryKey('Hip Hop Artist of the Year'), 'hip-hop artist');
  assert.equal(categoryKey('Album (Contemporary)'), 'album');
  assert.equal(categoryKey('R&B Singer of the Year'), 'rnb artist');
});
test('social handles come out of profile links only', () => {
  assert.equal(instagramHandle('https://www.instagram.com/no.lights.tonight/'), 'no.lights.tonight');
  assert.equal(instagramHandle('https://www.instagram.com/p/abc123/'), '');
  assert.equal(instagramHandle('not a link'), '');
  assert.equal(tiktokHandle('https://www.tiktok.com/@someone?lang=en'), 'someone');
});
test('one post per category, each with a past winner song and 5 hashtags', () => {
  const posts = buildCampaign(pub, entrants);
  assert.equal(posts.length, pub.categories.length);
  for (const p of posts) {
    assert.ok(p.song && p.song.work, p.category + ' has a song');
    assert.equal((p.caption.match(/#\w+/g) || []).length, 5);
    assert.ok(p.caption.includes(pub.voteUrl));
    for (const e of p.entrants.filter(e => e.instagram)) assert.ok(p.caption.includes('@' + e.instagram));
  }
});
test('schedule spreads posts across days in Central time', () => {
  const s = schedulePosts([{}, {}, {}], {date: '2026-12-10', time: '18:00', count: 2, interval: 15});
  assert.deepEqual(s.map(p => p.date + ' ' + p.time), ['2026-12-10 18:00', '2026-12-10 18:15', '2026-12-11 18:00']);
  assert.equal(centralToUtc('2026-12-10', '18:00').toISOString(), '2026-12-11T00:00:00.000Z');
  assert.equal(centralToUtc('2026-07-10', '18:00').toISOString(), '2026-07-10T23:00:00.000Z');
});
test('checks catch missing media and too many hashtags', () => {
  const now = new Date('2026-12-07T15:00:00Z');
  const bad = checkPost({category: 'X', caption: '#a #b #c #d #e #f', date: '2026-12-10', time: '18:00'}, ['Facebook', 'Instagram'], now);
  assert.ok(bad.problems.some(p => p.includes('hashtags')));
  assert.ok(bad.problems.some(p => p.includes('https')));
  const ok = checkPost({category: 'X', caption: 'hi', mediaUrl: 'https://example.com/a.mp4', date: '2026-12-10', time: '18:00'}, ['Facebook'], now);
  assert.deepEqual(ok.problems, []);
});
test('publish API only tests unless live posting is on', async () => {
  delete process.env.LIVE_POSTING;
  const {default: handler} = await import('../api/publish.js');
  let out; const res = {status() { return this; }, json(b) { out = b; }};
  const posts = schedulePosts(buildCampaign(pub, entrants), {date: '2026-12-10', time: '18:00', count: 5, interval: 15});
  const realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('should not call Meta'); };
  await handler({method: 'POST', body: {platforms: ['Facebook', 'Instagram'], posts, dryRun: false}}, res);
  globalThis.fetch = realFetch;
  assert.match(out.mode, /nothing was posted/);
  assert.equal(out.results.length, posts.length);
});

test('library song match and Meta connect links', async () => {
  const {pickLibraryTrack} = await import('../lib/meta.mjs');
  const tracks = [{audio_id: '1', title: 'Rushin (Remix)', display_artist: 'Someone'}, {audio_id: '2', title: 'Rushin', display_artist: 'Mahayla Claiser'}];
  assert.equal(pickLibraryTrack(tracks, {work: 'Rushin', name: 'Mahayla Claiser'}).audio_id, '2');
  assert.equal(pickLibraryTrack(tracks, {work: 'Nope', name: 'X'}), null);
  const {loginUrl, readCookie, esc} = await import('../lib/connect.mjs');
  const u = new URL(loginUrl('123', 'https://x.vercel.app/api/meta/callback', 'abc'));
  assert.equal(u.searchParams.get('client_id'), '123');
  assert.ok(u.searchParams.get('scope').includes('instagram_content_publish'));
  assert.equal(readCookie({headers: {cookie: 'a=1; meta_state=abc'}}, 'meta_state'), 'abc');
  assert.equal(esc('<b>'), '&lt;b&gt;');
  const login = (await import('../api/meta/login.js')).default;
  const res = {headers: {}, setHeader(k, v) { this.headers[k] = v; return this; }, status(c) { this.code = c; return this; }, send(b) { this.body = b; }, writeHead(c, h) { this.code = c; Object.assign(this.headers, h); }, end() {}};
  delete process.env.META_APP_ID;
  login({headers: {host: 'x.vercel.app'}}, res);
  assert.match(res.body, /META_APP_ID/);
  process.env.META_APP_ID = '123'; process.env.META_APP_SECRET = 's';
  const res2 = {...res, headers: {}};
  login({headers: {host: 'x.vercel.app'}}, res2);
  assert.equal(res2.code, 302);
  assert.match(res2.headers.Location, /facebook\.com\/v22\.0\/dialog\/oauth/);
  assert.match(res2.headers['Set-Cookie'], /meta_state=/);
  delete process.env.META_APP_ID; delete process.env.META_APP_SECRET;
});

test('artist list only served behind Vercel sign-in', async () => {
  const {behindSignIn} = await import('../api/entrants.js');
  assert.equal(behindSignIn({host: 't1-social-manager.vercel.app'}), true);
  assert.equal(behindSignIn({host: 'social.t1entertainment.com'}), false);
  assert.equal(behindSignIn({host: 't1-social-manager.vercel.app', 'x-forwarded-host': 'social.t1entertainment.com'}), false);
  assert.equal(behindSignIn({}), false);
});
