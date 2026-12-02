/* Tea Time 資料層：所有跟 Supabase 溝通的程式都在這裡。 */
(function(){
const BUCKET='photos';
let sb=null, chan=null;

function fail(error){
  if(!error)return;
  const msg=String(error.message||error);
  const e=new Error(msg); e.code=(msg.match(/[a-z_]+/)||[''])[0]; e.raw=error; throw e;
}
// 確保有登入身分（匿名）；手機瀏覽器有時會把登入狀態弄丟，弄丟就重新拿一個
async function ensure(){
  const {data:{session}}=await sb.auth.getSession();
  if(session)return;
  const {error}=await sb.auth.signInAnonymously();
  if(error){const e=new Error(error.message);e.code='anon_disabled';throw e;}
}
const authLost=e=>e&&(e.code==='42501'||e.code==='PGRST301'||e.code==='PGRST303'||/permission denied|JWT|not_signed_in/i.test(e.message||''));
// q 是「產生請求的函式」，失敗時可以重送一次
const one=async q=>{
  await ensure();
  let {data,error}=await q();
  if(error&&authLost(error)){
    const {error:re}=await sb.auth.refreshSession();
    if(re){await sb.auth.signOut({scope:'local'}).catch(()=>{});}
    await ensure();
    ({data,error}=await q());
  }
  fail(error); return data;
};

const toWhen=r=>r.when_type==='none'?{type:'none'}:{type:r.when_type,v:r.when_v,label:r.when_label||''};
const fromItem=r=>({id:r.id,kind:r.kind,when:toWhen(r),title:r.title,body:r.body||'',roles:r.people||[],photos:r.photos||[],
  cred:r.cred||1,author:r.author,editedBy:r.edited_by,fromRumor:r.from_rumor,at:r.created_at});
const toItem=v=>{const w=v.when||{type:'none'};return {when_type:w.type,when_v:w.type==='none'?null:w.v,when_label:w.type==='custom'?w.label:null,
  title:v.title,body:v.body||'',people:v.roles||[],photos:v.photos||[],cred:v.kind==='rumor'?(v.cred||1):null,kind:v.kind};};

const api={
  configured(){const c=window.TEATIME_CONFIG||{};return !!(c.url&&c.key);},
  async init(){
    const c=window.TEATIME_CONFIG;
    sb=window.supabase.createClient(c.url,c.key,{auth:{persistSession:true,autoRefreshToken:true,storageKey:'teatime-auth'}});
    await ensure();
    sb.auth.onAuthStateChange(ev=>{if(ev==='SIGNED_OUT')setTimeout(()=>ensure().catch(()=>{}),0);});
  },
  myPacks:()=>one(()=>sb.rpc('my_packs')),
  createPack:(title,summary,nick,color)=>one(()=>sb.rpc('create_pack',{p_title:title,p_summary:summary,p_nickname:nick,p_color:color})),
  async peek(token){const d=await one(()=>sb.rpc('peek_link',{p_token:token}));return d&&d[0]||null;},
  join:(token,nick,color)=>one(()=>sb.rpc('join_link',{p_token:token,p_nickname:nick,p_color:color})),

  async loadPack(id,retry){
    await ensure();
    const q=t=>sb.from(t).select('*').eq('pack_id',id).order('created_at');
    const [pk,me,mem,ppl,rel,it,nt]=await Promise.all([
      sb.from('packs').select('*').eq('id',id).maybeSingle(), sb.rpc('tt_me',{p:id}),
      q('members'),q('people'),q('rels'),q('items'),q('notes')]);
    const bad=[pk,me,mem,ppl,rel,it,nt].find(r=>r.error);
    if(bad&&!retry&&authLost(bad.error)){await sb.auth.refreshSession().catch(()=>{});return api.loadPack(id,true);}
    [pk,me,mem,ppl,rel,it,nt].forEach(r=>fail(r.error));
    if(!pk.data||!me.data)return null;
    const members={},users={};
    mem.data.forEach(m=>{members[m.id]=m.role;users[m.id]={name:m.nickname,color:'--'+m.color};});
    const items=it.data.map(fromItem);
    return {id,title:pk.data.title,summary:pk.data.summary,me:me.data,members,users,
      roles:ppl.data.map(r=>({id:r.id,name:r.name,tag:r.tag,note:r.note})),
      rels:rel.data.map(l=>({id:l.id,a:l.a,b:l.b,label:l.label})),
      events:items.filter(x=>x.kind==='event'),rumors:items.filter(x=>x.kind==='rumor'),
      notes:nt.data.map(n=>({id:n.id,author:n.author,text:n.body,pinned:n.pinned,at:n.created_at}))};
  },
  updatePack:(id,v)=>one(()=>sb.from('packs').update(v).eq('id',id)),
  async deletePack(id,photos){await ensure();if(photos.length)await sb.storage.from(BUCKET).remove(photos);return one(()=>sb.from('packs').delete().eq('id',id));},
  updateMe:(pack,nick,color)=>one(()=>sb.rpc('update_me',{p_pack:pack,p_nickname:nick,p_color:color?color.replace('--',''):null})),
  myKey:pack=>one(()=>sb.rpc('my_key',{p_pack:pack})),
  async links(pack){const d=await one(()=>sb.rpc('get_links',{p_pack:pack}));return d[0];},
  regen:(pack,level)=>one(()=>sb.rpc('regen_link',{p_pack:pack,p_level:level})),
  setRole:(member,role)=>one(()=>sb.rpc('set_member_role',{p_member:member,p_role:role})),

  savePerson:(pack,id,v)=>id?one(()=>sb.from('people').update(v).eq('id',id)):one(()=>sb.from('people').insert({pack_id:pack,...v})),
  delPerson:id=>one(()=>sb.from('people').delete().eq('id',id)),
  saveRel:(pack,id,v)=>id?one(()=>sb.from('rels').update(v).eq('id',id)):one(()=>sb.from('rels').insert({pack_id:pack,...v})),
  delRel:id=>one(()=>sb.from('rels').delete().eq('id',id)),
  async saveItem(pack,id,v){
    const row=toItem(v);
    if(id)return one(()=>sb.from('items').update(row).eq('id',id).select('id').single());
    return one(()=>sb.from('items').insert({pack_id:pack,...row}).select('id').single());
  },
  async delItem(item){await one(()=>sb.from('items').delete().eq('id',item.id));if(item.photos.length)await sb.storage.from(BUCKET).remove(item.photos);},
  addNote:(pack,text)=>one(()=>sb.from('notes').insert({pack_id:pack,body:text})),
  pinNote:(id,pinned)=>one(()=>sb.from('notes').update({pinned}).eq('id',id)),
  delNote:id=>one(()=>sb.from('notes').delete().eq('id',id)),

  async uploadPhoto(pack,blob){
    const path=`${pack}/${crypto.randomUUID()}.jpg`;
    await one(()=>sb.storage.from(BUCKET).upload(path,blob,{contentType:'image/jpeg',cacheControl:'31536000'}));
    return path;
  },
  async removePhotos(paths){await ensure();if(paths.length)await sb.storage.from(BUCKET).remove(paths);},
  async photoUrls(paths){
    if(!paths.length)return {};
    const d=await one(()=>sb.storage.from(BUCKET).createSignedUrls(paths,60*60*12));
    const out={};d.forEach(x=>{if(x.signedUrl)out[x.path]=x.signedUrl;});return out;
  },

  subscribe(pack,cb){
    api.unsubscribe();
    chan=sb.channel('pack-'+pack);
    ['packs','members','people','rels','items','notes'].forEach(t=>chan.on('postgres_changes',{event:'*',schema:'public',table:t},cb));
    chan.subscribe();
  },
  unsubscribe(){if(chan){sb.removeChannel(chan);chan=null;}},
  _client:()=>sb
};
window.TT_API=api;
})();
