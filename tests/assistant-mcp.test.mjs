import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {assistantClient,dispatch,validateDraft} from '../lib/assistant-mcp.mjs';
import {centralToUtc} from '../lib/schedule.mjs';

const key='a'.repeat(43);
const env={T1_ASSISTANT_CLAUDE_SHA256:createHash('sha256').update(key).digest('hex')};
const draft={brand:'Iowa Music Awards',platforms:['instagram','facebook'],posts:[{category:'Fan voting',caption:'Vote today!',date:'2027-01-01',time:'18:00',containsFamily:false,mediaUrl:'https://example.com/image.png'}]};
const now=new Date('2026-12-22T01:00:00Z');
test('no credentials, wrong credentials and disabled keys are rejected',()=>{
  assert.equal(assistantClient(undefined,env),null);
  assert.equal(assistantClient('Bearer '+key,{}),null);
  assert.equal(assistantClient('Bearer '+'b'.repeat(43),env),null);
  assert.equal(assistantClient('Bearer '+key,env),'CLAUDE');
});
test('validate brand, future date, media and privacy',()=>{
  assert.equal(validateDraft(draft,centralToUtc,now),null);
  for (const change of [{date:'2026-02-30'},{date:'2026-12-01'},{containsFamily:true},{mediaUrl:'http://example.com/a.png'},{mediaUrl:''}]){
    assert.ok(validateDraft({...draft,posts:[{...draft.posts[0],...change}]},centralToUtc,now));
  }
  assert.ok(validateDraft({...draft,refresh:true},centralToUtc,now));
});
test('MCP tools expose draft only, notifications never write',async()=>{
  let count=0;
  const deps={centralToUtc,now:()=>now,create:async()=>{count++;return {created:2,skipped:0};}};
  const list=await dispatch({jsonrpc:'2.0',id:1,method:'tools/list'},deps);
  assert.deepEqual(list.result.tools.map(t=>t.name),['list_schedule','create_schedule_drafts']);
  assert.equal(await dispatch({jsonrpc:'2.0',method:'tools/call',params:{name:'create_schedule_drafts',arguments:draft}},deps),null);
  const msg={jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'create_schedule_drafts',arguments:draft}};
  const out=await dispatch(msg,deps);
  assert.equal(JSON.parse(out.result.content[0].text).status,'draft');
  assert.equal(count,1);
  assert.equal((await dispatch({...msg,params:{name:'approve',arguments:draft}},deps)).error.code,-32602);
  assert.equal(count,1);
});
test('listing hides family captions',async()=>{
  const out=await dispatch({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'list_schedule',arguments:{brand:'Iowa Music Awards'}}},{list:async()=>[{id:'x',contains_family:true,caption:'private'}]});
  assert.equal(JSON.parse(out.result.content[0].text).posts[0].caption,'[private family content]');
});
