import ts from 'typescript';
import {readFile,mkdtemp,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const dir=await mkdtemp(join(tmpdir(),'gridwatch-client-test-'));
for(const name of ['api','format','simulation']){
 const source=await readFile(new URL(`../src/lib/${name}.ts`,import.meta.url),'utf8');
 let js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
 js=js.replace(/from ['"]\.\/(simulation|format)['"]/g,(_,file)=>`from './${file}.mjs'`);
 await writeFile(join(dir,`${name}.mjs`),js);
}
const api=await import(pathToFileURL(join(dir,'api.mjs')));
const {DEFAULT_SETTINGS}=await import(pathToFileURL(join(dir,'simulation.mjs')));
let passed=0;const check=(name,f)=>{f();passed++;console.log(`PASS ${name}`);};
check('latest channel state is independent of history limit',()=>{
 const state=api.mapBackendToState({status:{online:true},perintah:{},data:[],channels:[{id:1,name:'Real',online:true,last_seen:new Date().toISOString(),relay_on:true,latest:{voltage_v:12,current_a:0.2,power_w:2.4,temperature_c:32,sensor_ok:true},command:null}]},DEFAULT_SETTINGS);
 assert.equal(state.channels[0].powerW,2.4);assert.equal(state.channels[0].temperatureC,32);assert.equal(state.channels[0].relayOn,true);assert.equal(state.channels[1].powerW,null);assert.equal(state.channels[1].relayKnown,false);
});
check('sensor errors do not become false zero readings',()=>{
 const state=api.mapBackendToState({status:{online:true},perintah:{},data:[],channels:[{id:1,name:'Real',online:true,last_seen:null,relay_on:false,latest:{voltage_v:0,current_a:0,power_w:0,temperature_c:null,sensor_ok:false},command:null}]},DEFAULT_SETTINGS);
 assert.equal(state.channels[0].powerW,null);
});
check('pending command never becomes confirmed from desired value',()=>{
 const state=api.mapBackendToState({status:{online:true},perintah:{relay1:false},data:[],channels:[{id:1,name:'Real',online:true,last_seen:null,relay_on:false,latest:null,command:{id:'x',status:'pending',desired:true}}]},DEFAULT_SETTINGS);
 assert.equal(state.channels[0].relayOn,false);assert.equal(state.channels[0].commandState,'pending');
});
check('history integrates cloud energy without synthesizing extra periods',()=>{
 const points=[1,2,3,4].map(channel=>({channel,bucket_start:'2026-11-30T00:00:00Z',bucket_end:'2026-11-30T01:00:00Z',average_power_w:channel,energy_kwh:0.001*channel,covered_seconds:3600,samples:1800}));
 const result=api.historyToSeries({range:'7d',energy_kwh:0.01,points});assert.equal(result.length,1);assert.equal(result[0].totalW,10);assert.equal(result[0].energyKwh,0.01);
});
check('incomplete chart buckets are not fabricated as zeros',()=>assert.deepEqual(api.historyToSeries({range:'today',points:[{channel:1,bucket_start:'2026-11-30T00:00:00Z',average_power_w:2.4}]}),[]));
check('backend URL rejects insecure nonlocal destinations and embedded credentials',()=>{for(const u of ['http://example.com','https://user:password@example.com'])assert.throws(()=>api.cleanBase(u));assert.equal(api.cleanBase('http://localhost:3002/'),'http://localhost:3002');});
console.log(`${passed} frontend API checks passed.`);
