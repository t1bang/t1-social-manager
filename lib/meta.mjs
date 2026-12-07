// Checks posts and, only when live posting is switched on, sends them to Facebook and Instagram through Meta's Graph API.
import {centralToUtc} from './schedule.mjs';
const GRAPH = 'https://graph.facebook.com/v22.0';
export function liveSettings(env = process.env) {
  const missing = ['META_PAGE_TOKEN', 'FB_PAGE_ID', 'IG_USER_ID'].filter(k => !env[k]);
  return {live: env.LIVE_POSTING === 'on' && missing.length === 0, switchedOn: env.LIVE_POSTING === 'on', missing,
    token: env.META_PAGE_TOKEN, pageId: env.FB_PAGE_ID, igUserId: env.IG_USER_ID};
}
export function checkPost(post, platforms, now = new Date()) {
  const problems = [], notes = [];
  const caption = String(post.caption || '');
  if (!post.category) problems.push('No category.');
  if (!caption) problems.push('No caption.');
  if (caption.length > 2200) problems.push('Caption is over Instagram’s 2,200 characters.');
  const hashtags = caption.match(/(^|\s)#[\p{L}\p{N}_]+/gu) || [];
  if (hashtags.length > 5) problems.push(`Caption has ${hashtags.length} hashtags; keep it to 5.`);
  const mentions = caption.match(/(^|\s)@[A-Za-z0-9._]+/g) || [];
  if (mentions.length > 20) problems.push('Instagram allows at most 20 @tags in one caption.');
  if (!/^https:\/\//.test(post.mediaUrl || '')) problems.push('Needs a public https link to the picture or video.');
  const video = /\.(mp4|mov)(\?|$)/i.test(post.mediaUrl || '') || post.mediaType === 'video';
  if (post.song) notes.push(video
    ? `Instagram: "${post.song.work}" by ${post.song.name} gets added from Instagram's music library if it's there.`
    : `Instagram only adds library music to Reels, so "${post.song.work}" needs this post to be a video.`);
  const at = centralToUtc(post.date, post.time);
  if (isNaN(at)) problems.push('Date or time is not valid.');
  else if (platforms.includes('Facebook')) {
    const lead = (at - now) / 60000;
    if (lead < 10) problems.push('Facebook needs at least 10 minutes’ notice to schedule.');
    if (lead > 30 * 24 * 60) problems.push('Facebook can only schedule up to 30 days ahead.');
  }
  return {problems, notes, video, at};
}
async function graph(path, params, token) {
  const r = await fetch(`${GRAPH}/${path}`, {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({...params, access_token: token})});
  const body = await r.json().catch(() => ({}));
  if (!r.ok || body.error) throw new Error(body.error?.message || `Meta returned ${r.status}`);
  return body;
}
async function waitForContainer(id, token) {
  for (let i = 0; i < 30; i++) {
    const r = await fetch(`${GRAPH}/${id}?fields=status_code&access_token=${encodeURIComponent(token)}`);
    const s = (await r.json()).status_code;
    if (s === 'FINISHED') return;
    if (s === 'ERROR' || s === 'EXPIRED') throw new Error('Instagram could not process the video.');
    await new Promise(res => setTimeout(res, 5000));
  }
  throw new Error('Instagram is still processing the video; try again shortly.');
}
export async function scheduleFacebook(post, check, s) {
  const when = Math.floor(check.at.getTime() / 1000);
  return check.video
    ? graph(`${s.pageId}/videos`, {file_url: post.mediaUrl, description: post.caption, published: 'false', scheduled_publish_time: String(when)}, s.token)
    : graph(`${s.pageId}/photos`, {url: post.mediaUrl, caption: post.caption, published: 'false', scheduled_publish_time: String(when)}, s.token);
}
const plain = t => String(t || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
// Picks the library track whose title matches the song and whose artist matches the winner.
export function pickLibraryTrack(tracks, song) {
  const work = plain(song?.work), name = plain(song?.name);
  if (!work) return null;
  return (tracks || []).find(t => plain(t.title) === work && (!name || plain(t.display_artist).includes(name) || name.includes(plain(t.display_artist))))
    || (tracks || []).find(t => plain(t.title) === work) || null;
}
// Looks the song up in Instagram's music library (Instagram Audio API). Returns null when it isn't there.
export async function findLibraryAudio(song, s) {
  if (!song?.work) return null;
  const q = new URLSearchParams({audio_type: 'music', user_id: s.igUserId, search_query: `${song.work} ${song.name || ''}`.trim(), access_token: s.token});
  const r = await fetch(`${GRAPH}/ig_audio?${q}`);
  const body = await r.json().catch(() => ({}));
  if (!r.ok || body.error) return null;
  return pickLibraryTrack(body.audio || body.data || [], song);
}
export async function publishInstagram(post, check, s) {
  let params = {image_url: post.mediaUrl, caption: post.caption}, track = null;
  if (check.video) {
    params = {media_type: 'REELS', video_url: post.mediaUrl, caption: post.caption};
    track = await findLibraryAudio(post.song, s);
    if (track) params.audio_configuration = JSON.stringify({audio_id: track.audio_id, audio_volume: 100, video_volume: 0});
  }
  const container = await graph(`${s.igUserId}/media`, params, s.token);
  if (check.video) await waitForContainer(container.id, s.token);
  const published = await graph(`${s.igUserId}/media_publish`, {creation_id: container.id}, s.token);
  return {...published, song: track ? `${track.title} by ${track.display_artist}` : null};
}
