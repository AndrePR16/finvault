-- ============================================================================
-- FinVault · Paso 8: Seguridad de perfiles y auditoría
-- Antes: cualquier usuario con sesión podía leer y EDITAR todos los perfiles
-- (incluso cambiarse el rol a Superadmin) y ver las sesiones de todos.
-- Ahora: cada uno lee su perfil; solo el Superadmin ve/crea/edita perfiles
-- y consulta la auditoría. Correr en Supabase > SQL Editor. Se puede correr dos veces.
-- ============================================================================
create or replace function public.es_superadmin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles
                 where user_id = auth.uid() and rol = 'Superadmin' and activo = true);
$$;

create or replace function public.es_usuario()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles
                 where user_id = auth.uid() and rol = 'Usuario');
$$;

-- Perfiles
drop policy if exists "RLS perfiles" on public.perfiles;
drop policy if exists "Perfil propio o superadmin" on public.perfiles;
drop policy if exists "Superadmin crea perfiles" on public.perfiles;
drop policy if exists "Superadmin edita perfiles" on public.perfiles;
drop policy if exists "Superadmin borra perfiles" on public.perfiles;
create policy "Perfil propio o superadmin" on public.perfiles for select to authenticated
  using (user_id = auth.uid() or public.es_superadmin());
create policy "Superadmin crea perfiles" on public.perfiles for insert to authenticated
  with check (public.es_superadmin());
create policy "Superadmin edita perfiles" on public.perfiles for update to authenticated
  using (public.es_superadmin()) with check (public.es_superadmin());
create policy "Superadmin borra perfiles" on public.perfiles for delete to authenticated
  using (public.es_superadmin());

-- Auditoría de sesiones
drop policy if exists "Usuarios registran su sesion" on public.auditoria_sesiones;
drop policy if exists "Registrar sesion propia" on public.auditoria_sesiones;
drop policy if exists "Actualizar sesion propia" on public.auditoria_sesiones;
drop policy if exists "Ver sesiones" on public.auditoria_sesiones;
create policy "Registrar sesion propia" on public.auditoria_sesiones for insert to authenticated
  with check (user_id = auth.uid());
create policy "Actualizar sesion propia" on public.auditoria_sesiones for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Ver sesiones" on public.auditoria_sesiones for select to authenticated
  using (user_id = auth.uid() or public.es_superadmin());

notify pgrst, 'reload schema';
