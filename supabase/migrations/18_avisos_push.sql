-- =============================================================================
-- FinVault · 18 · Avisos de pagos en el celular (notificaciones push)
-- push_suscripciones: un registro por celular/navegador donde el usuario activó
-- los avisos. La función avisos-pagos (Supabase Edge Function) lee esta tabla
-- cada mañana y envía el aviso de los pagos que vencen hoy o en los próximos días.
-- Correr en dev y en prod. Se puede correr más de una vez.
-- =============================================================================
create table if not exists public.push_suscripciones (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  dias_antes  smallint not null default 1 check (dias_antes between 0 and 7),
  idioma      text not null default 'es' check (idioma in ('es', 'en', 'pt')),
  simbolo     text not null default 'S/',
  dispositivo text default '',
  created_at  timestamptz not null default now(),
  ultimo_aviso timestamptz
);
create index if not exists push_suscripciones_user_idx on public.push_suscripciones(user_id);

alter table public.push_suscripciones enable row level security;

drop policy if exists push_select_propias on public.push_suscripciones;
create policy push_select_propias on public.push_suscripciones
  for select to authenticated using (user_id = auth.uid());
drop policy if exists push_insert_propias on public.push_suscripciones;
create policy push_insert_propias on public.push_suscripciones
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists push_update_propias on public.push_suscripciones;
create policy push_update_propias on public.push_suscripciones
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists push_delete_propias on public.push_suscripciones;
create policy push_delete_propias on public.push_suscripciones
  for delete to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on public.push_suscripciones to authenticated;
-- La función avisos-pagos usa service_role: necesita leer pagos, deudas y cuentas
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
revoke all on public.push_suscripciones from anon;

-- Si el mismo celular ya estaba registrado con otro usuario (cambió de cuenta),
-- lo pasa al usuario actual. Así el aviso llega solo a quien usa el celular ahora.
create or replace function public.registrar_suscripcion_push(
  p_endpoint text, p_p256dh text, p_auth text,
  p_dias_antes smallint default 1, p_idioma text default 'es',
  p_simbolo text default 'S/', p_dispositivo text default ''
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión';
  end if;
  insert into public.push_suscripciones (user_id, endpoint, p256dh, auth, dias_antes, idioma, simbolo, dispositivo)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, coalesce(p_dias_antes, 1),
          coalesce(nullif(p_idioma, ''), 'es'), coalesce(nullif(p_simbolo, ''), 'S/'), coalesce(p_dispositivo, ''))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        dias_antes = excluded.dias_antes, idioma = excluded.idioma,
        simbolo = excluded.simbolo, dispositivo = excluded.dispositivo;
end;
$$;
revoke all on function public.registrar_suscripcion_push(text, text, text, smallint, text, text, text) from public, anon;
grant execute on function public.registrar_suscripcion_push(text, text, text, smallint, text, text, text) to authenticated;

notify pgrst, 'reload schema';
