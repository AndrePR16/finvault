-- ============================================================================
-- FinVault · Paso 10: Comprobantes privados
-- Antes: cualquier usuario con sesión podía ver, cambiar o borrar los
-- comprobantes (vouchers, boletas, garantías) de todos.
-- Ahora: cada archivo solo lo ve y maneja quien lo subió (también los antiguos,
-- porque Supabase guarda quién subió cada archivo). La app abre los archivos
-- con un enlace temporal de 5 minutos.
-- Correr en Supabase > SQL Editor (dev y producción). Se puede correr dos veces.
-- ============================================================================

-- El bucket queda privado
update storage.buckets set public = false where id = 'comprobantes';

-- Quitar las políticas abiertas anteriores
drop policy if exists "Acceso total comprobantes autenticados" on storage.objects;
drop policy if exists "Actualizar comprobantes autenticados"   on storage.objects;
drop policy if exists "Storage lectura autenticados"           on storage.objects;
drop policy if exists "Storage subida autenticados"            on storage.objects;
drop policy if exists "Subir comprobantes autenticados"        on storage.objects;
drop policy if exists "Ver comprobantes autenticados"          on storage.objects;
drop policy if exists "Borrar comprobantes autenticados"       on storage.objects;
drop policy if exists "Comprobantes: ver propios"              on storage.objects;
drop policy if exists "Comprobantes: subir en carpeta propia"  on storage.objects;
drop policy if exists "Comprobantes: cambiar propios"          on storage.objects;
drop policy if exists "Comprobantes: borrar propios"           on storage.objects;

-- Ver: solo lo que subió uno mismo
create policy "Comprobantes: ver propios" on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes' and owner_id = (select auth.uid())::text);

-- Subir: solo dentro de la carpeta con su propio id de usuario
create policy "Comprobantes: subir en carpeta propia" on storage.objects for insert to authenticated
  with check (bucket_id = 'comprobantes'
              and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Cambiar y borrar: solo lo propio
create policy "Comprobantes: cambiar propios" on storage.objects for update to authenticated
  using (bucket_id = 'comprobantes' and owner_id = (select auth.uid())::text)
  with check (bucket_id = 'comprobantes' and owner_id = (select auth.uid())::text);
create policy "Comprobantes: borrar propios" on storage.objects for delete to authenticated
  using (bucket_id = 'comprobantes' and owner_id = (select auth.uid())::text);

select 'Comprobantes privados: listo' as resultado;
