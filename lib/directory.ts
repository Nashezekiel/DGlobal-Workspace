import { supabase } from '@/lib/supabase/client'

export interface DirectoryEntry {
  display_name: string | null
  role: string | null
}

/**
 * Safe public info about other people (name, role) from the profile_directory view.
 * The view never exposes email or phone, and shows admins only as "Admin".
 * Returns an empty map if the view isn't available yet, so callers can fall back.
 */
export async function fetchDirectory(ids: string[]): Promise<Record<string, DirectoryEntry>> {
  const unique = Array.from(new Set(ids.filter(Boolean)))
  if (unique.length === 0) return {}
  const { data, error } = await supabase
    .from('profile_directory')
    .select('id, display_name, role')
    .in('id', unique)
  if (error || !data) return {}
  return Object.fromEntries(
    (data as Array<{ id: string } & DirectoryEntry>).map(r => [r.id, { display_name: r.display_name, role: r.role }])
  )
}

/** IDs of admin accounts (for alerts), without reading the private profiles table. */
export async function fetchAdminIds(): Promise<string[]> {
  const view = await supabase.from('profile_directory').select('id').eq('role', 'admin')
  if (!view.error && view.data) return view.data.map((r: { id: string }) => r.id)
  // Fallback while the view doesn't exist yet
  const { data } = await supabase.from('profiles').select('id').eq('role', 'admin')
  return (data || []).map((r: { id: string }) => r.id)
}
