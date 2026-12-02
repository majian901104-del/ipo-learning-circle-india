/* Angel Research Conversion Worker V3.1.
 * Route /collect: anonymous aggregate page-view counter.
 * Route /join: privacy-conscious community redirect + aggregate count.
 * NO cookies, person IDs, IP, raw user agent, full URL, referrer, device fingerprints
 * or form field values are written to the analytics dataset.
 * This is an optional component; it is NOT deployed by GitHub Pages.
 *
 * The same Worker may be used with a custom first-party tracking subdomain
 * configured in Cloudflare, or with an *.workers.dev host.
 */
'use strict';
import {handleReport} from './reports.mjs';
import {handleNetworkAdmin,overrideFor,countNetwork,cleanupNetwork,approvedAccessAsns} from './network-admin.mjs';
import {handleAdminSession} from './admin-session.mjs';
import {handleAdminTest,cleanupAdminTest} from './admin-test.mjs';
import {handleLeadGate,handleLeadAdmin} from './lead-gate.mjs';
import {handleLinkRoute,dynamicPrimaryUrl} from './link-management.mjs';
import {dedupEnabled,dedupHours,dedupReady,shouldCountIp} from './ip-dedup.mjs';
const DEFAULT_JOIN='https://cc.stockscode.click';
const ALLOW_ORIGINS=new Set([
 'https://angelresearchindia.com',
 'https://www.angelresearchindia.com',
 'https://majian901104-del.github.io'
]);
function scalar(s,limit=50){
  s=String(s||'').toLowerCase().replace(/[^a-z0-9_-]/g,'_').slice(0,limit);
  return s||'direct';
}
function safePath(s){
  s=String(s||'').slice(0,120);
  return /^\/[a-z0-9/_-]{0,110}(?:\.html)?$/i.test(s)?s:'/other';
}
function noAnalytics(req){
  return req.headers.get('DNT')==='1'||req.headers.get('Sec-GPC')==='1';
}
// Android without a reliable form-factor marker is unknown, not a tablet.
function coarseDevice(request,fields){
  const ua=request.headers.get('User-Agent')||'';
  const hint=request.headers.get('Sec-CH-UA-Mobile');
  const android=/Android/i.test(ua)||fields.os==='android';
  if(android){
    const tablet=/\b(?:Tablet|SM-T[0-9A-Z]+|SM-X[0-9A-Z]+|Pixel Tablet)\b/i.test(ua);
    const mobile=hint==='?1'||/\bMobile\b|\bFBAN\/FB4A\b/i.test(ua)&&/\bMobile\b/i.test(ua);
    return {device:mobile?'mobile':tablet?'tablet':'unknown',os:'android'};
  }
  return {device:['mobile','tablet','desktop'].includes(fields.device)?fields.device:'unknown',
    os:['android','ios','windows','macos','linux','chromeos','other'].includes(fields.os)?fields.os:'unknown'};
}
async function record(env,request,kind,fields){
  if(!env.ANALYTICS||noAnalytics(request))return false;
  if((kind==='page_view'||kind==='join_click')&&!await shouldCountIp(request,env,kind))return false;
  const hardware=coarseDevice(request,fields);
  try{
    // The event timestamp is managed by Analytics Engine.
    // Only aggregated, non-identifying dimensions are retained.
    env.ANALYTICS.writeDataPoint({
      blobs:[
        kind,
        safePath(fields.path),
        scalar(fields.campaign,48),
        scalar(fields.source,32),
        scalar(fields.medium,32),
        scalar(request.cf?.country||'unknown',3),
        scalar(hardware.device,12),
        scalar(hardware.os,14),
        scalar(fields.model||'unknown',36),
        scalar(request.cf?.regionCode||'unknown',12),
        ['a','b','c'].includes(fields.adAccount)?fields.adAccount:'unknown'
      ],
      doubles:[1],
      indexes:['v31']
    });
    return true;
  }catch(_ignored){
    // Analytics outages must never interrupt the user journey.
    return false;
  }
}
function cors(origin){
  return {'Cache-Control':'no-store','Vary':'Origin',
    ...(ALLOW_ORIGINS.has(origin)?{'Access-Control-Allow-Origin':origin}:{})};
}
function reply(body,status,headers){
  return new Response(body,{status,headers});
}
export default {
 async scheduled(_event,env){
  await cleanupAdminTest(env);
  if(_event.cron==='*/5 * * * *')return;
  await cleanupNetwork(env);
  if(env.LINK_DB){
   await env.LINK_DB.prepare('DELETE FROM link_grants WHERE expires_at < ?').bind(Math.floor(Date.now()/1000)-86400).run();
   // Cleanup: delete expired keyed-IP statistical identifiers.
   try{await env.LINK_DB.prepare('DELETE FROM analytics_ip_dedup WHERE expires_at <= ?').bind(Math.floor(Date.now()/1000)).run()}catch(_e){}
   // Remove collected personal details after 90 days.
   try{await env.LINK_DB.prepare('DELETE FROM community_leads WHERE created_at < ?').bind(Math.floor(Date.now()/1000)-90*86400).run()}catch(_e){}
   // Deprecated IP blocking data, if present.
   try{await env.LINK_DB.prepare('DELETE FROM link_ip_limits WHERE expires_at <= ?').bind(Math.floor(Date.now()/1000)).run()}catch(_e){}
  }
 },
 async fetch(request,env,ctx){
  const url=new URL(request.url);
  const origin=request.headers.get('Origin')||'';
  const adminSessionResponse=await handleAdminSession(request,env);
  if(adminSessionResponse)return adminSessionResponse;
  const adminTestResponse=await handleAdminTest(request,env);
  if(adminTestResponse)return adminTestResponse;
  const networkAdminResponse=await handleNetworkAdmin(request,env);
  if(networkAdminResponse)return networkAdminResponse;
  const leadAdminResponse=await handleLeadAdmin(request,env);
  if(leadAdminResponse)return leadAdminResponse;
  // Server-side admission gate only for WhatsApp registration (GET and POST).
  // Run before any contact collection. No impact on administrator dashboard.
  // Free, conservative network screening; no external IP lookup or raw IP retention.
  if(['/join','/join-token','/entry','/instant-join'].includes(url.pathname)){
    const cf=request.cf||{};
    const org=String(cf.asOrganization||'').trim();
    const asn=Number(cf.asn);
    const hosting=/\b(?:amazon web services|amazon\.com|google cloud|google llc|microsoft corporation|microsoft azure|digitalocean|ovhcloud|ovh sas|hetzner|linode|vultr|choopa|m247|datacamp|leaseweb|nord[\s-]*vpn|nord security|proton[\s-]*vpn|surfshark|express[\s-]*vpn|cyberghost|private internet access|ipvanish|pure[\s-]*vpn|windscribe|tunnelbear|hotspot shield|hide\.me|astrill|lets[\s-]*vpn|panda[\s-]*vpn|turbo[\s-]*vpn|mullvad|ivpn|vypr[\s-]*vpn|atlas[\s-]*vpn|bright data|luminati|oxylabs|decodo|smartproxy|soax|iproyal|packet hub|hosting|data cent(?:er|re)|colocation)\b/i.test(org);
    // Owner-confirmed test VPN exit; exact match only, not a whole shared subnet.
    const knownVpnExit=request.headers.get('CF-Connecting-IP')==='95.135.232.162';
    const override=await overrideFor(env,asn);
    const risk=cf.country==='T1'?'network':cf.country!=='IN'?'region':hosting||asn===2914||knownVpnExit||override==='deny'?'network':!Number.isInteger(asn)||asn<=0||!org||override==='remove'?'network_unverified':null;
    const observation=!risk&&override!=='allow'&&!approvedAccessAsns.has(asn)?'allow_observe':null;
    // Count eligibility checks, not unique people; no double count of normal POST after token.
    if((url.pathname==='/join-token'&&request.method==='GET')||(url.pathname==='/join'&&request.method==='GET')||(['/entry','/instant-join'].includes(url.pathname)&&request.method==='GET')||(risk&&request.method==='POST')){
      const task=countNetwork(env,request,risk||observation);if(ctx?.waitUntil)ctx.waitUntil(task);else await task;
    }
    if(risk){
      if(url.searchParams.get('stats')!=='0'&&url.pathname==='/join-token'&&request.method==='GET'){
        const task=record(env,request,risk==='region'?'community_region_denied':risk==='network'?'community_network_denied':'community_network_unverified',{path:'/ipo-community.html',source:url.searchParams.get('s'),campaign:url.searchParams.get('c'),medium:url.searchParams.get('m'),adAccount:url.searchParams.get('px')});
        if(ctx?.waitUntil)ctx.waitUntil(task);else await task;
      }
      const headers={...cors(origin),'Cache-Control':'no-store,private','X-Robots-Tag':'noindex,nofollow'};
      const message=risk==='region'?'Community registration is available in India only.':risk==='network_unverified'?'Network verification unavailable. Please retry using a local mobile or broadband connection.':'Please disconnect VPN or proxy and use a local Indian mobile or broadband connection.';
      if(url.pathname==='/join-token'||request.headers.get('Accept')==='application/json')
        return reply(JSON.stringify({ok:false,error:risk}),403,{...headers,'Content-Type':'application/json; charset=utf-8'});
      return reply(message,403,{...headers,'Content-Type':'text/plain; charset=utf-8'});
    }
  }
  // Separate public invitation route for Meta Instant Forms; not a proof of form submission.
  // Same country/network checks as the original registration route. No customer data or Lead events.
  if(url.pathname==='/instant-join'){
    const headers={'Cache-Control':'no-store,private','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex,nofollow'};
    if(request.method!=='GET')return reply(null,405,{...headers,Allow:'GET'});
    const mode=request.headers.get('Sec-Fetch-Mode');
    if((mode&&mode!=='navigate')||/prefetch/i.test(request.headers.get('Sec-Purpose')||request.headers.get('Purpose')||''))return reply(null,403,headers);
    let destination;try{destination=await dynamicPrimaryUrl(env)}catch(_e){}
    let dest;try{dest=new URL(destination)}catch(_e){}
    if(!dest||dest.protocol!=='https:'||dest.hostname!=='chat.whatsapp.com'||dest.username||dest.password||dest.port)return reply('Community invitation temporarily unavailable. Please return and try again.',503,{...headers,'Content-Type':'text/plain; charset=utf-8'});
    if(url.searchParams.get('stats')!=='0'){
      const nifty=url.searchParams.get('entry')==='nifty';
      const task=record(env,request,'join_click',{path:nifty?'/nifty-community.html':'/instant-join',source:url.searchParams.get('s'),campaign:url.searchParams.get('c'),medium:nifty?url.searchParams.get('m'):'instant_form',adAccount:url.searchParams.get('px')}).catch(()=>false);
      if(ctx?.waitUntil)ctx.waitUntil(task);
    }
    return reply(null,302,{...headers,Location:dest.href});
  }
  const leadGateResponse=await handleLeadGate(request,env,record,ctx);
  if(leadGateResponse)return leadGateResponse;
  const secureLinkResponse=await handleLinkRoute(request,env,record);
  if(secureLinkResponse)return secureLinkResponse;
  if(url.pathname==='/report')return handleReport(request,env);
  if(url.pathname==='/health' && request.method==='GET'){
    const started=Date.now();
    let databaseCheck='unbound',registrationCheck='unavailable',primaryCheck='unknown';
    if(env.LINK_DB){
      try{await env.LINK_DB.prepare('SELECT 1 AS ready').first();databaseCheck='ok'}catch(_e){databaseCheck='error'}
      if(databaseCheck==='ok'){
        try{await env.LINK_DB.prepare('SELECT age_range FROM community_leads LIMIT 0').all();registrationCheck='ok'}catch(_e){registrationCheck='schema_or_query_error'}
        if(env.LINK_DYNAMIC_TARGET_ENABLED==='true'){
          try{primaryCheck=await dynamicPrimaryUrl(env)?'configured':'missing'}catch(_e){primaryCheck='error'}
        }
      }
    }
    let hourlyCheck='unavailable';
    if(databaseCheck==='ok')try{await env.LINK_DB.prepare('SELECT slot FROM network_halfhour_v64 LIMIT 1').all();hourlyCheck='ok'}catch(_e){hourlyCheck='not_initialized'}
    return reply(JSON.stringify({version:'7.1',capiAConfigured:!!env.META_CAPI_TOKEN_A,capiBConfigured:!!env.META_CAPI_TOKEN_B,capiCConfigured:!!env.META_CAPI_TOKEN_C,capiAEnabled:env.META_CAPI_ALLOWED_A==='true',capiBEnabled:env.META_CAPI_ALLOWED_B==='true',capiCEnabled:env.META_CAPI_ALLOWED_C==='true',hourlyCheck,analyticsQueryBound:!!env.ANALYTICS_SQL,checkedAt:new Date().toISOString(),checkDurationMs:Date.now()-started,databaseCheck,registrationCheck,primaryCheck,status:'ok',aggregate:!!env.ANALYTICS,linkDatabaseConnected:!!env.LINK_DB,routeMode:env.LINK_MODE_ENABLED==='true'?'protected':env.LINK_DYNAMIC_TARGET_ENABLED==='true'?'dynamic_primary':'legacy',leadFormEnabled:env.JOIN_LEAD_FORM_ENABLED==='true',ipDedupEnabled:dedupEnabled(env),ipDedupWindowHours:dedupHours(env),ipDedupReady:dedupReady(env),ipDedupScope:'statistics_only',inviteIndiaOnly:true,networkScreening:'india_risk_deny_unknown_observe',networkAdmin:true,socialSourcePolicy:env.JOIN_SOURCE_POLICY||'observe'}),
      200,{'Content-Type':'application/json',...cors(origin)});
  }
  if(url.pathname==='/collect'){
    if(request.method==='OPTIONS'){
      if(!ALLOW_ORIGINS.has(origin))return reply(null,403,{'Cache-Control':'no-store'});
      return reply(null,204,{...cors(origin),'Access-Control-Allow-Methods':'POST,OPTIONS',
        'Access-Control-Allow-Headers':'Content-Type','Access-Control-Max-Age':'3600'});
    }
    if(request.method!=='POST')return reply(null,405,{'Allow':'POST,OPTIONS'});
    if(!ALLOW_ORIGINS.has(origin))return reply(null,403,{'Cache-Control':'no-store'});
    if(Number(request.headers.get('Content-Length')||0)>512)return reply(null,413,cors(origin));
    if(noAnalytics(request))return reply(null,204,cors(origin));
    let body;try{
      const raw=await request.text();
      if(raw.length>512)return reply(null,413,cors(origin));
      body=JSON.parse(raw);
    }catch(_e){return reply(null,400,cors(origin))}
    const diagnosticEvents=new Set(['community_form_visible','community_submit_click','community_form_start','community_client_invalid','community_prepare_failed','community_invalid_name','community_invalid_age','community_invalid_phone','community_invalid_consent','community_prepare_timeout','community_prepare_connection','community_prepare_storage','community_prepare_response','community_prepare_group_unavailable','community_prepare_other','community_prepare_retry','community_submit_failed','community_handoff_attempt','community_meta_opt_in','community_meta_not_opted_in']);
    if(body&&diagnosticEvents.has(body.event)&&body.path==='/ipo-community.html'){
      await record(env,request,body.event,{path:'/ipo-community.html',campaign:body.campaign,source:body.source,medium:body.medium,adAccount:body.adAccount});
      return reply(null,204,cors(origin));
    }
    if(!body||body.event!=='page_view'||typeof body!=='object')
      return reply(null,400,cors(origin));
    const counted=await record(env,request,'page_view',{
      path:body.path,campaign:body.campaign,source:body.source,medium:body.medium,adAccount:body.adAccount,
      device:body.device,os:body.os,model:body.model
    });
    // Aggregate tab-based session estimates; never send or store a visitor ID.
    if(counted&&body.firstSession===true)await record(env,request,'page_session',{
      path:body.path,campaign:body.campaign,source:body.source,medium:body.medium,adAccount:body.adAccount,
      device:body.device,os:body.os,model:body.model
    });
    return reply(null,204,cors(origin));
  }
  if(url.pathname==='/join'){
    if(request.method!=='GET')return reply(null,405,{'Allow':'GET'});
    // Keep the India/social admission gate OFF until campaign QA.
    // The separate dynamic target switch only changes where /join redirects.
    let destination;
    if(env.LINK_DYNAMIC_TARGET_ENABLED==='true'){
      // Fail closed if D1 has no valid configured primary. Do not silently
      // return to the old cc.stockscode.click redirect.
      try{destination=await dynamicPrimaryUrl(env)}
      catch(_e){destination=null}
      if(!destination)return reply('Community invitation temporarily unavailable',503,
        {'Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8'});
    }else{
      destination=env.COMMUNITY_DESTINATION||DEFAULT_JOIN;
      if(!/^https:\/\/cc\.stockscode\.click\/?$/i.test(destination)){
        return reply('Invalid community destination configuration',503,
          {'Cache-Control':'no-store','Content-Type':'text/plain'});
      }
    }
    const mode=request.headers.get('Sec-Fetch-Mode');
    // Avoid counting non-navigation fetch/prefetch requests.
    if(!mode||mode==='navigate'){
      const counted=await record(env,request,'join_click',{
        path:'/join',campaign:url.searchParams.get('c'),
        source:url.searchParams.get('s'),medium:url.searchParams.get('m'),
        device:url.searchParams.get('d'),os:url.searchParams.get('o'),model:url.searchParams.get('model')
      });
      if(counted&&url.searchParams.get('u')==='1')await record(env,request,'join_session',{
        path:'/join',campaign:url.searchParams.get('c'),source:url.searchParams.get('s'),
        medium:url.searchParams.get('m'),device:url.searchParams.get('d'),
        os:url.searchParams.get('o'),model:url.searchParams.get('model')
      });
    }
    return reply(null,302,{
      'Location':destination,
      'Cache-Control':'no-store',
      'Referrer-Policy':'no-referrer',
      'X-Robots-Tag':'noindex, nofollow'
    });
  }
  return reply('Not found',404,{'Cache-Control':'no-store'});
 }
};
