-- Apply once after mail.sql. Prior declines can be reopened. Do not guess
-- which chart version corresponds to an approval made before this migration.
begin;
alter table grove.suggestions
 add column decision_id uuid default gen_random_uuid(),
 add column decided_at timestamptz,
 add column before_approval integer;

create function grove.track_decision() returns trigger
language plpgsql set search_path='' as $$
begin
 new.decision_id:=gen_random_uuid();
 new.decided_at:=case when new.status<>'Pending' then clock_timestamp() end;
 new.before_approval:=null;
 if new.status='Approved' then
  -- grove_chart already incremented the revision within this transaction.
  select revision-1 into new.before_approval from grove.trees where id=new.tree_id;
 end if;
 return new;
end $$;
revoke all on function grove.track_decision() from public,anon,authenticated;
create trigger track_decision before update of status on grove.suggestions
 for each row execute function grove.track_decision();

create function public.grove_decision(action text,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 tid uuid:=(payload->>'tree')::uuid;
 info jsonb;
 s grove.suggestions;
 previous jsonb;
 latest int;
 rev int;
begin
 if action='undo_decision' then
  perform from grove.trees where id=tid and owner_id=auth.uid() for update;
  if not found then raise exception 'Access denied'; end if;
 elsif action is distinct from 'read' then raise exception 'Unknown operation';
 end if;
 info:=public.grove_mail('read',payload);
 if (info->>'owner')::boolean is not true then
  if action='read' then return info; end if;
  raise exception 'Access denied';
 end if;
 select max(revision) into latest from grove.versions where tree_id=tid;
 if action='read' then
  return info || jsonb_build_object('suggestions',coalesce((
   select jsonb_agg(item || jsonb_build_object('decided',q.decided_at,'undo',
    case when q.status='Declined' or (q.status='Approved' and q.before_approval=latest)
     then q.decision_id end) order by n)
   from jsonb_array_elements(info->'suggestions') with ordinality as rows(item,n)
   join grove.suggestions q on q.id=(item->>'id')::uuid and q.tree_id=tid
  ),'[]'));
 end if;
 rev:=(info->>'revision')::int;
 if rev is distinct from (payload->>'revision')::int then raise exception 'Tree changed. Refresh before undoing.'; end if;
 select * into s from grove.suggestions where tree_id=tid and id=(payload->>'suggestion')::uuid
  and decision_id=(payload->>'decision')::uuid and status in ('Approved','Declined') for update;
 if not found then raise exception 'Decision changed. Refresh before undoing.'; end if;
 if (select count(*) from grove.suggestions where tree_id=tid and status='Pending')>=50 or
    (select count(*) from grove.suggestions where tree_id=tid and status='Pending' and email=s.email)>=10
 then raise exception 'Review pending suggestions before reopening this one.'; end if;
 if exists(select from grove.suggestions where tree_id=tid and status='Pending' and email=s.email
  and kind=s.kind and target=s.target and label=s.label and pair_id is not distinct from s.pair_id)
 then raise exception 'This change is already pending.'; end if;
 if s.status='Approved' then
  select document into previous from grove.versions where tree_id=tid and revision=latest and revision=s.before_approval;
  if not found then raise exception 'Cannot undo this approval without replacing later changes.'; end if;
  perform public.grove_chart(tid,rev,previous);
 end if;
 update grove.suggestions set status='Pending' where id=s.id;
 perform grove.log_event(tid,case when s.status='Approved' then 'Undid approval' else 'Undid decline' end
  ||' · '||s.kind||' · '||(s.original->>'name')||' → '||s.label||' · from '||s.email);
 return to_jsonb(tid);
end $$;
revoke all on function public.grove_decision(text,jsonb) from public,anon,authenticated;
grant execute on function public.grove_decision(text,jsonb) to authenticated;
commit;
