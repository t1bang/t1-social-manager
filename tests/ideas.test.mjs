import test from 'node:test';
import assert from 'node:assert/strict';
import {freshDb, call, cookieFrom} from './helpers.mjs';
import ideasApi from '../api/ideas.js';
import setup from '../api/auth/setup.js';

const db = await freshDb();
let cookie;
const api = (method, body) => call(ideasApi, {method, cookie, body});

test('ideas need sign-in', async () => {
  assert.equal((await call(ideasApi, {})).statusCode, 401);
  const r = await call(setup, {method: 'POST', body: {username: 'tonedaboss', password: 'correct horse battery staple'}});
  cookie = cookieFrom(r);
});

test("owner's ideas from Dec 14 are on the board, sorted into lists", async () => {
  const r = await call(ideasApi, {cookie});
  assert.equal(r.statusCode, 200);
  const {ideas, lists} = r.body;
  assert.equal(ideas.length, 7);
  assert.deepEqual(lists, ['Alphanumeric Flow', 'POP STAR rollout', 'Victory Lap']);
  const af = ideas.find(i => i.title.startsWith('Alphanumeric Flow'));
  assert.deepEqual([af.effective_date, af.effective_time, af.platforms.length], ['2026-12-14', '18:00', 6]);
  const kc = ideas.find(i => i.title.startsWith('Kansas City'));
  assert.equal(kc.same_day_title, 'Victory Lap — new lyric video release');
  assert.equal(kc.effective_date, null, 'no date until the lyric video gets one');
  const lyric = ideas.find(i => i.title.startsWith('Victory Lap'));
  await api('PATCH', {id: lyric.id, fields: {dueDate: '2027-01-09', dueTime: '17:30'}});
  const kc2 = (await call(ideasApi, {cookie})).body.ideas.find(i => i.id === kc.id);
  assert.deepEqual([kc2.effective_date, kc2.effective_time], ['2027-01-09', '17:30'], 'throwback follows the lyric video date');
});

test('creating and editing ideas checks the input', async () => {
  assert.equal((await api('POST', {title: '  '})).statusCode, 400);
  let r = await api('POST', {title: 'DJ set flyer — Friday', listName: 'DJ gigs', brandId: 'dj-tone-da-boss', platforms: ['instagram', 'facebook']});
  assert.equal(r.statusCode, 201);
  const id = r.body.idea.id;
  assert.equal(r.body.idea.status, 'idea');
  for (const bad of [{platforms: ['myspace']}, {dueDate: '12/20/2026'}, {dueTime: '6pm'}, {brandId: 'nope'}, {mediaUrls: 'http://x.com/a.jpg'}, {sameDayAs: id}, {status: 'queued'}])
    assert.equal((await api('PATCH', {id, fields: bad})).statusCode, 400, JSON.stringify(bad));
  r = await api('PATCH', {id, fields: {dueDate: '2026-12-18', dueTime: '12:00', caption: 'Friday night 🔥', mediaUrls: 'https://cdn.example.com/flyer.jpg'}});
  assert.deepEqual([r.body.idea.due_date, r.body.idea.due_time, r.body.idea.media_urls], ['2026-12-18', '12:00', ['https://cdn.example.com/flyer.jpg']]);
});

test('"same day as" only links to an idea that has its own date', async () => {
  const {ideas} = (await call(ideasApi, {cookie})).body;
  const kc = ideas.find(i => i.title.startsWith('Kansas City'));
  const lyric = ideas.find(i => i.title.startsWith('Victory Lap'));
  const flyer = ideas.find(i => i.title.startsWith('DJ set flyer'));
  assert.equal((await api('PATCH', {id: flyer.id, fields: {sameDayAs: kc.id}})).statusCode, 400, 'kc already follows another idea');
  assert.equal((await api('PATCH', {id: lyric.id, fields: {sameDayAs: flyer.id}})).statusCode, 400, 'others follow the lyric video');
});

test('sending an idea to the queue makes Facebook/Instagram drafts and lists the rest as manual', async () => {
  const {ideas} = (await call(ideasApi, {cookie})).body;
  const task = ideas.find(i => i.kind === 'task');
  assert.match((await api('POST', {action: 'to_queue', id: task.id})).body.error, /task/);
  const teaser = ideas.find(i => i.title.startsWith('POP STAR teaser'));
  assert.match((await api('POST', {action: 'to_queue', id: teaser.id})).body.error, /date/);
  const kc = ideas.find(i => i.title.startsWith('Kansas City'));
  const r = await api('POST', {action: 'to_queue', id: kc.id});
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.created, 2);
  assert.deepEqual(r.body.manual, ['TikTok', 'YouTube', 'X', 'Threads']);
  assert.equal(r.body.idea.status, 'queued');
  const posts = await db.query(`SELECT platform, status, brand_id, source, to_char(scheduled_at AT TIME ZONE 'America/Chicago', 'YYYY-MM-DD HH24:MI') AS at FROM posts ORDER BY platform`);
  assert.deepEqual(posts.map(p => [p.platform, p.status, p.brand_id, p.at]), [['facebook', 'draft', 'tone-da-boss', '2027-01-09 17:30'], ['instagram', 'draft', 'tone-da-boss', '2027-01-09 17:30']]);
  assert.equal(posts[0].source.idea, kc.id);
  assert.equal(posts[0].source.group, 'Victory Lap');
  assert.equal((await api('POST', {action: 'to_queue', id: kc.id})).body.created, 0, 'sending twice adds nothing');
});

test('ideas can be dropped and deleted', async () => {
  const {ideas} = (await call(ideasApi, {cookie})).body;
  const flyer = ideas.find(i => i.title.startsWith('DJ set flyer'));
  assert.equal((await api('PATCH', {id: flyer.id, fields: {status: 'dropped'}})).body.idea.status, 'dropped');
  assert.equal((await api('DELETE', {id: flyer.id})).statusCode, 200);
  assert.equal((await api('DELETE', {id: flyer.id})).statusCode, 404);
});
