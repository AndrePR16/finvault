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

-- ---------------------------------------------------------------------------
-- Catálogo de categorías editable por el Superadmin (14)
-- ---------------------------------------------------------------------------
create table if not exists public.catalogo_categorias (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('Egreso', 'Ingreso', 'Pozo')),
  clasificacion text not null check (length(trim(clasificacion)) between 1 and 60),
  categoria text not null check (length(trim(categoria)) between 1 and 60),
  orden integer not null default 100,
  activo boolean not null default true,
  creado_en timestamptz not null default now(),
  unique (tipo, clasificacion, categoria)
);

alter table public.catalogo_categorias enable row level security;

drop policy if exists "Catalogo: leer" on public.catalogo_categorias;
drop policy if exists "Catalogo: superadmin crea" on public.catalogo_categorias;
drop policy if exists "Catalogo: superadmin edita" on public.catalogo_categorias;
drop policy if exists "Catalogo: superadmin borra" on public.catalogo_categorias;
create policy "Catalogo: leer" on public.catalogo_categorias for select to authenticated
  using (true);
create policy "Catalogo: superadmin crea" on public.catalogo_categorias for insert to authenticated
  with check (public.es_superadmin());
create policy "Catalogo: superadmin edita" on public.catalogo_categorias for update to authenticated
  using (public.es_superadmin()) with check (public.es_superadmin());
create policy "Catalogo: superadmin borra" on public.catalogo_categorias for delete to authenticated
  using (public.es_superadmin());

-- Lista inicial (la misma que trae la app). No pisa lo que ya hayas cambiado.
insert into public.catalogo_categorias (tipo, clasificacion, categoria, orden) values
  ('Egreso', 'Abastecimiento / Compras', 'Mercado', 10),
  ('Egreso', 'Abastecimiento / Compras', 'Supermercado', 20),
  ('Egreso', 'Abastecimiento / Compras', 'Tienda / Bodega', 30),
  ('Egreso', 'Abastecimiento / Compras', 'Carnicería / Frutería', 40),
  ('Egreso', 'Gasto Fijo', 'Servicios Básicos', 110),
  ('Egreso', 'Gasto Fijo', 'Internet / Telefonía', 120),
  ('Egreso', 'Gasto Fijo', 'Mantenimiento / Vivienda', 130),
  ('Egreso', 'Gasto Fijo', 'Suscripciones / Streaming', 140),
  ('Egreso', 'Gasto Fijo', 'Gimnasio / Deporte', 150),
  ('Egreso', 'Gasto Fijo', 'Seguros', 160),
  ('Egreso', 'Gasto Fijo', 'Educación', 170),
  ('Egreso', 'Gasto Fuerte', 'Equipamiento / Hogar', 210),
  ('Egreso', 'Gasto Fuerte', 'Salud / Emergencias', 220),
  ('Egreso', 'Gasto Fuerte', 'Viajes / Eventos', 230),
  ('Egreso', 'Gasto Fuerte', 'Ropa / Calzado', 240),
  ('Egreso', 'Gasto Hormiga', 'Snacks / Café', 310),
  ('Egreso', 'Gasto Hormiga', 'Pasajes / Taxi corto', 320),
  ('Egreso', 'Gasto Hormiga', 'Antojos / Delivery menor', 330),
  ('Egreso', 'Gasto Hormiga', 'Deporte / Cancha', 340),
  ('Egreso', 'Cuota Deuda', 'Préstamo Bancario', 410),
  ('Egreso', 'Cuota Deuda', 'Préstamo Familiar / Directo', 420),
  ('Egreso', 'Cuota Deuda', 'Tarjeta de Crédito', 430),
  ('Egreso', 'Cuota Deuda', 'Crédito Hipotecario', 440),
  ('Egreso', 'Cuota Deuda', 'Cuota de junta', 450),
  ('Ingreso', 'Ingreso Fijo', 'Sueldo / Planilla', 510),
  ('Ingreso', 'Ingreso Fijo', 'Honorarios / Recibo', 520),
  ('Ingreso', 'Ingreso Variable', 'Bono / Gratificación', 610),
  ('Ingreso', 'Ingreso Variable', 'Freelance / Extra', 620),
  ('Ingreso', 'Ingreso Variable', 'Alquiler', 630),
  ('Ingreso', 'Ingreso Variable', 'Reembolso / Otros', 640),
  ('Pozo', 'Entrada al pozo', 'Aporte de pareja / familiar', 710),
  ('Pozo', 'Entrada al pozo', 'Alquiler', 720),
  ('Pozo', 'Entrada al pozo', 'Cobro de junta', 730),
  ('Pozo', 'Entrada al pozo', 'Otros aportes', 740)
on conflict (tipo, clasificacion, categoria) do nothing;

-- ---------------------------------------------------------------------------
-- Funciones del Superadmin (ven y cambian datos de todos los usuarios)
-- ---------------------------------------------------------------------------

-- Cuántos registros usan una clasificación (o una categoría dentro de ella)
create or replace function public.catalogo_uso(p_tipo text, p_clasificacion text, p_categoria text default null)
returns integer language plpgsql stable security definer set search_path = public as $$
declare n integer := 0; m integer;
begin
  if not public.es_superadmin() then
    raise exception 'Solo el Superadmin puede consultar esto.';
  end if;
  select count(*) into m from public.transacciones
   where clasificacion = p_clasificacion and (p_categoria is null or categoria = p_categoria)
     and (p_tipo = 'Pozo' or tipo = p_tipo);
  n := n + m;
  select count(*) into m from public.conceptos_recurrentes
   where clasificacion = p_clasificacion and (p_categoria is null or categoria = p_categoria)
     and (p_tipo = 'Pozo' or tipo = p_tipo);
  n := n + m;
  select count(*) into m from public.deudas_cuotas
   where clasificacion = p_clasificacion and (p_categoria is null or categoria = p_categoria);
  n := n + m;
  select count(*) into m from public.prestamos
   where clasificacion = p_clasificacion and (p_categoria is null or categoria = p_categoria);
  n := n + m;
  if p_tipo = 'Egreso' then
    select count(*) into m from public.presupuestos
     where (p_categoria is null and nivel = 'Clasificación' and clave = p_clasificacion)
        or (p_categoria is not null and nivel = 'Categoría' and clave = p_categoria);
    n := n + m;
  end if;
  return n;
end;
$$;

-- Renombrar una clasificación (ej. "Gasto Fuerte" -> "Gasto Grande")
create or replace function public.catalogo_renombrar_clasificacion(p_tipo text, p_actual text, p_nuevo text)
returns void language plpgsql security definer set search_path = public as $$
declare v_nuevo text := trim(p_nuevo);
begin
  if not public.es_superadmin() then
    raise exception 'Solo el Superadmin puede cambiar el catálogo.';
  end if;
  if v_nuevo = '' then raise exception 'El nombre no puede quedar vacío.'; end if;
  if v_nuevo = p_actual then return; end if;
  if exists (select 1 from public.catalogo_categorias where tipo = p_tipo and clasificacion = v_nuevo) then
    raise exception 'Ya existe la clasificación "%".', v_nuevo;
  end if;
  update public.catalogo_categorias set clasificacion = v_nuevo where tipo = p_tipo and clasificacion = p_actual;
  update public.transacciones set clasificacion = v_nuevo
   where clasificacion = p_actual and (p_tipo = 'Pozo' or tipo = p_tipo);
  update public.conceptos_recurrentes set clasificacion = v_nuevo
   where clasificacion = p_actual and (p_tipo = 'Pozo' or tipo = p_tipo);
  update public.deudas_cuotas set clasificacion = v_nuevo where clasificacion = p_actual;
  update public.prestamos set clasificacion = v_nuevo where clasificacion = p_actual;
  if p_tipo = 'Egreso' then
    update public.presupuestos set clave = v_nuevo where nivel = 'Clasificación' and clave = p_actual;
  end if;
end;
$$;

-- Editar una categoría: cambiarle el nombre y/o moverla a otra clasificación
create or replace function public.catalogo_editar_categoria(
  p_tipo text, p_clasificacion text, p_categoria text, p_nueva_clasificacion text, p_nueva_categoria text)
returns void language plpgsql security definer set search_path = public as $$
declare v_clas text := trim(p_nueva_clasificacion); v_cat text := trim(p_nueva_categoria);
begin
  if not public.es_superadmin() then
    raise exception 'Solo el Superadmin puede cambiar el catálogo.';
  end if;
  if v_clas = '' or v_cat = '' then raise exception 'El nombre no puede quedar vacío.'; end if;
  if v_clas = p_clasificacion and v_cat = p_categoria then return; end if;
  if exists (select 1 from public.catalogo_categorias
             where tipo = p_tipo and clasificacion = v_clas and categoria = v_cat) then
    raise exception 'Ya existe la categoría "%" en "%".', v_cat, v_clas;
  end if;
  update public.catalogo_categorias set clasificacion = v_clas, categoria = v_cat
   where tipo = p_tipo and clasificacion = p_clasificacion and categoria = p_categoria;
  update public.transacciones set clasificacion = v_clas, categoria = v_cat
   where clasificacion = p_clasificacion and categoria = p_categoria and (p_tipo = 'Pozo' or tipo = p_tipo);
  update public.conceptos_recurrentes set clasificacion = v_clas, categoria = v_cat
   where clasificacion = p_clasificacion and categoria = p_categoria and (p_tipo = 'Pozo' or tipo = p_tipo);
  update public.deudas_cuotas set clasificacion = v_clas, categoria = v_cat
   where clasificacion = p_clasificacion and categoria = p_categoria;
  update public.prestamos set clasificacion = v_clas, categoria = v_cat
   where clasificacion = p_clasificacion and categoria = p_categoria;
  if p_tipo = 'Egreso' and v_cat <> p_categoria then
    update public.presupuestos set clave = v_cat where nivel = 'Categoría' and clave = p_categoria
      and not exists (select 1 from public.presupuestos p2
                      where p2.user_id = presupuestos.user_id and p2.nivel = 'Categoría' and p2.clave = v_cat);
  end if;
end;
$$;

revoke all on function public.catalogo_uso(text, text, text) from public, anon;
revoke all on function public.catalogo_renombrar_clasificacion(text, text, text) from public, anon;
revoke all on function public.catalogo_editar_categoria(text, text, text, text, text) from public, anon;
grant execute on function public.catalogo_uso(text, text, text) to authenticated;
grant execute on function public.catalogo_renombrar_clasificacion(text, text, text) to authenticated;
grant execute on function public.catalogo_editar_categoria(text, text, text, text, text) to authenticated;
grant select, insert, update, delete on public.catalogo_categorias to authenticated;

-- Tarjeta de crédito: parte del monto inicial ya facturada (16)
alter table public.cuentas add column if not exists saldo_facturado numeric(12,2)
  check (saldo_facturado is null or saldo_facturado >= 0);

-- Permisos para tablas futuras (15)
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;
grant usage, select on all sequences in schema public to authenticated;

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

-- =============================================================================
-- FinVault · 17 · Cuentas y tarjetas en dólares
-- cuentas.moneda: 'PEN' (soles, por defecto) o 'USD'.
-- transacciones.monto sigue en soles (reportes); si el movimiento toca una
-- cuenta en dólares se guarda además monto_cuenta (US$) y el tipo_cambio usado.
-- Correr en dev y en prod. Se puede correr más de una vez.
-- =============================================================================
alter table public.cuentas
  add column if not exists moneda text not null default 'PEN';
alter table public.cuentas drop constraint if exists cuentas_moneda_check;
alter table public.cuentas
  add constraint cuentas_moneda_check check (moneda in ('PEN', 'USD'));

alter table public.transacciones
  add column if not exists monto_cuenta numeric(12,2),
  add column if not exists tipo_cambio numeric(10,4);
alter table public.transacciones drop constraint if exists transacciones_monto_cuenta_check;
alter table public.transacciones
  add constraint transacciones_monto_cuenta_check check (monto_cuenta is null or monto_cuenta > 0);
alter table public.transacciones drop constraint if exists transacciones_tipo_cambio_check;
alter table public.transacciones
  add constraint transacciones_tipo_cambio_check check (tipo_cambio is null or tipo_cambio > 0);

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

-- =============================================================================
-- FinVault · 19 · Mi negocio (libro separado de las finanzas personales)
-- negocios: uno o más negocios por usuario.
-- negocio_movimientos: Venta, Cobro (pago recibido de una venta), Gasto
-- (operativo) e Inversión. Lo que falta cobrar de una venta = monto de la venta
-- menos sus cobros (venta_id). Nada de esto toca cuentas ni reportes personales.
-- Correr en dev y en prod. Se puede correr más de una vez.
-- =============================================================================
create table if not exists public.negocios (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nombre     text not null check (length(trim(nombre)) > 0),
  rubro      text not null default '',
  activo     boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists negocios_user_idx on public.negocios(user_id);

create table if not exists public.negocio_movimientos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  negocio_id  uuid not null references public.negocios(id) on delete cascade,
  tipo        text not null check (tipo in ('Venta', 'Cobro', 'Gasto', 'Inversión')),
  fecha       date not null default current_date,
  categoria   text not null default 'Otros',
  descripcion text not null default '',
  cliente     text not null default '',
  monto       numeric(12,2) not null check (monto > 0),
  medio_pago  text not null default '',
  venta_id    uuid references public.negocio_movimientos(id) on delete cascade,
  created_at  timestamptz not null default now(),
  constraint negocio_cobro_con_venta check ((tipo = 'Cobro') = (venta_id is not null))
);
create index if not exists negocio_mov_negocio_fecha_idx on public.negocio_movimientos(negocio_id, fecha);
create index if not exists negocio_mov_venta_idx on public.negocio_movimientos(venta_id);

alter table public.negocios enable row level security;
alter table public.negocio_movimientos enable row level security;

drop policy if exists negocios_propios on public.negocios;
create policy negocios_propios on public.negocios
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists negocio_mov_propios on public.negocio_movimientos;
create policy negocio_mov_propios on public.negocio_movimientos
  for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.negocios n where n.id = negocio_id and n.user_id = auth.uid())
  );

grant select, insert, update, delete on public.negocios, public.negocio_movimientos to authenticated;
grant all on public.negocios, public.negocio_movimientos to service_role;
revoke all on public.negocios, public.negocio_movimientos from anon;

notify pgrst, 'reload schema';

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

-- =============================================================================
-- FinVault · 21 · Cuentas y tarjetas del negocio
-- cuentas.negocio_id: la cuenta es del negocio (null = cuenta personal).
-- negocio_movimientos.cuenta_id / cuenta_destino_id: de qué cuenta sale o a cuál
--   entra el dinero. Puede ser del negocio o personal: si es personal, su saldo
--   se mueve, pero no cuenta en los reportes personales.
-- Nuevos tipos: Aporte (del dueño al negocio), Retiro (del negocio al dueño;
--   en lo personal se registra como Ingreso enlazado por transacciones.negocio_mov_id)
--   y Transferencia (entre cuentas, por ejemplo pagar la tarjeta del negocio).
-- Correr en dev y en prod, después del 19. Se puede correr más de una vez.
-- =============================================================================
alter table public.cuentas
  add column if not exists negocio_id uuid references public.negocios(id) on delete cascade;
create index if not exists cuentas_negocio_idx on public.cuentas(negocio_id);

alter table public.negocio_movimientos
  add column if not exists cuenta_id uuid references public.cuentas(id) on delete set null,
  add column if not exists cuenta_destino_id uuid references public.cuentas(id) on delete set null,
  add column if not exists monto_cuenta numeric(12,2),
  add column if not exists tipo_cambio numeric(10,4);

alter table public.negocio_movimientos drop constraint if exists negocio_movimientos_tipo_check;
alter table public.negocio_movimientos
  add constraint negocio_movimientos_tipo_check
  check (tipo in ('Venta', 'Cobro', 'Gasto', 'Inversión', 'Aporte', 'Retiro', 'Transferencia'));
alter table public.negocio_movimientos drop constraint if exists negocio_mov_monto_cuenta_check;
alter table public.negocio_movimientos
  add constraint negocio_mov_monto_cuenta_check check (monto_cuenta is null or monto_cuenta > 0);
alter table public.negocio_movimientos drop constraint if exists negocio_mov_tipo_cambio_check;
alter table public.negocio_movimientos
  add constraint negocio_mov_tipo_cambio_check check (tipo_cambio is null or tipo_cambio > 0);

-- Retiro del dueño: el ingreso personal queda enlazado (si se borra el retiro, se borra el ingreso)
alter table public.transacciones
  add column if not exists negocio_mov_id uuid references public.negocio_movimientos(id) on delete cascade;
create index if not exists transacciones_negocio_mov_idx on public.transacciones(negocio_mov_id);

notify pgrst, 'reload schema';
