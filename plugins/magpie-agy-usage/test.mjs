import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {collector,records,save,postLocal} from './collector.mjs';

async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'agy-plugin-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const config={profilesRoot:path.join(root,'profiles'),legacyHome:path.join(root,'legacy'),stateFile:path.join(root,'state.json'),intervalSeconds:30};
 async function write(home,id,index=1,status='DONE'){
  const file=path.join(home,'.gemini/antigravity-cli/brain',id,'.system_generated/logs/transcript_full.jsonl');await fs.mkdir(path.dirname(file),{recursive:true});
  const row={step_index:index,source:'MODEL',status,created_at:'2026-11-25T08:00:00Z',model:'gemini-4-neon',input_tokens:100,output_tokens:20,cache_read_tokens:60,content:'PRIVATE CONTENT',thinking:'PRIVATE THOUGHTS'};
  await fs.writeFile(file,JSON.stringify(row)+'\n');return file;
 }
 await write(config.legacyHome,'old');await write(path.join(config.profilesRoot,'agy1'),'old');
 await write(path.join(config.profilesRoot,'agy1'),'new-1');await write(path.join(config.profilesRoot,'agy2'),'new-2');await write(path.join(config.profilesRoot,'agy3'),'new-3');
 await write(path.join(config.profilesRoot,'agy3'),'running',2,'RUNNING');
 return {config,write};
}
test('account counters, legacy dedup and stable Python-compatible IDs',async t=>{
 const {config}=await fixture(t);const got=await records(config);assert.equal(got.legacySkipped,1);assert.equal(got.rows.length,3);
 assert.deepEqual(got.rows.map(r=>r.agent),['agy1','agy2','agy3']);assert.equal(got.rows[0].rid,'agy-profile-v1-'+createHash('sha256').update('agy1:new-1:1').digest('hex'));
 assert(!JSON.stringify(got).includes('PRIVATE'));assert.equal(got.rows[0].in,100);assert.equal(got.rows[0].cache_read,60);
});
test('imports old state, serializes runs, persists pause and retries failed reports',async t=>{
 const {config}=await fixture(t);const rows=(await records(config)).rows;await save(config.stateFile,{sent:[rows[0].rid]});
 let calls=0,fail=true;const transport=async(_url,batch)=>{calls++;if(fail)throw new Error('offline');return {accepted:batch.length,skipped:0,records:batch.map(r=>({rid:r.rid,status:'accepted'}))};};
 const c=collector(config,transport);t.after(()=>c.stop());
 await Promise.all([c.sync(),c.sync()]);assert.equal(calls,1);assert.equal(c.status.error,'offline');
 assert.equal(JSON.parse(await fs.readFile(config.stateFile)).sent.length,1);
 fail=false;await c.sync();assert.equal(c.status.accepted,2);assert.equal(JSON.parse(await fs.readFile(config.stateFile)).sent.length,3);
 await c.sync();assert.equal(calls,2);await c.pause(true);await c.sync();assert(c.status.paused);assert.equal(calls,2);
 const second=collector(config,transport);await second.sync();assert(second.status.paused);await second.stop();
 await c.pause(false);assert(!c.status.paused);await c.stop();await c.sync();assert.equal(calls,2);
});
test('invalid or missing legacy data and corrupted state stop reporting',async t=>{
 const {config}=await fixture(t);let posted=false;const c=collector(config,async()=>{posted=true;});
 await fs.writeFile(config.stateFile,'broken');await c.sync();assert(c.status.error);assert(!posted);await c.stop();
 await fs.rm(config.legacyHome,{recursive:true});await assert.rejects(records(config));
 assert.throws(()=>collector({...config,gatewayURL:'https://example.com'}));
 assert.throws(()=>postLocal('http://example.com',[]));
});
