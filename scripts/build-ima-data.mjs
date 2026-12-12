// Builds the IMA data the social manager uses, from the Iowa Music Awards site's content folder.
// Usage: node scripts/build-ima-data.mjs <path to iowa-music-awards/content>
// Writes data/ima-public.json (categories and past winners, safe for the public repo)
// and data/ima-entrants.json (2026 entrants and their social handles; kept out of git).
import {readFileSync, writeFileSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {categoryKey, instagramHandle, tiktokHandle} from '../lib/ima.mjs';

const src = process.argv[2];
if (!src) { console.error('Pass the path to the iowa-music-awards content folder.'); process.exit(1); }
const read = name => JSON.parse(readFileSync(join(src, name), 'utf8'));
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

const guide = read('categories.json');
const winners = read('winners.json');
const details = read('artist-details.json');
const considerations = read('imported-considerations.json');

const categories = guide.map(c => ({title: c.title, group: c.group, key: categoryKey(c.title)}));
const keys = new Set(categories.map(c => c.key));

const pastWinners = winners
  .map(w => ({year: w.year, category: w.category, key: categoryKey(w.category), name: w.name,
    work: String(w.work || '').replace(/^"|"$/g, ''), spotify: (details[w.slug]?.spotify || '').split('?')[0]}))
  .sort((a, b) => b.year - a.year);

const listed = value => { if (Array.isArray(value)) return value; try { return JSON.parse(String(value).replace(/'/g, '"')); } catch { return [value]; } };
const byKey = new Map();
const unmatched = new Map();
for (const p of considerations) {
  const cats = [...new Set([p.category, ...listed(p.categories)].filter(Boolean).map(categoryKey))];
  for (const key of cats) {
    if (!keys.has(key)) { unmatched.set(key, (unmatched.get(key) || 0) + 1); continue; }
    const list = byKey.get(key) || [];
    if (list.some(e => e.name.toLowerCase() === p.name.toLowerCase())) continue;
    list.push({name: p.name, instagram: instagramHandle(p.instagram), tiktok: tiktokHandle(p.tiktok)});
    byKey.set(key, list);
  }
}

writeFileSync(join(out, 'ima-public.json'), JSON.stringify({season: 2026, voteUrl: 'https://www.iowamusicawards.com/vote', categories, pastWinners}, null, 1) + '\n');
writeFileSync(join(out, 'ima-entrants.json'), JSON.stringify({season: 2026, source: 'IMA site content export', builtAt: new Date().toISOString(), byCategory: Object.fromEntries(byKey)}, null, 1) + '\n');
console.log('categories', categories.length, 'winners', pastWinners.length, 'categories with entrants', byKey.size);
console.log('entrant categories not in the current list:', JSON.stringify(Object.fromEntries(unmatched)));
