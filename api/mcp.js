import {dispatch} from '../lib/assistant-mcp.mjs';
import {parseAssistantKey,authenticateAssistant} from '../lib/assistant-keys.mjs';
import {getDb} from '../lib/db.mjs';
import {brandId,createPosts,listPosts} from '../lib/queue.mjs';
import {centralToUtc} from '../lib/schedule.mjs';

export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  if (req.headers.origin && req.headers.origin!=='https://social.t1entertainment.com') return res.status(403).json({error:'Origin not allowed.'});
  const key=parseAssistantKey(req.headers.authorization);
  if (!key) {
    res.setHeader('WWW-Authenticate','Bearer realm="T1 Social"');
    return res.status(401).json({error:'Connect using a scoped assistant key.'});
  }
  if (req.method!=='POST') {
    res.setHeader('Allow','POST');
    return res.status(405).end();
  }
  if (!/^application\/json\b/i.test(req.headers['content-type']||'')) return res.status(415).json({error:'JSON required.'});
  let message;
  try {
    const raw=typeof req.body==='string'?req.body:JSON.stringify(req.body);
    if (!raw || Buffer.byteLength(raw)>128*1024) return res.status(413).json({error:'Request too large.'});
    message=JSON.parse(raw);
  } catch {return res.status(400).json({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}});}
  try {
    const db=await getDb();
    const client=await authenticateAssistant(db,key);
    if (!client) {res.setHeader('WWW-Authenticate','Bearer realm="T1 Social"');return res.status(401).json({error:'Invalid or revoked assistant key.'});}
    const out=await dispatch(message,{
      centralToUtc,
      list:async brand=>{const id=await brandId(db,brand);return id?listPosts(db,{brand:id,limit:300}):[];},
      create:async draft=>createPosts(db,draft)
    });
    if (out===null) return res.status(202).end();
    return res.status(200).json(out);
  } catch {
    // Never log request bodies, authorization headers, or private post data.
    return res.status(500).json({jsonrpc:'2.0',id:message?.id??null,error:{code:-32603,message:'T1 Social could not complete the request.'}});
  }
}
