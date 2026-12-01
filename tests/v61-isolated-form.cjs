'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const origin='https://angelresearchindia.com';
const worker='https://angel-research-conversion-v31.majian901104.workers.dev';
const html=fs.readFileSync('ipo-community.html','utf8').replace('</head>','<script src="/ga4-config.js" defer></script><script src="/ga4-analytics.js" defer></script></head>');
const results=[];
(async()=>{
const browser=await chromium.launch({headless:true});
for(const account of ['a','b','c']){
 for(const scenario of ['success','invalid','denied','retry','post-failure','privacy-rejected','pixel-consent','phone-format','phone-invalid','google-success','google-failure']){
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 let requests=[],events=[],handoff=0,tokenCalls=0,posts=0,pixelLoads=0,googleLoads=[],googleEvents=[];
 const page=await ctx.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.exposeFunction('qaGoogleEvent',e=>googleEvents.push(e));
 if(scenario.startsWith('google-'))await page.addInitScript(()=>{localStorage.setItem('angelresearch_ads_measurement_v1','granted');const a=[];const original=a.push;a.push=function(...items){for(const item of items)if(item&&item.event)window.qaGoogleEvent(item.event);return original.apply(this,items)};window.dataLayer=a;});
 if(scenario==='privacy-rejected')await page.addInitScript(()=>localStorage.setItem('angelresearch_ga4_consent_v1','denied'));
 await ctx.route('**/*',async route=>{
 const req=route.request(),u=new URL(req.url());
 if(u.origin===origin&&u.pathname==='/ipo-community.html')return route.fulfill({status:200,contentType:'text/html',body:html});
 if(u.origin===origin&&['/ga4-config.js','/ga4-analytics.js','/meta-measurement-v8.js'].includes(u.pathname))return route.fulfill({status:200,contentType:'application/javascript',body:fs.readFileSync(u.pathname.slice(1),'utf8')});
 if(u.origin==='https://chat.whatsapp.com'){handoff++;return route.fulfill({status:200,body:'ISOLATED MOCK HANDOFF'});}
 if(u.origin==='https://www.googletagmanager.com'){googleLoads.push(u.searchParams.get('id'));return route.fulfill({status:200,contentType:'application/javascript',body:'/* isolated Google stub */'});}
 if(u.origin==='https://connect.facebook.net'&&u.pathname==='/en_US/fbevents.js'){pixelLoads++;return route.fulfill({status:200,contentType:'application/javascript',body:'/* isolated stub */'});}
 if(u.origin!==worker)return route.abort();
 const headers={'access-control-allow-origin':origin,'content-type':'application/json'};
 if(u.pathname==='/collect'){try{events.push(JSON.parse(req.postData()).event)}catch(e){}return route.fulfill({status:204,headers});}
 if(u.pathname==='/join-token'){tokenCalls++;requests.push({kind:'token',px:u.searchParams.get('px')});if(scenario==='denied'||scenario==='pixel-consent')return route.fulfill({status:403,headers,body:JSON.stringify({ok:false,error:'region'})});if(scenario==='retry'&&tokenCalls===1)return route.fulfill({status:503,headers,body:JSON.stringify({ok:false,error:'storage'})});return route.fulfill({status:200,headers,body:JSON.stringify({ok:true,token:'isolated-mock-token'})});}
 if(u.pathname==='/join'&&req.method()==='POST'){posts++;const fields=new URLSearchParams(req.postData());requests.push({kind:'post',px:u.searchParams.get('px'),stats:u.searchParams.get('stats'),fields:[...fields.keys()],valid:fields.get('consent')==='yes'&&fields.get('request_token')==='isolated-mock-token'&&fields.get('whatsapp')==='6000000000'});if(['post-failure','google-failure'].includes(scenario)&&posts===1)return route.fulfill({status:503,headers,body:JSON.stringify({ok:false})});return route.fulfill({status:200,headers,body:JSON.stringify({ok:true,registered:true,destination:'https://chat.whatsapp.com/ISOLATEDMOCKONLY'})});}
 return route.abort();
 });
 try{
 await page.goto(origin+'/ipo-community.html'+(account==='a'?'':'?px='+account));
 const button=page.locator('#reg-submit');
 if(scenario==='pixel-consent'){await button.waitFor({state:'visible'});assert(await button.isDisabled());await page.getByRole('button',{name:'Privacy & measurement settings'}).click();const opt=page.locator('#ar-consent-meta');assert(await opt.isVisible());assert(!(await opt.isChecked()));assert.equal(pixelLoads,0);await opt.check();await page.getByRole('button',{name:'Save preferences'}).click();await page.waitForFunction(()=>typeof window.fbq==='function');await page.waitForTimeout(150);assert.equal(pixelLoads,1);const calls=await page.evaluate(()=>window.fbq.queue.map(x=>Array.from(x)));const id=({a:'1007713359075189',b:'1211060431597571',c:'1660989562192497'})[account];assert(calls.some(x=>x[0]==='init'&&x[1]===id));assert.equal(calls.filter(x=>x[0]==='trackSingle'&&x[1]===id&&x[2]==='PageView').length,1);await page.getByRole('button',{name:'Privacy & measurement settings'}).click();await page.getByRole('button',{name:'Reject all'}).click();await page.getByRole('button',{name:'Privacy & measurement settings'}).click();await opt.check();await page.getByRole('button',{name:'Save preferences'}).click();assert.equal(pixelLoads,1);assert.equal(posts,0);}
 else if(scenario==='denied'){await button.waitFor({state:'visible'});assert(await button.isDisabled());assert(!(await page.locator('#reg-fields').isVisible()));assert.equal(posts,0);}
 else{
 if(scenario==='retry'){await page.locator('#reg-name').waitFor({state:'visible'});assert.equal(tokenCalls,2);assert(events.includes('community_prepare_retry'));}
 await page.locator('#reg-name').waitFor({state:'visible'});
 assert(await button.isEnabled());
 if(scenario==='invalid'){await button.click();await page.waitForTimeout(150);assert.equal(posts,0);assert.match(await page.locator('#reg-status').innerText(),/Enter your full name/);assert(events.includes('community_client_invalid'));}
 else{
 await page.locator('#reg-name').fill('Isolated QA');
 await page.locator('#reg-age').selectOption({label:'35–44'});
 await page.locator('#reg-phone').fill(scenario==='phone-format'?'+91 60000-00000':scenario==='phone-invalid'?'12345':'6000000000');
 await page.locator('input[name="consent"]').check();
 await button.click();
 if(scenario==='phone-invalid'){await page.waitForTimeout(150);assert.equal(posts,0);assert(events.includes('community_invalid_phone'));assert.match(await page.locator('#reg-status').innerText(),/valid 10-digit/);}
 else if(['post-failure','google-failure'].includes(scenario)){await page.getByRole('button',{name:'CONTINUE REGISTRATION'}).waitFor();assert.equal(posts,1);assert.equal(await page.locator('#reg-phone').inputValue(),'6000000000');}
 else{await page.waitForURL('https://chat.whatsapp.com/**',{timeout:6000});assert.equal(handoff,1);assert.equal(posts,1);assert(requests.find(r=>r.kind==='post').valid);}
 }
 }
 assert(requests.every(r=>r.px===account),'account mismatch');
 if(scenario==='privacy-rejected'){assert.equal(events.length,0);assert.equal(requests.find(r=>r.kind==='post').stats,'0');}
 if(scenario.startsWith('google-')){await page.waitForTimeout(150);assert.deepEqual(googleLoads,['GTM-P3CTC62R']);assert.equal(googleEvents.filter(x=>x==='ipo_join_button_click').length,1);assert.equal(googleEvents.filter(x=>x==='ipo_registration_success').length,scenario==='google-success'?1:0);assert.equal(googleEvents.filter(x=>x==='ipo_whatsapp_handoff').length,scenario==='google-success'?1:0);}else assert.equal(googleLoads.length,0);
 assert.deepEqual(errors,[]);
 results.push({account,scenario,pass:true,posts,handoff,events});
 }catch(e){results.push({account,scenario,pass:false,error:e.message,posts,handoff,events});}
 finally{await ctx.close();}
 }
}
await browser.close();
console.log(JSON.stringify(results,null,2));fs.writeFileSync('isolated-form-report.json',JSON.stringify(results,null,2));
if(results.some(x=>!x.pass))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
