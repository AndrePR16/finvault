-- ============================================================================
-- FinVault · Paso 6: Lo que me deben (préstamos que hiciste a otras personas)
-- Correr en Supabase > SQL Editor. Se puede correr dos veces.
-- Prestar y cobrar mueven el saldo de tus cuentas como transferencias:
-- no cuentan como egreso ni ingreso. "Dar por perdido" registra lo que falta
-- como un egreso en ese momento.
-- ============================================================================

-- 1) Tabla de préstamos
create table if not exists public.prestamos (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid default auth.uid() references auth.users(id) on delete cascade,
  persona       text not null,
  monto         numeric(12,2) not null check (monto > 0),
  fecha         date not null default current_date,
  fecha_limite  date,
  cuenta_id     uuid references public.cuentas(id) on delete set null,
  nota          text default '',
  estado        text not null default 'Activo' check (estado in ('Activo', 'Perdido')),
  monto_perdido numeric(12,2) not null default 0,
  fecha_perdido date,
  created_at    timestamptz not null default now()
);

alter table public.prestamos enable row level security;

drop policy if exists "Propios prestamos" on public.prestamos;
create policy "Propios prestamos" on public.prestamos for all to authenticated
  using (user_id = auth.uid() and exists (select 1 from public.perfiles p where p.user_id = auth.uid() and p.rol = 'Usuario'))
  with check (user_id = auth.uid() and exists (select 1 from public.perfiles p where p.user_id = auth.uid() and p.rol = 'Usuario'));

-- 2) Cada movimiento (préstamo, abono o pérdida) se enlaza a su préstamo.
alter table public.transacciones
  add column if not exists prestamo_id uuid references public.prestamos(id) on delete set null;

create index if not exists transacciones_prestamo_idx on public.transacciones(prestamo_id);

-- Avisa a la API de Supabase que hay cambios.
notify pgrst, 'reload schema';

select 'Lo que me deben: listo' as resultado;
