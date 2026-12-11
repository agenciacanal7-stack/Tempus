-- Tempus: liga o relógio que envia as notificações a cada minuto.
-- Troque SEU-LINK pelo link da Vercel (ex.: tempus-abc.vercel.app) e SEGREDO pelo CRON_SECRET.
select cron.unschedule('tempus-avisos') where exists (select 1 from cron.job where jobname = 'tempus-avisos');
select cron.schedule(
  'tempus-avisos',
  '* * * * *',
  $$ select net.http_post(
       url := 'https://SEU-LINK/api/push-tick',
       headers := jsonb_build_object('Authorization', 'Bearer SEGREDO', 'Content-Type', 'application/json'),
       body := '{}'::jsonb
     ); $$
);
