/* Tea Time 畫面 */
(function(){
const API=window.TT_API;
const PALETTE=['--c1','--c2','--c3','--c4','--c5','--c6'];
const CRED=['','還不確定','八九不離十','真人真事'];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ERR={
  nickname_taken:'這個懶人包裡已經有人叫這個名字了，換一個吧。',
  bad_nickname:'暱稱要 1 到 12 個字。',
  bad_link:'這條連結無效，可能已經被作者換掉了。請向分享給你的人要新的連結。',
  not_owner:'只有作者可以做這件事。',
  not_member:'你已經不在這個懶人包裡了。',
  bad_people:'請選這個懶人包裡的人物。'
};
const errText=e=>ERR[e&&e.code]||(/fetch|network/i.test(e&&e.message)?'連不上伺服器，請檢查網路後再試一次。':'出了點問題：'+((e&&e.message)||'未知錯誤'));

/* ---------- 日期（可模糊） ---------- */
const sortKey=w=>(!w||w.type==='none')?null:w.v;
const fuzzy=w=>w&&w.type!=='day';
function whenLong(w){
  if(!w||w.type==='none')return '時間不明';
  const [y,m,d]=w.v.split('-');
  if(w.type==='day')return `${y} 年 ${+m} 月 ${+d} 日`;
  if(w.type==='month')return `${y} 年 ${+m} 月`;
  if(w.type==='year')return `${y} 年`;
  return w.label;
}
function whenShort(w){
  if(!w||w.type==='none')return '?';
  const [y,m,d]=w.v.split('-');
  if(w.type==='day')return `${+m}/${+d}`;
  if(w.type==='month')return `${+m} 月`;
  if(w.type==='year')return `${y} 年`;
  return w.label;
}
function whenField(w,allowNone){
  w=w||{type:'day',v:new Date().toISOString().slice(0,10)};
  const t=w.type, [y,m]=(w.v||'').split('-');
  const yNow=new Date().getFullYear();
  const months=sel=>Array.from({length:12},(_,i)=>`<option value="${String(i+1).padStart(2,'0')}" ${+sel===i+1?'selected':''}>${i+1} 月</option>`).join('');
  return `<div class="field"><label for="w-type">發生時間</label>
    <select id="w-type">
      <option value="day" ${t==='day'?'selected':''}>知道確切日期</option>
      <option value="month" ${t==='month'?'selected':''}>只知道哪個月</option>
      <option value="year" ${t==='year'?'selected':''}>只知道哪一年</option>
      <option value="custom" ${t==='custom'?'selected':''}>自己寫（例如：大三上、去年夏天）</option>
      ${allowNone?`<option value="none" ${t==='none'?'selected':''}>完全不確定</option>`:''}
    </select>
    <div class="w-part" data-for="day"><input id="w-day" type="date" aria-label="日期" value="${t==='day'?esc(w.v):''}"></div>
    <div class="w-part inline" data-for="month year custom">
      <input id="w-y" type="number" min="1950" max="2100" inputmode="numeric" aria-label="年份" placeholder="年份，例如 ${yNow}" value="${t!=='day'&&t!=='none'&&y?esc(y):''}">
      <select id="w-m" aria-label="月份" class="w-month">${months(m||'')}</select>
    </div>
    <div class="w-part" data-for="custom"><input id="w-label" maxlength="16" aria-label="時間描述" placeholder="例如：大三上、高中畢業那年暑假" value="${esc(w.label||'')}"></div>
    <div class="hint w-hint"></div>
  </div>`;
}
function bindWhen(m){
  const sel=m.querySelector('#w-type'), hint=m.querySelector('.w-hint'), ms=m.querySelector('#w-m');
  const sync=()=>{const t=sel.value;
    m.querySelectorAll('.w-part').forEach(p=>p.hidden=!p.dataset.for.split(' ').includes(t));
    ms.hidden=t==='year';
    hint.textContent=t==='custom'?'寫上你想顯示的文字，再填「大約」的年月，時間線才知道要排在哪裡（年月不會顯示出來）。':t==='month'?'時間線上會顯示成「6 月」，並用虛線底線表示是大概的時間。':'';};
  sel.onchange=sync;sync();
}
function readWhen(m){
  const t=m.querySelector('#w-type').value;
  if(t==='none')return {type:'none'};
  if(t==='day'){const v=m.querySelector('#w-day').value;return v?{type:'day',v}:'請選一個日期。'}
  const y=m.querySelector('#w-y').value.trim(), mo=m.querySelector('#w-m').value;
  if(!/^\d{4}$/.test(y))return '請填四位數的年份，例如 2026。';
  if(t==='year')return {type:'year',v:y};
  if(t==='month')return {type:'month',v:`${y}-${mo}`};
  const label=m.querySelector('#w-label').value.trim();
  if(!label)return '請寫上要顯示的時間，例如「大三上」。';
  return {type:'custom',label,v:`${y}-${mo}`};
}

/* ---------- 狀態 ---------- */
let P=null;            // 目前打開的懶人包（已載入）
let PACKS=null;        // 我的懶人包清單
const URLS={};         // 照片路徑 → 暫時網址
const V={tab:'timeline',sel:null,filter:null,label:'name',showRumor:true};
const app=document.getElementById('app'), layer=document.getElementById('layer');

const meIn=p=>p.me;
const perm=p=>p?(p.members[p.me]||null):null;
const canEdit=p=>['owner','edit'].includes(perm(p));
const permName={owner:'作者',edit:'可編輯',view:'僅瀏覽'};
const col=u=>`var(${((P&&P.users[u])||{}).color||'--c6'})`;
const colT=u=>`var(${((P&&P.users[u])||{}).color||'--c6'}t)`;
const uname=u=>((P&&P.users[u])||{}).name||'已離開的人';
const av=(r,sm)=>`<span class="av${sm?' sm':''}">${esc((r.name||'?')[0])}</span>`;
const linkFor=t=>location.origin+location.pathname+'#/j/'+t;

/* ---------- 外觀設定（只存本機） ---------- */
let PREF={pal:'macaron',theme:'system',size:'m'};
try{PREF={...PREF,...JSON.parse(localStorage.getItem('teatime-prefs')||'{}')}}catch(e){}
function applyPrefs(){const r=document.documentElement;r.setAttribute('data-palette',PREF.pal);
  if(PREF.theme==='system')r.removeAttribute('data-theme');else r.setAttribute('data-theme',PREF.theme);
  document.body.style.zoom={s:.9,m:1,l:1.12}[PREF.size]||1;
  try{localStorage.setItem('teatime-prefs',JSON.stringify(PREF))}catch(e){}}
applyPrefs();

/* ---------- 路由 ---------- */
function route(){
  const h=location.hash.replace(/^#\/?/,'');
  const [k,arg]=h.split('/');
  if(k==='m'&&arg)return migrate(arg,h.split('/').slice(2).join('/'));
  if(k==='j'&&arg)return showJoin(arg);
  if(k==='p'&&arg)return openPack(arg);
  return showHome();
}
const go=h=>{if(location.hash===h)route();else location.hash=h;};
window.addEventListener('hashchange',()=>{close();route();});
document.getElementById('gear').onclick=()=>settingsModal();
document.getElementById('brand').onclick=()=>go('#/');

function loading(t){app.innerHTML=`<div class="loading"><span class="spin"></span>${esc(t||'載入中…')}</div>`;}
function bigError(title,msg,btn){
  app.innerHTML=`<div class="center-card"><h1>${esc(title)}</h1><p class="lead">${msg}</p>${btn?`<div class="actions" style="margin-top:18px;justify-content:flex-start"><button class="btn primary" id="bigBtn" type="button">${esc(btn[0])}</button></div>`:''}</div>`;
  if(btn)app.querySelector('#bigBtn').onclick=btn[1];
}

/* ---------- 首頁 ---------- */
async function showHome(){
  API.unsubscribe();P=null;
  loading();
  try{PACKS=await API.myPacks();}catch(e){return bigError('連不上',esc(errText(e)),['再試一次',showHome]);}
  if(location.hash.replace(/^#\/?/,'')!=='')return;
  app.innerHTML=`
  <div class="home-head">
    <div><h1>我的懶人包</h1><p>你建立或參與的八卦，點進去看時間線。</p></div>
    <div class="row">
      <button class="btn" id="join" type="button">貼上朋友的連結</button>
      <button class="btn primary" id="newPack" type="button">＋ 開一壺新茶</button>
    </div>
  </div>
  ${PACKS.length?`<div class="packs">${PACKS.map(p=>`
    <button class="pack" data-id="${p.id}" type="button">
      <span class="lvl ${p.my_role}">${permName[p.my_role]}・你叫 ${esc(p.my_nickname)}</span>
      <h3>${esc(p.title)}</h3>
      <div class="hint">${esc(p.summary||'')}</div>
      <div class="meta"><span>${p.n_people} 位人物</span><span>${p.n_events} 個事件</span><span>${p.n_rumors} 則小道消息</span><span>${p.n_members} 人參與</span></div>
    </button>`).join('')}</div>`
  :`<div class="empty">還沒有任何懶人包。可以自己開一包，或貼上朋友給你的連結加入。<br><span class="hint">換了手機或電腦？到原本裝置的「設定 → 在其他裝置使用」拿你的專屬連結。</span></div>`}`;
  app.querySelectorAll('.pack').forEach(b=>b.onclick=()=>go('#/p/'+b.dataset.id));
  app.querySelector('#newPack').onclick=newPackModal;
  app.querySelector('#join').onclick=pasteLinkModal;
}

function pasteLinkModal(){
  modal(`<h2>貼上朋友的連結</h2><p class="lead">朋友傳給你的 Tea Time 連結，貼在這裡就能加入。拿到哪一條，就決定你能看還是能編輯。</p>
  <form class="form" id="f"><div class="field"><label for="j-l">連結</label><input id="j-l" required placeholder="${esc(location.origin+location.pathname)}#/j/…" autocomplete="off"></div>${errBox}
  <div class="actions"><button class="btn ghost" type="button" data-close>取消</button><button class="btn primary" type="submit">下一步</button></div></form>`,m=>{
    m.querySelector('#f').onsubmit=e=>{e.preventDefault();const v=m.querySelector('#j-l').value.trim();
      const t=(v.match(/#\/j\/([A-Za-z0-9]+)/)||[])[1]||(/^[vek][0-9a-f]{40,}$/.test(v)?v:null);
      if(!t)return fail(m,'看起來不是 Tea Time 的連結，請整條複製貼上。');
      close();go('#/j/'+t);};
  });
}

/* ---------- 用連結加入 ---------- */
async function showJoin(token){
  API.unsubscribe();P=null;loading('打開連結中…');
  let info;
  try{info=await API.peek(token);}catch(e){return bigError('連不上',esc(errText(e)),['再試一次',()=>showJoin(token)]);}
  if(!info)return bigError('連結失效了',esc(ERR.bad_link),['回首頁',()=>go('#/')]);
  const enter=()=>{history.replaceState(null,'','#/p/'+info.pack_id);PACKS=null;openPack(info.pack_id);};
  if(!info.is_key&&info.my_role){
    if(info.level==='edit'&&info.my_role==='view'){try{await API.join(token,null,null);toast('你現在可以編輯了');}catch(e){toast(errText(e));}}
    return enter();
  }
  if(info.is_key){
    app.innerHTML=`<div class="center-card"><span class="lvl ${info.level}">${permName[info.level]}</span><h1 style="margin-top:4px">${esc(info.title)}</h1>
      <p class="lead">這是「<b>${esc(info.key_nickname)}</b>」的專屬連結。在這台裝置繼續用這個身分？</p>
      ${info.my_nickname&&info.my_nickname!==info.key_nickname?`<p class="hint">這台裝置原本在這包叫「${esc(info.my_nickname)}」，繼續的話會換成「${esc(info.key_nickname)}」。</p>`:''}
      <p class="hint">專屬連結就像鑰匙，只給你自己用，不要傳給別人。</p>
      <div class="actions" style="justify-content:flex-start;margin-top:14px"><button class="btn primary" id="go" type="button">是我，繼續</button><button class="btn ghost" type="button" id="no">不是我</button></div></div>`;
    app.querySelector('#no').onclick=()=>go('#/');
    app.querySelector('#go').onclick=async ev=>{await busy(ev.target,async()=>{try{await API.join(token,null,null);toast('歡迎回來，'+info.key_nickname);enter();}catch(e){toast(errText(e));}});};
    return;
  }
  const used=info.used_colors||[];
  const free=PALETTE.find(c=>!used.includes(c.slice(2)))||PALETTE[0];
  app.innerHTML=`<div class="center-card"><span class="lvl ${info.level}">邀請你${info.level==='edit'?'一起編輯':'來看'}</span>
    <h1 style="margin-top:4px">${esc(info.title)}</h1>${info.summary?`<p class="lead">${esc(info.summary)}</p>`:''}
    <form class="form" id="f">
      <div class="field"><label for="j-n">你在這包裡的暱稱</label><input id="j-n" required maxlength="12" placeholder="只要輸入這一次" autocomplete="nickname"><span class="hint">之後新增事件、傳聞、留言都會自動用這個名字。</span></div>
      <div class="field"><span class="lbl">你的代表色</span><div class="set-v swatches" id="sws">${PALETTE.map(c=>`<button type="button" class="sw" data-c="${c}" style="background:var(${c})" aria-pressed="${c===free}" aria-label="代表色${used.includes(c.slice(2))?'（有人在用）':''}" title="${used.includes(c.slice(2))?'有人在用':'沒人用'}"></button>`).join('')}</div></div>
      ${errBox}
      <div class="actions" style="justify-content:flex-start"><button class="btn primary" type="submit">加入</button></div>
    </form></div>`;
  let color=free;
  app.querySelectorAll('[data-c]').forEach(b=>b.onclick=()=>{color=b.dataset.c;app.querySelectorAll('[data-c]').forEach(x=>x.setAttribute('aria-pressed',x===b));});
  const f=app.querySelector('#f');
  f.querySelector('#j-n').focus();
  f.onsubmit=async ev=>{ev.preventDefault();const nm=f.querySelector('#j-n').value.trim();if(!nm)return;
    await busy(f.querySelector('[type=submit]'),async()=>{
      try{await API.join(token,nm,color.slice(2));toast('歡迎，'+nm);enter();}catch(e){fail(app,errText(e));}
    });};
}

/* ---------- 從舊網址搬家：帶著個人鑰匙過來 ---------- */
async function migrate(keys,next){
  history.replaceState(null,'','#/');
  loading('搬家中，馬上好…');
  for(const k of keys.split('.').filter(x=>/^k[0-9a-f]{40,}$/.test(x))){try{await API.join(k,null,null);}catch(e){}}
  PACKS=null;
  if(next)location.hash='#/'+next;else showHome();
  toast('已經搬到新網址，之後請用這個網址');
}

/* ---------- 懶人包 ---------- */
async function openPack(id,quiet){
  if(!quiet){loading();V.tab=V.tab||'timeline';}
  let p;
  try{p=await API.loadPack(id);}catch(e){if(quiet)return;return bigError('連不上',esc(errText(e)),['再試一次',()=>openPack(id)]);}
  if(location.hash!=='#/p/'+id)return;
  if(!p){API.unsubscribe();PACKS=null;
    return bigError('看不到這個懶人包','可能是你被移出了，或懶人包已經被刪除。如果你有朋友給的連結，重新點一次就好。',['回首頁',()=>go('#/')]);}
  const first=!P||P.id!==id;
  P=p;
  if(first){V.tab='timeline';V.sel=null;V.filter=null;API.subscribe(id,()=>refreshSoon());}
  await loadPhotoUrls();
  render();
}
let rt;
function refreshSoon(){clearTimeout(rt);rt=setTimeout(()=>{if(P)openPack(P.id,true);},500);}
const reload=()=>P&&openPack(P.id,true);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&P)refreshSoon();});

async function loadPhotoUrls(){
  const all=[...P.events,...P.rumors].flatMap(x=>x.photos).filter(p=>!URLS[p]);
  if(!all.length)return;
  try{Object.assign(URLS,await API.photoUrls(all));}catch(e){}
}

function render(){
  if(!P)return;
  // 保留留言草稿
  const ta=document.getElementById('nt'), draft=ta?ta.value:null;
  renderPack(P);
  const nt=document.getElementById('nt'); if(nt&&draft){nt.value=draft;nt.dispatchEvent(new Event('input'));}
}

function renderPack(p){
  const pr=perm(p), ed=canEdit(p);
  const tabs=[['timeline','時間線',p.events.length],['roles','人物關係',p.roles.length],['board','留言板',p.notes.length],['members','參與者',Object.keys(p.members).length]];
  app.innerHTML=`
  <div class="pack-head">
    <div style="min-width:0">
      <button class="btn ghost sm" id="back" type="button" style="padding-left:0">← 所有懶人包</button>
      <h1>${esc(p.title)}</h1>
      <div class="sub">${esc(p.summary||'')}${pr==='owner'?` <button class="btn ghost sm" id="edPack" type="button">編輯名稱</button><button class="btn ghost sm" id="delPack" type="button">刪除懶人包</button>`:''}</div>
    </div>
    <div class="row"><span class="hint">你在這裡叫 <b style="color:${colT(p.me)}">${esc(uname(p.me))}</b></span><button class="btn ghost sm" id="nickBtn" type="button">改暱稱</button><span class="lvl ${pr}">${permName[pr]}</span>${pr==='owner'?`<button class="btn" id="share" type="button">分享連結</button>`:''}</div>
  </div>
  <div class="tabs" role="tablist">${tabs.map(([k,t,n])=>`<button class="tab" role="tab" data-t="${k}" aria-selected="${V.tab===k}">${t}<span class="n">${n}</span></button>`).join('')}</div>
  <div id="pane"></div>
  ${ed&&V.tab==='timeline'?`<button class="fab" id="fab" type="button" aria-label="新增事件">＋</button>`:''}`;
  app.querySelector('#back').onclick=()=>go('#/');
  app.querySelectorAll('.tab').forEach(t=>t.onclick=()=>{V.tab=t.dataset.t;render()});
  const sh=app.querySelector('#share'); if(sh)sh.onclick=()=>shareModal(p);
  const ep=app.querySelector('#edPack'); if(ep)ep.onclick=()=>packModal(p);
  const dp=app.querySelector('#delPack'); if(dp)dp.onclick=()=>deletePackModal(p);
  app.querySelector('#nickBtn').onclick=()=>nickModal(p);
  const fab=app.querySelector('#fab'); if(fab)fab.onclick=()=>eventModal(p);
  const pane=app.querySelector('#pane');
  ({roles:paneRoles,members:paneMembers,board:paneBoard,timeline:paneTimeline})[V.tab](p,pane);
}

/* ---------- 時間線 ---------- */
const photoSrc=path=>URLS[path]||'';
function paneTimeline(p,pane){
  const ed=canEdit(p);
  if(!p.roles.length&&ed&&!p.events.length&&!p.rumors.length){
    pane.innerHTML=`<div class="section empty">先輸入這件事裡有哪些人、彼此是什麼關係，看的人才跟得上。之後新增事件也能標註誰有參與。<br><br><button class="btn primary" id="goRoles" type="button">新增人物</button></div>`;
    pane.querySelector('#goRoles').onclick=()=>{V.tab='roles';render();setTimeout(()=>roleModal(p),0)};
    return;
  }
  const items=[...p.events.map(e=>({...e,k:'e'})),...(V.showRumor?p.rumors.filter(m=>sortKey(m.when)).map(m=>({...m,k:'m'})):[])]
    .sort((a,b)=>sortKey(a.when).localeCompare(sortKey(b.when))||a.at.localeCompare(b.at));
  const editors=[...new Set(p.events.map(e=>e.author))];
  const cred=n=>`<span class="cred c${n}">${'●'.repeat(n)}${'○'.repeat(3-n)} ${CRED[n]}</span>`;
  const people=ids=>ids.map(id=>p.roles.find(r=>r.id===id)).filter(Boolean);
  pane.innerHTML=`
  ${p.roles.length?`<section class="cast"><h3>登場人物</h3>
    ${p.roles.map(r=>`<div class="cast-item">${av(r)}<div style="min-width:0"><div class="nm">${esc(r.name)}</div><div class="tag">${esc(r.tag)}</div></div></div>`).join('')}
    <button class="btn ghost sm" type="button" id="seeRel">看關係圖 →</button></section>`:''}
  <div class="controls">
    <div class="chips">${p.roles.length?`<span class="hint">只看：</span>`:''}${p.roles.map(r=>`<button class="chip" type="button" data-r="${r.id}" aria-pressed="${V.filter===r.id}">${av(r,1)}${esc(r.name)}</button>`).join('')}</div>
    <div class="legend">
      ${editors.map(u=>`<span><i class="dot" style="background:${col(u)}"></i>${esc(uname(u))}</span>`).join('')}
      <label class="toggle"><input type="checkbox" id="tgName" ${V.label==='name'?'checked':''}>標名字</label>
      <label class="toggle"><input type="checkbox" id="tgR" ${V.showRumor?'checked':''}><i class="dot rumor-dot"></i>顯示小道消息</label>
    </div>
  </div>
  <div class="tl-scroll">${items.length||ed?`<div class="tl" id="tl">
    ${items.map((e,i)=>{const k=sortKey(e.when), prev=items[i-1];const newYear=!prev||sortKey(prev.when).slice(0,4)!==k.slice(0,4);
      const dim=V.filter&&!e.roles.includes(V.filter);
      const head=`<span class="yr">${newYear?k.slice(0,4):''}</span><span class="date${fuzzy(e.when)?' fuzzy':''}" ${fuzzy(e.when)?'title="大概的時間"':''}>${esc(whenShort(e.when))}</span>`;
      if(e.k==='m')return `<button class="node rumor ${dim?'dim':''}" type="button" data-e="${e.id}" aria-current="${V.sel===e.id}">
        ${head}<span class="stem"></span><span class="pin"></span>
        <span class="ttl">${esc(e.title)}</span><span class="rtag">小道消息・${CRED[e.cred]}</span></button>`;
      return `<button class="node ${dim?'dim':''}" type="button" data-e="${e.id}" aria-current="${V.sel===e.id}">
        ${head}<span class="stem"></span><span class="pin" style="background:${col(e.author)}"></span>
        <span class="ttl">${esc(e.title)}</span>
        ${V.label==='name'?`<span class="by" style="background:${col(e.author)}">${esc(uname(e.author))}</span>`:''}
      </button>`}).join('')}
    ${ed?`<button class="node add" type="button" id="addNode"><span class="yr"></span><span class="date"></span><span class="stem" style="background:transparent"></span><span class="pin">＋</span><span class="ttl">新增事件</span></button>`:''}
  </div>`:`<div class="tl-empty">還沒有任何事件。</div>`}</div>
  <div id="detail"></div>
  <section class="section">
    <div class="row"><div><h3>小道消息</h3><div class="hint">瑣碎的小事，有時間的會用紫色點一起放上時間線。</div></div>${ed?`<button class="btn sm" id="addRumor" type="button">＋ 貼一則小道消息</button>`:''}</div>
    ${p.rumors.length?`<div class="rumors">${p.rumors.map(m=>`<button class="rumor-card ${V.filter&&!m.roles.includes(V.filter)?'dim':''}" type="button" data-e="${m.id}" aria-current="${V.sel===m.id}">
      <span class="row" style="width:100%">${cred(m.cred)}<span class="hint">${esc(whenLong(m.when))}</span></span>
      <span class="rc-t">${esc(m.title)}</span>
      <span class="hint">${people(m.roles).map(r=>esc(r.name)).join('、')}${m.roles.length?'・':''}${esc(uname(m.author))} 提供</span>
    </button>`).join('')}</div>`:`<div class="empty" style="margin-top:10px">還沒有小道消息。</div>`}
  </section>`;
  const sr=pane.querySelector('#seeRel'); if(sr)sr.onclick=()=>{V.tab='roles';render()};
  pane.querySelector('#tgR').onchange=()=>{V.showRumor=!V.showRumor;render()};
  pane.querySelector('#tgName').onchange=()=>{V.label=V.label==='name'?'color':'name';render()};
  const ar=pane.querySelector('#addRumor'); if(ar)ar.onclick=()=>rumorModal(p);
  pane.querySelectorAll('[data-r]').forEach(b=>b.onclick=()=>{V.filter=V.filter===b.dataset.r?null:b.dataset.r;render()});
  pane.querySelectorAll('[data-e]').forEach(b=>b.onclick=()=>{V.sel=V.sel===b.dataset.e?null:b.dataset.e;render();
    const d=document.getElementById('detail'); if(d&&V.sel)d.scrollIntoView({block:'nearest',behavior:'smooth'})});
  const add=pane.querySelector('#addNode'); if(add)add.onclick=()=>eventModal(p);
  const det=pane.querySelector('#detail');
  const e=p.events.find(x=>x.id===V.sel), rm=p.rumors.find(x=>x.id===V.sel);
  const peopleHtml=ids=>ids.length?`<div class="people">${people(ids).map(r=>`<span class="chip">${av(r,1)}${esc(r.name)}<span class="hint">${esc(r.tag)}</span></span>`).join('')}</div>`:'';
  const srcHtml=x=>x.photos.length?`<div class="thumbs view">${x.photos.map((s,i)=>photoSrc(s)?`<button type="button" class="thumb" data-ph="${i}"><img src="${esc(photoSrc(s))}" alt="照片 ${i+1}" loading="lazy"></button>`:`<span class="thumb wait">載入中</span>`).join('')}</div>`:'';
  const bindPh=x=>det.querySelectorAll('[data-ph]').forEach(b=>b.onclick=()=>lightbox(photoSrc(x.photos[+b.dataset.ph])));
  if(e){
    det.innerHTML=`<article class="detail" style="--who:${col(e.author)}">
      <div class="d-date">${esc(whenLong(e.when))}${fuzzy(e.when)?'<span class="fz">大概時間</span>':''}</div>
      <h2>${esc(e.title)}</h2>
      <div class="body">${esc(e.body)}</div>
      ${peopleHtml(e.roles)}${srcHtml(e)}
      <div class="foot">
        <span class="byline"><i class="dot" style="background:${col(e.author)}"></i><b>${esc(uname(e.author))}</b> 新增${e.editedBy&&e.editedBy!==e.author?`，<b>${esc(uname(e.editedBy))}</b> 修改過`:''}${e.fromRumor?'，由小道消息升級':''}</span>
        ${ed?`<span class="row" style="gap:6px"><button class="btn sm" id="edE" type="button">編輯</button><button class="btn sm ghost" id="delE" type="button">刪除</button></span>`:''}
      </div></article>`;
    bindPh(e);
    const edb=det.querySelector('#edE'); if(edb)edb.onclick=()=>eventModal(p,e);
    const dl=det.querySelector('#delE'); if(dl)dl.onclick=()=>confirmModal('刪除這個事件？','「'+e.title+'」和它的照片會從時間線上移除。',async()=>{await API.delItem(e);V.sel=null;await reload();toast('已刪除事件')});
  }else if(rm){
    det.innerHTML=`<article class="detail rumor-detail">
      <div class="row">${cred(rm.cred)}<span class="d-date">${esc(whenLong(rm.when))}</span></div>
      <h2>${esc(rm.title)}</h2>
      ${rm.body?`<div class="body">${esc(rm.body)}</div>`:''}
      ${peopleHtml(rm.roles)}${srcHtml(rm)}
      <div class="foot">
        <span class="byline"><i class="dot" style="background:${col(rm.author)}"></i><b>${esc(uname(rm.author))}</b> 貼的小道消息</span>
        ${ed?`<span class="row" style="gap:6px"><button class="btn sm primary" id="upR" type="button">放上主線</button><button class="btn sm" id="edR" type="button">編輯</button><button class="btn sm ghost" id="delR" type="button">刪除</button></span>`:''}
      </div></article>`;
    bindPh(rm);
    const up=det.querySelector('#upR'); if(up)up.onclick=()=>eventModal(p,rm,true);
    const er=det.querySelector('#edR'); if(er)er.onclick=()=>rumorModal(p,rm);
    const dr=det.querySelector('#delR'); if(dr)dr.onclick=()=>confirmModal('刪除這則小道消息？','「'+rm.title+'」會被移除。',async()=>{await API.delItem(rm);V.sel=null;await reload();toast('已刪除小道消息')});
  }else if(items.length){
    det.innerHTML=`<p class="hint" style="margin-top:14px">點時間線上的點，看事件內容。實心點是事件，顏色代表誰新增的；紫色點是小道消息；日期下有虛線的是大概時間。</p>`;
  }
}

/* ---------- 人物關係 ---------- */
function paneRoles(p,pane){
  const ed=canEdit(p);
  const nm=id=>(p.roles.find(r=>r.id===id)||{}).name||'?';
  pane.innerHTML=`<div class="section">
    <div class="row"><h3>人物</h3>${ed?`<button class="btn primary sm" id="addRole" type="button">＋ 新增人物</button>`:''}</div>
    ${p.roles.length?`<div class="roles">${p.roles.map(r=>{const n=p.events.filter(e=>e.roles.includes(r.id)).length;return `<div class="role">
      ${av(r)}<div class="info"><div class="nm">${esc(r.name)}</div><div class="tag">${esc(r.tag)}</div>${r.note?`<div class="note">${esc(r.note)}</div>`:''}<div class="cnt">出現在 ${n} 個事件</div></div>
      ${ed?`<button class="btn ghost sm" type="button" data-er="${r.id}">編輯</button>`:''}</div>`}).join('')}</div>`
    :`<div class="empty" style="margin-top:12px">還沒有人物。${ed?'先把主角、相關人、爆料者都加進來吧。':''}</div>`}
  </div>
  ${p.roles.length>1?`<div class="section">
    <div class="row"><h3>人物關係</h3>${ed?`<button class="btn sm" id="addRel" type="button">＋ 新增關係</button>`:''}</div>
    <div class="rel-wrap">
      <div class="rel-graph">${relSvg(p)}</div>
      <div class="rel-list">${p.rels.length?p.rels.map(l=>`<div class="rel">
        <span><b>${esc(nm(l.a))}</b> <span class="arrow">→</span> <b>${esc(nm(l.b))}</b></span>
        <span class="lbl">${esc(l.label)}</span>
        ${ed?`<button class="btn ghost sm" type="button" data-el="${l.id}">編輯</button>`:''}</div>`).join(''):`<div class="hint">還沒有關係說明。例如「A → B：前男友」。</div>`}</div>
    </div></div>`:''}`;
  const a=pane.querySelector('#addRole'); if(a)a.onclick=()=>roleModal(p);
  const al=pane.querySelector('#addRel'); if(al)al.onclick=()=>relModal(p);
  pane.querySelectorAll('[data-er]').forEach(b=>b.onclick=()=>roleModal(p,p.roles.find(r=>r.id===b.dataset.er)));
  pane.querySelectorAll('[data-el]').forEach(b=>b.onclick=()=>relModal(p,p.rels.find(l=>l.id===b.dataset.el)));
}
function relSvg(p){
  const W=380,H=310,cx=W/2,cy=H/2-8,n=p.roles.length,R=Math.min(118,52+n*15);
  const pos={};p.roles.forEach((r,i)=>{const t=-Math.PI/2+i*2*Math.PI/n;pos[r.id]=[cx+R*Math.cos(t),cy+R*Math.sin(t)]});
  const lines=p.rels.filter(l=>pos[l.a]&&pos[l.b]).map(l=>{const [x1,y1]=pos[l.a],[x2,y2]=pos[l.b];
    const lab=l.label.length>8?l.label.slice(0,8)+'…':l.label;
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="g-line"/><text x="${(x1+x2)/2}" y="${(y1+y2)/2}" class="g-lbl" text-anchor="middle" dominant-baseline="middle" paint-order="stroke">${esc(lab)}</text>`}).join('');
  const nodes=p.roles.map(r=>{const [x,y]=pos[r.id];return `<circle cx="${x}" cy="${y}" r="22" class="g-node"/><text x="${x}" y="${y}" class="g-ini" text-anchor="middle" dominant-baseline="central">${esc(r.name[0])}</text><text x="${x}" y="${y+39}" class="g-name" text-anchor="middle" paint-order="stroke">${esc(r.name)}</text>`}).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="人物關係圖">${lines}${nodes}</svg>`;
}

/* ---------- 留言板 ---------- */
function fmtTime(iso){const d=new Date(iso), now=new Date();const mins=(now-d)/6e4;
  if(mins<1)return '剛剛';if(mins<60)return Math.floor(mins)+' 分鐘前';if(mins<60*24)return Math.floor(mins/60)+' 小時前';
  return `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`}
function paneBoard(p,pane){
  const ed=canEdit(p), owner=perm(p)==='owner';
  const notes=[...p.notes].sort((a,b)=>(b.pinned?1:0)-(a.pinned?1:0)||b.at.localeCompare(a.at));
  pane.innerHTML=`<div class="section">
    <div><h3>留言板</h3><div class="hint">編輯者之間的備註：還沒查證的線索、分工、要補的照片，都可以寫在這裡。不會出現在時間線上。</div></div>
    ${ed?`<form class="composer" id="cf"><label for="nt" class="hint">寫給其他編輯者的備註</label>
      <textarea id="nt" maxlength="500" placeholder="寫點什麼…例如：6/5 的截圖有人比對過了嗎？" required></textarea>
      <div class="row"><span class="hint">以 <b style="color:${colT(p.me)}">${esc(uname(p.me))}</b> 發言</span><span class="row" style="gap:10px"><span class="hint" id="cnt">0 / 500</span><button class="btn primary sm" type="submit">貼上</button></span></div></form>`
      :`<div class="empty" style="margin-top:12px">你是僅瀏覽，可以看留言但不能發言。</div>`}
    <div class="board">${notes.length?notes.map(n=>`<div class="post${n.pinned?' pinned':''}" style="--who:${col(n.author)}">
      <div class="ph"><b style="color:${colT(n.author)}">${esc(uname(n.author))}</b><span class="time">${fmtTime(n.at)}</span>${n.pinned?'<span class="pinlbl">置頂</span>':''}
        <span class="pa">${owner?`<button class="btn ghost sm" type="button" data-pin="${n.id}">${n.pinned?'取消置頂':'置頂'}</button>`:''}${(n.author===p.me||owner)?`<button class="btn ghost sm" type="button" data-dn="${n.id}">刪除</button>`:''}</span></div>
      <div class="txt">${esc(n.text)}</div></div>`).join(''):`<div class="empty">還沒有留言。</div>`}</div>
  </div>`;
  const f=pane.querySelector('#cf');
  if(f){const ta=f.querySelector('#nt'),c=f.querySelector('#cnt');ta.oninput=()=>c.textContent=ta.value.length+' / 500';
    f.onsubmit=async ev=>{ev.preventDefault();const t=ta.value.trim();if(!t)return;
      await busy(f.querySelector('[type=submit]'),async()=>{try{await API.addNote(p.id,t);ta.value='';await reload();toast('已貼上留言')}catch(e){toast(errText(e))}});}}
  pane.querySelectorAll('[data-pin]').forEach(b=>b.onclick=()=>busy(b,async()=>{const n=p.notes.find(x=>x.id===b.dataset.pin);try{await API.pinNote(n.id,!n.pinned);await reload();}catch(e){toast(errText(e))}}));
  pane.querySelectorAll('[data-dn]').forEach(b=>b.onclick=()=>confirmModal('刪除這則留言？','刪掉就找不回來了。',async()=>{await API.delNote(b.dataset.dn);await reload();toast('已刪除留言')}));
}

/* ---------- 參與者 ---------- */
function paneMembers(p,pane){
  const owner=perm(p)==='owner';
  pane.innerHTML=`<div class="section">
    <div class="row"><span class="hint">每位參與者有自己的顏色，時間線和留言板都用這個顏色標示。</span>${owner?`<button class="btn sm" id="sh2" type="button">分享連結</button>`:''}</div>
    <div class="members">${Object.entries(p.members).map(([u,r])=>`<div class="member">
      <i class="dot" style="background:${col(u)};width:14px;height:14px"></i>
      <span class="nm">${esc(uname(u))}${u===p.me?'（你）':''}</span>
      <span class="hint">${p.events.filter(e=>e.author===u).length} 個事件・${p.notes.filter(e=>e.author===u).length} 則留言</span>
      ${owner&&r!=='owner'?`<select data-m="${u}" aria-label="${esc(uname(u))} 的權限"><option value="edit" ${r==='edit'?'selected':''}>可編輯</option><option value="view" ${r==='view'?'selected':''}>僅瀏覽</option><option value="remove">移除</option></select>`:`<span class="lvl ${r}">${permName[r]}</span>`}
    </div>`).join('')}</div>
    ${owner?`<p class="hint">把人移除後，如果他手上還有分享連結，還是可以重新加入。要完全擋掉，記得到「分享連結」換一條新的。</p>`:''}</div>`;
  const s=pane.querySelector('#sh2'); if(s)s.onclick=()=>shareModal(p);
  pane.querySelectorAll('[data-m]').forEach(sel=>sel.onchange=async()=>{
    const u=sel.dataset.m, v=sel.value;
    const doIt=async()=>{try{await API.setRole(u,v);await reload();toast(v==='remove'?'已移除':'已更新權限')}catch(e){toast(errText(e));render()}};
    if(v==='remove')confirmModal('移除「'+uname(u)+'」？','他會看不到這個懶人包，但他新增過的內容會留著。',doIt,'確定移除',()=>render());else doIt();});
}

/* ---------- 視窗 ---------- */
let onClose=null;
function modal(html,bind,wide){
  layer.innerHTML=`<div class="overlay" id="ov"><div class="modal${wide?' wide':''}" role="dialog" aria-modal="true">${html}</div></div>`;
  onClose=null;
  const ov=layer.querySelector('#ov');
  ov.addEventListener('mousedown',e=>{if(e.target===ov)close()});
  const m=ov.querySelector('.modal');
  m.querySelectorAll('[data-close]').forEach(b=>b.onclick=close);
  bind&&bind(m);
  const f=m.querySelector('input:not([type=checkbox]):not([type=radio]):not([type=file]),textarea'); if(f)f.focus();
}
function close(){if(!layer.innerHTML)return;layer.innerHTML='';const c=onClose;onClose=null;c&&c();}
document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
const errBox=`<div class="err" id="err" hidden></div>`;
const fail=(m,t)=>{const er=m.querySelector('#err');if(!er)return toast(t);er.textContent=t;er.hidden=false};
async function busy(btn,fn){if(!btn||btn.disabled)return;btn.disabled=true;const t=btn.textContent;btn.textContent='處理中…';try{await fn()}finally{if(btn.isConnected){btn.disabled=false;btn.textContent=t}}}
const submitter=m=>m.querySelector('[type=submit]');

function settingsModal(){
  const p=P;
  const sg=(k,opts)=>`<div class="seg" role="group">${opts.map(([v,t])=>`<button type="button" data-k="${k}" data-v="${v}" aria-pressed="${PREF[k]===v}">${t}</button>`).join('')}</div>`;
  const myC=p?(p.users[p.me]||{}).color:null;
  modal(`<h2>設定</h2><p class="lead">外觀設定只影響你自己看到的畫面；暱稱和代表色是你在這個懶人包裡給大家看的樣子。</p>
  <div class="form">
    ${p?`<div class="set-group"><h3>我在「${esc(p.title)}」</h3>
      <div class="set-row"><span class="set-l">暱稱</span><span class="set-v"><b>${esc(uname(p.me))}</b> <button class="btn sm" type="button" id="sNick">改暱稱</button></span></div>
      <div class="set-row"><span class="set-l">我的代表色</span><span class="set-v swatches">${PALETTE.map(c=>{const who=Object.keys(p.members).filter(u=>u!==p.me&&(p.users[u]||{}).color===c).map(uname);
        return `<button type="button" class="sw" data-c="${c}" style="background:var(${c})" aria-pressed="${c===myC}" aria-label="代表色${who.length?'（'+esc(who.join('、'))+' 也在用）':''}" title="${who.length?esc(who.join('、'))+' 也在用':'沒人用'}"></button>`}).join('')}</span></div>
      <div class="set-row"><span class="set-l">在其他裝置使用</span><span class="set-v"><button class="btn sm" type="button" id="sKey">拿我的專屬連結</button></span></div>
      ${perm(p)==='owner'?`<div class="set-row"><span class="set-l danger">刪除懶人包</span><span class="set-v"><button class="btn sm" type="button" id="sDel">刪除「${esc(p.title.length>8?p.title.slice(0,8)+'…':p.title)}」</button></span></div>`:''}
    </div>`:`<p class="hint" style="margin:0">進入某個懶人包後，這裡也可以改那包的暱稱和代表色。</p>`}
    <div class="set-group"><h3>外觀</h3>
      <div class="set-row"><span class="set-l">色系</span><span class="set-v">${sg('pal',[['macaron','馬卡龍'],['morandi','莫蘭迪'],['mono','黑白']])}</span></div>
      <div class="set-row"><span class="set-l">深淺色</span><span class="set-v">${sg('theme',[['system','自動'],['light','淺色'],['dark','深色']])}</span></div>
      <p class="hint" style="margin:-4px 0 0">「自動」會跟著你手機或電腦的設定：手機是深色模式，這裡就變深色。</p>
      <div class="set-row"><span class="set-l">字體大小</span><span class="set-v">${sg('size',[['s','小'],['m','中'],['l','大']])}</span></div>
    </div>
    <div class="actions"><button class="btn primary" type="button" data-close>完成</button></div>
  </div>`,m=>{
    m.querySelectorAll('[data-k]').forEach(b=>b.onclick=()=>{PREF[b.dataset.k]=b.dataset.v;applyPrefs();render();settingsModal()});
    m.querySelectorAll('[data-c]').forEach(b=>b.onclick=()=>busy(b,async()=>{try{await API.updateMe(p.id,null,b.dataset.c);await reload();settingsModal();toast('代表色已更新')}catch(e){toast(errText(e))}}));
    const sn=m.querySelector('#sNick'); if(sn)sn.onclick=()=>nickModal(p);
    const sk=m.querySelector('#sKey'); if(sk)sk.onclick=()=>keyModal(p);
    const sd=m.querySelector('#sDel'); if(sd)sd.onclick=()=>deletePackModal(p);
  });
}
async function keyModal(p){
  let k;try{k=await API.myKey(p.id);}catch(e){return toast(errText(e));}
  const link=linkFor(k);
  modal(`<h2>在其他裝置使用</h2><p class="lead">換手機、換電腦，或清掉瀏覽器資料後，用這條連結就能以「${esc(uname(p.me))}」的身分回到這個懶人包${perm(p)==='owner'?'，作者權限也會跟著你':''}。</p>
  <div class="form"><div class="key-box"><div class="code">${esc(link)}</div></div>
  <p class="hint" style="margin:0"><b>這是你個人的鑰匙，不要傳給別人。</b>拿到的人可以冒用你的名字發言。建議存在自己的備忘錄。</p>
  <div class="actions"><button class="btn" type="button" data-copy="${esc(link)}">複製</button><button class="btn primary" type="button" data-close>完成</button></div></div>`,m=>bindCopy(m));
}
function deletePackModal(p){
  modal(`<h2>刪除整個懶人包？</h2><p class="lead">「${esc(p.title)}」的人物、事件、小道消息、照片和留言會全部刪除，所有人都看不到，而且找不回來。</p>
  <form class="form" id="f"><div class="field"><label for="dc">請輸入懶人包名稱確認</label><input id="dc" autocomplete="off"></div>${errBox}
  <div class="actions"><button class="btn ghost" type="button" data-close>取消</button><button class="btn primary" type="submit">永久刪除</button></div></form>`,m=>{
    m.querySelector('#f').onsubmit=ev=>{ev.preventDefault();if(m.querySelector('#dc').value.trim()!==p.title)return fail(m,'名稱不一樣，請照著輸入。');
      busy(submitter(m),async()=>{try{await API.deletePack(p.id,[...p.events,...p.rumors].flatMap(x=>x.photos));close();PACKS=null;P=null;go('#/');toast('已刪除懶人包')}catch(e){fail(m,errText(e))}});};
  });
}
function nickModal(p){
  modal(`<h2>改暱稱</h2><p class="lead">這個暱稱只用在這個懶人包裡。改了之後，你之前新增的內容也會一起換成新暱稱。</p>
  <form class="form" id="f"><div class="field"><label for="nk">暱稱</label><input id="nk" required maxlength="12" value="${esc(uname(p.me))}"></div>${errBox}
  <div class="actions"><button class="btn ghost" type="button" data-close>取消</button><button class="btn primary" type="submit">儲存</button></div></form>`,m=>{
    m.querySelector('#f').onsubmit=e=>{e.preventDefault();const nm=m.querySelector('#nk').value.trim();
      busy(submitter(m),async()=>{try{await API.updateMe(p.id,nm,null);close();await reload();toast('暱稱改成「'+nm+'」')}catch(er){fail(m,errText(er))}});};
  });
}
function packModal(p){
  modal(`<h2>編輯名稱</h2><form class="form" id="f">
    <div class="field"><label for="np-t">事件名稱</label><input id="np-t" required maxlength="60" value="${esc(p.title)}"></div>
    <div class="field"><label for="np-s">一句話簡介</label><input id="np-s" maxlength="100" value="${esc(p.summary)}"></div>${errBox}
    <div class="actions"><button class="btn ghost" type="button" data-close>取消</button><button class="btn primary" type="submit">儲存</button></div></form>`,m=>{
    m.querySelector('#f').onsubmit=e=>{e.preventDefault();
      busy(submitter(m),async()=>{try{await API.updatePack(p.id,{title:m.querySelector('#np-t').value.trim(),summary:m.querySelector('#np-s').value.trim()});close();await reload();toast('已更新')}catch(er){fail(m,errText(er))}});};
  });
}

/* ---------- 照片 ---------- */
async function shrink(file){
  const url=URL.createObjectURL(file);const img=new Image();
  try{await new Promise((res,rej)=>{img.onload=res;img.onerror=rej;img.src=url});
    const k=Math.min(1,1600/Math.max(img.width,img.height));const c=document.createElement('canvas');
    c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);
    const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(img,0,0,c.width,c.height);
    return await new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(new Error('toBlob')),'image/jpeg',.82));
  }finally{URL.revokeObjectURL(url)}}
const photoField=()=>`<div class="field"><span class="lbl">照片（截圖、證據）</span><div class="thumbs" id="thumbs"></div>
  <div><label class="btn sm" for="ph-in" tabindex="0">＋ 加照片</label><input id="ph-in" type="file" accept="image/*" multiple hidden></div><span class="hint">最多 12 張。照片只有拿到連結的人看得到。</span></div>`;
// list 裡每一項是 {path} 舊照片，或 {blob,url} 新照片
function bindPhotos(m,paths){
  const list=paths.map(path=>({path,url:photoSrc(path)}));
  const box=m.querySelector('#thumbs'), inp=m.querySelector('#ph-in');
  const draw=()=>{box.innerHTML=list.map((x,i)=>`<span class="thumb">${x.url?`<img src="${esc(x.url)}" alt="照片 ${i+1}">`:''}<button type="button" class="x" data-x="${i}" aria-label="移除這張照片">×</button></span>`).join('');
    box.querySelectorAll('[data-x]').forEach(b=>b.onclick=()=>{const [x]=list.splice(+b.dataset.x,1);if(x.blob)URL.revokeObjectURL(x.url);draw()})};
  m.querySelector('label[for=ph-in]').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();inp.click()}};
  inp.onchange=async()=>{for(const f of inp.files){if(list.length>=12){toast('最多 12 張照片');break}
    try{const blob=await shrink(f);list.push({blob,url:URL.createObjectURL(blob)})}catch(e){toast('有一張照片讀不進來，請換一張試試')}}inp.value='';draw()};
  draw();return list}
// 上傳新照片，回傳路徑清單與被拿掉的舊照片
async function commitPhotos(packId,list,oldPaths){
  const out=[];
  for(const x of list){if(x.path)out.push(x.path);else{const path=await API.uploadPhoto(packId,x.blob);URLS[path]=x.url;out.push(path)}}
  return {paths:out,removed:oldPaths.filter(p=>!out.includes(p))};
}
function lightbox(src){if(!src)return;modal(`<img src="${esc(src)}" alt="照片" style="display:block;margin:0 auto;max-height:75vh;width:auto;max-width:100%"><div class="actions"><button class="btn primary" type="button" data-close>關閉</button></div>`,null,true)}

/* ---------- 新增／編輯 ---------- */
function newPackModal(){
  modal(`<h2>開一壺新茶</h2><p class="lead">一個懶人包就是一個八卦大事件。建好之後先輸入有哪些人物，再到時間線加事件。</p>
  <form class="form" id="f">
    <div class="field"><label for="np-t">事件名稱</label><input id="np-t" required maxlength="60" placeholder="例如：某某與某某的合約糾紛"></div>
    <div class="field"><label for="np-s">一句話簡介</label><input id="np-s" maxlength="100" placeholder="讓別人一眼知道在講什麼"></div>
    <div class="field"><label for="np-n">你在這包裡的暱稱</label><input id="np-n" required maxlength="12" value="${esc((PACKS&&PACKS[0]&&PACKS[0].my_nickname)||'')}"><span class="hint">只要輸入這一次，之後新增事件、傳聞、留言都會自動用這個暱稱。</span></div>
    ${errBox}
    <div class="actions"><button class="btn ghost" type="button" data-close>取消</button><button class="btn primary" type="submit">建立，接著新增人物</button></div>
  </form>`,m=>{
    m.querySelector('#f').onsubmit=e=>{e.preventDefault();
      busy(submitter(m),async()=>{try{
        const id=await API.createPack(m.querySelector('#np-t').value.trim(),m.querySelector('#np-s').value.trim(),m.querySelector('#np-n').value.trim(),'c1');
        PACKS=null;close();location.hash='#/p/'+id;
        const wait=setInterval(()=>{if(P&&P.id===id){clearInterval(wait);V.tab='roles';render();roleModal(P,null,true)}},100);setTimeout(()=>clearInterval(wait),8000);
      }catch(er){fail(m,errText(er))}});};
  });
}

function roleModal(p,r,first){
  modal(`<h2>${r?'編輯人物':'新增人物'}</h2>${first?`<p class="lead">懶人包建好了。先輸入這件事裡有哪些人，可以一次加好幾位，之後再補人物關係。</p>`:''}
  <form class="form" id="f">
    <div class="field"><label for="r-n">名字或稱呼</label><input id="r-n" required maxlength="20" value="${esc(r?.name)}" placeholder="例如：小薇"></div>
    <div class="field"><label for="r-t">身分</label><input id="r-t" maxlength="30" value="${esc(r?.tag)}" placeholder="例如：前男友、經紀人、爆料者"></div>
    <div class="field"><label for="r-o">備註（選填）</label><input id="r-o" maxlength="80" value="${esc(r?.note)}"></div>
    ${errBox}
    <div class="actions">
      ${r?`<button class="btn ghost" type="button" id="del" style="margin-right:auto">刪除人物</button>`:''}
      <button class="btn ghost" type="button" data-close>${first?'稍後再加':'取消'}</button>
      ${r?'':`<button class="btn" type="submit" data-more="1">儲存，再加一位</button>`}
      <button class="btn primary" type="submit">儲存</button></div>
  </form>`,m=>{
    let more=false,btn=null;
    m.querySelectorAll('[type=submit]').forEach(b=>b.onclick=()=>{more=!!b.dataset.more;btn=b});
    m.querySelector('#f').onsubmit=e=>{e.preventDefault();
      const v={name:m.querySelector('#r-n').value.trim(),tag:m.querySelector('#r-t').value.trim(),note:m.querySelector('#r-o').value.trim()};
      busy(btn||submitter(m),async()=>{try{await API.savePerson(p.id,r&&r.id,v);await reload();toast(r?'已更新人物':'已新增「'+v.name+'」');
        if(more)roleModal(P,null,false);else close();}catch(er){fail(m,errText(er))}});};
    const d=m.querySelector('#del'); if(d)d.onclick=()=>confirmModal('刪除「'+r.name+'」？','他跟別人的關係也會一起刪掉，事件上的標註會拿掉。',async()=>{await API.delPerson(r.id);V.filter=null;await reload();toast('已刪除人物')});
  });
}

function relModal(p,l){
  const opts=sel=>p.roles.map(r=>`<option value="${r.id}" ${sel===r.id?'selected':''}>${esc(r.name)}</option>`).join('');
  modal(`<h2>${l?'編輯關係':'新增關係'}</h2><p class="lead">說明兩個人之間的關係，看的人就能快速理解誰是誰。</p>
  <form class="form" id="f">
    <div class="inline"><div class="field"><label for="l-a">誰</label><select id="l-a">${opts(l?.a||p.roles[0].id)}</select></div>
    <div class="field"><label for="l-b">對誰</label><select id="l-b">${opts(l?.b||p.roles[1].id)}</select></div></div>
    <div class="field"><label for="l-t">是什麼關係</label><input id="l-t" required maxlength="30" value="${esc(l?.label)}" placeholder="例如：前男友、經紀人、閨蜜、爆料者"></div>
    ${errBox}
    <div class="actions">${l?`<button class="btn ghost" type="button" id="del" style="margin-right:auto">刪除關係</button>`:''}<button class="btn ghost" type="button" data-close>取消</button><button class="btn primary" type="submit">儲存</button></div>
  </form>`,m=>{
    m.querySelector('#f').onsubmit=e=>{e.preventDefault();
      const v={a:m.querySelector('#l-a').value,b:m.querySelector('#l-b').value,label:m.querySelector('#l-t').value.trim()};
      if(v.a===v.b)return fail(m,'請選兩個不同的人。');
      busy(submitter(m),async()=>{try{await API.saveRel(p.id,l&&l.id,v);close();await reload();toast('已儲存關係')}catch(er){fail(m,errText(er))}});};
    const d=m.querySelector('#del'); if(d)d.onclick=()=>confirmModal('刪除這條關係？','「'+l.label+'」會從關係圖拿掉。',async()=>{await API.delRel(l.id);await reload();toast('已刪除關係')});
  });
}

const rolePick=(p,sel)=>p.roles.length?`<div class="pick">${p.roles.map(r=>`<label><input type="checkbox" class="rp" value="${r.id}" ${sel&&sel.includes(r.id)?'checked':''}><span class="chip">${av(r,1)}${esc(r.name)}</span></label>`).join('')}</div>`:`<span class="hint">還沒有人物，可以先到「人物關係」新增。</span>`;

// e：要編輯的事件；或 upgrade=true 時 e 是要放上主線的小道消息
function eventModal(p,e,upgrade){
  const D=e||null;
  modal(`<h2>${upgrade?'放上主線，變成大事件':e?'編輯事件':'新增事件'}</h2><p class="lead">${upgrade?'確認內容和時間後，這則小道消息會變成時間線上的大事件。':`事件會依時間排到時間線上，並用你的暱稱「${esc(uname(p.me))}」和顏色標示。`}</p>
  <form class="form" id="f">
    ${whenField(D&&D.when.type!=='none'?D.when:null,false)}
    <div class="field"><label for="e-t">標題</label><input id="e-t" required maxlength="40" value="${esc(D?.title)}" placeholder="一句話說發生什麼事"></div>
    <div class="field"><label for="e-b">詳細內容</label><textarea id="e-b" placeholder="經過、誰說了什麼、網友反應…">${esc(D?.body)}</textarea></div>
    <div class="field"><span class="lbl">相關人物</span>${rolePick(p,D?.roles)}</div>
    ${photoField()}
    ${errBox}
    <div class="actions"><button class="btn ghost" type="button" data-close>取消</button><button class="btn primary" type="submit">${upgrade?'放上主線':e?'儲存修改':'放上時間線'}</button></div>
  </form>`,m=>{
    bindWhen(m);const photos=bindPhotos(m,D?D.photos:[]);
    m.querySelector('#f').onsubmit=ev=>{ev.preventDefault();
      const w=readWhen(m); if(typeof w==='string')return fail(m,w);
      busy(submitter(m),async()=>{try{
        const ph=await commitPhotos(p.id,photos,D?D.photos:[]);
        const v={kind:'event',when:w,title:m.querySelector('#e-t').value.trim(),body:m.querySelector('#e-b').value.trim(),
          roles:[...m.querySelectorAll('.rp:checked')].map(i=>i.value),photos:ph.paths};
        const row=await API.saveItem(p.id,e&&e.id,v);
        API.removePhotos(ph.removed).catch(()=>{});
        V.sel=row.id;V.tab='timeline';close();await reload();toast(upgrade?'已放上主線':e?'已儲存修改':'已放上時間線');
        setTimeout(()=>{const n=document.querySelector('.node[aria-current="true"]');if(n)n.scrollIntoView({inline:'center',block:'nearest'})},30);
      }catch(er){fail(m,errText(er))}});};
  });
}

function rumorModal(p,m0){
  const c=m0?.cred||1;
  modal(`<h2>${m0?'編輯小道消息':'貼一則小道消息'}</h2><p class="lead">真實但比較瑣碎、不算大事件的小事貼這裡，會用紫色便利貼顯示。之後覺得重要，可以一鍵放上主線。</p>
  <form class="form" id="f">
    <div class="field"><label for="m-t">發生了什麼小事</label><input id="m-t" required maxlength="50" value="${esc(m0?.title)}" placeholder="例如：他在限動換了新頭貼"></div>
    <div class="field"><label for="m-b">補充（選填）</label><textarea id="m-b" style="min-height:70px" placeholder="細節、在哪裡看到的">${esc(m0?.body)}</textarea></div>
    ${whenField(m0?.when||{type:'none'},true)}
    <div class="field"><span class="lbl">可信度</span><div class="pick">${[1,2,3].map(n=>`<label><input type="radio" name="cred" value="${n}" ${n===c?'checked':''}><span class="chip" style="padding-left:10px">${'●'.repeat(n)}${'○'.repeat(3-n)} ${CRED[n]}</span></label>`).join('')}</div><span class="hint">三顆全滿＝真人真事。</span></div>
    <div class="field"><span class="lbl">跟誰有關</span>${rolePick(p,m0?.roles)}</div>
    ${photoField()}
    ${errBox}
    <div class="actions"><button class="btn ghost" type="button" data-close>取消</button><button class="btn primary" type="submit">貼上</button></div>
  </form>`,m=>{
    bindWhen(m);const photos=bindPhotos(m,m0?m0.photos:[]);
    m.querySelector('#f').onsubmit=ev=>{ev.preventDefault();
      const w=readWhen(m); if(typeof w==='string')return fail(m,w);
      busy(submitter(m),async()=>{try{
        const ph=await commitPhotos(p.id,photos,m0?m0.photos:[]);
        const v={kind:'rumor',title:m.querySelector('#m-t').value.trim(),body:m.querySelector('#m-b').value.trim(),when:w,
          cred:+m.querySelector('input[name=cred]:checked').value,roles:[...m.querySelectorAll('.rp:checked')].map(i=>i.value),photos:ph.paths};
        const row=await API.saveItem(p.id,m0&&m0.id,v);
        API.removePhotos(ph.removed).catch(()=>{});
        V.sel=row.id;close();await reload();toast(m0?'已儲存':'已貼上小道消息');
      }catch(er){fail(m,errText(er))}});};
  });
}

function bindCopy(m){
  m.querySelectorAll('[data-copy]').forEach(b=>b.onclick=()=>{const t=b.dataset.copy;
    try{navigator.clipboard.writeText(t).then(()=>toast('已複製'),()=>toast('無法自動複製，請手動選取文字'))}catch(e){toast('無法自動複製，請手動選取文字')}});
}
async function shareModal(p){
  let L;try{L=await API.links(p.id);}catch(e){return toast(errText(e));}
  const box=lv=>{const isE=lv==='edit';const link=linkFor(isE?L.edit_token:L.view_token);
    return `<div class="share-card">
      <div><h3>${isE?'可以一起編輯':'只能看'}</h3><div class="hint">${isE?'可以新增人物、事件、小道消息，也能在留言板發言':'看得到時間線、人物和留言，但不能改'}</div></div>
      <div class="share-box"><div class="k">私人連結<button class="btn sm" type="button" data-copy="${esc(link)}">複製</button></div><div class="code">${esc(link)}</div><div class="hint">朋友點開、輸入暱稱就加入了。</div></div>
      <div><button class="btn sm ghost" type="button" data-regen="${lv}" style="padding-left:0">換一條新的（舊連結會失效）</button></div>
    </div>`};
  modal(`<h2>分享連結</h2><p class="lead">「只能看」和「一起編輯」是分開的兩條連結。給朋友哪一條，就決定他的權限。連結就是鑰匙，只傳給你信任的人。</p>
  <div class="form">
    <div class="share-grid">${box('view')}${box('edit')}</div>
    <p class="hint" style="margin:0">換新連結後，還沒加入的人要用新的才進得來；已經加入的人不受影響，要請誰離開可以到「參與者」移除。</p>
    <div class="actions"><button class="btn primary" type="button" data-close>完成</button></div>
  </div>`,m=>{
    bindCopy(m);
    m.querySelectorAll('[data-regen]').forEach(b=>b.onclick=()=>busy(b,async()=>{try{await API.regen(p.id,b.dataset.regen);await shareModal(p);toast('已換新連結，舊的失效了')}catch(e){toast(errText(e))}}));
  },true);
}

function confirmModal(t,msg,ok,okText,onCancel){
  modal(`<h2>${esc(t)}</h2><p class="lead">${esc(msg)}</p>${errBox}<div class="actions" style="margin-top:16px"><button class="btn ghost" type="button" data-close>取消</button><button class="btn primary" type="button" id="ok">${esc(okText||'確定刪除')}</button></div>`,
  m=>{onClose=onCancel||null;const b=m.querySelector('#ok');b.onclick=()=>busy(b,async()=>{try{onClose=null;await ok();close()}catch(e){fail(m,errText(e))}})});
}

let tt;
function toast(msg){clearTimeout(tt);let el=document.querySelector('.toast');if(!el){el=document.createElement('div');el.className='toast';el.setAttribute('role','status');document.body.appendChild(el)}
  el.textContent=msg;tt=setTimeout(()=>el.remove(),2600)}

/* ---------- 啟動 ---------- */
(async()=>{
  if(!API.configured())return bigError('還差一步','網站還沒連上資料庫。請在 <code>config.js</code> 填入 Supabase 的網址和公開金鑰。');
  try{await API.init();}catch(e){
    if(e.code==='anon_disabled')return bigError('還差一步','Supabase 還沒開啟「匿名登入」。請到 Supabase 後台 Authentication → Sign In / Providers，打開 <b>Allow anonymous sign-ins</b>。',['重新整理',()=>location.reload()]);
    return bigError('連不上',esc(errText(e)),['重新整理',()=>location.reload()]);
  }
  route();
})();
})();
