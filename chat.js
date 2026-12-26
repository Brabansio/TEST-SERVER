import {configured,auth,db,wireHeader,paintAvatar,toast,doc,getDoc,setDoc,deleteDoc,collection,query,where,orderBy,limit,onSnapshot,getDocs,writeBatch,Timestamp,serverTimestamp} from './core.js';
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
  'Pick a room or group on the left, type below and press Enter.',
  'Tap + New group to make a private group for your friends. Nobody can find it or read it unless they join with your invite link.',
  'In a group, tap Group info to copy the invite link. Anyone with the link can join, so only send it to friends. The owner can reset the link and remove people.',
  'Your name and picture come from My account (top right menu).',
  'Delete your own message with the Delete button next to it.',
  'Messages are kept for 30 days, then they disappear.',
  'Commands: !help shows this list. !rules shows the rules. !tour starts the guided tour.',
  'The Security Bot mutes anyone who floods the chat. Each repeat mute is longer.',
  'Coming soon: friends, communities, voice calls with screen share and game bots.'
 ]
};
fetch('site-settings.json').then(function(r){return r.json()}).then(function(s){
 if(Array.isArray(s.rules)&&s.rules.length)CFG.rules=s.rules.map(String);
 if(Array.isArray(s.help)&&s.help.length)CFG.help=s.help.map(String);
}).catch(function(){});

var cs=null,me=null,isAdmin=false,room=null,unsub=null,liveLimit=30,live=[],bots={},lastSend=0,swept={},profs={},pinned=true,started=false;
var GROUPS={},ALLG={},unsubG=null;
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
function isOfficial(id){return ROOMS.some(function(x){return x.id===id})}
function grp(id){return GROUPS[id]||ALLG[id]||null}
function openRoom(id){
 var r=ROOMS.filter(function(x){return x.id===id})[0],g=null;
 if(!r){g=grp(id);if(g)r={id:g.id,name:g.name,desc:g.role==='owner'?'Private group. You are the owner.':g.role==='member'?'Private group. Only members can read and write here.':'Private group (owner view). You are not a member.'}}
 if(!r)r=ROOMS[0];
 if(unsub){unsub();unsub=null}
 room=r.id;liveLimit=30;live=[];pinned=true;
 try{history.replaceState(null,'',location.pathname+location.search.replace(/[?&]join=[^&]*/,'').replace(/^&/,'?')+'#'+(isOfficial(room)?room:'g-'+room))}catch(e){}
 $('rname').textContent=r.name;$('rdesc').textContent=r.desc;
 $('ginfo').hidden=isOfficial(room);
 document.querySelectorAll('.roombtn').forEach(function(b){var on=b.dataset.id===room;b.setAttribute('aria-pressed',String(on));if(on&&b.scrollIntoView)try{b.scrollIntoView({block:'nearest',inline:'center'})}catch(e){}});
 if(!started){started=true;if(!sessionStorage.getItem('bg-welcomed')){try{sessionStorage.setItem('bg-welcomed','1')}catch(e){}botSay('Help Bot','H','Welcome, '+me.p.name+'! Type !help to learn how the chat works, !rules to read the rules or !tour for a guided tour.')}}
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
  if(mineMsg||isAdmin||amOwnerHere()){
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


/* ---------- private groups ---------- */
var ALPHA='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
function randCode(n){var a=new Uint8Array(n),o='';crypto.getRandomValues(a);for(var i=0;i<n;i++)o+=ALPHA.charAt(a[i]%62);return o}
function groupLink(gid,code){return location.href.split('#')[0].split('?')[0]+'?join='+gid+'~'+code}
function addFresh(gid,name,role){GROUPS[gid]={id:gid,name:name,role:role,at:Date.now(),fresh:true};setTimeout(function(){if(GROUPS[gid])GROUPS[gid].fresh=false},6000)}
function amOwnerHere(){var g=grp(room);return !!g&&g.role==='owner'}
function canManage(){return isAdmin||amOwnerHere()}

function buildGroupList(){
 var l=$('grouplist');l.innerHTML='';
 var arr=Object.keys(GROUPS).map(function(k){return GROUPS[k]}).sort(function(a,b){return (b.at||0)-(a.at||0)});
 arr.forEach(function(g){
  var b=el('button','roombtn',g.name);b.type='button';b.dataset.id=g.id;b.setAttribute('aria-pressed',String(g.id===room));
  b.addEventListener('click',function(){openRoom(g.id)});l.appendChild(b);
 });
 $('nogroups').hidden=arr.length>0;
}
function watchMyGroups(){
 if(unsubG){unsubG();unsubG=null}
 unsubG=onSnapshot(query(collection(db,'users',me.u.uid,'mygroups')),function(s){
  var seen={};
  s.docs.forEach(function(d){var x=d.data({serverTimestamps:'estimate'});seen[d.id]=1;GROUPS[d.id]={id:d.id,name:String(x.name||'Group'),role:x.role==='owner'?'owner':'member',at:x.joinedAt&&x.joinedAt.toMillis?x.joinedAt.toMillis():Date.now()}});
  Object.keys(GROUPS).forEach(function(k){if(!seen[k]&&!GROUPS[k].fresh)delete GROUPS[k]});
  buildGroupList();
 },function(){});
}
/* the group is gone, or I was removed from it */
async function checkGone(gid){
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
 function onKey(e){if(e.key==='Escape'){e.preventDefault();close()}}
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
function copyText(t,input){
 function fallback(){input.focus();input.select();try{document.execCommand('copy');toast('Link copied.')}catch(e){toast('Press Ctrl+C to copy the link.')}}
 if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t).then(function(){toast('Link copied.')},fallback);else fallback();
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
 var l=$('adminlist');l.innerHTML='';
 Object.keys(ALLG).map(function(k){return ALLG[k]}).sort(function(a,b){return a.name.localeCompare(b.name)}).forEach(function(g){
  if(GROUPS[g.id])return;
  var b=el('button','roombtn',g.name);b.type='button';b.dataset.id=g.id;b.setAttribute('aria-pressed',String(g.id===room));
  b.addEventListener('click',function(){openRoom(g.id)});l.appendChild(b);
 });
 if(!l.children.length&&$('allgroups').dataset.loaded)l.appendChild(el('div','note','No other groups yet.'));
}
async function loadAllGroups(){
 var btn=$('allgroups');btn.disabled=true;
 try{
  var sn=await getDocs(query(collection(db,'groups'),limit(100)));
  sn.docs.forEach(function(d){var x=d.data();if(x.kind==='group')ALLG[d.id]={id:d.id,name:String(x.name||'Group'),role:'admin'}});
  btn.dataset.loaded='1';buildAllGroups();btn.textContent='Refresh all groups';
 }catch(e){toast('Could not load the group list.')}
 btn.disabled=false;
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

/* ---------- sending ---------- */
function command(t){
 var c=t.split(/\s+/)[0].toLowerCase();
 if(c==='!help'){botSay('Help Bot','H',CFG.help)}
 else if(c==='!rules'||c==='!terms'){botSay('Rules Bot','R',CFG.rules.map(function(x,i){return (i+1)+'. '+x}))}
 else if(c==='!tour'){if(window.BGTour){window.BGTour.start();return}botSay('Help Bot','H','The tour is not available on this page.')}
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
  if(!u||!p){me=null;started=false;if(unsubG){unsubG();unsubG=null}GROUPS={};ALLG={};show('gate');return}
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
   $('msgs').addEventListener('scroll',function(){var m=$('msgs');pinned=m.scrollHeight-m.scrollTop-m.clientHeight<80});
   $('newgroup').addEventListener('click',newGroup);
   $('ginfo').addEventListener('click',function(){groupInfo(false)});
   $('allgroups').addEventListener('click',loadAllGroups)}
  $('allgroups').hidden=!isAdmin;
  watchMyGroups();
  status();
  var want=(location.hash||'').slice(1);if(want.indexOf('g-')===0)want=want.slice(2);
  var joined=await handleInvite();
  if(!joined){
   if(want&&!isOfficial(want)&&!grp(want)){
    /* a group link from a bookmark: wait for my group list to arrive */
    try{var mm=await getDoc(doc(db,'users',u.uid,'mygroups',want));if(mm.exists()){var x=mm.data();addFresh(want,String(x.name||'Group'),x.role==='owner'?'owner':'member')}}catch(e){}
   }
   openRoom(want);
  }
 });
}
