-- ============================================================================
-- FinVault · Estructura COMPLETA para una base nueva (producción)
-- Equivale a la base actual con los scripts 01 a 11 ya aplicados, pero vacía.
-- Correr UNA vez en el proyecto Supabase NUEVO > SQL Editor > Run.
-- No crea datos, salvo el perfil Superadmin del paso final (ver abajo).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Extensiones
-- ---------------------------------------------------------------------------
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Perfiles y roles
-- ---------------------------------------------------------------------------
create table public.perfiles (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid unique references auth.users(id) on delete cascade,
  email         text not null unique,
  primer_nombre text not null,
  apellido      text not null,
  rol           text not null default 'Usuario' check (rol in ('Superadmin','Usuario')),
  activo        boolean not null default true,
  created_at    timestamptz default now(),
  debe_cambiar_clave boolean not null default false
);

-- Ayudantes para las políticas (security definer: evitan recursión en perfiles)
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

-- ---------------------------------------------------------------------------
-- Cuentas y tarjetas (01, 05, 07)
-- ---------------------------------------------------------------------------
create table public.cuentas (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid default auth.uid() references auth.users(id) on delete set null,
  nombre              text not null,
  tipo                text not null check (tipo in ('Crédito','Débito','Billetera','Efectivo','Ahorro','Pozo')),
  banco               text default '',
  color               text default '#10B981',
  saldo_inicial       numeric not null default 0,
  limite_credito      numeric,
  dia_corte           smallint check (dia_corte between 1 and 31),
  dia_pago            smallint check (dia_pago between 1 and 31),
  activa              boolean not null default true,
  created_at          timestamptz not null default now(),
  cuenta_vinculada_id uuid references public.cuentas(id) on delete set null,
  constraint cuentas_vinculo_distinto check (cuenta_vinculada_id is null or cuenta_vinculada_id <> id)
);

-- ---------------------------------------------------------------------------
-- Pagos recurrentes y deudas
-- ---------------------------------------------------------------------------
create table public.conceptos_recurrentes (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid default auth.uid() references auth.users(id),
  nombre             text not null,
  tipo               text not null default 'Egreso',
  clasificacion      text not null default 'Gasto Fijo',
  categoria          text not null default 'Servicios Básicos',
  monto_estimado     numeric not null default 0,
  fecha_vencimiento  date not null,
  responsable        text not null,
  ultimo_mes_pagado  text default '',
  created_at         timestamptz default now()
);

create table public.deudas_cuotas (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid default auth.uid() references auth.users(id),
  nombre            text not null,
  tipo              text not null default 'Egreso',
  clasificacion     text not null default 'Cuota Deuda',
  categoria         text not null default 'Préstamo Bancario',
  monto_total       numeric not null default 0,
  monto_pagado      numeric not null default 0,
  monto_mensual     numeric not null default 0,
  cuotas_totales    integer not null default 1,
  cuotas_pagadas    integer not null default 0,
  fecha_vencimiento date,
  estado            text not null default 'Activa' check (estado in ('Activa','Pagada')),
  created_at        timestamptz default now()
);

-- ---------------------------------------------------------------------------
-- Lo que me deben y lo que debo (06, 12)
-- ---------------------------------------------------------------------------
create table public.prestamos (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid default auth.uid() references auth.users(id) on delete cascade,
  persona        text not null,
  monto          numeric not null check (monto > 0),
  fecha          date not null default current_date,
  fecha_limite   date,
  cuenta_id      uuid references public.cuentas(id) on delete set null,
  nota           text default '',
  estado         text not null default 'Activo' check (estado in ('Activo','Perdido','Perdonado')),
  monto_perdido  numeric not null default 0,
  fecha_perdido  date,
  sentido        text not null default 'MeDeben' check (sentido in ('MeDeben','Debo')),
  clasificacion  text,
  categoria      text,
  grupo_id       uuid,
  created_at     timestamptz not null default now()
);
create index prestamos_grupo_idx on public.prestamos (grupo_id);

-- ---------------------------------------------------------------------------
-- Movimientos (01, 04, 06, 12)
-- ---------------------------------------------------------------------------
create table public.transacciones (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid default auth.uid() references auth.users(id),
  tipo                text not null check (tipo in ('Ingreso','Egreso','Transferencia')),
  clasificacion       text not null,
  categoria           text not null,
  detalle_items       text default '',
  monto               numeric not null check (monto > 0),
  fecha               date not null default current_date,
  mes_fiscal          text not null,
  aplicar_presupuesto boolean not null default true,
  medio_pago          text not null default 'Yape / Plin',
  num_operacion       text default '',
  voucher_url         text default '',
  nota                text default '',
  responsable         text not null,
  origen              text not null default 'Movimiento' check (origen in ('Movimiento','Recurrente','Deuda')),
  deuda_id            uuid references public.deudas_cuotas(id) on delete set null,
  recurrente_id       uuid references public.conceptos_recurrentes(id) on delete set null,
  created_at          timestamptz default now(),
  cuenta_id           uuid references public.cuentas(id) on delete set null,
  cuenta_destino_id   uuid references public.cuentas(id) on delete set null,
  cuotas              smallint not null default 1 check (cuotas between 1 and 60),
  cuota_monto         numeric,
  prestamo_id         uuid references public.prestamos(id) on delete set null,
  grupo_id            uuid
);
create index transacciones_user_idx           on public.transacciones (user_id);
create index transacciones_cuenta_idx         on public.transacciones (cuenta_id);
create index transacciones_cuenta_destino_idx on public.transacciones (cuenta_destino_id);
create index transacciones_prestamo_idx       on public.transacciones (prestamo_id);
create index transacciones_grupo_idx          on public.transacciones (grupo_id);

-- ---------------------------------------------------------------------------
-- Presupuestos (03) y metas (05)
-- ---------------------------------------------------------------------------
create table public.presupuestos (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid default auth.uid() references auth.users(id) on delete cascade,
  nivel         text not null check (nivel in ('Total','Clasificación','Categoría')),
  clave         text not null default '',
  monto_limite  numeric not null check (monto_limite > 0),
  activo        boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (user_id, nivel, clave)
);

create table public.metas (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid default auth.uid() references auth.users(id) on delete cascade,
  nombre       text not null,
  monto_meta   numeric not null check (monto_meta > 0),
  fecha_inicio date not null default current_date,
  fecha_fin    date not null,
  cuenta_id    uuid references public.cuentas(id) on delete set null,
  estado       text not null default 'Activa' check (estado in ('Activa','Cancelada')),
  created_at   timestamptz not null default now(),
  check (fecha_fin > fecha_inicio)
);

-- ---------------------------------------------------------------------------
-- Garantías
-- ---------------------------------------------------------------------------
create table public.garantias (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid default auth.uid() references auth.users(id),
  equipo        text not null,
  modelo        text default '',
  tienda        text default '',
  fecha_compra  date not null default current_date,
  fin_garantia  date not null,
  boleta_url    text default '',
  garantia_url  text default '',
  created_at    timestamptz default now()
);

-- ---------------------------------------------------------------------------
-- Auditoría de sesiones
-- ---------------------------------------------------------------------------
create table public.auditoria_sesiones (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid references auth.users(id) on delete cascade,
  usuario_nombre     text not null,
  email              text not null,
  inicio_sesion      timestamptz not null default now(),
  ultima_actividad   timestamptz not null default now(),
  duracion_segundos  integer not null default 0
);

-- ---------------------------------------------------------------------------
-- Trigger: pagar una cuota actualiza la deuda
-- ---------------------------------------------------------------------------
create or replace function public.fn_sync_deuda_amortizacion()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' and new.deuda_id is not null then
    update public.deudas_cuotas set
      monto_pagado      = monto_pagado + new.monto,
      cuotas_pagadas    = least(cuotas_totales, cuotas_pagadas + 1),
      fecha_vencimiento = case when fecha_vencimiento is not null
                               then (fecha_vencimiento + interval '1 month')::date end,
      estado            = case when (monto_pagado + new.monto) >= monto_total then 'Pagada' else 'Activa' end
    where id = new.deuda_id;
  elsif tg_op = 'DELETE' and old.deuda_id is not null then
    update public.deudas_cuotas set
      monto_pagado      = greatest(0, monto_pagado - old.monto),
      cuotas_pagadas    = greatest(0, cuotas_pagadas - 1),
      fecha_vencimiento = case when fecha_vencimiento is not null
                               then (fecha_vencimiento - interval '1 month')::date end,
      estado            = 'Activa'
    where id = old.deuda_id;
  end if;
  return null;
end;
$$;

create trigger trg_sync_deuda_amortizacion
after insert or delete on public.transacciones
for each row execute function public.fn_sync_deuda_amortizacion();

-- ---------------------------------------------------------------------------
-- Superadmin: restablecer clave de un usuario
-- ---------------------------------------------------------------------------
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

-- El propio usuario apaga su marca de clave temporal después de cambiarla
create or replace function public.marcar_clave_cambiada()
returns void language sql security definer set search_path = public as $$
  update public.perfiles set debe_cambiar_clave = false where user_id = auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- Seguridad (RLS): cada usuario ve y cambia solo lo suyo
-- ---------------------------------------------------------------------------
alter table public.perfiles              enable row level security;
alter table public.cuentas               enable row level security;
alter table public.conceptos_recurrentes enable row level security;
alter table public.deudas_cuotas         enable row level security;
alter table public.prestamos             enable row level security;
alter table public.transacciones         enable row level security;
alter table public.presupuestos          enable row level security;
alter table public.metas                 enable row level security;
alter table public.garantias             enable row level security;
alter table public.auditoria_sesiones    enable row level security;

-- Datos financieros: dueño + rol Usuario
create policy "Propias cuentas" on public.cuentas for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Propios recurrentes" on public.conceptos_recurrentes for all to authenticated
  using (user_id = auth.uid() and public.es_usuario()) with check (user_id = auth.uid() and public.es_usuario());
create policy "Propios deudas" on public.deudas_cuotas for all to authenticated
  using (user_id = auth.uid() and public.es_usuario()) with check (user_id = auth.uid() and public.es_usuario());
create policy "Propios prestamos" on public.prestamos for all to authenticated
  using (user_id = auth.uid() and public.es_usuario()) with check (user_id = auth.uid() and public.es_usuario());
create policy "Propios transacciones" on public.transacciones for all to authenticated
  using (user_id = auth.uid() and public.es_usuario()) with check (user_id = auth.uid() and public.es_usuario());
create policy "Propios presupuestos" on public.presupuestos for all to authenticated
  using (user_id = auth.uid() and public.es_usuario()) with check (user_id = auth.uid() and public.es_usuario());
create policy "Propias metas" on public.metas for all to authenticated
  using (user_id = auth.uid() and public.es_usuario()) with check (user_id = auth.uid() and public.es_usuario());
create policy "Propios garantias" on public.garantias for all to authenticated
  using (user_id = auth.uid() and public.es_usuario()) with check (user_id = auth.uid() and public.es_usuario());

-- Perfiles: cada uno lee el suyo; solo el Superadmin ve todos y crea/edita
create policy "Perfil propio o superadmin" on public.perfiles for select to authenticated
  using (user_id = auth.uid() or public.es_superadmin());
create policy "Superadmin crea perfiles" on public.perfiles for insert to authenticated
  with check (public.es_superadmin());
create policy "Superadmin edita perfiles" on public.perfiles for update to authenticated
  using (public.es_superadmin()) with check (public.es_superadmin());
create policy "Superadmin borra perfiles" on public.perfiles for delete to authenticated
  using (public.es_superadmin());

-- Auditoría: cada uno registra su sesión; solo el Superadmin la consulta
create policy "Registrar sesion propia" on public.auditoria_sesiones for insert to authenticated
  with check (user_id = auth.uid());
create policy "Actualizar sesion propia" on public.auditoria_sesiones for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Ver sesiones" on public.auditoria_sesiones for select to authenticated
  using (user_id = auth.uid() or public.es_superadmin());

-- ---------------------------------------------------------------------------
-- Almacenamiento de comprobantes
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('comprobantes', 'comprobantes', false)
on conflict (id) do nothing;

-- Cada archivo solo lo ve y maneja quien lo subió; se sube en la carpeta <id de usuario>/
create policy "Comprobantes: ver propios" on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes' and owner_id = (select auth.uid())::text);
create policy "Comprobantes: subir en carpeta propia" on storage.objects for insert to authenticated
  with check (bucket_id = 'comprobantes'
              and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Comprobantes: cambiar propios" on storage.objects for update to authenticated
  using (bucket_id = 'comprobantes' and owner_id = (select auth.uid())::text)
  with check (bucket_id = 'comprobantes' and owner_id = (select auth.uid())::text);
create policy "Comprobantes: borrar propios" on storage.objects for delete to authenticated
  using (bucket_id = 'comprobantes' and owner_id = (select auth.uid())::text);

-- ---------------------------------------------------------------------------
-- Permisos de la API (por si el proyecto se creó sin "Grant API access")
-- Solo usuarios con sesión; RLS sigue limitando qué filas ve cada uno.
-- ---------------------------------------------------------------------------
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on function public.es_superadmin(), public.es_usuario(),
  public.admin_reset_user_password(uuid, text), public.marcar_clave_cambiada() to authenticated;
revoke all on all tables in schema public from anon;

-- ---------------------------------------------------------------------------
-- Tiempo real entre dispositivos
-- ---------------------------------------------------------------------------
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

notify pgrst, 'reload schema';

-- ============================================================================
-- PASO FINAL (después de crear tu usuario administrador)
-- 1. Supabase > Authentication > Users > Add user > Create new user
--    (marca "Auto Confirm User").
-- 2. Cambia el correo de abajo por el de ese usuario y corre SOLO este bloque:
--
-- insert into public.perfiles (user_id, email, primer_nombre, apellido, rol)
-- select id, email, 'Admin', 'FinVault', 'Superadmin'
-- from auth.users where email = 'CORREO_DEL_ADMIN@ejemplo.com';
--
-- 3. Entra a la app con ese usuario y crea desde ahí tu usuario normal.
-- ============================================================================
