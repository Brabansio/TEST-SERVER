/* Brilliant Gaming: "you are here" menu, phone tab bar and the Help Bot guided tour.
   Plain script. Add new tour steps in STEPS below and they appear automatically. */
(function(){
var d=document;
function ls(k,v){try{if(v===undefined)return localStorage.getItem(k);localStorage.setItem(k,v)}catch(e){return null}}
function ss(k,v){try{if(v===undefined)return sessionStorage.getItem(k);if(v===null)sessionStorage.removeItem(k);else sessionStorage.setItem(k,v)}catch(e){return null}}
function el(tag,cls,text){var e=d.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}

var PAGE=(location.pathname.split('/').pop()||'index.html').replace(/\.html$/,'')||'index';
var URLS={index:'index.html',chat:'chat.html',store:'store.html',account:'account.html',profile:'profile.html',owner:'owner.html'};
var ON_INDEX=PAGE==='index';
function link(page,hash){return (page==='index'&&ON_INDEX)?(hash||'#home'):URLS[page]+(hash||'')}

/* ---------------- 1. you-are-here menu ---------------- */
var TABS=[
 {k:'home',  label:'Home',   page:'index', hash:'#home',    icon:'M3 11l9-8 9 8v10h-6v-6H9v6H3z'},
 {k:'feed',  label:'Feed',   page:'index', hash:'#feed',    icon:'M4 5h16v11H4zM8 20h8M12 16v4M10 8l5 2.5-5 2.5z'},
 {k:'chat',  label:'Chat',   page:'chat',  hash:'',         icon:'M4 4h16v12H9l-5 4z'},
 {k:'rewards',label:'Rewards',page:'index',hash:'#rewards', icon:'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z'},
 {k:'store', label:'Store',  page:'store', hash:'',   icon:'M4 7h16l-1.5 13h-13zM8 7a4 4 0 018 0'},
 {k:'me',    label:'Me',     page:'account',hash:'',        icon:'M12 12a4.5 4.5 0 100-9 4.5 4.5 0 000 9zM4 21a8 8 0 0116 0z'}
];
var HERE={account:'My account',profile:'My profile',owner:'Owner panel'};
var current='home';

function setCurrent(k){
 current=k;
 d.querySelectorAll('nav[aria-label="Main"] a').forEach(function(a){
  var h=a.getAttribute('href')||'',key='';
  if(/chat\.html/.test(h))key='chat';
  else if(/#feed$/.test(h))key='feed';
  else if(/#community$/.test(h))key='community';
  else if(/#rewards$/.test(h))key='rewards';
  else if(/store\.html$/.test(h)||/#store$/.test(h))key='store';
  var on=key&&key===k;
  a.classList.toggle('on',!!on);
  if(on)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
 });
 d.querySelectorAll('.tabbar a').forEach(function(a){
  var on=a.dataset.k===k;a.classList.toggle('on',on);
  if(on)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
 });
}
function pageKey(){
 if(PAGE==='chat')return 'chat';
 if(PAGE==='store')return 'store';
 if(PAGE==='account'||PAGE==='profile'||PAGE==='owner')return 'me';
 return 'home';
}

function buildTabbar(){
 var bar=el('div','tabbar');bar.setAttribute('role','navigation');bar.setAttribute('aria-label','Quick menu');
 TABS.forEach(function(t){
  var a=el('a','');a.href=link(t.page,t.hash);a.dataset.k=t.k;
  var svg='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="'+t.icon+'"/></svg>';
  a.innerHTML=svg;a.appendChild(el('span','',t.label));
  bar.appendChild(a);
 });
 d.body.appendChild(bar);d.body.classList.add('hastabs');
}
function buildHere(){
 if(!HERE[PAGE])return;
 var logo=d.querySelector('.top .logo');if(!logo)return;
 logo.insertAdjacentElement('afterend',el('span','here',HERE[PAGE]));
}
function spy(){
 if(!ON_INDEX){setCurrent(pageKey());return}
 var ids=['home','feed','community','rewards','store'];
 var secs=ids.map(function(i){return d.getElementById(i)}).filter(Boolean);
 function calc(){
  var y=window.innerHeight*0.35,best='home';
  secs.forEach(function(s){var r=s.getBoundingClientRect();if(r.top<=y)best=s.id});
  /* at the very bottom of the page the last section wins, even when it is too short to reach the line */
  if(secs.length&&window.innerHeight+window.scrollY>=d.documentElement.scrollHeight-4)best=secs[secs.length-1].id;
  if(best!==current)setCurrent(best);
 }
 var t=0;window.addEventListener('scroll',function(){if(t)return;t=requestAnimationFrame(function(){t=0;calc()})},{passive:true});
 window.addEventListener('resize',calc);calc();
}

/* ---------------- 2. the guided tour ---------------- */
/* sel: list of selectors, the first one that is visible gets the spotlight. No sel = centred card.
   soon:true marks a part that is not built yet, so the tour says so honestly. */
var STEPS=[
 {page:'index',title:'Welcome to Brilliant Gaming',text:'I am the Help Bot. This tour takes about a minute and shows you where everything is. You can close it any time with Esc or the Close button.'},
 {page:'index',sel:['.tabbar','header nav'],title:'The menu',text:'Live feed, Community, Chat, Rewards and Store. The word with the red line under it is the page or part you are on right now. On a phone this menu sits at the bottom.'},
 {auth:true,page:'index',sel:['.umenu','#authBtn'],title:'Your account',text:'Sign in with Google to join. You must be 18 or older and only your name and picture are kept. After signing in, this button opens My account, My profile and Sign out.'},
 {page:'index',sel:['#themeBtn'],title:'Your colour',text:'Pick any of 15 colour themes. Buttons and glows change to match. It is saved on this device.'},
 {page:'index',sel:['#feed .wrap'],title:'Live feed',text:'The newest videos and Shorts from the channel. Tap a game name to filter, then tap a video to watch it on YouTube.'},
 {page:'index',sel:['#rewards .wrap'],title:'Rewards and points',text:'Press Check in once a day for 10 points. Every chat message in the public rooms gives 2 points, up to 20 points a day. Your points and level show here and on My account. Points cannot be given to anyone else.'},
 {page:'index',sel:['#store .wrap'],title:'Store',text:'Spend points on stickers, emoji packs and wallpapers. Open the store, pick an item, and confirm. What you buy stays on your account, shows under My items, and cannot be passed to anyone else.'},
 {auth:true,page:'chat',sel:['#rail','#gate'],title:'Home and communities',text:'The strip on the far left has Home and your communities. Home holds the public rooms, your friends and your private groups. Click a community picture to see only its groups. A green dot means a call is live there. Messages are deleted after 30 days.'},
 {auth:true,page:'chat',sel:['#newgroup','#gate'],title:'Groups and communities',text:'Tap New group for a private group with friends. Tap the + on the left strip to make a community: a bigger home with up to 20 groups inside it, its own picture and any number of people. Both are locked: only people you send the invite link to can join, and you can reset the link any time.'},
 {auth:true,page:'chat',sel:['#addfriend','#gate'],title:'Friends',text:'Tap Add friend. Copy your friend code and send it to a friend, or type theirs. When they accept, you can see who is online and when they were last seen, and you can chat one to one. Friends are listed on the left.'},
 {auth:true,page:'chat',sel:['#text','#gate'],title:'Write a message',text:'Type here and press Enter. No links are allowed. Try !help for tips, !rules for the rules and !tour to see this tour again.'},
 {auth:true,page:'chat',sel:['#callbtn','#roomlist','#gate'],title:'Voice calls and screen share',text:'Open a private group, a community group or a friend chat and press Start call. Up to 20 people can talk. Use Mute, Deafen and Leave call at the top, and press Share screen to show your screen live. Nothing is recorded, and you can keep chatting during the call. Only members of that group or chat can join.'},
 {auth:true,page:'chat',sel:['#botsbtn','#gate'],title:'Bots and music',text:'Tap Bots at the top of a chat. The Help, Rules and Security bots are always on. The owner of a group can add the Music Bot there. Then anyone in the chat can paste a YouTube link, press Listen, and hear the same songs together.'},
 {auth:true,page:'account',sel:['#acct','#gate'],title:'My account',text:'Change your name and picture here, see your points and items, or delete your account. Your Google email stays with Google and is not saved on this site.'},
 {page:'account',title:'You are all set',text:'Press the ? button at the top any time to see this tour again, or type !tour in the chat. Have fun and be kind.'}
];

var tour=null; /* {i, ov, spot, card} */
function visible(e){if(!e)return false;var r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility!=='hidden'}
/* auth:true steps point at one part for signed-in members (sel[0]) and another for visitors (sel[1]).
   They wait until sign-in is known, so the tour never lands on the wrong one. */
function findTarget(step,lastTry){
 if(!step.sel)return null;
 var c=step.sel;
 if(step.auth&&!lastTry){
  var st=window.__bgSignedIn;
  if(st===undefined)return null;
  c=st?[step.sel[0]]:step.sel.slice(1);
 }
 for(var i=0;i<c.length;i++){var e=d.querySelector(c[i]);if(visible(e))return e}
 return null;
}
function endTour(){
 ss('bg-tour',null);ls('bg-tour-asked','1');
 if(!tour)return;
 tour.ov.remove();d.removeEventListener('keydown',tour.key,true);
 window.removeEventListener('resize',tour.reposition);window.removeEventListener('scroll',tour.reposition,true);
 if(tour.prevFocus&&tour.prevFocus.focus)try{tour.prevFocus.focus()}catch(e){}
 tour=null;
}
function go(i){
 if(i<0)i=0;
 if(i>=STEPS.length){endTour();return}
 var s=STEPS[i];
 if(s.page!==PAGE){ss('bg-tour',String(i));location.href=URLS[s.page];return}
 ss('bg-tour',String(i));
 if(!tour)openTour();
 tour.i=i;tour.target=null;tour.tries=0;
 draw();
}
function openTour(){
 var ov=el('div','tour');
 var dim=el('div','tour-dim');
 var spot=el('div','tour-spot');spot.hidden=true;
 var card=el('div','tour-card widget');card.setAttribute('role','dialog');card.setAttribute('aria-modal','true');card.setAttribute('aria-labelledby','tour-t');
 ov.appendChild(dim);ov.appendChild(spot);ov.appendChild(card);d.body.appendChild(ov);
 tour={i:0,ov:ov,spot:spot,card:card,dim:dim,prevFocus:d.activeElement,target:null,tries:0};
 tour.key=function(e){
  if(!tour)return;
  if(e.key==='Escape'){e.preventDefault();endTour()}
  else if(e.key==='ArrowRight'){e.preventDefault();go(tour.i+1)}
  else if(e.key==='ArrowLeft'){e.preventDefault();go(tour.i-1)}
 };
 d.addEventListener('keydown',tour.key,true);
 tour.reposition=function(){if(tour&&tour.target)place()};
 window.addEventListener('resize',tour.reposition);window.addEventListener('scroll',tour.reposition,true);
}
function draw(){
 var s=STEPS[tour.i],card=tour.card;
 var first=tour.i===0,last=tour.i===STEPS.length-1;
 card.innerHTML='';
 var top=el('div','tour-top');
 var who=el('span','tour-who','H');
 top.appendChild(who);top.appendChild(el('b','','Help Bot'));
 if(s.soon)top.appendChild(el('span','tour-soon','Coming soon'));
 top.appendChild(el('span','tour-n',(tour.i+1)+' / '+STEPS.length));
 card.appendChild(top);
 var h=el('div','disp tour-h',s.title);h.id='tour-t';card.appendChild(h);
 card.appendChild(el('p','tour-p',s.text));
 var row=el('div','tour-row');
 var close=el('button','tour-close','Close');close.type='button';close.addEventListener('click',endTour);
 var back=el('button','btn tour-back','Back');back.type='button';back.disabled=first;back.addEventListener('click',function(){go(tour.i-1)});
 var next=el('button','btn',last?'Finish':'Next');next.type='button';next.addEventListener('click',function(){go(tour.i+1)});
 row.appendChild(close);row.appendChild(back);row.appendChild(next);card.appendChild(row);
 tour.next=next;
 locate();
}
/* wait a moment for the part to appear (the chat page builds itself after sign-in) */
function locate(){
 var s=STEPS[tour.i],t=findTarget(s,tour.tries>=20);
 if(s.sel&&!t&&tour.tries<20){tour.tries++;var at=tour.i;setTimeout(function(){if(tour&&tour.i===at)locate()},200);return}
 tour.target=t;
 if(t){try{t.scrollIntoView({block:'center',behavior:'auto'})}catch(e){}}
 requestAnimationFrame(function(){requestAnimationFrame(function(){if(tour){place();if(tour.next)tour.next.focus({preventScroll:true})}})});
}
function place(){
 var t=tour.target,spot=tour.spot,card=tour.card,dim=tour.dim;
 if(!t||!visible(t)){
  spot.hidden=true;dim.hidden=false;
  card.className='tour-card widget center';card.style.top='';card.style.bottom='';
  return;
 }
 var r=t.getBoundingClientRect(),pad=8;
 dim.hidden=true;spot.hidden=false;
 /* very tall parts (a whole section) are outlined only as far as the screen shows */
 var top=Math.max(r.top-pad,4),bottom=Math.min(r.bottom+pad,window.innerHeight-4);
 spot.style.left=Math.max(r.left-pad,4)+'px';spot.style.top=top+'px';
 spot.style.width=Math.min(r.width+pad*2,window.innerWidth-8)+'px';spot.style.height=Math.max(bottom-top,24)+'px';
 var mid=(top+bottom)/2,low=mid>window.innerHeight*0.5;
 var bar=d.querySelector('.tabbar'),barH=bar&&getComputedStyle(bar).display!=='none'?bar.offsetHeight:0;
 card.className='tour-card widget';
 if(low){card.style.top='78px';card.style.bottom='auto'}
 else{card.style.top='auto';card.style.bottom=(barH+16)+'px'}
}

/* ---------------- 3. the Guide button and the first-visit offer ---------------- */
function buildGuideBtn(){
 var tools=d.querySelector('.tools');if(!tools||d.getElementById('guideBtn'))return;
 var b=el('button','guidebtn','?');b.id='guideBtn';b.type='button';b.setAttribute('aria-label','Start the guided tour');b.title='Guided tour';
 b.addEventListener('click',function(){start()});
 tools.insertBefore(b,tools.firstChild);
}
function start(){ if(tour)return; go(0) }
function offer(){
 if(ls('bg-tour-asked')||tour||d.getElementById('tourOffer'))return;
 var c=el('div','tour-offer widget');c.id='tourOffer';c.setAttribute('role','dialog');c.setAttribute('aria-label','Take a tour');
 var top=el('div','tour-top');top.appendChild(el('span','tour-who','H'));top.appendChild(el('b','','Help Bot'));c.appendChild(top);
 c.appendChild(el('div','disp tour-h','Welcome!'));
 c.appendChild(el('p','tour-p','Want a one-minute tour? I will show you the menu, chat, groups, points and the store, and where to find them.'));
 var row=el('div','tour-row');
 var no=el('button','tour-close','Not now');no.type='button';no.addEventListener('click',function(){ls('bg-tour-asked','1');c.remove()});
 var yes=el('button','btn','Show me around');yes.type='button';yes.addEventListener('click',function(){ls('bg-tour-asked','1');c.remove();start()});
 row.appendChild(no);row.appendChild(yes);c.appendChild(row);
 d.body.appendChild(c);
}

function init(){
 buildGuideBtn();buildTabbar();buildHere();spy();
 var resume=ss('bg-tour');
 if(resume!==null&&/^\d+$/.test(resume)){go(+resume)}
 window.addEventListener('bg-user',function(e){if(e.detail&&e.detail.signedIn)setTimeout(offer,1200)});
 if(window.__bgSignedIn)setTimeout(offer,1200);
}
window.BGTour={start:start,end:endTour,steps:STEPS};
if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',init);else init();
})();
