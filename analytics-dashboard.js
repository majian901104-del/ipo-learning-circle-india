/* Angel Research V3.2 private dashboard.
 * The owner key is held ONLY in JS memory, never localStorage/cookies/URL.
 * Owner-entered non-credential marketing figures are saved in this browser
 * and are not automatically synced across devices.
 */
(function(w,d){
'use strict';
const $=id=>d.getElementById(id);
const fmt=n=>new Intl.NumberFormat('zh-CN',{maximumFractionDigits:0}).format(Math.max(0,Math.round(Number(n)||0)));
const money=n=>Number.isFinite(n)?new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(n):'—';
const pct=(num,den)=>den>0?(100*num/den).toFixed(1)+'%':'—';
const keyFor=(item)=>String(item.source||'direct')+'|'+String(item.campaign||'direct');
const LOCAL_KEY='angel_research_campaign_manual_v32';
let accessKey='',report=null,days=7,filter='',loading=false,notes={},excludeTest=true,loginBusy=false;
const zones={vn:{name:'越南',iana:'Asia/Ho_Chi_Minh',offset:420},in:{name:'印度',iana:'Asia/Kolkata',offset:330},cn:{name:'中国',iana:'Asia/Shanghai',offset:480}};
let zone='vn',mode='rolling',pendingReport=false;
try{const saved=w.localStorage.getItem('angel_report_timezone_v59');if(Object.hasOwn(zones,saved))zone=saved}catch(_e){}
const dayAt=(delta=0)=>new Date(Date.now()+zones[zone].offset*60000+delta*86400000).toISOString().slice(0,10);
const dateLabel=ms=>new Intl.DateTimeFormat('zh-CN',{timeZone:zones[zone].iana,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(ms));
function rangeParams(){
 const p=new URLSearchParams({days:String(days),tz:zone,exclude_test:excludeTest?'1':'0'});
 if(mode!=='rolling'){p.set('from',$('report-from').value);p.set('to',$('report-to').value)}
 return p;
}
function timezoneUi(){
 $('report-tz').value=zone;
 for(const el of d.querySelectorAll('.header-tz'))el.textContent='数据汇总时区：'+zones[zone].name;
 $('report-from').max=dayAt();$('report-to').max=dayAt();
 w.AngelReportTime={zone,iana:zones[zone].iana,offset:zones[zone].offset,format:dateLabel};
 if(typeof w.CustomEvent==='function')w.dispatchEvent(new w.CustomEvent('angel-report-timezone'));
}
function selectRange(next,button){
 mode=next;
 if(mode==='today'||mode==='yesterday')$('report-from').value=$('report-to').value=dayAt(mode==='today'?0:-1);
 d.querySelectorAll('[data-days],[data-calendar]').forEach(x=>{x.classList.toggle('active',x===button);x.setAttribute('aria-pressed',x===button?'true':'false')});
}
let worker='';
try{
 const config=w.AngelConversionConfig||{};
 const u=new URL(config.workerBase||'');
 if(config.enabled===true&&u.protocol==='https:'&&u.pathname==='/'&&u.search===''&&u.hash==='')worker=u.origin;
}catch(_e){}
function setNotice(msg,kind=''){
 const node=$('status');node.textContent=msg;node.className='notice'+(kind?' '+kind:'');
}
function locked(){
 report=null;accessKey='';$('access-key').value='';$('auth-panel').hidden=false;$('reporting').hidden=true;
 if(typeof w.CustomEvent==='function')w.dispatchEvent(new w.CustomEvent('angel-admin-session-end'));
 $('source-status').className='source-status';$('source-status').lastChild.textContent=' 尚未解锁管理权限';
 setNotice('管理后台已锁定。登录一次后即可查看报表、管理主群与备用群。');
}
function loadNotes(){
 try{
  const value=JSON.parse(w.localStorage.getItem(LOCAL_KEY)||'{}');
  if(value&&typeof value==='object'&&!Array.isArray(value))notes=value;
 }catch(_e){notes={}}
}
function saveNotes(){
 try{w.localStorage.setItem(LOCAL_KEY,JSON.stringify(notes))}catch(_e){
   setNotice('当前浏览器无法保存手工录入的推广费用或进群人数，Cloudflare 原始统计不受影响。','error');
 }
}
function noteValue(item,field){
 const record=notes[keyFor(item)]||{};
 const n=Number(record[field]);
 return Number.isFinite(n)&&n>=0?n:0;
}
function noteHas(item,field){
 return Boolean(notes[keyFor(item)]&&Object.prototype.hasOwnProperty.call(notes[keyFor(item)],field));
}
function saveField(item,field,text){
 const k=keyFor(item),rec=notes[k]||{};
 if(text.trim()==='')delete rec[field];
 else{
   const x=Number(text);
   if(!Number.isFinite(x)||x<0){setNotice('请输入非负数，或清空输入框。','error');return false}
   rec[field]=Math.floor(x);
 }
 notes[k]=rec;
 saveNotes();
 renderTotals();renderTable();renderCostRank();
 return true;
}
function td(row,value,className){
 const cell=d.createElement('td');cell.textContent=String(value);
 if(className)cell.className=className;
 row.appendChild(cell);return cell;
}
function editCell(row,item,field){
 const cell=d.createElement('td');
 const input=d.createElement('input');
 input.type='number';input.min='0';input.step='1';input.inputMode='numeric';
 input.setAttribute('aria-label',({spend:'推广费用',impressions:'帖子曝光量',joins:'真实进群人数'}[field]||field)+'：'+item.campaign);
 input.placeholder='—';
 input.value=noteHas(item,field)?String(noteValue(item,field)):'';
 input.addEventListener('change',()=>{saveField(item,field,input.value)});
 cell.appendChild(input);row.appendChild(cell);return cell;
}
function renderTable(){
 const body=$('campaign-body');body.textContent='';
 if(!report)return;
 const rows=report.campaigns.filter(c=>(
  (c.campaign+' '+c.source).toLowerCase().includes(filter)));
 if(!rows.length){
   const row=d.createElement('tr'),cell=d.createElement('td');
   cell.colSpan=14;cell.className='empty-row';cell.textContent='选定时间内暂无符合条件的推广活动数据。';
   row.appendChild(cell);body.appendChild(row);return;
 }
 rows.forEach(c=>{
   const row=d.createElement('tr');
   const name=td(row,c.campaign==='direct'?'直接访问':(c.campaign||'直接访问'));
   const src=d.createElement('span');src.className='source';src.textContent='来源：'+({direct:'直接访问',x:'X 平台',youtube:'YouTube',facebook:'Facebook',instagram:'Instagram'}[c.source]||c.source||'直接访问');name.appendChild(src);
   td(row,fmt(c.visitorSessions||0));td(row,fmt(c.clickSessions||0));
   td(row,fmt(c.views));td(row,fmt(c.redirects));td(row,pct(c.redirects,c.views));
   td(row,fmt(c.indiaViews||0));td(row,pct(c.indiaViews||0,c.views));td(row,fmt(c.indiaRedirects||0));
   editCell(row,c,'spend');editCell(row,c,'impressions');editCell(row,c,'joins');
   const joins=noteValue(c,'joins'),spent=noteValue(c,'spend');
   td(row,noteHas(c,'spend')&&c.redirects>0?money(spent/c.redirects):'—');
   td(row,joins>0&&noteHas(c,'spend')?money(spent/joins):'—');
   body.appendChild(row);
 });
}
function renderTotals(){
 if(!report)return;
 const t=report.totals||{};
 $('metric-sessions').textContent=t.visitorSessions>0?fmt(t.visitorSessions):'—';
 $('metric-click-sessions').textContent=t.clickSessions>0?fmt(t.clickSessions):'—';
 $('metric-views').textContent=fmt(t.views);
 $('metric-clicks').textContent=fmt(t.redirects);
 $('metric-rate').textContent=pct(t.redirects,t.views);
 let matchedSpend=0,matchedJoins=0;
 for(const c of report.campaigns){
   if(noteHas(c,'spend')&&noteHas(c,'joins')&&noteValue(c,'joins')>0){
     matchedSpend+=noteValue(c,'spend');matchedJoins+=noteValue(c,'joins');
   }
 }
 $('metric-cpa').textContent=matchedJoins>0?money(matchedSpend/matchedJoins):'—';
}
function renderTrend(){
 const el=$('daily-chart');el.textContent='';
 const rows=report?.daily||[];
 const body=$('daily-report-body');if(body){body.replaceChildren();for(const item of rows){const tr=d.createElement('tr');for(const v of [item.day,fmt(item.views),fmt(item.redirects),pct(item.redirects,item.views),item.registrations==null?'—':fmt(item.registrations)])td(tr,v);body.appendChild(tr)}}
 if(!rows.length){const m=d.createElement('p');m.className='chart-empty';m.textContent='该时间段暂无访问或跳转记录。';el.appendChild(m);return}
 const max=Math.max(1,...rows.flatMap(v=>[Number(v.views)||0,Number(v.redirects)||0]));
 for(const item of rows){
  const x=d.createElement('div');x.className='day-bar';
  for(const [field,cls] of [['views','views'],['redirects','clicks']]){
    const col=d.createElement('div');col.className='col '+cls;
    col.style.height=Math.max(0,(Number(item[field])||0)/max*164)+'px';
    col.title=item.day+' · '+(field==='views'?'访问次数':'WS跳转次数')+'：'+fmt(item[field]);
    x.appendChild(col);
  }
  const label=d.createElement('span');label.className='date';
  const parts=String(item.day||'').split('-');
  label.textContent=parts.length===3?parts[1]+'/'+parts[2]:item.day;
  x.appendChild(label);el.appendChild(x);
 }
}
const countryNames={
 IN:'印度',MY:'马来西亚',CA:'加拿大',US:'美国',SG:'新加坡',
 GB:'英国',AU:'澳大利亚',AE:'阿联酋',CN:'中国',HK:'中国香港',
 DE:'德国',JP:'日本',PK:'巴基斯坦',BD:'孟加拉国',LK:'斯里兰卡',
 NP:'尼泊尔',ID:'印度尼西亚',TH:'泰国',PH:'菲律宾',VN:'越南'
};
const countryName=code=>{const key=String(code||'').toUpperCase();return countryNames[key]||(key==='UNK'||key==='UNKNOWN'?'未知':(key||'未知'))};
const indiaRegions={MH:'马哈拉施特拉邦',DL:'德里',KA:'卡纳塔克邦',TN:'泰米尔纳德邦',TG:'特伦甘纳邦',TS:'特伦甘纳邦',GJ:'古吉拉特邦',RJ:'拉贾斯坦邦',UP:'北方邦',WB:'西孟加拉邦',KL:'喀拉拉邦',HR:'哈里亚纳邦',PB:'旁遮普邦',MP:'中央邦',BR:'比哈尔邦',OD:'奥迪沙邦',AP:'安得拉邦',AS:'阿萨姆邦',JK:'查谟和克什米尔',HP:'喜马偕尔邦',UK:'北阿坎德邦',CG:'恰蒂斯加尔邦',GA:'果阿邦'};
const malaysiaRegions={'14':'吉隆坡','10':'雪兰莪','07':'槟城','01':'柔佛','12':'沙巴','13':'砂拉越','05':'霹雳','09':'玻璃市'};
function regionDisplay(x){const c=String(x.country||'').toUpperCase(),r=String(x.region||'').toUpperCase();
 if(r==='UNKNOWN'||r==='UNK'||!r)return countryName(c)+' · 地区未知';
 const lookup=c==='IN'?indiaRegions:c==='MY'?malaysiaRegions:{};
 return countryName(c)+' · '+r+(lookup[r]?'（'+lookup[r]+'）':'');
}
const osNames={ios:'iOS / iPhone',android:'Android',windows:'Windows',macos:'macOS',
 linux:'Linux',other:'其他系统',unknown:'系统未知'};
const deviceNames={mobile:'手机',tablet:'平板',desktop:'电脑',unknown:'未知设备'};
function barList(id,rows,labelText,valueText,maxItems){
 const el=$(id);el.textContent='';
 const data=(rows||[]).slice(0,maxItems||8);
 if(!data.length){const msg=d.createElement('p');msg.className='chart-empty';
   msg.textContent='暂无可用数据（旧记录可能未采集此字段）';el.appendChild(msg);return}
 const max=Math.max(1,...data.map(x=>Number(x.views)||0));
 for(const item of data){
   const div=d.createElement('div');div.className='country-item';
   const label=d.createElement('div');label.className='country-name';
   label.textContent=labelText(item);label.title=label.textContent;
   const track=d.createElement('div');track.className='country-track';
   const bar=d.createElement('span');bar.style.width=Math.min(100,(Number(item.views)||0)/max*100)+'%';track.appendChild(bar);
   const val=d.createElement('div');val.className='country-count';val.textContent=fmt(item.views);
   div.appendChild(label);div.appendChild(track);div.appendChild(val);el.appendChild(div);
 }
}
function renderCountries(){
 barList('country-list',report?.countries,x=>countryName(x.country)+' ('+x.country+')',null,9);
}
function renderChannelDevices(){
 const host=$('channel-device-body');if(!host)return;host.replaceChildren();
 const rows=report?.channelDevices;
 const chosen=$('channel-device-filter')?.value||'all';
 const sources=$('channel-device-filter');
 if(sources&&Array.isArray(rows)){
  sources.replaceChildren();const all=d.createElement('option');all.value='all';all.textContent='全部渠道';sources.appendChild(all);
  for(const name of [...new Set(rows.map(x=>x.source))].sort()){const o=d.createElement('option');o.value=name;o.textContent=name;sources.appendChild(o)}
  sources.value=[...sources.options].some(o=>o.value===chosen)?chosen:'all';
 }
 const selected=Array.isArray(rows)?rows.filter(x=>!sources||sources.value==='all'||x.source===sources.value):[];
 if(!selected.length){const tr=d.createElement('tr'),td=d.createElement('td');td.colSpan=5;td.textContent=Array.isArray(rows)?'暂无达到展示门槛的数据':'新报表服务尚未上线或暂不可用';tr.appendChild(td);host.appendChild(tr);return}
 for(const x of selected){const tr=d.createElement('tr');for(const value of [x.source,deviceNames[x.device]||'未知设备',osNames[x.os]||x.os||'未知系统',x.views==null?'—':fmt(x.views),x.registrations==null?'—':fmt(x.registrations)]){const td=d.createElement('td');td.textContent=value;tr.appendChild(td)}host.appendChild(tr)}
}
d.addEventListener('change',e=>{if(e.target.id==='channel-device-filter')renderChannelDevices()});
function renderDevices(){
 barList('device-list',report?.devices,x=>(deviceNames[x.device]||'其他设备')+' · '+(osNames[x.os]||x.os||'未知系统'),null,10);
 renderChannelDevices();
 barList('model-list',report?.models,x=>(x.model||'未知').replaceAll('_',' ')+' · '+(osNames[x.os]||x.os),null,7);
}
function renderRegions(){
 barList('region-list',report?.regions,x=>regionDisplay(x),null,11);
}
function renderIndia(){
 const countries=report?.countries||[];
 const india=(report?.campaigns||[]).reduce((a,c)=>({
  views:a.views+(Number(c.indiaViews)||0),
  redirects:a.redirects+(Number(c.indiaRedirects)||0)
 }),{views:0,redirects:0});
 const allViews=Number(report?.totals?.views)||0;
 $('india-views').textContent=fmt(india.views);
 $('india-clicks').textContent=fmt(india.redirects);
 $('india-share').textContent=pct(india.views,allViews);
 const regional=(report?.regions||[]).filter(r=>String(r.country).toUpperCase()==='IN'&&
  !['UNKNOWN','UNK',''].includes(String(r.region||'').toUpperCase()));
 barList('india-region-list',regional,r=>regionDisplay(r),null,10);
 // Ensure the overall country share is never mistaken for individual residents.
 const typed=(report?.devices||[]).reduce((a,v)=>a+(String(v.device||'unknown')!=='unknown'?(Number(v.views)||0):0),0);
 $('device-coverage').textContent=allViews>0?pct(typed,allViews):'—';
}
function renderCostRank(){
 const host=$('cost-rank-list');host.textContent='';
 const candidates=(report?.campaigns||[]).filter(c=>c.redirects>0&&noteHas(c,'spend')&&
   (c.campaign+' '+c.source).toLowerCase().includes(filter))
   .map(c=>({campaign:c.campaign,source:c.source,clicks:c.redirects,views:c.views,
     spend:noteValue(c,'spend'),cost:noteValue(c,'spend')/c.redirects,
     joins:noteHas(c,'joins')?noteValue(c,'joins'):null}))
   .sort((a,b)=>a.cost-b.cost).slice(0,7);
 if(!candidates.length){
   const msg=d.createElement('p');msg.className='chart-empty';
   msg.textContent='暂无可比较的付费活动。请先在博主表格填写推广费用，并确保该活动已有WS跳转记录。';
   host.appendChild(msg);return;
 }
 candidates.forEach((x,i)=>{
  const line=d.createElement('div');line.className='rank-row';
  const num=d.createElement('span');num.className='rank-no';num.textContent=String(i+1).padStart(2,'0');
  const info=d.createElement('div');info.className='rank-info';
  const name=d.createElement('strong');name.textContent=x.campaign;
  const sub=d.createElement('small');sub.textContent='来源 '+x.source+' · 跳转 '+fmt(x.clicks)+' 次 · 总费用 '+money(x.spend)+
    (x.joins!==null?' · 已核实进群 '+fmt(x.joins)+' 人':' · 实际进群未登记');
  info.appendChild(name);info.appendChild(sub);
  const result=d.createElement('div');result.className='rank-cost';
  const amount=d.createElement('b');amount.textContent=money(x.cost);
  const detail=d.createElement('small');detail.textContent='每次WS跳转';
  result.appendChild(amount);result.appendChild(detail);
  line.appendChild(num);line.appendChild(info);line.appendChild(result);host.appendChild(line);
 });
}
function renderCommunityFunnel(){
 const root=$('community-funnel');if(!root)return;
 root.replaceChildren();
 const heading=d.createElement('h3');heading.textContent='登记与进群链路诊断';root.appendChild(heading);
 const note=d.createElement('p');note.textContent='按所选时间及渠道显示事件次数；重试可能重复计数，备用群使用次数不是实际入群人数。隐私拒绝的统计不包含在内。';root.appendChild(note);
 if(!Array.isArray(report?.communityFunnel)){const p=d.createElement('p');p.textContent='链路统计暂不可用，请确认 Worker 已升级及报表服务正常。';root.appendChild(p);return}
 const labels={community_invalid_name:"姓名验证失败",community_invalid_age:"年龄未选择",community_invalid_phone:"手机号码验证失败",community_invalid_consent:"隐私确认未勾选",community_prepare_timeout:"注册凭证超时",community_prepare_connection:"注册接口连接失败",community_prepare_storage:"注册存储异常",community_prepare_response:"注册响应格式异常",community_prepare_group_unavailable:"注册群邀请不可用",community_prepare_other:"其他注册接口异常",community_prepare_retry:"注册凭证自动重试",community_form_visible:'浏览器表单已显示',community_submit_click:'点击提交按钮',community_form_open:'表单就绪',community_form_attempt:'提交尝试',community_form_error:'登记异常',community_form_success:'登记成功',community_region_denied:'地区拒绝',community_group_unavailable:'群地址不可用',community_standby_selected:'备用群路由',community_form_start:'开始填写',community_client_invalid:'浏览器表单验证失败',community_prepare_failed:'表单加载失败',community_submit_failed:'提交连接异常',community_handoff_attempt:'浏览器跳转尝试',community_meta_opt_in:'Meta已授权提交',community_meta_not_opted_in:'Meta未授权提交',community_network_denied:'风险网络拒绝',community_network_unverified:'网络未验证',capi_accepted:'CAPI接口接收',capi_rejected:'CAPI接口拒绝',capi_transport_error:'CAPI传输异常',capi_missing_context:'CAPI缺少匹配标识',capi_not_enabled:'CAPI未启用',page_view:'网站访问',join_click:'WS跳转'};
 const channels=new Map();
 for(const row of report.communityFunnel){if(!Object.hasOwn(labels,row.event))continue;const rawSource=String(row.source||'direct');const key=['google','google_ads'].includes(rawSource)?'google':rawSource;if(!channels.has(key))channels.set(key,{});const c=channels.get(key);c[row.event]=(c[row.event]||0)+Math.max(0,Number(row.total)||0)}
 if(!channels.has('google'))channels.set('google',{});
 const groups=[{title:'01 / 注册与跳转',keys:['community_form_open','community_form_visible','community_form_start','community_submit_click','community_form_attempt','community_form_success','community_handoff_attempt']},{title:'02 / 网络与提交异常',keys:['community_region_denied','community_network_denied','community_network_unverified','community_group_unavailable','community_prepare_failed','community_client_invalid','community_form_error','community_submit_failed']},{title:'03 / 表单失败详细原因',keys:['community_invalid_name','community_invalid_age','community_invalid_phone','community_invalid_consent','community_prepare_timeout','community_prepare_connection','community_prepare_storage','community_prepare_response','community_prepare_group_unavailable','community_prepare_other','community_prepare_retry']},{title:'04 / 广告测量诊断',keys:['community_meta_opt_in','community_meta_not_opted_in','capi_accepted','capi_rejected','capi_transport_error','capi_missing_context','capi_not_enabled']}];
 for(const group of groups){const h=d.createElement('h4');h.textContent=group.title;h.style.margin='18px 0 8px';root.append(h);const summary=d.createElement('div');summary.className='v67-funnel-summary';
 for(const key of group.keys){const box=d.createElement('div');box.className='metric';const l=d.createElement('span'),v=d.createElement('strong');l.textContent=labels[key];const present=report.communityFunnel.some(x=>x.event===key);v.textContent=present?fmt([...channels.values()].reduce((n,c)=>n+(c[key]||0),0)):'—';box.append(l,v);summary.append(box)}root.append(summary);}
 const explanation=d.createElement('p');explanation.textContent='新事件仅在升级后采集；— 表示无已记录事件，不能区分零发生和无历史覆盖。各环节为不同事件口径，不能直接相减认定个人流失；CAPI 接收不等于广告归因。';root.append(explanation);
 const wrap=d.createElement('div');wrap.style.overflowX='auto';const table=d.createElement('table');table.style.minWidth='2400px';table.style.width='100%';const head=d.createElement('thead'),hr=d.createElement('tr');
 for(const label of ['渠道',...Object.values(labels)]){const th=d.createElement('th');th.textContent=label;hr.appendChild(th)}head.appendChild(hr);table.appendChild(head);
 const body=d.createElement('tbody');for(const [source,c] of channels){const tr=d.createElement('tr');for(const value of [({google:'Google Ads',ig:'Instagram',fb:'Facebook',meta:'Meta',direct:'直接访问'})[source]||source,...Object.keys(labels).map(k=>Object.hasOwn(c,k)?c[k]:'—')]){const td=d.createElement('td');td.textContent=String(value);tr.appendChild(td)}body.appendChild(tr)}table.appendChild(body);wrap.appendChild(table);root.appendChild(wrap);
 if(!report.communityFunnel.length){const p=d.createElement('p');p.textContent='选定时间范围内暂无已记录的链路事件。';root.appendChild(p)}
}
function renderAdAccounts(){
 const host=$('ad-account-report');if(!host)return;host.replaceChildren();
 const h=d.createElement('h2');h.textContent='广告账户独立归因';host.appendChild(h);
 const p=d.createElement('p');p.className='helper';p.textContent='按已记录的来源标记及 px=a/b/c 归因；google/google_ads 归入 Google Ads，google_search 不计入广告渠道。未归因单列。站内登记不含 Google 即时表单，跳转不代表实际进群。— 表示接口尚未提供对应数据。';host.appendChild(p);
 if(!Array.isArray(report?.adAccounts)){const m=d.createElement('p');m.textContent='账户归因接口尚未上线或暂不可用。';host.appendChild(m);return}
 const wrap=d.createElement('div');wrap.style.overflowX='auto';const t=d.createElement('table');t.style.width='100%';t.style.minWidth='640px';const head=d.createElement('thead'),hr=d.createElement('tr');
 for(const x of ['账户','访问','表单就绪','提交尝试','登记成功事件','WS跳转','登记／访问比率']){const th=d.createElement('th');th.textContent=x;hr.appendChild(th)}head.appendChild(hr);t.appendChild(head);
 const body=d.createElement('tbody');const accountRows=report.adAccounts.slice();if(!accountRows.some(x=>x.account==='google')){const pos=accountRows.findIndex(x=>x.account==='unknown');accountRows.splice(pos<0?accountRows.length:pos,0,{account:'google',pending:true});}for(const x of accountRows){const tr=d.createElement('tr');const name={a:'广告户 A',b:'广告户 B',c:'广告户 C',google:'Google Ads',unknown:'未归因'}[x.account]||'未归因';const cells=x.pending?Array(6).fill('—'):[fmt(x.views),fmt(x.opens),fmt(x.attempts),fmt(x.registrations),fmt(x.redirects),pct(x.registrations,x.views)];for(const v of [name,...cells])td(tr,v);body.appendChild(tr)}t.appendChild(body);wrap.appendChild(t);host.appendChild(wrap);
}
function render(){
 renderAdAccounts();
 renderCommunityFunnel();
 renderTotals();renderTable();renderTrend();renderCountries();renderDevices();renderRegions();renderIndia();renderCostRank();
 $('updated-at').textContent='最后更新：'+dateLabel(report.asOf||Date.now());
 $('source-status').className='source-status ready';
 $('source-status').lastChild.textContent=' 已连接真实统计数据';
 $('auth-panel').hidden=true;$('reporting').hidden=false;
}
async function fetchReport(){
 if(!accessKey)return;if(loading){pendingReport=true;return;}
 if(!worker){setNotice('统计服务地址尚未配置，请检查网站连接设置。','error');return}
 const params=rangeParams(),requestKey=accessKey;
 loading=true;$('connect-btn').disabled=true;$('refresh').disabled=true;$('export').disabled=true;
 $('report-range-label').textContent='查询中…';
 setNotice('正在读取 Cloudflare 真实统计数据，请稍候…');
 try{
   const response=await w.fetch(worker+'/report?'+params,{
     method:'GET',mode:'cors',credentials:'omit',cache:'no-store',
     headers:{'Authorization':'Bearer '+accessKey,'Accept':'application/json'}
   });
   let data;
   try{data=await response.json()}catch(_e){throw new Error('统计服务响应格式错误')}
   if(response.status===401){locked();setNotice('本次登录已过期，请重新登录。','error');return}
   if(response.status===503){setNotice('Cloudflare 报表服务暂时不可用；群链接管理仍可使用，请检查 ANALYTICS_SQL 与统计服务配置。','error');return}
   if(!response.ok||data.ok!==true||!Array.isArray(data.campaigns)){
     throw new Error(data.message||'无法获取 Cloudflare 统计数据');
   }
   if(requestKey!==accessKey)return;
   if(data.timezone!==params.get('tz')||(params.has('from')&&(data.from!==params.get('from')||data.to!==params.get('to'))))throw Error('Worker 尚未支持新版日期或时区，未显示错误口径的数据');
   if(params.toString()!==rangeParams().toString()){pendingReport=true;return}
   report=data;render();
   $('report-range-label').textContent=zones[zone].name+' · '+(data.from?data.from+' 至 '+data.to:'最近 '+data.days+' 天（滚动）');
   $('export').disabled=false;
   const scope=data.ipDedup?.enabled?'已启用公网 IP / 24 小时统计去重（仅新事件，旧数据不会回算）':'目前按事件次数统计，IP 去重尚未启用';
   setNotice('已连接真实数据；'+(excludeTest?'已排除测试活动。':'当前包含测试活动。')+' '+scope+'。IP 不等于独立人数，点击不等于实际进群。','ok');
 }catch(error){$('report-range-label').textContent='查询失败；旧数据未更新';setNotice('读取私有报表失败：'+String(error?.message||'网络错误').slice(0,200),'error')}
 finally{loading=false;$('connect-btn').disabled=false;$('refresh').disabled=false;if(pendingReport){pendingReport=false;fetchReport()}}
}
function csvField(value){
 let s=String(value??'');
 if(/^[=+\-@\t\r]/.test(s))s="'"+s;
 return '"'+s.replace(/"/g,'""')+'"';
}
function exportCsv(){
 if(!report)return;
 const header=['推广活动','流量来源','访问会话估算','WS点击会话估算','网页访问次数','WS跳转次数','次数比率','印度访问次数','印度访问占比','印度WS跳转次数','推广费用INR(手工)','帖子曝光量(手工)','实际进群人数(手工)','每次WS跳转成本INR','每位真实进群成本INR'];
 const rows=report.campaigns.filter(c=>(c.campaign+' '+c.source).toLowerCase().includes(filter)).map(c=>{
  const joins=noteValue(c,'joins'),spent=noteValue(c,'spend');
  return[c.campaign,c.source,c.visitorSessions||0,c.clickSessions||0,c.views,c.redirects,
   pct(c.redirects,c.views),c.indiaViews||0,pct(c.indiaViews||0,c.views),c.indiaRedirects||0,
   noteHas(c,'spend')?spent:'',
   noteHas(c,'impressions')?noteValue(c,'impressions'):'',
   noteHas(c,'joins')?joins:'',
   c.redirects>0&&noteHas(c,'spend')?(spent/c.redirects).toFixed(2):'',
   joins>0&&noteHas(c,'spend')?(spent/joins).toFixed(2):''];
 });
 const csv='\uFEFF'+[header,...rows].map(row=>row.map(csvField).join(',')).join('\r\n');
 const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
 const a=d.createElement('a');a.href=url;a.download='AngelResearch_推广数据_'+days+'天'+(excludeTest?'_排除测试':'_含测试')+'.csv';
 d.body.appendChild(a);a.click();a.remove();w.setTimeout(()=>URL.revokeObjectURL(url),1500);
}
function init(){
 loadNotes();timezoneUi();$('report-from').value=$('report-to').value=dayAt();
 if(!worker)setNotice('Cloudflare 统计服务地址不可用，请检查网站配置。','error');
 $('generate-key').addEventListener('click',async()=>{
   const bytes=new Uint8Array(32);
   w.crypto.getRandomValues(bytes);
   const generated=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
   $('access-key').value=generated;
   try{
     await w.navigator.clipboard.writeText(generated);
     setNotice('安全密钥已在浏览器生成并复制。首次配置时将它保存为 Cloudflare 的 REPORT_ACCESS_KEY Secret。不要在聊天、截图或公开文件中分享。','ok');
   }catch(_e){
     setNotice('已生成安全密钥，但浏览器阻止了自动复制。请私下从输入框复制，勿截图公开。','error');
   }
 });
 $('access-form').addEventListener('submit',async event=>{
  event.preventDefault();
  if(loginBusy)return;
  const secret=$('access-key').value;
  if(secret.length<32){setNotice('请输入已配置的管理员登录密钥。','error');return}
  $('access-key').value='';
  if(!worker){setNotice('暂时无法连接到 Cloudflare 登录服务。','error');return}
  loginBusy=true;$('connect-btn').disabled=true;
  setNotice('正在验证管理员身份…');
  try{
    const response=await w.fetch(worker+'/admin/session',{
      method:'POST',mode:'cors',credentials:'omit',cache:'no-store',
      headers:{'Content-Type':'application/json','Accept':'application/json'},
      body:JSON.stringify({key:secret})
    });
    const data=await response.json();
    if(!response.ok||data.ok!==true||typeof data.token!=='string'||!data.token.startsWith('s35.'))
      throw Error(response.status===401?'登录密钥不正确':'统一认证服务不可用');
    accessKey=data.token;
    $('auth-panel').hidden=true;
    if(typeof w.CustomEvent==='function')w.dispatchEvent(new w.CustomEvent('angel-admin-session',{detail:{
      token:data.token,expiresAt:data.expiresAt,role:'owner'
    }}));
    setNotice('登录成功。本次会话最多有效四小时，可在同一后台管理报表与 WhatsApp 群链接。','ok');
    await fetchReport();
  }catch(e){
    setNotice('登录失败：'+String(e?.message||'网络异常')+'。请使用原 LINK_ADMIN_KEY，勿重复生成新密钥。','error');
  }finally{loginBusy=false;$('connect-btn').disabled=false}
 });
 w.addEventListener('angel-admin-request-lock',locked);
  d.querySelectorAll('[data-days]').forEach(b=>b.addEventListener('click',()=>{
   const next=Number(b.dataset.days);if(![1,7,30].includes(next))return;
   days=next;selectRange('rolling',b);
   if(accessKey)fetchReport();
 }));
 d.querySelectorAll('[data-calendar]').forEach(b=>b.addEventListener('click',()=>{
   if(b.dataset.calendar==='custom'){ $('report-from').focus();return }
   selectRange(b.dataset.calendar,b);fetchReport();
 }));
 $('report-apply').addEventListener('click',()=>{
   const a=$('report-from').value,b=$('report-to').value;
   if(!a||!b||a>b||b>dayAt()||Date.parse(b)-Date.parse(a)>30*86400000){$('report-range-label').textContent='请选择有效日期，最多31天，不能晚于今天';return}
   selectRange('custom',d.querySelector('[data-calendar="custom"]'));fetchReport();
 });
 $('report-tz').addEventListener('change',()=>{
   if(!Object.hasOwn(zones,$('report-tz').value))return;
   zone=$('report-tz').value;try{w.localStorage.setItem('angel_report_timezone_v59',zone)}catch(_e){}
   timezoneUi();if(mode==='today'||mode==='yesterday')$('report-from').value=$('report-to').value=dayAt(mode==='today'?0:-1);
   fetchReport();
 });
 $('exclude-tests').addEventListener('change',event=>{
   if(loading){event.target.checked=excludeTest;return}
   excludeTest=event.target.checked;
   if(accessKey)fetchReport();
 });
 $('refresh').addEventListener('click',fetchReport);
 $('lock').addEventListener('click',locked);
 $('export').addEventListener('click',exportCsv);
 $('daily-export')?.addEventListener('click',()=>{
   if(!report||$('export').disabled)return;
   const rows=[['日期','统计时区','访问次数','WS跳转次数','跳转次数比率','授权登记成功事件'],...report.daily.map(x=>[x.day,zones[report.timezone]?.name||report.timezone,x.views,x.redirects,pct(x.redirects,x.views),x.registrations??''])];
   const u=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(r=>r.map(csvField).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
   const a=d.createElement('a');a.href=u;a.download='AngelResearch_daily_'+(report.from||report.start.slice(0,10))+'_'+report.timezone+'.csv';d.body.appendChild(a);a.click();a.remove();w.setTimeout(()=>URL.revokeObjectURL(u),1500);
 });
 $('search').addEventListener('input',event=>{filter=event.target.value.trim().toLowerCase();renderTable();renderCostRank()});
}
if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',init,{once:true});else init();
})(window,document);
