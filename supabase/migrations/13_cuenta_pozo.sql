-- ============================================================================
-- FinVault · Paso 13: Cuenta "Pozo compartido" (fuera de tus reportes)
-- Correr en Supabase > SQL Editor (dev y producción). Se puede correr dos veces.
-- Una cuenta de tipo 'Pozo' guarda dinero que no es solo tuyo (ej. lo que
-- juntan tú y tu pareja para la hipoteca). Lo que entra y sale del pozo no
-- cuenta como ingreso ni gasto; lo que tú aportas desde tus cuentas sí es tu gasto.
-- ============================================================================

alter table public.cuentas drop constraint if exists cuentas_tipo_check;
alter table public.cuentas
  add constraint cuentas_tipo_check check (tipo in ('Crédito', 'Débito', 'Billetera', 'Efectivo', 'Ahorro', 'Pozo'));

notify pgrst, 'reload schema';

select 'Cuenta Pozo: lista' as resultado;
