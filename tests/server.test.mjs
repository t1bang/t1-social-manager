import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {freshDb, call, cookieFrom, TEST_KEY} from './helpers.mjs';
import {migrate} from '../lib/db.mjs';
import {encryptToken, decryptToken} from '../lib/secrets.mjs';
import {buildCampaign} from '../lib/ima.mjs';
import {schedulePosts} from '../lib/schedule.mjs';
import {createPosts, updatePost} from '../lib/queue.mjs';
import {runWorker} from '../lib/worker.mjs';
import {saveAccounts} from '../api/meta/callback.js';
import session from '../api/auth/session.js';
import setup from '../api/auth/setup.js';
import login from '../api/auth/login.js';
import logout from '../api/auth/logout.js';
import posts from '../api/posts.js';
import accounts from '../api/accounts.js';
import cron from '../api/cron.js';
import publishCheck from '../api/publish.js';
import entrants from '../api/entrants.js';

process.env.TOKEN_KEY = TEST_KEY;
const pub = JSON.parse(readFileSync(new URL('../data/ima-public.json', import.meta.url)));
const PASSWORD = 'correct horse battery staple';
const db = await freshDb();

test('migrations run once and seed the brands', async () => {
  await migrate(db);
  const v = await db.query('SELECT version FROM schema_migrations ORDER BY version');
  assert.deepEqual(v.map(r => r.version), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal((await db.query(`SELECT name FROM brands WHERE id = 'big-bang'`))[0].name, 'Big Bang Foundation');
  const b = await db.query('SELECT id FROM brands ORDER BY id');
  assert.ok(b.some(r => r.id === 'iowa-music-awards'));
});

test('music schema enforces one target per campaign and unique task occurrences', async () => {
  const [song] = await db.query(`INSERT INTO songs (brand_id, title) VALUES ('tone-da-boss', 'Test Song') RETURNING id`);
  const [album] = await db.query(`INSERT INTO albums (brand_id, title) VALUES ('tone-da-boss', 'King Chalmers') RETURNING id`);
  const [tpl] = await db.query(`INSERT INTO campaign_templates (name, scope) VALUES ('Song rollout', 'song') RETURNING id`);
  const [task] = await db.query(`INSERT INTO template_tasks (template_id, task_key, label, repeat_kind, required_count) VALUES ($1, 'reel', 'Reel', 'count', 3) RETURNING id`, [tpl.id]);
  await assert.rejects(db.query(`INSERT INTO campaigns (song_id, album_id, template_id, template_version) VALUES ($1, $2, $3, 1)`, [song.id, album.id, tpl.id]));
  const [c] = await db.query(`INSERT INTO campaigns (song_id, template_id, template_version) VALUES ($1, $2, 1) RETURNING id`, [song.id, tpl.id]);
  for (const k of ['1', '2', '3']) await db.query(`INSERT INTO campaign_tasks (campaign_id, template_task_id, occurrence_key) VALUES ($1, $2, $3)`, [c.id, task.id, k]);
  await assert.rejects(db.query(`INSERT INTO campaign_tasks (campaign_id, template_task_id, occurrence_key) VALUES ($1, $2, '2')`, [c.id, task.id]));
});

test('tokens are encrypted and tampering is caught', () => {
  const enc = encryptToken('EAAB-secret');
  assert.ok(!enc.includes('EAAB'));
  assert.equal(decryptToken(enc), 'EAAB-secret');
  const parts = enc.split(':'); parts[3] = Buffer.from('nope').toString('base64');
  assert.throws(() => decryptToken(parts.join(':')));
});

let cookie;
test('owner setup only on the Vercel-protected address, only once', async () => {
  let r = await call(session, {});
  assert.deepEqual([r.body.database, r.body.setupNeeded, r.body.setupAllowedHere], [true, true, true]);
  r = await call(session, {host: 'social.t1entertainment.com'});
  assert.equal(r.body.setupAllowedHere, false);
  r = await call(setup, {method: 'POST', host: 'social.t1entertainment.com', body: {username: 'tonedaboss', password: PASSWORD}});
  assert.equal(r.statusCode, 403);
  r = await call(setup, {method: 'POST', body: {username: 'tonedaboss', password: 'short'}});
  assert.equal(r.statusCode, 400);
  r = await call(setup, {method: 'POST', body: {username: 'tonedaboss', password: PASSWORD}});
  assert.equal(r.statusCode, 201);
  assert.match(r.headers['Set-Cookie'], /HttpOnly; Secure; SameSite=Lax/);
  r = await call(setup, {method: 'POST', body: {username: 'intruder', password: PASSWORD}});
  assert.equal(r.statusCode, 409);
  const [a] = await db.query('SELECT password_hash FROM admins');
  assert.ok(a.password_hash.startsWith('scrypt$') && !a.password_hash.includes(PASSWORD));
});

test('sign-in works on the custom domain, with a lockout after repeated failures', async () => {
  let r = await call(login, {method: 'POST', host: 'social.t1entertainment.com', body: {username: 'TONEDABOSS', password: PASSWORD}});
  assert.equal(r.statusCode, 200);
  cookie = cookieFrom(r);
  for (let i = 0; i < 5; i++) {
    r = await call(login, {method: 'POST', body: {username: 'tonedaboss', password: 'wrong password!!'}, headers: {'x-forwarded-for': '1.2.3.4'}});
    assert.equal(r.statusCode, 401);
  }
  r = await call(login, {method: 'POST', body: {username: 'tonedaboss', password: PASSWORD}, headers: {'x-forwarded-for': '1.2.3.4'}});
  assert.equal(r.statusCode, 429);
  r = await call(session, {cookie});
  assert.equal(r.body.signedIn, true);
});

test('every data route needs a session and blocks cross-site changes', async () => {
  for (const h of [posts, accounts, entrants]) assert.equal((await call(h, {})).statusCode, 401);
  assert.equal((await call(publishCheck, {method: 'POST', body: {posts: [{}]}})).statusCode, 401);
  assert.equal((await call(cron, {})).statusCode, 401);
  assert.equal((await call(posts, {cookie})).statusCode, 200);
  const r = await call(posts, {method: 'POST', cookie, origin: 'https://evil.example', body: {brand: 'Iowa Music Awards'}});
  assert.equal(r.statusCode, 400);
  const form = await call(posts, {method: 'POST', cookie, body: 'x=1', headers: {'content-type': 'application/x-www-form-urlencoded'}});
  assert.equal(form.statusCode, 400);
});

test('saving a planner draft creates drafts once, and approval enforces the rules', async () => {
  const draftPosts = schedulePosts(buildCampaign(pub, null), {date: '2027-01-05', time: '18:00', count: 5, interval: 15});
  const draft = {brand: 'Iowa Music Awards', platforms: ['Facebook', 'Instagram'], posts: draftPosts};
  let r = await call(posts, {method: 'POST', cookie, body: draft});
  assert.equal(r.statusCode, 201);
  assert.equal(r.body.created, pub.categories.length * 2);
  r = await call(posts, {method: 'POST', cookie, body: draft});
  assert.equal(r.body.created, 0);
  assert.equal(r.body.skipped, pub.categories.length * 2);

  const list = (await call(posts, {cookie, query: {brand: 'iowa-music-awards', status: 'draft'}})).body.posts;
  assert.equal(list.length, pub.categories.length * 2);
  const ig = list.find(p => p.platform === 'instagram');
  const now = new Date('2027-01-01T12:00:00Z');
  let u = await updatePost(db, ig.id, 'approve', {}, now);
  assert.equal(u.status, 422);
  assert.match(u.error, /https link/);
  u = await updatePost(db, ig.id, 'edit', {mediaUrl: 'https://cdn.example.com/vote.jpg', containsFamily: true}, now);
  assert.equal(u.post.status, 'draft');
  u = await updatePost(db, ig.id, 'approve', {}, now);
  assert.match(u.error, /Family content/);
  await updatePost(db, ig.id, 'edit', {containsFamily: false}, now);
  u = await updatePost(db, ig.id, 'approve', {}, now);
  assert.equal(u.post.status, 'approved');
  u = await updatePost(db, ig.id, 'edit', {caption: ig.caption + ' Updated.'}, now);
  assert.equal(u.post.status, 'draft', 'editing an approved post sends it back for approval');
  r = await call(posts, {method: 'PATCH', cookie, body: {id: ig.id, action: 'nonsense'}});
  assert.equal(r.statusCode, 400);
});

// A fake Meta Graph API that records calls.
function fakeMeta(behaviour = {}) {
  const calls = [];
  const f = async (url, opts = {}) => {
    const u = new URL(url);
    const params = opts.body ? Object.fromEntries(new URLSearchParams(opts.body)) : Object.fromEntries(u.searchParams);
    calls.push({path: u.pathname.replace('/v22.0/', ''), method: opts.method || 'GET', params});
    const reply = (status, body) => ({ok: status < 400, status, json: async () => body});
    const path = u.pathname.replace('/v22.0/', '');
    if (behaviour[path]) return behaviour[path](params, reply);
    if (path.endsWith('/photos')) return params.published === 'false' ? reply(200, {id: 'upl_' + calls.length}) : reply(200, {id: 'photo1', post_id: 'page_post1'});
    if (path.endsWith('/feed')) return reply(200, {id: 'page_feed1'});
    if (path.endsWith('/videos')) return reply(200, {id: 'video1'});
    if (path === 'ig_audio') return reply(200, {audio: []});
    if (path.endsWith('/media')) return reply(200, {id: 'container_' + calls.length});
    if (path.endsWith('/media_publish')) return reply(200, {id: 'igmedia_' + calls.length});
    if (path.startsWith('container_')) return reply(200, {status_code: 'FINISHED'});
    return reply(404, {error: {message: 'unexpected ' + path}});
  };
  f.calls = calls;
  return f;
}

async function approvedPost(platform, mediaUrl, minutesAgo = 5, people = [], caption = 'Hello Iowa #T1') {
  const at = new Date(Date.now() - minutesAgo * 60000);
  const central = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).formatToParts(at);
  const v = Object.fromEntries(central.map(p => [p.type, p.value]));
  const media = Array.isArray(mediaUrl) ? {mediaUrls: mediaUrl} : {mediaUrl};
  await createPosts(db, {brand: 'T1 Entertainment', platforms: [platform], posts: [{category: 'Test ' + Math.random(), caption, people, ...media, date: `${v.year}-${v.month}-${v.day}`, time: `${v.hour}:${v.minute}`}]});
  const [p] = await db.query(`SELECT id FROM posts WHERE brand_id = 't1-entertainment' AND status = 'draft' ORDER BY created_at DESC LIMIT 1`);
  const u = await updatePost(db, p.id, 'approve', {});
  assert.equal(u.post?.status, 'approved', JSON.stringify(u));
  return p.id;
}
const statusOf = async id => (await db.query('SELECT status, attempts, last_error, external_id FROM posts WHERE id = $1', [id]))[0];

test('Meta callback saves accounts with encrypted tokens and auto-matches brands', async () => {
  const saved = await saveAccounts(db, [{id: 'page123', name: 'T1 Entertainment', access_token: 'PAGE-TOKEN', instagram_business_account: {id: 'ig456', username: 't1entertainment'}},
    {id: 'page999', name: 'Some Other Page', access_token: 'OTHER'},
    {id: 'pageTDB', name: 'Tone Da Boss', access_token: 'TDB-TOKEN', instagram_business_account: {id: 'igDJ', username: 'DjToneDaBoss'}},
    {id: 'pageDJ', name: 'DJ Tone Da Boss', access_token: 'DJ-TOKEN'}]);
  assert.equal(saved, 6);
  const map = await db.query(`SELECT s.external_id, ba.brand_id FROM social_accounts s LEFT JOIN brand_accounts ba ON ba.account_id = s.id ORDER BY s.external_id, ba.brand_id`);
  assert.deepEqual(map.map(r => [r.external_id, r.brand_id]), [['ig456', 't1-entertainment'], ['igDJ', 'dj-tone-da-boss'], ['igDJ', 'tone-da-boss'],
    ['page123', 't1-entertainment'], ['page999', null], ['pageDJ', 'dj-tone-da-boss'], ['pageTDB', 'tone-da-boss']]);
  const rows = await db.query('SELECT token_enc FROM social_accounts');
  assert.ok(rows.every(r => !r.token_enc.includes('TOKEN') && !r.token_enc.includes('OTHER')));
  const r = await call(accounts, {cookie});
  assert.equal(r.body.accounts.length, 6);
  assert.deepEqual(r.body.accounts.find(a => a.external_id === 'igDJ').brand_ids, ['dj-tone-da-boss', 'tone-da-boss']);
  const out = JSON.stringify(r.body);
  assert.ok(!out.includes('token_enc') && !out.includes('PAGE-TOKEN') && !out.includes('v1:'), 'tokens never reach the browser');
});

test('owner can share one account across brands, but each brand gets one account per platform', async () => {
  const [ig456] = await db.query(`SELECT id FROM social_accounts WHERE external_id = 'ig456'`);
  let r = await call(accounts, {method: 'PATCH', cookie, body: {id: ig456.id, brandIds: ['t1-entertainment', 'tone-da-boss']}});
  assert.equal(r.statusCode, 409, 'Tone Da Boss already posts to Instagram through @djtonedaboss');
  r = await call(accounts, {method: 'PATCH', cookie, body: {id: ig456.id, brandIds: ['t1-entertainment', 'iowa-music-awards']}});
  assert.equal(r.statusCode, 200);
  r = await call(accounts, {method: 'PATCH', cookie, body: {id: ig456.id, brandIds: ['t1-entertainment']}});
  assert.equal(r.statusCode, 200);
  assert.equal((await call(accounts, {method: 'PATCH', cookie, body: {id: ig456.id, brandIds: ['nope']}})).statusCode, 400);
});

test('worker does nothing while live posting is off', async () => {
  const id = await approvedPost('Facebook', 'https://cdn.example.com/a.jpg');
  const f = fakeMeta();
  const s = await runWorker(db, {env: {TOKEN_KEY: TEST_KEY}, fetch: f});
  assert.equal(s.live, false);
  assert.ok(s.due >= 1);
  assert.equal(f.calls.length, 0);
  assert.equal((await statusOf(id)).status, 'approved');
  await updatePost(db, id, 'cancel', {});
});

const LIVE = {TOKEN_KEY: TEST_KEY, LIVE_POSTING: 'on'};

test('worker publishes a due Facebook photo once', async () => {
  const id = await approvedPost('Facebook', 'https://cdn.example.com/a.jpg');
  const f = fakeMeta();
  const [a, b] = await Promise.all([runWorker(db, {env: LIVE, fetch: f}), runWorker(db, {env: LIVE, fetch: f})]);
  assert.equal(a.published + b.published, 1);
  assert.equal(f.calls.filter(c => c.path === 'page123/photos').length, 1);
  assert.equal(f.calls[0].params.access_token, 'PAGE-TOKEN');
  const s = await statusOf(id);
  assert.deepEqual([s.status, s.external_id], ['published', 'page_post1']);
  assert.equal((await runWorker(db, {env: LIVE, fetch: f})).published, 0, 'never published twice');
});

test('worker publishes an Instagram picture in one run and a Reel after processing', async () => {
  const pic = await approvedPost('Instagram', 'https://cdn.example.com/a.jpg');
  let f = fakeMeta();
  await runWorker(db, {env: LIVE, fetch: f});
  assert.equal((await statusOf(pic)).status, 'published');

  const reel = await approvedPost('Instagram', 'https://cdn.example.com/reel.mp4');
  let processing = true;
  f = fakeMeta();
  const busy = fakeMeta({});
  const g = async (url, o) => (new URL(url).pathname.includes('container_') && processing) ? ({ok: true, status: 200, json: async () => ({status_code: 'IN_PROGRESS'})}) : f(url, o);
  await runWorker(db, {env: LIVE, fetch: g});
  assert.equal((await statusOf(reel)).status, 'processing');
  const create = f.calls.find(c => c.path === 'ig456/media');
  assert.equal(create.params.media_type, 'REELS');
  await runWorker(db, {env: LIVE, fetch: g});
  assert.equal((await statusOf(reel)).status, 'processing');
  processing = false;
  await runWorker(db, {env: LIVE, fetch: g});
  assert.equal((await statusOf(reel)).status, 'published');
  assert.equal(f.calls.filter(c => c.path === 'ig456/media_publish').length, 1);
  void busy;
});

const SLIDES = ['https://cdn.example.com/s1.jpg', 'https://cdn.example.com/s2.jpg', 'https://cdn.example.com/s3.jpg'];

test('carousel drafts keep their pictures in order and are checked before approval', async () => {
  const day = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const draft = {brand: 'Iowa Music Awards', platforms: ['Instagram', 'Facebook'],
    posts: [{category: 'Winner Spotlight: Test', caption: 'Congrats #IowaMusicAwards', mediaUrls: SLIDES, date: day, time: '12:00'}]};
  assert.deepEqual(await createPosts(db, draft), {created: 2, updated: 0, skipped: 0});
  assert.deepEqual(await createPosts(db, draft), {created: 0, updated: 0, skipped: 2}, 'saving twice adds nothing');
  const rows = await db.query(`SELECT id, platform, media_type, media_url, media_urls FROM posts WHERE source->>'category' = 'Winner Spotlight: Test' ORDER BY platform`);
  assert.deepEqual(rows.map(r => [r.platform, r.media_type, r.media_url, r.media_urls]),
    [['facebook', 'carousel', SLIDES[0], SLIDES], ['instagram', 'carousel', SLIDES[0], SLIDES]]);
  const r = await call(posts, {cookie, query: {brand: 'iowa-music-awards'}});
  assert.deepEqual(r.body.posts.find(p => p.id === rows[0].id).media_urls, SLIDES);

  // Editing the picture list: an http link or too many pictures blocks approval.
  const ig = rows[1].id;
  assert.equal((await updatePost(db, ig, 'edit', {mediaUrls: [SLIDES[0], 'http://insecure.example.com/x.jpg']})).status, 200);
  assert.match((await updatePost(db, ig, 'approve', {})).error, /https link/);
  const eleven = Array.from({length: 11}, (_, i) => `https://cdn.example.com/${i}.jpg`);
  await updatePost(db, ig, 'edit', {mediaUrls: eleven});
  assert.match((await updatePost(db, ig, 'approve', {})).error, /at most 10 pictures/);
  await updatePost(db, ig, 'edit', {mediaUrls: SLIDES});
  assert.equal((await updatePost(db, ig, 'approve', {})).post.status, 'approved');
  for (const row of rows) await updatePost(db, row.id, 'cancel', {});
});

test('worker publishes an Instagram carousel and a Facebook multi-picture post', async () => {
  const ig = await approvedPost('Instagram', SLIDES);
  let f = fakeMeta();
  await runWorker(db, {env: LIVE, fetch: f});
  const items = f.calls.filter(c => c.path === 'ig456/media' && c.params.is_carousel_item === 'true');
  assert.deepEqual(items.map(c => c.params.image_url), SLIDES);
  const parent = f.calls.find(c => c.path === 'ig456/media' && c.params.media_type === 'CAROUSEL');
  assert.equal(parent.params.children.split(',').length, 3);
  assert.equal(parent.params.caption, 'Hello Iowa #T1');
  assert.equal(f.calls.filter(c => c.path === 'ig456/media_publish').length, 1);
  assert.equal((await statusOf(ig)).status, 'published');

  const fb = await approvedPost('Facebook', SLIDES);
  f = fakeMeta();
  await runWorker(db, {env: LIVE, fetch: f});
  const uploads = f.calls.filter(c => c.path === 'page123/photos');
  assert.deepEqual(uploads.map(c => [c.params.url, c.params.published]), SLIDES.map(u => [u, 'false']), 'pictures uploaded unpublished, in order');
  const feed = f.calls.find(c => c.path === 'page123/feed');
  assert.equal(feed.params.message, 'Hello Iowa #T1');
  assert.deepEqual([0, 1, 2].map(i => JSON.parse(feed.params[`attached_media[${i}]`]).media_fbid), ['upl_1', 'upl_2', 'upl_3']);
  const s = await statusOf(fb);
  assert.deepEqual([s.status, s.external_id], ['published', 'page_feed1']);
});

test('collaborators and tags go to Instagram; Facebook gets Page mentions or names', async () => {
  const people = [{name: 'Entre Luché', instagram: '@EL_officialmusic', collaborator: true}, {name: 'Klazik', instagram: 'klazified', facebookPageId: '1234567890'},
    {name: 'Bad', instagram: 'not a handle!'}];
  const ig = await approvedPost('Instagram', SLIDES, 5, people);
  let f = fakeMeta();
  await runWorker(db, {env: LIVE, fetch: f});
  const items = f.calls.filter(c => c.path === 'ig456/media' && c.params.is_carousel_item === 'true');
  assert.deepEqual(JSON.parse(items[0].params.user_tags).map(t => t.username), ['el_officialmusic', 'klazified'], 'tags on the cover slide only, bad handle dropped');
  assert.equal(items[1].params.user_tags, undefined);
  const parent = f.calls.find(c => c.params.media_type === 'CAROUSEL');
  assert.deepEqual(JSON.parse(parent.params.collaborators), ['el_officialmusic', 'klazified']);
  assert.equal((await statusOf(ig)).status, 'published');

  const fb = await approvedPost('Facebook', 'https://cdn.example.com/a.jpg', 5, people, 'Big night for @el_officialmusic and @klazified! #IMA');
  f = fakeMeta();
  await runWorker(db, {env: LIVE, fetch: f});
  assert.equal(f.calls.find(c => c.path === 'page123/photos').params.caption, 'Big night for Entre Luché and @[1234567890]! #IMA');
  assert.equal((await statusOf(fb)).status, 'published');
});

test('if Instagram refuses a collaborator, the post goes out without them and says so', async () => {
  const id = await approvedPost('Instagram', 'https://cdn.example.com/a.jpg', 5, [{name: 'Typo', instagram: 'no_such_user_123'}]);
  const f = fakeMeta({'ig456/media': (params, reply) => params.collaborators
    ? reply(400, {error: {message: 'Invalid collaborator username', code: 100}}) : reply(200, {id: 'container_ok'})});
  await runWorker(db, {env: LIVE, fetch: f});
  const s = await statusOf(id);
  assert.equal(s.status, 'published');
  assert.match(s.last_error, /Posted without collaborators\/tags/);
});

test('refreshing the Winner Spotlights updates drafts instead of adding copies', async () => {
  const day = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  const one = caption => ({brand: 'Iowa Music Awards', platforms: ['Instagram'], refresh: true,
    posts: [{category: 'Winner Spotlight: Refresh test', caption, mediaUrls: SLIDES, date: day, time: '12:00',
      people: [{name: 'Entre Luché', instagram: 'el_officialmusic'}], song: {work: 'Work', name: 'Entre Luché'}}]});
  assert.equal((await createPosts(db, one('First #IMA'))).created, 1);
  const [p] = await db.query(`SELECT id FROM posts WHERE source->>'category' = 'Winner Spotlight: Refresh test'`);
  assert.equal((await updatePost(db, p.id, 'approve', {})).post.status, 'approved');
  assert.deepEqual(await createPosts(db, one('Second #IMA')), {created: 0, updated: 1, skipped: 0});
  const rows = await db.query(`SELECT caption, status, people, source FROM posts WHERE source->>'category' = 'Winner Spotlight: Refresh test'`);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].caption, rows[0].status], ['Second #IMA', 'draft'], 'changed posts go back to draft for approval');
  assert.equal(rows[0].people[0].instagram, 'el_officialmusic');
  assert.equal(rows[0].source.song.work, 'Work');
  await updatePost(db, p.id, 'cancel', {});
});

test('the Winner Spotlight list is a valid carousel draft', async () => {
  const list = JSON.parse(readFileSync(new URL('../data/winner-spotlights.json', import.meta.url)));
  assert.equal(list.brand, 'Iowa Music Awards');
  const days = new Set(list.posts.map(p => p.date));
  assert.equal(days.size, list.posts.length, 'one carousel per day');
  for (const p of list.posts) {
    assert.ok(p.mediaUrls.length >= 2 && p.mediaUrls.length <= 10, p.category);
    for (const u of p.mediaUrls) {
      assert.match(u, /^https:\/\/social\.t1entertainment\.com\/media\/winner-spotlights\/[A-Za-z0-9-]+\.jpg$/);
      assert.ok(readFileSync(new URL('..' + new URL(u).pathname, import.meta.url)).length > 10000, u + ' exists');
    }
    const hashtags = p.caption.match(/(^|\s)#[\p{L}\p{N}_]+/gu) || [];
    assert.equal(hashtags.length, 5, p.category + ' has 5 hashtags');
    assert.ok(p.caption.length < 2200);
    assert.equal(p.people.length, 1, p.category + ' names the artist');
  }
  assert.equal(list.refresh, true);
});

test('Meta refusals retry with backoff then fail; unknown outcomes need a check', async () => {
  const id = await approvedPost('Facebook', 'https://cdn.example.com/b.jpg');
  const refuse = fakeMeta({'page123/photos': (p, reply) => reply(400, {error: {message: 'Invalid image', code: 100}})});
  let s = await runWorker(db, {env: LIVE, fetch: refuse});
  assert.equal(s.retrying, 1);
  let p = await statusOf(id);
  assert.deepEqual([p.status, p.attempts], ['approved', 1]);
  assert.equal((await runWorker(db, {env: LIVE, fetch: refuse})).retrying, 0, 'waits before retrying');
  await db.query('UPDATE posts SET next_attempt_at = now() - interval \'1 minute\' WHERE id = $1', [id]);
  await runWorker(db, {env: LIVE, fetch: refuse});
  await db.query('UPDATE posts SET next_attempt_at = now() - interval \'1 minute\' WHERE id = $1', [id]);
  await runWorker(db, {env: LIVE, fetch: refuse});
  p = await statusOf(id);
  assert.deepEqual([p.status, p.attempts], ['failed', 3]);
  assert.match(p.last_error, /Invalid image/);
  assert.equal((await updatePost(db, id, 'retry', {})).post.status, 'draft');

  const lost = await approvedPost('Facebook', 'https://cdn.example.com/c.jpg');
  const drop = fakeMeta({'page123/photos': () => { throw new TypeError('fetch failed'); }});
  await runWorker(db, {env: LIVE, fetch: drop});
  p = await statusOf(lost);
  assert.equal(p.status, 'needs_check');
  assert.equal((await updatePost(db, lost, 'confirm_published', {})).post.status, 'published');
});

test('a publish that died midway is flagged, not repeated', async () => {
  const id = await approvedPost('Facebook', 'https://cdn.example.com/d.jpg');
  await db.query(`UPDATE posts SET status = 'publishing', locked_at = now() - interval '30 minutes' WHERE id = $1`, [id]);
  const f = fakeMeta();
  const s = await runWorker(db, {env: LIVE, fetch: f});
  assert.equal(s.stale, 1);
  assert.equal((await statusOf(id)).status, 'needs_check');
  assert.equal(f.calls.length, 0);
});

test('posts for a brand with no connected account wait instead of failing', async () => {
  await createPosts(db, {brand: 'Iowa Summer Jam', platforms: ['Facebook'], posts: [{category: 'Lineup', caption: 'Soon', mediaUrl: 'https://e.com/x.jpg', date: '2026-01-01', time: '12:00'}]});
  const [p] = await db.query(`SELECT id FROM posts WHERE brand_id = 'iowa-summer-jam'`);
  await db.query(`UPDATE posts SET status = 'approved' WHERE id = $1`, [p.id]);
  const f = fakeMeta();
  await runWorker(db, {env: LIVE, fetch: f});
  assert.equal((await statusOf(p.id)).status, 'approved');
  const list = (await call(posts, {cookie, query: {brand: 'iowa-summer-jam'}})).body.posts;
  assert.equal(list[0].account_ready, false);
});

test('@djtonedaboss publishes music posts for the artist brand and flyers for the DJ brand', async () => {
  const f = fakeMeta();
  const mk = async (brand, cat) => {
    const at = new Date(Date.now() - 5 * 60000);
    const v = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).formatToParts(at).map(p => [p.type, p.value]));
    await createPosts(db, {brand, platforms: ['Instagram', 'Facebook'], posts: [{category: cat, caption: cat + ' #ToneDaBoss', mediaUrl: 'https://cdn.example.com/' + cat.replace(/ /g, '-') + '.jpg', date: `${v.year}-${v.month}-${v.day}`, time: `${v.hour}:${v.minute}`}]});
    for (const p of await db.query(`SELECT id FROM posts WHERE source->>'category' = $1`, [cat])) { const u = await updatePost(db, p.id, 'approve', {}); assert.equal(u.post?.status, 'approved', JSON.stringify(u)); }
  };
  await mk('Tone Da Boss', 'New single');
  await mk('DJ Tone Da Boss', 'Friday flyer');
  await runWorker(db, {env: LIVE, fetch: f});
  const st = await db.query(`SELECT source->>'category' AS c, platform, status FROM posts WHERE source->>'category' IN ('New single', 'Friday flyer') ORDER BY 1, 2`);
  assert.ok(st.every(r => r.status === 'published'), JSON.stringify(st));
  assert.equal(f.calls.filter(c => c.path === 'igDJ/media').length, 2, 'both brands post through @djtonedaboss');
  assert.equal(f.calls.find(c => c.path === 'pageTDB/photos').params.access_token, 'TDB-TOKEN');
  assert.equal(f.calls.find(c => c.path === 'pageDJ/photos').params.access_token, 'DJ-TOKEN');
});

test('cron endpoint needs the secret; owner can run it while signed in', async () => {
  process.env.CRON_SECRET = 'test-cron-secret';
  assert.equal((await call(cron, {headers: {authorization: 'Bearer wrong'}})).statusCode, 401);
  assert.equal((await call(cron, {headers: {authorization: 'Bearer test-cron-secret'}})).statusCode, 200);
  assert.equal((await call(cron, {method: 'POST', cookie, body: {}})).statusCode, 200);
  delete process.env.CRON_SECRET;
});

test('sign out ends the session', async () => {
  await call(logout, {method: 'POST', cookie, body: {}});
  assert.equal((await call(posts, {cookie})).statusCode, 401);
});
