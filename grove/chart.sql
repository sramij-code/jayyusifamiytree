-- Apply once after schema.sql. Legacy list trees remain readable.
begin;
create table grove.charts (
 tree_id uuid primary key references grove.trees on delete cascade,
 document jsonb not null check(octet_length(document::text)<=524288)
);
alter table grove.charts enable row level security;
revoke all on grove.charts from public,anon,authenticated;

-- The existing API serializes mutations on trees before inserting people.
create function grove.check_list_tree() returns trigger
language plpgsql set search_path='' as $$
begin
 if exists(select from grove.charts where tree_id=new.tree_id) then
  raise exception 'Open this tree in the chart editor';
 end if;
 return new;
end $$;
create trigger check_list_tree before insert on grove.people
 for each row execute function grove.check_list_tree();

create function public.grove_chart(tree_id_arg uuid, expected integer default null, doc jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 info jsonb; rev integer; people jsonb; pairs jsonb; p jsonb; a text; b text; child text;
 seen text[]:=array['p1']; n int;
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
 or (people#>>'{p1,generation}') is distinct from '0' then raise exception 'Invalid chart'; end if;
 select count(*) into n from jsonb_each(people);
 if n>1000 then raise exception 'Free people limit reached'; end if;
 if exists(select from jsonb_each(people) where key !~ '^p[a-z0-9]{1,39}$'
   or value->>'id' is distinct from key or jsonb_typeof(value->'name') is distinct from 'string'
   or length(trim(value->>'name')) not between 1 and 100
   or coalesce(value->>'gender','') not in ('male','female')
   or jsonb_typeof(value->'generation') is distinct from 'number'
   or (value->>'generation') !~ '^[0-9]{1,3}$') then raise exception 'Invalid person'; end if;
 -- Every non-root person occurs once as child or spouse. Increasing
 -- generations and male anchors rule out loops and disconnected branches.
 for p in select value from jsonb_array_elements(pairs) loop
  a:=p#>>'{partners,0}'; b:=p#>>'{partners,1}';
  if coalesce(p->>'id','') !~ '^pp[a-z0-9]{1,39}$' or jsonb_array_length(p->'partners') is distinct from 2
    or jsonb_typeof(p->'children') is distinct from 'array'
    or (people->a->>'gender') is distinct from 'male'
    or (b is not null and ((people->b->>'gender') is distinct from 'female'
      or people->b->'generation' <> people->a->'generation' or b=any(seen)))
    then raise exception 'Invalid partnership'; end if;
  if b is not null then seen:=array_append(seen,b); end if;
  for child in select jsonb_array_elements_text(p->'children') loop
   if child=any(seen) or (people->child->>'generation')::int is distinct from (people->a->>'generation')::int+1
    then raise exception 'Invalid child'; end if;
   seen:=array_append(seen,child);
  end loop;
 end loop;
 if cardinality(seen)<>n or (select count(distinct value->>'id') from jsonb_array_elements(pairs))<>jsonb_array_length(pairs)
 then raise exception 'Invalid chart structure'; end if;
 insert into grove.charts values(tree_id_arg,doc) on conflict(tree_id) do update set document=excluded.document;
 update grove.trees set revision=revision+1 where id=tree_id_arg returning revision into rev;
 return jsonb_build_object('revision',rev);
end $$;
revoke all on function public.grove_chart(uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.grove_chart(uuid,integer,jsonb) to authenticated;
commit;
