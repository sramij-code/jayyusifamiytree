-- Apply after family.sql. All new state belongs to a single tree.
begin;
create table grove.activity (
 seq bigint generated always as identity primary key,
 tree_id uuid not null references grove.trees on delete cascade,
 at_time timestamptz not null default clock_timestamp(),
 actor text not null, details text not null
);
create index on grove.activity(tree_id,seq desc);
create table grove.versions (
 tree_id uuid references grove.trees on delete cascade,
 revision integer,
 replaced_by text,
 saved_until timestamptz not null default clock_timestamp(),
 document jsonb not null,
 primary key(tree_id,revision)
);
create table grove.presence (
 tree_id uuid references grove.trees on delete cascade,
 member uuid references auth.users on delete cascade,
 target text not null, active_until timestamptz not null,
 primary key(tree_id,member)
);
alter table grove.activity enable row level security;
alter table grove.versions enable row level security;
alter table grove.presence enable row level security;
revoke all on grove.activity,grove.versions,grove.presence from public,anon,authenticated;
alter table grove.suggestions add column superseded boolean not null default false;

create function grove.log_event(tid uuid, description text) returns void
language plpgsql set search_path='' as $$
begin
 insert into grove.activity(tree_id,actor,details)
 select tid,email,left(description,1200) from auth.users where id=auth.uid();
 delete from grove.activity where tree_id=tid and seq in
  (select seq from grove.activity where tree_id=tid order by seq desc offset 200);
end $$;

create function grove.chart_history() returns trigger language plpgsql set search_path='' as $$
declare
 previous jsonb:='{}';
 summary text;
 rev int;
begin
 if tg_op='UPDATE' then
  if old.document=new.document then return new; end if;
  previous:=old.document->'people';
  select revision into rev from grove.trees where id=new.tree_id;
  insert into grove.versions(tree_id,revision,document) values(new.tree_id,rev,old.document);
  delete from grove.versions where tree_id=new.tree_id and revision in
   (select revision from grove.versions where tree_id=new.tree_id order by revision desc offset 10);
 end if;
 select string_agg(description,' · ' order by key) into summary from (
  select key,case when a.value is null then 'Added '||(b.value->>'name')
   when b.value is null then 'Removed '||(a.value->>'name')
   when a.value->>'name' is distinct from b.value->>'name' then 'Renamed '||(a.value->>'name')||' → '||(b.value->>'name')
   else 'Updated '||(b.value->>'name') end description
  from jsonb_each(previous) a full join jsonb_each(new.document->'people') b using(key)
  where a.value is distinct from b.value
 ) changes;
 if tg_op='UPDATE' then
  update grove.versions set replaced_by=left(coalesce(summary,'Changed relationships'),240)
   where tree_id=new.tree_id and revision=rev;
 end if;
 perform grove.log_event(new.tree_id,coalesce(summary,'Changed relationships'));
 return new;
end $$;
create trigger chart_history after insert or update on grove.charts for each row execute function grove.chart_history();

create function grove.review_history() returns trigger language plpgsql set search_path='' as $$
declare
 entry grove.suggestions;
 verb text;
begin
 if tg_op='DELETE' then
  if old.status<>'Pending' or not exists(select from grove.trees where id=old.tree_id) then return old; end if;
  entry:=old;
  verb:='Removed pending suggestion';
 else
  if new.status='Approved' and new.superseded then raise exception 'Tree restored. Request a new suggestion.'; end if;
  entry:=new;
  verb:=case when tg_op='INSERT' then 'Suggested' else new.status end;
 end if;
 perform grove.log_event(entry.tree_id,verb||' · '||entry.kind||' · '||(entry.original->>'name')||
   ' → '||entry.label||case when tg_op='INSERT' then '' else ' · from '||entry.email end);
 return null;
end $$;
create trigger review_history after insert or update of status or delete on grove.suggestions
 for each row execute function grove.review_history();

create function grove.access_history() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then
  delete from grove.presence where tree_id=old.tree_id and member=old.viewer;
  if exists(select from grove.trees where id=old.tree_id) then perform grove.log_event(old.tree_id,'Revoked access · '||old.email); end if;
 elsif tg_op='INSERT' then perform grove.log_event(new.tree_id,'Invited · '||new.email);
 elsif new.viewer is distinct from old.viewer then perform grove.log_event(new.tree_id,'Accepted invitation');
 elsif new.contributor then perform grove.log_event(new.tree_id,'Enabled contributions · '||new.email);
 end if;
 return null;
end $$;
create trigger access_history after insert or update or delete on grove.access for each row execute function grove.access_history();
create function grove.title_history() returns trigger language plpgsql set search_path='' as $$
begin
 perform grove.log_event(new.id,'Renamed tree · '||old.title||' → '||new.title);
 return null;
end $$;
create trigger title_history after update of title on grove.trees for each row execute function grove.title_history();
revoke all on function grove.log_event(uuid,text),grove.chart_history(),grove.review_history(),grove.access_history(),grove.title_history() from public,anon,authenticated;

create or replace function public.grove_team(action text,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 tid uuid:=(payload->>'tree')::uuid;
 me uuid:=auth.uid();
 person text:=payload->>'target';
 info jsonb;
 doc jsonb;
 rev int;
 wanted int;
 queue jsonb;
begin
 if action in ('restore','approve') then
  perform from grove.trees where id=tid and owner_id=me for update;
  if not found then raise exception 'Access denied'; end if;
 end if;
 if action='presence' then
  info:=public.grove_api('read',jsonb_build_object('tree',tid));
  if not (info->>'owner')::boolean and not exists(select from grove.access where tree_id=tid and viewer=me and contributor)
   then raise exception 'Access denied'; end if;
  if person is null then
   delete from grove.presence where tree_id=tid and member=me;
   return to_jsonb(0);
  end if;
  if not exists(select from grove.charts where tree_id=tid and (document->'people') ? person)
   then raise exception 'Unknown person'; end if;
  insert into grove.presence values(tid,me,person,clock_timestamp()+interval '25 seconds')
   on conflict(tree_id,member) do update set target=excluded.target,active_until=excluded.active_until;
  return (select to_jsonb(count(*)) from grove.presence where tree_id=tid and target=person
   and member<>me and active_until>clock_timestamp());
 end if;
 info:=public.grove_family('read',jsonb_build_object('tree',tid));
 if not (info->>'owner')::boolean and action is distinct from 'read' then raise exception 'Access denied'; end if;
 rev:=(info->>'revision')::int;
 select document into doc from grove.charts where tree_id=tid;
 if action='read' then
  select coalesce(jsonb_agg(item||jsonb_build_object('created',s.created,'pair',s.pair_id,'additions',s.parent_move->'additions','previous',s.parent_move->>'previous','stale',
   (s.kind='ancestry' and s.parent_move is distinct from grove.ancestor_plan(doc,s.target,s.parent_move->'additions')) or
   (s.kind='parents' and s.parent_move is distinct from grove.parent_move(doc,s.target,s.pair_id)) or
   s.superseded or ((doc->'people'->s.target)-'generation') is distinct from (s.original-'generation') or
   (s.pair_id is not null and not exists(select from jsonb_array_elements(doc->'partnerships') p
    where p->>'id'=s.pair_id and p->'partners'=s.parents and
    (doc->'people'->(case when p#>>'{partners,0}'=s.target then p#>>'{partners,1}' else p#>>'{partners,0}' end)->>'name') is not distinct from s.other_name))
   ) order by n),'[]') into queue
  from jsonb_array_elements(info->'suggestions') with ordinality as items(item,n)
  join grove.suggestions s on s.id=(item->>'id')::uuid and s.tree_id=tid;
  info:=info||jsonb_build_object('suggestions',queue);
  if not (info->>'owner')::boolean then return info; end if;
  return info||jsonb_build_object(
   'document',case when exists(select from grove.suggestions where tree_id=tid and status='Pending') then doc end,
   'versions',coalesce((select jsonb_agg(jsonb_build_object('revision',revision,'time',saved_until,'change',replaced_by,
     'size',(select count(*) from jsonb_object_keys(document->'people'))) order by revision desc)
      from grove.versions where tree_id=tid),'[]'),
   'activity',coalesce((select jsonb_agg(jsonb_build_object('actor',actor,'time',at_time,'details',details)
     order by seq desc) from grove.activity where tree_id=tid),'[]'));
 end if;
 if rev is distinct from (payload->>'revision')::int then raise exception 'Tree changed. Refresh before continuing.'; end if;
 if action='approve' then
  select coalesce(jsonb_agg(id order by id),'[]') into queue from grove.suggestions where tree_id=tid and status='Pending';
  if queue is distinct from payload->'queue' then raise exception 'New review information. Refresh before approving.'; end if;
  return public.grove_family('approve',payload);
 elsif action='restore' then
  wanted:=(payload->>'version')::int;
  select document into doc from grove.versions where tree_id=tid and revision=wanted;
  if not found then raise exception 'Version expired. Refresh the list.'; end if;
  perform public.grove_chart(tid,rev,doc);
  update grove.suggestions set superseded=true where tree_id=tid and status='Pending';
  perform grove.log_event(tid,'Restored chart version '||wanted);
  return to_jsonb(tid);
 end if;
 raise exception 'Unknown operation';
end $$;
revoke all on function public.grove_team(text,jsonb) from public,anon,authenticated;
grant execute on function public.grove_team(text,jsonb) to authenticated;
commit;
