-- Private worker. No schedule or provider calls until explicitly activated.
begin;
create function grove.process_mail() returns void language plpgsql set search_path='' as $$
declare
 m grove.outbox;
 api_key text;
 sender text;
 headers jsonb;
 role_name text;
 body_text text;
 link text;
 response record;
 receipt text;
 events jsonb;
 state text;
 request bigint;
begin
 if not (select enabled from grove.mail_settings where singleton) then return; end if;
 if not pg_try_advisory_xact_lock(91827,4402) then return; end if;
 if has_table_privilege('anon','net.http_request_queue','select') or
    has_table_privilege('authenticated','net.http_request_queue','select') then
  raise exception 'The HTTP request queue must be private';
 end if;
 select decrypted_secret into api_key from vault.decrypted_secrets where name='grove_brevo_key';
 select decrypted_secret into sender from vault.decrypted_secrets where name='grove_sender';
 if nullif(api_key,'') is null or sender is null or sender !~ '^[^@[:space:]]+@[^@[:space:]]+$' then
  raise exception 'Configure Grove sender credentials first';
 end if;
 headers:=jsonb_build_object('api-key',api_key,'Content-Type','application/json','accept','application/json');
 -- Network timeouts are ambiguous. Never silently retry an uncertain send.
 for m in select * from grove.outbox where request_id is not null order by checked limit 50 for update loop
  select status_code,content,error_msg,timed_out into response from net._http_response where id=m.request_id;
  if not found and m.checked>now()-interval '5 minutes' then continue; end if;
  state:=case when m.status='Sending' then 'Unknown' else 'Sent' end;
  receipt:=m.message_id;
  begin
   if response.status_code between 200 and 299 then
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
   elsif m.status='Sending' and response.status_code between 400 and 499 then state:='Failed';
   end if;
  exception when data_exception then null;
  end;
  update grove.outbox set status=state,message_id=receipt,request_id=null,checked=now() where id=m.id;
 end loop;
 for m in select * from grove.outbox where status='Queued' order by created limit 5 for update loop
  perform from grove.trees where id=m.tree_id for share;
  link:='https://sramij-code.github.io/jayyusifamiytree/preview/?grove='||m.tree_id;
  if m.invitation is not null then
   select case when contributor then 'contributor' else 'viewer' end into role_name
    from grove.access where tree_id=m.tree_id and mail_id=m.invitation and email=m.recipient and viewer is null and expires>now();
   if not found then
    update grove.outbox set status='Cancelled' where id=m.id;
    continue;
   end if;
   body_text:='You have been invited to a private family tree on Grove as a '||role_name||'. '||
    case when role_name='contributor' then 'You can suggest changes for the owner to review.' else 'You can view the tree.' end||
    E'\n\nSign in with the Google account that received this invitation, then choose Accept invitation. Invitations expire seven days after creation.\n\nOpen invitation\n'||link||
    E'\n\nIf you do not recognize this invitation, you can ignore it.';
  else
   if not exists(select from grove.suggestions s join grove.trees t on t.id=s.tree_id
     join auth.users u on u.id=t.owner_id where t.id=m.tree_id and u.email=m.recipient and s.status='Pending' and not s.superseded) then
    update grove.outbox set status='Cancelled' where id=m.id;
    continue;
   end if;
   body_text:=E'A contributor suggested a change to your family tree. Sign in to review pending changes. Nothing is published without your approval.\n\nReview suggestions\n'||link;
  end if;
  request:=net.http_post(url:='https://api.brevo.com/v3/smtp/email',headers:=headers,
   body:=jsonb_build_object('sender',jsonb_build_object('name','Grove','email',sender),
    'to',jsonb_build_array(jsonb_build_object('email',m.recipient)),
    'subject',case when m.invitation is null then 'Grove · New family tree suggestions' else 'Grove · Your family tree invitation' end,
    'textContent',body_text),timeout_milliseconds:=10000);
  update grove.outbox set status='Sending',request_id=request,checked=now() where id=m.id;
 end loop;
 for m in select * from grove.outbox where status='Sent' and request_id is null and checks<5
  and checked<now()-interval '1 minute'*(1<<checks) order by checked limit 10 for update loop
  request:=net.http_get(url:='https://api.brevo.com/v3/smtp/statistics/events',headers:=headers,
    params:=jsonb_build_object('messageId',m.message_id),timeout_milliseconds:=10000);
  update grove.outbox set request_id=request,checked=now(),checks=checks+1 where id=m.id;
 end loop;
end $$;
revoke all on function grove.process_mail() from public,anon,authenticated;
commit;
