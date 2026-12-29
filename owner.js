import {configured,db,wireHeader,paintAvatar,toast,doc,getDoc,setDoc,deleteDoc,collection,query,where,orderBy,limit,onSnapshot,getDocs,writeBatch,serverTimestamp} from './core.js';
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
 if(e.type==='grant')return 'Gave '+e.amount+' points to '+e.name;
 return e.type+': '+(e.name||'');
}
var evs=[],mutes=[],names={},unsub2=null,loadedAt=Date.now();
function nameOf(uid){
 if(names[uid])return names[uid];
 names[uid]='Member';
 getDoc(doc(db,'users',uid)).then(function(s){if(s.exists()){names[uid]=s.data().name;drawFeed()}}).catch(function(){});
 return names[uid];
}
function dur(sec){return sec<3600?(sec/60)+' min':(sec/3600)+' h'}
function lockSecs(n){return n<=0?0:n===1?60:n===2?300:n===3?900:n===4?3600:n===5?21600:86400}
function drawFeed(){
 var rows=[];
 evs.forEach(function(d){var e=d.data({serverTimestamps:'estimate'});rows.push({ms:e.at.toMillis(),text:label(e),cls:e.type==='ban'?'bad':e.type==='join'?'good':''})});
 mutes.forEach(function(d){var c=d.data();rows.push({ms:c.lockAt.toMillis(),text:'Security Bot muted '+nameOf(d.id)+' for '+dur(lockSecs(c.strikes))+' (offence '+c.strikes+')',cls:'warn'})});
 rows.sort(function(a,b){return b.ms-a.ms});
 var f=$('feed');f.innerHTML='';
 if(!rows.length){f.appendChild(el('div','empty','Nothing yet. New members, mutes and blocks will appear here.'));return}
 rows.slice(0,60).forEach(function(r){
  var row=el('div','frow '+r.cls);
  row.appendChild(el('span','fdot'));
  row.appendChild(el('span','ftext',r.text));
  var d=new Date(r.ms);
  row.appendChild(el('time','',d.toLocaleDateString([],{day:'numeric',month:'short'})+' '+d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})));
  f.appendChild(row);
 });
}
function alertNow(text){if(alerts){try{new Notification('Brilliant Gaming',{body:text})}catch(e){}}}
function startFeed(){
 if(unsub)unsub();if(unsub2)unsub2();first=true;var firstM=true;
 unsub=onSnapshot(query(collection(db,'events'),orderBy('at','desc'),limit(50)),function(s){
  evs=s.docs;drawFeed();
  if(!first){s.docChanges().forEach(function(c){if(c.type==='added'&&!c.doc.metadata.hasPendingWrites)alertNow(label(c.doc.data()))})}
  first=false;
 },function(){$('feed').innerHTML='';$('feed').appendChild(el('div','empty','Could not load the feed. Publish the new database rules first.'))});
 unsub2=onSnapshot(query(collection(db,'chatState'),where('strikes','>=',1),limit(50)),function(s){
  mutes=s.docs;drawFeed();
  if(!firstM){s.docChanges().forEach(function(c){
   if(c.type==='removed')return;var d=c.doc.data();
   if(d.lockAt&&d.lockAt.toMillis()>=loadedAt)alertNow('Security Bot muted '+nameOf(c.doc.id)+' for '+dur(lockSecs(d.strikes)));
  })}
  firstM=false;
 },function(){});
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
   var gp=el('button','mini','Give points');gp.type='button';
   gp.addEventListener('click',function(){
    gp.hidden=true;
    var inp=el('input','');inp.type='number';inp.min='-5000';inp.max='5000';inp.value='50';inp.setAttribute('aria-label','Points to give');inp.style.width='84px';
    var ok=el('button','mini','Give');ok.type='button';var no=el('button','mini','Cancel');no.type='button';
    r.appendChild(inp);r.appendChild(ok);r.appendChild(no);
    no.addEventListener('click',function(){inp.remove();ok.remove();no.remove();gp.hidden=false});
    ok.addEventListener('click',async function(){
     var n=Math.round(+inp.value);
     if(!n||n<-5000||n>5000){toast('Enter a number between -5000 and 5000.');return}
     ok.disabled=true;
     try{await givePoints(uid,p.name,n);toast((n>0?'Gave ':'Took ')+Math.abs(n)+' points '+(n>0?'to ':'from ')+p.name+'.');inp.remove();ok.remove();no.remove();gp.hidden=false}
     catch(e){ok.disabled=false;toast('Could not change points. Publish the latest database rules first.')}
    });
   });
   r.appendChild(gp);
   box.appendChild(r);
  });
 }catch(e){box.innerHTML='';box.appendChild(el('div','empty','Could not load members.'))}
}
async function givePoints(uid,name,n){
 var wr=doc(db,'wallets',uid),sn=await getDoc(wr);
 var w=sn.exists()?sn.data():{points:0,lifetime:0,day:'',dayChat:0,lastCheckin:'',lastBuy:''};
 var pts=Math.max(0,(w.points||0)+n);
 var nw=Object.assign({},w,{points:pts,lifetime:Math.max(pts,(w.lifetime||0)+(n>0?n:0))});
 var b=writeBatch(db);
 b.set(wr,nw);
 b.set(doc(collection(db,'users',uid,'ledger')),{kind:n>0?'grant':'fix',amount:n,note:'From the owner',at:serverTimestamp()});
 b.set(doc(collection(db,'events')),{type:'grant',uid:uid,name:name,amount:n,by:me.uid,at:serverTimestamp()});
 await b.commit();
}
/* ---------- store items ---------- */
var FOLDER={sticker:'stickers',emoji:'emoji',wallpaper:'wallpapers'};
async function loadItems(){
 var box=$('itList');box.innerHTML='';
 try{
  var sn=await getDocs(collection(db,'store')),rows=[];
  sn.forEach(function(d){var x=d.data();rows.push({id:d.id,x:x})});
  rows.sort(function(a,b){return String(a.x.name).localeCompare(String(b.x.name))});
  if(!rows.length){box.appendChild(el('div','empty','No items yet.'));return}
  rows.forEach(function(r){
   var row=el('div','frow'),x=r.x;
   row.appendChild(el('span','ftext',x.name+'  ('+x.type+', '+x.price+' pts)'+(x.active?'':'  hidden')));
   var pr=el('input','');pr.type='number';pr.min='0';pr.max='100000';pr.value=String(x.price);pr.setAttribute('aria-label','Price for '+x.name);pr.style.width='84px';
   var sv=el('button','mini','Set price');sv.type='button';
   sv.addEventListener('click',function(){saveItem(r.id,Object.assign({},x,{price:Math.round(+pr.value)}))});
   var tg=el('button','mini',x.active?'Hide':'Show');tg.type='button';
   tg.addEventListener('click',function(){saveItem(r.id,Object.assign({},x,{active:!x.active}))});
   row.appendChild(pr);row.appendChild(sv);row.appendChild(tg);box.appendChild(row);
  });
 }catch(e){box.appendChild(el('div','empty','Could not load the items.'))}
}
async function saveItem(id,x){
 var n=$('itNote');
 try{
  if(!(x.price>=0&&x.price<=100000))throw new Error('price');
  await setDoc(doc(db,'store',id),{name:x.name,type:x.type,price:x.price,file:x.file,active:x.active,createdAt:x.createdAt||serverTimestamp()});
  n.textContent='Saved.';loadItems();
 }catch(e){n.textContent='Could not save. Check the price and that the latest database rules are published.'}
}
function addItem(){
 var n=$('itNote'),name=$('itName').value.replace(/[<>]/g,'').trim(),type=$('itType').value,file=$('itFile').value.trim(),price=Math.round(+$('itPrice').value);
 if(name.length<2||name.length>40){n.textContent='Give the item a name of 2 to 40 characters.';return}
 if(!/^[a-z0-9-]+[.](png|jpg|jpeg|webp|gif)$/.test(file)){n.textContent='The file name must use lowercase letters, numbers and dashes, and end in .png, .jpg, .jpeg, .webp or .gif.';return}
 if(!(price>=0&&price<=100000)){n.textContent='The price must be from 0 to 100000.';return}
 var id=file.replace(/[.][a-z]+$/,'');
 if(!/^[a-z0-9-]{2,40}$/.test(id)){n.textContent='The file name (without the ending) must be 2 to 40 characters.';return}
 n.textContent='Saving...';
 getDoc(doc(db,'store',id)).then(function(s){
  if(s.exists()){n.textContent='An item with that file name already exists. Use a new file name, or change the old one in the list.';return}
  return saveItem(id,{name:name,type:type,price:price,file:'store/'+FOLDER[type]+'/'+file,active:true}).then(function(){$('itName').value='';$('itFile').value=''});
 }).catch(function(){n.textContent='Could not save.'});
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
 if(unsub2){unsub2();unsub2=null}
 $('panel').hidden=true;$('gate').hidden=false;
 if(!u){me=null;return}
 var ok=false;try{ok=(await getDoc(doc(db,'admins',u.uid))).exists()}catch(e){}
 if(!ok){$('gatemsg').textContent='This page is for the owner only.';return}
 me=u;$('gate').hidden=true;$('panel').hidden=false;
 if(!$('itAdd').dataset.on){$('itAdd').dataset.on='1';$('itAdd').addEventListener('click',addItem)}
 loadItems();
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
