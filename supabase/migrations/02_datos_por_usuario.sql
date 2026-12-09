-- ============================================================================
-- FinVault · Paso 2: cada usuario ve solo sus propios datos
-- Correr en Supabase > SQL Editor, después del paso 1. Se puede correr dos veces.
--
-- Hoy las reglas dejan que cualquier usuario con rol 'Usuario' vea TODOS los
-- movimientos, recurrentes, deudas y garantías. Este script:
--   1. agrega una columna user_id (dueño) a esas 4 tablas,
--   2. asigna el dueño a los registros que ya existen,
--   3. cambia las reglas para que cada usuario vea solo lo suyo.
-- ============================================================================

-- 1) Columna de dueño (los registros nuevos la llenan solos con auth.uid()) --
alter table public.transacciones        add column if not exists user_id uuid default auth.uid() references auth.users(id) on delete set null;
alter table public.conceptos_recurrentes add column if not exists user_id uuid default auth.uid() references auth.users(id) on delete set null;
alter table public.deudas_cuotas        add column if not exists user_id uuid default auth.uid() references auth.users(id) on delete set null;
alter table public.garantias            add column if not exists user_id uuid default auth.uid() references auth.users(id) on delete set null;

-- Por si la columna ya existía sin valor por defecto.
alter table public.transacciones        alter column user_id set default auth.uid();
alter table public.conceptos_recurrentes alter column user_id set default auth.uid();
alter table public.deudas_cuotas        alter column user_id set default auth.uid();
alter table public.garantias            alter column user_id set default auth.uid();

create index if not exists transacciones_user_idx on public.transacciones(user_id);

-- 2) Asignar dueño a lo que ya existe ----------------------------------------
-- Movimientos y recurrentes guardan el nombre del responsable: se cruza con perfiles.
update public.transacciones t
set user_id = p.user_id
from public.perfiles p
where t.user_id is null
  and trim(p.primer_nombre || ' ' || coalesce(p.apellido, '')) = t.responsable;

update public.conceptos_recurrentes r
set user_id = p.user_id
from public.perfiles p
where r.user_id is null
  and trim(p.primer_nombre || ' ' || coalesce(p.apellido, '')) = r.responsable;

-- Deudas: se toma el dueño de las cuotas ya pagadas (movimientos con deuda_id).
update public.deudas_cuotas d
set user_id = x.user_id
from (
  select deuda_id, min(user_id::text)::uuid as user_id
  from public.transacciones
  where deuda_id is not null and user_id is not null
  group by deuda_id
  having count(distinct user_id) = 1
) x
where d.user_id is null and d.id = x.deuda_id;

-- Lo que siga sin dueño (garantías, deudas sin pagos): si en la app hay un
-- solo usuario operativo, se le asigna a él. Si hay varios, queda sin dueño
-- y se revisa con la consulta del final.
do $$
declare unico uuid;
begin
  select min(user_id::text)::uuid into unico
  from public.perfiles where rol = 'Usuario'
  having count(*) = 1;

  if unico is not null then
    update public.transacciones        set user_id = unico where user_id is null;
    update public.conceptos_recurrentes set user_id = unico where user_id is null;
    update public.deudas_cuotas        set user_id = unico where user_id is null;
    update public.garantias            set user_id = unico where user_id is null;
  end if;
end $$;

-- 3) Reglas: cada usuario operativo ve solo lo suyo --------------------------
drop policy if exists "Solo operativos ven transacciones" on public.transacciones;
drop policy if exists "Solo operativos ven recurrentes"   on public.conceptos_recurrentes;
drop policy if exists "Solo operativos ven deudas"        on public.deudas_cuotas;
drop policy if exists "Solo operativos ven garantias"     on public.garantias;
drop policy if exists "Propios transacciones" on public.transacciones;
drop policy if exists "Propios recurrentes"   on public.conceptos_recurrentes;
drop policy if exists "Propios deudas"        on public.deudas_cuotas;
drop policy if exists "Propios garantias"     on public.garantias;

create policy "Propios transacciones" on public.transacciones for all to authenticated
  using (user_id = auth.uid() and exists (select 1 from public.perfiles p where p.user_id = auth.uid() and p.rol = 'Usuario'))
  with check (user_id = auth.uid() and exists (select 1 from public.perfiles p where p.user_id = auth.uid() and p.rol = 'Usuario'));

create policy "Propios recurrentes" on public.conceptos_recurrentes for all to authenticated
  using (user_id = auth.uid() and exists (select 1 from public.perfiles p where p.user_id = auth.uid() and p.rol = 'Usuario'))
  with check (user_id = auth.uid() and exists (select 1 from public.perfiles p where p.user_id = auth.uid() and p.rol = 'Usuario'));

create policy "Propios deudas" on public.deudas_cuotas for all to authenticated
  using (user_id = auth.uid() and exists (select 1 from public.perfiles p where p.user_id = auth.uid() and p.rol = 'Usuario'))
  with check (user_id = auth.uid() and exists (select 1 from public.perfiles p where p.user_id = auth.uid() and p.rol = 'Usuario'));

create policy "Propios garantias" on public.garantias for all to authenticated
  using (user_id = auth.uid() and exists (select 1 from public.perfiles p where p.user_id = auth.uid() and p.rol = 'Usuario'))
  with check (user_id = auth.uid() and exists (select 1 from public.perfiles p where p.user_id = auth.uid() and p.rol = 'Usuario'));

-- 4) Revisión: registros por dueño. Los "sin dueño" no los verá nadie --------
select 'transacciones' as tabla, coalesce(p.primer_nombre || ' ' || coalesce(p.apellido,''), 'SIN DUEÑO') as dueno, count(*)
  from public.transacciones t left join public.perfiles p on p.user_id = t.user_id group by 2
union all
select 'recurrentes', coalesce(p.primer_nombre || ' ' || coalesce(p.apellido,''), 'SIN DUEÑO'), count(*)
  from public.conceptos_recurrentes t left join public.perfiles p on p.user_id = t.user_id group by 2
union all
select 'deudas', coalesce(p.primer_nombre || ' ' || coalesce(p.apellido,''), 'SIN DUEÑO'), count(*)
  from public.deudas_cuotas t left join public.perfiles p on p.user_id = t.user_id group by 2
union all
select 'garantias', coalesce(p.primer_nombre || ' ' || coalesce(p.apellido,''), 'SIN DUEÑO'), count(*)
  from public.garantias t left join public.perfiles p on p.user_id = t.user_id group by 2
order by 1, 2;
