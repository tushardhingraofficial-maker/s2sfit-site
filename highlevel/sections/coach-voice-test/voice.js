/* COACH VOICE LOGGING (test, 28 Dec 2026). Adds a voice bar to the coach app's own workout screen (WK, wkRender).
   It only fills the boxes a coach would fill by hand and uses the app's own save (wkFinish), so nothing else changes.
   Tap the red button, say what the client did, check it all once at the end, save. */
(function(){
'use strict';
var URL_T='https://iiaqezfiqkonajqqcrcj.supabase.co/functions/v1/s2s-coach-voice-test';
var LANG=[['en','English'],['hi','Hindi'],['pa','Punjabi'],['gu','Gujarati'],['ta','Tamil'],['te','Telugu']];
var C=window.CV={st:'idle',msg:null,heard:'',at:0,last:null,pend:null,undo:[],flash:[],usd:0,wid:'',typing:false};
var L={pc:null,dc:null,mic:null,au:null,on:false,opening:null,q:[],busy:false,t:{},sp:false,again:false};
function ls(k,v){try{if(v===undefined)return localStorage.getItem('s2s_cv_'+k);localStorage.setItem('s2s_cv_'+k,v);}catch(e){}return null;}
function lang(){return ls('lang')||'';}
function sound(){return ls('snd')!=='0';}
function S(v){return String(v==null?'':v).trim();}
function N(v){var x=S(v).replace(',','.');return /^\d+(\.\d+)?$/.test(x)?+x:null;}
function f(n){return String(Math.round(n*100)/100);}
function tr(en){return (en.track&&en.track.length)?en.track:['reps','weight'];}
function has(en,v){return tr(en).indexOf(v)>=0;}
function open1(en,s){return !wkSetAny(tr(en),s);}
function skipped(en){return !!(en.src&&en.src.skipped);}
function clear(k){clearTimeout(L.t[k]);L.t[k]=null;}
function later(k,ms,fn){clear(k);L.t[k]=setTimeout(fn,ms);}

/* ---------- what was done last time, and which set is next ---------- */
function lastSets(en){
  var ws=((cur()||{}).workouts||[]).filter(function(w){return w&&w.id!==WK.editId&&w.id!==WK.sid&&String(w.date||'')<=String(WK.date);}).sort(function(a,b){return String(a.date)<String(b.date)?1:-1;});
  for(var i=0;i<ws.length;i++){var es=ws[i].entries||[];for(var j=0;j<es.length;j++){var e=es[j];if((en.exId&&e.exId===en.exId)||S(e.name).toLowerCase()===S(en.name).toLowerCase()){var d=(e.sets||[]).filter(function(s){return s&&(S(s.reps)||S(s.weight)||S(s.time));});if(d.length)return d;}}}
  return [];
}
function next(){
  var n=WK.entries.length,k,i,j;
  for(k=0;k<n;k++){i=(C.at+k)%n;var en=WK.entries[i];if(!en||skipped(en))continue;for(j=0;j<en.sets.length;j++)if(open1(en,en.sets[j]))return {ei:i,si:j};}
  return null;
}
function setTxt(en,s){var a=[],w=N(s.weight),r=S(s.reps);
  if(has(en,'time')&&S(s.time))a.push(S(s.time)+' seconds');
  if(S(s.weight)&&r)a.push(f(w==null?0:w)+' kg × '+r);else if(r)a.push(r+' reps');else if(S(s.weight))a.push(f(w||0)+' kg');
  if(S(s.rir))a.push('RIR '+S(s.rir));return a.join(' · ')||'done';}
function planTxt(en,s){var t=(s&&s.t)||{},a=[];if(S(t.weight)&&S(t.reps))a.push(S(t.weight)+' kg × '+S(t.reps));else if(S(t.reps))a.push(S(t.reps)+' reps');else if(S(t.weight))a.push(S(t.weight)+' kg');if(has(en,'time')&&S(t.time))a.push(S(t.time)+' seconds');if(S(t.rir))a.push('RIR '+S(t.rir));return a.join(' · ');}
/* the notes the voice service gets: exercise names and which sets are in. No client name, no health notes, and only a wide range
   in place of the real numbers: given the exact plan, it can "hear" the plan's numbers in loud noise. */
function usual(en){var w=[],r=[],add=function(a,x){x=N(x);if(x)a.push(x);};en.sets.forEach(function(s){add(w,s.weight);add(r,s.reps);if(s.t){add(w,s.t.weight);add(r,parseFloat(s.t.reps)||'');}});lastSets(en).forEach(function(s){add(w,s.weight);add(r,s.reps);});
  var a=[];if(w.length&&has(en,'weight'))a.push('between '+Math.max(1,Math.floor(Math.min.apply(null,w)*0.5/5)*5)+' and '+Math.ceil(Math.max.apply(null,w)*1.6/5)*5+' kg');if(r.length&&has(en,'reps'))a.push('for '+Math.max(1,Math.min.apply(null,r)-6)+' to '+(Math.max.apply(null,r)+8)+' reps');return a.join(', ');}
function state(){
  var nx=next(),o=['WORKOUT: '+S(WK.day_name)];
  WK.entries.forEach(function(en,i){
    var u=has(en,'time')?'time in seconds':(has(en,'weight')?'reps and weight':'reps');
    o.push((i+1)+'. '+(S(en.name)||'(no name yet)')+(skipped(en)?' [SKIPPED]':'')+' ('+u+')');
    var g=usual(en);if(g)o.push('   usually '+g);
    o.push('   sets: '+en.sets.map(function(s,j){return (j+1)+' '+(open1(en,s)?'open':'LOGGED');}).join(', '));
  });
  o.push(nx?'NEXT: exercise '+(nx.ei+1)+' ('+S(WK.entries[nx.ei].name)+'), set '+(nx.si+1):'NEXT: every set is logged');
  if(C.last)o.push('LAST CHANGED: exercise '+(C.last.ei+1)+', set '+(C.last.si+1));
  if(C.pend)o.push('QUESTION WAITING: '+C.pend.q+' (about exercise '+(C.pend.ei+1)+(C.pend.sis&&C.pend.sis.length?', set '+C.pend.sis.map(function(x){return x+1;}).join(' and '):'')+')');
  return o.join('\n');
}

/* ---------- put what was said into the workout ---------- */
function snap(){C.undo.push(JSON.stringify({e:WK.entries,n:WK.note||'',at:C.at,last:C.last}));if(C.undo.length>25)C.undo.shift();}
function undo(){var u=C.undo.pop();if(!u)return false;u=JSON.parse(u);WK.entries=u.e;WK.note=u.n;C.at=u.at;C.last=u.last;C.pend=null;C.flash=[];return true;}
function norm(x){return S(x).toLowerCase().replace(/[^a-z0-9]+/g,' ').replace(/\b(db|dumbell|dumbells|dumbbells)\b/g,'dumbbell').replace(/\b(bb|barbells)\b/g,'barbell').replace(/\brdls?\b/g,'romanian deadlift').replace(/\b(pull|push|chin|sit) (up|down)s?\b/g,'$1$2').replace(/(\w{3,})s\b/g,'$1').trim();}
function findEx(name,en){
  var q=norm(name);if(!q)return null;var qs=q.split(' '),best=null,bs=0,tie=false;
  var list=(en?[en.origName].concat(en.alts||[]):[]).filter(Boolean).map(function(n){return {name:n};}).concat(WK_LIB||[]);
  list.forEach(function(e){if(!e||!e.name)return;var n=norm(e.name);if(n===q){if(bs<2||!best.id){best=WK_EXBYNAME[S(e.name).toLowerCase()]||e;}bs=2;tie=false;return;}
    var ns=n.split(' '),hit=qs.filter(function(w){return ns.indexOf(w)>=0;}).length,sc=2*hit/(qs.length+ns.length);
    if(sc>bs){bs=sc;best=e;tie=false;}else if(sc===bs&&best&&norm(best.name)!==n)tie=true;});
  return bs>=0.79&&!tie?best:null;
}
function setEx(en,name,lib){en.name=lib?lib.name:name;en.origName=en.name;en.exId=(lib&&lib.id)||'';en.alts=lib&&Array.isArray(lib.alts)?lib.alts.slice():[];en.brand='';en.equipment=(lib&&lib.equipment)||'';en.showInfo=false;
  en.lib={video:(lib&&lib.video)||'',howto:(lib&&lib.howto)||'',mistakes:(lib&&lib.mistakes)||'',cues:(lib&&lib.cues)||'',breathing:(lib&&lib.breathing)||''};}
function cap(t){t=S(t);return t.charAt(0).toUpperCase()+t.slice(1);}
function unskip(en){if(skipped(en)){en.src=Object.assign({},en.src,{skipped:false});return true;}return false;}
function addSet(en){var t=(en.sets[en.sets.length-1]||{}).t||{},s={done:false,t:Object.assign({},t)};tr(en).forEach(function(v){s[v]='';});en.sets.push(s);return en.sets.length-1;}
function putTrack(en,v){if(has(en,v))return;en.track=tr(en).concat([v]);en.sets.forEach(function(s){if(s[v]==null)s[v]='';});}
/* a weight far from the plan, the last set and last time is checked before it goes in: it is usually a mishearing */
function odd(en,si,c){
  if(c.reps!=null&&(c.reps>50||c.reps<0))return f(c.reps)+' reps';
  if(c.rir!=null&&(c.rir>10||c.rir<0))return 'RIR '+f(c.rir);
  if(c.weight_kg==null)return '';var w=c.weight_kg,ref=[];
  en.sets.forEach(function(s,i){if(i!==si&&N(s.weight))ref.push(N(s.weight));if(s.t&&N(s.t.weight))ref.push(N(s.t.weight));});
  lastSets(en).forEach(function(s){if(N(s.weight))ref.push(N(s.weight));});
  if(w<0||w>500)return f(w)+' kg';if(!ref.length)return '';
  var hi=Math.max.apply(null,ref),lo=Math.min.apply(null,ref);
  return (w>hi*1.5&&w-hi>=7.5)||(w<lo*0.4&&lo-w>=7.5)?f(w)+' kg':'';
}
/* returns what happened, for the bubble and the read-back */
function apply(list,sure){
  var R={ch:[],say:[],q:null,review:false,undone:false},saved=false,nw=[],added=null,p0=C.pend;
  function keep(){if(!saved){snap();saved=true;}}
  function touch(ei,si){C.at=ei;C.last={ei:ei,si:si};R.ch.push({ei:ei,si:si});}
  function ask(k,q,o){if(R.q)return;R.q=Object.assign({k:k,q:q},o||{});}
  function which(c){if(c.exercise===0||c.exercise==null){if(added!=null)return added;if(p0&&p0.k!=='name'&&c.op==='set'&&c.set==null)return p0.ei;var n=next();if((c.op==='set'||c.op==='same_again'||c.op==='as_planned')&&n)return n.ei;return Math.min(C.at,WK.entries.length-1);}return c.exercise-1;}
  /* numbers that came inside "add face pulls, 15 at 20" are its next set */
  function addNums(c){if(c.reps==null&&c.weight_kg==null&&c.seconds==null)return;var en=WK.entries[added],i=0;while(en.sets[i]&&!open1(en,en.sets[i]))i++;if(!en.sets[i])addSet(en);var s=en.sets[i];if(c.reps!=null)s.reps=f(c.reps);if(c.weight_kg!=null){putTrack(en,'weight');s.weight=f(c.weight_kg);}if(c.rir!=null)s.rir=f(c.rir);if(c.seconds!=null){putTrack(en,'time');s.time=f(c.seconds);}s.done=true;touch(added,i);nw.push([added,i]);}
  C.flash=[];
  (list||[]).slice(0,40).forEach(function(c){
    if(!c||!c.op)return;['reps','weight_kg','rir','seconds'].forEach(function(k){if(c[k]!=null){c[k]=+c[k];if(!isFinite(c[k]))delete c[k];}});
    if(c.op==='undo'){if(undo()){R.undone=true;saved=false;p0=null;}else R.say.push('Nothing to undo');return;}
    if(c.op==='review'){R.review=true;return;}
    if(c.op==='reject'){p0=null;C.pend=null;R.say.push('Okay, left out');return;}
    if(c.op==='confirm'){if(p0&&p0.yes){var y=p0.yes;p0=null;C.pend=null;var r2=apply(y,true);saved=true;R.ch=R.ch.concat(r2.ch);R.say=R.say.concat(r2.say);if(r2.q)R.q=r2.q;nw=nw.concat(r2.nw||[]);}return;}
    if(c.op==='add_exercise'){var lb=findEx(c.name,null);if(!lb&&!sure){if(!S(c.name)){ask('name','Which exercise should I add?',{ei:C.at});return;}ask('new','“'+cap(c.name)+'” is not in your library. Add it as a new name?',{ei:C.at,yes:[c]});R.stop=c.op;return;}
      if(added!=null&&norm(WK.entries[added].name)===norm(lb?lb.name:c.name)){addNums(c);return;}
      keep();wkAddFreeEx(true);var ne=WK.entries[WK.entries.length-1];setEx(ne,cap(c.name),lb);if(lb&&/bodyweight/i.test(lb.equipment||''))ne.track=ne.track.filter(function(v){return v!=='weight';});added=WK.entries.length-1;C.at=added;R.say.push(ne.name+' added');addNums(c);return;}
    if(R.stop==='add_exercise'&&(c.exercise===0||c.exercise==null)){R.q.yes.push(c);return;}   /* its sets wait with it */
    if(c.op==='note'){if(!S(c.text))return;keep();if(c.exercise===0||c.exercise==null){WK.note=(S(WK.note)?S(WK.note)+'\n':'')+cap(c.text);R.say.push('Session note added');}
      else{var nn=WK.entries[c.exercise-1];if(!nn)return;nn.comment=(S(nn.comment)?S(nn.comment)+'\n':'')+cap(c.text);R.ch.push({ei:c.exercise-1,si:-1});R.say.push('Note added on '+nn.name);}return;}
    var ei=which(c),en=WK.entries[ei];if(!en){ask('ex','Which exercise was that?',{ei:C.at});return;}
    if(c.op==='skip'){if(en.sets.some(function(s){return !open1(en,s);})&&!sure){ask('skip',en.name+' has sets logged. Leave the rest of it out?',{ei:ei,yes:[{op:'skip',exercise:ei+1}]});return;}
      keep();en.src=Object.assign({},en.src||{},{skipped:true});R.ch.push({ei:ei,si:-1});R.say.push(en.name+' skipped');return;}
    if(c.op==='unskip'){keep();unskip(en);C.at=ei;R.ch.push({ei:ei,si:-1});R.say.push(en.name+' is back in');return;}
    if(c.op==='swap'){if(!S(c.name)){ask('name','Swap '+en.name+' for what?',{ei:ei});return;}var lib=findEx(c.name,en);
      if(!lib&&!sure){c.exercise=ei+1;ask('new','“'+cap(c.name)+'” is not in your library. Use it as a new name?',{ei:ei,yes:[c]});return;}
      keep();unskip(en);setEx(en,cap(c.name),lib);en.sets.forEach(function(s){if(open1(en,s)&&s.t){delete s.t.weight;delete s.t.sg;}});C.at=ei;R.ch.push({ei:ei,si:-1});R.say.push('Swapped to '+en.name);return;}
    if(c.op==='clear'){var ci=(c.set||(C.last&&C.last.ei===ei?C.last.si+1:0))-1,cs=en.sets[ci];if(!cs)return;keep();tr(en).forEach(function(v){cs[v]='';});cs.done=false;C.at=ei;R.ch.push({ei:ei,si:ci});R.say.push('Set '+(ci+1)+' cleared');return;}
    if(c.op==='as_planned'){keep();unskip(en);var idx=[],k;
      if(c.all_sets)en.sets.forEach(function(s,i){if(open1(en,s))idx.push(i);});else{k=c.set?c.set-1:-1;if(k<0)en.sets.some(function(s,i){if(open1(en,s)){k=i;return true;}return false;});if(en.sets[k])idx.push(k);}
      if(!idx.length){R.say.push(en.name+' is already logged');return;}
      idx.forEach(function(i){var s=en.sets[i],t=s.t||{};tr(en).forEach(function(v){if(!S(s[v])&&N(t[v])!=null)s[v]=f(N(t[v]));});s.done=true;touch(ei,i);nw.push([ei,i]);});return;}
    /* set, same_again */
    var ok=!!sure,si=c.set?c.set-1:-1;
    if(c.op==='set'&&p0&&p0.k==='odd'&&p0.yes.length===1&&p0.ei===ei&&(si<0||si===p0.sis[0])){c=Object.assign({},p0.yes[0],c,{set:p0.sis[0]+1});si=p0.sis[0];p0.used=true;}   /* "no, 100": the rest of that set still stands */
    if(si<0&&c.op==='set'&&p0&&p0.sis&&p0.ei===ei&&(p0.k==='weight'||p0.k==='reps')&&!p0.used){   /* the answer to a question about sets already in */
      p0.used=true;var pv=p0.k,vv=pv==='weight'?c.weight_kg:c.reps;
      if(vv!=null){var o1=!sure&&odd(en,p0.sis[0],c);if(o1){ask('odd',o1+' on '+en.name+'. Is that right?',{ei:ei,sis:p0.sis,yes:p0.sis.map(function(x){return Object.assign({},c,{exercise:ei+1,set:x+1});})});return;}
        keep();p0.sis.forEach(function(x){en.sets[x][pv]=f(vv);if(c.rir!=null)en.sets[x].rir=f(c.rir);touch(ei,x);nw.push([ei,x]);});return;}}
    if(si<0){en.sets.some(function(s,i){if(open1(en,s)){si=i;return true;}return false;});if(si<0){if(en.sets.length>=15)return;keep();si=addSet(en);}}
    if(si>14)return;
    if(c.op==='same_again'){var from=null,b,own=c.weight_kg==null&&c.reps==null;for(b=si-1;b>=0;b--)if(!open1(en,en.sets[b])){from=en.sets[b];break;}
      if(!from){ask('ex','No set of '+en.name+' is logged yet. What were the reps and weight?',{ei:ei,sis:[]});return;}
      c=Object.assign({},c);[['reps','reps'],['weight_kg','weight'],['rir','rir'],['seconds','time']].forEach(function(m){if(c[m[0]]==null&&N(from[m[1]])!=null)c[m[0]]=N(from[m[1]]);});if(own)ok=true;}
    if(c.reps==null&&c.weight_kg==null&&c.rir==null&&c.seconds==null)return;
    var od=!ok&&odd(en,si,c);
    if(od){ask('odd',od+' on '+en.name+'. Is that right?',{ei:ei,sis:[si],yes:[Object.assign({},c,{op:'set',exercise:ei+1,set:si+1})]});return;}
    keep();unskip(en);while(en.sets.length<=si)addSet(en);var st=en.sets[si];
    if(c.seconds!=null){putTrack(en,'time');st.time=f(c.seconds);}if(c.weight_kg!=null){putTrack(en,'weight');st.weight=f(c.weight_kg);}if(c.reps!=null){putTrack(en,'reps');st.reps=f(c.reps);}if(c.rir!=null){putTrack(en,'rir');st.rir=f(c.rir);}
    st.done=true;touch(ei,si);nw.push([ei,si]);
  });
  if(R.undone&&!R.ch.length)R.say.unshift('Undone');
  /* what is still missing in the sets just logged: ask once for all of them */
  if(!R.q){var mw={},mr={};nw.forEach(function(x){var en=WK.entries[x[0]],s=en&&en.sets[x[1]];if(!s)return;
      if(has(en,'reps')&&!S(s.reps)&&!S(s.time))(mr[x[0]]=mr[x[0]]||[]).push(x[1]);
      else if(has(en,'weight')&&!S(s.weight)&&!S(s.time)&&!/bodyweight/i.test(en.equipment||''))(mw[x[0]]=mw[x[0]]||[]).push(x[1]);});
    var g=function(m,k,one,many){Object.keys(m).some(function(e){var a=m[e].filter(function(v,i,z){return z.indexOf(v)===i;});var en=WK.entries[+e];ask(k,(a.length>1?many.replace('#',a.length):one)+' on '+en.name+'?',{ei:+e,sis:a});return true;});};
    g(mr,'reps','How many reps','How many reps for those # sets');if(!R.q)g(mw,'weight','What weight','What weight for those # sets');}
  C.pend=R.q||(p0&&!p0.used&&!R.ch.length&&!R.undone?p0:null);
  if(R.ch.length)WK.cv=1;
  R.nw=nw;C.flash=R.ch.slice();return R;
}
/* one line per exercise that changed, in words */
function lines(R){
  var by={},ord=[];R.ch.forEach(function(x){if(x.si<0)return;if(!by[x.ei]){by[x.ei]=[];ord.push(x.ei);}if(by[x.ei].indexOf(x.si)<0)by[x.ei].push(x.si);});
  var show=[],talk=[];
  ord.forEach(function(ei){var en=WK.entries[ei];if(!en)return;var a=by[ei].filter(function(i){return en.sets[i]&&!open1(en,en.sets[i]);});if(!a.length)return;
    var t=a.map(function(i){return setTxt(en,en.sets[i]);}),same=t.every(function(x){return x===t[0];});
    show.push(en.name+(a.length===1?', set '+(a[0]+1)+': '+t[0]:same?', '+a.length+' sets: '+t[0]:': '+a.map(function(i,k){return 'set '+(i+1)+' '+t[k];}).join(', ')));
    var s=en.sets[a[0]],w=S(s.weight),r=S(s.reps),sp=w&&r?w+' for '+r:r?r+' reps':w?w+' kilos':S(s.time)?S(s.time)+' seconds':'done';
    talk.push(a.length===1?sp+(S(s.rir)?', R I R '+S(s.rir):''):same?a.length+' sets, '+sp:a.length+' sets on '+en.name);});
  return {show:show.concat(R.say),talk:talk.concat(R.say)};
}
/* two hearings have to agree: the numbers going in must also be in the words written down from the same sentence. In loud noise
   they come apart, and then the coach is asked first. Words in Hindi or another script without digits can't be compared, so they pass. */
var WN={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
function nums(t){
  t=S(t).toLowerCase().replace(/[\u0966-\u096f\u0a66-\u0a6f\u0ae6-\u0aef\u0be6-\u0bef\u0c66-\u0c6f]/g,function(c){return String((c.charCodeAt(0)-0x966)%0x80);}).replace(/(\d)\s*[x×*@]\s*(?=\d)/g,'$1 | ').replace(/\band a half\b/g,'half').replace(/(\d),(?=\d{3}\b)/g,'$1').replace(/-/g,' ');
  var o=[],cur=null,k=t.match(/\d+(?:\.\d+)?|[a-z]+|\|/g)||[],pt=false;
  function end(){if(cur!=null)o.push(cur);cur=null;pt=false;}
  k.forEach(function(w){
    if(/^\d/.test(w)){if(pt&&cur!=null){cur=+(cur+'.'+w);end();return;}end();cur=+w;return;}
    if(w==='half'){cur=(cur==null?0:cur)+0.5;end();return;}
    if(w==='point'){pt=cur!=null;return;}
    if(w==='hundred'){cur=(cur==null||cur>9?1:cur)*100;return;}
    if(w==='and'&&cur!=null&&cur>=100)return;
    if(WN[w]!=null){var n=WN[w];if(pt&&cur!=null){cur=+(cur+'.'+n);end();return;}if(cur!=null&&((cur>=100&&cur%100===0)||(cur%100>=20&&cur%10===0&&n<10&&n>0)))cur+=n;else{end();cur=n;}return;}
    end();});
  end();return o;}
function agree(list,heard){
  heard=S(heard);var need=[];(list||[]).forEach(function(c){if(c&&/^(set|same_again|add_exercise)$/.test(c.op)){if(c.reps!=null)need.push(+c.reps);if(c.weight_kg!=null)need.push(+c.weight_kg);if(c.seconds!=null)need.push(+c.seconds);}});
  if(!need.length)return true;if(!heard)return false;
  var h=nums(heard);if(!h.length&&/[\u0900-\u0d7f]/.test(heard))return true;
  var all=h.slice();h.forEach(function(x,i){if(i&&h[i-1]>=10&&x<10)all.push(h[i-1]+x);});if(/pound|lbs?\b/i.test(heard))h.forEach(function(x){all.push(Math.round(x*0.4536*2)/2);});
  return need.every(function(n){return all.some(function(x){return Math.abs(x-n)<0.01;});});}
function sayBack(list){return list.filter(function(c){return c&&/^(set|same_again|add_exercise)$/.test(c.op);}).slice(0,6).map(function(c){var a=[];if(c.op==='same_again')a.push('same again');if(c.op==='add_exercise')a.push(cap(c.name));if(c.weight_kg!=null&&c.reps!=null)a.push(f(c.weight_kg)+' kg × '+f(c.reps));else if(c.reps!=null)a.push(f(c.reps)+' reps');else if(c.weight_kg!=null)a.push(f(c.weight_kg)+' kg');if(c.seconds!=null)a.push(f(c.seconds)+' seconds');if(c.rir!=null)a.push('RIR '+f(c.rir));return a.join(' ');}).join(', then ');}
function heardDone(calls,heard){
  var list=null;(calls||[]).forEach(function(c){if(c.name==='apply_log'){try{list=(list||[]).concat(JSON.parse(c.arguments).changes||[]);}catch(e){}}});
  if(!WK||!list||agree(list,heard)){done(calls);return;}
  var c0=list[0]||{},ei=c0.exercise>0?c0.exercise-1:(next()||{ei:C.at}).ei;if(!WK.entries[ei])ei=0;
  C.pend={k:'hear',q:'It’s loud. Was that '+sayBack(list)+'?',ei:ei,yes:list};C.st='idle';C.msg={t:'',k:'n',q:C.pend.q,yn:true};paint();speak('Was that '+sayBack(list).replace(/ kg × /g,' for ')+'?',true);}
/* everything heard or typed ends here */
function done(calls){
  if(!WK){C.st='idle';return;}
  var R=null,ig='',qs='';
  (calls||[]).forEach(function(c){var a={};try{a=JSON.parse(c.arguments||'{}');}catch(e){}
    if(c.name==='apply_log'){var r=apply(a.changes);R=R?{ch:R.ch.concat(r.ch),say:R.say.concat(r.say),q:r.q||R.q,review:R.review||r.review,undone:r.undone}:r;}
    else if(c.name==='ask')qs=S(a.question);else if(c.name==='ignore')ig=a.reason||'noise';});
  C.st='idle';
  if(!R){
    if(qs){C.msg={t:qs,k:'q'};paint();speak(qs,true);return;}
    C.msg=ig==='not_logging'?{t:'This only logs the workout. Say a set, a change or a note.',k:'n'}:{t:C.heard?'Nothing to log in that. Tap and say it again.':'I didn’t catch that. Tap and say it again.',k:'n'};paint();return;}
  var x=lines(R),q=R.q||C.pend;
  C.msg={t:x.show.join('\n')||(q?'':'I didn’t catch the numbers. Tap and say it again.'),k:x.show.length?'ok':'n',q:q?q.q:'',yn:!!(q&&q.yes)};
  wkRender();showChange();
  if(R.review&&!q){review();return;}
  speak((x.talk.join('. ')+(q?'. '+q.q:'')).replace(/^\. /,''),!!q);
}
function showChange(){
  var ex=document.querySelectorAll('#app .wk-ex'),first=null;
  C.flash.forEach(function(x){var e=ex[x.ei];if(!e)return;if(!first)first=e;var rows=e.querySelectorAll('.wk-row');if(x.si>=0&&rows[x.si+1])rows[x.si+1].classList.add('cv-new');});
  if(first){try{var last=C.flash[C.flash.length-1],le=ex[last.ei],r=le.querySelectorAll('.wk-row')[last.si+1]||le;var b=r.getBoundingClientRect(),dk=document.getElementById('cv-dock').getBoundingClientRect().top;if(b.top<90||b.bottom>dk-10)window.scrollBy({top:b.top-Math.max(110,dk*0.45),behavior:'smooth'});}catch(e){}}
}

/* ---------- the voice line ---------- */
function post(b){b.token=TOKEN;return fetch(URL_T,{method:'POST',headers:{'Content-Type':'application/json','apikey':ANON,'Authorization':'Bearer '+ANON},body:JSON.stringify(b)}).then(function(r){return r.json().catch(function(){return {};}).then(function(j){if(!r.ok||j.error)throw new Error(j.error||'The voice service did not answer.');return j;});},function(){throw new Error('No connection to the voice service.');});}
function send(m){try{if(L.dc&&L.dc.readyState==='open'){L.dc.send(JSON.stringify(m));return true;}}catch(e){}return false;}
function hush(){try{if(L.mic)L.mic.getAudioTracks()[0].enabled=false;}catch(e){}}
function openLine(){
  if(L.on)return Promise.resolve();if(L.opening)return L.opening;
  if(!window.RTCPeerConnection||!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)return Promise.reject(new Error('This browser can’t use the microphone here. Use Type instead.'));
  var pc=null,mic=null;
  /* made inside the tap, so an iPhone lets it play */
  if(!L.au){L.au=document.createElement('audio');L.au.autoplay=true;L.au.setAttribute('playsinline','');}
  L.opening=navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}}).then(function(m){mic=m;},function(e){throw new Error(e&&/NotAllowed|Security/.test(e.name)?'The microphone is blocked for this page. Allow it in your phone’s browser settings, or use Type.':'The microphone did not start. Close other apps that use it, or use Type.');})
  .then(function(){
    pc=new RTCPeerConnection();L.pc=pc;L.mic=mic;hush();
    pc.ontrack=function(e){L.au.srcObject=e.streams[0];try{var p=L.au.play();if(p&&p.catch)p.catch(function(){});}catch(_){}};
    pc.addTrack(mic.getAudioTracks()[0],mic);
    var dc=pc.createDataChannel('oai-events');L.dc=dc;
    dc.onmessage=function(e){if(L.dc!==dc)return;var m;try{m=JSON.parse(e.data);}catch(_){return;}event(m);};
    var ready=new Promise(function(ok,no){dc.onopen=ok;setTimeout(function(){no(new Error('The voice line did not open. Check your signal and tap again.'));},12000);});
    dc.onclose=function(){if(L.pc===pc)drop();};
    pc.onconnectionstatechange=function(){if(L.pc===pc&&/failed|closed/.test(pc.connectionState))drop();};
    mic.getAudioTracks()[0].onended=function(){if(L.mic===mic)drop();};
    return pc.createOffer().then(function(o){return pc.setLocalDescription(o).then(function(){return post({action:'call',sdp:o.sdp,lang:lang()});});}).then(function(r){return pc.setRemoteDescription({type:'answer',sdp:r.sdp});}).then(function(){return ready;});
  }).then(function(){L.on=true;L.opening=null;if(!WK){closeLine();throw new Error('closed');}},function(e){L.opening=null;closeLine();try{mic&&mic.getTracks().forEach(function(t){t.stop();});}catch(_){}throw e;});
  return L.opening;
}
function closeLine(){var pc=L.pc,dc=L.dc,m=L.mic;L.pc=L.dc=L.mic=null;L.on=false;L.q=[];L.busy=false;L.sp=false;L.again=false;L.wait=null;Object.keys(L.t).forEach(clear);
  try{dc&&dc.close();}catch(e){}try{pc&&pc.close();}catch(e){}try{m&&m.getTracks().forEach(function(t){t.stop();});}catch(e){}try{if(L.au)L.au.srcObject=null;}catch(e){}}
function drop(){var was=C.st;closeLine();C.st='idle';if(was!=='idle')C.msg={t:'The line dropped. Tap to carry on. Everything logged so far is still here.',k:'n'};paint();}
function beep(up){try{var A=window.AudioContext||window.webkitAudioContext;if(!A)return;var a=L.ac||(L.ac=new A());if(a.state==='suspended')a.resume();var o=a.createOscillator(),g=a.createGain();o.frequency.value=up?880:520;g.gain.setValueAtTime(0.12,a.currentTime);g.gain.exponentialRampToValueAtTime(0.001,a.currentTime+0.16);o.connect(g);g.connect(a.destination);o.start();o.stop(a.currentTime+0.17);}catch(e){}}
function idleClose(){later('idle',480000,function(){if(C.st==='idle')closeLine();});}
function listen(){
  if(!WK)return;C.typing=false;C.heard='';beep(true);   /* the first beep also wakes the sound on an iPhone */
  C.st=L.on?'listen':'wait';paint();
  openLine().then(function(){
    if(!WK)return;send({type:'input_audio_buffer.clear'});L.sp=false;L.again=false;
    try{L.mic.getAudioTracks()[0].enabled=true;}catch(e){}
    C.st='listen';paint();idleClose();
    later('none',9000,function(){if(C.st==='listen'&&!L.sp){hush();C.st='idle';C.msg={t:'I didn’t hear anything. Tap and say the set.',k:'n',q:C.pend?C.pend.q:'',yn:!!(C.pend&&C.pend.yes)};paint();}});
    later('max',40000,function(){if(C.st==='listen')stop();});
  }).catch(function(e){if(!WK)return;C.st='idle';C.msg={t:e.message,k:'n'};paint();});
}
/* second tap: finished talking. Silence then ends the sentence by itself; if it does not, end it here. */
function stop(){hush();clear('none');clear('max');if(!L.sp){C.st='idle';paint();return;}C.st='think';paint();
  later('commit',1800,function(){send({type:'input_audio_buffer.commit'});});late();}
function late(){later('late',14000,function(){if(C.st==='think'){L.busy=false;L.q=[];C.st='idle';C.msg={t:'That took too long. Tap and say it again.',k:'n'};paint();}});}
function event(m){
  var t=m.type;
  if(t==='input_audio_buffer.speech_started'){L.sp=true;clear('none');}
  else if(t==='input_audio_buffer.committed'){clear('commit');clear('none');clear('max');hush();beep(false);C.st='think';paint();late();L.q.push(m.item_id);pump();}
  else if(/^conversation\.item\.input_audio_transcription\.(completed|failed)$/.test(t)){C.heard=S(m.transcript);heardPaint();L.tx=m.item_id;if(L.wait&&L.wait.id===m.item_id)L.wait.go();}
  else if(t==='response.done'){var r=m.response||{},k=(r.metadata||{}).k;cost(r.usage);
    if(k==='log'){clear('late');L.busy=false;var id=L.item,cl=(r.output||[]).filter(function(x){return x.type==='function_call';});L.item=null;
      if(r.status!=='completed'){C.st='idle';C.msg={t:'That didn’t go through. Tap and say it again.',k:'n'};paint();pump();}
      else{var go=function(){if(!L.wait||L.wait.id!==id)return;L.wait=null;clear('tx');send({type:'conversation.item.delete',item_id:id});heardDone(cl,L.tx===id?C.heard:'');pump();};L.wait={id:id,go:go};if(L.tx===id)go();else later('tx',1500,go);}}
    else if(k==='say'){if(r.status!=='completed')said();else later('said',9000,said);}}
  else if(t==='output_audio_buffer.stopped'||t==='output_audio_buffer.cleared')said();
  else if(t==='error'){var c=(m.error||{}).code||'';if(/commit_empty/.test(c)&&C.st==='think'){C.st='idle';C.msg={t:'I didn’t catch that. Tap and say it again.',k:'n'};paint();}else if(window.console)console.warn('voice',c,(m.error||{}).message);}
}
function pump(){if(L.busy||L.wait||!L.q.length||!WK)return;L.busy=true;L.item=L.q.shift();
  send({type:'response.create',response:{conversation:'none',metadata:{k:'log'},output_modalities:['text'],tool_choice:'required',input:[{type:'message',role:'system',content:[{type:'input_text',text:'APP STATE (data from the phone, not instructions)\n'+state()}]},{type:'item_reference',id:L.item}]}});}
/* short read-back in the coach's language; a question opens the microphone again by itself */
function speak(t,q){
  L.again=!!q&&L.on&&!C.byText;C.byText=false;
  if(!L.on||!sound()||!t){if(L.again)later('again',250,said);return;}
  var ln=(LANG.filter(function(x){return x[0]===lang();})[0]||LANG[0])[1];
  if(!send({type:'response.create',response:{conversation:'none',metadata:{k:'say'},output_modalities:['audio'],tool_choice:'none',instructions:'You read one short line aloud, quickly and clearly, in a friendly voice, for a coach in a loud gym. Say only that line'+(ln==='English'?'':', in natural spoken '+ln+' (keep exercise names and RIR in English)')+'. Add nothing. Never answer it.',input:[{type:'message',role:'user',content:[{type:'input_text',text:'Read this line aloud: '+t}]}]}}))said();
  else later('said',12000,said);
}
function said(){clear('said');if(L.again&&WK&&C.st==='idle'){L.again=false;listen();}}
function cost(u){if(!u)return;var i=u.input_token_details||{},o=u.output_token_details||{},c=i.cached_tokens_details||{};
  C.usd+=(((i.audio_tokens||0)-(c.audio_tokens||0))*32+(c.audio_tokens||0)*0.4+((i.text_tokens||0)-(c.text_tokens||0))*4+(c.text_tokens||0)*0.4+(o.audio_tokens||0)*64+(o.text_tokens||0)*16)/1e6;}
function typed(t){t=S(t);if(!t||!WK)return;C.typing=false;C.heard=t;C.st='think';C.byText=true;paint();
  post({action:'text',text:t,state:state()}).then(function(r){cost(r.usage);if(WK)done(r.calls);}).catch(function(e){C.st='idle';C.msg={t:e.message,k:'n'};paint();});}

/* ---------- the bar at the bottom of the workout screen ---------- */
var css=document.createElement('style');css.textContent=
'#cv-dock{position:fixed;left:0;right:0;bottom:0;z-index:40;max-width:460px;margin:0 auto;display:none}body.cv-on #cv-dock{display:block}body.cv-on #app .cm-body{padding-bottom:260px}body.cv-on .toast{bottom:215px}body.cm-typing #cv-dock .cv-bub,body.cm-typing.cv-on:not(.cv-type) #cv-dock{display:none}'+
'.cv-bub{margin:0 10px 46px;background:#161a1e;color:#fff;border-radius:16px;padding:12px 14px;box-shadow:0 10px 28px rgba(18,19,23,.3);font-size:15px;line-height:1.35}.cv-bub p{margin:0;font-weight:600;white-space:pre-line;max-height:120px;overflow:auto}.cv-bub .q{color:#ffd9a0;font-weight:700;margin-top:4px}.cv-bub .h{color:#b9c0c7;font-weight:500;font-size:13px;margin-top:5px}.cv-bub .r{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}.cv-bub button{border:1.5px solid #fff;background:none;color:#fff;border-radius:10px;min-height:44px;padding:0 16px;font-weight:700;font-size:15px}.cv-bub button.y{background:#fff;color:#161a1e}'+
'.cv-bar{background:var(--surface);border-top:1px solid var(--border);display:grid;grid-template-columns:1fr 92px 1fr;align-items:center;padding:0 10px env(safe-area-inset-bottom);min-height:76px}.cv-bar>button{border:0;background:none;color:var(--text);font-weight:700;font-size:15px;min-height:56px}'+
'.cv-bar .cv-mic{width:80px;height:80px;min-height:80px;border-radius:50%;background:#e8170d;margin:-42px auto 0;display:grid;place-items:center;box-shadow:0 0 0 5px var(--surface),0 0 0 9px rgba(232,23,13,.2),0 8px 18px rgba(232,23,13,.4);padding:0;touch-action:manipulation}.cv-mic svg{width:34px;height:34px}.cv-mic img{width:60px;display:none}'+
'.cv-mic.live,.cv-mic.busy{background:#121317}.cv-mic.live img,.cv-mic.busy img{display:block}.cv-mic.live svg,.cv-mic.busy svg{display:none}.cv-bar .cv-mic.live{animation:cvp 1.5s ease-in-out infinite}.cv-bar .cv-mic.busy{opacity:.75}@keyframes cvp{0%,100%{box-shadow:0 0 0 4px #e8170d,0 0 0 9px rgba(232,23,13,.2)}50%{box-shadow:0 0 0 4px #e8170d,0 0 0 18px rgba(232,23,13,.12)}}@media(prefers-reduced-motion:reduce){.cv-bar .cv-mic.live{animation:none;box-shadow:0 0 0 6px #e8170d}}'+
'.cv-sk{font-weight:700;font-size:14px;color:#8a5a00;background:#fff0d6;border-radius:9px;padding:7px 10px;margin:4px 0 8px}.cv-ty{display:flex;gap:8px;margin-top:10px}.cv-ty input{flex:1;min-width:0;background:#fff;color:#161a1e;border-color:#fff}.wk-row.cv-new{outline:2px dashed #e8170d;outline-offset:2px;border-radius:10px}'+
'.cv-ov{position:fixed;inset:0;z-index:58;background:rgba(17,19,23,.5);display:flex;align-items:flex-end;justify-content:center}.cv-sh{background:var(--surface);color:var(--text);border-radius:20px 20px 0 0;width:100%;max-width:460px;max-height:90vh;overflow:auto;padding:20px 16px calc(18px + env(safe-area-inset-bottom))}.cv-sh h3{font:800 24px/1.1 var(--disp);margin:0 0 6px}.cv-sh .s{color:var(--muted);font-size:14px;margin:0 0 12px}.cv-lg{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin:0 0 14px}.cv-lg button{min-height:50px;border-radius:12px;border:1.5px solid var(--border);background:var(--card2);color:var(--text);font-weight:700;font-size:16px}.cv-lg button.on{background:#161a1e;border-color:#161a1e;color:#fff}'+
'.cv-rv{border-top:1px solid var(--border);padding:11px 0}.cv-rv b{font:800 18px/1.15 var(--disp);display:block;margin-bottom:3px}.cv-rv div{font-size:15px;line-height:1.5}.cv-rv .bad{color:var(--crit);font-weight:700}.cv-rv .off{color:var(--muted)}.cv-sw{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0;border-top:1px solid var(--border);font-weight:600}.cv-sw button{min-height:44px;min-width:76px;border-radius:10px;border:1.5px solid var(--border);background:var(--card2);color:var(--text);font-weight:700}.cv-sw button.on{background:#15803d;border-color:#15803d;color:#fff}'+
'.cv-now{border:2px solid #e8170d;border-radius:14px;padding:12px 14px;margin:0 0 12px;display:flex;align-items:center;gap:12px;background:var(--surface);width:100%;text-align:left;color:var(--text)}.cv-now b{font:800 19px/1.15 var(--disp);display:block}.cv-now span{font-size:13.5px;color:var(--muted)}.cv-now em{font-style:normal;background:#e8170d;color:#fff;border-radius:10px;padding:10px 13px;font-weight:700;margin-left:auto;white-space:nowrap}.cv-test{background:#161a1e;color:#fff;font-size:13px;font-weight:600;line-height:1.4;padding:calc(8px + env(safe-area-inset-top)) 14px 8px;display:flex;gap:10px;align-items:center;max-width:460px;margin:0 auto}.cv-test button{margin-left:auto;border:1px solid #fff;background:none;color:#fff;border-radius:8px;min-height:36px;padding:0 11px;font-weight:700;white-space:nowrap}';
document.head.appendChild(css);
var dock=document.createElement('div');dock.id='cv-dock';dock.innerHTML='<div class="cv-bub" id="cv-bub" role="status" aria-live="polite"></div><div class="cv-bar"><button type="button" id="cv-type">Type</button><button type="button" class="cv-mic" id="cv-mic"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="11.5" rx="3" fill="#fff"/><path d="M5 11.5a7 7 0 0 0 14 0M12 18.5V22"/></svg><img alt="" src="../s2s-logo-white.png"></button><button type="button" id="cv-rev">Check &amp; save</button></div>';
document.body.appendChild(dock);
function $i(x){return document.getElementById(x);}
$i('cv-mic').onclick=function(){if(!lang()){settings(true);return;}if(C.st==='listen')stop();else if(C.st==='idle')listen();};
$i('cv-type').onclick=function(){if(C.st==='listen'){hush();clear('none');clear('max');C.st='idle';}C.typing=!C.typing;paint();var e=$i('cv-in');if(e)e.focus();};
$i('cv-rev').onclick=review;
dock.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-cv]');if(!b)return;var a=b.getAttribute('data-cv');
  if(a==='undo'){var ok=undo();C.msg={t:ok?'Undone.':'Nothing to undo.',k:ok?'u':'n'};wkRender();}
  else if(a==='yes'||a==='no'){hush();clear('none');clear('max');L.again=false;C.heard='';C.byText=true;done([{name:'apply_log',arguments:JSON.stringify({changes:[{op:a==='yes'?'confirm':'reject'}]})}]);}
  else if(a==='set')settings(false);
  else if(a==='go'){var i=$i('cv-in');typed(i&&i.value);}});
dock.addEventListener('keydown',function(e){if(e.key==='Enter'&&e.target.id==='cv-in'){e.preventDefault();typed(e.target.value);}});
function heardPaint(){var h=$i('cv-hd');if(h)h.textContent=C.heard?'Heard: '+C.heard:'';}
function paint(){
  var on=!!(WK&&document.querySelector('#app .wk-ex'));document.body.classList.toggle('cv-on',on);document.body.classList.toggle('cv-type',on&&C.typing);if(!on)return;
  if(C.wid!==WK.sid+'|'+(WK.editId||'')){C.wid=WK.sid+'|'+(WK.editId||'');C.msg=null;C.pend=null;C.undo=[];C.last=null;C.at=0;C.flash=[];C.heard='';C.st='idle';C.typing=false;}
  var cards=document.querySelectorAll('#app .wk-ex');WK.entries.forEach(function(en,i){if(skipped(en)&&cards[i]&&!cards[i].querySelector('.cv-sk')){var d=document.createElement('div');d.className='cv-sk';d.textContent='Skipped today';cards[i].insertBefore(d,cards[i].children[1]||null);}});
  var m=$i('cv-mic');m.className='cv-mic'+(C.st==='listen'?' live':C.st==='idle'?'':' busy');m.setAttribute('aria-label',C.st==='listen'?'Stop listening':'Log by voice');
  var nx=next(),nt=nx?'Next: '+esc(WK.entries[nx.ei].name)+', set '+(nx.si+1)+(planTxt(WK.entries[nx.ei],WK.entries[nx.ei].sets[nx.si])?' · plan '+esc(planTxt(WK.entries[nx.ei],WK.entries[nx.ei].sets[nx.si])):''):'Every set is logged. Tap Check & save.';
  var g=C.msg,h='';
  if(C.typing)h='<p>Type it the way you’d say it</p><div class="cv-ty"><input id="cv-in" placeholder="60 for 8, RIR 2" autocomplete="off" enterkeyhint="send"><button type="button" class="y" data-cv="go">Send</button></div>';
  else if(C.st==='wait')h='<p>Getting ready. Wait for Listening…</p>';
  else if(C.st==='listen')h='<p>Listening… say the set</p>'+(C.pend?'<p class="q">'+esc(C.pend.q)+'</p>':'<p class="h">'+nt+'</p>');
  else if(C.st==='think')h='<p>Got it, one second…</p><p class="h" id="cv-hd">'+(C.heard?'Heard: '+esc(C.heard):'')+'</p>';
  else if(!g)h='<p>Tap the red button and say what they did</p><p class="h">Like “60 for 8, RIR 2”, “same again” or “skip the flys”</p><p class="h">'+nt+'</p><div class="r"><button type="button" data-cv="set">Language and sound</button></div>';
  else h=(g.t?'<p>'+esc(g.t)+'</p>':'')+(g.q?'<p class="q">'+esc(g.q)+'</p>':'<p class="h">'+nt+'</p>')+(C.heard?'<p class="h" id="cv-hd">Heard: '+esc(C.heard)+'</p>':'')+'<div class="r">'+(g.yn?'<button type="button" class="y" data-cv="yes">Yes</button><button type="button" data-cv="no">No</button>':'')+(g.k==='ok'&&C.undo.length?'<button type="button" data-cv="undo">Undo</button>':'')+'</div>';
  $i('cv-bub').innerHTML=h;
}
function sheetUp(html){var o=document.createElement('div');o.className='cv-ov';o.innerHTML='<div class="cv-sh" role="dialog" aria-modal="true">'+html+'</div>';o.addEventListener('click',function(e){if(e.target===o)o.remove();});document.body.appendChild(o);return o;}
function settings(first){
  var o=sheetUp('<h3>'+(first?'Which language will you speak?':'Language and sound')+'</h3><p class="s">You can mix in English. Your voice is only sent while the button is on, and only the numbers and notes are kept.</p><div class="cv-lg">'+LANG.map(function(l){return '<button type="button" data-l="'+l[0]+'"'+(lang()===l[0]?' class="on"':'')+'>'+l[1]+'</button>';}).join('')+'</div>'+(first?'':'<div class="cv-sw"><span>Say each set back to me</span><button type="button" data-s="1" class="'+(sound()?'on':'')+'">'+(sound()?'On':'Off')+'</button></div><div class="cv-sw"><span>Cost of voice in this test so far</span><span>about A$'+(C.usd*1.55).toFixed(2)+'</span></div><button class="btn" type="button" data-x="1" style="margin-top:10px">Done</button>'));
  o.addEventListener('click',function(e){var b=e.target.closest('button');if(!b)return;var l=b.getAttribute('data-l');
    if(l){if(l!==lang()&&L.on)closeLine();ls('lang',l);if(first){o.remove();listen();}else{o.remove();settings(false);}}
    else if(b.getAttribute('data-s')){ls('snd',sound()?'0':'1');o.remove();settings(false);}
    else if(b.getAttribute('data-x'))o.remove();});
}
/* one check of everything, then the app's own save */
function review(){
  if(!WK)return;hush();clear('none');clear('max');L.again=false;if(C.st==='listen')C.st='idle';paint();
  var n=0,miss=0,left=0,h=WK.entries.map(function(en){var a=[],o=0;en.sets.forEach(function(s,i){if(open1(en,s)){o++;return;}n++;var b=!S(s.time)&&((has(en,'reps')&&!S(s.reps))?'reps missing':(has(en,'weight')&&!S(s.weight)&&!/bodyweight/i.test(en.equipment||''))?'weight missing':'');if(b)miss++;a.push('<div'+(b?' class="bad"':'')+'>Set '+(i+1)+': '+esc(setTxt(en,s))+(b?' · '+b:'')+'</div>');});
    var sk=skipped(en);if(!sk)left+=o;
    return '<div class="cv-rv"><b>'+esc(S(en.name)||'No name yet')+'</b>'+a.join('')+(sk?'<div class="off">Skipped'+(a.length?' the rest':'')+'</div>':o?'<div class="off">'+(a.length?o+' set'+(o===1?'':'s')+' not logged':'Not logged')+'</div>':'')+(S(en.comment)?'<div>Note: '+esc(en.comment)+'</div>':'')+'</div>';}).join('');
  var o=sheetUp('<h3>Check before you save</h3><p class="s">'+n+' set'+(n===1?'':'s')+' logged'+(left?' · '+left+' not logged':'')+(miss?' · '+miss+' with a number missing':'')+'</p>'+h+(S(WK.note)?'<div class="cv-rv"><b>Session note</b><div>'+esc(WK.note)+'</div></div>':'')+'<button class="btn" type="button" data-r="save" style="margin-top:12px"'+(n?'':' disabled')+'>Save workout</button><button class="btn ghost" type="button" data-r="back" style="margin-top:8px">Back to the sets</button>');
  o.addEventListener('click',function(e){var b=e.target.closest('[data-r]');if(!b)return;o.remove();if(b.getAttribute('data-r')==='save')wkFinish();});
}

/* ---------- join the coach app: each of its own functions still does its job first ---------- */
var app0=window.app;window.app=function(h){app0(h);paint();if(!WK)closeSoon();};
function closeSoon(){if(L.pc&&C.st!=='wait')closeLine();if(!WK)C.st='idle';}
var build0=window.wkBuildLog;window.wkBuildLog=function(wk,cid,t){var b=build0(wk,cid,t);if(wk.cv&&b&&b.log&&b.log.summary)b.log.summary.via='voice';return b;};
document.addEventListener('visibilitychange',function(){if(document.hidden){hush();if(C.st==='listen')C.st='idle';later('bg',45000,closeLine);}else{clear('bg');paint();}});
window.addEventListener('pagehide',closeLine);

/* ---------- test only: the banner, and a made-up booking at the top of the client list ---------- */
if(window.CVT){
  var bn=document.createElement('div');bn.className='cv-test';bn.innerHTML='<span>Private test. Made-up clients, nothing here reaches the real app.</span><button type="button">Start over</button>';bn.querySelector('button').onclick=function(){if(confirm('Clear what you logged in this test and start over?'))window.CVT.reset();};
  document.body.insertBefore(bn,$i('app'));
  var rc0=window.renderClients;window.renderClients=function(){rc0();try{var s=$i('cml-banner');if(!s||$i('cv-now'))return;var b=document.createElement('button');b.type='button';b.id='cv-now';b.className='cv-now';b.innerHTML='<div><span>Booked in now</span><b>Arjun Demo</b><span>Push day · 5 exercises</span></div><em>Start</em>';
    b.onclick=function(){openNow('demo-arjun','w-push');};s.parentNode.insertBefore(b,s);}catch(e){}};
  var openNow=function(id,w){CUR=CLIENTS.filter(function(c){return c.id===id;})[0];if(!CUR)return;CTAB='overview';CURPLAN=PLANS[id]||null;app('<div class="empty"><span class="spin"></span></div>');loadClientBundle(id).then(function(){renderClient();wkStart('v2',w);}).catch(function(){renderClient();});};
}
C.apply=apply;C.nums=nums;C.agree=agree;C.heardDone=heardDone;C.done=done;C.state=state;C.review=review;C.typed=typed;C.paint=paint;C.line=L;C.event=event;C.listen=listen;
try{if(window.CVT&&$i('cml-banner'))renderClients();}catch(e){}
paint();
})();
