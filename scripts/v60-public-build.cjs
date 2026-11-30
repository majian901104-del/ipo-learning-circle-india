'use strict';
// Build only public static assets. Never publish Worker sources, migrations, tests or operational notes.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=process.cwd(),out=path.join(root,'_site');
fs.rmSync(out,{recursive:true,force:true});fs.mkdirSync(out,{recursive:true});
const files=fs.readdirSync(root,{withFileTypes:true}).filter(e=>e.isFile()&&(/\.(html|css|js|png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(e.name)||['robots.txt','sitemap.xml','search-index.json','CNAME'].includes(e.name)));
for(const e of files)fs.copyFileSync(path.join(root,e.name),path.join(out,e.name));
fs.mkdirSync(path.join(out,'data'),{recursive:true});
for(const n of ['approved-exchange-providers.json','approved-exchange-snapshots.json','sebi-public-issue-filings.json'])fs.copyFileSync(path.join(root,'data',n),path.join(out,'data',n));
fs.writeFileSync(path.join(out,'.nojekyll'),'');
const read=n=>fs.readFileSync(path.join(out,n),'utf8');
for(const n of ['index.html','ipo-community.html','ipo-instant-join.html','ipo-mobile-preview.html','ipo-dashboard.html','analytics-dashboard.html','privacy.html'])if(!fs.existsSync(path.join(out,n)))throw Error('Missing required route: '+n);
const preview=read('ipo-mobile-preview.html');
if(/<script\b|<form\b|workers\.dev/i.test(preview))throw Error('Preview must remain inert');
const links=[];
for(const e of files.filter(e=>e.name.endsWith('.html'))){
 const html=read(e.name);
 for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
  if(/\bsrc\s*=|type\s*=\s*["'](?:application\/ld\+json|application\/json)/i.test(match[1]))continue;
  try{new vm.Script(match[2],{filename:e.name})}catch(err){throw Error(e.name+' inline script: '+err.message)}
 }
 for(const match of html.matchAll(/\b(?:href|src)=["']([^"']+)["']/gi)){
  const v=match[1];if(/^(?:[a-z]+:|\/\/|#)/i.test(v))continue;
  const p=v.split(/[?#]/)[0];if(!p||p==='/'||p==='.'||p.includes('{'))continue;
  if(!fs.existsSync(path.resolve(out,p.replace(/^\//,''))))links.push(e.name+' -> '+v);
 }
}
console.log('Public files: '+files.length+'; missing local reference warnings: '+links.length);
for(const l of [...new Set(links)])console.warn(l);
fs.writeFileSync(path.join(root,'public-link-audit.json'),JSON.stringify([...new Set(links)],null,2));
