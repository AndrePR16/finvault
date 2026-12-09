-- ============================================================================
-- FinVault · Paso 1: Tarjetas y cuentas
-- Correr en Supabase > SQL Editor, de una sola vez. Se puede correr dos veces
-- sin duplicar nada.
-- ============================================================================

-- 1) Tabla de cuentas / tarjetas -------------------------------------------
create table if not exists public.cuentas (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid default auth.uid() references auth.users(id) on delete set null,
  nombre          text not null,
  tipo            text not null check (tipo in ('Crédito', 'Débito', 'Billetera', 'Efectivo')),
  banco           text default '',
  color           text default '#10B981',
  saldo_inicial   numeric(12,2) not null default 0,  -- débito/billetera/efectivo: saldo; crédito: deuda usada inicial
  limite_credito  numeric(12,2),
  dia_corte       smallint check (dia_corte between 1 and 31),
  dia_pago        smallint check (dia_pago between 1 and 31),
  activa          boolean not null default true,
  created_at      timestamptz not null default now()
);

alter table public.cuentas enable row level security;

-- Cada usuario ve y edita solo sus propias cuentas.
drop policy if exists "cuentas_autenticados" on public.cuentas;
drop policy if exists "cuentas_propias" on public.cuentas;
create policy "cuentas_propias" on public.cuentas
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- 2) Movimientos: cuenta usada y cuenta destino (transferencias) -----------
alter table public.transacciones
  add column if not exists cuenta_id uuid references public.cuentas(id) on delete set null,
  add column if not exists cuenta_destino_id uuid references public.cuentas(id) on delete set null;

create index if not exists transacciones_cuenta_idx on public.transacciones(cuenta_id);
create index if not exists transacciones_cuenta_destino_idx on public.transacciones(cuenta_destino_id);

-- 3) Permitir el tipo 'Transferencia' (pago de tarjeta) ----------------------
-- Si "tipo" tiene una regla CHECK que solo acepta Ingreso/Egreso, se reemplaza.
do $$
declare r record;
begin
  for r in
    select conname from pg_constraint
    where conrelid = 'public.transacciones'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%tipo%'
  loop
    execute format('alter table public.transacciones drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.transacciones
  add constraint transacciones_tipo_check
  check (tipo in ('Ingreso', 'Egreso', 'Transferencia'));

-- 4) Migrar los medios de pago que ya usaste ---------------------------------
-- Crea una cuenta por cada (usuario, medio de pago) y vincula ahí los
-- movimientos antiguos. El dueño de cada movimiento se toma de
-- transacciones.user_id si esa columna existe; si no, del nombre del
-- responsable comparado con perfiles (primer_nombre + apellido).
do $$
begin
  drop table if exists _fv_owner;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'transacciones' and column_name = 'user_id') then
    create temp table _fv_owner as
      select t.id as tx_id, t.user_id as owner from public.transacciones t where t.user_id is not null;
  else
    create temp table _fv_owner as
      select t.id as tx_id, p.user_id as owner
      from public.transacciones t
      join public.perfiles p on trim(p.primer_nombre || ' ' || coalesce(p.apellido, '')) = t.responsable
      where p.user_id is not null;
  end if;

  insert into public.cuentas (user_id, nombre, tipo, banco)
  select distinct o.owner, t.medio_pago,
    case
      when t.medio_pago ilike 'efectivo%'                                       then 'Efectivo'
      when t.medio_pago ilike 'yape%' or t.medio_pago ilike 'plin%'              then 'Billetera'
      when t.medio_pago ilike '%crédito%' or t.medio_pago ilike '%credito%'
        or t.medio_pago ilike 'cmr%' or t.medio_pago ilike 'tarjeta io%'         then 'Crédito'
      else 'Débito'
    end,
    coalesce(substring(t.medio_pago from '\((.*)\)'), '')
  from public.transacciones t
  join _fv_owner o on o.tx_id = t.id
  where coalesce(trim(t.medio_pago), '') <> ''
    and not exists (select 1 from public.cuentas c where c.user_id = o.owner and c.nombre = t.medio_pago);

  update public.transacciones t
  set cuenta_id = c.id
  from _fv_owner o, public.cuentas c
  where o.tx_id = t.id
    and t.cuenta_id is null
    and c.user_id = o.owner
    and c.nombre = t.medio_pago;

  drop table _fv_owner;
end $$;

-- 5) Revisión: cuántos movimientos quedaron por cuenta y usuario --------------
select c.user_id, c.nombre, c.tipo, count(t.id) as movimientos
from public.cuentas c
left join public.transacciones t on t.cuenta_id = c.id
group by c.user_id, c.nombre, c.tipo
order by c.user_id, movimientos desc;

-- 6) Revisión de seguridad: reglas que protegen tus otras tablas -------------
-- Si en transacciones no aparece una regla con user_id = auth.uid() (o
-- similar), otros usuarios de la app podrían ver tus movimientos.
-- Copia este resultado al chat para revisarlo.
select tablename, policyname, cmd, qual
from pg_policies
where schemaname = 'public'
  and tablename in ('transacciones', 'conceptos_recurrentes', 'deudas_cuotas', 'garantias', 'cuentas')
order by tablename;
