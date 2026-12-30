-- ============================================================================
-- Rollback for 20261230060000_avatar_storage.sql
-- Removes the upload rules. The "avatars" bucket and any photos in it are
-- kept on purpose, because profiles.avatar_url may point at them; delete the
-- bucket from the Supabase dashboard only after those links are changed.
-- ============================================================================

begin;

drop policy if exists avatars_select on storage.objects;
drop policy if exists avatars_insert on storage.objects;
drop policy if exists avatars_update on storage.objects;
drop policy if exists avatars_delete on storage.objects;

commit;
