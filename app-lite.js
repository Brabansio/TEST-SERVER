/* Small helper for account and profile pages: theme and backgrounds. */
(function(){
var VIDEO=/\.(mp4|webm)$/i;
function g(k){try{return localStorage.getItem(k)}catch(e){return null}}
var t=g('bg-theme');if(t)document.documentElement.style.setProperty('--red',t);
var cfgs={account:{file:'bg-account.jpg',mobile:'bg-account-mobile.jpg',darkness:70},chat:{file:'bg-chat.jpg',mobile:'bg-chat-mobile.jpg',darkness:75},store:{file:'bg-store.jpg',mobile:'bg-store-mobile.jpg',darkness:70}};
document.querySelectorAll('[data-bg]').forEach(function(p){
  var c=cfgs[p.dataset.bg];if(!c)return;
  p.style.setProperty('--ov',String(c.darkness/100));
  var f=window.matchMedia('(max-width:700px)').matches?c.mobile:c.file;
  var el=VIDEO.test(f)?document.createElement('video'):document.createElement('img');
  if(el.tagName==='IMG'){el.alt='';el.src='backgrounds/'+f}else{el.muted=true;el.loop=true;el.autoplay=true;el.playsInline=true;el.src='backgrounds/'+f}
  el.className='bgmedia';el.addEventListener('error',function(){el.remove()});p.insertBefore(el,p.firstChild);
});
})();
