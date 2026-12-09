-- ============================================================================
-- FinVault · Paso 12: Gastos entre amigos (dividir un gasto, en ambos sentidos)
-- Correr en Supabase > SQL Editor (dev y producción). Se puede correr dos veces.
-- - "Yo pagué": tu parte es un egreso; la parte de cada amigo queda en
--   Lo que me deben (sentido 'MeDeben'), como un préstamo normal.
-- - "Pagó un amigo": tu parte queda en Lo que debo (sentido 'Debo') y se
--   registra como egreso recién cuando le pagas. Si te la perdona, se cierra
--   sin egreso (estado 'Perdonado').
-- ============================================================================

alter table public.prestamos
  add column if not exists sentido       text not null default 'MeDeben',
  add column if not exists clasificacion text,
  add column if not exists categoria     text,
  add column if not exists grupo_id      uuid;

alter table public.prestamos drop constraint if exists prestamos_sentido_check;
alter table public.prestamos add constraint prestamos_sentido_check check (sentido in ('MeDeben', 'Debo'));

alter table public.prestamos drop constraint if exists prestamos_estado_check;
alter table public.prestamos add constraint prestamos_estado_check check (estado in ('Activo', 'Perdido', 'Perdonado'));

-- Agrupa los movimientos y préstamos que salen de un mismo gasto dividido.
alter table public.transacciones add column if not exists grupo_id uuid;

create index if not exists prestamos_grupo_idx on public.prestamos(grupo_id);
create index if not exists transacciones_grupo_idx on public.transacciones(grupo_id);

-- Avisa a la API de Supabase que hay cambios.
notify pgrst, 'reload schema';

select 'Gastos entre amigos: listo' as resultado;
