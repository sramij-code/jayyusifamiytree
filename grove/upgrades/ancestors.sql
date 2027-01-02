begin;
alter table grove.suggestions add column if not exists parent_move jsonb;
alter table grove.suggestions drop constraint suggestions_kind_check;
alter table grove.suggestions add constraint suggestions_kind_check check(kind in ('rename','son','daughter','wife','parents','ancestry'));
create or replace function public.grove_chart(tree_id_arg uuid, expected integer default null, doc jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 info jsonb; rev integer; people jsonb; pairs jsonb; p jsonb; a text; b text; child text;
 seen text[]:='{}'; n int;
begin
 -- Take the exclusive lock before the read lock for saves.
 if doc is not null then
  perform from grove.trees where id=tree_id_arg and owner_id=auth.uid() for update;
  if not found then raise exception 'Access denied'; end if;
 end if;
 info:=public.grove_api('read',jsonb_build_object('tree',tree_id_arg));
 rev:=(info->>'revision')::integer;
 if jsonb_array_length(info->'people')>0 then raise exception 'Open this tree in the list editor'; end if;
 if doc is null then
  return jsonb_build_object('revision',rev,'owner',info->'owner','document',
   (select document from grove.charts where tree_id=tree_id_arg));
 end if;
 if expected is distinct from rev then raise exception 'Conflict. Reload to see newer edits.'; end if;
 people:=doc->'people'; pairs:=doc->'partnerships';
 if octet_length(doc::text)>524288 or jsonb_typeof(people) is distinct from 'object'
 or jsonb_typeof(pairs) is distinct from 'array' or jsonb_array_length(pairs)>1000
 or not (people ? 'p1') then raise exception 'Invalid chart'; end if;
 select count(*) into n from jsonb_each(people);
 if n>1000 then raise exception 'Free people limit reached'; end if;
 if exists(select from jsonb_each(people) where key !~ '^p[a-z0-9]{1,39}$'
   or value->>'id' is distinct from key or jsonb_typeof(value->'name') is distinct from 'string'
   or length(trim(value->>'name')) not between 1 and 100
   or coalesce(value->>'gender','') not in ('male','female')
   or jsonb_typeof(value->'generation') is distinct from 'number'
   or (value->>'generation') !~ '^[0-9]{1,3}$') then raise exception 'Invalid person'; end if;
 -- p1 is the permanent home person, not necessarily the oldest ancestor.
 -- Each child has one parent group. Generations strictly increase along
 -- descent, so ancestry cannot loop even when a spouse has parents too.
 for p in select value from jsonb_array_elements(pairs) loop
  a:=p#>>'{partners,0}'; b:=p#>>'{partners,1}';
  if coalesce(p->>'id','') !~ '^pp[a-z0-9]{1,39}$' or jsonb_array_length(p->'partners') is distinct from 2
    or jsonb_typeof(p->'children') is distinct from 'array'
    or (a is null and b is null)
    or (a is not null and (people->a->>'gender') is distinct from 'male')
    or (b is not null and (people->b->>'gender') is distinct from 'female')
    or (a is not null and b is not null and people->a->'generation' <> people->b->'generation')
    then raise exception 'Invalid partnership'; end if;
  for child in select jsonb_array_elements_text(p->'children') loop
   if child is null or child=any(seen) or (people->child->>'generation')::int is distinct from (people->coalesce(a,b)->>'generation')::int+1
    then raise exception 'Invalid child'; end if;
   seen:=array_append(seen,child);
  end loop;
 end loop;
 -- Walk the undirected edges from home to reject disconnected records.
 if (select count(distinct value->>'id') from jsonb_array_elements(pairs))<>jsonb_array_length(pairs)
 or not exists(select from jsonb_each(people) where value->>'generation'='0')
 or (with recursive edges(aid,bid) as (
     select coalesce(q#>>'{partners,0}',q#>>'{partners,1}'),member
     from jsonb_array_elements(pairs) q
     cross join lateral jsonb_array_elements_text((q->'partners')||(q->'children')) member
     where member is not null
    ), bothways(src,dst) as (select aid,bid from edges union all select bid,aid from edges),
    reachable(id) as (select 'p1'::text union select dst from reachable r join bothways on src=r.id)
    select count(*) from reachable)<>n
 then raise exception 'Invalid chart structure'; end if;
 insert into grove.charts values(tree_id_arg,doc) on conflict(tree_id) do update set document=excluded.document;
 update grove.trees set revision=revision+1 where id=tree_id_arg returning revision into rev;
 return jsonb_build_object('revision',rev);
end $$;
revoke all on function public.grove_chart(uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.grove_chart(uuid,integer,jsonb) to authenticated;

create or replace function grove.parent_move(doc jsonb, child text, destination text)
returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('from',src->>'id','before',src->'partners','after',dst->'partners',
  'father',doc->'people'->(dst#>>'{partners,0}')->>'name',
  'previous',doc->'people'->(src#>>'{partners,1}')->>'name',
  'mother',doc->'people'->(dst#>>'{partners,1}')->>'name')
 from jsonb_array_elements(doc->'partnerships') src
 join jsonb_array_elements(doc->'partnerships') dst on dst->>'id'=destination
 where (src->'children') ? child and src#>>'{partners,0}'=dst#>>'{partners,0}'
  and src->'partners'<>dst->'partners' and dst#>>'{partners,1}' is not null
$$;
revoke all on function grove.parent_move(jsonb,text,text) from public,anon,authenticated;

-- Normalize only the missing slots. A client can request a new name or
-- reference an existing ID, but cannot choose IDs for newly created people.
create or replace function grove.ancestor_plan(doc jsonb, target text, additions jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare
 src jsonb; part jsonb; normalized jsonb:='[null,null]'; g int; i int;
 pid text; label text; sex text; other_id text; expected int:=0; father_id text; mother_id text;
begin
 g:=(doc->'people'->target->>'generation')::int;
 if g is null or jsonb_typeof(additions) is distinct from 'array' then return null; end if;
 if jsonb_array_length(additions)<>2 then return null; end if;
 select value into src from jsonb_array_elements(doc->'partnerships') where (value->'children') ? target;
 for i in 0..1 loop
  part:=additions->i;
  if part='null'::jsonb then continue; end if;
  if jsonb_typeof(part)<>'object' or src->'partners'->>i is not null then return null; end if;
  pid:=part->>'id';
  sex:=case i when 0 then 'male' else 'female' end;
  if pid is null then
   if jsonb_typeof(part->'name') is distinct from 'string' then return null; end if;
   label:=trim(part->>'name'); expected:=expected+1;
  else
   if (doc->'people'->pid->>'gender') is distinct from sex
     or (doc->'people'->pid->>'generation')::int<>g-1 then return null; end if;
   label:=doc->'people'->pid->>'name';
  end if;
  if length(label) not between 1 and 100 then return null; end if;
  normalized:=jsonb_set(normalized,array[i::text],jsonb_build_object('id',pid,'name',label));
 end loop;
 if normalized='[null,null]'::jsonb or (select count(*) from jsonb_each(doc->'people'))+expected>1000 then return null; end if;
 father_id:=coalesce(normalized#>>'{0,id}',src#>>'{partners,0}');
 mother_id:=coalesce(normalized#>>'{1,id}',src#>>'{partners,1}');
 -- Do not create a sibling partnership or make existing partners siblings.
 if exists(select from jsonb_array_elements(doc->'partnerships') a
    join jsonb_array_elements(doc->'partnerships') b on
    (b->'partners') ?| array[a#>>'{partners,0}',a#>>'{partners,1}']
    where (a->'children') ? father_id and (b->'children') ? mother_id)
 or exists(select from jsonb_array_elements(doc->'partnerships') a
    join jsonb_array_elements(doc->'partnerships') b on
    (b->'children') ? (case when a#>>'{partners,0}'=target then a#>>'{partners,1}' else a#>>'{partners,0}' end)
    where (a->'partners') ? target and (b->'partners') ?| array[father_id,mother_id])
 then return null; end if;
 other_id:=coalesce(src#>>'{partners,0}',src#>>'{partners,1}');
 return jsonb_build_object('additions',normalized,'before',src->'partners','other',doc->'people'->other_id->>'name');
end $$;
revoke all on function grove.ancestor_plan(jsonb,text,jsonb) from public,anon,authenticated;

create or replace function grove.add_ancestors(doc jsonb,target text,plan jsonb)
returns jsonb language plpgsql volatile set search_path='' as $$
declare
 people jsonb:=doc->'people'; pairs jsonb:=doc->'partnerships';
 parents jsonb:=coalesce(nullif(plan->'before','null'::jsonb),'[null,null]'::jsonb);
 g int:=(people->target->>'generation')::int; i int; part jsonb; pid text; dst text;
begin
 if g=0 then
  select jsonb_object_agg(key,jsonb_set(value,'{generation}',to_jsonb((value->>'generation')::int+1))) into people from jsonb_each(people);
  g:=1;
 end if;
 for i in 0..1 loop
  part:=plan->'additions'->i;
  if part='null'::jsonb then continue; end if;
  pid:=part->>'id';
  if pid is null then
   pid:='p'||replace(gen_random_uuid()::text,'-','');
   people:=jsonb_set(people,array[pid],jsonb_build_object('id',pid,'name',part->>'name',
    'gender',case i when 0 then 'male' else 'female' end,'generation',g-1));
  end if;
  parents:=jsonb_set(parents,array[i::text],to_jsonb(pid));
 end loop;
 select value->>'id' into dst from jsonb_array_elements(pairs) where value->'partners'=parents limit 1;
 select coalesce(jsonb_agg(case
  when (p->'children') ? target then jsonb_set(p,'{children}',(p->'children')-target)
  when p->>'id'=dst then jsonb_set(p,'{children}',(p->'children')||to_jsonb(target))
  else p end order by n),'[]') into pairs
 from jsonb_array_elements(pairs) with ordinality as items(p,n)
 where not ((p->'children') ? target and jsonb_array_length(p->'children')=1);
 if dst is null then
  pairs:=pairs||jsonb_build_array(jsonb_build_object('id','pp'||replace(gen_random_uuid()::text,'-',''),
    'partners',parents,'children',jsonb_build_array(target)));
 end if;
 return doc||jsonb_build_object('people',people,'partnerships',pairs);
end $$;
revoke all on function grove.add_ancestors(jsonb,text,jsonb) from public,anon,authenticated;

create or replace function public.grove_family(action text,payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 tid uuid:=(payload->>'tree')::uuid;
 me uuid:=auth.uid();
 addr text;
 info jsonb;
 mine boolean;
 rev int;
 s grove.suggestions;
 doc jsonb;
 pair jsonb;
 idx int;
 new_id text;
 who jsonb;
 partner text;
begin
 if action='list' then
  info:=public.grove_api('list');
  select lower(email) into addr from auth.users where id=me;
  return coalesce((select jsonb_agg(t || jsonb_build_object(
   'contributor',exists(select from grove.access a where a.tree_id=(t->>'id')::uuid and a.contributor
    and (a.viewer=me or (a.viewer is null and a.email=addr and a.expires>now()))),
   'pending',case when t->>'role'='owner' then (select count(*) from grove.suggestions q
     where q.tree_id=(t->>'id')::uuid and q.status='Pending') else 0 end) order by t->>'title')
   from jsonb_array_elements(info) t),'[]');
 end if;
 if action='invite' then
  info:=public.grove_api('invite',payload);
  if payload->>'role'='contributor' then
   if exists(select from grove.people where tree_id=tid) then raise exception 'Interactive trees only'; end if;
   update grove.access set contributor=true where tree_id=tid and email=lower(trim(payload->>'email'));
  end if;
  return info;
 end if;
 if action in ('suggest','approve','decline','withdraw') then
  perform from grove.trees t where t.id=tid and (t.owner_id=me or exists
   (select from grove.access a where a.tree_id=t.id and a.viewer=me and a.contributor)) for update;
  if not found then raise exception 'Access denied'; end if;
 end if;
 if action='open' then
  info:=public.grove_chart(tid);
  return info || jsonb_build_object('ancestry',true,'contributor',exists(select from grove.access
    where tree_id=tid and viewer=me and contributor));
 end if;
 info:=public.grove_api('read',jsonb_build_object('tree',tid));
 mine:=(info->>'owner')::boolean;
 rev:=(info->>'revision')::int;
 select email into addr from grove.access where tree_id=tid and viewer=me and contributor;
 if action='read' then
  return info || jsonb_build_object('contributor',addr is not null,
   'shares',case when mine then coalesce((select jsonb_agg(jsonb_build_object(
    'email',email,'role',case when contributor then 'Contributor' else 'Viewer' end,
    'status',case when viewer is not null then 'Accepted' when expires<=now() then 'Expired' else 'Pending' end)
    order by email) from grove.access where tree_id=tid),'[]') else '[]'::jsonb end,
   'suggestions',coalesce((select jsonb_agg(jsonb_build_object(
    'id',q.id,'email',q.email,'kind',q.kind,'name',q.label,'note',q.note,
    'person',q.target,'target',q.original->>'name','other',q.other_name,'status',q.status)
    order by (q.status='Pending') desc,q.created desc) from grove.suggestions q
    where q.tree_id=tid and (mine or q.email=addr)),'[]'));
 end if;
 select document into doc from grove.charts where tree_id=tid;
 if action='suggest' then
  if addr is null or mine then raise exception 'Contributor invitation required'; end if;
  if rev is distinct from (payload->>'revision')::int then raise exception 'Tree changed. Reload and check the person.'; end if;
  if (select count(*) from grove.suggestions where tree_id=tid and status='Pending' and email=addr)>=10
   or (select count(*) from grove.suggestions where tree_id=tid and status='Pending')>=50
   then raise exception 'Please wait for the owner to review pending suggestions'; end if;
  s.target:=payload->>'target'; s.kind:=payload->>'kind'; s.label:=trim(payload->>'name');
  s.note:=trim(coalesce(payload->>'note',''));
  s.pair_id:=nullif(payload->>'pair','');
  s.original:=doc->'people'->s.target;
  if s.kind='ancestry' then
   s.parent_move:=grove.ancestor_plan(doc,s.target,payload->'additions');
   if s.parent_move is null or s.pair_id is not null then raise exception 'Choose missing parents from the preceding generation.'; end if;
   s.label:=left(concat_ws(' + ',s.parent_move#>>'{additions,0,name}',s.parent_move#>>'{additions,1,name}'),100);
  elsif s.kind='parents' then
   s.parent_move:=grove.parent_move(doc,s.target,s.pair_id);
   if s.parent_move is null then raise exception 'Choose an existing couple for this child.'; end if;
   s.label:=s.parent_move->>'mother';
  end if;
  if s.kind is null or s.kind not in ('rename','son','daughter','wife','parents','ancestry')
    or s.label is null or length(s.label) not between 1 and 100 or length(s.note)>300
    or (s.kind='rename' and s.label=s.original->>'name') then raise exception 'Check the suggested change'; end if;
 elsif action in ('approve','decline','withdraw') then
  select * into s from grove.suggestions where id=(payload->>'suggestion')::uuid
    and tree_id=tid and status='Pending' for update;
  if not found then raise exception 'Suggestion unavailable. Refresh this page.'; end if;
  if action='withdraw' and s.email=addr then
   delete from grove.suggestions where id=s.id;
   return to_jsonb(tid);
  end if;
  if not mine or action='withdraw' then raise exception 'Access denied'; end if;
  if rev is distinct from (payload->>'revision')::int then raise exception 'Tree changed. Refresh before reviewing.'; end if;
  if action='decline' then
   update grove.suggestions set status='Declined' where id=s.id;
   return to_jsonb(tid);
  end if;
 else raise exception 'Unknown operation';
 end if;
 who:=doc->'people'->s.target;
 if who is null or (who-'generation') is distinct from (s.original-'generation') then raise exception 'Person changed. Request a new suggestion.'; end if;
 if s.kind='ancestry' then
  if s.parent_move is null or s.parent_move is distinct from grove.ancestor_plan(doc,s.target,s.parent_move->'additions')
   then raise exception 'Parents changed. Request a new suggestion.'; end if;
 elsif s.kind='parents' then
  if s.parent_move is null or s.parent_move is distinct from grove.parent_move(doc,s.target,s.pair_id)
   then raise exception 'Parents changed. Request a new suggestion.'; end if;
  select value into pair from jsonb_array_elements(doc->'partnerships') where value->>'id'=s.pair_id;
  partner:=pair#>>'{partners,0}';
 elsif s.kind in ('son','daughter') and s.pair_id is not null then
  select value,ordinality-1 into pair,idx from jsonb_array_elements(doc->'partnerships') with ordinality
    where value->>'id'=s.pair_id and (value->'partners') ? s.target;
  if pair is null or (action='approve' and pair->'partners' is distinct from s.parents)
    then raise exception 'Parents changed. Check the family branch.'; end if;
  partner:=case when pair#>>'{partners,0}'=s.target then pair#>>'{partners,1}' else pair#>>'{partners,0}' end;
  if action='approve' and (doc->'people'->partner->>'name') is distinct from s.other_name
    then raise exception 'Parent changed. Request a new suggestion.'; end if;
 elsif s.pair_id is not null or (s.kind<>'rename' and who->>'gender'<>'male') then
  raise exception 'Check the relationship';
 end if;
 if action='suggest' then
  if exists(select from grove.suggestions q where q.tree_id=tid and q.target=s.target and q.kind=s.kind
    and q.label=s.label and q.pair_id is not distinct from s.pair_id and q.status='Pending' and q.email=addr)
    then raise exception 'You already sent this suggestion'; end if;
  delete from grove.suggestions where id in (select id from grove.suggestions where tree_id=tid
    and email=addr and status<>'Pending' order by created desc offset 20);
  insert into grove.suggestions(tree_id,email,kind,label,note,target,original,pair_id,parents,other_name,parent_move)
   values(tid,addr,s.kind,s.label,s.note,s.target,who,s.pair_id,pair->'partners',doc->'people'->partner->>'name',s.parent_move);
  return to_jsonb(tid);
 end if;
 -- Only owner approval reaches this point. Apply one operation to the latest chart.
 if s.kind='ancestry' then
  doc:=grove.add_ancestors(doc,s.target,s.parent_move);
 elsif s.kind='parents' then
  select jsonb_set(doc,'{partnerships}',jsonb_agg(
   case p->>'id' when s.parent_move->>'from' then jsonb_set(p,'{children}',(p->'children')-s.target)
    when s.pair_id then jsonb_set(p,'{children}',(p->'children')||to_jsonb(s.target))
    else p end order by n)) into doc
   from jsonb_array_elements(doc->'partnerships') with ordinality as items(p,n)
   where not (p->>'id'=s.parent_move->>'from' and p#>>'{partners,1}' is null and jsonb_array_length(p->'children')=1);
 elsif s.kind='rename' then
  doc:=jsonb_set(doc,array['people',s.target,'name'],to_jsonb(s.label));
 else
  new_id:='p'||replace(gen_random_uuid()::text,'-','');
  doc:=jsonb_set(doc,array['people',new_id],jsonb_build_object('id',new_id,'name',s.label,
   'gender',case when s.kind='son' then 'male' else 'female' end,
   'generation',(who->>'generation')::int+case when s.kind='wife' then 0 else 1 end));
  if pair is not null then
   doc:=jsonb_set(doc,array['partnerships',idx::text,'children'],(pair->'children')||to_jsonb(new_id));
  else
   doc:=jsonb_set(doc,'{partnerships}',(doc->'partnerships')||jsonb_build_object(
    'id','p'||new_id,'partners',jsonb_build_array(s.target,case when s.kind='wife' then new_id end),
    'children',case when s.kind='wife' then '[]'::jsonb else jsonb_build_array(new_id) end));
  end if;
 end if;
 perform public.grove_chart(tid,rev,doc);
 update grove.suggestions set status='Approved' where id=s.id;
 return to_jsonb(tid);
end $$;
revoke all on function public.grove_family(text,jsonb) from public,anon,authenticated;
grant execute on function public.grove_family(text,jsonb) to authenticated;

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
