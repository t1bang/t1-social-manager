// Stateless, bearer-authenticated MCP subset for drafts and queue status only.
// The owner dashboard remains the only place to approve posts.
import {createHash, timingSafeEqual} from 'node:crypto';

const CLIENTS = ['CLAUDE', 'CHATGPT', 'MUSE'];
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
const brands = ['T1 Entertainment','Iowa Music Awards','Iowa Summer Jam','Tone Da Boss','DJ Tone Da Boss','Big Bang Foundation'];

export function assistantClient(header, env = process.env) {
  const m = /^Bearer ([A-Za-z0-9_-]{43,128})$/i.exec(String(header || ''));
  if (!m) return null;
  const digest = createHash('sha256').update(m[1]).digest();
  for (const client of CLIENTS) {
    const hash = env['T1_ASSISTANT_' + client + '_SHA256'];
    if (/^[0-9a-f]{64}$/i.test(hash || '') && timingSafeEqual(digest, Buffer.from(hash, 'hex'))) return client;
  }
  return null;
}

const brandField = {type:'string', enum:brands};
const tools = [
  {name:'list_schedule',description:'List existing posts by brand before creating drafts. Dates in results are UTC. Status approved means queued for publishing, not necessarily published.',
    inputSchema:{type:'object',properties:{brand:brandField},required:['brand'],additionalProperties:false},
    annotations:{readOnlyHint:true,openWorldHint:false}},
  {name:'create_schedule_drafts',description:'Save proposed future posts in America/Chicago time as drafts, subject to owner approval in T1 Social. This does not publish or approve posts.',
    inputSchema:{type:'object',properties:{brand:brandField,platforms:{type:'array',items:{type:'string',enum:['facebook','instagram']},minItems:1,maxItems:2},posts:{type:'array',minItems:1,maxItems:20,items:{type:'object',properties:{category:{type:'string'},caption:{type:'string'},date:{type:'string',description:'YYYY-MM-DD Central'},time:{type:'string',description:'HH:MM Central, 24 hour'},mediaUrl:{type:'string',description:'HTTPS link to cleared media'},containsFamily:{type:'boolean',description:'True if any family content appears'}},required:['category','caption','date','time','containsFamily'],additionalProperties:false}}},required:['brand','platforms','posts'],additionalProperties:false},
    annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}}
];
const result = (id, value) => ({jsonrpc:'2.0',id,result:value});
const error = (id, code, message) => ({jsonrpc:'2.0',id:id??null,error:{code,message}});
const output = (obj, isError = false) => ({content:[{type:'text',text:JSON.stringify(obj)}],isError});
const isObject = x => x && typeof x === 'object' && !Array.isArray(x);
const hasOnly = (x, keys) => isObject(x) && Object.keys(x).every(k => keys.includes(k));
const validUrl = s => {try {const u = new URL(s);return u.protocol==='https:' && !u.username && !u.password && s.length<=2048;} catch {return false;}};

export function validateDraft(a, centralToUtc, now = new Date()) {
  if (!hasOnly(a,['brand','platforms','posts']) || !brands.includes(a.brand)) return 'Choose a supported brand.';
  if (!Array.isArray(a.platforms) || !a.platforms.length || a.platforms.length>2 || new Set(a.platforms).size!==a.platforms.length || a.platforms.some(p=>!['facebook','instagram'].includes(p))) return 'Choose Facebook and/or Instagram once each.';
  if (!Array.isArray(a.posts) || !a.posts.length || a.posts.length>20) return 'Supply 1–20 posts.';
  for (const p of a.posts) {
    if (!hasOnly(p,['category','caption','date','time','mediaUrl','containsFamily']) ||
        typeof p.category!=='string' || !p.category.trim() || p.category.length>200 ||
        typeof p.caption!=='string' || !p.caption.trim() || p.caption.length>2200 ||
        typeof p.containsFamily!=='boolean') return 'Each post needs a category, caption, and explicit family-content flag.';
    if (p.containsFamily && a.platforms.includes('instagram')) return 'Family content is not permitted on Instagram.';
    if (typeof p.date!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.date) ||
        typeof p.time!=='string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time)) return 'Use YYYY-MM-DD and HH:MM Central.';
    const day = new Date(p.date+'T00:00:00Z');
    if (!Number.isFinite(+day) || day.toISOString().slice(0,10)!==p.date) return 'Invalid calendar date.';
    try {
      const at=centralToUtc(p.date,p.time);
      const local=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(at);
      if (!Number.isFinite(+at) || at<=now || local!==p.date+' '+p.time) return 'Use a valid future Central time.';
    } catch {return 'Use a valid future Central time.';}
    if (p.mediaUrl!==undefined && (typeof p.mediaUrl!=='string'||!validUrl(p.mediaUrl))) return 'Media must be an HTTPS URL.';
    if (a.platforms.includes('instagram') && !p.mediaUrl) return 'Instagram requires cleared media.';
  }
  return null;
}

export async function dispatch(message, deps) {
  if (!isObject(message) || message.jsonrpc!=='2.0' || typeof message.method!=='string') return error(message?.id,-32600,'Invalid request');
  const {id,method,params} = message;
  if (id===undefined) return null; // notifications never execute mutations
  if (!['string','number'].includes(typeof id) && id!==null) return error(null,-32600,'Invalid ID');
  if (method==='initialize') return result(id,{protocolVersion:VERSIONS.includes(params?.protocolVersion)?params.protocolVersion:VERSIONS[0],capabilities:{tools:{}},serverInfo:{name:'T1 Social Manager',version:'0.1.0'},instructions:'List schedule before saving; save only drafts. Do not claim approval or publication.'});
  if (method==='ping') return result(id,{});
  if (method==='tools/list') return result(id,{tools});
  if (method!=='tools/call') return error(id,-32601,'Method not found');
  const a=params?.arguments;
  if (params?.name==='list_schedule') {
    if (!hasOnly(a,['brand']) || !brands.includes(a.brand)) return result(id,output({error:'Choose a supported brand.'},true));
    const posts=await deps.list(a.brand);
    return result(id,output({posts:posts.map(p=>({id:p.id,platform:p.platform,status:p.status,scheduled_at:p.scheduled_at,category:p.source?.category||'',caption:p.contains_family?'[private family content]':p.caption})),note:'Schedule status is not a publishing receipt.'}));
  }
  if (params?.name==='create_schedule_drafts') {
    const bad=validateDraft(a,deps.centralToUtc,deps.now?.()||new Date());
    if (bad) return result(id,output({error:bad},true));
    const r=await deps.create(a);
    return result(id,output(r.error?{error:r.error}:{...r,status:'draft',approvalRequired:true},!!r.error));
  }
  return error(id,-32602,'Unknown tool');
}
