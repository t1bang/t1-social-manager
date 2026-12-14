// Post checks and Meta Graph API calls for Facebook Pages and Instagram professional accounts.
// Nothing here decides *when* to post; the queue worker (lib/worker.mjs) does that.
import {centralToUtc} from './schedule.mjs';
export const GRAPH = 'https://graph.facebook.com/v22.0';

// Meta answered with an error: the request was refused, so nothing was posted and it is safe to retry.
export class MetaError extends Error {
  constructor(message, info = {}) { super(message); this.name = 'MetaError'; this.info = info; }
}

export const isVideoUrl = url => /\.(mp4|mov|m4v)(\?|#|$)/i.test(String(url || ''));

export function liveSwitch(env = process.env) { return env.LIVE_POSTING === 'on'; }

// A carousel post: 2 to 10 pictures, published as one Instagram carousel or one Facebook post.
export const isCarousel = post => post.media_type === 'carousel' && Array.isArray(post.media_urls) && post.media_urls.length > 1;

// People on a post (see cleanPeople in lib/queue.mjs). Instagram allows 3 collaborators per post.
export function instagramPeople(post) {
  const people = (post.people || []).filter(p => p.instagram);
  return {collaborators: people.filter(p => p.collaborator).slice(0, 3).map(p => p.instagram),
    tags: people.slice(0, 5).map((p, i) => ({username: p.instagram, x: 0.5, y: Math.min(0.9, 0.55 + i * 0.08)}))};
}

// Facebook can't use Instagram @usernames: each @username becomes a Page mention (@[page id]) when we
// know the artist's Facebook Page, otherwise the artist's name.
export function facebookCaption(post) {
  let text = String(post.caption || '');
  for (const p of post.people || []) {
    if (!p.instagram) continue;
    const re = new RegExp(`@${p.instagram.replace(/[.]/g, '\\.')}(?![A-Za-z0-9._])`, 'gi');
    text = text.replace(re, p.facebookPageId ? `@[${p.facebookPageId}]` : (p.name || p.instagram));
  }
  return text;
}

// Checks one post. `platforms` uses the planner's names ('Facebook', 'Instagram').
export function checkPost(post, platforms, now = new Date()) {
  const problems = [], notes = [];
  const caption = String(post.caption || '');
  if (!post.category) problems.push('No category.');
  if (!caption.trim()) problems.push('No caption.');
  if (platforms.includes('Instagram') && caption.length > 2200) problems.push('Caption is over Instagram’s 2,200 characters.');
  if (caption.length > 63206) problems.push('Caption is over Facebook’s limit.');
  const hashtags = caption.match(/(^|\s)#[\p{L}\p{N}_]+/gu) || [];
  if (hashtags.length > 5) problems.push(`Caption has ${hashtags.length} hashtags; keep it to 5.`);
  const mentions = caption.match(/(^|\s)@[A-Za-z0-9._]+/g) || [];
  if (platforms.includes('Instagram') && mentions.length > 20) problems.push('Instagram allows at most 20 @tags in one caption.');
  const slides = Array.isArray(post.mediaUrls) && post.mediaUrls.length > 1 ? post.mediaUrls : null;
  if (slides) {
    if (slides.length > 10) problems.push(`A carousel holds at most 10 pictures; this one has ${slides.length}.`);
    if (!slides.every(u => /^https:\/\/\S+$/.test(u))) problems.push('Every carousel picture needs a public https link.');
    if (slides.some(isVideoUrl)) problems.push('Carousels here are pictures only.');
  } else if (!/^https:\/\/\S+$/.test(post.mediaUrl || '')) problems.push('Needs a public https link to the picture or video.');
  if (platforms.includes('Instagram') && post.containsFamily) problems.push('Family content never goes on Instagram.');
  const video = !slides && (isVideoUrl(post.mediaUrl) || post.mediaType === 'video');
  if (post.song?.work && platforms.includes('Instagram')) notes.push(video
    ? `Instagram: looks for "${post.song.work}" in Meta's royalty-free music; local artists' songs usually aren't there, so put the song in the video itself.`
    : `Instagram only adds music to Reels, so "${post.song.work}" needs this post to be a video.`);
  const at = post.date && post.time ? centralToUtc(post.date, post.time) : new Date(post.scheduledAt);
  if (isNaN(at)) problems.push('Date or time is not valid.');
  else if (at < new Date(now.getTime() - 60 * 60000)) problems.push('That time has already passed.');
  return {problems, notes, video, at};
}

async function readMeta(r) {
  const body = await r.json().catch(() => ({}));
  if (!r.ok || body.error) throw new MetaError(body.error?.message || `Meta returned ${r.status}`, {status: r.status, code: body.error?.code, subcode: body.error?.error_subcode});
  return body;
}

export async function graphPost(path, params, token, f = fetch) {
  return readMeta(await f(`${GRAPH}/${path}`, {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({...params, access_token: token})}));
}

export async function graphGet(path, params, token, f = fetch) {
  return readMeta(await f(`${GRAPH}/${path}?${new URLSearchParams({...params, ...(token ? {access_token: token} : {})})}`));
}

// Facebook Page: publishes right away (the worker calls this when the post is due).
export async function publishFacebook(post, account, token, f = fetch) {
  if (isCarousel(post)) {
    // Upload each picture unpublished (nothing shows yet), then make one post with all of them attached.
    const ids = [];
    for (const url of post.media_urls) ids.push((await graphPost(`${account.external_id}/photos`, {url, published: 'false'}, token, f)).id);
    const attached = Object.fromEntries(ids.map((id, i) => [`attached_media[${i}]`, JSON.stringify({media_fbid: id})]));
    const r = await graphPost(`${account.external_id}/feed`, {message: facebookCaption(post), ...attached}, token, f);
    return {id: r.id};
  }
  const r = post.media_type === 'video' || isVideoUrl(post.media_url)
    ? await graphPost(`${account.external_id}/videos`, {file_url: post.media_url, description: facebookCaption(post)}, token, f)
    : await graphPost(`${account.external_id}/photos`, {url: post.media_url, caption: facebookCaption(post)}, token, f);
  return {id: r.post_id || r.id};
}

const plain = t => String(t || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
// Picks the library track whose title matches the song and whose artist matches the winner.
export function pickLibraryTrack(tracks, song) {
  const work = plain(song?.work), name = plain(song?.name);
  if (!work) return null;
  return (tracks || []).find(t => plain(t.title) === work && (!name || plain(t.display_artist).includes(name) || name.includes(plain(t.display_artist))))
    || (tracks || []).find(t => plain(t.title) === work) || null;
}

// Looks the song up with Meta's Instagram Audio API (royalty-free Sound Collection and original sounds).
export async function findLibraryAudio(song, igUserId, token, f = fetch) {
  if (!song?.work) return null;
  try {
    const body = await graphGet('ig_audio', {audio_type: 'music', user_id: igUserId, search_query: `${song.work} ${song.name || ''}`.trim()}, token, f);
    return pickLibraryTrack(body.audio || body.data || [], song);
  } catch { return null; }
}

// Instagram step 1: create the media container. Videos go out as Reels.
// withPeople = false leaves out collaborators and tags (used when Instagram refused one of them).
export async function createInstagramContainer(post, account, token, f = fetch, {withPeople = true} = {}) {
  const {collaborators, tags} = withPeople ? instagramPeople(post) : {collaborators: [], tags: []};
  const collab = collaborators.length ? {collaborators: JSON.stringify(collaborators)} : {};
  if (isCarousel(post)) {
    // Tags go on the cover slide; collaborators on the carousel itself.
    const children = [];
    for (const [i, url] of post.media_urls.entries()) {
      const item = {image_url: url, is_carousel_item: 'true'};
      if (i === 0 && tags.length) item.user_tags = JSON.stringify(tags);
      children.push((await graphPost(`${account.external_id}/media`, item, token, f)).id);
    }
    const c = await graphPost(`${account.external_id}/media`, {media_type: 'CAROUSEL', children: children.join(','), caption: post.caption, ...collab}, token, f);
    return {containerId: c.id, video: false, track: null, people: collaborators.length + tags.length > 0};
  }
  const video = post.media_type === 'video' || isVideoUrl(post.media_url);
  let params = {image_url: post.media_url, caption: post.caption, ...collab}, track = null;
  if (tags.length) params.user_tags = JSON.stringify(video ? tags.map(t => ({username: t.username})) : tags);
  if (video) {
    params = {media_type: 'REELS', video_url: post.media_url, caption: post.caption, ...collab, ...(tags.length ? {user_tags: JSON.stringify(tags.map(t => ({username: t.username})))} : {})};
    track = await findLibraryAudio(post.source?.song, account.external_id, token, f);
    if (track) params.audio_configuration = JSON.stringify({audio_id: track.audio_id, audio_volume: 100, video_volume: 0});
  }
  const c = await graphPost(`${account.external_id}/media`, params, token, f);
  return {containerId: c.id, video, track: track ? `${track.title} by ${track.display_artist}` : null, people: collaborators.length + tags.length > 0};
}

// Instagram: FINISHED, IN_PROGRESS, ERROR or EXPIRED.
export async function containerStatus(containerId, token, f = fetch) {
  return (await graphGet(containerId, {fields: 'status_code'}, token, f)).status_code;
}

// Instagram step 2: publish a finished container.
export async function publishInstagramContainer(containerId, account, token, f = fetch) {
  return graphPost(`${account.external_id}/media_publish`, {creation_id: containerId}, token, f);
}
