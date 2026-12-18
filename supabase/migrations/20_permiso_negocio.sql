-- =============================================================================
-- FinVault · 20 · Permiso "Mi negocio" por usuario
-- perfiles.modulo_negocio: si es true, el usuario ve el selector
-- Personal / Negocio. Solo el Superadmin puede cambiarlo (las políticas de
-- perfiles del script 08 ya impiden que un usuario edite su propio perfil).
-- Correr en dev y en prod. Se puede correr más de una vez.
-- =============================================================================
alter table public.perfiles
  add column if not exists modulo_negocio boolean not null default false;

notify pgrst, 'reload schema';
