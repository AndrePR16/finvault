-- =============================================================================
-- FinVault · 19 · Mi negocio (libro separado de las finanzas personales)
-- negocios: uno o más negocios por usuario.
-- negocio_movimientos: Venta, Cobro (pago recibido de una venta), Gasto
-- (operativo) e Inversión. Lo que falta cobrar de una venta = monto de la venta
-- menos sus cobros (venta_id). Nada de esto toca cuentas ni reportes personales.
-- Correr en dev y en prod. Se puede correr más de una vez.
-- =============================================================================
create table if not exists public.negocios (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nombre     text not null check (length(trim(nombre)) > 0),
  rubro      text not null default '',
  activo     boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists negocios_user_idx on public.negocios(user_id);

create table if not exists public.negocio_movimientos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  negocio_id  uuid not null references public.negocios(id) on delete cascade,
  tipo        text not null check (tipo in ('Venta', 'Cobro', 'Gasto', 'Inversión')),
  fecha       date not null default current_date,
  categoria   text not null default 'Otros',
  descripcion text not null default '',
  cliente     text not null default '',
  monto       numeric(12,2) not null check (monto > 0),
  medio_pago  text not null default '',
  venta_id    uuid references public.negocio_movimientos(id) on delete cascade,
  created_at  timestamptz not null default now(),
  constraint negocio_cobro_con_venta check ((tipo = 'Cobro') = (venta_id is not null))
);
create index if not exists negocio_mov_negocio_fecha_idx on public.negocio_movimientos(negocio_id, fecha);
create index if not exists negocio_mov_venta_idx on public.negocio_movimientos(venta_id);

alter table public.negocios enable row level security;
alter table public.negocio_movimientos enable row level security;

drop policy if exists negocios_propios on public.negocios;
create policy negocios_propios on public.negocios
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists negocio_mov_propios on public.negocio_movimientos;
create policy negocio_mov_propios on public.negocio_movimientos
  for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.negocios n where n.id = negocio_id and n.user_id = auth.uid())
  );

grant select, insert, update, delete on public.negocios, public.negocio_movimientos to authenticated;
grant all on public.negocios, public.negocio_movimientos to service_role;
revoke all on public.negocios, public.negocio_movimientos from anon;

notify pgrst, 'reload schema';
