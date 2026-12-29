'use server'

import { revalidatePath } from 'next/cache'
import { requireAdmin } from '@/lib/supabase/require-admin'

async function setApprovalStatus(userId: string, status: 'approved' | 'rejected') {
  const auth = await requireAdmin()
  if (!auth.ok) throw new Error(auth.error)
  if (typeof userId !== 'string' || !/^[0-9a-f-]{36}$/i.test(userId)) throw new Error('Invalid user.')

  const { error } = await auth.supabase
    .from('profiles')
    .update({ approval_status: status })
    .eq('id', userId)
    .eq('approval_status', 'pending') // only act on people still waiting
    .neq('role', 'admin')
  if (error) throw new Error('Could not update this account. Please try again.')

  revalidatePath('/admin/user-approvals')
  revalidatePath('/admin', 'layout')
}

export async function approveUser(userId: string) {
  await setApprovalStatus(userId, 'approved')
}

export async function rejectUser(userId: string) {
  await setApprovalStatus(userId, 'rejected')
}
