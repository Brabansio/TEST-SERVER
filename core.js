import {FIREBASE_CONFIG as C} from './firebase-config.js';
import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {getAuth,GoogleAuthProvider,signInWithPopup,signOut,onAuthStateChanged,deleteUser,reauthenticateWithPopup} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {getFirestore,doc,getDoc,setDoc,updateDoc,deleteDoc,serverTimestamp,collection,query,where,orderBy,limit,onSnapshot,getDocs,writeBatch,Timestamp,getCountFromServer} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

export const configured=!!(C&&C.apiKey&&C.projectId);
export var auth=null,db=null,app=null;
export const DB_URL=(C&&C.databaseURL)||'';
if(configured){app=initializeApp(C);auth=getAuth(app);db=getFirestore(app)}
export {doc,getDoc,setDoc,updateDoc,deleteDoc,deleteUser,reauthenticateWithPopup,GoogleAuthProvider,serverTimestamp,collection,query,where,orderBy,limit,onSnapshot,getDocs,writeBatch,Timestamp,getCountFromServer};

export const AVATARS=[['#e11d2e','#5c0a12'],['#ffd21f','#8a6a00'],['#6a6a76','#26262b'],['#2f5bea','#0b1a5c'],['#1f9d55','#0b3d22'],['#8b3dd9','#2b0b4d']];

export function toast(m){var t=document.createElement('div');t.className='toast glass';t.textContent=m;document.body.appendChild(t);setTimeout(function(){t.remove()},4500)}

export function paintAvatar(el,p,size){
  el.className='av';el.style.width=el.style.height=size+'px';el.style.fontSize=Math.round(size*.46)+'px';el.textContent='';
  var ok=p&&p.avatar==='img'&&typeof p.photo==='string'&&p.photo.indexOf('data:image/jpeg;base64,')===0;
  if(ok){var i=document.createElement('img');i.alt='';i.src=p.photo;el.style.background='#222';el.appendChild(i)}
  else{var n=p&&/^av:[0-5]$/.test(p.avatar||'')?+p.avatar.slice(3):0;var c=AVATARS[n];el.style.background='linear-gradient(135deg,'+c[0]+','+c[1]+')';el.textContent=((p&&p.name)||'?').trim().charAt(0).toUpperCase()}
}

export function ageGate(){
  return new Promise(function(res){
    var back=document.createElement('div');back.className='modalback';
    back.innerHTML='<div class="glass modal" role="dialog" aria-modal="true" aria-labelledby="agt"><div class="eyebrow">Before you join</div><div class="disp" id="agt" style="font-size:36px;line-height:1">Sign in with Google</div><label><input type="checkbox" id="agc"><span>I am 18 years old or older.</span></label><div class="note">We keep only your display name and picture. Chats are deleted after 30 days.</div><div class="row2"><button class="btn btn-ghost" id="ago" type="button" style="flex:1">Cancel</button><button class="btn" id="agy" type="button" style="flex:1" disabled>Continue</button></div></div>';
    document.body.appendChild(back);
    var cb=back.querySelector('#agc'),go=back.querySelector('#agy');
    cb.addEventListener('change',function(){go.disabled=!cb.checked});
    function close(v){back.remove();res(v)}
    back.querySelector('#ago').addEventListener('click',function(){close(false)});
    go.addEventListener('click',function(){close(true)});
    back.addEventListener('click',function(e){if(e.target===back)close(false)});
    cb.focus();
  });
}

export async function signIn(){
  if(!(await ageGate()))return;
  try{await signInWithPopup(auth,new GoogleAuthProvider())}
  catch(e){if(e&&e.code!=='auth/popup-closed-by-user'&&e.code!=='auth/cancelled-popup-request')toast('Sign-in did not finish. Please try again.')}
}
export function logOut(){return signOut(auth)}

export async function loadProfile(uid){var s=await getDoc(doc(db,'users',uid));return s.exists()?s.data():null}
export async function ensureProfile(u){
  var p=await loadProfile(u.uid);
  if(p)return p;
  var name=(u.displayName||'Player').replace(/[<>]/g,'').trim().slice(0,24);if(name.length<2)name='Player';
  p={name:name,avatar:'av:0',photo:'',ageConfirmed:true,createdAt:serverTimestamp()};
  var b=writeBatch(db);
  b.set(doc(db,'users',u.uid),p);
  b.set(doc(db,'events','join-'+u.uid),{type:'join',uid:u.uid,name:name,at:serverTimestamp()});
  await b.commit();
  return await loadProfile(u.uid);
}

/* header: sign-in button becomes a member menu */
export function wireHeader(onUser){
  var btn=document.getElementById('authBtn');
  window.__authReady=true;
  var menu=null;
  btn.addEventListener('click',signIn);
  onAuthStateChanged(auth,async function(u){
    if(menu){menu.remove();menu=null}
    if(!u){btn.hidden=false;window.__bgSignedIn=false;onUser(null,null);window.dispatchEvent(new CustomEvent('bg-user',{detail:{signedIn:false}}));return}
    var p=null;try{p=await ensureProfile(u)}catch(e){toast('Could not load your profile. Check the database rules.')}
    btn.hidden=true;
    menu=document.createElement('div');menu.className='umenu';
    var b=document.createElement('button');b.className='ubtn';b.type='button';b.setAttribute('aria-expanded','false');
    var av=document.createElement('span');paintAvatar(av,p,32);
    var nm=document.createElement('span');nm.textContent=p?p.name:'Member';
    b.appendChild(av);b.appendChild(nm);
    var d=document.createElement('div');d.className='udrop glass';d.hidden=true;
    d.innerHTML='<a href="account.html">My account</a><a href="profile.html">My profile</a>';
    var so=document.createElement('button');so.type='button';so.textContent='Sign out';so.addEventListener('click',logOut);d.appendChild(so);
    b.addEventListener('click',function(e){e.stopPropagation();d.hidden=!d.hidden;b.setAttribute('aria-expanded',String(!d.hidden))});
    document.addEventListener('click',function(){d.hidden=true});
    menu.appendChild(b);menu.appendChild(d);btn.parentNode.insertBefore(menu,btn);
    onUser(u,p);
    window.__bgSignedIn=true;window.dispatchEvent(new CustomEvent('bg-user',{detail:{signedIn:true}}));
  });
}
