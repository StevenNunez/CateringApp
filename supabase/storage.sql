-- =====================================================================
-- CateringApp · imágenes de productos (Supabase Storage)
-- Pegar en SQL Editor → Run, DESPUÉS de schema.sql.
-- Bucket público para leer; solo un admin sube, cambia o borra.
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "imagenes: admin sube" on storage.objects;
create policy "imagenes: admin sube" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and public.is_admin());
drop policy if exists "imagenes: admin cambia" on storage.objects;
create policy "imagenes: admin cambia" on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and public.is_admin());
drop policy if exists "imagenes: admin borra" on storage.objects;
create policy "imagenes: admin borra" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and public.is_admin());
