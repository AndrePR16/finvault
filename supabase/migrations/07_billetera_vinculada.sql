-- ============================================================================
-- FinVault · Paso 7: Billeteras vinculadas a una cuenta (ej. Yape usa el saldo de BCP)
-- Correr en Supabase > SQL Editor. Se puede correr dos veces.
-- Una billetera vinculada no tiene saldo propio: todo lo que se registra con
-- ella mueve el saldo de la cuenta a la que está vinculada.
-- ============================================================================

alter table public.cuentas
  add column if not exists cuenta_vinculada_id uuid references public.cuentas(id) on delete set null;

-- Una cuenta no puede vincularse a sí misma.
alter table public.cuentas drop constraint if exists cuentas_vinculo_distinto;
alter table public.cuentas
  add constraint cuentas_vinculo_distinto check (cuenta_vinculada_id is null or cuenta_vinculada_id <> id);

-- Avisa a la API de Supabase que hay cambios.
notify pgrst, 'reload schema';

select 'Billeteras vinculadas: listo' as resultado;
