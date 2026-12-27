/* PRIVATE TEST of coach voice logging: made-up clients, and a wall around the page.
   Every request the coach app makes is answered here, from this phone. Only two things may leave the page:
   the coach sign-in check, and the private voice test. No real client is read, and nothing is saved to the portal. */
(function(){
  var REAL=window.fetch.bind(window),KEY='s2s_cvt_demo_v1';
  var BASE='https://iiaqezfiqkonajqqcrcj.supabase.co/functions/v1/';
  function iso(n){var d=new Date();d.setDate(d.getDate()+(n||0));return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2);}
  function ex(name,sets,reps,weight,rir,o){o=o||{};return {name:name,exId:'x-'+name.toLowerCase().replace(/[^a-z]+/g,'-'),alts:o.alts||[],track:o.track||['reps','weight','rir'],notes:o.notes||'',scheme:{sets:String(sets),reps:reps===''?'':String(reps),weight:weight===''?'':String(weight),rir:rir===''?'':String(rir),time:o.time||''}};}
  var LIB=['Bench press|Chest|Barbell','Incline dumbbell press|Chest|Dumbbells','Dumbbell bench press|Chest|Dumbbells','Cable fly|Chest|Cable machine','Machine chest press|Chest|Machine','Overhead press|Shoulders|Barbell','Dumbbell shoulder press|Shoulders|Dumbbells','Lateral raise|Shoulders|Dumbbells','Face pull|Shoulders|Cable machine','Rope pushdown|Arms|Cable machine','Dumbbell curl|Arms|Dumbbells','Hammer curl|Arms|Dumbbells','Back squat|Legs|Barbell','Leg press|Legs|Machine','Box squat|Legs|Barbell','Romanian deadlift|Legs|Barbell','Hip thrust|Legs|Barbell','Leg curl|Legs|Machine','Leg extension|Legs|Machine','Walking lunge|Legs|Dumbbells','Calf raise|Legs|Machine','Lat pulldown|Back|Cable machine','Seated cable row|Back|Cable machine','Chest supported row|Back|Dumbbells','Pull up|Back|Bodyweight','Deadlift|Back|Barbell','Plank|Core|Bodyweight','Hanging leg raise|Core|Bodyweight']
    .map(function(x){x=x.split('|');return {id:'x-'+x[0].toLowerCase().replace(/[^a-z]+/g,'-'),name:x[0],category:x[1],equipment:x[2],video:'',howto:'',mistakes:'',cues:'',breathing:'',alts:[]};});
  var W={
    push:{id:'w-push',name:'Push day',focus:'Chest and shoulders',sections:[{name:'Main work',exercises:[ex('Bench press',4,8,62.5,2,{alts:['Dumbbell bench press','Machine chest press']}),ex('Incline dumbbell press',3,10,22.5,2),ex('Overhead press',3,8,35,2)]},{name:'Finishers',exercises:[ex('Cable fly',3,12,12.5,1),ex('Rope pushdown',3,12,20,1)]}]},
    legs:{id:'w-legs',name:'Lower body',focus:'Quads and hamstrings',sections:[{name:'Main work',exercises:[ex('Back squat',4,6,80,2,{alts:['Box squat','Leg press']}),ex('Romanian deadlift',3,10,60,2),ex('Leg press',3,12,140,2)]},{name:'Finishers',exercises:[ex('Leg curl',3,12,35,1),ex('Calf raise',3,15,50,1)]}]},
    pull:{id:'w-pull',name:'Pull day',focus:'Back and biceps',sections:[{name:'Main work',exercises:[ex('Pull up',3,6,'',2),ex('Seated cable row',3,10,50,2),ex('Lat pulldown',3,10,47.5,2)]},{name:'Finishers',exercises:[ex('Dumbbell curl',3,12,12.5,1),ex('Plank',3,'','','',{track:['time'],time:'45'})]}]}
  };
  function plan(id,w,notes){var cal={};cal[iso(0)]=[w.id];cal[iso(7)]=[w.id];return {client_id:id,profile:{},milestones:{},client_notes:notes||[],training:{days:[],v2:{workouts:[w],calendar:cal}}};}
  var CL=[{id:'demo-arjun',name:'Arjun Demo',email:''},{id:'demo-vikram',name:'Vikram Demo',email:''},{id:'demo-rohan',name:'Rohan Demo',email:''},{id:'demo-neil',name:'Neil Demo',email:''}];
  var PL={'demo-arjun':plan('demo-arjun',W.push),'demo-vikram':plan('demo-vikram',W.legs,[{id:'n1',category:'Injury',text:'Left knee: sore on deep squats. Stop at parallel.',status:'open',created_at:iso(-20)}]),'demo-rohan':plan('demo-rohan',W.pull),'demo-neil':plan('demo-neil',W.push)};
  function past(id,cid,w,ago,drop){var sets=0,en=[];w.sections.forEach(function(s){s.exercises.forEach(function(e){var n=+e.scheme.sets,a=[];for(var i=0;i<n;i++){sets++;var k=+e.scheme.weight||0;
      a.push(e.track[0]==='time'?{done:true,time:'40'}:{done:true,reps:String((+e.scheme.reps)-(i===n-1?1:0)),weight:k?String(Math.max(2.5,k-drop)):'',rir:e.scheme.rir});}
    en.push({name:e.name,origName:e.name,exId:e.exId,brand:'',equipment:(LIB.filter(function(x){return x.name===e.name;})[0]||{}).equipment||'',track:e.track,note:'',comment:'',sec:s.name,sets:a});});});
    return {id:id,client_id:cid,date:iso(-ago),day_id:w.id,day_name:w.name,entries:en,summary:{totalSets:sets,note:'',by:'coach',loggedBy:'Coach Sam'},completion:100,duration_sec:3300,done:true,created_at:iso(-ago)+'T08:00:00.000Z'};}
  function seed(){return {logs:[past('d1','demo-arjun',W.push,7,2.5),past('d2','demo-arjun',W.push,14,5),past('d3','demo-vikram',W.legs,7,5),past('d4','demo-rohan',W.pull,7,2.5),past('d5','demo-neil',W.push,7,2.5)],day:iso(0)};}
  var DB=null;try{DB=JSON.parse(localStorage.getItem(KEY)||'null');}catch(e){}
  if(!DB||!Array.isArray(DB.logs)||DB.day!==iso(0)){DB=seed();keep();}
  function keep(){try{localStorage.setItem(KEY,JSON.stringify(DB));}catch(e){}}
  function copy(x){return JSON.parse(JSON.stringify(x));}
  function answer(url,b){
    var fn=url.slice(BASE.length).split('?')[0],a=String(b.action||'');
    if(fn==='s2s-overview')return {plans:CL.map(function(c){return copy(PL[c.id]);})};
    if(fn==='s2s-workouts-all')return copy(DB.logs);
    if(fn==='super-api'){
      if(a==='listClients')return copy(CL);
      if(a==='getPlan')return copy(PL[b.clientId]||{});
      if(a==='getExercises')return copy(LIB);
      if(a==='listWorkoutLogs')return copy(DB.logs.filter(function(l){return !b.clientId||l.client_id===b.clientId;}));
      if(a==='saveWorkoutLog'&&b.log&&b.log.id){var l=copy(b.log);l.created_at=l.created_at||new Date().toISOString();DB.logs=DB.logs.filter(function(x){return x.id!==l.id;});DB.logs.push(l);keep();return l;}
      if(a==='deleteWorkoutLog'){DB.logs=DB.logs.filter(function(x){return x.id!==(b.id||b.logId);});keep();return true;}
      if(/^(list|chatThreads)/.test(a))return [];
      return null;
    }
    if(a==='board.list')return {leads:[],calls:[],now:new Date().toISOString()};
    return {};
  }
  function res(d,s){return Promise.resolve(new Response(typeof d==='string'?d:JSON.stringify(d),{status:s||200,headers:{'Content-Type':typeof d==='string'?'text/html':'application/json'}}));}
  window.fetch=function(u,o){
    var url=String((u&&u.url)||u),b={};try{b=JSON.parse((o&&o.body)||'{}');}catch(e){}
    if(url.indexOf(BASE+'s2s-staff-auth')===0&&/^(roster|login|me|logout)$/.test(b.action||''))return REAL(u,o);
    if(url.indexOf(BASE+'s2s-coach-voice-test')===0)return REAL(u,o);
    if(url.indexOf(BASE)===0)return res({data:answer(url,b)});
    if(url.indexOf(location.pathname)===0)return res('<html data-version="'+(document.documentElement.getAttribute('data-version')||'')+'">');
    return Promise.reject(new Error('Not part of this test'));
  };
  /* nothing else may leave either */
  try{window.XMLHttpRequest.prototype.open=function(){throw new Error('Not part of this test');};}catch(e){}
  try{navigator.sendBeacon=function(){return true;};}catch(e){}
  try{if(navigator.serviceWorker)navigator.serviceWorker.register=function(){return Promise.reject(new Error('Not part of this test'));};}catch(e){}
  window.open=function(){try{toast('That opens the real portal, so it is off in this test');}catch(e){}return null;};
  document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[href]');if(a&&!/^(#|javascript:)/i.test(a.getAttribute('href'))){e.preventDefault();window.open();}},true);
  window.CVT={clients:CL,plans:PL,workouts:W,today:iso(0),reset:function(){DB=seed();keep();try{Object.keys(localStorage).forEach(function(k){if(k.indexOf('s2s_cm_wk_')===0)localStorage.removeItem(k);});}catch(e){}location.reload();}};
})();
