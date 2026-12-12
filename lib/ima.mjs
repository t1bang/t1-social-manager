// Shared IMA helpers, used by the page, the publish API and the data script.
const aliases = {
  'female singer': 'female vocalist', 'r&b singer': 'rnb artist', 'r&b artist': 'rnb artist', 'hip hop artist': 'hip-hop artist',
  'christian artists': 'christian artist', 'dj': 'dj', 'accoustic': 'acoustic artist', 'music video': 'video', 'legacy': 'legacy award',
  'lifetime achievement award': 'lifetime achievement', 'lifetime achivevement award': 'lifetime achievement',
  'iowa summer jam performance': 'iowa summer jam', 'world impact award': 'world impact', 'group/duo': 'group', 'duo': 'group',
  'big bang foundation presents: legacy award': 'legacy award', 'riverside casino presents: lifetime achievement award': 'lifetime achievement',
  't1 performer': 'performer', 'event': 'event', 'female rapper': 'female rapper'
};
export function categoryKey(name) {
  let s = String(name || '').trim().replace(/\s*\(.*$/, '').replace(/^best /i, '').replace(/ of the year$/i, '').toLowerCase().replace(/\s+/g, ' ');
  if (/^album/.test(s)) return 'album';
  s = s.replace(/^adult contemporary hiphop$/, 'adult contemporary hip hop');
  return aliases[s] || s;
}
const reserved = new Set(['p', 'reel', 'reels', 'stories', 'explore', 'tv', 'share']);
function firstSegment(url, host) {
  try { const u = new URL(String(url).trim()); if (!u.hostname.endsWith(host)) return ''; return decodeURIComponent(u.pathname.split('/').filter(Boolean)[0] || ''); } catch { return ''; }
}
export function instagramHandle(url) {
  const seg = firstSegment(url, 'instagram.com').replace(/^@/, '');
  return /^[A-Za-z0-9._]{1,30}$/.test(seg) && !reserved.has(seg.toLowerCase()) ? seg : '';
}
export function tiktokHandle(url) {
  const seg = firstSegment(url, 'tiktok.com');
  return /^@[A-Za-z0-9._]{2,24}$/.test(seg) ? seg.slice(1) : '';
}
const songCategories = ['single', 'collaboration', 'inspirational song', 'hip-hop single', 'r&b single', 'video', 'album'];
// Picks the past winner whose song goes with a category's post: that category's most recent winner with a known song,
// otherwise a known winning song, rotated by index so posts don't all use the same track.
export function winnerSong(publicData, key, index = 0) {
  const own = publicData.pastWinners.filter(w => w.key === key);
  const withSong = own.find(w => w.work);
  if (withSong) return {...withSong, from: 'this category'};
  const norm = n => String(n).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
  for (const winner of own) {
    const sameArtist = publicData.pastWinners.find(w => w.work && norm(w.name).startsWith(norm(winner.name)) && norm(winner.name).length > 3);
    if (sameArtist) return {...sameArtist, from: `${winner.name}, ${winner.year} winner here`};
  }
  const pool = publicData.pastWinners.filter(w => w.work && songCategories.includes(w.key));
  const pick = pool[index % pool.length];
  return pick ? {...pick, from: 'another category', categoryWinner: own[0] || null} : null;
}
export const defaultHashtags = ['#IowaMusicAwards', '#IowaMusic', '#IowaArtists', '#SupportLocalMusic', '#T1Entertainment'];
export function buildCaption({title, entrants = [], song, voteUrl, hashtags = defaultHashtags}) {
  const tags = entrants.map(e => e.instagram ? '@' + e.instagram : e.name);
  const lines = [`${title.toUpperCase()} 🏆`, '', `The ${title} race at this year's Iowa Music Awards is on.`];
  if (tags.length) lines.push('', 'Under consideration:', tags.join(' '));
  if (song) lines.push('', `🎵 Soundtrack: "${song.work}" by ${song.name}, ${song.year} IMA winner`);
  lines.push('', `Show your favorite some love: ${voteUrl}`, '', hashtags.slice(0, 5).join(' '));
  return lines.join('\n');
}
export function buildCampaign(publicData, entrantData, options = {}) {
  const only = options.categories ? new Set(options.categories) : null;
  return publicData.categories.filter(c => !only || only.has(c.title)).map((c, i) => {
    const entrants = entrantData?.byCategory?.[c.key] || [];
    const song = winnerSong(publicData, c.key, i);
    return {category: c.title, group: c.group, entrants, song,
      caption: buildCaption({title: c.title, entrants, song, voteUrl: publicData.voteUrl, hashtags: options.hashtags}),
      mediaUrl: ''};
  });
}
