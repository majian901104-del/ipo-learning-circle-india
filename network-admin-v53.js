(function(w,d){
'use strict';
const $=id=>d.getElementById(id),base=w.AngelConversionConfig?.workerBase;
let token='',epoch=0,busy=false;
const outcomes={allow:'已验证放行',allow_observe:'观察放行',network:'VPN／风险网络',region:'非印度 IP',network_unverified:'验证失败／手动取消准入'};
const actions={allow:'白名单',deny:'黑名单',remove:'取消准入',reset:'恢复默认'};
function row(body,values){const tr=d.createElement('tr');for(const v of values){const td=d.createElement('td');td.textContent=String(v??'—');tr.append(td)}body.append(tr);return tr}
function clear(){for(const id of ['net-metrics','net-operators','net-rules','net-audit','net-defaults'])$(id).textContent=''}
function status(s){$('net-status').textContent=s}
function lock(){epoch++;token='';busy=false;clear();$('net-rule-form').reset();$('net-rule-form').querySelector('button').disabled=true;status('请先统一管理员登录')}
async function api(method='GET',body){
 const response=await fetch(base+'/admin/network?days='+$('net-days').value,{method,headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store'});
 const data=await response.json();if(!response.ok||!data.ok)throw Error(data.error||'请求失败');return data;
}
async function load(){
 if(!token||busy)return;const e=epoch;busy=true;status('正在读取…');
 try{const data=await api();if(e!==epoch)return;clear();
 const counts=Object.fromEntries(data.totals.map(x=>[x.outcome,Number(x.n)||0]));
 const all=Object.values(counts).reduce((a,b)=>a+b,0),blocked=all-(counts.allow||0)-(counts.allow_observe||0);
 const values=[...Object.entries(outcomes).map(([k,label])=>[label,counts[k]||0]),['拦截率',all?(100*blocked/all).toFixed(1)+'%':'—']];
 for(const [name,value] of values){const box=d.createElement('div');box.className='metric';const l=d.createElement('span'),v=d.createElement('strong');l.textContent=name;v.textContent=String(value);box.append(l,v);$('net-metrics').append(box)}
 const brands={45609:'Bharti Airtel',24560:'Bharti Airtel',9829:'BSNL',38266:'Vodafone Idea (Vi)',45271:'Vodafone Idea (Vi)',24186:'RailTel',17665:'ONEOTT / One Broadband',16509:'Amazon Web Services',55836:'Reliance Jio',55577:'ACT Fibernet',45775:'Wish Net'};
 const grouped=new Map();
 for(const x of data.operators){
  const key=x.asn>0?'AS'+x.asn:'unknown:'+x.org;
  if(!grouped.has(key))grouped.set(key,{asn:x.asn,org:x.org,counts:{},total:0});
  const g=grouped.get(key),n=Number(x.n)||0;g.counts[x.outcome]=(g.counts[x.outcome]||0)+n;g.total+=n;
 }
 for(const x of [...grouped.values()].sort((a,b)=>b.total-a.total)){
  const tr=row($('net-operators'),[brands[x.asn]||x.org,x.asn>0?'AS'+x.asn:'未知',Object.entries(x.counts).map(([k,n])=>(outcomes[k]||k)+'：'+n).join(' / '),x.total]);
  if(brands[x.asn])tr.firstChild.title=x.org;
  const td=d.createElement('td');
  if(x.asn>0){const b=d.createElement('button');b.type='button';b.textContent='编辑规则';b.addEventListener('click',()=>{$('net-asn').value=x.asn;$('net-action').value=data.rules.find(y=>y.asn===x.asn)?.decision||'reset';$('net-note').value='';$('net-note').focus()});td.append(b)}tr.append(td);
 }
 for(const x of data.rules)row($('net-rules'),['AS'+x.asn,actions[x.decision]||x.decision,x.note,new Date(x.updated*1000).toLocaleString()]);
 for(const x of data.audit)row($('net-audit'),['AS'+x.asn,actions[x.action]||x.action,x.note,new Date(x.at*1000).toLocaleString()]);
 $('net-defaults').textContent='内置白名单：'+data.defaults.map(x=>'AS'+x).join('、');
 status('读取成功 · '+all+' 次准入检查');}catch(err){if(e===epoch)status('读取失败：'+err.message)}finally{if(e===epoch)busy=false}
}
async function save(event){event.preventDefault();if(!token||busy)return;const asn=Number($('net-asn').value),action=$('net-action').value,note=$('net-note').value.trim();if(!note||!Number.isInteger(asn)||asn<1)return;if(!w.confirm('确认修改 AS'+asn+'：'+actions[action]+'？将影响该运营商的新登记请求。'))return;
 const e=epoch;busy=true;try{await api('POST',{asn,action,note});if(e!==epoch)return;$('net-rule-form').reset();status('规则已保存')}catch(err){if(e===epoch)status('保存失败：'+err.message);return}finally{if(e===epoch)busy=false}await load()}
function init(){lock();$('net-refresh').addEventListener('click',load);$('net-days').addEventListener('change',load);$('net-rule-form').addEventListener('submit',save);w.addEventListener('angel-admin-session',e=>{lock();token=e.detail?.token||'';if(token){$('net-rule-form').querySelector('button').disabled=false;load()}});w.addEventListener('angel-admin-session-end',lock);d.querySelector('[data-admin-view="network"]')?.addEventListener('click',load)}
if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',init,{once:true});else init();
})(window,document);
