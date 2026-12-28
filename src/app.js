(function(){
'use strict';
var $=function(i){return document.getElementById(i)}, au=$('audio'), cv=$('wave');
var songs=[], cur=null, mem={}, db=null, url=null, loadNo=0;
var playing=false, timer=null, lastT=0, zoom=false, drag=null, view=[0,1], wake=null;
var MIN=0.3, mrs=[], stored=[], key=null, manifest=null, ready=false;
var dir='', dirList=[], lists=[], queue={name:'전체 곡',ids:null}, sel=new Set(), tab='all', openPl=null, nextUp=null, primed=false;
var prefs={mode:'list',gap:0,mvol:70};try{Object.assign(prefs,JSON.parse(localStorage.getItem('loop-prefs')||'{}'))}catch(e){}
if(['sec','one','list'].indexOf(prefs.mode)<0)prefs.mode='list';
function savePrefs(){try{localStorage.setItem('loop-prefs',JSON.stringify(prefs))}catch(e){}}
var enc=new TextEncoder(), dec=new TextDecoder();

/* ---------- 저장소 (기기 안 IndexedDB) ---------- */
function openDB(){return new Promise(function(ok){
  try{var r=indexedDB.open('loop-practice',1);
    r.onupgradeneeded=function(){r.result.createObjectStore('songs',{keyPath:'id'});r.result.createObjectStore('files')};
    r.onsuccess=function(){ok(r.result)}; r.onerror=function(){ok(null)};
  }catch(e){ok(null)}
})}
function tx(stores,mode,fn){return new Promise(function(ok,no){
  var t=db.transaction(stores,mode),q=fn(t);
  t.oncomplete=function(){ok(q&&q.result)}; t.onerror=t.onabort=function(){no(t.error)};
})}
function save(s){if(db&&!mem[s.id])return tx(['songs'],'readwrite',function(t){t.objectStore('songs').put(s)}).catch(function(){say('저장하지 못했습니다. 기기 저장 공간을 확인해 주세요.')})}
function getFile(id){return !db||mem[id]?Promise.resolve(mem[id]):tx(['files'],'readonly',function(t){return t.objectStore('files').get(id)})}

function say(t){$('msg').textContent=t;$('msg').hidden=!t}
function fmt(t){t=Math.max(0,Math.round(t*10)/10);var m=Math.floor(t/60),s=(t-m*60).toFixed(1);return m+':'+(s<10?'0':'')+s}
function clamp(v,a,b){return Math.min(b,Math.max(a,v))}

/* ---------- 곡 추가 ---------- */
var TYPES={mp3:'audio/mpeg',m4a:'audio/mp4',aac:'audio/aac',wav:'audio/wav',flac:'audio/flac'};
$('file').onchange=async function(){
  var fs=[].slice.call(this.files);this.value='';if(!fs.length)return;
  say('');var bad=[],temp=false;
  for(var i=0;i<fs.length;i++){
    var f=fs[i],ext=(f.name.split('.').pop()||'').toLowerCase();
    try{
      var blob=new Blob([await f.arrayBuffer()],{type:f.type||TYPES[ext]||''});
      var d=await probe(blob);
      var s={id:Date.now().toString(36)+Math.random().toString(36).slice(2,7),title:f.name.replace(/\.[^.]+$/,'').normalize('NFC'),
        order:songs.reduce(function(m,x){return Math.max(m,x.order)},0)+1,dur:d,a:0,b:d,rate:1,gap:0,secs:[],peaks:null};
      if(db){try{await tx(['songs','files'],'readwrite',function(t){t.objectStore('songs').put(s);t.objectStore('files').put(blob,s.id)})}
        catch(e){mem[s.id]=blob;temp=true}}
      else{mem[s.id]=blob;temp=true}
      songs.push(s);renderList();
    }catch(e){bad.push(f.name)}
  }
  var m=[];
  if(bad.length)m.push('재생할 수 없는 파일입니다: '+bad.join(', ')+'. mp3나 m4a로 바꿔서 추가해 주세요.');
  if(temp)m.push('기기에 저장하지 못한 곡이 있습니다. 이 화면을 닫으면 다시 추가해야 합니다.');
  say(m.join(' '));
  if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(function(){});
};
function probe(blob){return new Promise(function(ok,no){
  var a=new Audio(),u=URL.createObjectURL(blob),t=setTimeout(function(){end();no()},15000);
  function end(){clearTimeout(t);URL.revokeObjectURL(u)}
  a.preload='metadata';
  a.onloadedmetadata=function(){var d=a.duration;end();isFinite(d)&&d>0?ok(d):no()};
  a.onerror=function(){end();no()};a.src=u;a.load();
})}

/* ---------- 곡 목록과 재생목록 ---------- */
function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
function allSongs(){return mrs.concat(songs)}
function dirOf(s){return s.shared?s.dir||'분류 없음':'내 파일'}
function groups(){
  var o=dirList.map(function(n){return {name:n,songs:[]}});
  allSongs().forEach(function(s){var n=dirOf(s),g=o.find(function(x){return x.name===n});if(!g)o.push(g={name:n,songs:[]});g.songs.push(s)});
  return o;
}
function query(){return $('find').value.trim().normalize('NFC').toLowerCase()}
function shown(){
  var q=query();
  return allSongs().filter(function(s){return q?q.split(/\s+/).every(function(w){return s.title.normalize('NFC').toLowerCase().indexOf(w)>=0}):!dir||dirOf(s)===dir});
}
function byId(id){return allSongs().find(function(s){return s.id===id})}
function resolve(ids){return ids?ids.map(byId).filter(Boolean):allSongs()}
function saveLists(){put('__lists',lists).catch(function(){say('재생목록을 저장하지 못했습니다. 이 화면을 닫으면 사라질 수 있습니다.')})}
function songBtn(s,q){
  var b=el('button'),own=s.shared?'':' (내 파일)';
  b.append(el('span','t',s.title+own),el('span','d',fmt(s.dur).split('.')[0]));
  b.setAttribute('aria-current',String(s===cur));
  b.onclick=function(){queue=q;openSong(s,true)};return b;
}
function renderList(){
  songs.sort(function(x,y){return x.order-y.order});
  [].forEach.call($('tabs').children,function(b){b.setAttribute('aria-pressed',String(b.dataset.t===tab))});
  $('allPane').hidden=tab!=='all';$('plPane').hidden=tab!=='pl';
  var ul=$('all');ul.textContent='';
  var gs=groups(),q0=query();
  if(dir&&!gs.some(function(g){return g.name===dir}))dir='';
  var ds=$('dirs');ds.textContent='';
  [{name:'',songs:allSongs()}].concat(gs).forEach(function(g){
    var li=el('li'),b=el('button'),v=document.createElementNS('http://www.w3.org/2000/svg','svg'),u=document.createElementNS('http://www.w3.org/2000/svg','use');
    u.setAttribute('href','#i-dir');v.setAttribute('aria-hidden','true');v.append(u);
    b.append(v,el('span','t',g.name||'전체 곡'),el('span','n',g.songs.length));b.setAttribute('aria-current',String(!q0&&g.name===dir));
    b.onclick=function(){dir=g.name;$('find').value='';renderList()};li.append(b);ds.append(li);
  });
  var show=shown(),heads=!dir&&!q0&&gs.filter(function(g){return g.songs.length}).length>1,prev=null;
  $('dn').textContent=(q0?'찾은 곡':dir||'전체 곡')+' '+show.length;
  $('ckAll').hidden=!show.length;$('ckAll').textContent=show.length&&show.every(function(s){return sel.has(s.id)})?'선택 해제':'모두 선택';
  if(!show.length)ul.append(el('li','none',q0?'맞는 곡이 없습니다.':'이 폴더에는 아직 곡이 없습니다.'));
  var q=q0?{name:'찾은 곡',ids:show.map(function(s){return s.id})}:dir?{name:dir,ids:show.map(function(s){return s.id})}:{name:'전체 곡',ids:null};
  show.forEach(function(s){
    if(heads&&dirOf(s)!==prev){prev=dirOf(s);ul.append(el('li','hd',prev))}
    var li=el('li'),l=el('label','ck'),c=el('input');c.type='checkbox';c.checked=sel.has(s.id);c.setAttribute('aria-label',s.title+' 선택');
    c.onchange=function(){c.checked?sel.add(s.id):sel.delete(s.id);renderBar();$('ckAll').textContent=show.every(function(x){return sel.has(x.id)})?'선택 해제':'모두 선택'};
    l.append(c);li.append(l,songBtn(s,q));ul.append(li);
  });
  ul=$('pls');ul.textContent='';
  if(!openPl)lists.forEach(function(p){
    var li=el('li'),b=el('button'),g=el('button','sm','재생'),n=resolve(p.ids).length;
    b.append(el('span','t',p.name),el('span','d',n+'곡'));b.onclick=function(){openPl=p;renderList()};
    g.disabled=!n;g.setAttribute('aria-label',p.name+' 재생');g.onclick=function(){playList(p)};li.append(b,g);ul.append(li);
  });
  $('plEmpty').hidden=lists.length>0;$('plHead').hidden=!openPl;
  ul=$('plSongs');ul.textContent='';
  if(openPl){
    var arr=resolve(openPl.ids);$('plTitle').textContent=openPl.name;$('plPlay').disabled=!arr.length;
    arr.forEach(function(s,i){
      var li=el('li'),u=el('button','sm','위로'),x=el('button','sm','빼기');u.disabled=!i;
      u.setAttribute('aria-label',s.title+' 위로');x.setAttribute('aria-label',s.title+' 빼기');
      u.onclick=function(){var a=openPl.ids,k=a.indexOf(s.id),j=a.indexOf(arr[i-1].id);a[k]=arr[i-1].id;a[j]=s.id;nextUp=null;saveLists();renderList()};
      x.onclick=function(){openPl.ids.splice(openPl.ids.indexOf(s.id),1);nextUp=null;saveLists();renderList()};
      li.append(songBtn(s,openPl),u,x);ul.append(li);
    });
  }
  renderBar();renderQueue();
}
function renderQueue(){
  if(!cur)return;var a=resolve(queue.ids),ul=$('queue'),on=null;ul.textContent='';
  $('qName').textContent=queue.name;$('qN').textContent=a.length+'곡';
  a.forEach(function(s,i){
    var li=el('li'),b=songBtn(s,queue);b.prepend(el('span','n',s===cur?'▶':String(i+1)));
    if(s===cur)on=li;li.append(b);ul.append(li);
  });
  if(on)ul.scrollTop=on.offsetTop-ul.offsetTop-59;
}
function renderBar(){
  $('bar').hidden=!sel.size;$('selN').textContent=sel.size+'곡 선택';
  var t=$('target'),v=t.value;t.textContent='';
  t.append(new Option('새 재생목록 만들기',''));lists.forEach(function(p){t.append(new Option(p.name+'에 추가',p.id))});
  t.value=v;if(t.selectedIndex<0)t.value='';t.hidden=!lists.length;$('plName').hidden=!!t.value;
}
function playList(p){
  var a=resolve(p.ids);if(!a.length)return;
  queue=p;setMode('list');openSong(a[0],true);
}
[].forEach.call($('tabs').children,function(b){b.onclick=function(){tab=b.dataset.t;openPl=null;resetPlDel();renderList()}});
$('target').onchange=function(){$('plName').hidden=!!this.value};
$('find').oninput=function(){renderList()};
$('ckAll').onclick=function(){var a=shown(),all=a.every(function(s){return sel.has(s.id)});a.forEach(function(s){all?sel.delete(s.id):sel.add(s.id)});renderList()};
$('selX').onclick=function(){sel.clear();renderList()};
$('bar').onsubmit=function(e){
  e.preventDefault();var id=$('target').value,p=lists.find(function(x){return x.id===id});
  if(!p){p={id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),name:$('plName').value.trim()||'재생목록 '+(lists.length+1),ids:[]};lists.push(p)}
  allSongs().forEach(function(s){if(sel.has(s.id)&&p.ids.indexOf(s.id)<0)p.ids.push(s.id)});
  sel.clear();$('plName').value='';$('target').value='';nextUp=null;saveLists();tab='pl';openPl=p;renderList();scrollTo(0,0);
};
$('plBack').onclick=function(){openPl=null;resetPlDel();renderList()};
$('plPlay').onclick=function(){playList(openPl)};
$('plAdd').onclick=function(){var id=openPl.id;tab='all';openPl=null;renderList();$('target').value=id;$('plName').hidden=true;say('담을 곡을 체크해 주세요.');setTimeout(function(){if($('msg').textContent==='담을 곡을 체크해 주세요.')say('')},4000)};
var plT;function resetPlDel(){clearTimeout(plT);delete $('plDel').dataset.sure;$('plDel').textContent='목록 삭제'}
$('plDel').onclick=function(){
  if(!this.dataset.sure){this.dataset.sure=1;this.textContent='정말 삭제';plT=setTimeout(resetPlDel,3000);return}
  resetPlDel();lists.splice(lists.indexOf(openPl),1);if(queue===openPl){queue={name:'전체 곡',ids:null};nextUp=null;renderFrom()}
  openPl=null;saveLists();renderList();
};

/* ---------- 극단 MR (암호화된 파일) ---------- */
function unb64(x){return Uint8Array.from(atob(x),function(c){return c.charCodeAt(0)})}
async function derive(pw,m){
  var k=await crypto.subtle.importKey('raw',enc.encode(pw.trim().normalize('NFC')),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:unb64(m.salt),iterations:m.iter},k,{name:'AES-GCM',length:256},false,['decrypt']);
}
function unseal(k,u,aad){return crypto.subtle.decrypt({name:'AES-GCM',iv:u.subarray(0,12),additionalData:enc.encode(aad)},k,u.subarray(12))}
function put(id,v){return db?tx(['files'],'readwrite',function(t){t.objectStore('files').put(v,id)}):Promise.reject()}
function drop(id){return db?tx(['files'],'readwrite',function(t){t.objectStore('files').delete(id)}).catch(function(){}):Promise.resolve()}
async function unlock(k){
  var man=JSON.parse(dec.decode(await unseal(k,unb64(manifest.data),'manifest'))),list=man.songs;
  key=k;dirList=man.dirs||[];
  mrs=list.map(function(m,i){
    var id='r-'+m.f,s=stored.find(function(x){return x.id===id})||{id:id,shared:true,f:m.f,dur:m.dur,type:m.type,a:0,b:m.dur,rate:1,gap:0,secs:[],peaks:null};
    s.title=m.title;s.order=i;s.dir=m.dir||'';save(s);return s;
  });
  stored.forEach(function(x){if(mrs.indexOf(x)<0&&db)tx(['songs','files'],'readwrite',function(t){t.objectStore('songs').delete(x.id);t.objectStore('files').delete(x.id)}).catch(function(){})});
  stored=mrs.slice();showApp();
}
function showApp(){$('login').hidden=true;$('app').hidden=false;loginSay('');renderList()}
function showLogin(t){$('app').hidden=true;$('mini').hidden=true;$('login').hidden=false;$('pwForm').hidden=!manifest;loginSay(t||'')}
function loginSay(t){$('loginMsg').textContent=t;$('loginMsg').hidden=!t}
async function initShared(){
  if(!window.crypto||!crypto.subtle){showLogin('이 브라우저에서는 열 수 없습니다. 최신 사파리나 크롬에서 열어 주세요.');return}
  var saved=null;
  if(db)try{saved=await getFile('__key');lists=await getFile('__lists')||[]}catch(e){}
  try{var r=await fetch('songs/songs.json',{cache:'no-cache'});if(r.ok)manifest=await r.json();else if(r.status===404){showLogin('아직 등록된 MR이 없습니다. 관리자가 곡을 올리면 로그인할 수 있습니다.');return}else throw 0}
  catch(e){
    if(saved){key=saved.key;mrs=stored.slice().sort(function(x,y){return x.order-y.order});showApp()}
    else showLogin('서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.');
    return;
  }
  if(saved&&saved.salt===manifest.salt)try{await unlock(saved.key);return}catch(e){}
  showLogin();
}
$('pwForm').onsubmit=async function(e){
  e.preventDefault();if(!$('pw').value.trim())return;
  loginSay('');$('pwGo').disabled=true;$('pwGo').textContent='확인 중';
  try{
    var k=await derive($('pw').value,manifest);await unlock(k);$('pw').value='';
    if($('keep').checked)put('__key',{key:k,salt:manifest.salt}).catch(function(){});
    if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(function(){});
  }catch(x){loginSay('비밀번호가 맞지 않습니다. 다시 입력해 주세요.')}
  $('pwGo').disabled=false;$('pwGo').textContent='로그인';
};
$('logout').onclick=async function(){
  closeSong();sel.clear();$('find').value='';dir='';dirList=[];key=null;nextUp=null;var old=mrs;mrs=[];
  await drop('__key');for(var i=0;i<old.length;i++)await drop(old[i].id);
  if(manifest)showLogin();else location.reload();
};
async function getShared(s,prog,again){
  var aad='song:'+s.f,c=null;
  try{c=db&&await getFile(s.id)}catch(e){}
  if(c)try{return new Blob([await unseal(key,new Uint8Array(c),aad)],{type:s.type})}catch(e){}
  var r=await fetch('songs/'+s.f+'.bin',{cache:again?'reload':'default'});if(!r.ok)throw new Error('http');
  var total=+r.headers.get('content-length')||0,rd=r.body.getReader(),parts=[],n=0;
  for(;;){var x=await rd.read();if(x.done)break;parts.push(x.value);n+=x.value.length;if(total)prog(Math.min(99,Math.round(n/total*100)))}
  var u=new Uint8Array(n),o=0;parts.forEach(function(p){u.set(p,o);o+=p.length});
  var plain;try{plain=await unseal(key,u,aad)}catch(e){if(again)throw e;return getShared(s,prog,true)}
  put(s.id,u.buffer).catch(function(){});
  return new Blob([plain],{type:s.type});
}
function closeSong(){
  pause();loadNo++;cur=null;ready=false;au.removeAttribute('src');au.load();
  $('player').hidden=true;$('empty').hidden=false;document.body.classList.remove('open','has');$('mini').hidden=true;
}
function renderFrom(){var a=resolve(queue.ids),i=a.indexOf(cur);$('from').textContent=queue.name+(i<0?'':' '+(i+1)+' / '+a.length)}
function beginAt(){return prefs.mode==='sec'?cur.a:0}
function fetchSong(s,prog){return s.shared?getShared(s,prog):getFile(s.id)}
/* iOS는 손가락으로 누른 순간에 한 번 재생해 두어야 이후 자동 재생을 허용함 */
function prime(){
  if(primed)return;primed=true;
  var h=new Uint8Array(44+80),d=new DataView(h.buffer);h.fill(128,44);
  h.set(enc.encode('RIFF'),0);d.setUint32(4,116,true);h.set(enc.encode('WAVEfmt '),8);d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,8000,true);d.setUint32(28,8000,true);d.setUint16(32,1,true);d.setUint16(34,8,true);h.set(enc.encode('data'),36);d.setUint32(40,80,true);
  au.src=URL.createObjectURL(new Blob([h],{type:'audio/wav'}));var p=au.play();if(p)p.catch(function(){});
}
async function openSong(s,play,stay){
  if(!stay){document.body.classList.add('open');scrollTo(0,0)}
  if(s===cur&&ready){renderFrom();renderList();if(play){seek(beginAt());start()}return}
  pause();if(play&&!stay){prime();if(s.met&&s.met.on)metInit()}
  var no=++loadNo;cur=s;zoom=false;ready=false;lastT=beginAt();ui();say('');
  $('del').hidden=!!s.shared;$('zoom').setAttribute('aria-pressed','false');
  $('empty').hidden=true;$('player').hidden=false;$('title').textContent=$('miniT').textContent=s.title;
  $('mini').hidden=false;document.body.classList.add('has');
  $('rate').value=String(s.rate);if(!$('rate').value)$('rate').value='1';
  resetDel();metStop();taps=[];tapNote();renderMet();renderFrom();renderList();renderSecs();renderAB();
  var blob;
  try{blob=nextUp&&nextUp.id===s.id?nextUp.blob:await fetchSong(s,function(p){if(no===loadNo)$('play').textContent='받는 중 '+p+'%'})}catch(e){}
  if(no!==loadNo)return;
  if(!blob){closeSong();renderList();say(s.shared?'MR을 불러오지 못했습니다. 인터넷 연결을 확인하고 곡을 다시 눌러 주세요.':'저장된 파일을 찾지 못했습니다. 파일을 다시 추가해 주세요.');return}
  nextUp=null;if(url)URL.revokeObjectURL(url);
  url=URL.createObjectURL(blob);
  au.onloadedmetadata=function(){if(no!==loadNo||ready)return;ready=true;ui();applyRate();seek(beginAt());media();if(play)start();prefetch()};
  au.src=url;au.load();
  if(!s.peaks){var p=await makePeaks(blob);if(p){s.peaks=p;save(s)}draw()}
}
function neighbor(d){var a=resolve(queue.ids),i=a.indexOf(cur);return a.length?a[i<0?0:(i+d+a.length)%a.length]:null}
async function prefetch(){
  if(prefs.mode!=='list'||!cur)return;var n=neighbor(1);if(!n||n===cur||(nextUp&&nextUp.id===n.id))return;
  try{var b=await fetchSong(n,function(){});if(b&&neighbor(1)===n)nextUp={id:n.id,blob:b}}catch(e){}
}
function advance(d){var n=neighbor(d);if(!n)return pause();if(n===cur){seek(beginAt());start()}else openSong(n,true,true)}
function media(){
  var m=navigator.mediaSession;if(!m||!window.MediaMetadata)return;
  try{m.metadata=new MediaMetadata({title:cur.title,artist:queue.name});
    m.setActionHandler('play',start);m.setActionHandler('pause',pause);
    m.setActionHandler('previoustrack',function(){$('prev').click()});m.setActionHandler('nexttrack',function(){advance(1)})}catch(e){}
}
async function makePeaks(blob){
  try{
    var C=window.OfflineAudioContext||window.webkitOfflineAudioContext;
    var buf=await new C(1,1,8000).decodeAudioData(await blob.arrayBuffer());
    var x=buf.getChannelData(0),n=1600,o=new Array(n),step=x.length/n,mx=0.01;
    for(var i=0;i<n;i++){var m=0;for(var j=Math.floor(i*step),e=Math.floor((i+1)*step);j<e;j++){var v=Math.abs(x[j]);if(v>m)m=v}o[i]=m;if(m>mx)mx=m}
    return o.map(function(v){return Math.round(v/mx*100)/100});
  }catch(e){return null}
}

/* ---------- 재생과 반복 ---------- */
function applyRate(){metStop();au.preservesPitch=au.webkitPreservesPitch=true;au.defaultPlaybackRate=au.playbackRate=cur.rate}
function seek(t){metStop();lastT=clamp(t,0,cur.dur);try{au.currentTime=lastT}catch(e){}draw()}
function start(){
  if(!cur||!ready)return;clearTimeout(timer);timer=null;playing=true;ui();if(cur.met&&cur.met.on)metInit();
  if(au.ended||au.currentTime>=cur.dur-.05)seek(beginAt());
  var p=au.play();if(p)p.catch(function(e){if(e&&e.name==='AbortError')return;pause();say('재생을 시작하지 못했습니다. 재생 버튼을 다시 눌러 주세요.')});
  lock();
}
function pause(){clearTimeout(timer);timer=null;playing=false;metStop();au.pause();ui();if(wake){wake.release().catch(function(){});wake=null}}
function ui(){$('play').disabled=$('miniP').disabled=!ready;$('play').textContent=!ready?'불러오는 중':playing?'멈춤':'재생';$('miniP').textContent=playing?'멈춤':'재생'}
/* 끝에 닿았을 때: 구간 처음 / 곡 처음 / 다음 곡 */
function wrap(){
  var list=prefs.mode==='list';
  if(prefs.gap>0){
    au.pause();if(!list)seek(beginAt());clearTimeout(timer);
    timer=setTimeout(function(){timer=null;if(playing)list?advance(1):start()},prefs.gap*1000);
  }else if(list)advance(1);
  else{seek(beginAt());if(au.paused)au.play().catch(function(){pause()})}
}
function tick(){
  if(!cur||!ready||!playing||timer||au.seeking)return;
  var t=au.currentTime;
  if(prefs.mode==='sec'&&lastT<cur.b&&t>=cur.b-.015){wrap();return}
  lastT=t;
}
function frame(){tick();if(playing)draw();if(cur)drawMet();requestAnimationFrame(frame)}
setInterval(tick,40);
au.onended=function(){if(playing&&ready&&!timer)wrap()};
au.onpause=function(){if(playing&&!timer&&!au.ended)setTimeout(function(){if(playing&&!timer&&au.paused&&!au.ended)pause()},200)};
async function lock(){try{if(navigator.wakeLock&&!wake){wake=await navigator.wakeLock.request('screen');wake.onrelease=function(){wake=null};if(!playing)pause()}}catch(e){}}
document.addEventListener('visibilitychange',function(){if(!document.hidden&&playing)lock()});

/* ---------- 구간 ---------- */
function region(a,b){
  var inside=lastT<cur.b;
  cur.a=clamp(a,0,cur.dur-MIN);cur.b=clamp(b,cur.a+MIN,cur.dur);
  renderAB();
  if(prefs.mode==='sec'&&playing&&inside&&au.currentTime>=cur.b)seek(cur.a);
  draw();
}
function moveA(t){t=clamp(t,0,cur.dur-MIN);region(t,cur.b-t<MIN?cur.dur:cur.b)}
function moveB(t){t=clamp(t,MIN,cur.dur);region(t-cur.a<MIN?0:cur.a,t)}
function renderAB(){$('aV').textContent=fmt(cur.a);$('bV').textContent=fmt(cur.b);$('dur').textContent='전체 '+fmt(cur.dur);cv.setAttribute('aria-valuemax',Math.round(cur.dur));if(!drag)setView()}
function setView(){
  if(!zoom){view=[0,cur.dur];return}
  var p=Math.max(1.5,(cur.b-cur.a)*.25);view=[Math.max(0,cur.a-p),Math.min(cur.dur,cur.b+p)];
}
$('setA').onclick=function(){moveA(au.currentTime);save(cur)};
$('setB').onclick=function(){moveB(au.currentTime);seek(cur.a);save(cur)};
[].forEach.call(document.querySelectorAll('.nudge'),function(box){
  [-1,-.1,.1,1].forEach(function(d){
    var b=document.createElement('button');b.textContent=(d>0?'+':'−')+Math.abs(d);
    b.setAttribute('aria-label',(box.dataset.k==='a'?'시작점 ':'끝점 ')+Math.abs(d)+'초 '+(d>0?'뒤로':'앞으로'));
    b.onclick=function(){box.dataset.k==='a'?region(Math.min(cur.a+d,cur.b-MIN),cur.b):region(cur.a,cur.b+d);save(cur)};
    box.append(b);
  });
});
$('play').onclick=function(){playing?pause():start()};
$('toA').onclick=function(){seek(cur.a);if(playing)start()};
function setMode(m){
  prefs.mode=m;savePrefs();
  [].forEach.call($('modes').children,function(b){b.setAttribute('aria-pressed',String(b.dataset.m===m))});
  $('secTools').hidden=m!=='sec';if(m!=='sec')zoom=false;$('zoom').setAttribute('aria-pressed',String(zoom));
  if(cur){setView();draw();if(ready)prefetch()}
}
[].forEach.call($('modes').children,function(b){b.onclick=function(){setMode(b.dataset.m)}});
$('gap').value=String(prefs.gap);if(!$('gap').value){prefs.gap=0;$('gap').value='0'}
setMode(prefs.mode);
$('prev').onclick=function(){if(ready&&au.currentTime-beginAt()>3){seek(beginAt());return}advance(-1)};
$('next').onclick=function(){advance(1)};
$('miniP').onclick=function(){playing?pause():start()};
$('miniT').onclick=function(){document.body.classList.add('open');scrollTo(0,0);draw()};
$('zoom').onclick=function(){zoom=!zoom;this.setAttribute('aria-pressed',String(zoom));setView();draw()};
$('whole').onclick=function(){region(0,cur.dur);save(cur)};
$('rate').onchange=function(){cur.rate=+this.value;applyRate();save(cur)};
$('gap').onchange=function(){prefs.gap=+this.value;savePrefs()};
$('back').onclick=function(){document.body.classList.remove('open')};

/* ---------- 메트로놈 (노래 위치에 맞춰 울림) ---------- */
var ac=null,gain=null,ticks=[],anchor=null,nextK=null,taps=[];
function met(){return cur.met||(cur.met={on:false,bpm:120,beats:4,off:0})}
function metInit(){
  if(!ac){
    try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch(e){}
    var C=window.AudioContext||window.webkitAudioContext;if(!C)return;
    ac=new C();gain=ac.createGain();gain.connect(ac.destination);setVol();
  }
  if(ac.state!=='running')ac.resume().catch(function(){});
}
function setVol(){if(gain){var v=prefs.mvol/100;gain.gain.value=v*v*1.6}}
function metStop(){
  if(ac)ticks.forEach(function(x){if(x.at>ac.currentTime)try{x.o.stop(0)}catch(e){}});
  ticks=[];anchor=null;nextK=null;
}
function click(at,strong){
  var o=ac.createOscillator(),g=ac.createGain();o.type='square';o.frequency.value=strong?1760:1100;
  g.gain.setValueAtTime(strong?.55:.32,at);g.gain.exponentialRampToValueAtTime(.001,at+.05);
  o.connect(g);g.connect(gain);o.start(at);o.stop(at+.06);ticks.push({o:o,at:at});
}
function metTick(){
  if(!cur||!cur.met||!cur.met.on||!ac||ac.state!=='running'||!playing||!ready||timer||au.paused||au.seeking||au.readyState<3){if(anchor!==null)metStop();return}
  var m=cur.met,now=ac.currentTime,t=au.currentTime,r=au.playbackRate,per=60/m.bpm,lat=Math.min(.3,ac.outputLatency||ac.baseLatency||0);
  /* anchor = 노래 0초에 해당하는 오디오 시계. 흔들림은 부드럽게, 이동은 즉시 반영 */
  var a=now-t/r;
  if(anchor===null||Math.abs(a-anchor)>.06){metStop();anchor=a;nextK=Math.ceil((t-.03-m.off)/per)}
  else anchor+=(a-anchor)*.08;
  var end=t+((document.hidden?1.3:.13)+lat)*r,lim=prefs.mode==='sec'&&t<cur.b?cur.b-.02:cur.dur;
  for(var n=0;n<40;n++){
    var b=m.off+nextK*per;if(b>end||b>=lim)break;
    if(b>=0)click(Math.max(now,anchor+b/r-lat),((nextK%m.beats)+m.beats)%m.beats===0);
    nextK++;
  }
  if(ticks.length>60)ticks=ticks.filter(function(x){return x.at>now-.2});
}
setInterval(metTick,25);
function renderMet(){
  var m=met();$('metOn').textContent=m.on?'켜짐':'꺼짐';$('metOn').setAttribute('aria-pressed',String(m.on));$('metBody').hidden=!m.on;
  $('bpm').value=m.bpm;$('beats').value=String(m.beats);$('mvol').value=prefs.mvol;
  var d=$('dots');d.textContent='';if(m.on)for(var i=0;i<m.beats;i++)d.append(el('i'));
}
function drawMet(){
  var d=$('dots').children;if(!d.length)return;var m=cur.met,k=-1;
  if(playing&&!timer&&!au.paused){k=Math.floor((au.currentTime-m.off)*m.bpm/60+.001);k=((k%m.beats)+m.beats)%m.beats}
  for(var i=0;i<d.length;i++)d[i].className=i===k?'on':'';
}
function metSet(o){Object.assign(met(),o);metStop();renderMet();save(cur)}
function setBpm(v){if(!isFinite(v)||v<=0){renderMet();return}metSet({bpm:Math.round(clamp(v,30,300)*10)/10})}
$('metOn').onclick=function(){metInit();metSet({on:!met().on});taps=[];tapNote()};
$('bpm').onchange=function(){setBpm(+this.value)};
$('bpmD').onclick=function(){setBpm(met().bpm-1)};
$('bpmU').onclick=function(){setBpm(met().bpm+1)};
$('beats').onchange=function(){metSet({beats:+this.value})};
$('offD').onclick=function(){metSet({off:met().off-.02})};
$('offU').onclick=function(){metSet({off:met().off+.02})};
$('one').onclick=function(){metSet({off:au.currentTime})};
$('mvol').oninput=function(){prefs.mvol=+this.value;setVol();savePrefs()};
function tapNote(t){$('tapN').textContent=t||'첫 박(강박)부터 8번 이상 누르면 빠르기와 첫 박이 자동으로 맞춰집니다.'}
function tapNow(){
  metInit();if(!playing||timer){tapNote('노래를 재생한 다음, 들리는 박자에 맞춰 눌러 주세요.');taps=[];return}
  var t=au.currentTime,l=taps[taps.length-1];if(taps.length&&(t<=l||t-l>2.5))taps=[];
  taps.push(t);var n=taps.length;if(n<4){tapNote(n+'번 눌렀습니다. 계속 눌러 주세요.');return}
  var mx=(n-1)/2,my=taps.reduce(function(p,x){return p+x},0)/n,u=0,v=0;
  taps.forEach(function(x,i){u+=(i-mx)*(x-my);v+=(i-mx)*(i-mx)});
  var bpm=60/(u/v),q=Math.round(bpm);if(n<16||Math.abs(bpm-q)<.25)bpm=q;
  bpm=clamp(Math.round(bpm*10)/10,30,300);metSet({bpm:bpm,off:my-mx*60/bpm});
  tapNote(n<8?n+'번 눌렀습니다. 더 누를수록 정확해집니다.':bpm+' BPM으로 맞췄습니다. 더 눌러도 됩니다.');
}
$('tap').addEventListener('pointerdown',function(e){if(e.button===0)tapNow()});
$('tap').addEventListener('click',function(e){if(e.detail===0)tapNow()});

/* ---------- 저장한 구간 ---------- */
$('secForm').onsubmit=function(e){
  e.preventDefault();var n=$('secName').value.trim()||'구간 '+(cur.secs.length+1);
  cur.secs.push({n:n,a:cur.a,b:cur.b,m:met().on?Object.assign({},met()):null});$('secName').value='';$('secName').blur();renderSecs();save(cur);
};
function renderSecs(){
  var ul=$('secs');ul.textContent='';var s=cur;
  s.secs.forEach(function(x,i){
    var li=document.createElement('li'),g=document.createElement('button'),sm=document.createElement('small'),d=document.createElement('button');
    g.className='go';g.textContent=x.n;sm.textContent=fmt(x.a)+' ~ '+fmt(x.b)+(x.m?' · '+x.m.bpm+' BPM':'');g.append(sm);
    g.onclick=function(){if(x.m){metInit();s.met=Object.assign({},x.m);metStop();renderMet()}region(x.a,x.b);seek(x.a);save(s);start()};
    d.textContent='삭제';d.setAttribute('aria-label',x.n+' 구간 삭제');
    d.onclick=function(){if(d.dataset.sure){s.secs.splice(i,1);renderSecs();save(s)}else{d.dataset.sure=1;d.textContent='정말 삭제';setTimeout(function(){delete d.dataset.sure;d.textContent='삭제'},3000)}};
    li.append(g,d);ul.append(li);
  });
}

/* ---------- 곡 관리 ---------- */
var delT;function resetDel(){clearTimeout(delT);delete $('del').dataset.sure;$('del').textContent='이 파일 삭제'}
$('del').onclick=async function(){
  if(!this.dataset.sure){this.dataset.sure=1;this.textContent='한 번 더 누르면 삭제';delT=setTimeout(resetDel,3000);return}
  resetDel();var id=cur.id;songs=songs.filter(function(s){return s.id!==id});closeSong();lists.forEach(function(p){p.ids=p.ids.filter(function(x){return x!==id})});saveLists();renderList();
  if(mem[id])delete mem[id];else try{await tx(['songs','files'],'readwrite',function(t){t.objectStore('songs').delete(id);t.objectStore('files').delete(id)})}catch(e){say('삭제하지 못했습니다. 새로고침한 뒤 다시 시도해 주세요.')}
};

/* ---------- 파형 ---------- */
var col={};function colors(){var c=getComputedStyle(document.documentElement);['mark','wave','wave-in','pen'].forEach(function(k){col[k]=c.getPropertyValue('--'+k).trim()})}
colors();matchMedia('(prefers-color-scheme:dark)').addEventListener('change',function(){colors();draw()});
function X(t,w){return (t-view[0])/(view[1]-view[0])*w}
function draw(){
  if(!cur)return;
  var w=cv.clientWidth,h=cv.clientHeight,r=devicePixelRatio||1;if(!w)return;
  if(cv.width!==Math.round(w*r)||cv.height!==Math.round(h*r)){cv.width=Math.round(w*r);cv.height=Math.round(h*r)}
  var g=cv.getContext('2d');g.setTransform(r,0,0,r,0,0);g.clearRect(0,0,w,h);
  var a=X(cur.a,w),b=X(cur.b,w),mid=h/2;
  var on=prefs.mode==='sec';if(on){g.fillStyle=col.mark;g.fillRect(a,16,b-a,h-32)}
  for(var x=0;x<w;x+=3){
    var t=view[0]+x/w*(view[1]-view[0]),p=cur.peaks?cur.peaks[Math.min(cur.peaks.length-1,Math.floor(t/cur.dur*cur.peaks.length))]:.06;
    var y=Math.max(1,p*(h/2-22));g.fillStyle=(on?t>=cur.a&&t<=cur.b:t<=au.currentTime)?col['wave-in']:col.wave;g.fillRect(x,mid-y,2,y*2);
  }
  if(on){
    g.fillStyle=col['wave-in'];g.fillRect(a-1,8,2,h-16);g.fillRect(b-1,8,2,h-16);
    g.beginPath();g.arc(clamp(a,8,w-8),8,8,0,7);g.arc(clamp(b,8,w-8),h-8,8,0,7);g.fill();
  }
  var c=drag==='seek'||!au.seeking?au.currentTime:lastT;
  g.fillStyle=col.pen;g.fillRect(X(c,w)-1,0,2,h);
  $('cur').textContent=fmt(c);cv.setAttribute('aria-valuenow',Math.round(c));cv.setAttribute('aria-valuetext',fmt(c));
}
function at(e){var q=cv.getBoundingClientRect();return {x:e.clientX-q.left,y:e.clientY-q.top,w:q.width,h:q.height}}
cv.onpointerdown=function(e){
  if(!cur)return;var q=at(e),da=Math.abs(q.x-X(cur.a,q.w)),dbb=Math.abs(q.x-X(cur.b,q.w));
  /* 시작점 손잡이는 위쪽, 끝점 손잡이는 아래쪽에서 잡힘 */
  var on=prefs.mode==='sec';drag=(on&&q.y<44&&da<26)?'a':(on&&q.y>q.h-44&&dbb<26)?'b':'seek';
  cv.setPointerCapture(e.pointerId);mv(e);
};
function mv(e){
  if(!drag)return;var q=at(e),t=clamp(view[0]+q.x/q.w*(view[1]-view[0]),0,cur.dur);
  if(drag==='a')region(Math.min(t,cur.b-MIN),cur.b);else if(drag==='b')region(cur.a,t);else seek(t);
}
cv.onpointermove=mv;
cv.onpointerup=cv.onpointercancel=function(){if(!drag)return;var d=drag;drag=null;if(d!=='seek')save(cur);setView();draw()};
addEventListener('resize',draw);au.onseeked=draw;
document.addEventListener('keydown',function(e){
  if(!cur||$('player').hidden||/INPUT|SELECT/.test(e.target.tagName)||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key===' '&&e.target.tagName!=='BUTTON'){e.preventDefault();playing?pause():start()}
  else if(e.key==='ArrowLeft'){e.preventDefault();seek(au.currentTime-2)}
  else if(e.key==='ArrowRight'){e.preventDefault();seek(au.currentTime+2)}
  else if(prefs.mode!=='sec')return;
  else if(e.key==='['){$('setA').click()}
  else if(e.key===']'){$('setB').click()}
});

openDB().then(async function(d){
  db=d;if(db)try{songs=await tx(['songs'],'readonly',function(t){return t.objectStore('songs').getAll()})||[]}catch(e){}
  stored=songs.filter(function(s){return s.shared});songs=songs.filter(function(s){return !s.shared});
  requestAnimationFrame(frame);initShared();
});
})();
