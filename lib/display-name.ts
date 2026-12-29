/**
 * The admin account's real name and email are private. Anywhere a person is shown,
 * an admin appears only as "Admin".
 */
export function displayName(
  profile: { full_name?: string | null; role?: string | null } | null | undefined,
  fallback = 'Unknown'
): string {
  if (!profile) return fallback
  if (profile.role === 'admin') return 'Admin'
  return profile.full_name?.trim() || fallback
}
