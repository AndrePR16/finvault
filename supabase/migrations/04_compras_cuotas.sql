-- ============================================================================
-- FinVault · Paso 4: Compras en cuotas con tarjeta de crédito
-- Correr en Supabase > SQL Editor. Se puede correr dos veces.
--   cuotas      = número de cuotas (1 = compra normal)
--   cuota_monto = cuota mensual que indica el banco (vacío = monto / cuotas, sin intereses)
-- ============================================================================

alter table public.transacciones
  add column if not exists cuotas smallint not null default 1,
  add column if not exists cuota_monto numeric(12,2);

alter table public.transacciones drop constraint if exists transacciones_cuotas_check;
alter table public.transacciones
  add constraint transacciones_cuotas_check check (cuotas between 1 and 60);

-- Avisa a la API de Supabase que hay columnas nuevas.
notify pgrst, 'reload schema';

select 'Columnas de cuotas listas' as resultado;
