import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {validateReading} from '../src/server/gridwatch/validation.js';
import {createApp} from '../src/server/gridwatch/app.js';
import {makeToken} from '../src/server/gridwatch/auth.js';
const pg=new PGlite();let passed=0;const check=async(name,f)=>{await f();passed++;console.log(`PASS ${name}`);};
await pg.exec('create role anon;create role authenticated;create role service_role bypassrls;');
// Start with the original prototype schema: test this is an additive upgrade.
await pg.exec(`create table public.pengukuran(id bigint generated always as identity primary key,created_at timestamptz not null default now(),channel smallint not null check(channel between 1 and 4),voltage_v real not null,current_a real not null,power_w real not null);
create table public.status_perangkat(id smallint primary key default 1 check(id=1),last_seen timestamptz not null default now(),led_on boolean not null default false,rssi integer,uptime_s bigint);
create table public.perintah(target text primary key,nilai boolean not null default false,updated_at timestamptz not null default now());`);
const migrationDir=new URL('../supabase/migrations/',import.meta.url);
const migrationFiles=(await readdir(migrationDir)).filter(f=>f.endsWith('.sql')).sort();
assert.ok(migrationFiles.length,'Migration file must exist');
const schema=(await Promise.all(migrationFiles.map(f=>readFile(new URL(f,migrationDir),'utf8')))).join('\n');
const applySchema=()=>pg.exec('begin;\n'+schema+'\ncommit;');
await applySchema();
const rpc=async(name,params={})=>{assert.match(name,/^dc_[a-z_]+$/);const keys=Object.keys(params);const r=await pg.query(`select public.${name}(${keys.map((k,i)=>`${k}=>$${i+1}`).join(',')}) as data`,Object.values(params).map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v));return r.rows[0].data;};
const payload={kanal:[{ch:1,v:12,i:0.2,p:2.4}],led_on:false};const ingest=b=>rpc('dc_ingest',{p_body:validateReading(b)});
try{
 await check('original three-table schema can be upgraded',async()=>assert.equal((await rpc('dc_health')).targets,5));
 await check('setup is repeatable',async()=>{await applySchema();assert.equal((await rpc('dc_health')).targets,5);});
 await check('initial snapshot is offline, relay actual unknown',async()=>{const s=await rpc('dc_snapshot');assert.equal(s.status.online,false);assert.equal(s.channels.length,4);assert.equal(s.channels[0].relay_on,null);});
 await check('exact README payload accepted with HTTP-compatible response',async()=>{const r=await ingest(payload);assert.equal(r.ok,true);assert.equal(r.perintah.led,false);assert.equal((await rpc('dc_snapshot')).data[0].power_w.toFixed(1),'2.4');});
 await check('command can be saved before hardware confirmation',async()=>{const r=await rpc('dc_command',{p_target:'led',p_nilai:true});assert.equal(r.perintah.led,true);assert.equal((await rpc('dc_snapshot')).status.led_on,false);});
 await check('next LED report confirms actual state',async()=>{await ingest({...payload,led_on:true});assert.equal((await rpc('dc_snapshot')).led_command.status,'confirmed');});
 await check('legacy relay data does not manufacture a confirmation',async()=>{await rpc('dc_command',{p_target:'relay1',p_nilai:true});await ingest(payload);const s=await rpc('dc_snapshot');assert.equal(s.perintah.relay1,true);assert.equal(s.channels[0].relay_on,null);assert.equal(s.channels[0].command.status,'pending');});
 await check('optional relay report confirms GPIO state',async()=>{await ingest({...payload,relay_on:{relay1:true}});const s=await rpc('dc_snapshot');assert.equal(s.channels[0].relay_on,true);assert.equal(s.channels[0].command.status,'confirmed');});
 await check('LED sketch does not invent four relay states',async()=>{await ingest(payload);const s=await rpc('dc_snapshot');assert.equal(s.channels[1].relay_on,null);assert.equal(s.channels[0].relay_on,true);});
 await check('RSSI and uptime stored',async()=>{await ingest({...payload,rssi:-55,uptime_s:125});const s=await rpc('dc_snapshot');assert.equal(s.status.rssi,-55);assert.equal(s.status.uptime_s,125);});
 await check('per-channel status is offline when data is missing',async()=>{const s=await rpc('dc_snapshot');assert.equal(s.channels[1].online,false);});
 await check('status becomes offline after timeout',async()=>{await pg.exec("update public.status_perangkat set last_seen=now()-interval '20 seconds'");assert.equal((await rpc('dc_snapshot')).status.online,false);});
 await check('temperature extension remains optional',async()=>{await ingest({...payload,kanal:[{ch:2,v:12,i:0.1,temperature_c:31}]});assert.equal((await rpc('dc_snapshot')).channels[1].latest.temperature_c,31);});
 await check('p defaults to v multiplied by i',async()=>assert.ok(Math.abs((await rpc('dc_snapshot')).channels[1].latest.power_w-1.2)<0.00001));
 await check('failed transaction never partially stores channel rows',async()=>{const before=(await pg.query('select count(*)::integer as n from public.pengukuran')).rows[0].n;await assert.rejects(rpc('dc_ingest',{p_body:{...validateReading(payload),kanal:[{ch:1,v:12,i:1,p:12},{ch:8,v:12,i:1,p:12}]}}));assert.equal((await pg.query('select count(*)::integer as n from public.pengukuran')).rows[0].n,before);});
 await check('settings persist without Supabase Auth user',async()=>{const s=(await rpc('dc_settings')).settings;s.channelNames['1']='Lampu Uji';s.channelThresholds['1']=2;await rpc('dc_set_settings',{p_settings:s});assert.equal((await rpc('dc_snapshot')).channels[0].name,'Lampu Uji');});
 await check('power alerts are stored once per active event',async()=>{await ingest(payload);await ingest(payload);const a=(await rpc('dc_alerts')).alerts;assert.equal(a.length,1);assert.equal(a[0].channelId,1);});
 await check('acknowledged alert is not physical recovery',async()=>{const a=(await rpc('dc_alerts')).alerts[0];await rpc('dc_alert_action',{p_action:'acknowledge',p_id:a.id});const r=(await rpc('dc_alerts')).alerts[0];assert.equal(r.resolved,true);assert.equal(r.physicallyResolved,false);});
 await check('normal measurement resolves active alert',async()=>{await ingest({...payload,kanal:[{ch:1,v:12,i:0.1,p:1.2}]});assert.equal((await rpc('dc_alerts')).alerts[0].physicallyResolved,true);});
 await check('hide action archives instead of deleting event',async()=>{await rpc('dc_alert_action',{p_action:'hide_resolved',p_id:null});assert.equal((await rpc('dc_alerts')).alerts.length,0);assert.equal((await pg.query('select count(*)::integer as n from public.gridwatch_alerts')).rows[0].n,1);});
 await check('activity history stored for commands and settings',async()=>assert.ok((await rpc('dc_activities')).activities.length>=4));
 await check('real energy integration excludes long gaps',async()=>{
  await pg.exec('truncate public.pengukuran restart identity');
  await pg.exec("insert into public.pengukuran(created_at,channel,voltage_v,current_a,power_w) values(now()-interval '1 hour',1,12,0.2,2.4),(now()-interval '1 hour'+interval '3 seconds',1,12,0.2,2.4),(now()-interval '1 hour'+interval '6 seconds',1,12,0.2,2.4),(now()-interval '1 hour'+interval '60 seconds',1,12,0.2,2.4)");
  const h=await rpc('dc_history',{p_range:'7d'});assert.ok(Math.abs(h.energy_kwh-2.4*6/3600000)<1e-10);assert.ok(h.points.filter(p=>p.channel===4).every(p=>p.energy_kwh===null));
 });
 await check('all 4 time ranges return actual history',async()=>{for(const range of ['today','yesterday','7d','30d'])assert.equal((await rpc('dc_history',{p_range:range})).timezone,'Asia/Jakarta');});
 await check('anon and authenticated cannot read tables or execute RPC',async()=>{for(const role of ['anon','authenticated']){await pg.exec(`set role ${role}`);await assert.rejects(rpc('dc_snapshot'),e=>e.code==='42501');await assert.rejects(pg.query('select * from public.pengukuran'),e=>e.code==='42501');await pg.exec('reset role');}});
 await check('service role can execute invoker RPC',async()=>{await pg.exec('set role service_role');assert.equal((await rpc('dc_health')).targets,5);await pg.exec('reset role');});
 await check('core and supporting tables have RLS',async()=>{const r=await pg.query("select relrowsecurity from pg_class join pg_namespace n on n.oid=relnamespace where n.nspname='public' and relkind='r'");assert.ok(r.rows.every(x=>x.relrowsecurity));});
 await check('HTTP routes use same legacy packet and password session',async()=>{
  const env={DEVICE_TOKEN:'test-device-token',ADMIN_PASSWORD:'test-password',SESSION_SECRET:'test-session-secret',PUBLIC_READ:'true'};
  const app=createApp({env,db:{rpc},logger:{error(){}},delay:async()=>{}});
  let r=await app(new Request('http://local/api/ingest',{method:'POST',headers:{'content-type':'application/json','x-device-token':env.DEVICE_TOKEN},body:JSON.stringify(payload)}));assert.equal(r.status,200);
  r=await app(new Request('http://local/api/perintah',{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${makeToken(env.SESSION_SECRET)}`},body:JSON.stringify({target:'led',nilai:true})}));assert.equal(r.status,200);
  for(const path of ['/api/pengukuran','/api/settings','/api/history?range=7d','/api/alerts','/api/activities'])assert.equal((await app(new Request(`http://local${path}`))).status,200);
 });
 await check('GET wire response matches the supplied frontend contract',async()=>{
  const reference=await readFile(new URL('../docs/FRONTEND_API_CONTRACT.reference.md',import.meta.url),'utf8');
  const examples=[...reference.matchAll(/```json\s*([\s\S]*?)```/g)].map(m=>JSON.parse(m[1]));
  const expected=examples.find(x=>x.server_time&&x.status&&Array.isArray(x.data));assert.ok(expected);
  const snapshot=await rpc('dc_snapshot',{p_limit:20});
  for(const key of Object.keys(expected))assert.ok(key in snapshot,key);
  assert.equal(typeof snapshot.server_time,'string');assert.ok(Number.isFinite(Date.parse(snapshot.server_time)));
  assert.equal(typeof snapshot.status.online,'boolean');assert.equal(typeof snapshot.status.last_seen,'string');
  assert.equal(typeof snapshot.status.led_on,'boolean');assert.ok(snapshot.status.rssi===null||typeof snapshot.status.rssi==='number');
  assert.ok(snapshot.status.uptime_s===null||typeof snapshot.status.uptime_s==='number');
  for(const key of Object.keys(expected.perintah))assert.equal(typeof snapshot.perintah[key],'boolean');
  let previous=-Infinity;for(const row of snapshot.data){
   for(const key of Object.keys(expected.data[0]))assert.ok(key in row,key);
   assert.ok(row.channel>=1&&row.channel<=4);for(const key of ['voltage_v','current_a','power_w'])assert.equal(typeof row[key],'number');
   const t=Date.parse(row.created_at);assert.ok(t>=previous);previous=t;
  }
 });
 await check('POST command response preserves all fields required by supplied contract',async()=>{
  const response=await rpc('dc_command',{p_target:'relay2',p_nilai:true});
  assert.equal(response.ok,true);assert.equal(response.perintah.relay2,true);
  for(const key of ['led','relay1','relay2','relay3','relay4'])assert.equal(typeof response.perintah[key],'boolean');
 });
 console.log(`\n${passed} database/integration checks passed (local PostgreSQL, not remote Supabase).`);
}finally{await pg.close();}
