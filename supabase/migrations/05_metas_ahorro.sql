-- ============================================================================
-- FinVault · Paso 5: Metas de ahorro
-- Correr en Supabase > SQL Editor. Se puede correr dos veces.
-- Cada meta tiene su propia cuenta de tipo 'Ahorro'. Aportar = transferir a esa cuenta.
-- ============================================================================

-- 1) Nuevo tipo de cuenta: 'Ahorro'
alter table public.cuentas drop constraint if exists cuentas_tipo_check;
alter table public.cuentas
  add constraint cuentas_tipo_check check (tipo in ('Crédito', 'Débito', 'Billetera', 'Efectivo', 'Ahorro'));

-- 2) Tabla de metas
create table if not exists public.metas (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid default auth.uid() references auth.users(id) on delete cascade,
  nombre        text not null,
  monto_meta    numeric(12,2) not null check (monto_meta > 0),
  fecha_inicio  date not null default current_date,
  fecha_fin     date not null,
  cuenta_id     uuid references public.cuentas(id) on delete set null,
  estado        text not null default 'Activa' check (estado in ('Activa', 'Cancelada')),
  created_at    timestamptz not null default now(),
  check (fecha_fin > fecha_inicio)
);

alter table public.metas enable row level security;

drop policy if exists "Propias metas" on public.metas;
create policy "Propias metas" on public.metas for all to authenticated
  using (user_id = auth.uid() and exists (select 1 from public.perfiles p where p.user_id = auth.uid() and p.rol = 'Usuario'))
  with check (user_id = auth.uid() and exists (select 1 from public.perfiles p where p.user_id = auth.uid() and p.rol = 'Usuario'));

-- Avisa a la API de Supabase que hay cambios.
notify pgrst, 'reload schema';

select 'Metas de ahorro listas' as resultado;
