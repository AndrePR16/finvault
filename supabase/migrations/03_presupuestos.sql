-- ============================================================================
-- FinVault · Paso 3: Presupuestos
-- Correr en Supabase > SQL Editor. Se puede correr dos veces.
-- Un presupuesto se define una vez y aplica todos los meses mientras esté activo.
--   nivel = 'Total'          -> clave vacía, límite de todos los egresos del mes
--   nivel = 'Clasificación'  -> clave = p. ej. 'Gasto Hormiga'
--   nivel = 'Categoría'      -> clave = p. ej. 'Supermercado'
-- ============================================================================

create table if not exists public.presupuestos (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid default auth.uid() references auth.users(id) on delete cascade,
  nivel         text not null check (nivel in ('Total', 'Clasificación', 'Categoría')),
  clave         text not null default '',
  monto_limite  numeric(12,2) not null check (monto_limite > 0),
  activo        boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (user_id, nivel, clave)
);

alter table public.presupuestos enable row level security;

drop policy if exists "Propios presupuestos" on public.presupuestos;
create policy "Propios presupuestos" on public.presupuestos for all to authenticated
  using (user_id = auth.uid() and exists (select 1 from public.perfiles p where p.user_id = auth.uid() and p.rol = 'Usuario'))
  with check (user_id = auth.uid() and exists (select 1 from public.perfiles p where p.user_id = auth.uid() and p.rol = 'Usuario'));

select 'Tabla presupuestos lista' as resultado;
