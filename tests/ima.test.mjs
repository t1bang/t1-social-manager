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
  assert.ok(checkPost({category: 'X', caption: 'hi', mediaUrl: 'https://e.com/a.jpg', containsFamily: true, date: '2026-12-10', time: '18:00'}, ['Instagram'], now).problems.some(p => p.includes('Family')));
  assert.deepEqual(ok.problems, []);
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
});
test('database address is read from the Neon connection name', async () => {
  const {databaseUrl} = await import('../lib/db.mjs');
  assert.equal(databaseUrl({NEON_DATABASE_URL: 'postgres://n'}), 'postgres://n');
  assert.equal(databaseUrl({DATABASE_URL: 'postgres://d', NEON_DATABASE_URL: 'postgres://n'}), 'postgres://d');
  assert.equal(databaseUrl({}), '');
});
