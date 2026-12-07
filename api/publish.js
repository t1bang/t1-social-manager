// POST a campaign ({platforms, posts}). Without live posting switched on, this only checks the posts and reports what it would do.
import {checkPost, liveSettings, scheduleFacebook} from '../lib/meta.mjs';
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({error: 'Send the campaign with POST.'});
  const {platforms = [], posts = [], dryRun = true} = req.body || {};
  if (!Array.isArray(posts) || !posts.length) return res.status(400).json({error: 'No posts to check.'});
  const s = liveSettings();
  const live = s.live && dryRun === false;
  const now = new Date();
  const results = [];
  for (const post of posts) {
    const check = checkPost(post, platforms, now);
    const row = {category: post.category, when: `${post.date} ${post.time} Central`, problems: check.problems, notes: check.notes, actions: []};
    if (platforms.includes('Facebook')) row.actions.push('Facebook: schedule for ' + row.when);
    if (platforms.includes('Instagram')) row.actions.push('Instagram: goes out in the 6 PM Central run on ' + post.date);
    if (live && !check.problems.length) {
      try {
        if (platforms.includes('Facebook')) row.facebook = (await scheduleFacebook(post, check, s)).id;
      } catch (e) { row.problems.push(e.message); }
    }
    results.push(row);
  }
  const ready = results.filter(r => !r.problems.length).length;
  res.status(200).json({mode: live ? 'live' : 'test (nothing was posted)', liveSwitchedOn: s.switchedOn, missingSettings: s.missing, ready, needWork: results.length - ready, results});
}
