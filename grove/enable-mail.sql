-- Optional activation only after sender approval, Vault setup and free plan verification.
-- Requires Supabase Cron and pg_net. Does not backfill previous invitations.
begin;
do $$
begin
 if not exists(select from pg_extension where extname='pg_net') or
    not exists(select from pg_extension where extname='pg_cron') then
  raise exception 'Enable Cron and pg_net first';
 end if;
 if (select count(*) from vault.decrypted_secrets where name in ('grove_sender','grove_brevo_key')
     and nullif(decrypted_secret,'') is not null)<>2 then raise exception 'Sender configuration missing'; end if;
 if exists(select from grove.outbox where status in ('Queued','Sending')) then
  raise exception 'Review existing queued mail before reactivating';
 end if;
end $$;
update grove.mail_settings set enabled=true where singleton;
select grove.process_mail();
select cron.schedule('grove-mail','*/2 * * * *','select grove.process_mail()');
commit;
