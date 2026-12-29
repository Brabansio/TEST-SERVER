/* Points, levels and the store. Shared by the home page, chat, My account, Store and Owner panel.
   Every number here is only a request. The database rules in firestore.rules decide what is allowed. */
import {db,doc,getDoc,setDoc,collection,getDocs,query,orderBy,limit,writeBatch,serverTimestamp} from './core.js';

export const CHECKIN=10,CHAT_PTS=2,CHAT_MAX=20;
export const LEVELS=[['Rookie',0],['Squad',100],['Veteran',300],['Elite',600],['Legend',1200]];
export const BASE={points:0,lifetime:0,day:'',dayChat:0,lastCheckin:'',lastBuy:''};

export function levelOf(total){
  var i=0;LEVELS.forEach(function(l,k){if(total>=l[1])i=k});
  var nx=LEVELS[i+1];
  return {name:LEVELS[i][0],next:nx?nx[0]:null,need:nx?nx[1]-total:0,
    pct:nx?Math.round((total-LEVELS[i][1])/(nx[1]-LEVELS[i][1])*100):100};
}
/* the daily reset is at midnight India time, the same clock the database rules use */
export function todayIST(){return new Date(Date.now()+19800000).toISOString().slice(0,10)}

function norm(d){
  var o={};Object.keys(d).forEach(function(k){o[k]=d[k]});
  ['points','lifetime','dayChat'].forEach(function(k){o[k]=typeof o[k]==='number'?o[k]:0});
  ['day','lastCheckin','lastBuy'].forEach(function(k){o[k]=typeof o[k]==='string'?o[k]:''});
  return o;
}
export async function loadWallet(uid){
  var s=await getDoc(doc(db,'wallets',uid));
  return s.exists()?norm(s.data()):null;
}
/* members get an empty wallet the first time they need one */
export async function ensureWallet(uid){
  var w=await loadWallet(uid);
  if(w)return w;
  await setDoc(doc(db,'wallets',uid),BASE);
  return Object.assign({},BASE);
}
export function chatToday(w){return w&&w.day===todayIST()?w.dayChat:0}
export function canCheckIn(w){return !!w&&w.lastCheckin!==todayIST()}

export async function checkIn(uid,w){
  var t=todayIST();
  if(w.lastCheckin===t)throw new Error('already');
  var n=Object.assign({},w,{lastCheckin:t,points:w.points+CHECKIN,lifetime:w.lifetime+CHECKIN});
  var b=writeBatch(db);
  b.set(doc(db,'wallets',uid),n);
  b.set(doc(db,'users',uid,'ledger','checkin-'+t),{kind:'checkin',amount:CHECKIN,at:serverTimestamp()});
  await b.commit();
  return n;
}
export async function buyItem(uid,w,item){
  if(w.points<item.price)throw new Error('poor');
  var n=Object.assign({},w,{points:w.points-item.price,lastBuy:item.id});
  var b=writeBatch(db);
  b.set(doc(db,'wallets',uid),n);
  b.set(doc(db,'users',uid,'items',item.id),{at:serverTimestamp()});
  b.set(doc(db,'users',uid,'ledger','buy-'+item.id),{kind:'buy',amount:-item.price,item:item.id,at:serverTimestamp()});
  await b.commit();
  return n;
}

export var TYPES={sticker:'Stickers',emoji:'Emoji',wallpaper:'Wallpapers'};
export async function loadCatalog(all){
  var s=await getDocs(collection(db,'store'));
  var out=[];
  s.forEach(function(d){
    var x=d.data();
    if(!all&&x.active!==true)return;
    out.push({id:d.id,name:String(x.name||d.id),type:x.type,price:+x.price||0,file:String(x.file||''),active:x.active===true,at:x.createdAt&&x.createdAt.toMillis?x.createdAt.toMillis():0});
  });
  out.sort(function(a,b){return b.at-a.at||a.name.localeCompare(b.name)});
  return out;
}
export async function loadOwned(uid){
  var s=await getDocs(collection(db,'users',uid,'items')),o={};
  s.forEach(function(d){o[d.id]=1});
  return o;
}
export async function loadHistory(uid){
  var s=await getDocs(query(collection(db,'users',uid,'ledger'),orderBy('at','desc'),limit(20))),out=[];
  s.forEach(function(d){var x=d.data();out.push({kind:String(x.kind||''),amount:+x.amount||0,item:x.item,note:x.note,at:x.at&&x.at.toMillis?x.at.toMillis():0})});
  return out;
}
export function artNode(item,cls){
  var box=document.createElement('div');box.className=cls||'art';
  var img=document.createElement('img');img.loading='lazy';img.alt=item.name;img.src=item.file;
  img.addEventListener('error',function(){img.remove();var h=document.createElement('div');h.className='hex disp';h.textContent=(item.name||'?').trim().slice(0,2).toUpperCase();box.appendChild(h)});
  box.appendChild(img);return box;
}
export function fmtWhen(ms){return ms?new Date(ms).toLocaleDateString([],{day:'numeric',month:'short'}):''}
