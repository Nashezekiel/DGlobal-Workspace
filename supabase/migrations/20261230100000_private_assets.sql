-- ============================================================================
-- Private storage for brand files that must not be public (the authorised
-- signature used on staff ID cards). Only signed-in, approved staff can read;
-- only Admin can add, change or remove files. The signature itself is uploaded
-- separately (it is never stored in the public code repository).
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('private-assets', 'private-assets', false, 1048576, array['image/png'])
on conflict (id) do nothing;

create policy private_assets_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'private-assets'
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.approval_status = 'approved')
  );

create policy private_assets_admin_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'private-assets' and public.dgg_is_admin());

create policy private_assets_admin_update on storage.objects
  for update to authenticated
  using (bucket_id = 'private-assets' and public.dgg_is_admin())
  with check (bucket_id = 'private-assets' and public.dgg_is_admin());

create policy private_assets_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'private-assets' and public.dgg_is_admin());
