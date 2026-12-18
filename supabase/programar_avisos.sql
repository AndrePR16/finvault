-- =============================================================================
-- FinVault · Programar el envío diario de avisos de pagos (8:00 a. m. Lima)
-- Correr UNA vez en cada proyecto de Supabase (dev y prod), después de:
--   1. correr migrations/18_avisos_push.sql
--   2. desplegar la función avisos-pagos y cargar sus secretos
-- Antes de correrlo, reemplaza:
--   REF_DEL_PROYECTO  → el id del proyecto (lo que va antes de .supabase.co)
--   CLAVE_DE_AVISOS   → el mismo valor que pusiste en el secreto AVISOS_CLAVE
-- (No subas este archivo con la clave real a GitHub.)
-- =============================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Si ya existía, lo reemplaza
select cron.unschedule('finvault-avisos-pagos')
where exists (select 1 from cron.job where jobname = 'finvault-avisos-pagos');

-- 13:00 UTC = 8:00 a. m. en Lima (Perú no cambia de hora)
select cron.schedule(
  'finvault-avisos-pagos',
  '0 13 * * *',
  $$
  select net.http_post(
    url     := 'https://REF_DEL_PROYECTO.supabase.co/functions/v1/avisos-pagos',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-avisos-clave', 'CLAVE_DE_AVISOS'),
    body    := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);

-- Verificación: debe aparecer una fila con schedule 0 13 * * *
select jobid, jobname, schedule, active from cron.job where jobname = 'finvault-avisos-pagos';

-- Para ver si corrió (al día siguiente):
-- select status, return_message, start_time from cron.job_run_details
-- where jobid = (select jobid from cron.job where jobname = 'finvault-avisos-pagos')
-- order by start_time desc limit 5;
