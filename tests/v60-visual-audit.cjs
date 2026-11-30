'use strict';
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path');
const site='https://angelresearchindia.com',out='visual-audit';
fs.mkdirSync(out,{recursive:true});
const pages=fs.readdirSync('_site').filter(x=>x.endsWith('.html')&&x!=='404.html');
(async()=>{
const browser=await chromium.launch({headless:true});
const results=[];
for(const viewport of [{width:390,height:844},{width:1440,height:900}]){
 const ctx=await browser.newContext({viewport,locale:'en-IN',timezoneId:'Asia/Kolkata',extraHTTPHeaders:{DNT:'1','Sec-GPC':'1'}});
 // Read-only: prevent marketing measurement, registration and any external navigation.
 await ctx.route('**/*',route=>{const req=route.request(),u=new URL(req.url());return req.method()!=='GET'||(!['angelresearchindia.com','www.angelresearchindia.com'].includes(u.hostname))?route.abort():route.continue()});
 for(const name of pages){
  const p=await ctx.newPage(),errors=[],resources=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('response',r=>{if(r.status()>=400&&r.url().startsWith(site+'/'))resources.push({url:r.url().split('?')[0],status:r.status()})});
  let result={name,width:viewport.width};
  try{
   const response=await p.goto(site+'/'+name,{waitUntil:'domcontentloaded',timeout:16000});
   await p.waitForTimeout(600);
   const state=await p.evaluate(()=>({title:document.title,heading:document.querySelector('h1')?.textContent?.trim(),overflow:document.documentElement.scrollWidth-innerWidth,brokenImages:[...document.images].filter(x=>x.complete&&!x.naturalWidth).length,ipoCards:document.querySelectorAll('[data-ipo-board] .ipo-card').length,interactiveIPO:!!document.querySelector('.ipo-board-head'),formVisible:!!document.querySelector('#reg-fields')&&getComputedStyle(document.querySelector('#reg-fields')).display!=='none'}));
   result={...result,status:response?.status(),...state,errors,resources};
   await p.screenshot({path:path.join(out,viewport.width+'-'+name+'.png'),fullPage:true,animations:'disabled',timeout:12000});
  }catch(e){result.error=e.message.slice(0,300)}
  results.push(result);console.log(JSON.stringify(result));await p.close();
 }
 await ctx.close();
}
await browser.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(results,null,2));
const failed=results.filter(x=>x.error||x.status!==200||x.overflow>4||x.errors?.length||x.resources?.length||(['ipo-dashboard.html','ipo-current.html'].includes(x.name)&&!x.interactiveIPO));
console.log('VISUAL AUDIT: '+results.length+' views; '+failed.length+' flagged');
if(failed.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
