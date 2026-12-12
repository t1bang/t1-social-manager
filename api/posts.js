// The post queue. GET lists posts; POST saves a planner draft as drafts; PATCH edits, approves, cancels or retries one post.
import {route, send} from '../lib/http.mjs';
import {createPosts, listPosts, updatePost} from '../lib/queue.mjs';
export default route(async ({req, res, db, body}) => {
  if (req.method === 'GET') {
    const q = req.query || {};
    return send(res, 200, {posts: await listPosts(db, {brand: q.brand, status: q.status, from: q.from, to: q.to, limit: q.limit})});
  }
  if (req.method === 'POST') {
    const r = await createPosts(db, body);
    return r.error ? send(res, 400, r) : send(res, 201, r);
  }
  const r = await updatePost(db, body.id, body.action, body.fields || {});
  return send(res, r.status, r.error ? {error: r.error, problems: r.problems} : {post: r.post});
}, {methods: ['GET', 'POST', 'PATCH']});
