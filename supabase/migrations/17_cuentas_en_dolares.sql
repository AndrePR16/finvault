-- =============================================================================
-- FinVault · 17 · Cuentas y tarjetas en dólares
-- cuentas.moneda: 'PEN' (soles, por defecto) o 'USD'.
-- transacciones.monto sigue en soles (reportes); si el movimiento toca una
-- cuenta en dólares se guarda además monto_cuenta (US$) y el tipo_cambio usado.
-- Correr en dev y en prod. Se puede correr más de una vez.
-- =============================================================================
alter table public.cuentas
  add column if not exists moneda text not null default 'PEN';
alter table public.cuentas drop constraint if exists cuentas_moneda_check;
alter table public.cuentas
  add constraint cuentas_moneda_check check (moneda in ('PEN', 'USD'));

alter table public.transacciones
  add column if not exists monto_cuenta numeric(12,2),
  add column if not exists tipo_cambio numeric(10,4);
alter table public.transacciones drop constraint if exists transacciones_monto_cuenta_check;
alter table public.transacciones
  add constraint transacciones_monto_cuenta_check check (monto_cuenta is null or monto_cuenta > 0);
alter table public.transacciones drop constraint if exists transacciones_tipo_cambio_check;
alter table public.transacciones
  add constraint transacciones_tipo_cambio_check check (tipo_cambio is null or tipo_cambio > 0);
