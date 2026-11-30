// V6.9. Never use CAPI to override visitor choices or Meta data-source restrictions.
const pixels={a:'1007713359075189',b:'1211060431597571',c:'1660989562192497'};
export function capiReady(env,account){
 return Object.hasOwn(pixels,account)&&env['META_CAPI_ALLOWED_'+account.toUpperCase()]==='true'&&typeof env['META_CAPI_TOKEN_'+account.toUpperCase()]==='string'&&env['META_CAPI_TOKEN_'+account.toUpperCase()].length>20;
}
export function capiEventId(nonce){return 'ar-lead-'+nonce}
export async function sendLead({env,request,account,nonce,body,record}){
 const count=async state=>{try{if(typeof record==='function')await record(env,request,'capi_'+state,{path:'/ipo-community.html',adAccount:account,source:'meta',campaign:'capi',medium:'server'})}catch(_e){}};
 if(body.get('meta_measurement')!=='yes'||request.headers.get('DNT')==='1'||request.headers.get('Sec-GPC')==='1')return;
 if(!capiReady(env,account)){await count('not_enabled');return}
 const ua=request.headers.get('User-Agent');
 if(!ua){await count('missing_context');return}
 const user_data={client_user_agent:ua.slice(0,512)};
 const fbc=body.get('meta_fbc'),fbp=body.get('meta_fbp');
 if(typeof fbc==='string'&&/^fb\.\d+\.\d{10,16}\.[A-Za-z0-9_-]{1,300}$/.test(fbc))user_data.fbc=fbc;
 if(typeof fbp==='string'&&/^fb\.\d+\.\d{10,16}\.\d{1,30}$/.test(fbp))user_data.fbp=fbp;
 if(!user_data.fbc&&!user_data.fbp){await count('missing_context');return}
 const token=env['META_CAPI_TOKEN_'+account.toUpperCase()];
 const payload={data:[{event_name:'Lead',event_time:Math.floor(Date.now()/1000),event_id:capiEventId(nonce),action_source:'website',event_source_url:'https://angelresearchindia.com/ipo-community.html',user_data}]};
 try{
 const response=await fetch('https://graph.facebook.com/v25.0/'+pixels[account]+'/events',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(payload),signal:AbortSignal.timeout(5000)});
 const result=await response.json();
 await count(response.ok&&Number(result.events_received)>0?'accepted':'rejected');
 }catch(_e){await count('transport_error')}
}
