import {configured,auth,db,wireHeader,paintAvatar,toast,doc,getDoc,deleteDoc,collection,query,where,orderBy,limit,onSnapshot,getDocs,writeBatch,Timestamp,serverTimestamp} from './core.js';
var $=function(i){return document.getElementById(i)};
var DAY=86400000,KEEP=30*DAY,GAP=1500,MAXLIVE=150;
var ROOMS=[
 {id:'general',name:'# general',desc:'Talk about anything gaming.'},
 {id:'squad-finder',name:'# squad-finder',desc:'Find people to play with. Say the game, your platform and your time.'},
 {id:'clips',name:'# clips',desc:'Talk about your best moments. Links are not allowed, so name the video.'}
];
var CFG={
 rules:[
  'This community is for ages 18 and over.',
  'Be respectful. No hate, harassment or threats.',
  'No spam or flooding. Repeated spam is blocked.',
  'No links, ads or selling. Scams get an instant block.',
  'No cheats, hacks or account trading.',
  'Nothing sexual, illegal or violent.',
  'The owner can read, delete and block in any chat, including private ones.',
  'Chats are deleted after 30 days. Do not share passwords or personal details.'
 ],
 help:[
  'Pick a room on the left, type below and press Enter.',
  'Your name and picture come from My account (top right menu).',
  'Delete your own message with the Delete button next to it.',
  'Messages are kept for 30 days, then they disappear.',
  'Commands: !help shows this list. !rules shows the rules.',
  'The Security Bot mutes anyone who floods the chat. Each repeat mute is longer.',
  'Coming soon: private groups, friends, voice calls with screen share and game bots.'
 ]
};
fetch('site-settings.json').then(function(r){return r.json()}).then(function(s){
 if(Array.isArray(s.rules)&&s.rules.length)CFG.rules=s.rules.map(String);
 if(Array.isArray(s.help)&&s.help.length)CFG.help=s.help.map(String);
}).catch(function(){});

var cs=null,me=null,isAdmin=false,room=null,unsub=null,liveLimit=30,live=[],bots={},lastSend=0,swept={},profs={},pinned=true,started=false;
var LINK=/(https?:|www\.|:\/\/|\b[a-z0-9-]+\.(com|net|org|in|io|gg|tv|me|ly|co|xyz|ru|cn|info|app|site|link|club)\b)/i;

function show(which){$('gate').hidden=which!=='gate';$('blocked').hidden=which!=='blocked';$('app').hidden=which!=='app'}
function profile(uid){
 if(!profs[uid])profs[uid]=getDoc(doc(db,'users',uid)).then(function(s){return s.exists()?s.data():null}).catch(function(){return null});
 return profs[uid];
}
function fmtTime(ms){return new Date(ms).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}
function dayKey(ms){var d=new Date(ms);return d.getFullYear()+'-'+d.getMonth()+'-'+d.getDate()}
function dayLabel(ms){
 var t=Date.now();if(dayKey(ms)===dayKey(t))return 'Today';
 if(dayKey(ms)===dayKey(t-DAY))return 'Yesterday';
 return new Date(ms).toLocaleDateString([],{weekday:'short',day:'numeric',month:'short'});
}
function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}

/* ---------- rooms ---------- */
function buildRooms(){
 var l=$('roomlist');l.innerHTML='';
 ROOMS.forEach(function(r){
  var b=el('button','roombtn',r.name);b.type='button';b.dataset.id=r.id;b.setAttribute('aria-pressed','false');
  b.addEventListener('click',function(){openRoom(r.id)});l.appendChild(b);
 });
}
function openRoom(id){
 var r=ROOMS.filter(function(x){return x.id===id})[0]||ROOMS[0];
 if(unsub){unsub();unsub=null}
 room=r.id;liveLimit=30;live=[];pinned=true;
 try{history.replaceState(null,'','#'+room)}catch(e){}
 $('rname').textContent=r.name;$('rdesc').textContent=r.desc;
 document.querySelectorAll('.roombtn').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.id===room))});
 if(!started){started=true;if(!sessionStorage.getItem('bg-welcomed')){try{sessionStorage.setItem('bg-welcomed','1')}catch(e){}botSay('Help Bot','H','Welcome, '+me.p.name+'! Type !help to learn how the chat works, or !rules to read the rules.')}}
 subscribe();render();
}
function subscribe(){
 if(unsub){unsub();unsub=null}
 var cutoff=Timestamp.fromMillis(Date.now()-KEEP);
 var q=query(collection(db,'groups',room,'messages'),where('createdAt','>=',cutoff),orderBy('createdAt','desc'),limit(liveLimit));
 var mine=room;
 unsub=onSnapshot(q,function(s){
  if(mine!==room)return;
  live=s.docs.map(function(d){var x=d.data({serverTimestamps:'estimate'});x.id=d.id;x.pending=d.metadata.hasPendingWrites;return x}).reverse();
  live.full=s.docs.length>=liveLimit;
  render();sweep(mine);
 },function(e){
  live=[];render();
  $('msgs').appendChild(el('div','sysnote','Could not load messages. The database rules may not be published yet, or you are offline.'));
 });
}
/* any member's browser tidies up messages older than 30 days (a few at a time) */
function sweep(id){
 if(swept[id])return;swept[id]=true;
 var cut=Timestamp.fromMillis(Date.now()-KEEP-3600000);
 getDocs(query(collection(db,'groups',id,'messages'),where('createdAt','<',cut),limit(25))).then(function(s){
  if(s.empty)return;var b=writeBatch(db);s.docs.forEach(function(d){b.delete(d.ref)});return b.commit();
 }).catch(function(){});
}

/* ---------- drawing ---------- */
function botSay(name,letter,text){
 (bots[room]=bots[room]||[]).push({bot:true,botName:name,letter:letter,text:text,ms:Date.now()});
}
function msgNode(m){
 var row=el('div','cm'+(m.bot?' bot':''));
 var av=el('span','av');
 if(m.bot){paintAvatar(av,{name:m.letter,avatar:'av:1'},38)}
 else{
  paintAvatar(av,{name:m.name,avatar:m.avatar==='img'?'av:0':m.avatar},38);
  if(m.avatar==='img')profile(m.uid).then(function(p){if(p&&p.avatar==='img')paintAvatar(av,p,38)});
 }
 var body=el('div','cb'),head=el('div','ch');
 head.appendChild(el('b','cn',m.bot?m.botName:m.name));
 if(m.bot)head.appendChild(el('span','chip','BOT'));
 if(m.badge==='owner')head.appendChild(el('span','chip owner','OWNER'));
 head.appendChild(el('time','',fmtTime(m.bot?m.ms:m.createdAt.toMillis())));
 body.appendChild(head);
 var lines=Array.isArray(m.text)?m.text:[m.text];
 lines.forEach(function(t){body.appendChild(el('div','ct',t))});
 if(m.bot)body.appendChild(el('div','note','Only you can see this.'));
 row.appendChild(av);row.appendChild(body);
 if(!m.bot&&!m.pending){
  var mineMsg=m.uid===me.u.uid;
  if(mineMsg||isAdmin){
   var acts=el('div','ca');
   var del=el('button','mini','Delete');del.type='button';
   del.addEventListener('click',function(){deleteDoc(doc(db,'groups',room,'messages',m.id)).catch(function(){toast('Could not delete that message.')})});
   acts.appendChild(del);
   if(isAdmin&&!mineMsg){
    var blk=el('button','mini danger','Block');blk.type='button';
    blk.addEventListener('click',function(){
     if(blk.dataset.sure){blockUser(m.uid,m.name);return}
     blk.dataset.sure='1';blk.textContent='Sure? Block';
     setTimeout(function(){blk.dataset.sure='';blk.textContent='Block'},4000);
    });
     acts.appendChild(blk);
   }
   row.appendChild(acts);
  }
 }
 return row;
}
function render(){
 var box=$('msgs');
 var near=box.scrollHeight-box.scrollTop-box.clientHeight<80;
 if(near)pinned=true;
 box.innerHTML='';
 var items=live.map(function(m){return m}).concat((bots[room]||[]));
 items.sort(function(a,b){return (a.bot?a.ms:a.createdAt.toMillis())-(b.bot?b.ms:b.createdAt.toMillis())});
 if(live.full&&liveLimit<MAXLIVE){
  var more=el('button','btn btn-ghost loadmore','Load earlier messages');more.type='button';
  more.addEventListener('click',function(){liveLimit+=30;pinned=false;subscribe()});
  box.appendChild(more);
 }
 if(!live.length&&!(bots[room]||[]).length)box.appendChild(el('div','empty','No messages yet. Say hello.'));
 var lastDay='';
 items.forEach(function(m){
  var ms=m.bot?m.ms:m.createdAt.toMillis(),k=dayKey(ms);
  if(k!==lastDay){lastDay=k;box.appendChild(el('div','dayline',dayLabel(ms)))}
  box.appendChild(msgNode(m));
 });
 var gone=new Date(Date.now()-KEEP).toLocaleDateString([],{day:'numeric',month:'short'});
 box.appendChild(el('div','sysnote','Chats are kept for 30 days. Messages from before '+gone+' are already deleted.'));
 if(pinned)box.scrollTop=box.scrollHeight;
}

/* ---------- sending ---------- */
function command(t){
 var c=t.split(/\s+/)[0].toLowerCase();
 if(c==='!help'){botSay('Help Bot','H',CFG.help)}
 else if(c==='!rules'||c==='!terms'){botSay('Rules Bot','R',CFG.rules.map(function(x,i){return (i+1)+'. '+x}))}
 else if(c==='!spamtest'&&isAdmin){spamTest();return}
 else botSay('Squad Bot','S','That bot or command is not ready yet. Type !help to see what works now.');
 pinned=true;render();
}
/* Security Bot: the database allows 7 messages per 10 seconds. The 8th starts a mute
   (1 min, 5 min, 15 min, 1 h, 6 h, 24 h). A quiet week resets the count. Same maths as firestore.rules. */
function lockSecs(n){return n<=0?0:n===1?60:n===2?300:n===3?900:n===4?3600:n===5?21600:86400}
function ms(x){return x&&x.toMillis?x.toMillis():0}
function muteLeft(){return cs?ms(cs.lockAt)+lockSecs(cs.strikes)*1000-Date.now():0}
function fmtLeft(t){
 var s=Math.ceil(t/1000);if(s<60)return s+' s';
 var m=Math.floor(s/60);if(m<60)return m+' min '+(s%60)+' s';
 var h=Math.floor(m/60);return h+' h '+(m%60)+' min';
}
function plan(){
 var now=Date.now(),SV=serverTimestamp();
 if(!cs)return {kind:'first',sv:SV,data:{lastAt:SV,ws:SV,n:1,strikes:0,lockAt:SV,strikeAt:SV}};
 if(now-ms(cs.ws)>=10000)return {kind:'window',sv:SV,data:{lastAt:SV,ws:SV,n:1,strikes:cs.strikes,lockAt:cs.lockAt,strikeAt:cs.strikeAt}};
 if(cs.n+1>=8){
  var ns=now>=ms(cs.strikeAt)+7*DAY?1:cs.strikes+1;
  return {kind:'trigger',sv:SV,data:{lastAt:SV,ws:SV,n:0,strikes:ns,lockAt:SV,strikeAt:SV}};
 }
 return {kind:'step',sv:SV,data:{lastAt:SV,ws:cs.ws,n:cs.n+1,strikes:cs.strikes,lockAt:cs.lockAt,strikeAt:cs.strikeAt}};
}
function applyLocal(p){
 var now=Timestamp.now(),o={};
 Object.keys(p.data).forEach(function(k){o[k]=p.data[k]===p.sv?now:p.data[k]});
 cs=o;
}
function sameState(a,b){
 if(!a||!b)return a===b;
 return ['lastAt','ws','lockAt','strikeAt'].every(function(k){return ms(a[k])===ms(b[k])})&&a.n===b.n&&a.strikes===b.strikes;
}
async function commit(t,p){
 var u=me.u,pr=me.p;
 var b=writeBatch(db);
 b.set(doc(db,'chatState',u.uid),p.data);
 var m={uid:u.uid,name:pr.name,avatar:pr.avatar,text:t,createdAt:serverTimestamp()};
 if(isAdmin)m.badge='owner';
 b.set(doc(collection(db,'groups',room,'messages')),m);
 await b.commit();
}
async function send(t){
 for(var i=0;i<2;i++){
  var p=plan();
  try{
   await commit(t,p);applyLocal(p);
   if(p.kind==='trigger'){
    botSay('Security Bot','S','Slow down, '+me.p.name+'. You sent too many messages too fast, so you are muted for '+fmtLeft(lockSecs(cs.strikes)*1000)+'. Repeat offences are muted for longer.');
    pinned=true;render();status();
   }
   return;
  }catch(e){
   if(!(e&&e.code==='permission-denied')||i===1)throw e;
   var snap=await getDoc(doc(db,'chatState',me.u.uid));
   var fresh=snap.exists()?snap.data():null;
   if(sameState(fresh,cs))throw e;
   cs=fresh;
   if(muteLeft()>0){status();throw e}
  }
 }
}
/* Owner only: sends 8 quick messages to prove the Security Bot mute works on the real database.
   It mutes you for 1 minute (longer if you repeat it). Delete the 8 test messages afterwards. */
async function spamTest(){
 botSay('Security Bot','S','Spam test started. Sending 8 quick messages. You should be muted for about 1 minute.');
 pinned=true;render();
 try{for(var i=1;i<=8;i++){await send('Spam test '+i+' of 8 (owner test, safe to delete)')}}
 catch(e){botSay('Security Bot','S','Test stopped early. The mute rules may not be published yet, or you are already muted.');render()}
}
function status(){
 var left=muteLeft();
 $('cstat').textContent=left>0?'Muted by Security Bot. You can write again in '+fmtLeft(left)+'.':'Be kind. No links. Type !rules to read the rules.';
}
function wireComposer(){
 setInterval(status,1000);
 $('composer').addEventListener('submit',async function(e){
  e.preventDefault();
  var inp=$('text'),t=inp.value.replace(/\s+/g,' ').trim();
  if(!t)return;
  if(t.charAt(0)==='!'){inp.value='';command(t);return}
  if(muteLeft()>0){toast('You are muted for '+fmtLeft(muteLeft())+'.');return}
  if(LINK.test(t)){toast('Links are not allowed in chat.');return}
  if(Date.now()-lastSend<GAP){toast('Slow down a little.');return}
  lastSend=Date.now();inp.value='';pinned=true;
  try{await send(t)}
  catch(err){
   inp.value=t;
   if(muteLeft()>0)toast('You are muted for '+fmtLeft(muteLeft())+'.');
   else toast(err&&err.code==='permission-denied'?'Message not sent. You may be sending too fast, or the chat rules are not published yet.':'Message not sent. Check your connection.');
  }
 });
}

/* ---------- owner actions ---------- */
async function blockUser(uid,name){
 try{
  var b=writeBatch(db);
  b.set(doc(db,'bans',uid),{by:me.u.uid,name:name,at:serverTimestamp()});
  b.set(doc(collection(db,'events')),{type:'ban',uid:uid,name:name,by:me.u.uid,at:serverTimestamp()});
  await b.commit();toast(name+' is blocked.');
 }catch(e){toast('Could not block. Is this account set up as owner?')}
}

/* ---------- start ---------- */
if(!configured){show('gate');$('gatemsg').textContent='Sign-in is not set up yet. Add your Firebase keys in firebase-config.js.'}
else{
 wireHeader(async function(u,p){
  if(unsub){unsub();unsub=null}
  if(!u||!p){me=null;started=false;show('gate');return}
  me={u:u,p:p};
  try{var bn=await getDoc(doc(db,'bans',u.uid));if(bn.exists()){show('blocked');return}}catch(e){}
  try{var ad=await getDoc(doc(db,'admins',u.uid));isAdmin=ad.exists()}catch(e){isAdmin=false}
  try{var st=await getDoc(doc(db,'chatState',u.uid));cs=st.exists()?st.data():null}catch(e){cs=null}
  if(isAdmin){
   $('rrole').hidden=false;
   var dd=document.querySelector('.udrop');
   if(dd&&!dd.querySelector('.ownerlink')){var a=el('a','ownerlink','Owner panel');a.href='owner.html';dd.insertBefore(a,dd.firstChild)}
  }
  show('app');
  if(!$('roomlist').children.length){buildRooms();wireComposer();
   $('msgs').addEventListener('scroll',function(){var m=$('msgs');pinned=m.scrollHeight-m.scrollTop-m.clientHeight<80})}
  status();
  var want=(location.hash||'').slice(1);
  openRoom(want);
 });
}
