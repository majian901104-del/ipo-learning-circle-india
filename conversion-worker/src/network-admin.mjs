import {verifyAdminSession} from './admin-session.mjs';
const origins=new Set(['https://angelresearchindia.com','https://www.angelresearchindia.com','https://majian901104-del.github.io']);
export const approvedAccessAsns=new Set([55836,24560,45609,38266,55410,9829,24309,18209,133982,17488,134674,24186,45271,45916,18196,23860,45775,55577,133301,134337,134858,135872,136286,138245,138748,138759,141532,17665]);
const validAsn=n=>Number.isSafeInteger(n)&&n>0&&n<=4294967295;
let ready;
async function schema(db){
 if(!db)throw Error('database_missing');
 if(!ready)ready=(async()=>{
  await db.prepare("CREATE TABLE IF NOT EXISTS network_rules_v53 (asn INTEGER PRIMARY KEY, decision TEXT NOT NULL CHECK(decision IN ('allow','deny','remove')), note TEXT NOT NULL, updated INTEGER NOT NULL)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS network_counts_v53 (day TEXT NOT NULL, outcome TEXT NOT NULL, asn INTEGER NOT NULL, org TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(day,outcome,asn,org))").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS network_halfhour_v64 (slot INTEGER NOT NULL,outcome TEXT NOT NULL,n INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(slot,outcome))").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS network_coverage_v64 (id INTEGER PRIMARY KEY, started INTEGER NOT NULL)").run();
  await db.prepare("INSERT OR IGNORE INTO network_coverage_v64(id,started) VALUES(1,?)").bind(Math.floor(Date.now()/1000)).run();
  await db.prepare("CREATE TABLE IF NOT EXISTS network_audit_v53 (id INTEGER PRIMARY KEY AUTOINCREMENT, asn INTEGER NOT NULL, action TEXT NOT NULL, note TEXT NOT NULL, at INTEGER NOT NULL)").run();
 })().catch(e=>{ready=null;throw e});
 await ready;
}
export async function overrideFor(env,asn){
 try{await schema(env.LINK_DB);return (await env.LINK_DB.prepare('SELECT decision FROM network_rules_v53 WHERE asn=?').bind(asn).first())?.decision||null}catch(e){return null}
}
export async function countNetwork(env,request,risk){
 try{
  await schema(env.LINK_DB);
  const cf=request.cf||{},asn=Number(cf.asn);
  const outcome=risk||'allow';
  // Security counters only: no IP, visitor ID, phone, user agent or campaign.
  const org=String(cf.asOrganization||'unknown').slice(0,120);
  const now=Date.now(),slot=Math.floor(now/1800000)*1800;
  await env.LINK_DB.batch([env.LINK_DB.prepare('INSERT INTO network_counts_v53(day,outcome,asn,org,n) VALUES(?,?,?,?,1) ON CONFLICT(day,outcome,asn,org) DO UPDATE SET n=n+1').bind(new Date(now).toISOString().slice(0,10),outcome,validAsn(asn)?asn:0,org),env.LINK_DB.prepare('INSERT INTO network_halfhour_v64(slot,outcome,n) VALUES(?,?,1) ON CONFLICT(slot,outcome) DO UPDATE SET n=n+1').bind(slot,outcome)]);
 }catch(e){console.warn('network_counter_unavailable')}
}
export async function cleanupNetwork(env){
 try{await schema(env.LINK_DB);await env.LINK_DB.prepare('DELETE FROM network_counts_v53 WHERE day < ?').bind(new Date(Date.now()-30*86400000).toISOString().slice(0,10)).run();await env.LINK_DB.prepare('DELETE FROM network_halfhour_v64 WHERE slot < ?').bind(Math.floor(Date.now()/1000)-31*86400).run();await env.LINK_DB.prepare('DELETE FROM network_audit_v53 WHERE at < ?').bind(Math.floor(Date.now()/1000)-90*86400).run()}catch(e){}
}
export async function handleNetworkAdmin(req,env){
 const u=new URL(req.url);if(u.pathname!=='/admin/network')return null;
 const o=req.headers.get('Origin')||'';
 const h={'Cache-Control':'no-store,private','Content-Type':'application/json','Vary':'Origin',...(origins.has(o)?{'Access-Control-Allow-Origin':o}:{})};
 const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:h});
 if(!origins.has(o))return json({ok:false,error:'origin_denied'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...h,'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Authorization,Content-Type'}});
 if(!await verifyAdminSession(req,env))return json({ok:false,error:'unauthorized'},401);
 try{
 const db=env.LINK_DB;await schema(db);
 if(req.method==='GET'){
 const days=Number(u.searchParams.get('days')||1);if(![1,7,30].includes(days))return json({ok:false,error:'invalid_range'},400);
 const start=new Date(Date.now()-(days-1)*86400000).toISOString().slice(0,10);
 const zone=u.searchParams.get('tz')||'vn',offsets={vn:420,in:330,cn:480};
 if(!Object.hasOwn(offsets,zone))return json({ok:false,error:'invalid_timezone'},400);
 const offset=offsets[zone]*60,now=Math.floor(Date.now()/1000),today=new Date((now+offset)*1000).toISOString().slice(0,10);
 const date=u.searchParams.get('date')||today;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date||date>today)return json({ok:false,error:'invalid_date'},400);
 const hourStart=Date.parse(date+'T00:00:00Z')/1000-offset;
 const hourEnd=hourStart+86400;
 const coverage=(await db.prepare('SELECT started FROM network_coverage_v64 WHERE id=1').first())?.started||null;
 const hourly=(await db.prepare('SELECT CAST((slot-?)/3600 AS INTEGER) AS hour,outcome,SUM(n) AS n FROM network_halfhour_v64 WHERE slot>=? AND slot<? GROUP BY hour,outcome ORDER BY hour').bind(hourStart,hourStart,hourEnd).all()).results;
 const totals=(await db.prepare('SELECT outcome,SUM(n) AS n FROM network_counts_v53 WHERE day>=? GROUP BY outcome').bind(start).all()).results;
 const operators=(await db.prepare("SELECT asn,MIN(org) AS org,outcome,SUM(n) AS n FROM network_counts_v53 WHERE day>=? GROUP BY asn,outcome ORDER BY n DESC").bind(start).all()).results;
 const rules=(await db.prepare('SELECT asn,decision,note,updated FROM network_rules_v53 ORDER BY asn').all()).results;
 const audit=(await db.prepare('SELECT asn,action,note,at FROM network_audit_v53 ORDER BY id DESC LIMIT 30').all()).results;
 return json({ok:true,totals,operators,rules,audit,hourly,hourlyTimezone:zone,hourlyDate:date,hourlyCoverageStart:coverage,hourlyAsOf:now,defaults:[...approvedAccessAsns],unit:'admission_checks',timezone:'UTC'});
 }
 if(req.method!=='POST')return json({ok:false,error:'method'},405);
 const raw=await req.text();if(raw.length>1500)return json({ok:false,error:'too_large'},400);
 const b=JSON.parse(raw),asn=Number(b.asn),action=b.action,note=String(b.note||'').trim().slice(0,200),at=Math.floor(Date.now()/1000);
 if(!validAsn(asn)||!['allow','deny','remove','reset'].includes(action)||!note)return json({ok:false,error:'invalid_rule'},400);
 if(action==='reset')await db.batch([db.prepare('DELETE FROM network_rules_v53 WHERE asn=?').bind(asn),db.prepare('INSERT INTO network_audit_v53(asn,action,note,at) VALUES(?,?,?,?)').bind(asn,action,note,at)]);
 else await db.batch([db.prepare('INSERT INTO network_rules_v53(asn,decision,note,updated) VALUES(?,?,?,?) ON CONFLICT(asn) DO UPDATE SET decision=excluded.decision,note=excluded.note,updated=excluded.updated').bind(asn,action,note,at),db.prepare('INSERT INTO network_audit_v53(asn,action,note,at) VALUES(?,?,?,?)').bind(asn,action,note,at)]);
 return json({ok:true});
 }catch(e){return json({ok:false,error:'network_storage_unavailable'},503)}
}
