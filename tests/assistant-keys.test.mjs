import {test} from 'node:test';
import assert from 'node:assert/strict';
import {issueAssistantKey,revokeAssistantKey,authenticateAssistant,parseAssistantKey,listAssistantKeys} from '../lib/assistant-keys.mjs';

function memoryDb(){
  const rows=new Map();
  return {rows,async query(sql,args=[]){
    if(sql.startsWith('INSERT')){rows.set(args[0],{name:args[0],key_hash:args[1],owner_id:args[2],created_at:'now'});return [];}
    if(sql.startsWith('DELETE')){rows.delete(args[0]);return [];}
    if(sql.startsWith('SELECT'))return [...rows.values()].map(({name,created_at,last_used_at})=>({name,created_at,last_used_at}));
    if(sql.startsWith('UPDATE')){const r=[...rows.values()].find(r=>r.key_hash===args[0]); if(!r)return [];r.last_used_at='now';return [{name:r.name}];}
    throw new Error('Unexpected SQL');
  }};
}
test('issue, authenticate, rotate and revoke individual keys',async()=>{
  const db=memoryDb();
  const key=await issueAssistantKey(db,'Claude','owner');
  assert.equal(parseAssistantKey('Bearer '+key),key);
  assert.notEqual(db.rows.get('Claude').key_hash,key);
  assert.equal(db.rows.get('Claude').key_hash.length,64);
  assert.equal(await authenticateAssistant(db,key),'Claude');
  assert.equal((await listAssistantKeys(db)).find(r=>r.name==='Claude').active,true);
  const next=await issueAssistantKey(db,'Claude','owner');
  assert.notEqual(next,key);
  assert.equal(await authenticateAssistant(db,key),null);
  assert.equal(await authenticateAssistant(db,next),'Claude');
  const muse=await issueAssistantKey(db,'Muse','owner');
  await revokeAssistantKey(db,'Claude');
  assert.equal(await authenticateAssistant(db,next),null);
  assert.equal(await authenticateAssistant(db,muse),'Muse');
  assert.equal((await listAssistantKeys(db)).find(r=>r.name==='Claude').active,false);
  assert.equal(parseAssistantKey('Bearer abc'),null);
  await assert.rejects(issueAssistantKey(db,'Unknown','owner'));
});
