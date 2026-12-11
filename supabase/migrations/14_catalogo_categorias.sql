-- ============================================================================
-- FinVault · Paso 14: Catálogo de categorías editable por el Superadmin
-- Correr en Supabase > SQL Editor (dev y producción). Se puede correr dos veces.
-- Las clasificaciones y categorías de ingresos y egresos ya no viven solo en el
-- código: se leen de esta tabla. Todos los usuarios la leen; solo el Superadmin
-- agrega, renombra, oculta o borra. Si la tabla no existe o está vacía, la app
-- sigue usando la lista que trae el código.
-- Al renombrar, los movimientos, pagos recurrentes, deudas, préstamos y
-- presupuestos de TODOS los usuarios pasan al nombre nuevo.
-- Una categoría con movimientos no se borra: se oculta (deja de salir en las
-- listas, pero el historial la conserva).
-- ============================================================================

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

notify pgrst, 'reload schema';

select 'Catálogo de categorías: listo' as resultado;
