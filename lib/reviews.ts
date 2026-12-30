// Approval chain: Member -> Squad Leader -> Operational Manager -> Admin / Approver
import { supabase } from '@/lib/supabase/client'

export type ReviewStage = 'squad_leader' | 'manager' | 'admin'
export type ReviewRole = 'leader' | 'manager' | 'approver' | 'admin'
export type ReviewAction = 'pass' | 'return' | 'approve'

export interface QueueItem {
  task_id: string
  title: string
  description: string | null
  priority: 'low' | 'medium' | 'high'
  due_date: string | null
  worker_id: string | null
  worker_name: string | null
  stage: ReviewStage
  my_role: ReviewRole
  submission_id: string | null
  content: string | null
  submitted_at: string | null
  squad_name: string | null
}

export interface TrailEntry {
  stage: ReviewStage
  decision: 'passed' | 'returned' | 'approved'
  note: string | null
  created_at: string
  reviewer_name: string
}

export const STAGE_LABEL: Record<ReviewStage, string> = {
  squad_leader: 'With Squad Leader',
  manager: 'With Operational Manager',
  admin: 'Ready for final approval',
}

export const STAGE_STYLE: Record<ReviewStage, string> = {
  squad_leader: 'bg-purple-100 text-brand-purple',
  manager: 'bg-yellow-100 text-yellow-800',
  admin: 'bg-green-100 text-green-700',
}

export const DECISION_LABEL: Record<TrailEntry['decision'], string> = {
  passed: 'Passed up',
  returned: 'Sent back',
  approved: 'Approved',
}

const STAGE_WHO: Record<ReviewStage, string> = {
  squad_leader: 'Squad Leader',
  manager: 'Operational Manager',
  admin: 'Final',
}

export const stageWho = (s: ReviewStage) => STAGE_WHO[s]

export const canApprove = (role: ReviewRole) => role === 'admin' || role === 'approver'

export function wordCount(s: string) {
  return s.split(/\s+/).filter(Boolean).length
}

export async function fetchTrail(taskId: string): Promise<TrailEntry[]> {
  const { data, error } = await supabase.rpc('dgg_review_trail', { p_task: taskId })
  if (error) return []
  return ((data || []) as TrailEntry[]).sort((a, b) => a.created_at.localeCompare(b.created_at))
}

/** Returns an error message, or null when it worked. */
export async function reviewTask(taskId: string, action: ReviewAction, note: string | null): Promise<string | null> {
  const { error } = await supabase.rpc('dgg_review_task', { p_task: taskId, p_action: action, p_note: note })
  if (!error) return null
  const msg = error.message || ''
  if (/at least 5 words|what needs fixing|cannot review|Only Admin|Use Approve/i.test(msg)) return msg
  return 'That did not save. Please refresh and try again.'
}
