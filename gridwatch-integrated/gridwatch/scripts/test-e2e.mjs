// Exercises the built Next application against a local PostgreSQL RPC fixture.
// Does not read .env files, contact Supabase, or write production data.
import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url);
const pg=new PGlite();
const listen=server=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve(server.address().port));});
await pg.exec('create role anon;create role authenticated;create role service_role bypassrls;');
for(const file of (await readdir(new URL('supabase/migrations/',root))).filter(f=>f.endsWith('.sql')).sort()){
 await pg.exec('begin;'+await readFile(new URL('supabase/migrations/'+file,root),'utf8')+';commit;');
}
await pg.exec('set role service_role');
const fixture=createServer(async(req,res)=>{
 try{
  assert.equal(req.headers.apikey,'sb_secret_local_e2e_only');
  const name=req.url?.match(/^\/rest\/v1\/rpc\/(dc_[a-z_]+)$/)?.[1];assert.ok(name);
  let raw='';for await(const chunk of req)raw+=chunk;
  const params=JSON.parse(raw||'{}'),keys=Object.keys(params);
  assert.ok(keys.every(k=>/^p_[a-z_]+$/.test(k)));
  const result=await pg.query(`select public.${name}(${keys.map((k,i)=>`${k}=>$${i+1}`).join(',')}) as data`,Object.values(params).map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v));
  res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(result.rows[0].data));
 }catch{res.writeHead(500,{'content-type':'application/json'});res.end('{"error":"local_fixture_error"}');}
});
const fixturePort=await listen(fixture);
const reservation=createServer();const appPort=await listen(reservation);await new Promise(r=>reservation.close(r));
const base=`http://127.0.0.1:${appPort}`;
const child=spawn(process.execPath,[fileURLToPath(new URL('node_modules/next/dist/bin/next',root)),'start','--hostname','127.0.0.1','--port',String(appPort)],{
 cwd:root,env:{...process.env,NEXT_PUBLIC_API_URL:'',SUPABASE_URL:`http://127.0.0.1:${fixturePort}`,SUPABASE_SECRET_KEY:'sb_secret_local_e2e_only',DEVICE_TOKEN:'local-e2e-device',ADMIN_PASSWORD:'local-e2e-admin',SESSION_SECRET:'local-e2e-session',PUBLIC_READ:'true'},stdio:['ignore','pipe','pipe']
});
let output='';for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{output=(output+chunk).slice(-6000);});
const request=(path,method='GET',body,headers={})=>fetch(base+path,{method,headers:{...(body?{'content-type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(8000)});
try{
 let ready=false;
 for(let i=0;i<150;i++){try{if((await request('/api/health')).ok){ready=true;break;}}catch{}if(child.exitCode!==null)throw Error(output);await new Promise(r=>setTimeout(r,100));}
 assert.ok(ready,'Built application did not become ready: '+output);
 assert.equal((await (await request('/api/health')).json()).database,'connected');
 assert.equal((await request('/dashboard')).status,200);
 assert.equal((await request('/login')).status,404);
 console.log('PASS public dashboard, no login page, real Next route health');
 const packet={kanal:[1,2,3,4].map(ch=>({ch,v:12,i:ch/10,p:ch*1.2})),led_on:false,relay_on:{relay1:false,relay2:false,relay3:false,relay4:false}};
 assert.equal((await request('/api/ingest','POST',packet,{'x-device-token':'wrong'})).status,401);
 assert.equal((await request('/api/ingest','POST',packet,{'x-device-token':'local-e2e-device'})).status,200);
 let state=await (await request('/api/pengukuran')).json();assert.equal(state.data.length,4);assert.equal(state.status.online,true);assert.ok(Math.abs(state.data[0].power_w-1.2)<0.0001);
 console.log('PASS device token, four sensor channels stored and readable');
 assert.equal((await request('/api/perintah','POST',{target:'relay1',nilai:true})).status,401);
 const {token}=await (await request('/api/login','POST',{password:'local-e2e-admin'})).json();assert.equal(typeof token,'string');
 const command=await request('/api/perintah','POST',{target:'relay1',nilai:true},{authorization:`Bearer ${token}`});assert.equal(command.status,200);
 state=await (await request('/api/pengukuran')).json();assert.equal(state.perintah.relay1,true);assert.equal(state.channels[0].relay_on,false);assert.equal(state.channels[0].command.status,'pending');
 const response=await (await request('/api/ingest','POST',packet,{'x-device-token':'local-e2e-device'})).json();assert.equal(response.perintah.relay1,true);
 packet.relay_on.relay1=true;await request('/api/ingest','POST',packet,{'x-device-token':'local-e2e-device'});
 state=await (await request('/api/pengukuran')).json();assert.equal(state.channels[0].relay_on,true);assert.equal(state.channels[0].command.status,'confirmed');
 console.log('PASS admin-only command, device receives desired state, actual GPIO ACK');
 for(const path of ['/api/settings','/api/history?range=7d','/api/alerts','/api/activities'])assert.equal((await request(path)).status,200,path);
 console.log('PASS settings, history, alerts, activities through Next routes');
}finally{
 child.kill();await Promise.race([new Promise(r=>child.once('exit',r)),new Promise(r=>setTimeout(r,2000))]);
 fixture.closeAllConnections();await new Promise(r=>fixture.close(r));await pg.close();
}
