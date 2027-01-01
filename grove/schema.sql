begin;
create schema grove;
revoke all on schema grove from public, anon, authenticated;
create table grove.trees (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users on delete cascade,
 title text not null check(length(title) between 1 and 100),
 revision integer not null default 0
);
create index on grove.trees(owner_id);
create table grove.people (
 tree_id uuid references grove.trees on delete cascade,
 id uuid default gen_random_uuid(),
 label text not null check(length(label) between 1 and 100),
 primary key(tree_id,id)
);
create table grove.parents (
 tree_id uuid, child uuid, parent uuid,
 primary key(tree_id,child,parent),
 foreign key(tree_id,child) references grove.people on delete cascade,
 foreign key(tree_id,parent) references grove.people on delete cascade,
 check(child<>parent)
);
create index on grove.parents(tree_id,parent);
create table grove.access (
 tree_id uuid references grove.trees on delete cascade,
 email text check(length(email)<=254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'),
 viewer uuid references auth.users on delete cascade,
 expires timestamptz default now()+interval '7 days',
 primary key(tree_id,email)
);
create index on grove.access(viewer);
create index on grove.access(email);
alter table grove.trees enable row level security;
alter table grove.access enable row level security;
alter table grove.people enable row level security;
alter table grove.parents enable row level security;

-- Only this narrow API has access. Execute as the migration owner.
create function public.grove_api(action text, payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 me uuid := auth.uid();
 mailbox text;
 tid uuid := (payload->>'tree')::uuid;
 pid uuid := (payload->>'person')::uuid;
 other uuid := (payload->>'other')::uuid;
 addr text := lower(trim(payload->>'email'));
 val text := trim(payload->>'name');
 mine boolean;
 rev integer;
begin
 select lower(email) into mailbox from auth.users where id=me and email_confirmed_at is not null
 and exists (select from auth.identities i where i.user_id=me and i.provider='google'
   and lower(i.identity_data->>'email')=lower(auth.users.email)
   and i.identity_data->>'email_verified'='true');
 if mailbox is null then raise exception 'Verified Google login required'; end if;
 if action='list' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'title',title,'role',
    case when owner_id=me then 'owner' when a.viewer=me then 'viewer' else 'invited' end) order by title)
    from grove.trees t left join grove.access a on a.tree_id=t.id and
    (a.viewer=me or (a.viewer is null and a.email=mailbox and a.expires>now()))
    where owner_id=me or a.tree_id is not null),'[]');
 end if;
 if action='create' then
  perform pg_advisory_xact_lock(hashtext(me::text));
  if (select count(*) from grove.trees where owner_id=me)>=3 then raise exception 'Free tree limit reached'; end if;
  insert into grove.trees(owner_id,title) values(me,val) returning id into tid;
  return to_jsonb(tid);
 end if;
 if action='read' then
  select owner_id=me,revision into mine,rev from grove.trees where id=tid for share;
 elsif action<>'accept' then
  select true,revision into mine,rev from grove.trees where id=tid and owner_id=me for update;
 end if;
 if action='accept' then
  update grove.access set viewer=me where tree_id=tid and email=mailbox and viewer is null and expires>now();
  if not found then raise exception 'Invitation unavailable'; end if;
  return to_jsonb(tid);
 end if;
 if mine is not true and (action is distinct from 'read' or not exists
   (select from grove.access where tree_id=tid and viewer=me)) then raise exception 'Access denied'; end if;
 if action='read' then
  return jsonb_build_object('revision',rev,'owner',mine,
   'people',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',label) order by label,id) from grove.people where tree_id=tid),'[]'),
   'links',coalesce((select jsonb_agg(jsonb_build_array(parent,child)) from grove.parents where tree_id=tid),'[]'),
   'shares',case when mine then coalesce((select jsonb_agg(jsonb_build_object('email',email,'status',
   case when viewer is not null then 'Viewer' when expires<=now() then 'Expired' else 'Pending' end)) from grove.access where tree_id=tid),'[]') else '[]'::jsonb end);
 end if;
 if rev is distinct from (payload->>'revision')::integer then raise exception 'Tree changed. Reload before editing.'; end if;
 if action='invite' then
  if addr=mailbox or (select count(*) from grove.access where tree_id=tid)>=25 then raise exception 'Check recipient or sharing limit'; end if;
  insert into grove.access(tree_id,email) values(tid,addr);
 elsif action='revoke' then
  delete from grove.access where tree_id=tid and email=addr;
 elsif action='add' then
  if (select count(*) from grove.people where tree_id=tid)>=1000 then raise exception 'Free people limit reached'; end if;
  insert into grove.people(tree_id,label) values(tid,val);
 elsif action='rename' then
  update grove.people set label=val where tree_id=tid and id=pid;
 elsif action='remove' then
  delete from grove.people where tree_id=tid and id=pid;
 elsif action='link' then
  if (select count(*) from grove.parents where tree_id=tid and child=other)>=6 then raise exception 'Parent limit reached'; end if;
  if exists(with recursive descendants(id) as (
    select other union select p.child from grove.parents p join descendants d on p.parent=d.id where p.tree_id=tid
  ) select from descendants where id=pid) then raise exception 'This would create an ancestry loop'; end if;
  insert into grove.parents values(tid,other,pid);
 elsif action='unlink' then
  delete from grove.parents where tree_id=tid and parent=pid and child=other;
 else raise exception 'Unknown operation';
 end if;
 update grove.trees set revision=revision+1 where id=tid;
 return to_jsonb(tid);
end $$;
revoke all on all tables in schema grove from public,anon,authenticated;
revoke all on function public.grove_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.grove_api(text,jsonb) to authenticated;
commit;
