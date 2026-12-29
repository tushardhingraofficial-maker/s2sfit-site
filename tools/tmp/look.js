// real Chromium, iPhone size, demo mode, made-up client, mock file server. Prints small pictures into the log.
const {chromium,devices}=require('playwright'),fs=require('fs'),http=require('http');
let src=fs.readFileSync('highlevel/sections/portal.html','utf8').replace(/const\s+API_URL\s*=\s*'[^']*'/,"const API_URL = ''").replace(/const FC_URL=API_URL.*?:''/,"const FC_URL='/fn/s2s-formcheck'");
let threads={threads:[]},store={},n=0,errs=[],bad=0;
const srv=http.createServer((q,r)=>{const b=[];q.on('data',d=>b.push(d));q.on('end',()=>{const body=Buffer.concat(b);
 if(q.url==='/'){r.writeHead(200,{'content-type':'text/html'});return r.end(src);}
 if(q.url==='/fn/s2s-formcheck'){const j=JSON.parse(body);let d={};if(j.action==='sign')d={path:'alex1/fc-'+(++n)+'-abcd1234.'+j.ext,urls:Array.from({length:j.parts},(_,i)=>'/up/'+n+'/'+i)};
  if(j.action==='view'){d={urls:{}};j.items.forEach(i=>d.urls[i.path]=Array.from({length:i.parts},(_,k)=>'/up/'+i.path.split('-')[1]+'/'+k));}if(j.action==='threads')d={formChecks:threads};r.writeHead(200,{'content-type':'application/json'});return r.end(JSON.stringify({data:d}));}
 if(q.url.startsWith('/up/')){if(q.method==='PUT'){store[q.url]=body;r.writeHead(200);return r.end('{}');}r.writeHead(store[q.url]?200:404,{'content-type':'video/webm'});return r.end(store[q.url]);}
 r.writeHead(404);r.end();});});
const ok=(c,m)=>{if(!c)bad++;console.log((c?'ok   ':'FAIL ')+m);};
(async()=>{await new Promise(r=>srv.listen(8099,r));const br=await chromium.launch();
 for(const [dn,dev] of [['iphone',devices['iPhone 13']],['small',{...devices['Galaxy S5']}]]){
 const ctx=await br.newContext({...dev,serviceWorkers:'block',timezoneId:'Australia/Adelaide',locale:'en-AU'});const p=await ctx.newPage();
 p.on('pageerror',e=>errs.push(dn+': '+e.message));await p.goto('http://127.0.0.1:8099/');await p.waitForTimeout(2500);
 threads={threads:[]};
 await p.evaluate(async()=>{await seedDemo();Object.keys(SECTION_LIVE).forEach(k=>SECTION_LIVE[k]=true);SECTION_LIVE._formCheck={mode:'on'};showLogin();document.getElementById('login-email').value='alex@s2sfit.com';document.getElementById('login-pass').value='demo';await doLogin();});
 await p.waitForTimeout(2500);
 const mk=()=>p.evaluate(()=>{SECTION_LIVE._formCheck={mode:'on'};DB.token='t'.repeat(40);localStorage.setItem('s2s_wk2_tip','1');PLAN.membership='premium';PLAN.milestones=PLAN.milestones||{goals:[]};PLAN.milestones.formChecks={threads:[]};DB.saveMilestones=async(i,m)=>{window.__saved=JSON.parse(JSON.stringify(m));};
  const e=(n,k,r)=>({exId:'',name:n,origName:n,brand:'',equipment:'Barbell',alts:[],group:'',repType:'reps',target:'3×8',restTarget:120,note:'',skipped:false,sets:[0,1,2].map(()=>({reps:'',weight:'',rir:'',done:false,target:{reps:r,weight:k,rir:'2'}}))});
  WKO={client_id:SESSION.id,date:todayISO(),day_id:'d',day_name:'Lower body A',completion:0,entries:[e('Back squat','60','8'),e('Romanian deadlift','50','10'),e('Leg press','120','10')]};WKO_IDX=0;WKO_START=Date.now()-62000;document.querySelectorAll('.annpop-ov,[id$=-ov].open').forEach(x=>x.remove());document.getElementById('workout-modal').classList.add('open');renderWorkout();});
 await p.addStyleTag({content:'#fl-launch,.fl-ov,#gw-pop,.annpop-ov,#msgpop,#flr-pop{display:none!important}'}); await mk();
 const shot=async(name)=>{await p.waitForTimeout(450);const wide=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);if(wide>2)ok(false,dn+' '+name+' is '+wide+'px too wide');
  const cut=await p.evaluate(()=>[...document.querySelectorAll('#fcx-lay *,#fcx-slot *')].filter(e=>{const r=e.getBoundingClientRect();return e.children.length===0&&r.width&&(r.left<-1||r.right>innerWidth+1);}).map(e=>e.className+':'+e.textContent.slice(0,30)).filter(x=>!/^\[object/.test(x)).slice(0,3));if(cut.length)ok(false,dn+' '+name+' cut off: '+cut);
  const b=await p.screenshot({type:'jpeg',quality:38,scale:'css'});console.log('IMG '+dn+'-'+name+' '+b.toString('base64'));};
 const tap=t=>p.locator('#fcx-lay button,#fcx-slot button,#formcheck-host button').getByText(t,{exact:true}).first().click({timeout:4000});
 await shot('1-bar');await tap('Film it');await shot('2-guide');await tap('Side-on');await shot('2b-guide');await tap('Next');await p.locator('#fcx-rg').fill('90');await shot('3-guide');await tap('Next');await tap('Record');await shot('4-guide');await tap('Stop and send');await tap('Next');await p.locator('#fcx-gm').click();await shot('5-guide');await tap('Film my set');await shot('6-film');
 // a real little video recorded in the browser
 const vid=await p.evaluate(async()=>{const c=document.createElement('canvas');c.width=180;c.height=320;const g=c.getContext('2d'),s=c.captureStream(20),r=new MediaRecorder(s,{mimeType:'video/webm'}),P=[];r.ondataavailable=e=>P.push(e.data);const d=new Promise(x=>r.onstop=x);r.start();for(let i=0;i<20;i++){g.fillStyle='#345';g.fillRect(0,0,180,320);g.fillStyle='#e8170d';g.fillRect(60,20+i*8,60,60);await new Promise(x=>setTimeout(x,50));}r.stop();await d;return [...new Uint8Array(await new Blob(P).arrayBuffer())];});
 const fc=p.waitForEvent('filechooser');await tap('Pick a video from my phone');await (await fc).setFiles({name:'squat.webm',mimeType:'video/webm',buffer:Buffer.from(vid)});await p.waitForTimeout(900);await shot('7-sent');
 ok(/Sent\. Nice one/i.test(await p.locator('#fcx-lay').innerText()),dn+' real file upload finishes');await tap('Done');await shot('8-bar-sent');
 threads=(await p.evaluate(()=>window.__saved)).formChecks;const at=new Date(Date.now()+2000).toISOString();threads.threads[0].entries.push({id:'c1',by:'coach',kind:'note',text:'Depth is good and your heels stay down. Drop to 50 kg, and film set 2 again next time.',corrective:'Keep your chest up as you stand.',at});threads.threads[0].updatedAt=at;
 await p.evaluate(async()=>{await fcFresh();renderWorkout();});await shot('9-bar-reply');await tap('See it');await p.waitForTimeout(700);
 ok(await p.evaluate(()=>{const v=document.querySelector('.fcx-clip video');return !!v&&v.readyState>=1&&v.videoHeight===320;}),dn+' answer plays the uploaded video');await shot('10-answer');await tap('Got it');await shot('11-bar-fix');
 await p.evaluate(()=>{WKO_IDX=1;renderWorkout();});await shot('12-bar-quiet');
 await p.evaluate(()=>{document.getElementById('workout-modal').classList.remove('open');setSection('formcheck');renderFormCheck();window.scrollTo(0,0);});await shot('13-list');
 // big video in parts, put back together
 ok(await p.evaluate(async()=>{const a=new Uint8Array(FC_PART*2+1000);a[0]=7;a[FC_PART]=8;a[FC_PART*2+999]=9;const d=await fcSend(new Blob([a]),'video/mp4','mp4',()=>{});await fcLinks([{path:d.path,parts:d.parts}]);const u=FC_LINKS[d.path].u;const B=new Blob(await Promise.all(u.map(async x=>(await fetch(x)).blob())));const z=new Uint8Array(await B.arrayBuffer());return d.parts===3&&z.length===a.length&&z[0]===7&&z[FC_PART]===8&&z[z.length-1]===9;}),dn+' 90 MB file goes in 3 parts and comes back whole');
 // switched off: nothing new
 await p.evaluate(()=>{delete SECTION_LIVE._formCheck;PLAN.milestones.formChecks={threads:[]};WKO_IDX=0;document.getElementById('workout-modal').classList.add('open');renderWorkout();});ok(await p.evaluate(()=>!document.getElementById('fcx-slot')&&/Form check/.test(document.querySelector('.wk2-tools').textContent)),dn+' switched off: old screen');await shot('14-off');
 await ctx.close();}
 ok(!errs.length,'no script errors '+errs.slice(0,4).join(' | '));console.log(bad?bad+' FAILED':'ALL PASS');await br.close();process.exit(bad?1:0);})().catch(e=>{console.log('CRASH '+e.message.slice(0,600)+' | '+errs.slice(0,3));process.exit(1);});
