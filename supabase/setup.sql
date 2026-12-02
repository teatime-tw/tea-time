-- =========================================================
-- Tea Time 資料庫設定
-- 用法：Supabase 後台 → SQL Editor → New query → 整段貼上 → Run
-- 可以重複執行（會先清掉舊的 Tea Time 資料表再重建，資料會不見！）
-- =========================================================

-- ---------- 清除舊版 ----------
drop table if exists public.notes cascade;
drop table if exists public.items cascade;
drop table if exists public.rels cascade;
drop table if exists public.people cascade;
drop table if exists public.member_keys cascade;
drop table if exists public.member_devices cascade;
drop table if exists public.members cascade;
drop table if exists public.pack_links cascade;
drop table if exists public.packs cascade;

-- ---------- 資料表 ----------
create table public.packs (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 60),
  summary text not null default '' check (char_length(summary) <= 100),
  created_at timestamptz not null default now()
);

-- 分享連結（只有作者讀得到，透過函式）
create table public.pack_links (
  pack_id uuid primary key references public.packs(id) on delete cascade,
  view_token text not null unique,
  edit_token text not null unique
);

-- 參與者：每個懶人包裡的一個暱稱
create table public.members (
  id uuid primary key default gen_random_uuid(),
  pack_id uuid not null references public.packs(id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 12),
  color text not null default 'c1' check (color in ('c1','c2','c3','c4','c5','c6')),
  role text not null check (role in ('owner','edit','view')),
  created_at timestamptz not null default now(),
  unique (pack_id, nickname)
);

-- 哪些瀏覽器（匿名登入的使用者）代表這位參與者
create table public.member_devices (
  member_id uuid not null references public.members(id) on delete cascade,
  user_id uuid not null,
  pack_id uuid not null references public.packs(id) on delete cascade,
  primary key (member_id, user_id),
  unique (pack_id, user_id)
);

-- 個人專屬鑰匙（換裝置用），只有本人讀得到，透過函式
create table public.member_keys (
  member_id uuid primary key references public.members(id) on delete cascade,
  key text not null unique
);

create table public.people (
  id uuid primary key default gen_random_uuid(),
  pack_id uuid not null references public.packs(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 20),
  tag text not null default '' check (char_length(tag) <= 30),
  note text not null default '' check (char_length(note) <= 80),
  created_at timestamptz not null default now()
);

create table public.rels (
  id uuid primary key default gen_random_uuid(),
  pack_id uuid not null references public.packs(id) on delete cascade,
  a uuid not null references public.people(id) on delete cascade,
  b uuid not null references public.people(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 30),
  created_at timestamptz not null default now(),
  check (a <> b)
);

-- 事件與傳聞放同一張表，kind 分辨；傳聞升級＝把 kind 改成 event
create table public.items (
  id uuid primary key default gen_random_uuid(),
  pack_id uuid not null references public.packs(id) on delete cascade,
  kind text not null check (kind in ('event','rumor')),
  when_type text not null check (when_type in ('day','month','year','custom','none')),
  when_v text,
  when_label text,
  title text not null check (char_length(title) between 1 and 50),
  body text not null default '' check (char_length(body) <= 5000),
  people uuid[] not null default '{}',
  photos text[] not null default '{}' check (cardinality(photos) <= 12),
  cred int check (cred between 1 and 3),
  from_rumor boolean not null default false,
  author uuid references public.members(id) on delete set null,
  edited_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind = 'event' or cred is not null),
  check (kind = 'rumor' or when_type <> 'none')
);

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  pack_id uuid not null references public.packs(id) on delete cascade,
  author uuid references public.members(id) on delete set null,
  body text not null check (char_length(body) between 1 and 500),
  pinned boolean not null default false,
  created_at timestamptz not null default now()
);

create index on public.members (pack_id);
create index on public.member_devices (user_id);
create index on public.people (pack_id);
create index on public.rels (pack_id);
create index on public.items (pack_id);
create index on public.notes (pack_id);

-- ---------- 小工具 ----------
create or replace function public.tt_token() returns text
language sql volatile as $$ select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') $$;

-- 我在這包的參與者 id
create or replace function public.tt_me(p uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select member_id from member_devices where pack_id = p and user_id = auth.uid()
$$;

-- 我在這包的權限：owner / edit / view / null
create or replace function public.tt_role(p uuid) returns text
language sql stable security definer set search_path = public as $$
  select m.role from member_devices d join members m on m.id = d.member_id
  where d.pack_id = p and d.user_id = auth.uid()
$$;

create or replace function public.tt_can_edit(p uuid) returns boolean
language sql stable as $$ select coalesce(public.tt_role(p) in ('owner','edit'), false) $$;

-- 照片路徑第一層是懶人包 id；不是 uuid 就當沒權限
create or replace function public.tt_role_path(path text) returns text
language plpgsql stable security definer set search_path = public as $$
declare p uuid;
begin
  begin p := split_part(path, '/', 1)::uuid; exception when others then return null; end;
  return public.tt_role(p);
end $$;

-- ---------- 自動署名 ----------
create or replace function public.tt_sign() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.author := public.tt_me(new.pack_id);
    if tg_table_name = 'notes' then new.pinned := false; end if;
  else
    new.pack_id := old.pack_id;
    new.author := old.author;
    new.created_at := old.created_at;
    if tg_table_name = 'items' then
      new.edited_by := public.tt_me(new.pack_id);
      new.updated_at := now();
      if old.kind = 'rumor' and new.kind = 'event' then new.from_rumor := true; end if;
      if old.kind = 'event' then new.kind := 'event'; end if;
    end if;
    if tg_table_name = 'notes' then new.body := old.body; end if;
  end if;
  return new;
end $$;

create trigger items_sign before insert or update on public.items for each row execute function public.tt_sign();
create trigger notes_sign before insert or update on public.notes for each row execute function public.tt_sign();

create or replace function public.tt_fix_pack() returns trigger
language plpgsql as $$ begin if tg_op = 'UPDATE' then new.pack_id := old.pack_id; end if; return new; end $$;
create trigger people_fix before update on public.people for each row execute function public.tt_fix_pack();
create trigger rels_fix before update on public.rels for each row execute function public.tt_fix_pack();

-- 人物被刪掉時，從事件的相關人物裡拿掉
create or replace function public.tt_person_gone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update items set people = array_remove(people, old.id) where pack_id = old.pack_id and old.id = any(people);
  return old;
end $$;
create trigger people_gone after delete on public.people for each row execute function public.tt_person_gone();

-- 關係兩端必須是同一包的人物
create or replace function public.tt_rel_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from people where id in (new.a, new.b) and pack_id = new.pack_id) <> 2 then
    raise exception 'bad_people';
  end if;
  return new;
end $$;
create trigger rels_check before insert or update on public.rels for each row execute function public.tt_rel_check();

-- ---------- 權限規則（RLS） ----------
alter table public.packs enable row level security;
alter table public.pack_links enable row level security;
alter table public.members enable row level security;
alter table public.member_devices enable row level security;
alter table public.member_keys enable row level security;
alter table public.people enable row level security;
alter table public.rels enable row level security;
alter table public.items enable row level security;
alter table public.notes enable row level security;
-- pack_links、member_devices、member_keys 沒有任何規則＝一般使用者完全讀不到

create policy packs_read on public.packs for select to authenticated using (public.tt_role(id) is not null);
create policy packs_edit on public.packs for update to authenticated using (public.tt_role(id) = 'owner') with check (public.tt_role(id) = 'owner');
create policy packs_del on public.packs for delete to authenticated using (public.tt_role(id) = 'owner');

create policy members_read on public.members for select to authenticated using (public.tt_role(pack_id) is not null);

create policy people_read on public.people for select to authenticated using (public.tt_role(pack_id) is not null);
create policy people_ins on public.people for insert to authenticated with check (public.tt_can_edit(pack_id));
create policy people_upd on public.people for update to authenticated using (public.tt_can_edit(pack_id)) with check (public.tt_can_edit(pack_id));
create policy people_del on public.people for delete to authenticated using (public.tt_can_edit(pack_id));

create policy rels_read on public.rels for select to authenticated using (public.tt_role(pack_id) is not null);
create policy rels_ins on public.rels for insert to authenticated with check (public.tt_can_edit(pack_id));
create policy rels_upd on public.rels for update to authenticated using (public.tt_can_edit(pack_id)) with check (public.tt_can_edit(pack_id));
create policy rels_del on public.rels for delete to authenticated using (public.tt_can_edit(pack_id));

create policy items_read on public.items for select to authenticated using (public.tt_role(pack_id) is not null);
create policy items_ins on public.items for insert to authenticated with check (public.tt_can_edit(pack_id));
create policy items_upd on public.items for update to authenticated using (public.tt_can_edit(pack_id)) with check (public.tt_can_edit(pack_id));
create policy items_del on public.items for delete to authenticated using (public.tt_can_edit(pack_id));

create policy notes_read on public.notes for select to authenticated using (public.tt_role(pack_id) is not null);
create policy notes_ins on public.notes for insert to authenticated with check (public.tt_can_edit(pack_id));
-- 只有作者能置頂（觸發器會擋住改內容）
create policy notes_pin on public.notes for update to authenticated using (public.tt_role(pack_id) = 'owner') with check (public.tt_role(pack_id) = 'owner');
-- 留言本人或懶人包作者可刪
create policy notes_del on public.notes for delete to authenticated using (author = public.tt_me(pack_id) or public.tt_role(pack_id) = 'owner');

-- ---------- 操作用函式 ----------
create or replace function public.tt_check_nick(p uuid, nick text, except_member uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  nick := btrim(coalesce(nick, ''));
  if char_length(nick) < 1 or char_length(nick) > 12 then raise exception 'bad_nickname'; end if;
  if exists (select 1 from members where pack_id = p and nickname = nick and id is distinct from except_member) then
    raise exception 'nickname_taken';
  end if;
  return nick;
end $$;

-- 建立懶人包
create or replace function public.create_pack(p_title text, p_summary text, p_nickname text, p_color text)
returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid; mid uuid; nick text;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  insert into packs (title, summary) values (btrim(p_title), btrim(coalesce(p_summary, ''))) returning id into pid;
  insert into pack_links values (pid, 'v' || tt_token(), 'e' || tt_token());
  nick := tt_check_nick(pid, p_nickname, null);
  insert into members (pack_id, nickname, color, role) values (pid, nick, coalesce(p_color, 'c1'), 'owner') returning id into mid;
  insert into member_keys values (mid, 'k' || tt_token());
  insert into member_devices values (mid, auth.uid(), pid);
  return pid;
end $$;

-- 打開連結時先看看是哪一包（還沒加入也能看標題）
create or replace function public.peek_link(p_token text)
returns table (pack_id uuid, title text, summary text, level text, is_key boolean, key_nickname text,
               my_role text, my_nickname text, used_colors text[])
language plpgsql stable security definer set search_path = public as $$
declare pid uuid; lv text; k boolean := false; kn text;
begin
  select l.pack_id, case when l.view_token = p_token then 'view' else 'edit' end into pid, lv
    from pack_links l where l.view_token = p_token or l.edit_token = p_token;
  if pid is null then
    select m.pack_id, m.role, m.nickname into pid, lv, kn from member_keys mk join members m on m.id = mk.member_id where mk.key = p_token;
    k := pid is not null;
  end if;
  if pid is null then return; end if;
  return query select p.id, p.title, p.summary, lv, k, kn,
    (select m.role from member_devices d join members m on m.id = d.member_id where d.pack_id = pid and d.user_id = auth.uid()),
    (select m.nickname from member_devices d join members m on m.id = d.member_id where d.pack_id = pid and d.user_id = auth.uid()),
    (select coalesce(array_agg(distinct m.color), '{}') from members m where m.pack_id = pid)
    from packs p where p.id = pid;
end $$;

-- 用連結加入（或用個人鑰匙把身分搬到這台裝置）
create or replace function public.join_link(p_token text, p_nickname text, p_color text)
returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid; lv text; mid uuid; cur uuid; cur_role text; nick text;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select l.pack_id, case when l.view_token = p_token then 'view' else 'edit' end into pid, lv
    from pack_links l where l.view_token = p_token or l.edit_token = p_token;
  if pid is null then
    -- 個人鑰匙
    select m.pack_id, m.id into pid, mid from member_keys mk join members m on m.id = mk.member_id where mk.key = p_token;
    if pid is null then raise exception 'bad_link'; end if;
    delete from member_devices where pack_id = pid and user_id = auth.uid();
    insert into member_devices values (mid, auth.uid(), pid);
    return pid;
  end if;
  select d.member_id, m.role into cur, cur_role from member_devices d join members m on m.id = d.member_id
    where d.pack_id = pid and d.user_id = auth.uid();
  if cur is not null then
    -- 已經在裡面：拿到可編輯連結就升級
    if lv = 'edit' and cur_role = 'view' then update members set role = 'edit' where id = cur; end if;
    return pid;
  end if;
  nick := tt_check_nick(pid, p_nickname, null);
  insert into members (pack_id, nickname, color, role) values (pid, nick, coalesce(p_color, 'c1'), lv) returning id into mid;
  insert into member_keys values (mid, 'k' || tt_token());
  insert into member_devices values (mid, auth.uid(), pid);
  return pid;
end $$;

-- 我參與的懶人包
create or replace function public.my_packs()
returns table (id uuid, title text, summary text, created_at timestamptz, my_role text, my_nickname text,
               n_people bigint, n_events bigint, n_rumors bigint, n_members bigint)
language sql stable security definer set search_path = public as $$
  select p.id, p.title, p.summary, p.created_at, m.role, m.nickname,
    (select count(*) from people x where x.pack_id = p.id),
    (select count(*) from items x where x.pack_id = p.id and x.kind = 'event'),
    (select count(*) from items x where x.pack_id = p.id and x.kind = 'rumor'),
    (select count(*) from members x where x.pack_id = p.id)
  from member_devices d join members m on m.id = d.member_id join packs p on p.id = d.pack_id
  where d.user_id = auth.uid()
  order by p.created_at desc
$$;

-- 改我的暱稱與代表色
create or replace function public.update_me(p_pack uuid, p_nickname text, p_color text)
returns void language plpgsql security definer set search_path = public as $$
declare mid uuid := tt_me(p_pack); nick text;
begin
  if mid is null then raise exception 'not_member'; end if;
  if p_nickname is not null then
    nick := tt_check_nick(p_pack, p_nickname, mid);
    update members set nickname = nick where id = mid;
  end if;
  if p_color is not null then update members set color = p_color where id = mid; end if;
end $$;

-- 我的個人鑰匙（換手機、換電腦時用）
create or replace function public.my_key(p_pack uuid) returns text
language sql stable security definer set search_path = public as $$
  select key from member_keys where member_id = tt_me(p_pack)
$$;

-- 作者：看分享連結
create or replace function public.get_links(p_pack uuid) returns table (view_token text, edit_token text)
language plpgsql stable security definer set search_path = public as $$
begin
  if tt_role(p_pack) is distinct from 'owner' then raise exception 'not_owner'; end if;
  return query select l.view_token, l.edit_token from pack_links l where l.pack_id = p_pack;
end $$;

-- 作者：換一條新連結（舊的失效）
create or replace function public.regen_link(p_pack uuid, p_level text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if tt_role(p_pack) is distinct from 'owner' then raise exception 'not_owner'; end if;
  if p_level = 'view' then update pack_links set view_token = 'v' || tt_token() where pack_id = p_pack;
  elsif p_level = 'edit' then update pack_links set edit_token = 'e' || tt_token() where pack_id = p_pack;
  else raise exception 'bad_level'; end if;
end $$;

-- 作者：改別人的權限或移除
create or replace function public.set_member_role(p_member uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare pid uuid; r text;
begin
  select pack_id, role into pid, r from members where id = p_member;
  if pid is null or tt_role(pid) is distinct from 'owner' then raise exception 'not_owner'; end if;
  if r = 'owner' then raise exception 'cannot_change_owner'; end if;
  if p_role = 'remove' then delete from members where id = p_member;
  elsif p_role in ('edit','view') then update members set role = p_role where id = p_member;
  else raise exception 'bad_level'; end if;
end $$;

-- 函式權限：只給登入（含匿名登入）的人
revoke all on function public.create_pack, public.peek_link, public.join_link, public.my_packs, public.update_me,
  public.my_key, public.get_links, public.regen_link, public.set_member_role, public.tt_check_nick,
  public.tt_me, public.tt_role, public.tt_can_edit, public.tt_role_path, public.tt_token from public, anon;
grant execute on function public.create_pack, public.peek_link, public.join_link, public.my_packs, public.update_me,
  public.my_key, public.get_links, public.regen_link, public.set_member_role,
  public.tt_me, public.tt_role, public.tt_can_edit, public.tt_role_path, public.tt_token to authenticated;

grant select on public.packs, public.members, public.people, public.rels, public.items, public.notes to authenticated;
grant update, delete on public.packs to authenticated;
grant insert, update, delete on public.people, public.rels, public.items, public.notes to authenticated;
revoke all on public.pack_links, public.member_devices, public.member_keys from anon, authenticated;
revoke all on public.packs, public.members, public.people, public.rels, public.items, public.notes from anon;

-- ---------- 即時同步 ----------
do $$ begin
  begin alter publication supabase_realtime add table public.packs, public.members, public.people, public.rels, public.items, public.notes;
  exception when others then null; end;
end $$;

-- ---------- 照片 ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists tt_photos_read on storage.objects;
drop policy if exists tt_photos_ins on storage.objects;
drop policy if exists tt_photos_del on storage.objects;
create policy tt_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.tt_role_path(name) is not null);
create policy tt_photos_ins on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.tt_role_path(name) in ('owner','edit'));
create policy tt_photos_del on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.tt_role_path(name) in ('owner','edit'));

select 'Tea Time 設定完成 ✓' as result;
