import { createClient } from '@/lib/supabase/server'

/**
 * Server-side guard for server actions and admin-only server code.
 * Server actions are public POST endpoints, so every admin action must call this
 * itself; hiding the button in the UI is not enough.
 */
export async function requireAdmin() {
  const supabase = await createClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return { ok: false as const, error: 'Not authenticated.' }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, approval_status')
    .eq('id', user.id)
    .single()

  const blocked = profile?.approval_status === 'pending' || profile?.approval_status === 'rejected'
  if (profile?.role !== 'admin' || blocked) {
    return { ok: false as const, error: 'Not authorized.' }
  }
  return { ok: true as const, supabase, user }
}
