import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { collector } from './collector.mjs';

export default async function AGYProfileUsage(_input, options={}) {
  const worker=collector(options);
  const key=randomBytes(24).toString('hex');
  const html=readFileSync(new URL('./page/service.html',import.meta.url),'utf8').replaceAll('__CAPABILITY__',key);
  let retry=null,server=null,stopped=false;
  function listen(){
    if(stopped)return;
    server=http.createServer(async(req,res)=>{
      if(!['127.0.0.1:17912','localhost:17912'].includes(req.headers.host)){res.writeHead(403);res.end();return;}
      res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
      if(req.headers.origin==='null'){res.setHeader('Access-Control-Allow-Origin','null');res.setHeader('Access-Control-Allow-Headers','X-AGY-Usage');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');}
      if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
      const route=new URL(req.url,'http://127.0.0.1:17912').pathname;
      if(route==='/' && req.method==='GET'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
      if(req.headers['x-agy-usage']!==key){res.writeHead(403);res.end();return;}
      try{
        if(req.method==='POST' && route==='/sync')await worker.sync();
        else if(req.method==='POST' && route==='/pause')await worker.pause(true);
        else if(req.method==='POST' && route==='/resume')await worker.pause(false);
        else if(!(req.method==='GET' && route==='/status')){res.writeHead(404);res.end();return;}
        res.setHeader('Content-Type','application/json');res.end(JSON.stringify({...worker.status,profilesRoot:worker.config.profilesRoot,legacyHome:worker.config.legacyHome}));
      }catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:e.message}));}
    });
    server.on('error',e=>{if(e.code==='EADDRINUSE'){retry=setTimeout(listen,3000);retry.unref();}else console.error('[agy-profile-usage]',e.message);});
    server.listen(17912,'127.0.0.1',()=>{worker.start();console.error('[agy-profile-usage] 插件采集已启动');});
  }
  listen();
  process.once('exit',()=>{stopped=true;clearTimeout(retry);void worker.stop();server?.close();});
  return {};
}
