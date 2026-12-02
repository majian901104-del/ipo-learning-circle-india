// V8.5: owner-authenticated, exact-IP, expiring test tickets. Never grants public admission.
import {capiReady} from './meta-capi.mjs';
import {verifyAdminSession} from './admin-session.mjs';
import {invitationRoute} from './link-management.mjs';
import {validateRegistrationFields,registrationStorageReady} from './lead-gate.mjs';
const origins=new Set(['https://angelresearchindia.com','https://www.angelresearchindia.com','https://majian901104-del.github.io']);
const now=()=>Math.floor(Date.now()/1000);
const ipv4=s=>typeof s==='string'&&/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(s)&&s.split('.').every(x=>Number(x)<=255);
const currentIp=req=>req.headers.get('CF-Connecting-IP')||'';
const hex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
const hash=async s=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))));
async function schema(db){
 if(!db)throw Error('storage');
 await db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS admin_test_ip_v85 (ip TEXT PRIMARY KEY,note TEXT NOT NULL,expires INTEGER NOT NULL,updated INTEGER NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS admin_test_ticket_v85 (digest TEXT PRIMARY KEY,ip TEXT NOT NULL,expires INTEGER NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS admin_test_audit_v85 (id INTEGER PRIMARY KEY AUTOINCREMENT,action TEXT NOT NULL,ip TEXT NOT NULL,at INTEGER NOT NULL)')
 ]);
}
export async function cleanupAdminTest(env){
 try{const db=env.LINK_DB;await schema(db);await db.batch([db.prepare('DELETE FROM admin_test_ticket_v85 WHERE expires<=?').bind(now()),db.prepare('DELETE FROM admin_test_ip_v85 WHERE expires<=?').bind(now()),db.prepare('DELETE FROM admin_test_audit_v85 WHERE at<=?').bind(now()-86400)])}catch(e){}
}
async function active(db,ip){return ipv4(ip)&&!!await db.prepare('SELECT ip FROM admin_test_ip_v85 WHERE ip=? AND expires>?').bind(ip,now()).first()}
async function ticketValid(req,db){
 const ip=currentIp(req),m=/^Bearer test85\.([a-f0-9]{64})$/.exec(req.headers.get('Authorization')||'');
 if(!m||!await active(db,ip))return false;
 return !!await db.prepare('SELECT digest FROM admin_test_ticket_v85 WHERE digest=? AND ip=? AND expires>?').bind(await hash(m[1]),ip,now()).first();
}
export async function handleAdminTest(req,env){
 const u=new URL(req.url),p=u.pathname;if(!['/admin/test-ip','/admin/test-registration'].includes(p))return null;
 const origin=req.headers.get('Origin')||'',allowed=origins.has(origin);
 const headers={'Cache-Control':'no-store,private','Content-Type':'application/json;charset=utf-8','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Vary':'Origin',...(allowed?{'Access-Control-Allow-Origin':origin}:{})};
 const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers});
 if(!allowed)return json({ok:false,error:'origin_denied'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Authorization,Content-Type'}});
 if(p==='/admin/test-ip'&&!await verifyAdminSession(req,env))return json({ok:false,error:'unauthorized'},401);
 if(p==='/admin/test-registration'&&!/^Bearer test85\.[a-f0-9]{64}$/.test(req.headers.get('Authorization')||''))return json({ok:false,error:'test_unauthorized'},401);
 try{
  const db=env.LINK_DB;await schema(db);
  const ip=currentIp(req);
  if(p==='/admin/test-registration'){
   if(!await ticketValid(req,db))return json({ok:false,error:'test_unauthorized'},403);
   if(req.method==='GET'){
    if(env.JOIN_LEAD_FORM_ENABLED!=='true'||env.LINK_MODE_ENABLED==='true'||!await registrationStorageReady(env))return json({ok:false,error:'storage'},503);
    const route=await invitationRoute(env);if(!route?.destination)return json({ok:false,error:'group_unavailable'},503);
    return json({ok:true,test:true,token:'admin-test'});
   }
   if(req.method!=='POST')return json({ok:false,error:'method'},405);
   const raw=await req.text();if(raw.length>4096)return json({ok:false,error:'too_large'},400);
   const body=new URLSearchParams(raw);
   if(body.get('request_token')!=='admin-test'||!validateRegistrationFields(body))return json({ok:false,error:'invalid_fields'},400);
   if(env.JOIN_LEAD_FORM_ENABLED!=='true'||env.LINK_MODE_ENABLED==='true'||!await registrationStorageReady(env))return json({ok:false,error:'storage'},503);
   const route=await invitationRoute(env);if(!route?.destination)return json({ok:false,error:'group_unavailable'},503);
   const d=new URL(route.destination);if(d.protocol!=='https:'||d.hostname!=='chat.whatsapp.com'||d.username||d.password||d.port)return json({ok:false,error:'group_unavailable'},503);
   // Only an audit marker; no personal details, customer row, Meta CAPI or ad conversion.
   await db.prepare('INSERT INTO admin_test_audit_v85(action,ip,at) VALUES(?,?,?)').bind('test_registration',ip,now()).run();
   return json({ok:true,test:true,registered:true,destination:d.href});
  }
  if(req.method==='GET'){
   await db.prepare('DELETE FROM admin_test_audit_v85 WHERE at<=?').bind(now()-86400).run();
   const rules=(await db.prepare('SELECT ip,note,expires,updated FROM admin_test_ip_v85 WHERE expires>? ORDER BY updated DESC').bind(now()).all()).results;
   const audit=(await db.prepare('SELECT action,ip,at FROM admin_test_audit_v85 WHERE at>? ORDER BY id DESC LIMIT 30').bind(now()-86400).all()).results;
   return json({ok:true,currentIp:ipv4(ip)?ip:null,rules,audit});
  }
  if(req.method!=='POST')return json({ok:false,error:'method'},405);
  const raw=await req.text();if(raw.length>1500)return json({ok:false,error:'too_large'},400);
  let b;try{b=JSON.parse(raw)}catch(e){return json({ok:false,error:'invalid_rule'},400)}
  if(b.action==='meta_test'){
   if(!await active(db,ip))return json({ok:false,error:'ip_not_allowed'},403);
   if(b.account!=='a'||b.code!=='TEST48190')return json({ok:false,error:'invalid_test_code'},400);
   if(!capiReady(env,'a'))return json({ok:false,error:'capi_not_ready'},503);
   if(req.headers.get('DNT')==='1'||req.headers.get('Sec-GPC')==='1')return json({ok:false,error:'privacy_signal'},403);
   const stamp=now();
   const recent=await db.prepare("SELECT at FROM admin_test_audit_v85 WHERE action='meta_test' AND ip=? AND at>? LIMIT 1").bind(ip,stamp-60).first();
   if(recent)return json({ok:false,error:'test_rate_limited'},429);
   await db.prepare('INSERT INTO admin_test_audit_v85(action,ip,at) VALUES(?,?,?)').bind('meta_test',ip,stamp).run();
   const eventId='ar-test-'+hex(crypto.getRandomValues(new Uint8Array(16)));
   const payload={test_event_code:'TEST48190',data:[{event_name:'Lead',event_time:stamp,event_id:eventId,action_source:'website',event_source_url:'https://angelresearchindia.com/ipo-admin-test.html',user_data:{client_user_agent:(req.headers.get('User-Agent')||'').slice(0,512),client_ip_address:ip}}]};
   try{
    const r=await fetch('https://graph.facebook.com/v25.0/1007713359075189/events',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.META_CAPI_TOKEN_A},body:JSON.stringify(payload),signal:AbortSignal.timeout(8000)});
    const result=await r.json().catch(()=>null);
    return json({ok:true,test:true,accepted:r.ok&&Number(result?.events_received)>0,eventsReceived:Number(result?.events_received)||0,httpStatus:r.status,errorCode:Number(result?.error?.code)||null,eventId});
   }catch(e){return json({ok:false,error:'meta_test_transport'},502)}
  }
  if(b.action==='issue'){
   if(!await active(db,ip))return json({ok:false,error:'ip_not_allowed'},403);
   const row=await db.prepare('SELECT expires FROM admin_test_ip_v85 WHERE ip=?').bind(ip).first();
   const expires=Math.min(now()+900,row.expires);
   const token=hex(crypto.getRandomValues(new Uint8Array(32)));
   await db.prepare('INSERT INTO admin_test_ticket_v85(digest,ip,expires) VALUES(?,?,?)').bind(await hash(token),ip,expires).run();
   return json({ok:true,ticket:'test85.'+token,expires});
  }
  if(!ipv4(b.ip)||!['allow','remove'].includes(b.action))return json({ok:false,error:'invalid_rule'},400);
  if(b.action==='allow'){
   const ttl=Number(b.hours),note=String(b.note||'').trim().slice(0,200);
   if(![1,24,168].includes(ttl)||!note)return json({ok:false,error:'invalid_rule'},400);
   await db.batch([db.prepare('INSERT INTO admin_test_ip_v85(ip,note,expires,updated) VALUES(?,?,?,?) ON CONFLICT(ip) DO UPDATE SET note=excluded.note,expires=excluded.expires,updated=excluded.updated').bind(b.ip,note,now()+ttl*3600,now()),db.prepare('INSERT INTO admin_test_audit_v85(action,ip,at) VALUES(?,?,?)').bind('allow',b.ip,now())]);
  }else await db.batch([db.prepare('DELETE FROM admin_test_ip_v85 WHERE ip=?').bind(b.ip),db.prepare('DELETE FROM admin_test_ticket_v85 WHERE ip=?').bind(b.ip),db.prepare('INSERT INTO admin_test_audit_v85(action,ip,at) VALUES(?,?,?)').bind('remove',b.ip,now())]);
  return json({ok:true});
 }catch(e){return json({ok:false,error:'test_storage_unavailable'},503)}
}
