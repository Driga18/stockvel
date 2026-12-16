-- Run AFTER deploying the whatsapp-notify edge function.
-- Calls it every minute to send queued WhatsApp messages.
-- 1. Database → Extensions: enable pg_cron and pg_net (or run the two lines below).
-- 2. Replace YOUR-PROJECT and YOUR-CRON-SECRET (the same value you set with: supabase secrets set CRON_SECRET=...).
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('https://YOUR-PROJECT.supabase.co/functions/v1/whatsapp-notify', 'whatsapp_notify_url');
select vault.create_secret('YOUR-CRON-SECRET', 'whatsapp_cron_secret');

select cron.schedule('whatsapp-notify', '* * * * *', $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'whatsapp_notify_url'),
    headers := jsonb_build_object('Content-Type', 'application/json',
               'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'whatsapp_cron_secret')),
    body    := '{}'::jsonb)
  where exists (select 1 from public.notification_outbox where status = 'queued');
$$);
