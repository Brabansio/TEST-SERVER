import {configured,auth,db,wireHeader,paintAvatar,AVATARS,toast,doc,updateDoc,deleteDoc,deleteUser,reauthenticateWithPopup,GoogleAuthProvider} from './core.js';
var $=function(i){return document.getElementById(i)};
var cur={name:'',avatar:'av:0',photo:''};
function show(signed){$('gate').hidden=signed;$('acct').hidden=!signed}
function draw(){
  paintAvatar($('bigav'),cur,110);
  var g=$('avgrid');g.innerHTML='';
  AVATARS.forEach(function(c,i){
    var b=document.createElement('button');b.type='button';b.className='avpick';b.setAttribute('aria-label','Avatar '+(i+1));
    var s=document.createElement('span');paintAvatar(s,{name:cur.name,avatar:'av:'+i},52);b.appendChild(s);
    b.setAttribute('aria-pressed',String(cur.avatar==='av:'+i));
    b.addEventListener('click',function(){cur.avatar='av:'+i;draw()});g.appendChild(b);
  });
}
function resize(file){
  return new Promise(function(res,rej){
    var img=new Image(),url=URL.createObjectURL(file);
    img.onload=function(){
      var s=128,c=document.createElement('canvas');c.width=c.height=s;
      var m=Math.min(img.width,img.height),sx=(img.width-m)/2,sy=(img.height-m)/2;
      c.getContext('2d').drawImage(img,sx,sy,m,m,0,0,s,s);URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg',.8));
    };
    img.onerror=function(){rej()};img.src=url;
  });
}
if(!configured){show(false);$('gatemsg').textContent='Sign-in is not set up yet. Add your Firebase keys in firebase-config.js.'}
else wireHeader(function(u,p){
  if(!u||!p){show(false);return}
  show(true);cur={name:p.name,avatar:p.avatar,photo:p.photo||''};
  $('name').value=cur.name;$('mail').textContent=u.email||'';draw();
  $('viewp').href='profile.html?u='+encodeURIComponent(u.uid);
  $('save').onclick=async function(){
    var n=$('name').value.replace(/[<>]/g,'').trim();
    if(n.length<2||n.length>24){toast('Display name must be 2 to 24 characters.');return}
    cur.name=n;
    try{await updateDoc(doc(db,'users',u.uid),{name:cur.name,avatar:cur.avatar,photo:cur.avatar==='img'?cur.photo:''});toast('Saved.');draw()}
    catch(e){toast('Could not save. Please try again.')}
  };
  $('file').onchange=async function(){
    var f=this.files[0];if(!f)return;
    if(!/^image\//.test(f.type)){toast('Please choose an image file.');return}
    try{cur.photo=await resize(f);cur.avatar='img';draw()}catch(e){toast('That picture could not be read.')}
    this.value='';
  };
  $('delask').onclick=function(){$('delbox').hidden=false};
  $('delno').onclick=function(){$('delbox').hidden=true;$('deltxt').value=''};
  $('deltxt').oninput=function(){$('delyes').disabled=this.value.trim()!=='DELETE'};
  $('delyes').onclick=async function(){
    try{
      await reauthenticateWithPopup(auth.currentUser,new GoogleAuthProvider());
      await deleteDoc(doc(db,'users',u.uid));
      await deleteUser(auth.currentUser);
      location.href='index.html';
    }catch(e){toast('Account was not deleted. Sign in again and retry.')}
  };
});
