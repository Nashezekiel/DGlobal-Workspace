-- ============================================================================
-- Rollback for 20261230100000_private_assets.sql
-- Removes the access rules. The bucket and its file are kept on purpose;
-- delete them from the Supabase dashboard (Storage) if you want them gone.
-- ============================================================================

begin;

drop policy if exists private_assets_select on storage.objects;
drop policy if exists private_assets_admin_insert on storage.objects;
drop policy if exists private_assets_admin_update on storage.objects;
drop policy if exists private_assets_admin_delete on storage.objects;

commit;
