(function(){
'use strict';
var DEF=['개인별 연습 MR','공연용 MR'],NONE='분류 없음';
var $=function(i){return document.getElementById(i)},enc=new TextEncoder(),dec=new TextDecoder();
var ITER=2000000,MAX=24*1024*1024,OWNER='tooson9010-spec',REPO='aujjeoda',API='https://api.github.com/repos/'+OWNER+'/'+REPO;
var token='',branch='main',manifest=null,manifestSha=null,salt=null,key=null,items=[],dirs=[],cur='',before='',busy=false,reset=false;

function say(t,ok){$('msg').textContent=t;$('msg').className=ok?'msg ok':'msg';$('msg').hidden=!t}
function wait(ms){return new Promise(function(r){setTimeout(r,ms)})}
function b64(u){var s='';for(var i=0;i<u.length;i+=32768)s+=String.fromCharCode.apply(null,u.subarray(i,i+32768));return btoa(s)}
function unb64(s){return Uint8Array.from(atob(s.replace(/\s/g,'')),function(c){return c.charCodeAt(0)})}
function rnd(n){return crypto.getRandomValues(new Uint8Array(n))}
function hex(u){return [].map.call(u,function(x){return x.toString(16).padStart(2,'0')}).join('')}

/* ---------- 암호화 ---------- */
async function derive(pw,slt,iter){
  var k=await crypto.subtle.importKey('raw',enc.encode(pw.trim().normalize('NFC')),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:slt,iterations:iter},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
/* 결과 = IV(12바이트) + 암호문. 파일 이름을 함께 묶어 바꿔치기를 막음 */
async function seal(k,data,aad){
  var iv=rnd(12),c=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:iv,additionalData:enc.encode(aad)},k,data));
  var o=new Uint8Array(12+c.length);o.set(iv);o.set(c,12);return o;
}
function unseal(k,u,aad){return crypto.subtle.decrypt({name:'AES-GCM',iv:u.subarray(0,12),additionalData:enc.encode(aad)},k,u.subarray(12))}

/* ---------- GitHub ---------- */
function fail(msg,status){var e=new Error(msg);e.user=msg;e.status=status;return e}
async function gh(method,path,body){
  for(var n=0;;n++){
    var r=null;
    try{r=await fetch(API+path,{method:method,cache:'no-store',headers:Object.assign({Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},body?{'Content-Type':'application/json'}:{}),body:body?JSON.stringify(body):undefined})}
    catch(e){if(n<3){await wait(2000*(n+1));continue}throw fail('GitHub에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.')}
    if(r.ok)return r.status===204?null:r.json();
    var after=+r.headers.get('retry-after')||0,t='';try{t=(await r.json()).message||''}catch(e){}
    if(n<4&&(r.status===429||r.status>=500||(r.status===403&&(after||/rate limit/i.test(t))))){await wait(Math.min(120,after||(r.status>=500?3*(n+1):60))*1000);continue}
    if(r.status===401)throw fail('열쇠가 맞지 않거나 만료되었습니다. GitHub에서 새로 발급해 주세요.',401);
    if(r.status===403)throw fail('이 열쇠로는 저장소에 올릴 수 없습니다. '+REPO+' 저장소의 Contents 권한이 Read and write인지 확인해 주세요.',403);
    throw fail('GitHub에서 오류가 났습니다 ('+r.status+'). 잠시 뒤 다시 시도해 주세요.',r.status);
  }
}
async function readManifest(){
  try{return await gh('GET','/contents/songs/songs.json?ref='+encodeURIComponent(branch))}catch(e){if(e.status===404)return null;throw e}
}

/* ---------- 열쇠 기억하기: 단원 비밀번호로 암호화해 이 브라우저에만 둠 ---------- */
var SK='mr-admin-key',remember=false;
function saved(){try{return JSON.parse(localStorage.getItem(SK))}catch(e){return null}}
function forget(){remember=false;try{localStorage.removeItem(SK)}catch(e){}}
async function keepToken(pw){
  if(!remember||!token)return;
  try{var sl=rnd(16),k=await derive(pw,sl,ITER);localStorage.setItem(SK,JSON.stringify({salt:b64(sl),iter:ITER,data:b64(await seal(k,enc.encode(token),'token'))}))}
  catch(e){remember=false;say('이 브라우저에 열쇠를 저장하지 못했습니다. 다음에는 다시 입력해야 합니다.')}
}
function showSaved(){$('s1').hidden=true;$('s2old').hidden=false;$('fresh').hidden=true;$('savedBox').hidden=false;$('oldPw').focus()}
function showKey(){token='';$('s2old').hidden=true;$('savedBox').hidden=true;$('fresh').hidden=false;$('s1').hidden=false}
$('forget').onclick=function(){forget();say('');showKey()};
async function connect(){
  if(!/^[\x21-\x7e]+$/.test(token))throw fail('열쇠에 쓸 수 없는 글자가 있습니다. 다시 복사해 붙여 넣어 주세요.');
  branch=(await gh('GET','')).default_branch;
  await gh('POST','/git/blobs',{content:'ok',encoding:'utf-8'});
  var m=await readManifest();
  if(m){manifest=JSON.parse(dec.decode(unb64(m.content)));manifestSha=m.sha}else{manifest=manifestSha=null}
}
$('s1').onsubmit=async function(e){
  e.preventDefault();token=$('tok').value.trim();if(!token)return;
  say('');$('tokGo').disabled=true;$('tokGo').textContent='확인 중';
  try{
    await connect();remember=$('keep').checked;
    if(manifest){$('s2old').hidden=false;$('oldPw').focus()}else showNew();
    $('tok').value='';$('s1').hidden=true;
  }catch(x){token='';say(x.user||'확인하지 못했습니다. 다시 시도해 주세요.')}
  $('tokGo').disabled=false;$('tokGo').textContent='확인';
};
$('s2old').onsubmit=async function(e){
  e.preventDefault();var pw=$('oldPw').value,sv=saved();if(!pw.trim())return;
  say('');$('oldGo').disabled=true;$('oldGo').textContent='확인 중';
  try{
    if(!token){
      var tk=dec.decode(await unseal(await derive(pw,unb64(sv.salt),sv.iter),unb64(sv.data),'token'));
      token=tk;
      try{await connect()}catch(x){token='';if(x.status===401){forget();showKey();throw fail('저장된 열쇠가 만료되었거나 삭제되었습니다. GitHub에서 새 열쇠를 발급해 넣어 주세요.')}throw x}
      remember=true;$('savedBox').hidden=true;$('fresh').hidden=false;
      if(!manifest){$('oldPw').value='';$('s2old').hidden=true;showNew();$('oldGo').disabled=false;$('oldGo').textContent='곡 목록 열기';return}
      sv.used=true;
    }
    var s=unb64(manifest.salt),k=await derive(pw,s,manifest.iter);
    var man=JSON.parse(dec.decode(await unseal(k,unb64(manifest.data),'manifest')));
    items=man.songs;dirs=man.dirs||DEF.slice();
    items.forEach(function(x){if(!x.dir)x.dir=NONE;if(dirs.indexOf(x.dir)<0)dirs.push(x.dir)});cur=dirs[0];
    if(!sv||!sv.used)await keepToken(pw);
    key=k;salt=s;before=snap();$('oldPw').value='';$('s2old').hidden=true;$('s3').hidden=$('bar').hidden=false;render();
  }catch(x){say(x.user||(sv&&sv.used?'단원 비밀번호가 다른 곳에서 바뀌었습니다. 새 비밀번호를 입력해 주세요.':'비밀번호가 맞지 않습니다. 다시 입력해 주세요.'))}
  $('oldGo').disabled=false;$('oldGo').textContent='곡 목록 열기';
};
var ft;
$('fresh').onclick=function(){
  var b=this;
  if(!b.dataset.sure){b.dataset.sure=1;b.textContent='올려 둔 곡을 모두 지우고 새로 올려야 합니다. 계속하려면 한 번 더 누르세요';ft=setTimeout(function(){delete b.dataset.sure;b.textContent='비밀번호를 바꾸거나 잊어버렸습니다'},6000);return}
  clearTimeout(ft);say('');reset=true;$('s2old').hidden=true;showNew();
};
function showNew(){key=salt=null;items=[];if(!dirs.length)dirs=DEF.slice();cur=dirs[0];before=snap();$('s2new').hidden=$('s3').hidden=$('bar').hidden=false;$('newPw').focus();render()}
$('newPw').oninput=function(){$('len').textContent=this.value.trim().length+'자 입력됨';$('weak').hidden=!/^[\d\s\-.]+$/.test(this.value)};

/* ---------- 곡 목록 ---------- */
function live(){return items.filter(function(s){return !s.del})}
function pack(){
  var out=[];
  dirs.forEach(function(d){live().forEach(function(s){if(s.dir===d)out.push({f:s.f,title:s.title.trim()||'제목 없음',dur:s.dur,type:s.type,dir:d})})});
  return {dirs:dirs,songs:out};
}
function snap(){return JSON.stringify(pack())}
/* ---------- 폴더 ---------- */
var editing=null;
function showDir(old){
  editing=old;$('dirForm').hidden=false;$('dirName').value=old||'';$('dirOk').textContent=old?'변경':'만들기';$('dirName').focus();
}
$('dirNo').onclick=function(){$('dirForm').hidden=true};
$('dirForm').onsubmit=function(e){
  e.preventDefault();if(busy)return;var n=$('dirName').value.trim().normalize('NFC');if(!n)return;say('');
  if(n!==editing&&dirs.indexOf(n)>=0){say('같은 이름의 폴더가 이미 있습니다.');return}
  if(editing){dirs[dirs.indexOf(editing)]=n;items.forEach(function(s){if(s.dir===editing)s.dir=n})}else dirs.push(n);
  cur=n;$('dirForm').hidden=true;render();
};
$('dirRen').onclick=function(){showDir(cur)};
$('dirDel').onclick=function(){
  say('');if(live().some(function(s){return s.dir===cur})){say('곡이 들어 있는 폴더는 지울 수 없습니다. 곡을 먼저 다른 폴더로 옮기거나 삭제해 주세요.');return}
  if(dirs.length<2){say('폴더는 하나 이상 있어야 합니다.');return}
  var i=dirs.indexOf(cur),to=dirs[i?i-1:1];items.forEach(function(s){if(s.dir===cur)s.dir=to});dirs.splice(i,1);cur=to;render();
};
var TYPES={mp3:'audio/mpeg',m4a:'audio/mp4',aac:'audio/aac',wav:'audio/wav',flac:'audio/flac'};
function probe(blob){return new Promise(function(ok,no){
  var a=new Audio(),u=URL.createObjectURL(blob),t=setTimeout(function(){end();no()},15000);
  function end(){clearTimeout(t);URL.revokeObjectURL(u)}
  a.preload='metadata';a.onloadedmetadata=function(){var d=a.duration;end();isFinite(d)&&d>0?ok(d):no()};a.onerror=function(){end();no()};a.src=u;
})}
$('file').onchange=async function(){
  var fs=[].slice.call(this.files).sort(function(x,y){return x.name.normalize('NFC').localeCompare(y.name.normalize('NFC'),'ko',{numeric:true})});
  this.value='';say('');var bad=[],big=[],into=cur;
  for(var f of fs){
    if(f.size>MAX){big.push(f.name);continue}
    var type=f.type||TYPES[(f.name.split('.').pop()||'').toLowerCase()]||'';
    try{var d=await probe(new Blob([f],{type:type}));items.push({f:hex(rnd(8)),title:f.name.replace(/\.[^.]+$/,'').normalize('NFC'),dur:d,type:type,file:f,dir:dirs.indexOf(into)<0?cur:into});render()}
    catch(e){bad.push(f.name)}
  }
  say([big.length?'24MB가 넘어 넣지 못했습니다: '+big.join(', ')+'. mp3로 바꿔 주세요.':'',bad.length?'재생할 수 없는 파일입니다: '+bad.join(', '):''].join(' ').trim());
};
function render(){
  var ch=$('dirs');ch.textContent='';
  dirs.forEach(function(d){
    var b=document.createElement('button');b.type='button';b.textContent=d+' '+live().filter(function(s){return s.dir===d}).length;
    b.setAttribute('aria-pressed',String(d===cur));b.disabled=busy;b.onclick=function(){cur=d;$('dirForm').hidden=true;render()};ch.append(b);
  });
  var pl=document.createElement('button');pl.type='button';pl.className='plus';pl.textContent='+ 새 폴더';pl.disabled=busy;pl.onclick=function(){showDir(null)};ch.append(pl);
  $('cur').textContent=cur;$('addT').textContent="'"+cur+"'에 곡 추가";$('dirRen').disabled=$('dirDel').disabled=$('dirOk').disabled=busy;
  var ul=$('list'),view=items.filter(function(s){return s.dir===cur});ul.textContent='';
  if(!view.length){var em=document.createElement('li');em.className='empty';em.textContent='이 폴더에는 아직 곡이 없습니다.';ul.append(em)}
  view.forEach(function(s,i){
    var li=document.createElement('li'),n=document.createElement('input'),t=document.createElement('input'),x=document.createElement('button');
    if(s.del)li.className='del';
    n.type='number';n.min=1;n.max=view.length;n.value=i+1;n.setAttribute('aria-label',s.title+' 순서');n.disabled=t.disabled=busy||!!s.del;
    n.onchange=function(){var to=Math.min(view.length,Math.max(1,Math.round(+n.value)||i+1))-1,at=items.indexOf(view[to]);items.splice(items.indexOf(s),1);items.splice(at,0,s);render()};
    t.type='text';t.maxLength=80;t.value=s.title;t.setAttribute('aria-label',(i+1)+'번 곡 제목');t.oninput=function(){s.title=t.value;summary()};
    x.type='button';x.disabled=busy;x.textContent=s.del?'되돌리기':'삭제';x.setAttribute('aria-label',s.title+' '+x.textContent);
    x.onclick=function(){if(s.file)items.splice(items.indexOf(s),1);else s.del=!s.del;render()};
    li.append(n,t);if(s.file){var w=document.createElement('span');w.className='new';w.textContent='새 곡';li.append(w)}
    li.append(x);
    if(dirs.length>1&&!s.del){
      var mv=document.createElement('select');mv.disabled=busy;mv.setAttribute('aria-label',s.title+' 폴더');
      dirs.forEach(function(d){mv.append(new Option(d===s.dir?'폴더: '+d:d+'(으)로 옮기기',d,false,d===s.dir))});
      mv.onchange=function(){s.dir=mv.value;items.splice(items.indexOf(s),1);items.push(s);render()};li.append(mv);
    }
    ul.append(li);
  });
  $('file').disabled=busy;$('newPw').disabled=busy||!!key;summary();
}
function changed(){return snap()!==before||reset}
function summary(){
  var a=items.filter(function(s){return s.file}),d=items.length-live().length,p=[];
  if(a.length)p.push('추가 '+a.length+'곡 ('+Math.ceil(a.reduce(function(n,s){return n+s.file.size},0)/1048576)+'MB)');
  if(d)p.push('삭제 '+d+'곡');
  $('count').textContent=live().filter(function(s){return s.dir===cur}).length+'곡 (전체 '+live().length+'곡)';
  if(!busy)$('sum').textContent=p.length?p.join(', '):changed()?'제목, 순서 또는 폴더가 바뀌었습니다':'바뀐 내용이 없습니다';
  $('go').disabled=busy||!changed()||(!manifest&&!live().length);
}

/* ---------- 올리기 ---------- */
function step(t,pct){$('sum').textContent=t;$('prog').value=pct}
$('go').onclick=async function(){
  if(busy)return;say('');
  if(!key&&$('newPw').value.trim().length<8){say('비밀번호를 8자 이상 입력해 주세요.');$('newPw').focus();return}
  busy=true;$('prog').hidden=false;render();
  try{
    if(!key){salt=rnd(16);key=await derive($('newPw').value,salt,ITER);needSave=true;$('newPw').disabled=true}
    var fresh=items.filter(function(s){return s.file}),i=0;
    for(var s of fresh){
      i++;step('올리는 중 '+i+' / '+fresh.length+'곡. 창을 닫지 마세요.',Math.round((i-1)/fresh.length*94));
      if(!s.sha)s.sha=(await gh('POST','/git/blobs',{content:b64(await seal(key,await s.file.arrayBuffer(),'song:'+s.f)),encoding:'base64'})).sha;
    }
    step('마무리하는 중',96);
    var text=JSON.stringify({v:1,iter:manifest&&!reset?manifest.iter:ITER,salt:b64(salt),data:b64(await seal(key,enc.encode(snap()),'manifest'))});
    var newSha=null;
    for(var tries=0;;tries++){
      var m=await readManifest();
      if((m?m.sha:null)!==manifestSha)throw fail('다른 창이나 다른 사람이 먼저 곡 목록을 바꿨습니다. 새로고침한 뒤 다시 해 주세요.');
      var head=(await gh('GET','/git/ref/heads/'+branch)).object.sha,base=(await gh('GET','/git/commits/'+head)).tree.sha;
      var old=(await gh('GET','/git/trees/'+base+'?recursive=1')).tree,keep=new Set(live().map(function(x){return 'songs/'+x.f+'.bin'}));
      var tree=fresh.map(function(x){return {path:'songs/'+x.f+'.bin',mode:'100644',type:'blob',sha:x.sha}});
      old.forEach(function(x){if(/^songs\/[0-9a-f]{16}\.bin$/.test(x.path)&&!keep.has(x.path))tree.push({path:x.path,mode:'100644',type:'blob',sha:null})});
      tree.push({path:'songs/songs.json',mode:'100644',type:'blob',content:text});
      var tr=await gh('POST','/git/trees',{base_tree:base,tree:tree}),c=await gh('POST','/git/commits',{message:'Update songs',tree:tr.sha,parents:[head]});
      try{await gh('PATCH','/git/refs/heads/'+branch,{sha:c.sha,force:false});break}
      catch(e){if(tries<2&&(e.status===422||e.status===409))continue;throw e}
    }
    manifest=JSON.parse(text);reset=false;if(needSave){await keepToken($('newPw').value);needSave=false}
    items=live();items.forEach(function(x){delete x.file;delete x.sha});before=snap();
    var chk=await readManifest();manifestSha=chk&&chk.sha;
    step('',100);say('저장했습니다. 연습실에 반영되기를 기다리는 중입니다. 보통 1~2분 걸립니다.',true);
    published(text);
  }catch(e){say(e.user||'올리지 못했습니다. 버튼을 다시 누르면 이어서 올립니다.')}
  busy=false;$('prog').hidden=true;render();
};
var needSave=false,pubNo=0;
async function published(text){
  var no=++pubNo;
  for(var i=0;i<60;i++){
    await wait(i?10000:3000);if(no!==pubNo)return;
    try{var r=await fetch('songs/songs.json?t='+Date.now(),{cache:'no-store'});if(r.ok&&(await r.text())===text){if(no===pubNo&&!busy)say('연습실에 반영되었습니다. 단원들은 새로고침하면 바뀐 목록이 보입니다.',true);return}}catch(e){}
  }
  if(no===pubNo&&!busy)say('저장은 됐지만 연습실 반영이 늦어지고 있습니다. GitHub 저장소의 Actions 탭을 확인해 주세요.');
}
addEventListener('beforeunload',function(e){if(busy||(!$('s3').hidden&&changed()&&items.length))e.preventDefault()});
if(!window.crypto||!crypto.subtle){say('이 브라우저에서는 쓸 수 없습니다. 최신 크롬이나 사파리에서 https 주소로 열어 주세요.');$('s1').hidden=true}
else if(saved())showSaved();
})();
