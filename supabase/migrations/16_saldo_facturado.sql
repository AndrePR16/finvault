-- ============================================================================
-- FinVault · Paso 16: Tarjeta de crédito: parte del monto inicial ya facturada
-- Correr en Supabase > SQL Editor (dev y producción). Se puede correr dos veces.
-- Al registrar una tarjeta con deuda, ahora se indica cuánto de esa deuda ya
-- está en el último estado de cuenta (por pagar). El resto se cobra en el
-- próximo cierre. Si queda vacío (tarjetas antiguas), todo se toma como facturado.
-- ============================================================================
alter table public.cuentas add column if not exists saldo_facturado numeric(12,2)
  check (saldo_facturado is null or saldo_facturado >= 0);

notify pgrst, 'reload schema';

select 'Saldo facturado de tarjetas: listo' as resultado;
