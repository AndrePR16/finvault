-- ============================================================================
-- FinVault · Paso 11: Tiempo real entre dispositivos
-- Activa Supabase Realtime en las tablas de la app: lo que registras en un
-- dispositivo aparece al instante en los demás donde tengas la sesión abierta.
-- Cada usuario solo recibe sus propios cambios (se respetan las políticas RLS).
-- Correr en Supabase > SQL Editor (dev y producción). Se puede correr dos veces.
-- ============================================================================
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['transacciones','cuentas','conceptos_recurrentes','deudas_cuotas',
                           'presupuestos','metas','prestamos','garantias']
  loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

select tablename as tabla_en_tiempo_real
from pg_publication_tables
where pubname = 'supabase_realtime' and schemaname = 'public'
order by 1;
