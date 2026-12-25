import {configured,db,wireHeader,paintAvatar,toast,doc,getDoc,setDoc,deleteDoc,collection,query,orderBy,limit,onSnapshot,getDocs,writeBatch,serverTimestamp} from './core.js';
var $=function(i){return document.getElementById(i)};
function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
var me=null,unsub=null,first=true,alerts=false,bans={};
var ROOMS=[['general','# general'],['squad-finder','# squad-finder'],['clips','# clips']];

function when(ts){
 if(!ts||!ts.toMillis)return '';
 var d=new Date(ts.toMillis());
 return d.toLocaleDateString([],{day:'numeric',month:'short'})+' '+d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
}
function label(e){
 if(e.type==='join')return 'New member: '+e.name;
 if(e.type==='ban')return 'Blocked: '+e.name;
 if(e.type==='unban')return 'Unblocked: '+e.name;
 return e.type+': '+(e.name||'');
}
function drawFeed(docs){
 var f=$('feed');f.innerHTML='';
 if(!docs.length){f.appendChild(el('div','empty','Nothing yet. New members and blocks will appear here.'));return}
 docs.forEach(function(d){
  var e=d.data({serverTimestamps:'estimate'});
  var r=el('div','frow '+(e.type==='ban'?'bad':e.type==='join'?'good':''));
  r.appendChild(el('span','fdot'));
  r.appendChild(el('span','ftext',label(e)));
  r.appendChild(el('time','',when(e.at)));
  f.appendChild(r);
 });
}
function startFeed(){
 if(unsub)unsub();first=true;
 unsub=onSnapshot(query(collection(db,'events'),orderBy('at','desc'),limit(50)),function(s){
  drawFeed(s.docs);
  if(!first&&alerts){
   s.docChanges().forEach(function(c){
    if(c.type!=='added'||c.doc.metadata.hasPendingWrites)return;
    try{new Notification('Brilliant Gaming',{body:label(c.doc.data())})}catch(e){}
   });
  }
  first=false;
 },function(){$('feed').innerHTML='';$('feed').appendChild(el('div','empty','Could not load the feed. Publish the new database rules first.'))});
}
async function loadMembers(){
 var box=$('members');box.innerHTML='';box.appendChild(el('div','empty','Loading...'));
 try{
  var bs=await getDocs(collection(db,'bans'));bans={};bs.forEach(function(d){bans[d.id]=true});
  var us=await getDocs(query(collection(db,'users'),orderBy('createdAt','desc'),limit(50)));
  box.innerHTML='';
  if(us.empty){box.appendChild(el('div','empty','No members yet.'));return}
  us.forEach(function(d){
   var p=d.data(),uid=d.id,r=el('div','frow'),av=el('span','av');paintAvatar(av,p,32);
   r.appendChild(av);r.appendChild(el('span','ftext',p.name+(bans[uid]?'  (blocked)':'')));
   if(uid!==me.uid){
    var b=el('button','mini '+(bans[uid]?'':'danger'),bans[uid]?'Unblock':'Block');b.type='button';
    b.addEventListener('click',function(){
     if(!b.dataset.sure){b.dataset.sure='1';b.textContent='Sure?';setTimeout(function(){b.dataset.sure='';b.textContent=bans[uid]?'Unblock':'Block'},4000);return}
     setBlock(uid,p.name,!bans[uid]);
    });
    r.appendChild(b);
   }else r.appendChild(el('span','chip','You'));
   box.appendChild(r);
  });
 }catch(e){box.innerHTML='';box.appendChild(el('div','empty','Could not load members.'))}
}
async function setBlock(uid,name,block){
 try{
  var b=writeBatch(db);
  if(block)b.set(doc(db,'bans',uid),{by:me.uid,name:name,at:serverTimestamp()});
  else b.delete(doc(db,'bans',uid));
  b.set(doc(collection(db,'events')),{type:block?'ban':'unban',uid:uid,name:name,by:me.uid,at:serverTimestamp()});
  await b.commit();toast(name+(block?' is blocked.':' is unblocked.'));loadMembers();
 }catch(e){toast('That did not work. Check the owner setup.')}
}
async function makeRooms(){
 $('roomsnote').textContent='Working...';
 try{
  for(var i=0;i<ROOMS.length;i++){
   var r=doc(db,'groups',ROOMS[i][0]),s=await getDoc(r);
   if(!s.exists())await setDoc(r,{name:ROOMS[i][1],open:true,official:true,createdAt:serverTimestamp()});
  }
  $('roomsnote').textContent='Done. The three rooms are ready.';
 }catch(e){$('roomsnote').textContent='Failed. Publish the new database rules first, then try again.'}
}

if(!configured){$('gatemsg').textContent='Sign-in is not set up yet.'}
else wireHeader(async function(u,p){
 if(unsub){unsub();unsub=null}
 $('panel').hidden=true;$('gate').hidden=false;
 if(!u){me=null;return}
 var ok=false;try{ok=(await getDoc(doc(db,'admins',u.uid))).exists()}catch(e){}
 if(!ok){$('gatemsg').textContent='This page is for the owner only.';return}
 me=u;$('gate').hidden=true;$('panel').hidden=false;
 startFeed();
 $('mkrooms').onclick=makeRooms;
 $('loadm').onclick=loadMembers;
 $('notif').onclick=async function(){
  if(!('Notification' in window)){toast('This browser cannot show desktop alerts.');return}
  var r=await Notification.requestPermission();
  alerts=r==='granted';
  $('notif').textContent=alerts?'Desktop alerts are on':'Turn on desktop alerts';
  if(!alerts)toast('Alerts were not allowed in the browser.');
 };
});
