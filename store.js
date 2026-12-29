import {configured,wireHeader,toast} from './core.js';
import {ensureWallet,levelOf,buyItem,loadCatalog,loadOwned,artNode,TYPES} from './wallet.js';
var $=function(i){return document.getElementById(i)};
function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
var uid=null,wal=null,items=[],owned={},tab='all',loaded=false;

function drawTabs(){
  var t=$('stabs');t.innerHTML='';
  [['all','All']].concat(Object.keys(TYPES).map(function(k){return [k,TYPES[k]]})).forEach(function(x){
    var b=el('button','stab',x[1]);b.type='button';b.setAttribute('role','tab');b.setAttribute('aria-selected',String(tab===x[0]));
    b.addEventListener('click',function(){tab=x[0];drawTabs();drawGrid()});t.appendChild(b);
  });
}
function drawPoints(){
  if(!uid||!wal){$('spts').textContent='-';$('slevel').textContent='Sign in to buy.';return}
  var L=levelOf(wal.lifetime);
  $('spts').textContent=String(wal.points);
  $('slevel').textContent=L.name+' level. Earn points with the daily check-in and by chatting.';
}
function download(a,it){a.href=it.file;a.setAttribute('download',it.id+it.file.slice(it.file.lastIndexOf('.')))}
function drawGrid(){
  var g=$('sgrid');g.innerHTML='';
  var list=items.filter(function(i){return tab==='all'||i.type===tab});
  if(!list.length){g.appendChild(el('div','empty',loaded?(items.length?'Nothing in this group yet.':'New stickers, emoji packs and wallpapers are coming soon.'):'Loading the store...'));return}
  list.forEach(function(it){
    var c=el('div','glass item');c.id='item-'+it.id;
    c.appendChild(artNode(it,'art'));
    c.appendChild(el('b','',it.name));
    c.appendChild(el('span','note',TYPES[it.type]||''));
    if(owned[it.id]){
      c.appendChild(el('span','chip','Owned'));
      var a=el('a','btn btn-ghost','Download');download(a,it);c.appendChild(a);
    }else{
      var p=el('span','widget disp price',it.price+' PTS');c.appendChild(p);
      var b;
      if(!uid){b=el('button','btn','Sign in to buy');b.type='button';b.addEventListener('click',function(){var x=$('authBtn');if(x)x.click()})}
      else if(!wal||wal.points<it.price){b=el('button','btn btn-dim',wal?((it.price-wal.points)+' more pts'):'Loading...');b.type='button';b.disabled=true}
      else{b=el('button','btn','Buy');b.type='button';b.addEventListener('click',function(){confirmBuy(it)})}
      c.appendChild(b);
    }
    g.appendChild(c);
  });
}
function modal(build){
  var back=el('div','modalback'),box=el('div','glass modal');box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');
  back.appendChild(box);document.body.appendChild(back);
  function close(){back.remove();document.removeEventListener('keydown',onKey,true)}
  function onKey(e){if(e.key==='Escape'){e.preventDefault();close()}}
  document.addEventListener('keydown',onKey,true);
  back.addEventListener('click',function(e){if(e.target===back)close()});
  build(box,close);return close;
}
function confirmBuy(it){
  modal(function(box,close){
    box.appendChild(el('div','eyebrow','Confirm purchase'));
    box.appendChild(artNode(it,'art modalart'));
    var h=el('div','disp',it.name);h.style.fontSize='34px';h.style.lineHeight='1';box.appendChild(h);
    var rows=el('div','sumrows');
    [['Price',it.price+' pts'],['Your points',wal.points+' pts'],['After buying',(wal.points-it.price)+' pts']].forEach(function(r){
      var d=el('div','sumrow');d.appendChild(el('span','',r[0]));d.appendChild(el('b','',r[1]));rows.appendChild(d);
    });
    box.appendChild(rows);
    box.appendChild(el('div','note','Added to your account only. It cannot be transferred, shared or refunded.'));
    var row=el('div','row2'),no=el('button','btn btn-ghost','Cancel'),yes=el('button','btn','Buy for '+it.price+' pts');
    no.type=yes.type='button';no.style.flex=yes.style.flex='1';row.appendChild(no);row.appendChild(yes);box.appendChild(row);
    no.addEventListener('click',close);
    yes.addEventListener('click',async function(){
      yes.disabled=no.disabled=true;yes.textContent='Buying...';
      try{
        wal=await buyItem(uid,wal,it);owned[it.id]=1;
        done(box,close,it);drawPoints();drawGrid();
      }catch(e){
        yes.disabled=no.disabled=false;yes.textContent='Buy for '+it.price+' pts';
        toast('The purchase did not go through. Your points were not taken. Please try again.');
        try{wal=await ensureWallet(uid);owned=await loadOwned(uid);drawPoints();drawGrid()}catch(x){}
      }
    });
    yes.focus();
  });
}
function done(box,close,it){
  box.innerHTML='';
  box.appendChild(el('div','eyebrow','Purchase complete'));
  box.appendChild(artNode(it,'art modalart'));
  var h=el('div','disp','It is yours');h.style.fontSize='34px';h.style.lineHeight='1';box.appendChild(h);
  box.appendChild(el('div','note',it.name+' is saved on your account. You can download it again any time from this page or My account.'));
  var a=el('a','btn','Download');download(a,it);box.appendChild(a);
  var c=el('button','btn btn-ghost','Close');c.type='button';c.addEventListener('click',close);box.appendChild(c);
}
async function init(){
  drawTabs();drawGrid();
  try{items=await loadCatalog(false)}catch(e){items=[]}
  loaded=true;drawGrid();
  if(location.hash.length>1){var t=document.getElementById('item-'+location.hash.slice(1));if(t)t.scrollIntoView({block:'center'})}
}
if(!configured){$('sgrid').innerHTML='';$('sgrid').appendChild(el('div','empty','The store is not set up yet.'))}
else{
  init();
  wireHeader(async function(u){
    uid=u?u.uid:null;wal=null;owned={};drawPoints();drawGrid();
    if(!u)return;
    try{wal=await ensureWallet(u.uid);owned=await loadOwned(u.uid)}catch(e){toast('Could not load your points. Check that the latest database rules are published.')}
    drawPoints();drawGrid();
  });
}
