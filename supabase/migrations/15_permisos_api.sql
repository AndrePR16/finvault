-- ============================================================================
-- FinVault · Paso 15: Permisos de la API para usuarios con sesión
-- Corrige "permission denied for table ..." (por ejemplo al guardar un pago
-- recurrente). Correr en Supabase > SQL Editor (dev y producción). Se puede
-- correr varias veces. RLS sigue decidiendo qué filas ve y cambia cada usuario:
-- todas las tablas de public tienen RLS activado.
-- ============================================================================

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Las tablas que se creen más adelante nacen con los mismos permisos
alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public
  grant usage, select on sequences to authenticated;

-- Sin sesión no se accede a nada
revoke all on all tables in schema public from anon;

notify pgrst, 'reload schema';

-- Verificación: debe listar DELETE, INSERT, SELECT y UPDATE
select privilege_type
from information_schema.role_table_grants
where table_schema = 'public' and table_name = 'conceptos_recurrentes' and grantee = 'authenticated'
order by 1;
