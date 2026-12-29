/* Home page: live points card, daily check-in and a preview of the store. */
import {configured,auth,toast} from './core.js';
import {onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {ensureWallet,checkIn,levelOf,canCheckIn,chatToday,loadCatalog,artNode,CHAT_MAX} from './wallet.js';
var $=function(i){return document.getElementById(i)};
var uid=null,wal=null;
function paint(){
  var pts=$('rwPts'),bar=$('rwBar'),lv=$('rwLevel'),btn=$('rwCheck'),note=$('rwCheckNote'),cn=$('rwChatNote');
  if(!pts)return;
  if(!uid||!wal){
    pts.textContent='0';bar.style.width='0%';lv.textContent='Sign in to start earning points.';
    btn.textContent='Sign in';btn.disabled=false;note.textContent='Once a day. Resets at midnight India time.';
    cn.textContent='Per message in #general, #squad-finder and #clips. 20 points a day.';return;
  }
  var L=levelOf(wal.lifetime);
  pts.textContent=String(wal.points);bar.style.width=L.pct+'%';
  lv.textContent=L.next?(L.name+' level. '+L.need+' more points to '+L.next+'.'):(L.name+' level. You reached the top.');
  if(canCheckIn(wal)){btn.textContent='Check in';btn.disabled=false;note.textContent='Once a day. Resets at midnight India time.'}
  else{btn.textContent='Done today';btn.disabled=true;note.textContent='You checked in today. Come back tomorrow.'}
  cn.textContent='Today: '+chatToday(wal)+' of '+CHAT_MAX+' chat points.';
}
async function loadStore(){
  var g=$('storeGrid');if(!g)return;
  try{
    var items=(await loadCatalog(false)).slice(0,6);g.innerHTML='';
    if(!items.length){var e=document.createElement('div');e.className='empty';e.textContent='New stickers, emoji packs and wallpapers are coming soon.';g.appendChild(e);return}
    items.forEach(function(it){
      var a=document.createElement('a');a.className='glass item';a.href='store.html#'+it.id;a.style.textDecoration='none';a.style.color='inherit';
      a.appendChild(artNode(it,'art'));
      var b=document.createElement('b');b.textContent=it.name;a.appendChild(b);
      var p=document.createElement('span');p.className='widget disp price';p.textContent=it.price+' PTS';a.appendChild(p);
      g.appendChild(a);
    });
  }catch(e){g.innerHTML='';var d=document.createElement('div');d.className='empty';d.textContent='The store could not load. Please try again later.';g.appendChild(d)}
}
if(configured){
  loadStore();
  var btn=$('rwCheck');
  if(btn)btn.addEventListener('click',async function(){
    if(!uid){var a=$('authBtn');if(a)a.click();return}
    btn.disabled=true;
    try{wal=await checkIn(uid,wal);toast('Checked in. +10 points.')}
    catch(e){toast('Could not check in. Try again in a moment.');try{wal=await ensureWallet(uid)}catch(x){}}
    paint();
  });
  onAuthStateChanged(auth,async function(u){
    uid=u?u.uid:null;wal=null;paint();
    if(u){try{wal=await ensureWallet(u.uid)}catch(e){wal=null}paint()}
  });
}
