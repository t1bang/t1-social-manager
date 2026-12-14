// Ideas board. GET lists ideas and lists; POST creates an idea (or {action:'to_queue', id} sends one to the queue);
// PATCH {id, fields} edits; DELETE {id} removes.
import {route, send} from '../lib/http.mjs';
import {createIdea, deleteIdea, listIdeas, sendToQueue, updateIdea} from '../lib/ideas.mjs';
export default route(async ({req, res, db, body}) => {
  if (req.method === 'GET') return send(res, 200, await listIdeas(db));
  let r;
  if (req.method === 'POST') r = body.action === 'to_queue' ? await sendToQueue(db, body.id) : await createIdea(db, body.fields || body);
  else if (req.method === 'PATCH') r = await updateIdea(db, body.id, body.fields || {});
  else r = await deleteIdea(db, body.id);
  const {status, ...out} = r;
  return send(res, status, out);
}, {methods: ['GET', 'POST', 'PATCH', 'DELETE']});
