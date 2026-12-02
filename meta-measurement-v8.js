/* V9.0: IPO submission-time opt-out; explicit denial and browser privacy signals always win. */
(function(w,d){
'use strict';
if(w.AngelMeta&&w.AngelMeta.version==='v90')return;
const ids=Object.freeze({a:'1007713359075189',b:'1211060431597571',c:'1660989562192497'});
const key='angelresearch_meta_measurement_v1',q=new URLSearchParams(w.location.search);
const source=(q.get('utm_source')||'').toLowerCase();
const google=/^google(?:_|$)/.test(source)||['gclid','gbraid','wbraid'].some(k=>q.has(k));
const route=q.has('px')?q.get('px'):(google||w.location.pathname==='/ipo-instant-join.html')?'unknown':'a';
const account=Object.hasOwn(ids,route)?route:'unknown',id=ids[account];
let ready=false,granted=false;
function allowed(){try{const choice=w.localStorage.getItem(key);return !!id&&(choice==='granted'||(choice==='enabled_optout'&&w.location.pathname==='/ipo-community.html'))&&w.navigator.globalPrivacyControl!==true&&w.navigator.doNotTrack!=='1'&&w.doNotTrack!=='1'}catch(e){return false}}
function sync(){
 if(!allowed()){if(ready&&granted){w.fbq('consent','revoke');granted=false}return false}
 if(ready){if(!granted){w.fbq('consent','grant');granted=true}return true}
 if(w.fbq)return false;
 const n=w.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};
 w._fbq=n;n.push=n;n.loaded=true;n.version='2.0';n.queue=[];
 n('consent','grant');n('set','autoConfig',false,id);n('init',id);n('trackSingle',id,'PageView');
 const tag=d.createElement('script');tag.async=true;tag.src='https://connect.facebook.net/en_US/fbevents.js';d.head.appendChild(tag);
 ready=true;granted=true;return true;
}
function track(event,eventId){try{if(!['ViewContent','Lead','Contact'].includes(event)||!sync())return false;if(eventId)w.fbq('trackSingle',id,event,{}, {eventID:eventId});else w.fbq('trackSingle',id,event);return true}catch(e){return false}}
function trackCustom(event){try{if(!['WhatsAppJoin','FormStart','FormSubmit'].includes(event)||!sync())return false;w.fbq('trackSingleCustom',id,event);return true}catch(e){return false}}
w.AngelMeta=Object.freeze({version:'v90',account,allowed,track,trackCustom});
w.addEventListener('angel-analytics-choice',sync);w.addEventListener('storage',e=>{if(e.key===key||e.key===null)sync()});try{sync()}catch(e){}
})(window,document);
