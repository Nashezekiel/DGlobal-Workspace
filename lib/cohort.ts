// Cohort Leadership: attendance, welfare, members' voice, elections, announcements
import { supabase } from '@/lib/supabase/client'

export type AttendanceStatus = 'present' | 'late' | 'remote' | 'leave' | 'sick' | 'absent'

export const ATTENDANCE_LABEL: Record<AttendanceStatus, string> = {
  present: 'In office',
  late: 'Late',
  remote: 'Remote',
  leave: 'On leave',
  sick: 'Sick',
  absent: 'Absent',
}

export const ATTENDANCE_STYLE: Record<AttendanceStatus, string> = {
  present: 'bg-green-100 text-green-800',
  late: 'bg-yellow-100 text-yellow-800',
  remote: 'bg-purple-100 text-brand-purple',
  leave: 'bg-blue-100 text-blue-800',
  sick: 'bg-orange-100 text-orange-800',
  absent: 'bg-red-100 text-red-700',
}

export const MOODS = [
  { value: 1, emoji: '😞', label: 'Very low' },
  { value: 2, emoji: '😕', label: 'Low' },
  { value: 3, emoji: '😐', label: 'Okay' },
  { value: 4, emoji: '🙂', label: 'Good' },
  { value: 5, emoji: '😄', label: 'Great' },
]

export const VOICE_CATEGORIES = [
  { id: 'idea', label: 'Idea', style: 'bg-purple-100 text-brand-purple' },
  { id: 'concern', label: 'Concern', style: 'bg-orange-100 text-orange-800' },
  { id: 'praise', label: 'Praise', style: 'bg-green-100 text-green-800' },
  { id: 'question', label: 'Question', style: 'bg-blue-100 text-blue-800' },
] as const

export type VoiceCategory = (typeof VOICE_CATEGORIES)[number]['id']

export const VOICE_STATUS_LABEL = { open: 'Open', in_review: 'Being looked at', responded: 'Responded', closed: 'Closed' } as const

export function todayLagos(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function prettyDay(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`))
}

export function monthLabel(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso.slice(0, 7)}-01T12:00:00Z`))
}

export function rpcError(error: { message?: string } | null, fallback: string): string | null {
  if (!error) return null
  const msg = error.message || ''
  // Our own friendly messages from the database
  if (/^(Please|Pick|You |Your |Only |Close |Unknown|Permissions)/.test(msg)) return msg
  return fallback
}

export async function fetchStaffList(): Promise<Array<{ id: string; name: string }>> {
  const { data } = await supabase.from('profile_directory').select('id, display_name, role').neq('role', 'admin').order('display_name')
  return ((data || []) as Array<{ id: string; display_name: string | null }>).map(r => ({ id: r.id, name: r.display_name || 'Staff member' }))
}
