-- ============================================================================
-- Profile photos in file storage (bucket "avatars") instead of inside the
-- profiles row. New uploads are saved as files and profiles.avatar_url holds
-- the file's link. Existing photos are left exactly as they are; they move
-- over the next time each person changes their photo.
--
--   * public read (photos are shown across the app)
--   * each person can only write inside their own folder: <user id>/...
--   * Admin can manage any photo
--   * 2 MB limit, PNG / JPEG / WEBP only
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy avatars_select on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars');

create policy avatars_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.dgg_is_admin())
  );

create policy avatars_update on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.dgg_is_admin()))
  with check (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.dgg_is_admin()));

create policy avatars_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.dgg_is_admin()));
