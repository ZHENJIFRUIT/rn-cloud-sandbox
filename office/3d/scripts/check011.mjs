#!/usr/bin/env node
// RN-OFFICE-011 simulated interaction check (NOT an iPhone acceptance): headless Chrome, 390×844 and 1280×800. Needs the local
// preview server and a local office/app/snapshot.json (git-ignored), so it spends no anonymous GitHub quota:
//   GITHUB_TOKEN=… node office/collect.mjs --out office/app/snapshot.json && node office/scripts/serve.mjs 8791
//   node office/3d/scripts/check011.mjs <outDir> [baseUrl]
import { spawn } from 'node:child_process'; import { mkdtempSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
async function open({w=1280,h=800,mobile=false,dsf=1,url,port=9377}){
 const proc=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new',`--remote-debugging-port=${port}`,`--user-data-dir=${mkdtempSync(join(tmpdir(),'rn11-'))}`,'--no-first-run','--enable-unsafe-swiftshader','--use-angle=swiftshader','about:blank'],{stdio:'ignore'});
 let ws; for(let i=0;i<60&&!ws;i++){try{const v=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();ws=v.find(t=>t.type==='page')?.webSocketDebuggerUrl}catch{} await sleep(200)}
 const s=new WebSocket(ws); await new Promise(r=>s.addEventListener('open',r)); let id=0; const p=new Map(); const errors=[],reqs=[];
 s.addEventListener('message',m=>{const d=JSON.parse(m.data); if(d.id&&p.has(d.id)){p.get(d.id)(d);p.delete(d.id)} if(d.method==='Runtime.exceptionThrown')errors.push(d.params.exceptionDetails.exception?.description??d.params.exceptionDetails.text); if(d.method==='Log.entryAdded'&&d.params.entry.level==='error')errors.push(d.params.entry.text+' '+(d.params.entry.url??'')); if(d.method==='Network.requestWillBeSent')reqs.push(d.params.request.method+' '+d.params.request.url)});
 const send=(method,params={})=>new Promise(r=>{const i=++id;p.set(i,r);s.send(JSON.stringify({id:i,method,params}))});
 const ev=async(e)=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true}); if(r.result?.exceptionDetails)throw new Error(r.result.exceptionDetails.exception?.description??'eval'); return r.result?.result?.value};
 await send('Page.enable');await send('Runtime.enable');await send('Log.enable');await send('Network.enable');
 await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:dsf,mobile}); if(mobile)await send('Emulation.setTouchEmulationEnabled',{enabled:true});
 await send('Page.navigate',{url}); 
 for(let i=0;i<60;i++){if(await ev('!!window.__rn101?.model?.()').catch(()=>false))break;await sleep(300)}
 const shot=async(f)=>{const r=await send('Page.captureScreenshot',{format:'png'});writeFileSync(f,Buffer.from(r.result.data,'base64'))};
 const floor=async(v)=>{await ev(`__rn101.focus('${v}')`);for(let i=0;i<60;i++){const s=await ev(`(()=>{const s=__rn101.stats();return s.phase==='idle'&&s.floorAsset['${v}']})()`);if(s)break;await sleep(250)}await sleep(1500)};
 return {send,ev,shot,floor,errors,reqs,close:()=>{s.close();proc.kill()}};
}
const [outDir='.',base='http://127.0.0.1:8791/office/3d/']=process.argv.slice(2);
let fails=0;
const tap=(p)=>`(()=>{const c=document.getElementById('c');for(const t of ['pointerdown','pointerup'])c.dispatchEvent(new PointerEvent(t,{clientX:${p.x},clientY:${p.y},bubbles:true,pointerId:1,isPrimary:true}))})()`;
const until=async(b,e,n=40)=>{for(let i=0;i<n;i++){if(await b.ev(e))return true;await sleep(200)}return false};
const run=async([n,o])=>{const b=await open({...o,url:base});const R=[];const ok=(k,v,x='')=>R.push((v?'OK   ':'FAIL ')+n+' '+k+' '+(x===''?'':JSON.stringify(x)));
await b.ev("document.querySelector('#dock [data-p=visitor]').click();document.getElementById('vnick').value='NOVA';document.getElementById('venter').click()");
ok('reserved nickname refused',/不能使用/.test(await b.ev("document.getElementById('verr').textContent"))&&!(await b.ev('__rn101.visitor()')));
await b.ev("document.getElementById('vnick').value='小明';document.querySelector('.l-coral input').click();document.getElementById('venter').click()");
await b.floor('1F');let v=await b.ev('__rn101.visitor()');ok('enters 1F',v.floor==='1F'&&v.follow,v);
ok('name tag',await b.ev("!document.getElementById('vtag').hidden && document.getElementById('vtag').textContent")==='小明｜訪客');
await b.shot(outDir+'/'+n+'3-follow.png');
// tap the floor beside the visitor
const a=await b.ev('__rn101.visitorAnchor()');const x0=v.x,z0=v.z;await b.ev(tap({x:a.x+70,y:a.y+120}));ok('tap floor walks',await until(b,"(()=>{const v=__rn101.visitor();return Math.hypot(v.x-("+x0+"),v.z-("+z0+"))>0.3})()"));
await b.ev("dispatchEvent(new KeyboardEvent('keydown',{code:'KeyA',key:'a'}))");await sleep(500);const k=await b.ev('__rn101.visitor()');await b.ev("dispatchEvent(new KeyboardEvent('keyup',{code:'KeyA',key:'a'}))");ok('keyboard walks',k.speed>0.5,k.speed);
// receptionist by label tap
const lb=(t)=>b.ev("__rn101.labelBoxes().find(l=>l.text.includes('"+t+"'))?.box");
await b.ev("document.getElementById('follow').click()");await sleep(1600);
await b.ev(tap(await lb('接待員')));ok('tap receptionist',/接待員/.test(await b.ev("document.querySelector('#panel h2')?.textContent??''")));
ok('visitor reaches reception',await until(b,"__rn101.visitor().near==='reception'"));await b.shot(outDir+'/'+n+'4-reception.png');
await b.ev("document.querySelector('[data-go=\"0\"]').click()");ok('guided to NOVA',await until(b,"__rn101.visitor().floor==='2F'&&__rn101.visitor().near==='NOVA'",75),await b.ev('__rn101.visitor()'));
await b.ev("document.getElementById('nq').focus();document.getElementById('nq').dispatchEvent(new KeyboardEvent('keydown',{key:'1',code:'Digit1',bubbles:true}))");ok('typing 1 keeps floor',await b.ev('__rn101.stats().view')==='2F');
await b.ev("document.getElementById('nq').value='<img src=x onerror=window.x=1> RN-OFFICE-010';document.querySelector('#nform button').click()");await sleep(200);
ok('answer with source',await b.ev("/RN-OFFICE-010/.test(document.getElementById('nlog').textContent)&&!!document.querySelector('#nlog .src a')&&!document.querySelector('#nlog img')&&!window.x"));
await b.shot(outDir+'/'+n+'5-nova.png');
await b.ev("document.querySelector('#panel .close').click()");await sleep(300);
for(const s of ['CLAUDE','CODEX','MAYA','DOT','MUSE']){await b.ev(tap(await b.ev("__rn101.anchors()['"+s+"'].body")));const h=await b.ev("document.getElementById('sheet').hidden?'':document.getElementById('sheet').textContent");ok('tap '+s,h.includes(s+'｜')&&/目前進度/.test(h)&&/下一筆/.test(h)&&/來源證據/.test(h));if(s==='CLAUDE')await b.shot(outDir+'/'+n+'6-claude.png');await b.ev("document.querySelector('#sheet .close')?.click()")}
await b.ev(tap(await b.ev("__rn101.anchors().NOVA.body")));ok('tap NOVA opens board',/NOVA 黑板/.test(await b.ev("document.querySelector('#panel h2')?.textContent")));
await b.ev("document.querySelector('#panel .close').click()");await b.ev(tap(await lb('電梯')));ok('tap lift',/電梯/.test(await b.ev("document.querySelector('#panel h2')?.textContent")));
await b.ev("document.querySelector('[data-f=\"3F\"]').click()");await b.floor('3F');
await b.ev(tap(await lb('MANAGER')));ok('mailto link',(await b.ev("document.querySelector('#panel a.act')?.href")??'').startsWith('mailto:lanchangte@gmail.com?subject='));
await b.ev("document.querySelector('#panel .close').click()");await until(b,"__rn101.visitor().near==='manager'");await b.shot(outDir+'/'+n+'8-3F.png');
await b.send('Page.reload');await until(b,'!!window.__rn101?.visitor');await sleep(500);ok('visitor survives reload',await b.ev("document.getElementById('vtag').textContent")==='小明｜訪客');
await b.ev("document.querySelector('#dock [data-p=visitor]').click();document.getElementById('vleave').click()");ok('leave clears',!(await b.ev('__rn101.visitor()'))&&await b.ev("sessionStorage.getItem('rn101-visitor')")===null);
const st=await b.ev('__rn101.stats()');ok('no horizontal overflow',!(await b.ev('document.documentElement.scrollWidth>innerWidth')));
ok('no page errors',b.errors.length===0,b.errors);const bad=b.reqs.filter(r=>!/^GET (http:\/\/127\.0\.0\.1:\d+|data:|blob:)/.test(r));ok('GET to own origin only',bad.length===0,bad.slice(0,3));
console.log(R.join('\n'));fails+=R.filter((r)=>r.startsWith('FAIL')).length;b.close()};
await Promise.all([run(['d',{port:9377}]),run(['m',{w:390,h:844,mobile:true,port:9378}])]);
process.exit(fails?1:0);
