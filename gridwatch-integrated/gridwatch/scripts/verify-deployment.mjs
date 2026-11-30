import assert from 'node:assert/strict';
const raw=process.argv[2]||process.env.APP_URL||'http://localhost:3001';
const url=new URL(raw);if(url.username||url.password||url.search||url.hash)throw Error('Gunakan URL aplikasi tanpa kredensial/query.');
if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))throw Error('Gunakan HTTPS atau localhost.');
const base=url.origin;
async function get(path){const response=await fetch(base+path,{headers:{accept:'application/json'},signal:AbortSignal.timeout(10000)});const data=await response.json();if(!response.ok)throw Error(`${path}: HTTP ${response.status} ${data.error||'API belum siap'}`);return data;}
try{
 const health=await get('/api/health');assert.equal(health.database,'connected');
 const state=await get('/api/pengukuran?limit=20');assert.equal(typeof state.status.online,'boolean');assert.ok(Array.isArray(state.data));
 for(const key of ['led','relay1','relay2','relay3','relay4'])assert.equal(typeof state.perintah[key],'boolean');
 console.log('PASS: aplikasi -> API Vercel -> Supabase tersambung.');
 console.log(state.data.length?`Terdapat ${state.data.length} sampel terakhir. ESP32 ${state.status.online?'online':'offline'}.`:'Database siap; belum ada data sensor.');
 console.log(`Endpoint ESP32: ${base}/api/ingest`);
}catch(error){console.error(error instanceof Error?error.message:'Verifikasi gagal');process.exitCode=1;}
