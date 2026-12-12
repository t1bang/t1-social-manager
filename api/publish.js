// Checks a planner draft and reports problems. Never posts: publishing only happens through the approved queue.
import {route, send} from '../lib/http.mjs';
import {checkPost, liveSwitch} from '../lib/meta.mjs';
export default route(async ({res, body}) => {
  const {platforms = [], posts = []} = body;
  if (!Array.isArray(posts) || !posts.length) return send(res, 400, {error: 'No posts to check.'});
  const results = posts.map(post => {
    const check = checkPost(post, platforms);
    return {category: post.category, when: `${post.date} ${post.time} Central`, problems: check.problems, notes: check.notes};
  });
  const ready = results.filter(r => !r.problems.length).length;
  return send(res, 200, {mode: 'test (nothing was posted)', liveSwitchedOn: liveSwitch(), ready, needWork: results.length - ready, results});
}, {methods: ['POST']});
