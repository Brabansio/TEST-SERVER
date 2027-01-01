/* Voice calls and screen share.
   Audio and video go straight between members (WebRTC). The database only carries the short set-up
   messages, so nothing is recorded or stored. Up to 20 people per call, only members of that group,
   community group or friend chat. Screen share is live only. */
import {configured,db,doc,getDoc,setDoc,deleteDoc,updateDoc,collection,query,where,onSnapshot,getDocs,serverTimestamp,toast,paintAvatar,loadProfile} from './core.js';

var MAXP=20,STALE=360000,BEAT=120000,ICE_WAIT=4000;
var ICE=[{urls:['stun:stun.l.google.com:19302','stun:stun1.l.google.com:19302']}];
var MAXV=8;
var U=null,P0=null,ADMIN=false;            /* signed-in user, profile, owner flag */
var cur={cid:null,room:null,label:''};     /* the room being looked at */
var S=null;                                /* the call I am in */
var bannerUnsub=null,bannerSlots=[];
var ui={};                                 /* dom nodes */
var profCache={};

function $(id){return document.getElementById(id)}
function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
function rand(n){var s='',a='abcdefghijklmnopqrstuvwxyz0123456789';for(var i=0;i<n;i++)s+=a.charAt(Math.floor(Math.random()*a.length));return s}
function ms(x){return x&&x.toMillis?x.toMillis():0}
function pad(n){return n<10?'0'+n:''+n}

/* optional settings: your own relay server or a different viewer limit */
fetch('site-settings.json',{cache:'no-store'}).then(function(r){return r.json()}).then(function(j){
  var c=j&&j.call;if(!c)return;
  if(Array.isArray(c.iceServers)&&c.iceServers.length)ICE=c.iceServers;
  if(+c.maxViewers>=1&&+c.maxViewers<=19)MAXV=+c.maxViewers;
}).catch(function(){});

function profile(uid){
  if(!profCache[uid])profCache[uid]=loadProfile(uid).catch(function(){return null});
  return profCache[uid];
}
function canShare(){return !!(navigator.mediaDevices&&navigator.mediaDevices.getDisplayMedia)&&!/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)}
function supported(){return !!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia&&window.RTCPeerConnection)}

function slotRef(s){return doc(db,'calls',s.cid,'slots',String(s.n))}
function setSlot(s,patch){
  if(!s||!s.n||s.left)return Promise.resolve();
  return updateDoc(slotRef(s),Object.assign({beat:serverTimestamp()},patch)).catch(function(){});
}
function sendSignal(s,o){
  return setDoc(doc(collection(db,'calls',s.cid,'signals')),{from:U.uid,to:o.to,kind:o.kind,ch:o.ch,sid:o.sid,sdp:o.sdp||'',createdAt:serverTimestamp()});
}

function gathered(pc){
  return new Promise(function(res){
    if(pc.iceGatheringState==='complete')return res();
    var t=setTimeout(done,ICE_WAIT);
    function done(){clearTimeout(t);pc.removeEventListener('icegatheringstatechange',chk);res()}
    function chk(){if(pc.iceGatheringState==='complete')done()}
    pc.addEventListener('icegatheringstatechange',chk);
  });
}
function iOffer(s,uid){
  var o=s.slots[uid];if(!o)return false;
  var a=ms(o.joinedAt),b=s.joinedMs;
  if(b!==a)return b>a;
  return U.uid>uid;
}

/* ---------- the call button and the banner above the messages ---------- */
function activeSlots(list){
  var now=Date.now();
  return list.filter(function(x){var b=ms(x.beat);return !b||now-b<STALE});
}
function paintEntry(){
  if(!ui.btn)return;
  var show=!!(U&&cur.cid&&supported());
  ui.btn.hidden=!show;
  if(ui.bar)ui.bar.hidden=true;
  if(!show)return;
  var inHere=S&&S.cid===cur.cid;
  var n=activeSlots(bannerSlots).length;
  if(inHere){ui.btn.hidden=true;return}
  ui.btn.disabled=false;
  if(S){ui.btn.textContent='Leave current call first';ui.btn.disabled=true;ui.btn.classList.add('btn-ghost');return}
  ui.btn.textContent=n?'Join call ('+n+')':'Start call';
  ui.btn.classList.toggle('btn-ghost',!n);
  if(n&&ui.bar){
    ui.bar.hidden=false;
    ui.bar.textContent='';
    var dot=el('span','livedot');ui.bar.appendChild(dot);
    ui.bar.appendChild(el('span','cb-text','Voice call in progress. '+n+' in the call.'));
    var j=el('button','btn','Join');j.type='button';j.addEventListener('click',join);
    ui.bar.appendChild(j);
  }
}
function watchRoom(){
  if(bannerUnsub){bannerUnsub();bannerUnsub=null}
  bannerSlots=[];
  if(!U||!cur.cid||!configured){paintEntry();return}
  var cid=cur.cid;
  try{
    bannerUnsub=onSnapshot(collection(db,'calls',cid,'slots'),function(sn){
      if(cur.cid!==cid)return;
      bannerSlots=sn.docs.map(function(d){return d.data()});
      paintEntry();
    },function(){bannerSlots=[];paintEntry()});
  }catch(e){}
  paintEntry();
}

/* ---------- joining ---------- */
async function claimSeat(s){
  var col=collection(db,'calls',s.cid,'slots');
  var snap=await getDocs(col);
  var used={},now=Date.now(),jobs=[];
  snap.forEach(function(d){
    var x=d.data(),b=ms(x.beat);
    if(x.uid===U.uid||(b&&now-b>STALE)){
      jobs.push(deleteDoc(d.ref).catch(function(){used[d.id]=1}));
    }else used[d.id]=1;
  });
  await Promise.all(jobs);
  var tried=0,denied=0;
  for(var n=1;n<=MAXP;n++){
    if(used[n])continue;
    tried++;
    var ref=doc(db,'calls',s.cid,'slots',String(n));
    try{
      await setDoc(ref,{uid:U.uid,name:P0.name,avatar:P0.avatar==='img'?'img':(P0.avatar||'av:0'),joinedAt:serverTimestamp(),beat:serverTimestamp(),muted:false,sharing:false,viewers:0});
      var back=await getDoc(ref);
      s.n=n;s.joinedMs=ms(back.data().joinedAt)||Date.now();
      return 'ok';
    }catch(e){
      if(e&&e.code==='permission-denied'){denied++;continue}
      throw e;
    }
  }
  if(!tried)return 'full';
  return denied===tried&&Object.keys(used).length<MAXP?'denied':'full';
}
async function join(){
  if(S||!U||!cur.cid)return;
  if(!supported()){toast('Calls need a newer browser such as Chrome, Edge, Firefox or Safari.');return}
  var s={cid:cur.cid,room:cur.room,label:cur.label,n:0,joinedMs:0,peers:{},slots:{},muted:false,deaf:false,share:null,watching:{},left:false,created:Date.now(),lv:{},gone:{}};
  S=s;
  ui.btn.disabled=true;
  renderDock();
  try{
    try{
      s.stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
      s.track=s.stream.getAudioTracks()[0]||null;
    }catch(e){s.track=null;s.stream=null;toast('No microphone access, so you joined as a listener. Allow the microphone in the address bar to talk.')}
    if(S!==s)return endMedia(s);
    try{s.ac=new (window.AudioContext||window.webkitAudioContext)();if(s.ac.resume)s.ac.resume()}catch(e){s.ac=null}
    var r=await claimSeat(s);
    if(S!==s)return endMedia(s);
    if(r!=='ok'){
      S=null;endMedia(s);renderDock();paintEntry();
      toast(r==='full'?'This call is full (20 people).':'You cannot join this call. Only members of this group can.');
      return;
    }
    if(s.stream&&s.ac)watchLevel(s,U.uid,s.stream);
    s.unsubSlots=onSnapshot(collection(db,'calls',s.cid,'slots'),function(sn){onSlots(s,sn)},function(){toast('Lost connection to the call.');leave()});
    s.unsubSig=onSnapshot(query(collection(db,'calls',s.cid,'signals'),where('to','==',U.uid)),function(sn){
      sn.docChanges().forEach(function(ch){if(ch.type==='added')onSignal(s,ch.doc)});
    },function(){});
    s.beatTimer=setInterval(function(){setSlot(s,{})},BEAT);
    s.levelTimer=setInterval(function(){levels(s)},160);
    s.onHide=function(){if(s.n&&!s.left){try{deleteDoc(slotRef(s))}catch(e){}}};
    window.addEventListener('pagehide',s.onHide);
    renderDock();paintEntry();
  }catch(e){
    if(S===s){S=null;endMedia(s);renderDock();paintEntry();toast('Could not join the call. Try again.')}
  }
}
function endMedia(s){
  try{if(s.stream)s.stream.getTracks().forEach(function(t){t.stop()})}catch(e){}
  try{if(s.ac)s.ac.close()}catch(e){}
}

/* ---------- peers (voice) ---------- */
function newPC(s,uid,ch){
  var pc=new RTCPeerConnection({iceServers:ICE});
  pc.ontrack=function(ev){
    var st=ev.streams&&ev.streams[0]?ev.streams[0]:new MediaStream([ev.track]);
    if(ch==='voice')gotAudio(s,uid,st);else gotVideo(s,uid,st);
  };
  pc.onconnectionstatechange=function(){connChanged(s,uid,ch,pc)};
  return pc;
}
function attachLocal(pc,s){
  if(s.track)pc.addTrack(s.track,s.stream);
  else pc.addTransceiver('audio',{direction:'recvonly'});
}
function closePC(pc){if(!pc)return;try{pc.ontrack=null;pc.onconnectionstatechange=null;pc.close()}catch(e){}}
function peerOf(s,uid){
  if(!s.peers[uid])s.peers[uid]={uid:uid,pc:null,sid:'',state:'waiting',tries:0,created:Date.now()};
  return s.peers[uid];
}
function setState(s,uid,st){var p=s.peers[uid];if(!p||p.state===st)return;p.state=st;renderTiles()}
async function startOffer(s,uid){
  var p=peerOf(s,uid);
  if(p.pc||s.left)return;
  var sid=rand(10),pc=newPC(s,uid,'voice');
  p.pc=pc;p.sid=sid;p.offerer=true;setState(s,uid,'connecting');
  attachLocal(pc,s);
  try{
    var offer=await pc.createOffer();
    await pc.setLocalDescription(offer);
    await gathered(pc);
    if(s.left||p.pc!==pc)return;
    await sendSignal(s,{to:uid,kind:'offer',ch:'voice',sid:sid,sdp:pc.localDescription.sdp});
    clearTimeout(p.timer);
    p.timer=setTimeout(function(){retry(s,uid)},16000);
  }catch(e){retry(s,uid)}
}
function retry(s,uid){
  var p=s.peers[uid];if(!p||s.left)return;
  clearTimeout(p.timer);
  if(p.state==='connected')return;
  closePC(p.pc);p.pc=null;
  p.tries++;
  if(p.tries>3){setState(s,uid,'failed');return}
  setState(s,uid,'connecting');
  if(iOffer(s,uid))setTimeout(function(){if(!s.left&&s.slots[uid])startOffer(s,uid)},1500*p.tries);
  else p.timer=setTimeout(function(){if(p.state!=='connected')setState(s,uid,'failed')},20000);
}
function connChanged(s,uid,ch,pc){
  if(s.left)return;
  if(ch==='screen'){screenConn(s,uid,pc);return}
  var p=s.peers[uid];if(!p||p.pc!==pc)return;
  var st=pc.connectionState;
  if(st==='connected'){clearTimeout(p.timer);p.tries=0;setState(s,uid,'connected')}
  else if(st==='failed'){retry(s,uid)}
  else if(st==='disconnected'){clearTimeout(p.timer);p.timer=setTimeout(function(){if(p.pc===pc&&pc.connectionState!=='connected')retry(s,uid)},8000)}
}
async function handleOffer(s,d){
  var uid=d.from,p=peerOf(s,uid);
  if(p.pc)closePC(p.pc);
  var pc=newPC(s,uid,'voice');
  p.pc=pc;p.sid=d.sid;p.offerer=false;setState(s,uid,'connecting');
  attachLocal(pc,s);
  try{
    await pc.setRemoteDescription({type:'offer',sdp:d.sdp});
    var ans=await pc.createAnswer();
    await pc.setLocalDescription(ans);
    await gathered(pc);
    if(s.left||p.pc!==pc)return;
    await sendSignal(s,{to:uid,kind:'answer',ch:'voice',sid:d.sid,sdp:pc.localDescription.sdp});
    clearTimeout(p.timer);
    p.timer=setTimeout(function(){if(p.state!=='connected')retry(s,uid)},20000);
  }catch(e){retry(s,uid)}
}
async function handleAnswer(s,d){
  var p=s.peers[d.from];
  if(!p||!p.pc||p.sid!==d.sid||p.pc.signalingState!=='have-local-offer')return;
  try{await p.pc.setRemoteDescription({type:'answer',sdp:d.sdp})}catch(e){retry(s,d.from)}
}

/* ---------- signals ---------- */
function onSignal(s,snap){
  var d=snap.data();
  if(s.left||!d)return;
  var age=Date.now()-ms(d.createdAt);
  snap.ref&&deleteDoc(snap.ref).catch(function(){});
  if(ms(d.createdAt)&&age>300000)return;
  if(d.ch==='voice'){
    if(d.kind==='offer')handleOffer(s,d);
    else if(d.kind==='answer')handleAnswer(s,d);
  }else if(d.ch==='screen'){
    if(d.kind==='watch')shareWatch(s,d);
    else if(d.kind==='offer')screenOffer(s,d);
    else if(d.kind==='answer')shareAnswer(s,d);
    else if(d.kind==='unwatch'){
      if(s.share&&s.share.viewers[d.from])dropViewer(s,d.from);
      else if(s.watching[d.from]){stopWatch(s,d.from,false);toast('That screen share is at its viewer limit ('+MAXV+'). Try again in a moment.')}
    }
  }
}

/* ---------- seats ---------- */
function onSlots(s,sn){
  if(s.left)return;
  var seen={},now=Date.now();
  sn.docs.forEach(function(d){
    var x=d.data();
    if(!x||!x.uid)return;
    var b=ms(x.beat);
    if(x.uid!==U.uid&&b&&now-b>STALE){
      if(!s.gone[d.id]){s.gone[d.id]=1;deleteDoc(d.ref).catch(function(){})}
      return;
    }
    x._id=d.id;seen[x.uid]=x;
  });
  s.slots=seen;
  if(s.n&&!seen[U.uid]&&Date.now()-s.created>6000){toast('You were removed from the call.');leave();return}
  Object.keys(seen).forEach(function(uid){
    if(uid===U.uid)return;
    var p=peerOf(s,uid);
    if(!p.pc&&iOffer(s,uid)&&p.state!=='failed')startOffer(s,uid);
    if(!seen[uid].sharing&&s.watching[uid])stopWatch(s,uid,false);
  });
  Object.keys(s.peers).forEach(function(uid){
    if(!seen[uid]&&(Date.now()-s.peers[uid].created>10000||s.peers[uid].seenOnce)){dropPeer(s,uid)}
    else if(seen[uid])s.peers[uid].seenOnce=true;
  });
  renderTiles();renderStage();
}
function dropPeer(s,uid){
  var p=s.peers[uid];if(!p)return;
  clearTimeout(p.timer);closePC(p.pc);
  if(p.audio){try{p.audio.pause();p.audio.srcObject=null}catch(e){}}
  var lv=s.lv[uid];if(lv){try{lv.src.disconnect()}catch(e){}delete s.lv[uid]}
  delete s.peers[uid];
  if(s.watching[uid])stopWatch(s,uid,false);
  if(s.share&&s.share.viewers[uid])dropViewer(s,uid);
}

/* ---------- audio, mute, deafen, who is speaking ---------- */
function gotAudio(s,uid,st){
  var p=peerOf(s,uid);
  if(p.audio){try{p.audio.pause()}catch(e){}}
  var a=new Audio();a.autoplay=true;a.srcObject=st;a.muted=s.deaf;
  p.audio=a;
  var pr=a.play();if(pr&&pr.catch)pr.catch(function(){s.needSound=true;renderDock()});
  if(s.ac)watchLevel(s,uid,st);
}
function watchLevel(s,uid,st){
  if(!s.ac)return;
  try{
    var src=s.ac.createMediaStreamSource(st),an=s.ac.createAnalyser();
    an.fftSize=512;src.connect(an);
    s.lv[uid]={an:an,src:src,buf:new Uint8Array(an.fftSize)};
  }catch(e){}
}
function levels(s){
  if(s.left||!ui.tiles)return;
  Object.keys(s.lv).forEach(function(uid){
    var l=s.lv[uid];
    l.an.getByteTimeDomainData(l.buf);
    var sum=0;for(var i=0;i<l.buf.length;i++){var v=(l.buf[i]-128)/128;sum+=v*v}
    var on=Math.sqrt(sum/l.buf.length)>0.035;
    if(uid===U.uid&&s.muted)on=false;
    var t=ui.tiles.querySelector('.ctile[data-uid="'+uid+'"]');
    if(t)t.classList.toggle('speaking',on);
  });
}
function toggleMute(){
  var s=S;if(!s)return;
  if(!s.track){toast('You have no microphone connected. Allow it in the address bar and rejoin to talk.');return}
  s.muted=!s.muted;s.track.enabled=!s.muted;
  setSlot(s,{muted:s.muted});renderDock();
}
function toggleDeaf(){
  var s=S;if(!s)return;
  s.deaf=!s.deaf;
  Object.keys(s.peers).forEach(function(uid){var a=s.peers[uid].audio;if(a)a.muted=s.deaf});
  if(s.deaf&&s.track&&!s.muted)toggleMute();
  renderDock();
}
function enableSound(){
  var s=S;if(!s)return;
  Object.keys(s.peers).forEach(function(uid){var a=s.peers[uid].audio;if(a)a.play().catch(function(){})});
  if(s.ac&&s.ac.resume)s.ac.resume();
  s.needSound=false;renderDock();
}

/* ---------- screen share: sender side ---------- */
async function startShare(){
  var s=S;if(!s||s.share)return;
  if(!canShare()){toast('Screen share works on desktop browsers only.');return}
  var st;
  try{st=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:{ideal:30,max:30},width:{max:1920},height:{max:1080}},audio:false})}
  catch(e){return}
  if(S!==s){st.getTracks().forEach(function(t){t.stop()});return}
  var tr=st.getVideoTracks()[0];
  if(!tr){return}
  try{tr.contentHint='motion'}catch(e){}
  s.share={stream:st,track:tr,viewers:{}};
  tr.addEventListener('ended',function(){stopShare()});
  await setSlot(s,{sharing:true,viewers:0});
  renderDock();renderStage();
}
async function shareWatch(s,d){
  if(!s.share)return;
  var uid=d.from;
  if(s.share.viewers[uid])dropViewer(s,uid,true);
  if(Object.keys(s.share.viewers).length>=MAXV){
    sendSignal(s,{to:uid,kind:'unwatch',ch:'screen',sid:d.sid}).catch(function(){});
    return;
  }
  var pc=newPC(s,uid,'screen'),sid=d.sid;
  var v={pc:pc,sid:sid};s.share.viewers[uid]=v;
  try{pc.addTrack(s.share.track,s.share.stream)}catch(e){}
  paceShare(s);
  try{
    var offer=await pc.createOffer();
    await pc.setLocalDescription(offer);
    await gathered(pc);
    if(s.left||s.share.viewers[uid]!==v)return;
    await sendSignal(s,{to:uid,kind:'offer',ch:'screen',sid:sid,sdp:pc.localDescription.sdp});
    v.timer=setTimeout(function(){if(pc.connectionState!=='connected')dropViewer(s,uid)},20000);
  }catch(e){dropViewer(s,uid)}
  countViewers(s);
}
async function shareAnswer(s,d){
  var v=s.share&&s.share.viewers[d.from];
  if(!v||v.sid!==d.sid||v.pc.signalingState!=='have-local-offer')return;
  try{await v.pc.setRemoteDescription({type:'answer',sdp:d.sdp})}catch(e){dropViewer(s,d.from)}
}
function dropViewer(s,uid,quiet){
  var v=s.share&&s.share.viewers[uid];if(!v)return;
  clearTimeout(v.timer);closePC(v.pc);delete s.share.viewers[uid];
  if(!quiet){paceShare(s);countViewers(s)}
}
function paceShare(s){
  if(!s.share)return;
  var n=Math.max(1,Object.keys(s.share.viewers).length);
  var bps=Math.max(400000,Math.min(2500000,Math.floor(5000000/n)));
  Object.keys(s.share.viewers).forEach(function(uid){
    s.share.viewers[uid].pc.getSenders().forEach(function(snd){
      if(!snd.track||snd.track.kind!=='video')return;
      try{
        var p=snd.getParameters();
        if(!p.encodings||!p.encodings.length)p.encodings=[{}];
        p.encodings[0].maxBitrate=bps;
        snd.setParameters(p).catch(function(){});
      }catch(e){}
    });
  });
}
function countViewers(s){
  if(!s.share)return;
  clearTimeout(s.countTimer);
  s.countTimer=setTimeout(function(){
    if(s.share)setSlot(s,{viewers:Object.keys(s.share.viewers).length});
  },1200);
}
function stopShare(){
  var s=S;if(!s||!s.share)return;
  var sh=s.share;s.share=null;
  Object.keys(sh.viewers).forEach(function(uid){clearTimeout(sh.viewers[uid].timer);closePC(sh.viewers[uid].pc)});
  try{sh.stream.getTracks().forEach(function(t){t.stop()})}catch(e){}
  setSlot(s,{sharing:false,viewers:0});
  renderDock();renderStage();
}
function screenConn(s,uid,pc){
  var st=pc.connectionState;
  var v=s.share&&s.share.viewers[uid];
  if(v&&v.pc===pc){
    if(st==='connected')clearTimeout(v.timer);
    else if(st==='failed'||st==='closed')dropViewer(s,uid);
    else if(st==='disconnected')setTimeout(function(){if(s.share&&s.share.viewers[uid]===v&&pc.connectionState!=='connected')dropViewer(s,uid)},8000);
    return;
  }
  var w=s.watching[uid];
  if(w&&w.pc===pc&&(st==='failed'||st==='closed')){stopWatch(s,uid,false);toast('The screen share connection dropped.')}
}

/* ---------- screen share: viewer side ---------- */
function watch(uid){
  var s=S;if(!s||s.watching[uid])return;
  var sid=rand(10);
  s.watching[uid]={state:'asking',sid:sid,pc:null,video:null};
  sendSignal(s,{to:uid,kind:'watch',ch:'screen',sid:sid}).catch(function(){stopWatch(s,uid,false)});
  s.watching[uid].timer=setTimeout(function(){
    var w=s.watching[uid];
    if(w&&w.state!=='live'){stopWatch(s,uid,true);toast('Could not connect to the screen share. Try again.')}
  },20000);
  renderStage();renderTiles();
}
async function screenOffer(s,d){
  var uid=d.from,w=s.watching[uid];
  if(!w||w.sid!==d.sid)return;
  var pc=newPC(s,uid,'screen');w.pc=pc;
  try{
    pc.addTransceiver('video',{direction:'recvonly'});
    await pc.setRemoteDescription({type:'offer',sdp:d.sdp});
    var ans=await pc.createAnswer();
    await pc.setLocalDescription(ans);
    await gathered(pc);
    if(s.left||s.watching[uid]!==w)return;
    await sendSignal(s,{to:uid,kind:'answer',ch:'screen',sid:d.sid,sdp:pc.localDescription.sdp});
  }catch(e){stopWatch(s,uid,true)}
}
function gotVideo(s,uid,st){
  var w=s.watching[uid];if(!w)return;
  clearTimeout(w.timer);
  var v=document.createElement('video');
  v.autoplay=true;v.muted=true;v.playsInline=true;v.srcObject=st;v.className='sharevid';
  v.setAttribute('aria-label','Shared screen');
  w.video=v;w.state='live';
  var pr=v.play();if(pr&&pr.catch)pr.catch(function(){});
  renderStage();renderTiles();
}
function stopWatch(s,uid,tell){
  var w=s.watching[uid];if(!w)return;
  clearTimeout(w.timer);closePC(w.pc);
  if(w.video){try{w.video.pause();w.video.srcObject=null}catch(e){}}
  delete s.watching[uid];
  if(tell&&!s.left)sendSignal(s,{to:uid,kind:'unwatch',ch:'screen',sid:w.sid}).catch(function(){});
  renderStage();renderTiles();
}

/* ---------- leaving ---------- */
async function leave(){
  var s=S;if(!s)return;
  s.left=true;S=null;
  clearInterval(s.beatTimer);clearInterval(s.levelTimer);clearTimeout(s.countTimer);
  if(s.unsubSlots)s.unsubSlots();if(s.unsubSig)s.unsubSig();
  if(s.onHide)window.removeEventListener('pagehide',s.onHide);
  Object.keys(s.peers).forEach(function(uid){var p=s.peers[uid];clearTimeout(p.timer);closePC(p.pc);if(p.audio){try{p.audio.pause();p.audio.srcObject=null}catch(e){}}});
  Object.keys(s.watching).forEach(function(uid){var w=s.watching[uid];clearTimeout(w.timer);closePC(w.pc);if(w.video){try{w.video.srcObject=null}catch(e){}}});
  if(s.share){Object.keys(s.share.viewers).forEach(function(uid){clearTimeout(s.share.viewers[uid].timer);closePC(s.share.viewers[uid].pc)});try{s.share.stream.getTracks().forEach(function(t){t.stop()})}catch(e){}}
  Object.keys(s.lv).forEach(function(uid){try{s.lv[uid].src.disconnect()}catch(e){}});
  endMedia(s);
  renderDock();paintEntry();
  if(s.n){
    try{await deleteDoc(doc(db,'calls',s.cid,'slots',String(s.n)))}catch(e){}
    try{
      var mine=await getDocs(query(collection(db,'calls',s.cid,'signals'),where('from','==',U.uid)));
      await Promise.all(mine.docs.map(function(d){return deleteDoc(d.ref).catch(function(){})}));
    }catch(e){}
  }
}

/* ---------- the call panel ---------- */
function tileFor(s,uid,x){
  var t=el('div','ctile');t.dataset.uid=uid;
  var av=el('span','av');paintAvatar(av,{name:x.name,avatar:x.avatar==='img'?'av:0':x.avatar},56);
  if(x.avatar==='img')profile(uid).then(function(p){if(p&&p.avatar==='img'&&av.isConnected)paintAvatar(av,p,56)});
  t.appendChild(av);
  var nm=el('div','cname',uid===U.uid?x.name+' (you)':x.name);t.appendChild(nm);
  var tags=el('div','ctags');
  var muted=uid===U.uid?s.muted:!!x.muted;
  if(muted)tags.appendChild(el('span','ctag','Muted'));
  if(x.sharing)tags.appendChild(el('span','ctag live','Sharing'));
  var p=s.peers[uid];
  if(uid!==U.uid&&p&&p.state!=='connected')tags.appendChild(el('span','ctag dim',p.state==='failed'?'No connection':'Connecting'));
  if(uid===U.uid&&!s.track)tags.appendChild(el('span','ctag dim','Listening'));
  t.appendChild(tags);
  if(ADMIN&&uid!==U.uid&&x._id){
    var rm=el('button','mini danger','Remove');rm.type='button';
    rm.addEventListener('click',function(){deleteDoc(doc(db,'calls',s.cid,'slots',x._id)).catch(function(){toast('Could not remove them.')})});
    t.appendChild(rm);
  }
  if(uid!==U.uid&&x.sharing){
    var w=s.watching[uid];
    var b=el('button','btn mini',w?(w.state==='live'?'Stop watching':'Connecting'):'Watch screen');b.type='button';
    if(w&&w.state==='asking')b.disabled=true;
    b.addEventListener('click',function(){if(s.watching[uid])stopWatch(s,uid,true);else watch(uid)});
    t.appendChild(b);
  }
  return t;
}
function renderTiles(){
  var s=S;if(!ui.tiles)return;
  ui.tiles.textContent='';
  if(!s)return;
  var list=Object.keys(s.slots).map(function(uid){return s.slots[uid]}).sort(function(a,b){return ms(a.joinedAt)-ms(b.joinedAt)});
  list.forEach(function(x){ui.tiles.appendChild(tileFor(s,x.uid,x))});
  if(ui.count)ui.count.textContent=pad(list.length)+' / '+MAXP;
}
function renderStage(){
  var s=S;if(!ui.stage)return;
  ui.stage.textContent='';
  if(!s){ui.stage.hidden=true;var h0=document.querySelector('section.room');if(h0)h0.classList.remove('stage-on');return}
  var any=false;
  if(s.share){
    any=true;
    var c=el('div','stagecard');
    var n=Object.keys(s.share.viewers).length;
    c.appendChild(el('span','chip livebadge','LIVE'));
    c.appendChild(el('span','cb-text','You are sharing your screen. '+n+' watching. Nothing is recorded.'));
    var b=el('button','btn','Stop sharing');b.type='button';b.addEventListener('click',stopShare);c.appendChild(b);
    ui.stage.appendChild(c);
  }
  Object.keys(s.watching).forEach(function(uid){
    var w=s.watching[uid],x=s.slots[uid];
    any=true;
    var box=el('div','stagebox');
    var top=el('div','stagetop');
    top.appendChild(el('span','chip livebadge','LIVE'));
    top.appendChild(el('span','cb-text',(x?x.name:'A member')+' is sharing their screen'));
    var bs=el('button','btn btn-ghost mini','Stop watching');bs.type='button';bs.addEventListener('click',function(){stopWatch(s,uid,true)});top.appendChild(bs);
    if(w.video&&w.video.requestFullscreen){var bf=el('button','btn btn-ghost mini','Full screen');bf.type='button';bf.addEventListener('click',function(){try{w.video.requestFullscreen()}catch(e){}});top.appendChild(bf)}
    box.appendChild(top);
    if(w.video)box.appendChild(w.video);
    else box.appendChild(el('div','stagewait','Connecting to the shared screen'));
    ui.stage.appendChild(box);
  });
  ui.stage.hidden=!any;
  var host=document.querySelector('section.room');if(host)host.classList.toggle('stage-on',any&&!(ui.dock&&ui.dock.classList.contains('min')));
}
function renderDock(){
  var d=ui.dock;if(!d)return;
  var s=S;
  d.hidden=!s;
  var hh=document.querySelector('section.room');if(hh)hh.classList.toggle('incall',!!s);
  if(!s){if(ui.stage)ui.stage.textContent='';return}
  ui.name.textContent=s.label;
  ui.mute.textContent=s.muted?'Unmute':'Mute';
  ui.mute.classList.toggle('on',s.muted);
  ui.mute.disabled=!s.track;
  ui.deaf.textContent=s.deaf?'Undeafen':'Deafen';
  ui.deaf.classList.toggle('on',s.deaf);
  ui.share.hidden=!canShare();
  ui.share.textContent=s.share?'Stop sharing':'Share screen';
  ui.share.classList.toggle('on',!!s.share);
  ui.sound.hidden=!s.needSound;
  ui.back.hidden=cur.room===s.room;
  renderTiles();renderStage();
}

function buildDock(){
  var host=document.querySelector('section.room');
  if(!host||ui.dock)return;
  ui.btn=$('callbtn');
  var d=el('div','calldock');d.hidden=true;d.setAttribute('role','region');d.setAttribute('aria-label','Voice call');
  var top=el('div','cd-top');
  top.appendChild(el('span','chip livebadge','VOICE'));
  ui.name=el('b','cd-name','');top.appendChild(ui.name);
  ui.count=el('span','cd-count','');top.appendChild(ui.count);
  top.appendChild(el('span','chip','Not recorded'));
  ui.min=el('button','btn btn-ghost mini','Smaller');ui.min.type='button';
  ui.min.addEventListener('click',function(){d.classList.toggle('min');ui.min.textContent=d.classList.contains('min')?'Bigger':'Smaller';renderStage()});
  ui.back=el('button','btn btn-ghost mini','Go to this chat');ui.back.type='button';
  ui.back.addEventListener('click',function(){if(S&&ctx.openRoom)ctx.openRoom(S.room)});top.appendChild(ui.back);top.appendChild(ui.min);
  d.appendChild(top);
  ui.tiles=el('div','cd-tiles');d.appendChild(ui.tiles);
  ui.stage=el('div','cd-stage');ui.stage.hidden=true;d.appendChild(ui.stage);
  var c=el('div','cd-ctrl');
  ui.mute=el('button','btn btn-ghost','Mute');ui.mute.type='button';ui.mute.addEventListener('click',toggleMute);
  ui.deaf=el('button','btn btn-ghost','Deafen');ui.deaf.type='button';ui.deaf.addEventListener('click',toggleDeaf);
  ui.share=el('button','btn btn-ghost','Share screen');ui.share.type='button';ui.share.addEventListener('click',function(){S&&S.share?stopShare():startShare()});
  ui.sound=el('button','btn','Tap to enable sound');ui.sound.type='button';ui.sound.hidden=true;ui.sound.addEventListener('click',enableSound);
  ui.leave=el('button','btn','Leave call');ui.leave.type='button';ui.leave.addEventListener('click',leave);
  [ui.mute,ui.deaf,ui.share,ui.sound,ui.leave].forEach(function(b){c.appendChild(b)});
  d.appendChild(c);
  host.insertBefore(d,host.firstChild);
  ui.dock=d;
  var bar=el('div','callbar');bar.hidden=true;ui.bar=bar;
  var head=host.querySelector('.rhead');
  if(head&&head.nextSibling)host.insertBefore(bar,head.nextSibling);else host.appendChild(bar);
  if(ui.btn)ui.btn.addEventListener('click',join);
}

/* ---------- what chat.js calls ---------- */
var ctx={};
export function initCalls(c){ctx=c||{};buildDock()}
export function setUser(u,p,admin){
  if(S&&(!u||(U&&u.uid!==U.uid)))leave();
  U=u;P0=p;ADMIN=!!admin;
  if(!U){cur={cid:null,room:null,label:''};if(bannerUnsub){bannerUnsub();bannerUnsub=null}bannerSlots=[]}
  else if(cur.cid&&!bannerUnsub)watchRoom();
  paintEntry();
}
export function setRoom(room,cid,label){
  cur={cid:cid||null,room:room,label:label||''};
  buildDock();
  watchRoom();
  if(S)renderDock();
}
export function inCall(){return !!S}
