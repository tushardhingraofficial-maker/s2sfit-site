const {chromium,devices}=require('playwright'),fs=require('fs'),http=require('http');
const src=fs.readFileSync('highlevel/sections/portal.html','utf8').replace(/const\s+API_URL\s*=\s*'[^']*'/,"const API_URL = ''");
const srv=http.createServer((q,r)=>{if(q.url==='/'){r.writeHead(200,{'content-type':'text/html'});return r.end(src);}r.writeHead(404);r.end();});
(async()=>{await new Promise(r=>srv.listen(8099,r));const br=await chromium.launch();let bad=0;
for(const [dn,dev] of [['phone',devices['iPhone 13']]]){
 const ctx=await br.newContext({...dev,serviceWorkers:'block',timezoneId:'Australia/Adelaide',locale:'en-AU'}),p=await ctx.newPage();p.on('dialog',d=>d.dismiss().catch(()=>{}));p.on('pageerror',e=>{console.log('PAGEERR '+e.message);});
 await p.goto('http://127.0.0.1:8099/');await p.waitForTimeout(2500);
 for(let k=0;k<3;k++){try{await p.waitForTimeout(2500);await p.evaluate(async()=>{await seedDemo();showAdminLogin();document.getElementById('admin-login-pass').value='demo-only';await doAdminLogin();});await p.waitForTimeout(3000);if(await p.evaluate(()=>ADMIN_OK))break;}catch(e){console.log('RETRY '+e.message.slice(0,80));}}await p.evaluate(()=>{COACH={id:'sh',name:'Shubham'};tchDemo.as='sh';});await p.waitForTimeout(4000);console.log('WHO '+await p.evaluate(()=>tchMe()+' '+TCH.n));
 const st=()=>p.evaluate(()=>{const v=e=>{if(!e||e.hidden)return null;const r=e.getBoundingClientRect(),x=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {t:e.textContent,x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height),bg:getComputedStyle(e).backgroundColor,top:!!x&&(e.contains(x)||x.contains(e))};};return JSON.stringify({menu:v(document.getElementById('tch-navcnt')),fab:v(document.getElementById('tch-fab')),wide:document.documentElement.scrollWidth-innerWidth});});
 const shot=async n=>{console.log('STATE '+dn+'-'+n+' '+await st());const b=await p.screenshot({type:'jpeg',quality:45,scale:'css'});console.log('IMG '+dn+'-'+n+' '+b.toString('base64'));};
 await shot('1-dashboard');await p.evaluate(()=>document.getElementById('tch-navbtn').scrollIntoView({block:'center'}));await p.waitForTimeout(2700);await shot('1b-menu');await p.evaluate(()=>{const a=document.getElementById('admin');a.scrollTop=2200;window.scrollTo(0,2200);});await p.waitForTimeout(2700);await shot('1c-scrolled');
 await p.evaluate(()=>openTeam('myday'));await p.waitForTimeout(3500);await shot('2-myday');
 await p.evaluate(()=>{document.querySelectorAll('.overlay.open').forEach(o=>{if(o.id!=='admin')o.classList.remove('open');});});
 await p.evaluate(async()=>{const c=await DB.listClients();await editClient(c[0].id);});await p.waitForTimeout(3500);await shot('3-client');await p.evaluate(()=>{const t=document.querySelector('.iostip');if(t)t.remove();});await p.waitForTimeout(400);await shot('3b-client');
 await p.evaluate(()=>document.getElementById('tch-fab').click());await p.waitForTimeout(900);await shot('4-chat');
 await p.evaluate(()=>{tchClose();backToList();});await p.waitForTimeout(3500);await shot('5-read');
 await ctx.close();}
await br.close();process.exit(0);})().catch(e=>{console.log('CRASH '+e.message);process.exit(1);});
