'use server'

import { createClient } from '@supabase/supabase-js'
import { requireAdmin } from '@/lib/supabase/require-admin'

export async function deleteWorker(workerId: string): Promise<{ success: boolean; error?: string }> {
  const auth = await requireAdmin()
  if (!auth.ok) return { success: false, error: auth.error }
  if (workerId === auth.user.id) return { success: false, error: 'You cannot delete your own account.' }

  // Only staff accounts can be deleted from here, never an admin account.
  const { data: target } = await auth.supabase
    .from('profiles')
    .select('role')
    .eq('id', workerId)
    .single()
  if (!target) return { success: false, error: 'User not found.' }
  if (target.role === 'admin') return { success: false, error: 'Admin accounts cannot be deleted here.' }

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!serviceKey) return { success: false, error: 'Server is missing its service configuration.' }

  // Use service role key to delete the auth user (this also cascades to profiles via RLS/trigger)
  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    serviceKey,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )

  const { error } = await supabaseAdmin.auth.admin.deleteUser(workerId)
  if (error) {
    console.error('deleteWorker failed:', error.message)
    return { success: false, error: 'Could not delete this user. Please try again.' }
  }

  return { success: true }
}
