-- Upgrade the dormant worker. Only the private cron job can call it.
begin;
create or replace function grove.process_mail() returns void language plpgsql set search_path='' as $$
begin
 -- Preflight only. Never send from the activation transaction.
 if not exists(select from vault.decrypted_secrets where name='grove_brevo_key' and length(trim(decrypted_secret))>0)
    or not exists(select from vault.decrypted_secrets where name='grove_sender'
     and decrypted_secret ~ '^[^@[:space:]]+@[^@[:space:]]+$') then
  raise exception 'Configure Grove sender credentials first';
 end if;
end $$;

-- Direct HTTPS in the scheduler session. Nothing enters the shared net queue.
create or replace function grove.dispatch_mail(job uuid) returns void
language plpgsql set search_path='' as $$
declare
 m grove.outbox;
 sender text;
 api_key text;
 role_name text;
 body_text text;
 link text;
 response record;
 receipt text;
 events jsonb;
 state text;
 endpoint text;
 payload text;
begin
 if not (select enabled from grove.mail_settings where singleton) then return; end if;
 select * into m from grove.outbox where id=job and status in ('Sending','Sent');
 if not found then return; end if;
 select decrypted_secret into api_key from vault.decrypted_secrets where name='grove_brevo_key';
 select decrypted_secret into sender from vault.decrypted_secrets where name='grove_sender';
 if api_key is null or sender is null then return; end if;
 receipt:=m.message_id;
 if m.status='Sending' then
  link:='https://sramij-code.github.io/jayyusifamiytree/preview/?grove='||m.tree_id;
  if m.invitation is not null then
   select case when contributor then 'contributor' else 'viewer' end into role_name
    from grove.access where tree_id=m.tree_id and mail_id=m.invitation and email=m.recipient and viewer is null and expires>now();
   if not found then
    update grove.outbox set status='Cancelled' where id=m.id;
    return;
   end if;
   body_text:='You have been invited to a private family tree on Grove as a '||role_name||'. '||
    case when role_name='contributor' then 'You can suggest changes for the owner to review.' else 'You can view the tree.' end||
    E'\n\nSign in with the Google account that received this invitation, then choose Accept invitation. Invitations expire seven days after creation.\n\nOpen invitation\n'||link||
    E'\n\nIf you do not recognize this invitation, you can ignore it.';
  else
   if not exists(select from grove.suggestions s join grove.trees t on t.id=s.tree_id
     join auth.users u on u.id=t.owner_id where t.id=m.tree_id and u.email=m.recipient and s.status='Pending' and not s.superseded) then
    update grove.outbox set status='Cancelled' where id=m.id;
    return;
   end if;
   body_text:=E'A contributor suggested a change to your family tree. Sign in to review pending changes. Nothing is published without your approval.\n\nReview suggestions\n'||link;
  end if;

  endpoint:='https://api.brevo.com/v3/smtp/email';
  payload:=jsonb_build_object('sender',jsonb_build_object('name','Grove','email',sender),
    'to',jsonb_build_array(jsonb_build_object('email',m.recipient)),
    'headers',jsonb_build_object('idempotencyKey',m.id),
    'subject',case when m.invitation is null then 'Grove · New family tree suggestions' else 'Grove · Your family tree invitation' end,
    'textContent',body_text)::text;
  state:='Unknown';
 else
  endpoint:='https://api.brevo.com/v3/smtp/statistics/events?messageId='||extensions.urlencode(receipt);
  state:='Sent';
 end if;
 begin
  perform set_config('http.curlopt_timeout_ms','7000',true);
  select status,content into response from extensions.http(row(
    (case when m.status='Sending' then 'POST' else 'GET' end)::extensions.http_method,
    endpoint, array[row('api-key',api_key)::extensions.http_header],
    case when payload is not null then 'application/json' end,payload)::extensions.http_request);
  if response.status between 200 and 299 then
   if m.status='Sending' then
    receipt:=response.content::jsonb->>'messageId';
    if receipt is not null then state:='Sent'; end if;
   else
    events:=response.content::jsonb->'events';
    if exists(select from jsonb_array_elements(events) e where e->>'messageId'=receipt
      and lower(e->>'event') in ('hardbounce','blocked','invalid','error','spam','unsubscribed','softbounce')) then state:='Failed';
    elsif exists(select from jsonb_array_elements(events) e where e->>'messageId'=receipt and e->>'event'='delivered') then state:='Delivered';
    end if;
   end if;
  elsif m.status='Sending' and response.status between 400 and 499 then state:='Failed';
  end if;
 exception when others then
  -- Never propagate request content or secrets. Leave ambiguous submissions unknown.
  state:=case when m.status='Sending' then 'Unknown' else 'Sent' end;
 end;
 update grove.outbox set status=state,message_id=receipt,checked=now() where id=m.id;
end $$;

-- Commit the claim before making an external request, so a crash cannot replay it.
create or replace procedure grove.mail_tick() language plpgsql as $$
declare
 job uuid;
begin
 if not (select enabled from grove.mail_settings where singleton) then return; end if;
 update grove.outbox set status='Unknown' where status='Sending' and checked<now()-interval '5 minutes';
 for i in 1..5 loop
  if not (select enabled from grove.mail_settings where singleton) then return; end if;
  select id into job from grove.outbox where status='Queued' or
    (status='Sent' and checks<5 and checked<now()-interval '1 minute'*(1<<checks))
    order by (status='Queued') desc,created limit 1 for update skip locked;
  if not found then return; end if;
  update grove.outbox set status=case when status='Queued' then 'Sending' else 'Sent' end,
    checks=checks+case when status='Sent' then 1 else 0 end,checked=now() where id=job;
  commit;
  perform grove.dispatch_mail(job);
  commit;
 end loop;
end $$;
revoke all on function grove.process_mail(),grove.dispatch_mail(uuid) from public,anon,authenticated;
revoke all on procedure grove.mail_tick() from public,anon,authenticated;
commit;
