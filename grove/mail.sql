-- Apply after collaboration.sql. Mail is disabled until a sender is configured.
begin;
create table grove.mail_settings (
 singleton boolean primary key check(singleton),
 enabled boolean not null default false
);
insert into grove.mail_settings values(true,false);
create table grove.outbox(
 id uuid primary key default gen_random_uuid(),
 tree_id uuid not null references grove.trees on delete cascade,
 owner_id uuid not null, recipient text not null,
 invitation uuid, suggestion uuid,
 created timestamptz not null default clock_timestamp(),
 status text not null default 'Queued' check(status in ('Queued','Sending','Sent','Delivered','Failed','Unknown','Cancelled')),
 request_id bigint, message_id text, checked timestamptz, checks int not null default 0,
 check((invitation is null)<>(suggestion is null))
);
create index on grove.outbox(created);
create index on grove.outbox(invitation,created desc);
create index on grove.outbox(status,checked);
alter table grove.access add column mail_id uuid not null default gen_random_uuid();
alter table grove.mail_settings enable row level security;
alter table grove.outbox enable row level security;
revoke all on grove.mail_settings,grove.outbox from public,anon,authenticated;

-- Separate quota records survive revocation and tree deletion for 24 hours.
create table grove.mail_usage(
 created timestamptz not null default clock_timestamp(),
 owner_id uuid not null, recipient text not null, invitation boolean not null
);
create index on grove.mail_usage(created);
alter table grove.mail_usage enable row level security;
revoke all on grove.mail_usage from public,anon,authenticated;
create function grove.enqueue(tid uuid, invitation_id uuid, suggestion_id uuid)
returns text language plpgsql set search_path='' as $$
declare
 who uuid; dest text; inviting boolean:=invitation_id is not null;
begin
 if not (select enabled from grove.mail_settings where singleton) then return 'Off'; end if;
 select t.owner_id,u.email into who,dest from grove.trees t join auth.users u on t.owner_id=u.id where t.id=tid;
 if inviting then
  select email into dest from grove.access where tree_id=tid and mail_id=invitation_id and viewer is null and expires>now();
 end if;
 if dest is null or dest ~ '[,;<>[:cntrl:]]' then return 'Unavailable'; end if;
 perform pg_advisory_xact_lock(91827,4401);
 delete from grove.mail_usage where created<now()-interval '24 hours';
 delete from grove.outbox where created<now()-interval '8 days';
 if (select count(*) from grove.mail_usage)>=80 or
    (select count(*) from grove.mail_usage where owner_id=who)>=20 or
    (inviting and (select count(*) from grove.mail_usage where recipient=dest and invitation)>=3)
   then return 'Daily limit'; end if;
 if exists(select from grove.mail_usage where recipient=dest and invitation=inviting
   and created>now()-case when inviting then interval '10 minutes' else interval '15 minutes' end)
   then return 'Cooldown'; end if;
 if inviting and exists(select from grove.outbox where invitation=invitation_id and status in ('Queued','Sending'))
  then return 'Already queued'; end if;
 insert into grove.mail_usage(owner_id,recipient,invitation) values(who,dest,inviting);
 insert into grove.outbox(tree_id,owner_id,recipient,invitation,suggestion)
 values(tid,who,dest,invitation_id,suggestion_id);
 return 'Queued';
end $$;

create function grove.queue_mail() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_table_name='access' then
  perform grove.enqueue(new.tree_id,new.mail_id,null);
 else
  perform grove.enqueue(new.tree_id,null,new.id);
 end if;
 return new;
end $$;
create trigger mail_invite after insert on grove.access for each row execute function grove.queue_mail();
create trigger mail_suggestion after insert on grove.suggestions for each row execute function grove.queue_mail();

create function public.grove_mail(action text,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 tid uuid:=(payload->>'tree')::uuid;
 info jsonb; entry grove.access; result text;
begin
 if action='resend' then
  perform from grove.trees where id=tid and owner_id=auth.uid() for update;
  if not found then raise exception 'Access denied'; end if;
  info:=public.grove_api('read',jsonb_build_object('tree',tid));
  select * into entry from grove.access where tree_id=tid and email=lower(trim(payload->>'email'))
   and viewer is null and expires>now() for update;
  if not found then raise exception 'This invitation is no longer pending. Refresh access.'; end if;
  result:=grove.enqueue(tid,entry.mail_id,null);
  if result='Cooldown' then raise exception 'Wait 10 minutes between invitation emails.'; end if;
  if result='Daily limit' then raise exception 'Free email limit reached. Copy the link or try tomorrow.'; end if;
  if result<>'Queued' then raise exception 'Cannot queue this email. Refresh access or share the link manually.'; end if;
  return to_jsonb(tid);
 elsif action='read' then
  info:=public.grove_team('read',payload);
  if not (info->>'owner')::boolean then return info; end if;
  return info||jsonb_build_object('mailEnabled',(select enabled from grove.mail_settings where singleton),
   'shares',coalesce((select jsonb_agg(x||jsonb_build_object('delivery',coalesce(
      (select status from grove.outbox where invitation=a.mail_id order by created desc limit 1),'Not sent'),
      'expires',a.expires) order by a.email)
     from jsonb_array_elements(info->'shares') x join grove.access a on a.tree_id=tid and a.email=x->>'email'),'[]'));
 end if;
 raise exception 'Unknown operation';
end $$;
revoke all on function grove.enqueue(uuid,uuid,uuid),grove.queue_mail(),public.grove_mail(text,jsonb) from public,anon,authenticated;
grant execute on function public.grove_mail(text,jsonb) to authenticated;
commit;
