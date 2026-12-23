import {configured,db,wireHeader,paintAvatar,loadProfile,toast} from './core.js';
var $=function(i){return document.getElementById(i)};
function show(a){$('gate').hidden=a;$('prof').hidden=!a}
if(!configured){show(false);$('gatemsg').textContent='Sign-in is not set up yet. Add your Firebase keys in firebase-config.js.'}
else wireHeader(async function(u){
  if(!u){show(false);return}
  var id=new URLSearchParams(location.search).get('u')||u.uid;
  var p=null;try{p=await loadProfile(id)}catch(e){}
  if(!p){show(false);$('gatemsg').textContent='This member was not found.';return}
  show(true);
  paintAvatar($('pav'),p,120);
  $('pname').textContent=p.name;
  var d=p.createdAt&&p.createdAt.toDate?p.createdAt.toDate():null;
  $('since').textContent=d?d.toLocaleDateString(undefined,{month:'long',year:'numeric'}):'Recently';
  $('own').hidden=id!==u.uid;
});
