import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import http from 'node:http';

export const defaults = { profilesRoot: '/var/lib/agy-profiles', legacyHome: '/root', stateFile: '/var/lib/agy-magpie-usage/state.json', gatewayURL: 'http://127.0.0.1:3425', intervalSeconds: 30 };
export async function calls(home) {
  const root = path.join(home, '.gemini/antigravity-cli/brain');
  let dirs;
  try { dirs = await fs.readdir(root, { withFileTypes: true }); } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const result = [];
  for (const dir of dirs.sort((a,b) => a.name.localeCompare(b.name))) {
    if (!dir.isDirectory()) continue;
    let text;
    try { text = await fs.readFile(path.join(root, dir.name, '.system_generated/logs/transcript_full.jsonl'), 'utf8'); } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    const lines = text.split('\n'); lines.pop();
    const steps = new Map();
    for (const line of lines) {
      let s; try { s = JSON.parse(line); } catch { continue; }
      if (Number.isSafeInteger(s.step_index)) steps.set(s.step_index, s);
    }
    for (const [index,s] of steps) {
      if (s.source !== 'MODEL' || !['input_tokens','output_tokens'].every(k => Number.isSafeInteger(s[k]) && s[k] >= 0)) continue;
      if (!s.input_tokens && !s.output_tokens && !s.cache_read_tokens) continue;
      result.push({session:dir.name,index,step:s});
    }
  }
  return result;
}
export async function records(config) {
  await fs.access(path.join(config.legacyHome,'.gemini/antigravity-cli/brain'));
  const legacy = new Set((await calls(config.legacyHome)).map(r => `${r.session}:${r.index}`));
  const rows = []; let legacySkipped = 0;
  const homes = await fs.readdir(config.profilesRoot,{withFileTypes:true});
  for (const home of homes.sort((a,b)=>a.name.localeCompare(b.name))) {
    if (!home.isDirectory() || !/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(home.name)) continue;
    for (const {session,index,step:s} of await calls(path.join(config.profilesRoot,home.name))) {
      if (legacy.has(`${session}:${index}`)) { legacySkipped++; continue; }
      if (s.status !== 'DONE' || typeof s.created_at !== 'string' || !/(Z|[+-]\d\d:\d\d)$/.test(s.created_at) || !Number.isFinite(Date.parse(s.created_at))) continue;
      const row = {rid:'agy-profile-v1-'+createHash('sha256').update(`${home.name}:${session}:${index}`).digest('hex'),agent:home.name,provider:'antigravity',session,model:s.model || 'agy',t:new Date(s.created_at).toISOString(),status:200,in:s.input_tokens,out:s.output_tokens};
      for (const [k,source] of Object.entries({cache_read:'cache_read_tokens',cache_write:'cache_write_tokens',reasoning:'thinking_tokens'})) if (Number.isSafeInteger(s[source]) && s[source]>=0) row[k]=s[source];
      rows.push(row);
    }
  }
  return {rows,legacySkipped};
}
export async function save(file,value) {
  await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});
  const tmp=file+'.'+randomUUID()+'.tmp';
  try {await fs.writeFile(tmp,JSON.stringify(value),{mode:0o600,flag:'wx'});await fs.rename(tmp,file);} finally {await fs.unlink(tmp).catch(()=>{});}
}
export function postLocal(url,rows,signal) {
  const u=new URL(url);
  if(u.protocol!=='http:' || !['127.0.0.1','localhost','[::1]'].includes(u.hostname) || u.username || u.password) throw new Error('只允许本机 magpie HTTP 地址');
  return new Promise((resolve,reject)=>{
    const req=http.request(u,{method:'POST',headers:{'Content-Type':'application/json'},signal},res=>{
      let body='';res.setEncoding('utf8');res.on('data',chunk=>{body+=chunk;if(body.length>4*1024*1024)req.destroy(new Error('响应过大'));});
      res.on('end',()=>{try{if(res.statusCode!==200)throw new Error(`magpie 返回 HTTP ${res.statusCode}`);resolve(JSON.parse(body));}catch(e){reject(e);}});
    });
    req.on('error',reject);req.setTimeout(30000,()=>req.destroy(new Error('magpie 上报超时')));req.end(JSON.stringify(rows));
  });
}
export function collector(options={}, transport=postLocal) {
  const config={...defaults,...options};
  const u=new URL(config.gatewayURL);
  if(u.protocol!=='http:' || !['127.0.0.1','localhost','[::1]'].includes(u.hostname) || u.username || u.password) throw new Error('只允许本机 magpie HTTP 地址');
  config.intervalSeconds=Math.max(10,Math.min(3600,Number(config.intervalSeconds)||30));
  let flight=null,timer=null,closed=false;
  const abort=new AbortController();
  const status={running:false,paused:false,lastRun:null,lastSuccess:null,error:null,accepted:0,duplicates:0,legacySkipped:0,profiles:{},intervalSeconds:config.intervalSeconds};
  async function readState(){try{return JSON.parse(await fs.readFile(config.stateFile,'utf8'));}catch(e){if(e.code==='ENOENT')return {sent:[]};throw e;}}
  async function run(){
    status.running=true;status.lastRun=new Date().toISOString();
    try {
      const state=await readState();if(!Array.isArray(state.sent))throw new Error('去重状态损坏，已停止上报');
      status.paused=!!state.paused;if(status.paused)return;
      const sent=new Set(state.sent);const {rows,legacySkipped}=await records(config);
      const pending=rows.filter(r=>!sent.has(r.rid));
      status.accepted=0;status.duplicates=0;status.legacySkipped=legacySkipped;status.profiles={};
      for(const r of rows){const p=status.profiles[r.agent]??={recorded:0,pending:0};p.recorded++;if(!sent.has(r.rid))p.pending++;}
      for(let i=0;i<pending.length;i+=500){
        if(closed)throw new Error('插件已停止');
        const batch=pending.slice(i,i+500);const reply=await transport(config.gatewayURL.replace(/\/$/,'')+'/v1/magpie/usage/requests',batch,abort.signal);
        const outcomes=new Map((reply.records||[]).map(r=>[r.rid,r.status]));
        if(batch.some(r=>!['accepted','skipped'].includes(outcomes.get(r.rid))))throw new Error('magpie 未确认全部记录，保留状态等待重试');
        for(const r of batch)sent.add(r.rid);
        status.accepted+=reply.accepted;status.duplicates+=reply.skipped;
        await save(config.stateFile,{...state,sent:[...sent].sort(),updated_at:new Date().toISOString()});
      }
      for(const p of Object.values(status.profiles))p.pending=0;
      status.lastSuccess=new Date().toISOString();status.error=null;
    }catch(e){status.error=e.message;}finally{status.running=false;}
  }
  const sync=()=>{if(closed)return Promise.resolve();if(!flight)flight=run().finally(()=>{flight=null;});return flight;};
  return {status,config,sync,
    start(){if(!timer){void sync();timer=setInterval(()=>void sync(),config.intervalSeconds*1000);}},
    async pause(paused){if(flight)await flight;const state=await readState();await save(config.stateFile,{...state,paused});status.paused=paused;if(!paused)await sync();},
    async stop(){closed=true;clearInterval(timer);abort.abort();if(flight)await flight;}
  };
}
