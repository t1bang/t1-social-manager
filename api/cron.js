// Daily run at about 6 PM Central (see vercel.json): posts the Instagram items in data/schedule.json dated today (Central).
// Does nothing unless LIVE_POSTING is "on" and the Meta settings are present.
import schedule from '../data/schedule.json' with {type: 'json'};
import {checkPost, liveSettings, publishInstagram} from '../lib/meta.mjs';
export default async function handler(req, res) {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({error: 'Not authorized.'});
  const s = liveSettings();
  if (!s.live) return res.status(200).json({posted: 0, reason: 'Live posting is off.'});
  if (!(schedule.platforms || []).includes('Instagram')) return res.status(200).json({posted: 0, reason: 'Instagram is not in this campaign.'});
  const now = new Date();
  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Chicago'}).format(now);
  const posted = [], failed = [];
  for (const post of schedule.posts || []) {
    const check = checkPost(post, ['Instagram'], now);
    if (post.date !== today) continue;
    if (check.problems.length) { failed.push({category: post.category, problems: check.problems}); continue; }
    try { posted.push({category: post.category, id: (await publishInstagram(post, check, s)).id}); }
    catch (e) { failed.push({category: post.category, problems: [e.message]}); }
  }
  res.status(200).json({posted: posted.length, failed});
}
