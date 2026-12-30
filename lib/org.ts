// Governance structure: units, squads, positions (DGG 2027 chart).
import { supabase } from '@/lib/supabase/client'

export type UnitColor = 'purple' | 'deep' | 'gold' | 'lavender'
export type SquadStatus = 'active' | 'new' | 'planned'
export type Position =
  | 'ceo' | 'managing_director' | 'admin_desk' | 'ops_manager'
  | 'cohort_lead' | 'assistant_cohort_lead' | 'squad_leader' | 'member'

export interface OrgUnit {
  id: string
  name: string
  tagline: string | null
  color: UnitColor
  sort_order: number
}

export interface OrgSquad {
  id: string
  unit_id: string
  number: number
  name: string
  description: string | null
  status: SquadStatus
  manager_id: string | null
  leader_id: string | null
}

export interface OrgPosition {
  user_id: string
  position: Position
  level: number
  squad_id: string | null
  staff_number: string
  can_approve: boolean
  term_ends_on: string | null
  appointed_on: string
}

export interface OrgPerson {
  id: string
  name: string
  job_role: string | null
  avatar_url: string | null
}

export interface OrgData {
  units: OrgUnit[]
  squads: OrgSquad[]
  positions: OrgPosition[]
  people: Record<string, OrgPerson>
}

export const POSITIONS: Position[] = [
  'ceo', 'managing_director', 'admin_desk', 'ops_manager',
  'cohort_lead', 'assistant_cohort_lead', 'squad_leader', 'member',
]

export const POSITION_LABEL: Record<Position, string> = {
  ceo: 'CEO',
  managing_director: 'Managing Director',
  admin_desk: 'Administrative Desk',
  ops_manager: 'Operational Manager',
  cohort_lead: 'Cohort Lead',
  assistant_cohort_lead: 'Assistant Cohort Lead',
  squad_leader: 'Squad Leader',
  member: 'Member',
}

export const POSITION_LEVEL: Record<Position, number> = {
  ceo: 1,
  managing_director: 2,
  admin_desk: 2,
  ops_manager: 3,
  cohort_lead: 4,
  assistant_cohort_lead: 4,
  squad_leader: 5,
  member: 5,
}

/** Only Level 1–3 can be given approval rights. */
export const canHoldApproval = (p: Position) => POSITION_LEVEL[p] <= 3

export const LEVELS = [
  { level: 1, title: 'CEO', detail: 'Vision · strategy · final approvals' },
  { level: 2, title: 'Directorate & Administrative Desk', detail: 'Day-to-day running · policies · finance · approvals · appointments' },
  { level: 3, title: 'Operational Managers', detail: 'Weekly plans · squad and client meetings · screening · reports to Level 2' },
  { level: 4, title: 'Central Cohort Leadership', detail: 'Elected monthly · welfare, attendance and the members’ voice' },
  { level: 5, title: 'Squads', detail: '8 squads in four units · 3–5 members each, led by a Squad Leader' },
]

export const REPORTING_LINE = ['Member', 'Squad Leader', 'Operational Manager', 'Directorate & Admin Desk', 'CEO']

export const UNIT_STYLE: Record<UnitColor, { header: string; text: string; sub: string }> = {
  purple: { header: 'bg-brand-purple', text: 'text-white', sub: 'text-purple-100' },
  deep: { header: 'bg-[#3b1f5c]', text: 'text-white', sub: 'text-purple-200' },
  gold: { header: 'bg-brand-gold', text: 'text-brand-purple', sub: 'text-[#5c3d00]' },
  lavender: { header: 'bg-purple-100', text: 'text-brand-purple', sub: 'text-purple-700' },
}

export function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  return error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message || '')
}

/**
 * Loads the whole structure. Names come from the profile_directory view,
 * so admin accounts only ever appear as "Admin".
 * Returns null if the structure tables aren't set up yet.
 */
export async function loadOrg(): Promise<OrgData | null> {
  const [unitsRes, squadsRes, posRes] = await Promise.all([
    supabase.from('org_units').select('id, name, tagline, color, sort_order').order('sort_order'),
    supabase.from('org_squads').select('id, unit_id, number, name, description, status, manager_id, leader_id').order('number'),
    supabase.from('org_positions').select('user_id, position, level, squad_id, staff_number, can_approve, term_ends_on, appointed_on'),
  ])
  if (isMissingTable(unitsRes.error) || isMissingTable(squadsRes.error) || isMissingTable(posRes.error)) return null
  if (unitsRes.error || squadsRes.error || posRes.error) throw new Error('load failed')

  const positions = (posRes.data || []) as OrgPosition[]
  const squads = (squadsRes.data || []) as OrgSquad[]
  const ids = Array.from(new Set([
    ...positions.map(p => p.user_id),
    ...squads.flatMap(s => [s.manager_id, s.leader_id]).filter((x): x is string => !!x),
  ]))

  const people: Record<string, OrgPerson> = {}
  if (ids.length) {
    const { data } = await supabase.from('profile_directory').select('id, display_name, job_role, avatar_url').in('id', ids)
    for (const r of (data || []) as Array<{ id: string; display_name: string | null; job_role: string | null; avatar_url: string | null }>) {
      people[r.id] = { id: r.id, name: r.display_name || 'Staff member', job_role: r.job_role, avatar_url: r.avatar_url }
    }
  }

  return { units: (unitsRes.data || []) as OrgUnit[], squads, positions, people }
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || '?'
}

/** Only images we created (data:) or https can be shown. */
export function safeAvatar(src: string | null | undefined): string | null {
  if (!src) return null
  if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(src)) return src
  if (/^https:\/\//i.test(src)) return src
  return null
}
