-- ============================================================================
-- FinVault · Paso 9: Clave temporal con cambio obligatorio
-- Los usuarios creados (o con clave restablecida) por el Superadmin quedan
-- marcados; al ingresar, la app les pide crear su propia contraseña.
-- Correr en Supabase > SQL Editor (en dev y en producción). Se puede correr dos veces.
-- Requiere el paso 8 (función es_superadmin).
-- ============================================================================
alter table public.perfiles
  add column if not exists debe_cambiar_clave boolean not null default false;

-- El propio usuario apaga su marca después de cambiar la clave
-- (las políticas solo dejan al Superadmin editar perfiles, por eso esta función).
create or replace function public.marcar_clave_cambiada()
returns void language sql security definer set search_path = public as $$
  update public.perfiles set debe_cambiar_clave = false where user_id = auth.uid();
$$;
revoke all on function public.marcar_clave_cambiada() from public, anon;
grant execute on function public.marcar_clave_cambiada() to authenticated;

-- Restablecer clave desde el Superadmin = clave temporal
create or replace function public.admin_reset_user_password(target_user_id uuid, new_password text)
returns void language plpgsql security definer
set search_path to 'public', 'auth', 'extensions' as $$
begin
  if not public.es_superadmin() then
    raise exception 'Acceso denegado: solo el Superadmin puede restablecer contraseñas.';
  end if;
  if length(new_password) < 6 then
    raise exception 'La contraseña debe tener al menos 6 caracteres.';
  end if;
  update auth.users
     set encrypted_password = crypt(new_password, gen_salt('bf')), updated_at = now()
   where id = target_user_id;
  update public.perfiles set debe_cambiar_clave = true where user_id = target_user_id;
end;
$$;

notify pgrst, 'reload schema';
