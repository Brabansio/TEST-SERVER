(function(){
'use strict';
var BG=function(n,d){return {file:'bg-'+n+'.jpg',mobile:'bg-'+n+'-mobile.jpg',darkness:d}};
var DEFAULTS={siteName:"Brilliant Gaming",tagline:"Watch new uploads, squad up, earn points and spend them on stickers and wallpapers.",gamesLine:"PUBG / Arena Breakout / Game of Thrones / Call of Duty",defaultTheme:"#e11d2e",links:{youtube:"https://www.youtube.com/@Brilliant_Gaming"},backgrounds:{home:BG('home',55),feed:BG('feed',55),community:BG('community',60),rewards:BG('rewards',55),store:BG('store',55),loading:BG('loading',60)}};
var SAMPLE_VIDEOS=[{title:"[Latest video title]",game:"PUBG",tags:["chickendinner","squad"],url:"https://www.youtube.com/@Brilliant_Gaming",isNew:true},{title:"[Video title]",game:"Arena Breakout",tags:["extraction","solo"],url:"https://www.youtube.com/@Brilliant_Gaming"},{title:"[Video title]",game:"Call of Duty",tags:["warzone","clutch"],url:"https://www.youtube.com/@Brilliant_Gaming"},{title:"[Video title]",game:"Game of Thrones",tags:["story","gameplay"],url:"https://www.youtube.com/@Brilliant_Gaming"}];
var THEMES=[["Crimson","#e11d2e"],["Scarlet","#ff3b30"],["Blood","#b3121f"],["Orange","#e8590c"],["Green","#1f9d55"],["Emerald","#0f9b78"],["Teal","#0e8f9a"],["Cyan","#0891b2"],["Sky","#1d7fe0"],["Blue","#2f5bea"],["Indigo","#5b45e0"],["Violet","#8b3dd9"],["Magenta","#c026a3"],["Pink","#e0407a"],["Slate","#64748b"]];
var VIDEO=/\.(mp4|webm)$/i;
var root=document.documentElement;

function get(k){try{return localStorage.getItem(k)}catch(e){return null}}
function set(k,v){try{localStorage.setItem(k,v)}catch(e){}}

/* theme picker */
function setTheme(c,name){
  root.style.setProperty('--red',c);
  set('bg-theme',c);
  document.querySelectorAll('.swatch').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.c===c))});
  document.getElementById('tname').textContent=name?('Theme: '+name):'';
}
function buildThemes(def){
  var box=document.getElementById('swatches'),btn=document.getElementById('themeBtn'),pop=document.getElementById('themePop');
  var cur=get('bg-theme')||def;
  THEMES.forEach(function(t){
    var b=document.createElement('button');b.className='swatch';b.type='button';
    b.style.setProperty('--s',t[1]);b.dataset.c=t[1];b.setAttribute('aria-label',t[0]);b.title=t[0];
    b.addEventListener('click',function(){setTheme(t[1],t[0])});
    box.appendChild(b);
  });
  var m=THEMES.filter(function(t){return t[1]===cur})[0];
  setTheme(cur,m?m[0]:'');
  btn.addEventListener('click',function(e){e.stopPropagation();var o=pop.hidden;pop.hidden=!o;btn.setAttribute('aria-expanded',String(o))});
  document.addEventListener('click',function(e){if(!pop.hidden&&!pop.contains(e.target)){pop.hidden=true;btn.setAttribute('aria-expanded','false')}});
  document.addEventListener('keydown',function(e){if(e.key==='Escape'){pop.hidden=true;btn.setAttribute('aria-expanded','false')}});
}

/* backgrounds */
function mountBg(panel,cfg){
  if(!cfg||!cfg.file)return;
  panel.style.setProperty('--ov',String((cfg.darkness==null?55:cfg.darkness)/100));
  var mobile=window.matchMedia('(max-width:700px)').matches&&cfg.mobile;
  var file=mobile?cfg.mobile:cfg.file;
  var path='backgrounds/'+file;
  var el;
  if(VIDEO.test(file)){
    el=document.createElement('video');
    el.muted=true;el.loop=true;el.autoplay=true;el.playsInline=true;el.setAttribute('muted','');
    el.poster=path.replace(VIDEO,'.jpg');
    var saver=navigator.connection&&navigator.connection.saveData;
    var still=window.matchMedia('(prefers-reduced-motion:reduce)').matches;
    if(!saver&&!still){el.src=path}
  }else{
    el=document.createElement('img');el.alt='';el.decoding='async';if(panel.dataset.bg!=='home'&&panel.dataset.bg!=='loading')el.loading='lazy';el.src=path;
  }
  el.className='bgmedia';
  el.addEventListener('error',function(){el.remove()});
  panel.insertBefore(el,panel.firstChild);
}

function toast(m){var t=document.createElement('div');t.className='toast glass';t.textContent=m;document.body.appendChild(t);setTimeout(function(){t.remove()},4500)}
/* feed */
function esc(s){var d=document.createElement('div');d.textContent=s==null?'':String(s);return d.innerHTML}
function buildStrip(){
  var list=(window.GAMES||[]).concat(window.STRIP_EXTRA||[]),box=document.getElementById('stripInner');
  if(!box||!list.length)return;
  var html='';for(var i=0;i<2;i++)list.forEach(function(n){html+='<span>'+esc(n)+' <em>/</em></span>'});
  box.innerHTML=html;
}
function renderFeed(videos){
  videos=videos.slice().sort(function(x,y){return (Date.parse(y.published)||0)-(Date.parse(x.published)||0)});
  var games=['All'].concat(window.GAMES||[]);
  var f=document.getElementById('filters'),g=document.getElementById('vgrid'),cur='All';
  function draw(){
    f.innerHTML='';
    games.forEach(function(n){var b=document.createElement('button');b.textContent=n;b.setAttribute('aria-pressed',String(n===cur));b.addEventListener('click',function(){cur=n;draw()});f.appendChild(b)});
    var list=cur==='All'?videos.slice(0,10):videos.filter(function(v){return v.game===cur});
    if(!list.length){var yl=document.querySelector('[data-link="youtube"]'),yu=yl&&/^https:\/\//.test(yl.href)?yl.href:'https://www.youtube.com/@Brilliant_Gaming';g.innerHTML='<div class="glass card" style="grid-column:1/-1"><b>Check my YouTube channel for more updates.</b><a class="btn" style="align-self:flex-start" href="'+esc(yu)+'" target="_blank" rel="noopener">Open YouTube channel</a></div>';return}
    g.innerHTML=list.map(function(v){
      var url=/^https:\/\//.test(v.url)?v.url:'#';
      var ok=/^https:\/\/i\d?\.ytimg\.com\//.test(v.thumb||'');
      var t=esc(v.thumb||'');
      var media=!ok?'':(v.isShort?'<img class="blur" src="'+t+'" alt="" loading="lazy"><div class="vert"><img src="'+t+'" alt="" loading="lazy"></div>':'<img src="'+t+'" alt="" loading="lazy">');
      return '<a class="glass vcard" href="'+esc(url)+'" target="_blank" rel="noopener"><div class="thumb'+(v.isShort?' short':'')+'">'+media+(v.isShort?'<span class="stag">Short</span>':'')+(v.isNew?'<span class="new">New</span>':'')+'</div><div class="meta"><b>'+esc(v.title)+'</b></div></a>';
    }).join('');
  }
  draw();
}

function observeReveal(){
  var els=document.querySelectorAll('.reveal');
  if(!('IntersectionObserver' in window)){els.forEach(function(e){e.classList.add('inview')});return}
  var io=new IntersectionObserver(function(es){es.forEach(function(e){
    if(e.isIntersecting){e.target.classList.remove('inview');void e.target.offsetWidth;e.target.classList.add('inview')}
    else e.target.classList.remove('inview');
  })},{threshold:.35});
  els.forEach(function(e){io.observe(e)});
}
function init(S){
  S=Object.assign({},DEFAULTS,S);S.links=Object.assign({},DEFAULTS.links,S.links);S.backgrounds=Object.assign({},DEFAULTS.backgrounds,S.backgrounds);
  document.querySelectorAll('[data-text]').forEach(function(el){
    var k=el.dataset.text;
    if(k==='siteName2'){var p=S.siteName.split(' ');el.innerHTML='';el.appendChild(document.createTextNode(p[0]||''));el.appendChild(document.createElement('br'));var s=document.createElement('span');s.textContent=p.slice(1).join(' ');el.appendChild(s)}
    else el.textContent=S[k]||'';
  });
  document.querySelectorAll('[data-link]').forEach(function(a){
    var u=(S.links||{})[a.dataset.link];
    if(u&&/^https:\/\//.test(u)){a.href=u;a.target='_blank';a.rel='noopener';a.hidden=false}
  });
  document.querySelectorAll('[data-bg]').forEach(function(p){mountBg(p,(S.backgrounds||{})[p.dataset.bg])});
  buildStrip();
  buildThemes(S.defaultTheme);
  var l=document.getElementById('loader');
  setTimeout(function(){l.classList.add('done');observeReveal()},1500);
  var ab=document.getElementById('authBtn');
  if(ab)ab.addEventListener('click',function(){if(window.__authReady)return;toast(location.protocol==='file:'?'Sign-in works on the live website address, not on files opened from your PC.':'Sign-in is not set up yet. Add your Firebase keys in firebase-config.js.')});
}
function load(url,fallback){return fetch(url,{cache:'no-cache'}).then(function(r){if(!r.ok)throw 0;return r.json()}).catch(function(){return fallback})}
Promise.all([load('site-settings.json',{}),load('data/videos.json',{videos:[]})]).then(function(r){init(r[0]);renderFeed((r[1].videos&&r[1].videos.length)?r[1].videos:SAMPLE_VIDEOS)});
})();
