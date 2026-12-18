-- =============================================================================
-- FinVault · 21 · Cuentas y tarjetas del negocio
-- cuentas.negocio_id: la cuenta es del negocio (null = cuenta personal).
-- negocio_movimientos.cuenta_id / cuenta_destino_id: de qué cuenta sale o a cuál
--   entra el dinero. Puede ser del negocio o personal: si es personal, su saldo
--   se mueve, pero no cuenta en los reportes personales.
-- Nuevos tipos: Aporte (del dueño al negocio), Retiro (del negocio al dueño;
--   en lo personal se registra como Ingreso enlazado por transacciones.negocio_mov_id)
--   y Transferencia (entre cuentas, por ejemplo pagar la tarjeta del negocio).
-- Correr en dev y en prod, después del 19. Se puede correr más de una vez.
-- =============================================================================
alter table public.cuentas
  add column if not exists negocio_id uuid references public.negocios(id) on delete cascade;
create index if not exists cuentas_negocio_idx on public.cuentas(negocio_id);

alter table public.negocio_movimientos
  add column if not exists cuenta_id uuid references public.cuentas(id) on delete set null,
  add column if not exists cuenta_destino_id uuid references public.cuentas(id) on delete set null,
  add column if not exists monto_cuenta numeric(12,2),
  add column if not exists tipo_cambio numeric(10,4);

alter table public.negocio_movimientos drop constraint if exists negocio_movimientos_tipo_check;
alter table public.negocio_movimientos
  add constraint negocio_movimientos_tipo_check
  check (tipo in ('Venta', 'Cobro', 'Gasto', 'Inversión', 'Aporte', 'Retiro', 'Transferencia'));
alter table public.negocio_movimientos drop constraint if exists negocio_mov_monto_cuenta_check;
alter table public.negocio_movimientos
  add constraint negocio_mov_monto_cuenta_check check (monto_cuenta is null or monto_cuenta > 0);
alter table public.negocio_movimientos drop constraint if exists negocio_mov_tipo_cambio_check;
alter table public.negocio_movimientos
  add constraint negocio_mov_tipo_cambio_check check (tipo_cambio is null or tipo_cambio > 0);

-- Retiro del dueño: el ingreso personal queda enlazado (si se borra el retiro, se borra el ingreso)
alter table public.transacciones
  add column if not exists negocio_mov_id uuid references public.negocio_movimientos(id) on delete cascade;
create index if not exists transacciones_negocio_mov_idx on public.transacciones(negocio_mov_id);

notify pgrst, 'reload schema';
