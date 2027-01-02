import {configured,auth,db,app,DB_URL,wireHeader,paintAvatar,toast,doc,getDoc,setDoc,updateDoc,deleteDoc,collection,query,where,orderBy,limit,onSnapshot,getDocs,writeBatch,Timestamp,serverTimestamp,getCountFromServer} from './core.js';
import {ensureWallet,loadWallet,todayIST,chatToday,CHAT_MAX,CHAT_PTS} from './wallet.js';
import {initCalls,setUser as callUser,setRoom as callRoom} from './call.js';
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
  'The strip on the far left has Home and your communities. Home holds the public rooms, your friends and your private groups. Click a community to see only its groups.',
  'Tap + New group to make a private group for your friends. Nobody can find it or read it unless they join with your invite link.',
  'Tap the + on the left strip to make a community: up to 20 groups inside it and any number of people. You can own up to 5 communities. A community owner can give it a picture and a new name in Info.',
  'In a group, tap Group info to copy the invite link. Anyone with the link can join, so only send it to friends. The owner can reset the link and remove people.',
  'Your name and picture come from My account (top right menu).',
  'Delete your own message with the Delete button next to it.',
  'Messages are kept for 30 days, then they disappear.',
  'Points: press Check in on the home page every day for 10 points, and earn 2 for each message in the public rooms (20 a day). Spend them in the Store. Type !points to see yours.',
  'Commands: !help shows this list. !rules shows the rules. !points shows your points. !tour starts the guided tour. !bots opens the Bots window.',
  'Bots: tap the Bots button at the top of a chat. The owner of a group can add the Music Bot there. Then anyone in the chat can paste a YouTube link, press Listen, and hear the same songs together. !play link, !skip, !pause and !resume work too.',
  'Renaming: a group owner can change the group name in Group info. A community owner can rename the community and each of its groups in Info.',
  'The Security Bot mutes anyone who floods the chat. Each repeat mute is longer.',
  'Friends: tap + Add friend. Share your friend code, or type a friend\'s code. When they accept, you can see when they are online and chat one to one.',
  'Calls: open a private group, a community group or a friend chat and press Start call. Up to 20 people can talk, and anyone in the call can share their screen. Nothing is recorded. A green LIVE tag with the number of people shows under every group that has a call, and you get a notice when someone starts one. You can keep chatting during a call.',
  'Coming soon: Welcome, Squad Finder, Dice and Coin, Arcade and Party bots.'
 ]
};
fetch('site-settings.json').then(function(r){return r.json()}).then(function(s){
 if(Array.isArray(s.rules)&&s.rules.length)CFG.rules=s.rules.map(String);
}).catch(function(){});

var cs=null,me=null,isAdmin=false,room=null,unsub=null,liveLimit=30,live=[],bots={},lastSend=0,swept={},profs={},pinned=true,started=false;
var GROUPS={},ALLG={},unsubG=null;
var COMMS={},CHANS={},ALLC={},unsubCM=null,unsubCH={},pendingOpen=null;
var view='home',LASTC={},LASTHOME='general',CINFO={},CNAME={},unsubCI={},OWNF=[],ownerQ=null;
var FRIENDS={},REQS={},ALLD={},PRES={},presOff={},unsubF=null,unsubR=null,rt=null,dmReady={},friendsFirst=null;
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
 queueUnread();
}
function msgSeg(r){var m=/^c:([^:]+):(\d+)$/.exec(r);if(m)return ['communities',m[1],'channels',m[2],'messages'];if(isDM(r))return ['dms',r.slice(2),'messages'];return ['groups',r,'messages']}
function isDM(r){return /^d:[A-Za-z0-9]+_[A-Za-z0-9]+$/.test(r||'')}
/* a call belongs to a private group, a community group or a friend chat. Public rooms have none. */
function callIdOf(r){
 if(!r||isOfficial(r))return null;
 var m=/^c:([^:]+):(\d+)$/.exec(r);if(m)return 'c~'+m[1]+'~'+m[2];
 if(isDM(r))return dmMine(r)?'d~'+r.slice(2):null;
 return grp(r)?'g~'+r:null;
}
function pairOf(a,b){return a<b?a+'_'+b:b+'_'+a}
function dmOther(r){var p=r.slice(2).split('_');return p[0]===me.u.uid?p[1]:p[1]===me.u.uid?p[0]:null}
function dmMine(r){return isDM(r)&&dmOther(r)!==null}
function isChan(r){return /^c:[^:]+:\d+$/.test(r||'')}
function chanInfo(r){
 var m=/^c:([^:]+):(\d+)$/.exec(r||'');if(!m)return null;
 var comm=COMMS[m[1]]||ALLC[m[1]],ch=(CHANS[m[1]]||{})[m[2]];
 return comm&&ch?{cid:m[1],n:+m[2],name:ch.name,comm:comm}:null;
}
function isOfficial(id){return ROOMS.some(function(x){return x.id===id})}
function grp(id){return GROUPS[id]||ALLG[id]||null}
function openRoom(id){
 var r=ROOMS.filter(function(x){return x.id===id})[0],g=null;
 if(!r){g=grp(id);if(g)r={id:g.id,name:g.name,desc:g.role==='owner'?'Private group. You are the owner.':g.role==='member'?'Private group. Only members can read and write here.':'Private group (owner view). You are not a member.'}}
 if(!r){var ci=chanInfo(id);if(ci)r={id:id,name:'# '+ci.name,desc:'A group in the community "'+ci.comm.name+'". Everyone in the community can read and write here.'}}
 if(!r&&isDM(id)){var dd=dmDesc(id);if(dd)r={id:id,name:dd.name,desc:dd.desc}}
 if(!r)r=ROOMS[0];
 if(unsub){unsub();unsub=null}
 room=r.id;liveLimit=30;live=[];pinned=true;
 if(isChan(room)){view=room.split(':')[1];LASTC[view]=room}else{view='home';LASTHOME=room}
 buildCommList();
 try{history.replaceState(null,'',location.pathname+location.search.replace(/[?&]join=[^&]*/,'').replace(/^&/,'?')+'#'+(isOfficial(room)?room:isChan(room)?'c-'+room.split(':')[1]+'-'+room.split(':')[2]:isDM(room)?'d-'+room.slice(2):'g-'+room))}catch(e){}
 $('rname').textContent=r.name;$('rdesc').textContent=r.desc;
 callRoom(room,callIdOf(room),r.name);
 $('ginfo').hidden=isOfficial(room)||(isDM(room)&&!dmMine(room));$('ginfo').textContent=isDM(room)?'Friend options':'Group info';
 document.querySelectorAll('.roombtn').forEach(function(b){var on=b.dataset.id===room;b.setAttribute('aria-pressed',String(on));if(on&&b.scrollIntoView)try{b.scrollIntoView({block:'nearest',inline:'center'})}catch(e){}});
 if(!started){started=true;if(!sessionStorage.getItem('bg-welcomed')){try{sessionStorage.setItem('bg-welcomed','1')}catch(e){}botSay('Help Bot','H','Welcome, '+me.p.name+'! Type !help to learn how the chat works, !rules to read the rules or !tour for a guided tour.')}}
 subscribe();render();
 if(isDM(room))ensureDm(room);
 UNREAD[room]=0;setRead(room,Date.now());paintBadges();
 syncWatchers();musOpen();
}

/* ---------- unread counts ----------
   "Last read" is kept in this browser only (nothing is stored on the server).
   Other rooms are counted with cheap count queries: on load, every 3 minutes while the tab is open
   and when you come back to the tab. The open room is always up to date. */
var UNREAD={},countedAt={},unreadTimer=null,unreadBusy=false,lastUnreadRun=0;
function rkey(id){return 'bg-read:'+me.u.uid+':'+id}
function getRead(id){try{var v=localStorage.getItem(rkey(id));return v?+v:null}catch(e){return null}}
function setRead(id,t){try{localStorage.setItem(rkey(id),String(t))}catch(e){}}
function allRoomIds(){
 var ids=ROOMS.map(function(r){return r.id});
 Object.keys(GROUPS).forEach(function(k){ids.push(k)});
 Object.keys(COMMS).forEach(function(cid){Object.keys(CHANS[cid]||{}).forEach(function(n){ids.push('c:'+cid+':'+n)})});
 Object.keys(FRIENDS).forEach(function(f){ids.push('d:'+pairOf(me.u.uid,f))});
 return ids;
}
function markRead(){
 if(!room||!me||document.visibilityState==='hidden')return;
 var t=Date.now();
 live.forEach(function(m){if(m.createdAt&&m.createdAt.toMillis&&m.createdAt.toMillis()>t)t=m.createdAt.toMillis()});
 setRead(room,t);
 if(UNREAD[room]){UNREAD[room]=0;paintBadges()}
}
function paintBadges(){
 var total=0;
 document.querySelectorAll('.roombtn[data-id]').forEach(function(b){
  var n=UNREAD[b.dataset.id]||0,old=b.querySelector('.ubadge');
  if(n>0){
   var txt=n>99?'99+':String(n);
   if(!old){old=el('span','ubadge','');b.appendChild(old)}
   old.textContent=txt;old.setAttribute('aria-label',n+' unread');
   b.classList.add('hasunread');
  }else{if(old)old.remove();b.classList.remove('hasunread')}
 });
 Object.keys(UNREAD).forEach(function(k){total+=UNREAD[k]||0});
 var base=document.title.replace(/^\(\d+\+?\)\s*/,'');
 document.title=(total>0?'('+(total>99?'99+':total)+') ':'')+base;
 paintRail();paintCalls();
}
async function refreshUnread(force){
 if(!me||unreadBusy)return;
 var now=Date.now();
 var ids=allRoomIds().filter(function(id){return id!==room&&(force||!countedAt[id]||now-countedAt[id]>150000)});
 if(!ids.length){paintBadges();return}
 unreadBusy=true;lastUnreadRun=now;
 await Promise.all(ids.map(async function(id){
  var last=getRead(id);
  if(last===null){setRead(id,now);UNREAD[id]=0;countedAt[id]=now;return}
  try{
   var r=await getCountFromServer(query(collection(db,...msgSeg(id)),where('createdAt','>',Timestamp.fromMillis(last))));
   UNREAD[id]=r.data().count;countedAt[id]=Date.now();
  }catch(e){UNREAD[id]=0;countedAt[id]=Date.now()}
 }));
 unreadBusy=false;paintBadges();
}
/* Live numbers: a tiny listener on the newest message of every room I am not looking at.
   It costs one read per new message, so numbers appear the moment a message arrives.
   At most 40 rooms are watched live; the rest still refresh every 3 minutes. */
var WATCH={};
function syncWatchers(){
 if(!me)return;
 var want=allRoomIds().filter(function(id){return id!==room}).slice(0,40),set={};
 want.forEach(function(id){set[id]=1});
 Object.keys(WATCH).forEach(function(id){if(!set[id]){WATCH[id].off();delete WATCH[id]}});
 want.forEach(function(id){
  if(WATCH[id])return;
  var w={last:null,first:true,off:function(){}};
  try{
   w.off=onSnapshot(query(collection(db,...msgSeg(id)),orderBy('createdAt','desc'),limit(1)),function(sn){
    var d=sn.docs[0];
    if(w.first){w.first=false;w.last=d?d.id:null;return}
    if(!d)return;
    if(d.id===w.last)return;
    w.last=d.id;
    var x=d.data({serverTimestamps:'estimate'});
    var t=x.createdAt&&x.createdAt.toMillis?x.createdAt.toMillis():Date.now();
    if(!me||x.uid===me.u.uid||id===room)return;
    var lr=getRead(id);if(lr!==null&&t<=lr)return;
    UNREAD[id]=(UNREAD[id]||0)+1;paintBadges();
   },function(){});
  }catch(e){}
  WATCH[id]=w;
 });
}
function stopWatchers(){Object.keys(WATCH).forEach(function(id){try{WATCH[id].off()}catch(e){}});WATCH={}}
var unreadQueued=null;
function queueUnread(){
 paintBadges();
 if(unreadQueued)clearTimeout(unreadQueued);
 unreadQueued=setTimeout(function(){unreadQueued=null;syncWatchers();syncCallWatchers();refreshUnread(false)},900);
}
function startUnread(){
 if(unreadTimer)return;
 unreadTimer=setInterval(function(){if(document.visibilityState==='visible')refreshUnread(true)},180000);
 document.addEventListener('visibilitychange',function(){
  if(document.visibilityState==='visible'){markRead();if(Date.now()-lastUnreadRun>30000)refreshUnread(true)}
 });
}

function subscribe(){
 if(unsub){unsub();unsub=null}
 var cutoff=Timestamp.fromMillis(Date.now()-KEEP);
 var q=query(collection(db,...msgSeg(room)),where('createdAt','>=',cutoff),orderBy('createdAt','desc'),limit(liveLimit));
 var mine=room;
 unsub=onSnapshot(q,function(s){
  if(mine!==room)return;
  live=s.docs.map(function(d){var x=d.data({serverTimestamps:'estimate'});x.id=d.id;x.pending=d.metadata.hasPendingWrites;return x}).reverse();
  live.full=s.docs.length>=liveLimit;
  render();sweep(mine);markRead();
 },function(e){
  if(mine!==room)return;
  live=[];render();
  if(!isOfficial(mine)&&e&&e.code==='permission-denied'){checkGone(mine);return}
  $('msgs').appendChild(el('div','sysnote','Could not load messages. The database rules may not be published yet, or you are offline.'));
 });
}
/* any member's browser tidies up messages older than 30 days (a few at a time) */
function sweep(id){
 if(swept[id])return;swept[id]=true;
 var cut=Timestamp.fromMillis(Date.now()-KEEP-3600000);
 getDocs(query(collection(db,...msgSeg(id)),where('createdAt','<',cut),limit(25))).then(function(s){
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
  if(mineMsg||isAdmin||amOwnerHere()){
   var acts=el('div','ca');
   var del=el('button','mini','Delete');del.type='button';
   del.addEventListener('click',function(){deleteDoc(doc(db,...msgSeg(room),m.id)).catch(function(){toast('Could not delete that message.')})});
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


/* ---------- private groups ---------- */
var ALPHA='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
function randCode(n){var a=new Uint8Array(n),o='';crypto.getRandomValues(a);for(var i=0;i<n;i++)o+=ALPHA.charAt(a[i]%62);return o}
function groupLink(gid,code){return location.href.split('#')[0].split('?')[0]+'?join='+gid+'~'+code}
function addFresh(gid,name,role){GROUPS[gid]={id:gid,name:name,role:role,at:Date.now(),fresh:true};setTimeout(function(){if(GROUPS[gid])GROUPS[gid].fresh=false},6000)}
function amOwnerHere(){
 if(isDM(room))return false;
 if(isChan(room)){var c=COMMS[room.split(':')[1]];return !!c&&c.role==='owner'}
 var g=grp(room);return !!g&&g.role==='owner';
}
function canManage(){return isAdmin||amOwnerHere()}

function buildGroupList(){
 var l=$('grouplist');l.innerHTML='';
 var arr=Object.keys(GROUPS).map(function(k){return GROUPS[k]}).sort(function(a,b){return (b.at||0)-(a.at||0)});
 arr.forEach(function(g){
  var b=el('button','roombtn',g.name);b.type='button';b.dataset.id=g.id;b.setAttribute('aria-pressed',String(g.id===room));
  b.addEventListener('click',function(){openRoom(g.id)});l.appendChild(b);
 });
 $('nogroups').hidden=arr.length>0;
 queueUnread();
}
var GN={},GWATCH={};
function watchGroupNames(){
 Object.keys(GWATCH).forEach(function(k){if(!GROUPS[k]){try{GWATCH[k]()}catch(e){}delete GWATCH[k]}});
 Object.keys(GROUPS).slice(0,30).forEach(function(gid){
  if(GWATCH[gid])return;
  try{GWATCH[gid]=onSnapshot(doc(db,'groups',gid),function(sn){
   if(!sn.exists())return;var nm=String(sn.data().name||'').trim();if(!nm)return;
   GN[gid]=nm;
   if(GROUPS[gid]&&GROUPS[gid].name!==nm){GROUPS[gid].name=nm;buildGroupList();if(room===gid)$('rname').textContent=nm}
  },function(){delete GWATCH[gid]})}catch(e){}
 });
}
function watchMyGroups(){
 if(unsubG){unsubG();unsubG=null}
 unsubG=onSnapshot(query(collection(db,'users',me.u.uid,'mygroups')),function(s){
  var seen={};
  s.docs.forEach(function(d){var x=d.data({serverTimestamps:'estimate'});seen[d.id]=1;GROUPS[d.id]={id:d.id,name:GN[d.id]||String(x.name||'Group'),role:x.role==='owner'?'owner':'member',at:x.joinedAt&&x.joinedAt.toMillis?x.joinedAt.toMillis():Date.now()}});
  Object.keys(GROUPS).forEach(function(k){if(!seen[k]&&!GROUPS[k].fresh)delete GROUPS[k]});
  buildGroupList();watchGroupNames();
 },function(){});
}
/* the group is gone, or I was removed from it */
async function checkGone(gid){
 if(isDM(gid)){
  if(isAdmin&&!dmMine(gid)){$('msgs').appendChild(el('div','sysnote','Could not load messages.'));return}
  var o=dmOther(gid);
  if(o&&!FRIENDS[o]){toast('You are no longer friends with that member.');if(room===gid)openRoom('general');return}
  $('msgs').appendChild(el('div','sysnote','Could not load messages. The database rules may not be published yet, or you are offline.'));return;
 }
 if(isChan(gid))return checkGoneC(gid);
 try{
  var mem=await getDoc(doc(db,'groups',gid,'members',me.u.uid));
  if(mem.exists()){$('msgs').appendChild(el('div','sysnote','Could not load messages. The database rules may not be published yet, or you are offline.'));return}
  var g=await getDoc(doc(db,'groups',gid));
  deleteDoc(doc(db,'users',me.u.uid,'mygroups',gid)).catch(function(){});
  delete GROUPS[gid];buildGroupList();
  toast(g.exists()?'You are no longer in that group.':'That group was deleted by its owner.');
  if(room===gid)openRoom('general');
 }catch(e){$('msgs').appendChild(el('div','sysnote','Could not load messages. Check your connection.'))}
}

function modal(build){
 var back=el('div','modalback'),box=el('div','glass modal scroll');box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');
 back.appendChild(box);document.body.appendChild(back);
 function close(){back.remove();document.removeEventListener('keydown',onKey,true)}
 function onKey(e){if(e.key==='Escape'){var all=document.querySelectorAll('.modalback');if(all[all.length-1]!==back)return;e.preventDefault();close()}}
 document.addEventListener('keydown',onKey,true);
 back.addEventListener('click',function(e){if(e.target===back)close()});
 build(box,close);return close;
}
function twoStep(btn,label,sure,fn){
 btn.addEventListener('click',function(){
  if(btn.dataset.sure){btn.dataset.sure='';fn();return}
  btn.dataset.sure='1';btn.textContent=sure;
  setTimeout(function(){if(btn.dataset.sure){btn.dataset.sure='';btn.textContent=label}},4000);
 });
}
function copyText(t,input,what){
 what=what||'Link';
 function fallback(){input.focus();input.select();try{document.execCommand('copy');toast(what+' copied.')}catch(e){toast('Press Ctrl+C to copy the '+what.toLowerCase()+'.')}}
 if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t).then(function(){toast(what+' copied.')},fallback);else fallback();
}

function newGroup(){
 modal(function(box,close){
  box.appendChild(el('div','eyebrow','New group'));
  var h=el('div','disp','Name your group');h.style.cssText='font-size:36px;line-height:1';box.appendChild(h);
  var f=el('div','field');var lb=el('label','','Group name');lb.setAttribute('for','gname');
  var inp=el('input');inp.type='text';inp.id='gname';inp.maxLength=40;inp.autocomplete='off';inp.placeholder='Friday squad';
  f.appendChild(lb);f.appendChild(inp);box.appendChild(f);
  box.appendChild(el('div','note','Your group is locked. Only people with your invite link can join. You are the owner.'));
  var row=el('div','row2');
  var no=el('button','btn btn-ghost','Cancel');no.type='button';no.style.flex='1';no.addEventListener('click',close);
  var ok=el('button','btn','Create group');ok.type='button';ok.style.flex='1';
  row.appendChild(no);row.appendChild(ok);box.appendChild(row);
  async function go(){
   var name=inp.value.replace(/[<>]/g,'').replace(/\s+/g,' ').trim();
   if(name.length<2){toast('Give the group a name with at least 2 letters.');return}
   ok.disabled=true;
   var gid=doc(collection(db,'groups')).id,code=randCode(24),u=me.u,p=me.p;
   try{
    var b=writeBatch(db);
    b.set(doc(db,'groups',gid),{name:name,ownerUid:u.uid,kind:'group',createdAt:serverTimestamp()});
    b.set(doc(db,'groups',gid,'secret','code'),{value:code});
    b.set(doc(db,'groups',gid,'members',u.uid),{name:p.name,avatar:p.avatar,role:'owner',joinedAt:serverTimestamp(),code:code});
    b.set(doc(db,'users',u.uid,'mygroups',gid),{name:name,role:'owner',joinedAt:serverTimestamp()});
    await b.commit();
   }catch(e){ok.disabled=false;toast(e&&e.code==='permission-denied'?'Could not create the group. The chat rules may not be published yet.':'Could not create the group. Check your connection.');return}
   addFresh(gid,name,'owner');
   buildGroupList();close();openRoom(gid);groupInfo(true);
  }
  ok.addEventListener('click',go);
  inp.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();go()}});
  setTimeout(function(){inp.focus()},0);
 });
}

function groupInfo(justMade){
 var gid=room,g=grp(gid);if(!g||isOfficial(gid))return;
 modal(function(box,close){
  box.appendChild(el('div','eyebrow',justMade?'Group created':'Private group'));
  var h=el('div','disp',g.name);h.style.cssText='font-size:36px;line-height:1;overflow-wrap:anywhere';box.appendChild(h);
  if(canManage()){
   var gnf=el('div','field');var gnl=el('label','','Group name');gnl.setAttribute('for','gname2');
   var gnr=el('div','row2');gnr.style.flexWrap='nowrap';
   var gni=el('input');gni.type='text';gni.id='gname2';gni.maxLength=40;gni.autocomplete='off';gni.value=g.name;
   var gns=el('button','btn','Save name');gns.type='button';
   gnr.appendChild(gni);gnr.appendChild(gns);gnf.appendChild(gnl);gnf.appendChild(gnr);box.appendChild(gnf);
   var saveGName=async function(){
    var nm=gni.value.replace(/[<>]/g,'').replace(/\s+/g,' ').trim();
    if(nm.length<2){toast('Give the group a name with at least 2 letters.');return}
    if(nm===g.name)return;
    gns.disabled=true;
    try{
     await updateDoc(doc(db,'groups',gid),{name:nm});
     GN[gid]=nm;if(GROUPS[gid])GROUPS[gid].name=nm;g=grp(gid)||g;
     h.textContent=nm;buildGroupList();if(room===gid)$('rname').textContent=nm;toast('Name saved.');
    }catch(e){toast(e&&e.code==='permission-denied'?'Could not rename. The new chat rules may not be published yet.':'Could not rename. Check your connection.')}
    gns.disabled=false;
   };
   gns.addEventListener('click',saveGName);
   gni.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();saveGName()}});
  }
  if(justMade)box.appendChild(el('div','note','Send the invite link to your friends. They sign in with Google, open the link and tap Join.'));
  /* invite link */
  var lw=el('div','field');var ll=el('label','','Invite link');ll.setAttribute('for','glink');
  var li=el('input');li.type='text';li.id='glink';li.readOnly=true;li.value='Loading...';
  var lr=el('div','row2');lr.style.flexWrap='nowrap';
  var cp=el('button','btn','Copy');cp.type='button';cp.disabled=true;
  lr.appendChild(li);lr.appendChild(cp);lw.appendChild(ll);lw.appendChild(lr);
  lw.appendChild(el('div','note','Anyone with this link can join, so only send it to friends.'));
  box.appendChild(lw);
  var code='';
  function showCode(c){code=c;li.value=groupLink(gid,c);cp.disabled=false}
  getDoc(doc(db,'groups',gid,'secret','code')).then(function(sn){if(sn.exists())showCode(sn.data().value);else li.value='No link yet'}).catch(function(){li.value='Link not available'});
  cp.addEventListener('click',function(){copyText(li.value,li)});
  li.addEventListener('focus',function(){li.select()});
  if(canManage()){
   var rs=el('button','btn btn-ghost','Reset invite link');rs.type='button';rs.style.alignSelf='flex-start';
   twoStep(rs,'Reset invite link','Sure? Old links stop working',async function(){
    var nc=randCode(24);
    try{await setDoc(doc(db,'groups',gid,'secret','code'),{value:nc});showCode(nc);toast('New link made. The old link no longer works.')}
    catch(e){toast('Could not reset the link.')}
   });
   box.appendChild(rs);
  }
  /* members */
  box.appendChild(el('div','eyebrow','Members'));
  var list=el('div','mlist');list.appendChild(el('div','note','Loading...'));box.appendChild(list);
  function loadMembers(){
   getDocs(query(collection(db,'groups',gid,'members'),limit(200))).then(function(sn){
    list.innerHTML='';
    var rows=sn.docs.map(function(d){var x=d.data({serverTimestamps:'estimate'});x.uid=d.id;return x});
    rows.sort(function(a,b){return (a.role==='owner'?0:1)-(b.role==='owner'?0:1)||String(a.name).localeCompare(String(b.name))});
    box.querySelector('.mcount').textContent=rows.length+(rows.length===1?' member':' members');
    rows.forEach(function(x){
     var r=el('div','mrow');var av=el('span','av');paintAvatar(av,{name:x.name,avatar:x.avatar==='img'?'av:0':x.avatar},36);
     if(x.avatar==='img')profile(x.uid).then(function(p){if(p&&p.avatar==='img')paintAvatar(av,p,36)});
     r.appendChild(av);
     var nm=el('div','mname');nm.appendChild(el('b','',x.name));
     if(x.role==='owner')nm.appendChild(el('span','chip','Group owner'));
     if(x.uid===me.u.uid)nm.appendChild(el('span','note','you'));
     r.appendChild(nm);
     if(canManage()&&x.role!=='owner'&&x.uid!==me.u.uid){
      var rm=el('button','mini danger','Remove');rm.type='button';
      twoStep(rm,'Remove','Sure? Remove',async function(){
       try{var b=writeBatch(db);b.delete(doc(db,'groups',gid,'members',x.uid));b.delete(doc(db,'users',x.uid,'mygroups',gid));await b.commit();toast(x.name+' was removed.');loadMembers()}
       catch(e){toast('Could not remove that member.')}
      });
      r.appendChild(rm);
     }
     list.appendChild(r);
    });
   }).catch(function(){list.innerHTML='';list.appendChild(el('div','note','Could not load the member list.'))});
  }
  var mc=el('div','note mcount','');box.insertBefore(mc,list);
  loadMembers();
  /* leave or delete */
  var row=el('div','row2');
  var done=el('button','btn btn-ghost','Close');done.type='button';done.style.flex='1';done.addEventListener('click',close);
  row.appendChild(done);
  if(g.role==='member'){
   var lv=el('button','btn btn-dim','Leave group');lv.type='button';lv.style.flex='1';
   twoStep(lv,'Leave group','Sure? Leave',async function(){
    try{var b=writeBatch(db);b.delete(doc(db,'groups',gid,'members',me.u.uid));b.delete(doc(db,'users',me.u.uid,'mygroups',gid));await b.commit()}
    catch(e){toast('Could not leave the group.');return}
    delete GROUPS[gid];buildGroupList();close();toast('You left the group.');openRoom('general');
   });
   row.appendChild(lv);
  }
  if(canManage()){
   var dl=el('button','btn btn-dim','Delete group');dl.type='button';dl.style.flex='1';
   twoStep(dl,'Delete group','Sure? Delete for everyone',function(){close();deleteGroup(gid,g.name)});
   row.appendChild(dl);
  }
  box.appendChild(row);
 });
}

/* delete a group for everyone: messages, then members, then the group itself */
async function deleteBatch(refs){
 for(var i=0;i<refs.length;i+=20){
  var chunk=refs.slice(i,i+20);
  try{var b=writeBatch(db);chunk.forEach(function(r){b.delete(r)});await b.commit()}
  catch(e){for(var j=0;j<chunk.length;j++){await deleteDoc(chunk[j])}}
 }
}
async function deleteGroup(gid,name){
 toast('Deleting "'+name+'"...');
 try{
  for(var k=0;k<60;k++){
   var ms_=await getDocs(query(collection(db,'groups',gid,'messages'),limit(100)));
   if(ms_.empty)break;
   await deleteBatch(ms_.docs.map(function(d){return d.ref}));
  }
  var mem=await getDocs(query(collection(db,'groups',gid,'members'),limit(500)));
  var uids=mem.docs.map(function(d){return d.id}).sort(function(a,b){return (a===me.u.uid)-(b===me.u.uid)});
  var refs=[];
  uids.forEach(function(u){refs.push(doc(db,'users',u,'mygroups',gid));refs.push(doc(db,'groups',gid,'members',u))});
  await deleteBatch(refs);
  await deleteDoc(doc(db,'groups',gid,'secret','code'));
  await deleteDoc(doc(db,'groups',gid));
  delete GROUPS[gid];delete ALLG[gid];buildGroupList();buildAllGroups();
  toast('Group deleted.');
  if(room===gid)openRoom('general');
 }catch(e){toast('Could not delete the whole group. Try again.')}
}

/* owner only: every private group on the site */
function buildAllGroups(){
 var l=$('adminlist');if(!l)return;l.innerHTML='';
 Object.keys(ALLG).map(function(k){return ALLG[k]}).sort(function(a,b){return a.name.localeCompare(b.name)}).forEach(function(g){
  if(GROUPS[g.id])return;
  var b=el('button','roombtn',g.name);b.type='button';b.dataset.id=g.id;b.setAttribute('aria-pressed',String(g.id===room));
  b.addEventListener('click',function(){openRoom(g.id)});l.appendChild(b);
 });
 Object.keys(ALLD).map(function(k){return ALLD[k]}).sort(function(a,b){return a.label.localeCompare(b.label)}).forEach(function(d){
  if(dmMine('d:'+d.pair))return;
  var b=el('button','roombtn','DM: '+d.label);b.type='button';b.dataset.id='d:'+d.pair;b.setAttribute('aria-pressed',String('d:'+d.pair===room));
  b.addEventListener('click',function(){openRoom('d:'+d.pair)});l.appendChild(b);
 });
 $('adminlabel').hidden=!isAdmin||!l.children.length;
 paintBadges();
}
/* The owner sees every group, community and friend chat live, with no button to press.
   Three small listeners: after the first load they cost one read for each change only. */
function queueOwner(){
 if(ownerQ)return;
 ownerQ=setTimeout(function(){ownerQ=null;buildAllGroups();buildCommList()},250);
}
function stopOwnerFeeds(){
 OWNF.forEach(function(f){try{f()}catch(e){}});OWNF=[];
 ALLG={};ALLC={};ALLD={};
}
function startOwnerFeeds(){
 stopOwnerFeeds();
 if(!isAdmin)return;
 try{
  OWNF.push(onSnapshot(query(collection(db,'groups'),limit(100)),function(sn){
   var o={};sn.docs.forEach(function(d){var x=d.data();if(x.kind==='group')o[d.id]={id:d.id,name:String(x.name||'Group'),role:'admin'}});
   ALLG=o;queueOwner();
  },function(){}));
  OWNF.push(onSnapshot(query(collection(db,'communities'),limit(100)),function(sn){
   var o={};
   sn.docs.forEach(function(d){
    var x=d.data();
    CINFO[d.id]={icon:typeof x.icon==='string'?x.icon:''};
    var nm=String(x.name||'Community');CNAME[d.id]=nm;if(COMMS[d.id])COMMS[d.id].name=nm;
    o[d.id]={id:d.id,name:nm,role:'admin'};
   });
   ALLC=o;Object.keys(o).forEach(function(cid){watchChannels(cid)});queueOwner();
  },function(){}));
  OWNF.push(onSnapshot(query(collection(db,'dms'),limit(100)),function(sn){
   Promise.all(sn.docs.map(async function(d){
    var u=(d.data().uids||d.id.split('_')).slice(0,2),pa=await profile(u[0]),pb=await profile(u[1]);
    return {pair:d.id,label:((pa&&pa.name)||'Member')+' and '+((pb&&pb.name)||'Member')};
   })).then(function(rows){var o={};rows.forEach(function(r){o[r.pair]=r});ALLD=o;queueOwner()}).catch(function(){});
  },function(){}));
 }catch(e){}
}

/* invite link: chat.html?join=GROUPID~CODE */
async function handleInvite(){
 var raw=(new URLSearchParams(location.search)).get('join');
 if(!raw)return false;
 function clean(){try{history.replaceState(null,'',location.pathname+(location.hash||''))}catch(e){}}
 var m=/^([A-Za-z0-9]{10,40})~([A-Za-z0-9]{16,32})$/.exec(raw);
 if(!m){clean();toast('That invite link is not valid.');return false}
 var gid=m[1],code=m[2];
 try{
  var already=await getDoc(doc(db,'groups',gid,'members',me.u.uid));
  if(already.exists()){clean();var gs=await getDoc(doc(db,'groups',gid));if(!GROUPS[gid])addFresh(gid,String(gs.exists()?gs.data().name:'Group'),already.data().role==='owner'?'owner':'member');buildGroupList();openRoom(gid);toast('You are already in this group.');return true}
  var g=await getDoc(doc(db,'groups',gid));
  if(!g.exists()||g.data().kind!=='group'){clean();toast('That group does not exist any more.');return false}
  var name=String(g.data().name||'Group');
  return await new Promise(function(res){
   modal(function(box,close){
    box.appendChild(el('div','eyebrow','You are invited'));
    var h=el('div','disp','Join "'+name+'"?');h.style.cssText='font-size:36px;line-height:1;overflow-wrap:anywhere';box.appendChild(h);
    box.appendChild(el('div','note','This is a private group. The owner and the other members will see your name and picture.'));
    var row=el('div','row2');
    var no=el('button','btn btn-ghost','Not now');no.type='button';no.style.flex='1';
    var ok=el('button','btn','Join group');ok.type='button';ok.style.flex='1';
    row.appendChild(no);row.appendChild(ok);box.appendChild(row);
    no.addEventListener('click',function(){clean();close();res(false)});
    ok.addEventListener('click',async function(){
     ok.disabled=true;
     try{
      var b=writeBatch(db);
      b.set(doc(db,'groups',gid,'members',me.u.uid),{name:me.p.name,avatar:me.p.avatar,role:'member',joinedAt:serverTimestamp(),code:code});
      b.set(doc(db,'users',me.u.uid,'mygroups',gid),{name:name,role:'member',joinedAt:serverTimestamp()});
      await b.commit();
     }catch(e){ok.disabled=false;clean();close();toast(e&&e.code==='permission-denied'?'This invite link is not valid any more. Ask for a new one.':'Could not join. Check your connection.');res(false);return}
     addFresh(gid,name,'member');
     buildGroupList();clean();close();openRoom(gid);toast('You joined "'+name+'".');res(true);
    });
   });
  });
 }catch(e){clean();toast('Could not open that invite link.');return false}
}

/* ---------- communities (up to 5 per member, up to 20 groups each) ---------- */
function addFreshC(cid,name,role){COMMS[cid]={id:cid,name:name,role:role,at:Date.now(),fresh:true};setTimeout(function(){if(COMMS[cid])COMMS[cid].fresh=false},6000)}
function commLink(cid,code){return location.href.split('#')[0].split('?')[0]+'?joinc='+cid+'~'+code}
function sortedChans(cid){return Object.keys(CHANS[cid]||{}).map(function(k){return CHANS[cid][k]}).sort(function(a,b){return a.n-b.n})}

/* ---------- the strip on the left and the panel of the chosen community ---------- */
function cm(cid){return COMMS[cid]||ALLC[cid]||null}
function cname(cid){return CNAME[cid]||(cm(cid)?cm(cid).name:'Community')}
function cicon(cid){var i=CINFO[cid];return i&&typeof i.icon==='string'&&i.icon.length<=14000&&/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(i.icon)?i.icon:''}
function hueOf(t){var h=0;for(var i=0;i<t.length;i++)h=(h*31+t.charCodeAt(i))%360;return 'hsl('+h+',38%,30%)'}
function iconInto(node,cid){
 node.textContent='';node.style.background='';
 var src=cicon(cid);
 if(src){var im=new Image();im.alt='';im.src=src;node.appendChild(im)}
 else{node.textContent=(cname(cid).trim().split(/\s+/).slice(0,2).map(function(w){return w.charAt(0)}).join('')||'C').toUpperCase();node.style.background=hueOf(cid)}
}
function commIds(){
 var m={};Object.keys(COMMS).forEach(function(k){m[k]=1});
 if(isAdmin)Object.keys(ALLC).forEach(function(k){m[k]=1});
 return Object.keys(m).sort(function(a,b){return (COMMS[b]?1:0)-(COMMS[a]?1:0)||cname(a).localeCompare(cname(b))});
}
function buildRail(){
 var l=$('raillist');if(!l)return;l.textContent='';
 commIds().forEach(function(cid){
  var b=el('button','railbtn');b.type='button';b.dataset.cid=cid;
  b.title=cname(cid)+(COMMS[cid]?'':' (owner view)');b.setAttribute('aria-label',b.title);b.setAttribute('aria-pressed',String(view===cid));
  var ic=el('span','railico');iconInto(ic,cid);b.appendChild(ic);
  b.addEventListener('click',function(){openCommunity(cid)});l.appendChild(b);
 });
 $('railhome').setAttribute('aria-pressed',String(view==='home'||!cm(view)));
}
function buildPanel(){
 var c=view!=='home'?cm(view):null;
 $('panhome').hidden=!!c;$('pancomm').hidden=!c;
 if(!c)return;
 var cid=c.id;
 iconInto($('pcico'),cid);$('pctitle').textContent=cname(cid);
 var l=$('pcgroups');l.textContent='';
 var arr=sortedChans(cid);
 arr.forEach(function(ch){
  var id='c:'+cid+':'+ch.n;
  var b=el('button','roombtn','# '+ch.name);b.type='button';b.dataset.id=id;b.setAttribute('aria-pressed',String(id===room));
  b.addEventListener('click',function(){openRoom(id)});l.appendChild(b);
 });
 $('pcnone').hidden=arr.length>0;
 $('pcadd').hidden=!(isAdmin||c.role==='owner')||arr.length>=20;
}
function buildCommList(){buildRail();buildPanel();queueUnread()}
function openCommunity(cid){
 view=cid;
 var t=LASTC[cid];
 if(!t||!chanInfo(t)){var f=sortedChans(cid)[0];t=f?'c:'+cid+':'+f.n:null}
 if(t){openRoom(t);return}
 if(!CHANS[cid]){pendingOpen=cid;watchChannels(cid)}
 buildCommList();
}
function openHome(){
 view='home';
 if(isChan(room)||!room)openRoom(LASTHOME||'general');else buildCommList();
}
function liveIn(id){var c=callIdOf(id);return c?liveSlots(c).length:0}
function paintRail(){
 function mark(btn,n,live){
  if(!btn)return;
  var o=btn.querySelector('.ubadge');
  if(n>0){if(!o){o=el('span','ubadge','');btn.appendChild(o)}o.textContent=n>99?'99+':String(n)}else if(o)o.remove();
  var d=btn.querySelector('.rlive');
  if(live){if(!d){d=el('span','rlive');btn.appendChild(d)}}else if(d)d.remove();
 }
 var hu=0,hl=false;
 allRoomIds().forEach(function(id){if(!isChan(id)){hu+=UNREAD[id]||0;if(liveIn(id))hl=true}});
 mark($('railhome'),hu,hl);
 document.querySelectorAll('.railbtn[data-cid]').forEach(function(b){
  var cid=b.dataset.cid,u=0,lv=false;
  sortedChans(cid).forEach(function(ch){var id='c:'+cid+':'+ch.n;u+=UNREAD[id]||0;if(liveIn(id))lv=true});
  mark(b,u,lv);
 });
}
/* name and picture of a community live from its own record */
function watchCommInfo(cid){
 if(unsubCI[cid])return;
 try{
  unsubCI[cid]=onSnapshot(doc(db,'communities',cid),function(sn){
   if(!sn.exists())return;
   var x=sn.data();
   CINFO[cid]={icon:typeof x.icon==='string'?x.icon:''};
   var nm=String(x.name||'').trim();
   if(nm){CNAME[cid]=nm;if(COMMS[cid])COMMS[cid].name=nm;if(ALLC[cid])ALLC[cid].name=nm}
   buildCommList();
   if(isChan(room)&&room.split(':')[1]===cid){var ci=chanInfo(room);if(ci)$('rdesc').textContent='A group in the community "'+ci.comm.name+'". Everyone in the community can read and write here.'}
  },function(){delete unsubCI[cid]});
 }catch(e){}
}
function dropCI(cid){if(unsubCI[cid]){try{unsubCI[cid]()}catch(e){}delete unsubCI[cid]}delete CINFO[cid];delete CNAME[cid]}
function iconFromFile(file){
 return new Promise(function(res,rej){
  var r=new FileReader();
  r.onerror=function(){rej(new Error('read'))};
  r.onload=function(){
   var im=new Image();
   im.onerror=function(){rej(new Error('img'))};
   im.onload=function(){
    var s=96,c=document.createElement('canvas');c.width=c.height=s;
    var x=c.getContext('2d'),m=Math.min(im.width,im.height),sx=(im.width-m)/2,sy=(im.height-m)/2;
    x.fillStyle='#111';x.fillRect(0,0,s,s);x.drawImage(im,sx,sy,m,m,0,0,s,s);
    var out=c.toDataURL('image/jpeg',.8);
    if(out.length>14000)out=c.toDataURL('image/jpeg',.6);
    if(out.length>14000)rej(new Error('big'));else res(out);
   };
   im.src=r.result;
  };
  r.readAsDataURL(file);
 });
}
/* ---------- crop window for a picture (drag to move, slider to zoom) ---------- */
function cropPicture(file){
 return new Promise(function(res){
  var fr=new FileReader();
  fr.onerror=function(){toast('That picture could not be read.');res(null)};
  fr.onload=function(){
   var im=new Image();
   im.onerror=function(){toast('That picture could not be used. Try a JPG or PNG.');res(null)};
   im.onload=function(){openCrop(im,res)};
   im.src=fr.result;
  };
  fr.readAsDataURL(file);
 });
}
function openCrop(im,res){
 var V=240,W=im.naturalWidth||im.width,H=im.naturalHeight||im.height;
 if(!W||!H){toast('That picture could not be used.');res(null);return}
 var base=Math.max(V/W,V/H),z=1,ox=(V-W*base)/2,oy=(V-H*base)/2,finished=false;
 modal(function(box,close){
  function finish(v){if(finished)return;finished=true;close();res(v)}
  box.appendChild(el('div','eyebrow','Community picture'));
  var h=el('div','disp','Crop your picture');h.style.cssText='font-size:32px;line-height:1';box.appendChild(h);
  box.appendChild(el('div','note','Drag the picture to move it. Use the slider to zoom. The round area is always shown.'));
  var wrap=el('div','cropwrap');
  var cv=document.createElement('canvas');cv.width=cv.height=V;cv.className='cropcv';cv.setAttribute('aria-label','Picture preview. Drag to move.');
  wrap.appendChild(cv);wrap.appendChild(el('div','cropmask'));box.appendChild(wrap);
  var zf=el('div','field');var zl=el('label','','Zoom');zl.setAttribute('for','cropzoom');
  var zr=document.createElement('input');zr.type='range';zr.id='cropzoom';zr.min='100';zr.max='300';zr.step='1';zr.value='100';
  zf.appendChild(zl);zf.appendChild(zr);box.appendChild(zf);
  var row=el('div','row2');
  var no=el('button','btn btn-ghost','Cancel');no.type='button';no.style.flex='1';
  var ok=el('button','btn','Use this picture');ok.type='button';ok.style.flex='1';
  row.appendChild(no);row.appendChild(ok);box.appendChild(row);
  var x=cv.getContext('2d');
  function clamp(){var s=base*z;ox=Math.min(0,Math.max(V-W*s,ox));oy=Math.min(0,Math.max(V-H*s,oy))}
  function draw(){clamp();var s=base*z;x.fillStyle='#111';x.fillRect(0,0,V,V);x.drawImage(im,ox,oy,W*s,H*s)}
  function setZoom(nz){
   nz=Math.min(3,Math.max(1,nz));var s0=base*z,cx=(V/2-ox)/s0,cy=(V/2-oy)/s0;
   z=nz;var s1=base*z;ox=V/2-cx*s1;oy=V/2-cy*s1;zr.value=String(Math.round(z*100));draw();
  }
  zr.addEventListener('input',function(){setZoom(+zr.value/100)});
  var drag=null;
  cv.addEventListener('pointerdown',function(e){drag={x:e.clientX,y:e.clientY};try{cv.setPointerCapture(e.pointerId)}catch(_){}e.preventDefault()});
  cv.addEventListener('pointermove',function(e){
   if(!drag)return;var k=V/Math.max(1,cv.getBoundingClientRect().width);
   ox+=(e.clientX-drag.x)*k;oy+=(e.clientY-drag.y)*k;drag={x:e.clientX,y:e.clientY};draw();
  });
  function up(){drag=null}
  cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);
  cv.addEventListener('wheel',function(e){e.preventDefault();setZoom(z*(e.deltaY<0?1.08:1/1.08))},{passive:false});
  no.addEventListener('click',function(){finish(null)});
  ok.addEventListener('click',function(){
   var O=96,c=document.createElement('canvas');c.width=c.height=O;var q=c.getContext('2d'),s=base*z,k=O/V;
   q.fillStyle='#111';q.fillRect(0,0,O,O);q.drawImage(im,ox*k,oy*k,W*s*k,H*s*k);
   var out=c.toDataURL('image/jpeg',.8);
   if(out.length>14000)out=c.toDataURL('image/jpeg',.6);
   if(out.length>14000)out=c.toDataURL('image/jpeg',.45);
   if(out.length>14000){toast('That picture is too detailed. Try a simpler one.');return}
   finish(out);
  });
  draw();
 });
}

/* ---------- a small "rename" window (used for groups inside a community) ---------- */
function nameModal(eyebrow,title,current,onSave){
 modal(function(box,close){
  box.appendChild(el('div','eyebrow',eyebrow));
  var h=el('div','disp',title);h.style.cssText='font-size:32px;line-height:1';box.appendChild(h);
  var f=el('div','field');var lb=el('label','','Name');lb.setAttribute('for','rnname');
  var inp=el('input');inp.type='text';inp.id='rnname';inp.maxLength=40;inp.autocomplete='off';inp.value=current;
  f.appendChild(lb);f.appendChild(inp);box.appendChild(f);
  var row=el('div','row2');
  var no=el('button','btn btn-ghost','Cancel');no.type='button';no.style.flex='1';no.addEventListener('click',close);
  var ok=el('button','btn','Save name');ok.type='button';ok.style.flex='1';
  row.appendChild(no);row.appendChild(ok);box.appendChild(row);
  async function go(){
   var nm=inp.value.replace(/[<>]/g,'').replace(/\s+/g,' ').trim();
   if(nm.length<2){toast('Give it a name with at least 2 letters.');return}
   if(nm===current){close();return}
   ok.disabled=true;
   var good=await onSave(nm);
   if(good)close();else ok.disabled=false;
  }
  ok.addEventListener('click',go);
  inp.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();go()}});
  setTimeout(function(){inp.focus();inp.select()},0);
 });
}

/* ---------- bots: the Bots window and the Music Bot ----------
   The Music Bot keeps one small record per chat (song list, which song, where it is).
   Everybody who is listening plays the same YouTube song at the same moment.
   The music is played on each person's own device. It is not mixed into a call. */
var MUS={unsub:null,rid:'',st:null,player:null,ready:false,listening:false,loaded:'',errs:0,tick:null,vol:80,muted:false,
 offset:0,clockDone:false,loading:false,cbs:[],endKey:'',lastW:0,built:false,showQ:false};
var YTID=/^[A-Za-z0-9_-]{11}$/;
function botRef(rid){
 if(isChan(rid)){var p=rid.split(':');return doc(db,'communities',p[1],'channels',p[2],'bots','music')}
 if(isDM(rid))return doc(db,'dms',rid.slice(2),'bots','music');
 return doc(db,'groups',rid,'bots','music');
}
function canAddBots(){
 if(isAdmin)return true;
 if(isDM(room))return dmMine(room);
 if(isOfficial(room))return false;
 return amOwnerHere();
}
function syncClock(){
 if(MUS.clockDone)return;MUS.clockDone=true;
 var t0=Date.now();
 try{fetch(location.pathname,{method:'HEAD',cache:'no-store'}).then(function(r){
  var d=r.headers.get('date');if(!d)return;var t=new Date(d).getTime();if(!t)return;
  MUS.offset=t-(t0+Date.now())/2+500;
 }).catch(function(){})}catch(e){}
}
function nowSrv(){return Date.now()+MUS.offset}
function parseYT(s){
 s=String(s||'').trim();var m,u;
 if(YTID.test(s))return s;
 try{u=new URL(s)}catch(e){return ''}
 if(u.protocol!=='https:'&&u.protocol!=='http:')return '';
 var h=u.hostname.toLowerCase().replace(/^www\./,'').replace(/^m\./,'').replace(/^music\./,'');
 if(h==='youtu.be'){m=u.pathname.slice(1).split('/')[0];return YTID.test(m)?m:''}
 if(h==='youtube.com'){
  if(u.pathname==='/watch'){m=u.searchParams.get('v')||'';return YTID.test(m)?m:''}
  m=u.pathname.match(/^\/(shorts|embed|live)\/([A-Za-z0-9_-]{11})/);return m?m[2]:'';
 }
 return '';
}
function fmtT(sec){sec=Math.max(0,Math.floor(sec));var m=Math.floor(sec/60),s=sec%60;return m+':'+(s<10?'0':'')+s}
function musParse(sn){
 if(!sn||!sn.exists())return null;
 var d=sn.data({serverTimestamps:'estimate'}),q=Array.isArray(d.queue)?d.queue.slice(0,30):[];
 q=q.map(function(x){x=x||{};return {id:String(x.id||''),t:String(x.t||'').slice(0,100),by:String(x.by||'').slice(0,24)}});
 var i=Math.floor(+d.i||0);if(i<0||i>=q.length)i=0;
 return {queue:q,i:i,pos:Math.max(0,+d.pos||0),at:d.at&&d.at.toMillis?d.at.toMillis():Date.now(),paused:!!d.paused,local:!!(sn.metadata&&sn.metadata.hasPendingWrites)};
}
function musPos(st){
 if(!st)return 0;if(st.paused)return st.pos;
 return st.pos+Math.max(0,((st.local?Date.now():nowSrv())-st.at)/1000);
}
function musCur(){var st=MUS.st;return st&&st.queue.length?st.queue[st.i]:null}

/* start or stop watching this chat's music record */
function musOpen(){
 musClose();
 if(!room||!me)return;
 MUS.rid=room;syncClock();
 try{
  MUS.unsub=onSnapshot(botRef(room),function(sn){
   if(MUS.rid!==room)return;
   var was=!!MUS.st;MUS.st=musParse(sn);
   if(!MUS.st){musStopPlayer();MUS.listening=false}
   if(!!MUS.st!==was||!MUS.built)musBuild();
   paintMusic();
   if(MUS.listening)musSync();
  },function(){MUS.st=null;paintMusic()});
 }catch(e){}
}
function musClose(){
 if(MUS.unsub){try{MUS.unsub()}catch(e){}MUS.unsub=null}
 musStopPlayer();MUS.listening=false;MUS.st=null;MUS.built=false;MUS.rid='';MUS.showQ=false;
 if(MUS.tick){clearInterval(MUS.tick);MUS.tick=null}
 var b=$('musicbar');if(b){b.hidden=true;b.innerHTML=''}
}
function musStopPlayer(){
 if(MUS.player){try{MUS.player.destroy()}catch(e){}}
 MUS.player=null;MUS.ready=false;MUS.loaded='';MUS.errs=0;
 var bx=$('musbox');if(bx){bx.innerHTML='';var d=document.createElement('div');d.id='musplayer';bx.appendChild(d)}
}

/* the bar above the messages */
function musBuild(){
 var bar=$('musicbar');if(!bar)return;
 MUS.built=true;bar.innerHTML='';
 if(!MUS.st){bar.hidden=true;return}
 bar.hidden=false;
 var vid=el('div','musvid');var pbox=el('div','musbox');pbox.id='musbox';var pl=document.createElement('div');pl.id='musplayer';pbox.appendChild(pl);vid.appendChild(pbox);
 var cover=el('div','muscover');cover.id='muscover';vid.appendChild(cover);
 bar.appendChild(vid);
 var body=el('div','musbody');
 var top=el('div','mustop');
 top.appendChild(el('span','chip','Music Bot'));
 var st=el('span','note');st.id='musstate';top.appendChild(st);
 body.appendChild(top);
 var tt=el('div','mustitle');tt.id='mustitle';body.appendChild(tt);
 var sub=el('div','note');sub.id='mussub';body.appendChild(sub);
 var ctl=el('div','musctl');
 function mk(id,label,cls,fn){var b=el('button',cls||'mini',label);b.type='button';b.id=id;b.addEventListener('click',fn);ctl.appendChild(b);return b}
 mk('musliston','Listen','btn',function(){musToggleListen()});
 mk('muspause','Pause','mini',function(){musPause()});
 mk('musskip','Skip','mini',function(){musSkip()});
 mk('musmute','Mute','mini',function(){MUS.muted=!MUS.muted;applyVol();paintMusic()});
 var vr=document.createElement('input');vr.type='range';vr.min='0';vr.max='100';vr.value=String(MUS.vol);vr.id='musvol';vr.setAttribute('aria-label','Volume');
 vr.addEventListener('input',function(){MUS.vol=+vr.value;if(MUS.vol>0)MUS.muted=false;applyVol()});
 ctl.appendChild(vr);body.appendChild(ctl);
 var addr=el('div','row2 musadd');addr.style.flexWrap='nowrap';
 var inp=el('input');inp.type='text';inp.id='musin';inp.placeholder='Paste a YouTube link';inp.autocomplete='off';inp.setAttribute('aria-label','YouTube link');
 var ad=el('button','btn','Add song');ad.type='button';
 addr.appendChild(inp);addr.appendChild(ad);body.appendChild(addr);
 function doAdd(){var v=inp.value;if(!v.trim())return;inp.value='';musAdd(v)}
 ad.addEventListener('click',doAdd);inp.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();doAdd()}});
 var more=el('div','row2');
 var ch=el('button','mini','Add my channel videos');ch.type='button';ch.addEventListener('click',musAddChannel);
 var qb=el('button','mini','Queue');qb.type='button';qb.id='musqbtn';qb.addEventListener('click',function(){MUS.showQ=!MUS.showQ;paintMusic()});
 more.appendChild(ch);more.appendChild(qb);body.appendChild(more);
 var ql=el('div','musq');ql.id='musq';ql.hidden=true;body.appendChild(ql);
 bar.appendChild(body);
 if(!MUS.tick)MUS.tick=setInterval(musTick,1000);
}
function paintMusic(){
 var st=MUS.st,bar=$('musicbar');
 if(!bar)return;
 if(!st){bar.hidden=true;return}
 if(!MUS.built||!$('mustitle')){musBuild();if(!st)return}
 bar.hidden=false;
 var cur=musCur();
 $('mustitle').textContent=cur?cur.t||'YouTube video':'The queue is empty. Paste a YouTube link below to start the music.';
 $('mussub').textContent=cur?('Added by '+(cur.by||'a member')+'. Song '+(st.i+1)+' of '+st.queue.length+'.'):'Anyone in this chat can add songs.';
 $('musstate').textContent=cur?(st.paused?'Paused':'Playing for everyone'):'';
 $('musliston').textContent=MUS.listening?'Stop listening':'Listen';
 $('muspause').textContent=st.paused?'Resume':'Pause';
 $('muspause').disabled=$('musskip').disabled=!cur;
 $('musmute').textContent=MUS.muted?'Unmute':'Mute';
 $('musmute').hidden=$('musvol').hidden=!MUS.listening;
 $('muscover').hidden=MUS.listening;
 $('muscover').textContent=cur?'Press Listen to hear it':'';
 $('musqbtn').textContent='Queue ('+st.queue.length+')';
 var ql=$('musq');ql.hidden=!MUS.showQ;
 if(MUS.showQ){
  ql.innerHTML='';
  if(!st.queue.length)ql.appendChild(el('div','note','Nothing in the queue yet.'));
  st.queue.forEach(function(x,n){
   var r=el('div','musrow'+(n===st.i?' now':''));
   var nm=el('div','mname');nm.appendChild(el('b','',(n+1)+'. '+(x.t||'YouTube video')));nm.appendChild(el('span','note',x.by?('added by '+x.by):''));
   r.appendChild(nm);
   if(n!==st.i){var pb=el('button','mini','Play');pb.type='button';pb.addEventListener('click',function(){musGo(n)});r.appendChild(pb)}
   var rb=el('button','mini danger','Remove');rb.type='button';rb.addEventListener('click',function(){musRemove(n)});r.appendChild(rb);
   ql.appendChild(r);
  });
 }
}
function musTick(){if(MUS.st&&MUS.listening&&Date.now()-(MUS.lastSync||0)>8000)musSync()}

/* writing to the record. The rules allow one change per second. */
async function musWrite(patch,quiet){
 if(!MUS.rid||!MUS.st)return false;
 var n=Date.now();
 if(n-MUS.lastW<1100){if(!quiet)toast('One moment, then try again.');return false}
 MUS.lastW=n;
 var d={};for(var k in patch)d[k]=patch[k];d.upd=serverTimestamp();
 try{await updateDoc(botRef(MUS.rid),d);return true}
 catch(e){
  if(!quiet)toast(e&&e.code==='permission-denied'?'Could not change the music. Someone may have changed it at the same moment. Try again.':'Could not change the music. Check your connection.');
  return false;
 }
}
function musGo(n,quiet){var st=MUS.st;if(!st||!st.queue.length)return;return musWrite({i:n,pos:0,at:serverTimestamp(),paused:false},quiet)}
function musSkip(){var st=MUS.st;if(!st||!st.queue.length)return;musGo((st.i+1)%st.queue.length)}
function musPause(){
 var st=MUS.st;if(!st||!st.queue.length)return;
 if(st.paused)musWrite({paused:false,at:serverTimestamp()});
 else musWrite({paused:true,pos:Math.round(musPos(st)*10)/10,at:serverTimestamp()});
}
function musRemove(n){
 var st=MUS.st;if(!st)return;
 var q=st.queue.filter(function(x,k){return k!==n});
 if(!q.length)return void musWrite({queue:[],i:0,pos:0,at:serverTimestamp(),paused:true});
 var i=st.i;if(n<i)i--;
 if(n===st.i){i=n%q.length;return void musWrite({queue:q,i:i,pos:0,at:serverTimestamp(),paused:false})}
 musWrite({queue:q,i:i});
}
async function musTitle(id){
 try{
  var ac=typeof AbortController!=='undefined'?new AbortController():null,tm=setTimeout(function(){if(ac)ac.abort()},4000);
  var r=await fetch('https://www.youtube.com/oembed?format=json&url='+encodeURIComponent('https://www.youtube.com/watch?v='+id),ac?{signal:ac.signal}:{});
  clearTimeout(tm);if(!r.ok)return '';var j=await r.json();
  return String(j&&j.title||'').replace(/[<>]/g,'').replace(/\s+/g,' ').trim().slice(0,100);
 }catch(e){return ''}
}
async function musAdd(link){
 var st=MUS.st;if(!st)return;
 var id=parseYT(link);
 if(!id){toast('Paste a link to one YouTube video, for example https://youtu.be/...');return}
 if(st.queue.length>=30){toast('The queue is full (30 songs). Remove one first.');return}
 if(st.queue.some(function(x){return x.id===id})){toast('That song is already in the queue.');return}
 var t=await musTitle(id);
 st=MUS.st;if(!st)return;
 if(st.queue.length>=30||st.queue.some(function(x){return x.id===id}))return;
 var item={id:id,t:t||'YouTube video',by:String(me.p.name||'').slice(0,24)};
 var q=st.queue.concat([item]);
 var ok=st.queue.length===0?await musWrite({queue:q,i:0,pos:0,at:serverTimestamp(),paused:false}):await musWrite({queue:q});
 if(ok)toast('Added: '+item.t);
}
async function musAddChannel(){
 var st=MUS.st;if(!st)return;
 var list=[];
 try{var r=await fetch('data/videos.json',{cache:'no-store'});var j=await r.json();list=Array.isArray(j.videos)?j.videos:[]}catch(e){}
 st=MUS.st;if(!st)return;
 var have={};st.queue.forEach(function(x){have[x.id]=1});
 var add=[];
 list.forEach(function(v){
  var id=String(v&&v.id||'');
  if(YTID.test(id)&&!have[id]&&add.length<10&&st.queue.length+add.length<30){have[id]=1;add.push({id:id,t:String(v.title||'YouTube video').replace(/[<>]/g,'').slice(0,100),by:'Brilliant Gaming'})}
 });
 if(!add.length){toast(list.length?'Those videos are already in the queue.':'Could not load the channel videos.');return}
 var q=st.queue.concat(add);
 var ok=st.queue.length===0?await musWrite({queue:q,i:0,pos:0,at:serverTimestamp(),paused:false}):await musWrite({queue:q});
 if(ok)toast('Added '+add.length+' videos from the channel.');
}

/* the YouTube player on this device */
function ytLoad(cb){
 if(window.YT&&window.YT.Player){cb();return}
 MUS.cbs.push(cb);
 if(MUS.loading)return;MUS.loading=true;
 var prev=window.onYouTubeIframeAPIReady;
 window.onYouTubeIframeAPIReady=function(){if(prev)try{prev()}catch(e){}var a=MUS.cbs;MUS.cbs=[];a.forEach(function(f){f()})};
 var s=document.createElement('script');s.src='https://www.youtube.com/iframe_api';
 s.onerror=function(){MUS.loading=false;MUS.cbs=[];toast('Could not load the YouTube player. Check your connection or pause your ad blocker.')};
 document.head.appendChild(s);
}
function applyVol(){
 var p=MUS.player;if(!p||!MUS.ready)return;
 try{p.setVolume(MUS.vol);if(MUS.muted||MUS.vol===0)p.mute();else p.unMute()}catch(e){}
}
function musToggleListen(){
 if(MUS.listening){MUS.listening=false;musStopPlayer();paintMusic();return}
 MUS.listening=true;paintMusic();
 ytLoad(function(){
  if(!MUS.listening||MUS.player)return;
  var rid=MUS.rid;
  MUS.player=new window.YT.Player('musplayer',{width:192,height:108,
   playerVars:{playsinline:1,controls:0,rel:0,modestbranding:1,disablekb:1,iv_load_policy:3,fs:0},
   events:{
    onReady:function(){if(MUS.rid!==rid)return;MUS.ready=true;applyVol();musSync()},
    onStateChange:function(e){
     if(!e)return;
     if(e.data===1)MUS.errs=0;
     if(e.data===0)musEnded();
    },
    onError:function(){musPlayError()}
   }});
 });
}
function musEnded(){
 var st=MUS.st;if(!st||st.paused||!st.queue.length)return;
 var key=st.i+':'+st.at;if(MUS.endKey===key)return;MUS.endKey=key;
 setTimeout(function(){
  var s2=MUS.st;if(!s2||s2.i!==st.i||s2.at!==st.at||s2.paused)return;
  musGo((st.i+1)%s2.queue.length,true);
 },Math.random()*800);
}
function musPlayError(){
 var st=MUS.st;if(!st)return;
 MUS.errs++;
 if(MUS.errs>st.queue.length){toast('None of these songs can be played here. Try other links.');MUS.listening=false;musStopPlayer();paintMusic();return}
 toast('That song cannot be played here. Skipping it.');
 var at=st.at,i=st.i;
 setTimeout(function(){var s2=MUS.st;if(s2&&s2.at===at&&s2.i===i&&!s2.paused)musGo((i+1)%s2.queue.length,true)},600+Math.random()*900);
}
/* bring this device to the same song and second as everybody else */
function musSync(){
 var st=MUS.st,p=MUS.player;MUS.lastSync=Date.now();
 if(!st||!p||!MUS.ready||!MUS.listening)return;
 var cur=musCur();if(!cur||!YTID.test(cur.id))return;
 var want=musPos(st);
 try{
  if(MUS.loaded!==cur.id){
   MUS.loaded=cur.id;
   if(st.paused)p.cueVideoById({videoId:cur.id,startSeconds:want});
   else p.loadVideoById({videoId:cur.id,startSeconds:want});
   applyVol();return;
  }
  var have=+p.getCurrentTime()||0,ps=p.getPlayerState?p.getPlayerState():-1;
  if(st.paused){
   if(ps===1)p.pauseVideo();
   if(Math.abs(have-want)>1)p.seekTo(want,true);
  }else{
   if(Math.abs(have-want)>3||ps===0)p.seekTo(want,true);
   if(ps!==1&&ps!==3)p.playVideo();
  }
 }catch(e){}
}

/* the Bots window */
function openBots(){
 modal(function(box,close){
  box.appendChild(el('div','eyebrow','Bots'));
  var h=el('div','disp','Bots in this chat');h.style.cssText='font-size:34px;line-height:1';box.appendChild(h);
  box.appendChild(el('div','note','Bots help the chat. Type a command in the message box to talk to one.'));
  function item(name,letter,desc,cmds,right){
   var r=el('div','botrow');var av=el('span','av');paintAvatar(av,{name:letter,avatar:'av:1'},40);r.appendChild(av);
   var b=el('div','botmain');b.appendChild(el('b','',name));b.appendChild(el('div','note',desc));
   if(cmds)b.appendChild(el('div','botcmd',cmds));
   r.appendChild(b);if(right)r.appendChild(right);box.appendChild(r);return r;
  }
  function tag(t,cls){return el('span','chip'+(cls?' '+cls:''),t)}
  box.appendChild(el('div','eyebrow','Always on'));
  item('Help Bot','H','Shows new members how to chat, make groups, call, share a screen and use the store.','!help   !tour   !points',tag('On'));
  item('Rules Bot','R','Shows the rules and terms any time.','!rules',tag('On'));
  item('Security Bot','S','Mutes anyone who floods the chat. Repeat offenders are muted for longer.','',tag('On'));
  box.appendChild(el('div','eyebrow','Music'));
  var right=el('div','botact');
  var mr=item('Music Bot','M','Plays YouTube songs one after another for everyone who presses Listen. Anyone in the chat can add songs, pause and skip.','!play link   !skip   !pause   !resume   !queue',right);
  var info=el('div','note','');info.style.marginTop='4px';
  function paintRight(){
   right.innerHTML='';
   if(MUS.st){
    right.appendChild(tag('Added','yes'));
    if(canAddBots()){var rm=el('button','mini danger','Remove');rm.type='button';
     twoStep(rm,'Remove','Sure? Remove',async function(){try{await deleteDoc(botRef(room));toast('Music Bot removed.');close()}catch(e){toast('Could not remove the Music Bot.')}});
     right.appendChild(rm)}
   }else if(canAddBots()){
    var ad=el('button','btn','Add');ad.type='button';
    ad.addEventListener('click',async function(){
     ad.disabled=true;
     try{await setDoc(botRef(room),{queue:[],i:0,pos:0,at:serverTimestamp(),paused:false,upd:serverTimestamp()});toast('Music Bot added. Paste a YouTube link in the bar above the messages.');close()}
     catch(e){ad.disabled=false;toast(e&&e.code==='permission-denied'?'Could not add the Music Bot. The new chat rules may not be published yet.':'Could not add the Music Bot. Check your connection.')}
    });
    right.appendChild(ad);
   }else right.appendChild(tag('Not added'));
  }
  paintRight();
  if(!MUS.st&&!canAddBots())box.appendChild(el('div','note',isOfficial(room)?'The public rooms have no music. Add the Music Bot in a private group, a community group or a friend chat.':'Only the owner of this group can add the Music Bot. Once it is added, everyone in the group can use it.'));
  box.appendChild(el('div','eyebrow','Coming soon'));
  [['Welcome Bot','W','Greets new members.'],['Squad Finder','F','!lfg PUBG 4 posts a looking-for-squad card.'],['Dice and Coin','D','Roll dice and flip a coin.'],
   ['Arcade Bot','A','Tic-tac-toe, rock paper scissors and connect four while you are in a call.'],['Party Bot','P','Trivia, word scramble, typing race and more.'],['Giveaway Bot','G','Owner only. Picks a random winner.']]
   .forEach(function(b){item(b[0],b[1],b[2],'',tag('Soon','soon'))});
  var row=el('div','row2');var cl=el('button','btn btn-ghost','Close');cl.type='button';cl.style.flex='1';cl.addEventListener('click',close);row.appendChild(cl);box.appendChild(row);
 });
}
/* chat commands for the Music Bot */
function musCommand(c,t){
 if(!MUS.st){botSay('Music Bot','M','The Music Bot is not added to this chat. '+(canAddBots()?'Tap Bots, then Add next to Music Bot.':'Ask the owner of this group to add it from the Bots button.'));return}
 if(c==='!play'){var arg=t.replace(/^\S+\s*/,'');if(!arg){botSay('Music Bot','M','Type !play and then a YouTube link.');return}musAdd(arg);botSay('Music Bot','M','Adding your song...');return}
 if(c==='!skip'){musSkip();botSay('Music Bot','M','Skipping to the next song.');return}
 if(c==='!pause'){if(!MUS.st.paused)musPause();botSay('Music Bot','M','Paused for everyone.');return}
 if(c==='!resume'){if(MUS.st.paused)musPause();botSay('Music Bot','M','Playing for everyone.');return}
 if(c==='!queue'){var st=MUS.st;botSay('Music Bot','M',st.queue.length?st.queue.map(function(x,n){return (n===st.i?'Now: ':(n+1)+'. ')+(x.t||'YouTube video')}):['The queue is empty.']);return}
}

function watchChannels(cid){
 if(!isAdmin)watchCommInfo(cid);
 if(unsubCH[cid])return;
 unsubCH[cid]=onSnapshot(query(collection(db,'communities',cid,'channels')),function(sn){
  var o={};sn.docs.forEach(function(d){o[d.id]={n:+d.id,name:String(d.data().name||'Group')}});
  CHANS[cid]=o;buildCommList();
  if(isChan(room)&&room.split(':')[1]===cid&&o[room.split(':')[2]])$('rname').textContent='# '+o[room.split(':')[2]].name;
  if(pendingOpen===cid){var f=sortedChans(cid)[0];pendingOpen=null;if(f)openRoom('c:'+cid+':'+f.n)}
  if(isChan(room)&&room.split(':')[1]===cid&&!o[room.split(':')[2]]){toast('That group was deleted.');openRoom('general')}
 },function(){delete unsubCH[cid]});
}
function watchMyCommunities(){
 if(unsubCM){unsubCM();unsubCM=null}
 unsubCM=onSnapshot(query(collection(db,'users',me.u.uid,'mycommunities')),function(sn){
  var seen={};
  sn.docs.forEach(function(d){var x=d.data({serverTimestamps:'estimate'});seen[d.id]=1;
   COMMS[d.id]={id:d.id,name:CNAME[d.id]||String(x.name||'Community'),role:x.role==='owner'?'owner':'member',at:x.joinedAt&&x.joinedAt.toMillis?x.joinedAt.toMillis():Date.now(),fresh:false}});
  Object.keys(COMMS).forEach(function(k){
   if(!seen[k]&&!COMMS[k].fresh){delete COMMS[k];delete CHANS[k];dropCI(k);if(unsubCH[k]){unsubCH[k]();delete unsubCH[k]}}
  });
  Object.keys(COMMS).forEach(watchChannels);buildCommList();
 },function(){});
}
function stopCommunities(){
 if(unsubCM){unsubCM();unsubCM=null}
 Object.keys(unsubCH).forEach(function(k){unsubCH[k]()});unsubCH={};Object.keys(unsubCI).forEach(dropCI);COMMS={};CHANS={};ALLC={};CINFO={};CNAME={};view='home';
}
async function checkGoneC(rid){
 var cid=rid.split(':')[1];
 try{
  var mem=await getDoc(doc(db,'communities',cid,'members',me.u.uid));
  if(mem.exists()||isAdmin){$('msgs').appendChild(el('div','sysnote','Could not load messages. The database rules may not be published yet, or you are offline.'));return}
  var c=await getDoc(doc(db,'communities',cid));
  deleteDoc(doc(db,'users',me.u.uid,'mycommunities',cid)).catch(function(){});
  delete COMMS[cid];delete CHANS[cid];dropCI(cid);if(unsubCH[cid]){unsubCH[cid]();delete unsubCH[cid]}buildCommList();
  toast(c.exists()?'You are no longer in that community.':'That community was deleted by its owner.');
  if(room===rid)openRoom('general');
 }catch(e){$('msgs').appendChild(el('div','sysnote','Could not load messages. Check your connection.'))}
}

function newCommunity(){
 modal(function(box,close){
  box.appendChild(el('div','eyebrow','New community'));
  var h=el('div','disp','Name your community');h.style.cssText='font-size:36px;line-height:1';box.appendChild(h);
  var f=el('div','field');var lb=el('label','','Community name');lb.setAttribute('for','cname');
  var inp=el('input');inp.type='text';inp.id='cname';inp.maxLength=40;inp.autocomplete='off';inp.placeholder='Brabansio squad';
  f.appendChild(lb);f.appendChild(inp);box.appendChild(f);
  box.appendChild(el('div','note','A community can hold up to 20 groups and any number of people. You can own up to 5 communities. Only people with your invite link can join.'));
  var row=el('div','row2');
  var no=el('button','btn btn-ghost','Cancel');no.type='button';no.style.flex='1';no.addEventListener('click',close);
  var ok=el('button','btn','Create community');ok.type='button';ok.style.flex='1';
  row.appendChild(no);row.appendChild(ok);box.appendChild(row);
  async function go(){
   var name=inp.value.replace(/[<>]/g,'').replace(/\s+/g,' ').trim();
   if(name.length<2){toast('Give the community a name with at least 2 letters.');return}
   ok.disabled=true;
   var u=me.u,p=me.p,cid='';
   try{
    for(var n=1;n<=5&&!cid;n++){var t=u.uid+'_'+n;if(COMMS[t])continue;var ex=await getDoc(doc(db,'communities',t));if(!ex.exists())cid=t}
   }catch(e){ok.disabled=false;toast('Could not check your communities. Check your connection.');return}
   if(!cid){ok.disabled=false;close();toast('You already own 5 communities. Delete one to make a new one.');return}
   var code=randCode(24);
   try{
    var b=writeBatch(db);
    b.set(doc(db,'communities',cid),{name:name,ownerUid:u.uid,createdAt:serverTimestamp()});
    b.set(doc(db,'communities',cid,'secret','code'),{value:code});
    b.set(doc(db,'communities',cid,'members',u.uid),{name:p.name,avatar:p.avatar,role:'owner',joinedAt:serverTimestamp(),code:code});
    b.set(doc(db,'users',u.uid,'mycommunities',cid),{name:name,role:'owner',joinedAt:serverTimestamp()});
    await b.commit();
   }catch(e){ok.disabled=false;toast(e&&e.code==='permission-denied'?'Could not create the community. The chat rules may not be published yet.':'Could not create the community. Check your connection.');return}
   addFreshC(cid,name,'owner');CHANS[cid]=CHANS[cid]||{};watchChannels(cid);view=cid;buildCommList();close();communityInfo(cid,true);
  }
  ok.addEventListener('click',go);
  inp.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();go()}});
  setTimeout(function(){inp.focus()},0);
 });
}

/* add a group inside a community (numbers 1 to 20, so never more than 20) */
function addGroupTo(cid,after){
 var c=COMMS[cid]||ALLC[cid];if(!c)return;
 modal(function(box,close){
  box.appendChild(el('div','eyebrow','New group in '+c.name));
  var h=el('div','disp','Name the group');h.style.cssText='font-size:36px;line-height:1';box.appendChild(h);
  var f=el('div','field');var lb=el('label','','Group name');lb.setAttribute('for','chname');
  var inp=el('input');inp.type='text';inp.id='chname';inp.maxLength=40;inp.autocomplete='off';inp.placeholder='PUBG night';
  f.appendChild(lb);f.appendChild(inp);box.appendChild(f);
  box.appendChild(el('div','note','Everyone in the community can read and write in this group. A community can have up to 20 groups.'));
  var row=el('div','row2');
  var no=el('button','btn btn-ghost','Cancel');no.type='button';no.style.flex='1';no.addEventListener('click',close);
  var ok=el('button','btn','Add group');ok.type='button';ok.style.flex='1';
  row.appendChild(no);row.appendChild(ok);box.appendChild(row);
  async function go(){
   var name=inp.value.replace(/[<>]/g,'').replace(/\s+/g,' ').trim();
   if(name.length<2){toast('Give the group a name with at least 2 letters.');return}
   var used=CHANS[cid]||{},n=0;
   for(var i=1;i<=20;i++){if(!used[i]){n=i;break}}
   if(!n){close();toast('This community already has 20 groups. Delete one to add another.');return}
   ok.disabled=true;
   try{await setDoc(doc(db,'communities',cid,'channels',String(n)),{name:name,createdAt:serverTimestamp()})}
   catch(e){ok.disabled=false;toast(e&&e.code==='permission-denied'?'Could not add the group. It may already exist, or the chat rules are not published.':'Could not add the group. Check your connection.');return}
   CHANS[cid]=CHANS[cid]||{};CHANS[cid][n]={n:n,name:name};buildCommList();close();
   openRoom('c:'+cid+':'+n);if(after)after();
  }
  ok.addEventListener('click',go);
  inp.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();go()}});
  setTimeout(function(){inp.focus()},0);
 });
}

function communityInfo(cid,justMade){
 var c=COMMS[cid]||ALLC[cid];if(!c)return;
 var manage=isAdmin||c.role==='owner';
 modal(function(box,close){
  box.appendChild(el('div','eyebrow',justMade?'Community created':'Community'));
  var h=el('div','disp',cname(cid));h.style.cssText='font-size:36px;line-height:1;overflow-wrap:anywhere';box.appendChild(h);
  if(manage){
   var idr=el('div','identrow');
   var pv=el('span','cico big');iconInto(pv,cid);idr.appendChild(pv);
   var side=el('div','identside');
   var up=el('button','btn btn-ghost','Change picture');up.type='button';
   var fi=document.createElement('input');fi.type='file';fi.accept='image/*';fi.hidden=true;fi.id='cicofile';
   var rmv=el('button','mini','Remove picture');rmv.type='button';
   side.appendChild(up);side.appendChild(rmv);side.appendChild(fi);idr.appendChild(side);box.appendChild(idr);
   up.addEventListener('click',function(){fi.click()});
   fi.addEventListener('change',async function(){
    var f=fi.files&&fi.files[0];fi.value='';if(!f)return;
    var url=await cropPicture(f);if(!url)return;
    try{await updateDoc(doc(db,'communities',cid),{icon:url});CINFO[cid]={icon:url};iconInto(pv,cid);buildCommList();toast('Picture saved.')}
    catch(e){toast(e&&e.code==='permission-denied'?'Could not save the picture. The new chat rules may not be published yet.':'Could not save the picture. Check your connection.')}
   });
   rmv.addEventListener('click',async function(){
    try{await updateDoc(doc(db,'communities',cid),{icon:''});CINFO[cid]={icon:''};iconInto(pv,cid);buildCommList();toast('Picture removed.')}
    catch(e){toast('Could not remove the picture.')}
   });
   var nf=el('div','field');var nl=el('label','','Community name');nl.setAttribute('for','cname2');
   var nr=el('div','row2');nr.style.flexWrap='nowrap';
   var ni=el('input');ni.type='text';ni.id='cname2';ni.maxLength=40;ni.autocomplete='off';ni.value=cname(cid);
   var ns=el('button','btn','Save name');ns.type='button';
   nr.appendChild(ni);nr.appendChild(ns);nf.appendChild(nl);nf.appendChild(nr);box.appendChild(nf);
   async function saveName(){
    var nm=ni.value.replace(/[<>]/g,'').replace(/\s+/g,' ').trim();
    if(nm.length<2){toast('Give the community a name with at least 2 letters.');return}
    ns.disabled=true;
    try{
     await updateDoc(doc(db,'communities',cid),{name:nm});
     CNAME[cid]=nm;if(COMMS[cid])COMMS[cid].name=nm;if(ALLC[cid])ALLC[cid].name=nm;
     h.textContent=nm;buildCommList();toast('Name saved.');
    }catch(e){toast(e&&e.code==='permission-denied'?'Could not rename. The new chat rules may not be published yet.':'Could not rename. Check your connection.')}
    ns.disabled=false;
   }
   ns.addEventListener('click',saveName);
   ni.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();saveName()}});
  }
  if(justMade)box.appendChild(el('div','note','Add your first group below, then send the invite link to your friends.'));
  var lw=el('div','field');var ll=el('label','','Invite link');ll.setAttribute('for','clink');
  var li=el('input');li.type='text';li.id='clink';li.readOnly=true;li.value='Loading...';
  var lr=el('div','row2');lr.style.flexWrap='nowrap';
  var cp=el('button','btn','Copy');cp.type='button';cp.disabled=true;
  lr.appendChild(li);lr.appendChild(cp);lw.appendChild(ll);lw.appendChild(lr);
  lw.appendChild(el('div','note','Anyone with this link joins the whole community, so only send it to friends.'));
  box.appendChild(lw);
  function showCode(v){li.value=commLink(cid,v);cp.disabled=false}
  getDoc(doc(db,'communities',cid,'secret','code')).then(function(sn){if(sn.exists())showCode(sn.data().value);else li.value='No link yet'}).catch(function(){li.value='Link not available'});
  cp.addEventListener('click',function(){copyText(li.value,li)});
  li.addEventListener('focus',function(){li.select()});
  if(manage){
   var rs=el('button','btn btn-ghost','Reset invite link');rs.type='button';rs.style.alignSelf='flex-start';
   twoStep(rs,'Reset invite link','Sure? Old links stop working',async function(){
    var nc=randCode(24);
    try{await setDoc(doc(db,'communities',cid,'secret','code'),{value:nc});showCode(nc);toast('New link made. The old link no longer works.')}
    catch(e){toast('Could not reset the link.')}
   });
   box.appendChild(rs);
  }
  /* groups inside the community */
  box.appendChild(el('div','eyebrow','Groups'));
  var gl=el('div','mlist');box.appendChild(gl);
  function loadChans(){
   getDocs(query(collection(db,'communities',cid,'channels'),limit(30))).then(function(sn){
    gl.innerHTML='';
    var rows=sn.docs.map(function(d){return {n:+d.id,name:String(d.data().name||'Group')}}).sort(function(a,b){return a.n-b.n});
    CHANS[cid]=CHANS[cid]||{};rows.forEach(function(r){CHANS[cid][r.n]=r});
    if(!rows.length)gl.appendChild(el('div','note','No groups yet.'));
    rows.forEach(function(r){
     var row=el('div','mrow');var nm=el('div','mname');nm.appendChild(el('b','','# '+r.name));row.appendChild(nm);
     var op=el('button','mini','Open');op.type='button';op.addEventListener('click',function(){close();openRoom('c:'+cid+':'+r.n)});row.appendChild(op);
     if(manage){var dl=el('button','mini danger','Delete');dl.type='button';
      var rn=el('button','mini','Rename');rn.type='button';
      rn.addEventListener('click',function(){
       nameModal('Group in '+cname(cid),'Rename the group',r.name,async function(nm){
        try{await updateDoc(doc(db,'communities',cid,'channels',String(r.n)),{name:nm});
         if(CHANS[cid]&&CHANS[cid][r.n])CHANS[cid][r.n].name=nm;buildCommList();loadChans();toast('Name saved.');return true}
        catch(e){toast(e&&e.code==='permission-denied'?'Could not rename. The new chat rules may not be published yet.':'Could not rename. Check your connection.');return false}
       });
      });row.appendChild(rn);
      twoStep(dl,'Delete','Sure? Delete',async function(){
       try{await purge(['communities',cid,'channels',String(r.n),'messages']);await deleteDoc(doc(db,'communities',cid,'channels',String(r.n)));
        if(CHANS[cid])delete CHANS[cid][r.n];buildCommList();toast('Group deleted.');loadChans()}
       catch(e){toast('Could not delete that group.')}
      });row.appendChild(dl)}
     gl.appendChild(row);
    });
    cnt.textContent=rows.length+' of 20 groups';
   }).catch(function(){gl.innerHTML='';gl.appendChild(el('div','note','Could not load the groups.'))});
  }
  var cnt=el('div','note','');box.insertBefore(cnt,gl);
  if(manage&&c.role!=='admin'){
   var ag=el('button','btn','+ Add group');ag.type='button';ag.style.alignSelf='flex-start';
   ag.addEventListener('click',function(){close();addGroupTo(cid)});box.appendChild(ag);
  }
  loadChans();
  /* members */
  box.appendChild(el('div','eyebrow','Members'));
  var mc=el('div','note mcount','');box.appendChild(mc);
  var list=el('div','mlist');list.appendChild(el('div','note','Loading...'));box.appendChild(list);
  function loadMembers(){
   getDocs(query(collection(db,'communities',cid,'members'),limit(200))).then(function(sn){
    list.innerHTML='';
    var rows=sn.docs.map(function(d){var x=d.data({serverTimestamps:'estimate'});x.uid=d.id;return x});
    rows.sort(function(a,b){return (a.role==='owner'?0:1)-(b.role==='owner'?0:1)||String(a.name).localeCompare(String(b.name))});
    mc.textContent=rows.length+(rows.length===1?' member':' members')+(rows.length>=200?' (showing 200)':'');
    rows.forEach(function(x){
     var r=el('div','mrow');var av=el('span','av');paintAvatar(av,{name:x.name,avatar:x.avatar==='img'?'av:0':x.avatar},36);
     if(x.avatar==='img')profile(x.uid).then(function(p){if(p&&p.avatar==='img')paintAvatar(av,p,36)});
     r.appendChild(av);
     var nm=el('div','mname');nm.appendChild(el('b','',x.name));
     if(x.role==='owner')nm.appendChild(el('span','chip','Community owner'));
     if(x.uid===me.u.uid)nm.appendChild(el('span','note','you'));
     r.appendChild(nm);
     if(manage&&x.role!=='owner'&&x.uid!==me.u.uid){
      var rm=el('button','mini danger','Remove');rm.type='button';
      twoStep(rm,'Remove','Sure? Remove',async function(){
       try{var b=writeBatch(db);b.delete(doc(db,'communities',cid,'members',x.uid));b.delete(doc(db,'users',x.uid,'mycommunities',cid));await b.commit();toast(x.name+' was removed.');loadMembers()}
       catch(e){toast('Could not remove that member.')}
      });
      r.appendChild(rm);
     }
     list.appendChild(r);
    });
   }).catch(function(){list.innerHTML='';list.appendChild(el('div','note','Could not load the member list.'))});
  }
  loadMembers();
  var row=el('div','row2');
  var done=el('button','btn btn-ghost','Close');done.type='button';done.style.flex='1';done.addEventListener('click',close);row.appendChild(done);
  if(c.role==='member'){
   var lv=el('button','btn btn-dim','Leave community');lv.type='button';lv.style.flex='1';
   twoStep(lv,'Leave community','Sure? Leave',async function(){
    try{var b=writeBatch(db);b.delete(doc(db,'communities',cid,'members',me.u.uid));b.delete(doc(db,'users',me.u.uid,'mycommunities',cid));await b.commit()}
    catch(e){toast('Could not leave the community.');return}
    delete COMMS[cid];delete CHANS[cid];dropCI(cid);if(unsubCH[cid]){unsubCH[cid]();delete unsubCH[cid]}buildCommList();close();toast('You left the community.');
    if(isChan(room)&&room.split(':')[1]===cid)openRoom('general');
   });
   row.appendChild(lv);
  }
  if(manage){
   var dc=el('button','btn btn-dim','Delete community');dc.type='button';dc.style.flex='1';
   twoStep(dc,'Delete community','Sure? Delete for everyone',function(){close();deleteCommunity(cid,c.name)});
   row.appendChild(dc);
  }
  box.appendChild(row);
 });
}

async function purge(seg){
 for(var k=0;k<60;k++){
  var sn=await getDocs(query(collection(db,...seg),limit(100)));
  if(sn.empty)break;
  await deleteBatch(sn.docs.map(function(d){return d.ref}));
 }
}
async function deleteCommunity(cid,name){
 toast('Deleting "'+name+'"...');
 try{
  var ch=await getDocs(query(collection(db,'communities',cid,'channels'),limit(30)));
  for(var i=0;i<ch.docs.length;i++){await purge(['communities',cid,'channels',ch.docs[i].id,'messages']);await deleteDoc(ch.docs[i].ref)}
  var mem=await getDocs(query(collection(db,'communities',cid,'members'),limit(500)));
  var uids=mem.docs.map(function(d){return d.id}).sort(function(a,b){return (a===me.u.uid)-(b===me.u.uid)});
  var refs=[];uids.forEach(function(u){refs.push(doc(db,'users',u,'mycommunities',cid));refs.push(doc(db,'communities',cid,'members',u))});
  await deleteBatch(refs);
  await deleteDoc(doc(db,'communities',cid,'secret','code'));
  await deleteDoc(doc(db,'communities',cid));
  delete COMMS[cid];delete CHANS[cid];delete ALLC[cid];dropCI(cid);if(unsubCH[cid]){unsubCH[cid]();delete unsubCH[cid]}
  buildCommList();buildAllGroups();toast('Community deleted.');
  if(isChan(room)&&room.split(':')[1]===cid)openRoom('general');
 }catch(e){toast('Could not delete the whole community. Try again.')}
}

/* invite link: chat.html?joinc=COMMUNITYID~CODE */
async function handleInviteC(){
 var raw=(new URLSearchParams(location.search)).get('joinc');
 if(!raw)return false;
 function clean(){try{history.replaceState(null,'',location.pathname+(location.hash||''))}catch(e){}}
 var m=/^([A-Za-z0-9]{2,40}_[1-5])~([A-Za-z0-9]{16,32})$/.exec(raw);
 if(!m){clean();toast('That invite link is not valid.');return false}
 var cid=m[1],code=m[2];
 try{
  var already=await getDoc(doc(db,'communities',cid,'members',me.u.uid));
  if(already.exists()){clean();var cs_=await getDoc(doc(db,'communities',cid));
   if(!COMMS[cid])addFreshC(cid,String(cs_.exists()?cs_.data().name:'Community'),already.data().role==='owner'?'owner':'member');
   watchChannels(cid);pendingOpen=cid;buildCommList();toast('You are already in this community.');return true}
  var g=await getDoc(doc(db,'communities',cid));
  if(!g.exists()){clean();toast('That community does not exist any more.');return false}
  var name=String(g.data().name||'Community');
  return await new Promise(function(res){
   modal(function(box,close){
    box.appendChild(el('div','eyebrow','You are invited'));
    var h=el('div','disp','Join "'+name+'"?');h.style.cssText='font-size:36px;line-height:1;overflow-wrap:anywhere';box.appendChild(h);
    box.appendChild(el('div','note','You will be able to read and write in all of its groups. Its owner and members will see your name and picture.'));
    var row=el('div','row2');
    var no=el('button','btn btn-ghost','Not now');no.type='button';no.style.flex='1';
    var ok=el('button','btn','Join community');ok.type='button';ok.style.flex='1';
    row.appendChild(no);row.appendChild(ok);box.appendChild(row);
    no.addEventListener('click',function(){clean();close();res(false)});
    ok.addEventListener('click',async function(){
     ok.disabled=true;
     try{
      var b=writeBatch(db);
      b.set(doc(db,'communities',cid,'members',me.u.uid),{name:me.p.name,avatar:me.p.avatar,role:'member',joinedAt:serverTimestamp(),code:code});
      b.set(doc(db,'users',me.u.uid,'mycommunities',cid),{name:name,role:'member',joinedAt:serverTimestamp()});
      await b.commit();
     }catch(e){ok.disabled=false;clean();close();toast(e&&e.code==='permission-denied'?'This invite link is not valid any more. Ask for a new one.':'Could not join. Check your connection.');res(false);return}
     addFreshC(cid,name,'member');watchChannels(cid);pendingOpen=cid;buildCommList();clean();close();toast('You joined "'+name+'".');res(true);
    });
   });
  });
 }catch(e){clean();toast('Could not open that invite link.');return false}
}

/* ---------- sending ---------- */
function command(t){
 var c=t.split(/\s+/)[0].toLowerCase();
 if(c==='!help'){botSay('Help Bot','H',CFG.help)}
 else if(c==='!rules'||c==='!terms'){botSay('Rules Bot','R',CFG.rules.map(function(x,i){return (i+1)+'. '+x}))}
 else if(c==='!points'){botSay('Help Bot','H',me.w?['You have '+me.w.points+' points.','Chat points today: '+chatToday(me.w)+' of '+CHAT_MAX+'. Each message in #general, #squad-finder or #clips gives '+CHAT_PTS+' points.','Press Check in on the home page once a day for 10 more. Spend points in the Store.']:'Your points are not available right now. The latest database rules may not be published yet.')}
 else if(c==='!tour'){if(window.BGTour){window.BGTour.start();return}botSay('Help Bot','H','The tour is not available on this page.')}
 else if(c==='!spamtest'&&isAdmin){spamTest();return}
 else if(c==='!bots'||c==='!music'){openBots();return}
 else if(c==='!play'||c==='!skip'||c==='!pause'||c==='!resume'||c==='!queue'){musCommand(c,t)}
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
/* Chat points: +2 for a message in a public room, up to 20 points a day.
   The database only accepts the points together with the real new message in the same batch. */
function canEarn(){
 if(!me||!me.w||!isOfficial(room))return false;
 return chatToday(me.w)+CHAT_PTS<=CHAT_MAX;
}
function pointsNote(){
 if(!me||!me.w||!isOfficial(room))return '';
 return ' Points today: '+chatToday(me.w)+' of '+CHAT_MAX+'.';
}
async function commit(t,p,earn){
 var u=me.u,pr=me.p;
 var b=writeBatch(db);
 b.set(doc(db,'chatState',u.uid),p.data);
 var m={uid:u.uid,name:pr.name,avatar:pr.avatar,text:t,createdAt:serverTimestamp()};
 if(isAdmin)m.badge='owner';
 var mref=doc(collection(db,...msgSeg(room)));
 b.set(mref,m);
 var nw=null;
 if(earn){
  var day=todayIST(),n=chatToday(me.w);
  nw=Object.assign({},me.w,{points:me.w.points+CHAT_PTS,lifetime:me.w.lifetime+CHAT_PTS,day:day,dayChat:n+CHAT_PTS,rid:room,mid:mref.id});
  b.set(doc(db,'wallets',u.uid),nw);
 }
 await b.commit();
 if(nw)me.w=nw;
}
async function send(t){
 for(var i=0;i<2;i++){
  var p=plan(),earn=i===0&&canEarn();
  try{
   await commit(t,p,earn);applyLocal(p);status();
   if(p.kind==='trigger'){
    botSay('Security Bot','S','Slow down, '+me.p.name+'. You sent too many messages too fast, so you are muted for '+fmtLeft(lockSecs(cs.strikes)*1000)+'. Repeat offences are muted for longer.');
    pinned=true;render();status();
   }
   return;
  }catch(e){
   if(!(e&&e.code==='permission-denied')||i===1)throw e;
   var snap=await getDoc(doc(db,'chatState',me.u.uid));
   var fresh=snap.exists()?snap.data():null;
   if(sameState(fresh,cs)&&!earn)throw e;
   cs=fresh;
   if(muteLeft()>0){status();throw e}
   if(earn){try{var wf=await loadWallet(me.u.uid);if(wf)me.w=wf}catch(x){}}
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
 $('cstat').textContent=left>0?'Muted by Security Bot. You can write again in '+fmtLeft(left)+'.':'Be kind. No links. Type !rules to read the rules.'+pointsNote();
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

/* ---------- friends, online status and direct chats ----------
   Friends are found by a short friend code. A friendship is two matching records in Firestore.
   Online status uses the Realtime Database (only if "databaseURL" is in firebase-config.js).
   A direct chat lives at dms/<smaller uid>_<bigger uid>/messages and works only while you are friends. */
function fmtAgo(t){
 var s=Math.max(0,Math.round((Date.now()-t)/1000));
 if(s<60)return 'just now';
 var m=Math.floor(s/60);if(m<60)return m+' min ago';
 var h=Math.floor(m/60);if(h<24)return h+' h ago';
 var d=Math.floor(h/24);
 return d===1?'yesterday':d<30?d+' days ago':new Date(t).toLocaleDateString([],{day:'numeric',month:'short'});
}
function isOnline(f){return !!(PRES[f]&&PRES[f].online===true)}
function statusText(f){
 if(!rt)return '';
 var p=PRES[f];
 if(p&&p.online===true)return 'Online';
 if(p&&typeof p.last==='number')return 'Last seen '+fmtAgo(p.last);
 return 'Offline';
}
function dmDesc(id){
 var o=dmOther(id);
 if(o){var f=FRIENDS[o];if(!f)return null;var st=statusText(o);return {name:f.name,desc:(st?st+'. ':'')+'Private chat. Only you two can read it.'}}
 if(isAdmin){var d=ALLD[id.slice(2)];return {name:'DM: '+(d&&d.label||'Direct chat'),desc:'Direct chat (owner view). You are not part of it.'}}
 return null;
}
function buildFriendList(){
 var l=$('friendlist');l.innerHTML='';
 if(!me)return;
 var arr=Object.keys(FRIENDS).map(function(k){return FRIENDS[k]}).sort(function(a,b){return (isOnline(b.uid)?1:0)-(isOnline(a.uid)?1:0)||a.name.localeCompare(b.name)});
 arr.forEach(function(f){
  var id='d:'+pairOf(me.u.uid,f.uid),on=isOnline(f.uid);
  var b=el('button','roombtn friendbtn'+(on?' online':''));b.type='button';b.dataset.id=id;b.dataset.uid=f.uid;b.setAttribute('aria-pressed',String(id===room));
  var fl=el('span','fl');fl.appendChild(el('span','fdot'));
  var ft=el('span','ft');ft.appendChild(el('span','fname',f.name));
  var sub=statusText(f.uid);if(sub)ft.appendChild(el('span','fsub',sub));
  fl.appendChild(ft);b.appendChild(fl);
  b.addEventListener('click',function(){openRoom(id)});
  l.appendChild(b);
 });
 $('nofriends').hidden=arr.length>0;
 queueUnread();
}
var friendsQueued=null;
function queueFriends(){
 if(friendsQueued)return;
 friendsQueued=setTimeout(function(){
  friendsQueued=null;buildFriendList();
  if(room&&isDM(room)&&dmMine(room)){var d=dmDesc(room);if(d)$('rdesc').textContent=d.desc}
 },200);
}
function watchPres(f){
 if(!rt||presOff[f])return;
 presOff[f]=rt.m.onValue(rt.m.ref(rt.db,'presence/'+f),function(s){PRES[f]=s.val();queueFriends()},function(){});
}
function unwatchPres(f){if(presOff[f]){try{presOff[f]()}catch(e){}delete presOff[f]}delete PRES[f]}
async function startPresence(){
 if(!DB_URL||rt||!me)return;
 try{
  var m=await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js');
  var rdb=m.getDatabase(app,DB_URL);
  try{m.goOnline(rdb)}catch(e){}
  var mine=m.ref(rdb,'presence/'+me.u.uid);
  var r={m:m,db:rdb,mine:mine,connOff:null,idle:null,off:false};
  r.connOff=m.onValue(m.ref(rdb,'.info/connected'),function(s){
   if(s.val()!==true)return;
   m.onDisconnect(mine).set({online:false,last:m.serverTimestamp()}).then(function(){return m.set(mine,{online:true,last:m.serverTimestamp()})}).catch(function(){});
  });
  rt=r;
  Object.keys(FRIENDS).forEach(watchPres);
  buildFriendList();
 }catch(e){rt=null}
}
/* a tab left in the background for 10 minutes lets go of its connection (the free plan has a limit) */
document.addEventListener('visibilitychange',function(){
 if(!rt)return;
 if(document.visibilityState==='hidden'){
  rt.idle=setTimeout(function(){
   if(!rt)return;rt.off=true;
   rt.m.set(rt.mine,{online:false,last:rt.m.serverTimestamp()}).catch(function(){}).then(function(){if(rt&&rt.off)try{rt.m.goOffline(rt.db)}catch(e){}});
  },600000);
 }else{
  if(rt.idle){clearTimeout(rt.idle);rt.idle=null}
  if(rt.off){rt.off=false;try{rt.m.goOnline(rt.db)}catch(e){}}
 }
});
function stopPresence(){
 Object.keys(presOff).forEach(unwatchPres);PRES={};
 var r=rt;rt=null;if(!r)return;
 try{if(r.connOff)r.connOff();if(r.idle)clearTimeout(r.idle)}catch(e){}
 r.m.set(r.mine,{online:false,last:r.m.serverTimestamp()}).catch(function(){}).then(function(){try{r.m.goOffline(r.db)}catch(e){}});
}
function watchFriends(){
 if(unsubF){unsubF();unsubF=null}
 friendsFirst=new Promise(function(res){
  var first=true;
  function done(){if(first){first=false;res()}}
  unsubF=onSnapshot(collection(db,'users',me.u.uid,'friends'),async function(s){
   var seen={};
   await Promise.all(s.docs.map(async function(d){
    seen[d.id]=1;
    if(FRIENDS[d.id])return;
    FRIENDS[d.id]={uid:d.id,name:'Friend'};
    var p=await profile(d.id);if(p&&FRIENDS[d.id])FRIENDS[d.id].name=String(p.name||'Friend');
    watchPres(d.id);
   }));
   Object.keys(FRIENDS).forEach(function(k){
    if(seen[k])return;
    delete FRIENDS[k];unwatchPres(k);
    if(room==='d:'+pairOf(me.u.uid,k)){toast('You are no longer friends with that member.');openRoom('general')}
   });
   buildFriendList();done();
  },done);
 });
}
function paintReqBadge(){
 var b=$('addfriend'),n=Object.keys(REQS).length,old=b.querySelector('.ubadge');
 if(n>0){if(!old){old=el('span','ubadge','');b.appendChild(old)}old.textContent=String(n);old.setAttribute('aria-label',n+' friend requests')}
 else if(old)old.remove();
}
function watchRequests(){
 if(unsubR){unsubR();unsubR=null}
 unsubR=onSnapshot(collection(db,'users',me.u.uid,'requests'),function(s){
  REQS={};
  s.docs.forEach(function(d){var x=d.data({serverTimestamps:'estimate'});REQS[d.id]={uid:d.id,name:String(x.name||'Player'),avatar:x.avatar}});
  paintReqBadge();if(reqRefresh)reqRefresh();
 },function(){});
}
function stopFriends(){
 if(unsubF){unsubF();unsubF=null}if(unsubR){unsubR();unsubR=null}
 FRIENDS={};REQS={};ALLD={};dmReady={};myCode=null;friendsFirst=null;reqRefresh=null;
 stopPresence();
 if($('friendlist'))$('friendlist').innerHTML='';
 if($('addfriend'))paintReqBadge();
}
var myCode=null,reqRefresh=null;
async function ensureFriendCode(){
 if(myCode)return myCode;
 var ref=doc(db,'users',me.u.uid,'meta','friendcode');
 var sn=await getDoc(ref);
 if(sn.exists()){myCode=String(sn.data().code||'');return myCode}
 var AL='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
 for(var i=0;i<4;i++){
  var a=new Uint8Array(8),c='';crypto.getRandomValues(a);
  for(var j=0;j<8;j++)c+=AL.charAt(a[j]%AL.length);
  try{var b=writeBatch(db);b.set(doc(db,'friendCodes',c),{uid:me.u.uid});b.set(ref,{code:c});await b.commit();myCode=c;return c}catch(e){}
 }
 throw new Error('code');
}
async function acceptReq(fid){
 var b=writeBatch(db),u=me.u.uid;
 b.set(doc(db,'users',u,'friends',fid),{since:serverTimestamp()});
 b.set(doc(db,'users',fid,'friends',u),{since:serverTimestamp()});
 b.delete(doc(db,'users',u,'requests',fid));
 b.delete(doc(db,'users',fid,'requests',u));
 await b.commit();
}
async function sendRequest(raw){
 var code=String(raw||'').toUpperCase().replace(/[^A-Z2-9]/g,'');
 if(code.length!==8)return 'A friend code has 8 letters and numbers.';
 try{
  var cd=await getDoc(doc(db,'friendCodes',code));
  if(!cd.exists())return 'No member has that code. Check it and try again.';
  var tid=cd.data().uid;
  if(tid===me.u.uid)return 'That is your own code. Send it to a friend instead.';
  if(FRIENDS[tid])return 'You are already friends.';
  if(REQS[tid]){await acceptReq(tid);return 'They had already asked you, so you are now friends.'}
  var ex=await getDoc(doc(db,'users',tid,'requests',me.u.uid));
  if(ex.exists())return 'You already sent that member a request. Wait for them to accept.';
  await setDoc(doc(db,'users',tid,'requests',me.u.uid),{name:me.p.name,avatar:me.p.avatar,createdAt:serverTimestamp()});
  var p=await profile(tid);
  return 'Request sent to '+((p&&p.name)||'that member')+'. You will see them in your list when they accept.';
 }catch(e){return 'Could not send the request. Check your connection and that the latest rules are published.'}
}
function addFriendModal(){
 var close=modal(function(box,close){
  box.appendChild(el('div','eyebrow','Friends'));
  var h=el('div','disp','Add a friend');h.style.fontSize='36px';h.style.lineHeight='1';box.appendChild(h);
  box.appendChild(el('div','note','Send your code to a friend. When they type it here, you get a request and can accept it.'));
  box.appendChild(el('div','eyebrow','My friend code'));
  var big=el('div','bigcode','...');box.appendChild(big);
  var hid=el('input','sr');hid.type='text';hid.setAttribute('aria-hidden','true');hid.tabIndex=-1;box.appendChild(hid);
  var cp=el('button','btn btn-ghost','Copy my code');cp.type='button';cp.disabled=true;box.appendChild(cp);
  ensureFriendCode().then(function(c){big.textContent=c;hid.value=c;cp.disabled=false;cp.addEventListener('click',function(){copyText(c,hid,'Code')})})
   .catch(function(){big.textContent='Not ready';box.appendChild(el('div','note','Could not make your code. Check that the latest database rules are published.'))});
  box.appendChild(el('div','eyebrow','Type a friend\'s code'));
  var row=el('div','codebox');
  var inp=el('input');inp.type='text';inp.id='fcode';inp.maxLength=9;inp.placeholder='ABCD2345';inp.autocomplete='off';inp.setAttribute('autocapitalize','characters');
  var go=el('button','btn','Send request');go.type='button';row.appendChild(inp);row.appendChild(go);box.appendChild(row);
  var msg=el('div','note','');msg.setAttribute('aria-live','polite');box.appendChild(msg);
  async function send_(){
   go.disabled=true;msg.textContent='Sending...';
   msg.textContent=await sendRequest(inp.value);go.disabled=false;
   if(/^Request sent|^They had|^You are now/.test(msg.textContent))inp.value='';
  }
  go.addEventListener('click',send_);
  inp.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();send_()}});
  var rh=el('div','eyebrow','Friend requests');box.appendChild(rh);
  var rl=el('div','');box.appendChild(rl);
  function paintReqs(){
   rl.innerHTML='';
   var ids=Object.keys(REQS);
   if(!ids.length){rl.appendChild(el('div','note','No requests right now.'));return}
   ids.forEach(function(id){
    var r=REQS[id],row=el('div','reqrow');
    var av=el('span','av');paintAvatar(av,{name:r.name,avatar:r.avatar==='img'?'av:0':r.avatar},34);
    if(r.avatar==='img')profile(id).then(function(p){if(p&&p.avatar==='img')paintAvatar(av,p,34)});
    row.appendChild(av);row.appendChild(el('span','rn',r.name));
    var ok=el('button','btn','Accept');ok.type='button';ok.style.minHeight='38px';ok.style.padding='0 14px';
    var no=el('button','btn btn-ghost','Decline');no.type='button';no.style.minHeight='38px';no.style.padding='0 14px';
    ok.addEventListener('click',async function(){ok.disabled=no.disabled=true;try{await acceptReq(id);toast('You and '+r.name+' are now friends.')}catch(e){ok.disabled=no.disabled=false;toast('Could not accept. Try again.')}});
    no.addEventListener('click',function(){ok.disabled=no.disabled=true;deleteDoc(doc(db,'users',me.u.uid,'requests',id)).catch(function(){toast('Could not decline. Try again.')})});
    row.appendChild(ok);row.appendChild(no);rl.appendChild(row);
   });
  }
  paintReqs();reqRefresh=paintReqs;
  var done=el('button','btn btn-ghost','Close');done.type='button';done.addEventListener('click',close);box.appendChild(done);
  setTimeout(function(){inp.focus()},50);
 });
 var t=setInterval(function(){if(!document.querySelector('.modalback')){clearInterval(t);reqRefresh=null}},800);
 return close;
}
function friendInfo(r){
 var o=dmOther(r);if(!o||!FRIENDS[o])return;
 var f=FRIENDS[o];
 modal(function(box,close){
  box.appendChild(el('div','eyebrow','Friend'));
  var h=el('div','disp',f.name);h.style.fontSize='36px';h.style.lineHeight='1';box.appendChild(h);
  var st=statusText(o);if(st)box.appendChild(el('div','note',st));
  box.appendChild(el('div','note','Only you two can read this chat. Messages are deleted after 30 days.'));
  var un=el('button','btn btn-dim','Remove friend');un.type='button';box.appendChild(un);
  twoStep(un,'Remove friend','Sure? Remove them',async function(){
   try{
    var b=writeBatch(db);
    b.delete(doc(db,'users',me.u.uid,'friends',o));b.delete(doc(db,'users',o,'friends',me.u.uid));
    await b.commit();close();toast('You are no longer friends with '+f.name+'.');
   }catch(e){toast('Could not remove this friend. Try again.')}
  });
  var done=el('button','btn btn-ghost','Close');done.type='button';done.addEventListener('click',close);box.appendChild(done);
 });
}
async function ensureDm(r){
 if(!dmMine(r)||dmReady[r])return;
 dmReady[r]=1;
 var pair=r.slice(2);
 try{
  var sn=await getDoc(doc(db,'dms',pair));
  if(!sn.exists())await setDoc(doc(db,'dms',pair),{uids:pair.split('_'),createdAt:serverTimestamp()});
 }catch(e){}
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

/* ---------- who is in a call, live, under every group in the list ---------- */
var CALLS={},CALLW={},CALLINIT={},CALL_STALE=360000,callPaintT=null,callTick=null,callHideT=null,callPaused=false;
function liveSlots(callId){
 var a=CALLS[callId];if(!a)return [];
 var now=Date.now();
 return a.filter(function(x){return !x.beat||now-x.beat<CALL_STALE});
}
function roomOfCall(c){
 var p=c.split('~');
 if(p[0]==='g')return p[1];
 if(p[0]==='c')return 'c:'+p[1]+':'+p[2];
 if(p[0]==='d')return 'd:'+p[1];
 return null;
}
function callRoomIds(){
 var ids=[],seen={};
 function add(id){if(seen[id])return;seen[id]=1;if(callIdOf(id))ids.push(id)}
 function addC(cid){sortedChans(cid).forEach(function(ch){add('c:'+cid+':'+ch.n)})}
 if(view!=='home')addC(view);
 Object.keys(GROUPS).forEach(add);
 Object.keys(FRIENDS).forEach(function(f){add('d:'+pairOf(me.u.uid,f))});
 Object.keys(COMMS).forEach(addC);
 if(isAdmin){Object.keys(ALLG).forEach(add);Object.keys(ALLC).forEach(addC)}
 return ids;
}
/* at most 40 calls are watched live (the free database allowance is small) */
function syncCallWatchers(){
 if(!me||!configured||callPaused)return;
 var want={};
 callRoomIds().slice(0,40).forEach(function(id){want[callIdOf(id)]=id});
 Object.keys(CALLW).forEach(function(c){if(!want[c]){try{CALLW[c].off()}catch(e){}delete CALLW[c];delete CALLS[c];delete CALLINIT[c]}});
 Object.keys(want).forEach(function(cid){
  if(CALLW[cid])return;
  var w={off:function(){}};
  try{
   w.off=onSnapshot(collection(db,'calls',cid,'slots'),function(sn){
    var arr=sn.docs.map(function(d){
     var x=d.data({serverTimestamps:'estimate'});
     return {uid:String(x.uid||d.id),name:String(x.name||'Member'),avatar:String(x.avatar||'av:0'),beat:ms(x.beat),at:ms(x.joinedAt),sharing:!!x.sharing};
    });
    var before=liveSlots(cid).length;
    CALLS[cid]=arr;
    var now=liveSlots(cid);
    if(CALLINIT[cid]&&before===0&&now.length>0)callStarted(cid,now);
    if(!now.length)dropAlert(cid);
    CALLINIT[cid]=true;
    queueCallPaint();
   },function(){});
  }catch(e){}
  CALLW[cid]=w;
 });
}
function stopCallWatchers(){
 Object.keys(CALLW).forEach(function(c){try{CALLW[c].off()}catch(e){}});
 CALLW={};CALLS={};CALLINIT={};
 var b=$('calltoasts');if(b)b.textContent='';
 queueCallPaint();
}
function queueCallPaint(){if(callPaintT)return;callPaintT=setTimeout(function(){callPaintT=null;paintCalls();paintRail()},150)}
function elapsed(list){
 var t=0;list.forEach(function(x){if(x.at&&(!t||x.at<t))t=x.at});
 if(!t)return '';
 var m=Math.floor((Date.now()-t)/60000);
 if(m<1)return 'just now';
 if(m<60)return m+' min';
 return Math.floor(m/60)+'h '+(m%60)+'m';
}
function paintCalls(){
 document.querySelectorAll('.roombtn[data-id]').forEach(function(b){
  var id=b.dataset.id,c=callIdOf(id),list=c?liveSlots(c):[];
  var tag=b.querySelector('.livetag'),nx=b.nextElementSibling,who=nx&&nx.classList&&nx.classList.contains('rcallers')?nx:null;
  if(!list.length){if(tag)tag.remove();if(who)who.remove();b.classList.remove('hascall');return}
  b.classList.add('hascall');
  if(!tag){tag=el('span','livetag');b.insertBefore(tag,b.querySelector('.ubadge'))}
  tag.textContent='LIVE '+list.length+'/20';
  tag.title=elapsed(list)==='just now'?'Call just started':'In a call'+(elapsed(list)?' for '+elapsed(list):'');
  var sig=list.map(function(x){return x.uid+(x.sharing?'s':'')}).join(',')+'|'+elapsed(list);
  if(who&&who.dataset.sig===sig)return;
  if(who)who.remove();
  who=el('div','rcallers');who.dataset.sig=sig;
  var tm=elapsed(list);
  if(tm)who.appendChild(el('div','rctime',tm==='just now'?'Call just started':'In call for '+tm));
  list.slice().sort(function(a,b){return (a.at||0)-(b.at||0)}).slice(0,6).forEach(function(x){
   var r=el('div','rcaller'),av=el('span','av');
   paintAvatar(av,{name:x.name,avatar:x.avatar==='img'?'av:0':x.avatar},22);
   if(x.avatar==='img')profile(x.uid).then(function(p){if(p&&p.avatar==='img')paintAvatar(av,p,22)});
   r.appendChild(av);r.appendChild(el('span','rcname',x.name));
   if(x.sharing)r.appendChild(el('span','rcsh','screen'));
   who.appendChild(r);
  });
  if(list.length>6)who.appendChild(el('div','rcmore','+ '+(list.length-6)+' more'));
  b.parentNode.insertBefore(who,b.nextSibling);
 });
}
function roomTitle(rid){
 var g=grp(rid);if(g)return g.name;
 var ci=chanInfo(rid);if(ci)return '# '+ci.name+' ('+cname(ci.cid)+')';
 return 'a chat';
}
function dropAlert(cid){var b=$('calltoasts');if(!b)return;var o=b.querySelector('[data-call="'+cid+'"]');if(o)o.remove()}
function callStarted(cid,list){
 if(!me)return;
 if(list.some(function(x){return x.uid===me.u.uid}))return;
 var rid=roomOfCall(cid);if(!rid||rid===room)return;
 var first=list.slice().sort(function(a,b){return (a.at||0)-(b.at||0)})[0];
 var box=$('calltoasts');if(!box)return;
 dropAlert(cid);
 var a=el('div','calert');a.dataset.call=cid;
 a.appendChild(el('span','livedot'));
 var t=el('span','catext');t.appendChild(el('b','',first.name));
 t.appendChild(document.createTextNode(isDM(rid)?' started a call with you':' started a call in '));
 if(!isDM(rid))t.appendChild(el('b','',roomTitle(rid)));
 a.appendChild(t);
 var go=el('button','btn','Open');go.type='button';go.addEventListener('click',function(){a.remove();openRoom(rid)});a.appendChild(go);
 var x=el('button','mini','Close');x.type='button';x.addEventListener('click',function(){a.remove()});a.appendChild(x);
 box.appendChild(a);while(box.children.length>3)box.firstChild.remove();
 setTimeout(function(){if(a.parentNode)a.remove()},30000);
}
function startCallLive(){
 if(callTick)return;
 callTick=setInterval(function(){if(document.visibilityState==='visible')paintCalls()},30000);
 /* a tab left in the background for 5 minutes stops listening, to save the free daily allowance */
 document.addEventListener('visibilitychange',function(){
  if(document.visibilityState==='hidden'){clearTimeout(callHideT);callHideT=setTimeout(function(){callHideT=null;callPaused=true;stopCallWatchers()},300000)}
  else{clearTimeout(callHideT);callHideT=null;if(callPaused){callPaused=false;if(me)syncCallWatchers()}}
 });
}

/* ---------- start ---------- */
if(!configured){show('gate');$('gatemsg').textContent='Sign-in is not set up yet. Add your Firebase keys in firebase-config.js.'}
else{
 initCalls({openRoom:function(id){openRoom(id)}});
 wireHeader(async function(u,p){
  if(unsub){unsub();unsub=null}
  if(!u||!p){callUser(null,null,false);me=null;started=false;if(unsubG){unsubG();unsubG=null}GROUPS={};Object.keys(GWATCH).forEach(function(k){try{GWATCH[k]()}catch(e){}});GWATCH={};GN={};musClose();stopOwnerFeeds();stopCommunities();stopFriends();stopWatchers();stopCallWatchers();UNREAD={};countedAt={};show('gate');return}
  me={u:u,p:p};
  try{var bn=await getDoc(doc(db,'bans',u.uid));if(bn.exists()){show('blocked');return}}catch(e){}
  try{var ad=await getDoc(doc(db,'admins',u.uid));isAdmin=ad.exists()}catch(e){isAdmin=false}
  callUser(u,p,isAdmin);
  try{var st=await getDoc(doc(db,'chatState',u.uid));cs=st.exists()?st.data():null}catch(e){cs=null}
  try{me.w=await ensureWallet(u.uid)}catch(e){me.w=null}
  if(isAdmin){
   $('rrole').hidden=false;
   var dd=document.querySelector('.udrop');
   if(dd&&!dd.querySelector('.ownerlink')){var a=el('a','ownerlink','Owner panel');a.href='owner.html';dd.insertBefore(a,dd.firstChild)}
  }
  show('app');
  if(!$('roomlist').children.length){buildRooms();wireComposer();
   $('msgs').addEventListener('scroll',function(){var m=$('msgs');pinned=m.scrollHeight-m.scrollTop-m.clientHeight<80});
   $('newgroup').addEventListener('click',newGroup);
   $('botsbtn').addEventListener('click',openBots);
   $('ginfo').addEventListener('click',function(){if(isDM(room)){friendInfo(room)}else if(isChan(room)){communityInfo(room.split(':')[1],false)}else groupInfo(false)});
   $('newcomm').addEventListener('click',newCommunity);
   $('addfriend').addEventListener('click',addFriendModal);
   $('railhome').addEventListener('click',openHome);
   $('pcinfo').addEventListener('click',function(){if(view!=='home')communityInfo(view,false)});
   $('pcadd').addEventListener('click',function(){if(view!=='home')addGroupTo(view)});
   setInterval(function(){if(me&&document.visibilityState==='visible'&&rt)buildFriendList()},60000)}
  watchMyGroups();watchMyCommunities();watchFriends();watchRequests();startPresence();startUnread();startCallLive();startOwnerFeeds();
  status();
  var want=(location.hash||'').slice(1);if(want.indexOf('g-')===0)want=want.slice(2);if(want.indexOf('d-')===0)want='d:'+want.slice(2);
  var cmatch=/^c-(.+)-(\d+)$/.exec(want);if(cmatch)want='c:'+cmatch[1]+':'+cmatch[2];
  var joined=await handleInvite()||await handleInviteC();
  if(!joined){
   if(isChan(want)&&!chanInfo(want)){
    try{var cc=want.split(':'),mc_=await getDoc(doc(db,'users',u.uid,'mycommunities',cc[1])),ch_=await getDoc(doc(db,'communities',cc[1],'channels',cc[2]));
     if(mc_.exists()&&ch_.exists()){var xc=mc_.data();addFreshC(cc[1],String(xc.name||'Community'),xc.role==='owner'?'owner':'member');CHANS[cc[1]]=CHANS[cc[1]]||{};CHANS[cc[1]][cc[2]]={n:+cc[2],name:String(ch_.data().name||'Group')};watchChannels(cc[1]);buildCommList()}}catch(e){}
   }else if(isDM(want)){
    try{await Promise.race([friendsFirst,new Promise(function(r){setTimeout(r,3000)})])}catch(e){}
   }else if(want&&!isOfficial(want)&&!isChan(want)&&!grp(want)){
    /* a group link from a bookmark: wait for my group list to arrive */
    try{var mm=await getDoc(doc(db,'users',u.uid,'mygroups',want));if(mm.exists()){var x=mm.data();addFresh(want,String(x.name||'Group'),x.role==='owner'?'owner':'member')}}catch(e){}
   }
   openRoom(want);
  }
 });
}
