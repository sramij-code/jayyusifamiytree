begin;
create function public.grove_manage(action text,payload jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 src uuid:=(payload->>'tree')::uuid;
 dst uuid;
 label_new text:=trim(payload->>'name');
 info jsonb;
begin
 perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
 perform from grove.trees where id=src and owner_id=auth.uid() for update;
 if not found then raise exception 'Access denied'; end if;
 info:=public.grove_api('read',jsonb_build_object('tree',src));
 if info->'revision' is distinct from payload->'revision' then
  raise exception 'Tree changed. Refresh your library and try again.';
 end if;
 if action='delete_tree' then
  delete from grove.trees where id=src and owner_id=auth.uid() and title=payload->>'name';
  if not found then raise exception 'Tree name does not match'; end if;
  return src;
 end if;
 if label_new is null or length(label_new) not between 1 and 100 then raise exception 'Enter a tree name'; end if;
 if action='rename_tree' then
  update grove.trees set title=label_new,revision=revision+1 where id=src;
  return src;
 elsif action='duplicate_tree' then
  dst:=(public.grove_api('create',jsonb_build_object('name',label_new))#>>'{}')::uuid;
  insert into grove.charts(tree_id,document) select dst,document from grove.charts where tree_id=src;
  insert into grove.people(tree_id,id,label) select dst,id,label from grove.people where tree_id=src;
  insert into grove.parents(tree_id,parent,child) select dst,parent,child from grove.parents where tree_id=src;
  return dst;
 end if;
 raise exception 'Unknown operation';
end $$;
revoke all on function public.grove_manage(text,jsonb) from public,anon;
grant execute on function public.grove_manage(text,jsonb) to authenticated;
commit;
