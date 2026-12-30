// Shared types and helpers for the Calls section.

export interface CallSettings {
  id: number
  enabled: boolean
  provider_connected: boolean
  provider_name: string
  main_number: string | null
  updated_at: string
}

export interface CallDepartment {
  id: string
  name: string
  ivr_digit: number | null
  lead_id: string | null
  handles_bookings?: boolean
  created_at: string
}

export interface CallMember {
  department_id: string
  user_id: string
  created_at: string
}

export type AccessRequestStatus = 'pending' | 'approved' | 'declined'

export interface CallAccessRequest {
  id: string
  user_id: string
  department_id: string
  reason: string | null
  status: AccessRequestStatus
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
}

export type CallDirection = 'inbound' | 'outbound'
export type CallStatus = 'answered' | 'missed' | 'no_answer' | 'busy' | 'voicemail'

export interface CallLog {
  id: string
  department_id: string
  direction: CallDirection
  phone_number: string
  contact_name: string | null
  status: CallStatus
  started_at: string
  duration_seconds: number | null
  handled_by: string | null
  outcome: string | null
  notes: string | null
  source: 'manual' | 'provider'
  provider_call_id: string | null
  callback_task_id: string | null
  created_by: string | null
  created_at: string
}

export const CALL_STATUSES: CallStatus[] = ['answered', 'missed', 'no_answer', 'busy', 'voicemail']

export const CALL_STATUS_LABEL: Record<CallStatus, string> = {
  answered: 'Answered',
  missed: 'Missed',
  no_answer: 'No answer',
  busy: 'Busy',
  voicemail: 'Voicemail',
}

export const CALL_STATUS_STYLE: Record<CallStatus, string> = {
  answered: 'bg-green-100 text-green-700',
  missed: 'bg-red-100 text-red-700',
  no_answer: 'bg-orange-100 text-orange-700',
  busy: 'bg-yellow-100 text-yellow-800',
  voicemail: 'bg-purple-100 text-purple-700',
}

export const CALL_OUTCOMES = [
  'Resolved',
  'Follow-up needed',
  'Information given',
  'Transferred',
  'Left message',
  'Wrong number',
]

/** Keep only digits and a leading +. */
export function cleanPhone(value: string): string {
  const trimmed = value.trim()
  const plus = trimmed.startsWith('+')
  const digits = trimmed.replace(/\D/g, '')
  return (plus ? '+' : '') + digits
}

/** Nigerian numbers to +234 format (0803… → +234803…); others left as typed. */
export function normalizePhone(value: string): string {
  const clean = cleanPhone(value)
  if (/^0\d{10}$/.test(clean)) return '+234' + clean.slice(1)
  if (/^234\d{10}$/.test(clean)) return '+' + clean
  return clean
}

export function isValidPhone(value: string): boolean {
  return /^\+?\d{3,15}$/.test(cleanPhone(value))
}

/** A tel: link the phone's dialler can open. Only digits, + * # are kept. */
export function telHref(value: string): string {
  return 'tel:' + value.replace(/[^\d+*#]/g, '')
}

export function formatDuration(seconds: number | null): string {
  if (seconds == null) return ''
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  if (m === 0) return `${s}s`
  return s === 0 ? `${m} min` : `${m} min ${s}s`
}

const LAGOS = 'Africa/Lagos'

export function formatCallTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: LAGOS,
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso))
}

/** Start of today in Lagos, as an ISO string (for "today" counts). */
export function startOfTodayLagos(): string {
  const now = new Date()
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: LAGOS, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  // Lagos is UTC+1 all year (no daylight saving)
  return new Date(`${parts}T00:00:00+01:00`).toISOString()
}

/** Department label with its IVR key, e.g. "1 · Programmes". */
export function departmentLabel(d: Pick<CallDepartment, 'name' | 'ivr_digit'>): string {
  return d.ivr_digit == null ? d.name : `${d.ivr_digit} · ${d.name}`
}
