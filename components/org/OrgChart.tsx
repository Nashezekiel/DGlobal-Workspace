'use client'

import { useMemo, useState } from 'react'
import { ArrowRight, Crown, ShieldCheck, UserCog } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  LEVELS, POSITION_LABEL, REPORTING_LINE, UNIT_STYLE, initials, safeAvatar,
  type OrgData, type OrgPosition, type OrgSquad,
} from '@/lib/org'
import { StaffIdCard } from './StaffIdCard'

function Avatar({ name, src, size = 'sm' }: { name: string; src: string | null; size?: 'sm' | 'md' }) {
  const s = size === 'sm' ? 'h-7 w-7 text-[10px]' : 'h-9 w-9 text-xs'
  const safe = safeAvatar(src)
  return (
    <span className={`inline-flex ${s} shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-purple-100 font-bold text-brand-purple`}>
      {safe ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={safe} alt="" className="h-full w-full object-cover" />
      ) : initials(name)}
    </span>
  )
}

export function OrgChart({ data, currentUserId, isAdmin }: { data: OrgData; currentUserId: string | null; isAdmin: boolean }) {
  const [openId, setOpenId] = useState<string | null>(null)
  const posById = useMemo(() => Object.fromEntries(data.positions.map(p => [p.user_id, p])), [data.positions])
  const squadById = useMemo(() => Object.fromEntries(data.squads.map(s => [s.id, s])), [data.squads])
  const unitById = useMemo(() => Object.fromEntries(data.units.map(u => [u.id, u])), [data.units])
  const name = (id: string) => data.people[id]?.name || 'Staff member'

  const atLevel = (level: number) => data.positions.filter(p => p.level === level)
  const cohort = data.positions.filter(p => p.position === 'cohort_lead' || p.position === 'assistant_cohort_lead')
    .sort((a, b) => (a.position === 'cohort_lead' ? -1 : 1) - (b.position === 'cohort_lead' ? -1 : 1))

  const managedBy = (userId: string) => data.squads.filter(s => s.manager_id === userId).map(s => s.number)

  const personChip = (p: OrgPosition, tone: 'light' | 'dark' = 'light', note?: string) => {
    const me = p.user_id === currentUserId
    return (
      <button
        key={p.user_id}
        type="button"
        onClick={() => setOpenId(p.user_id)}
        className={`inline-flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-sm transition-colors ${
          tone === 'dark' ? 'bg-white/15 text-white hover:bg-white/25' : 'bg-white text-gray-800 shadow-sm hover:bg-purple-50'
        } ${me ? 'ring-2 ring-brand-gold' : ''}`}
      >
        <Avatar name={name(p.user_id)} src={data.people[p.user_id]?.avatar_url ?? null} />
        <span className="font-medium">{name(p.user_id)}{me ? ' (you)' : ''}</span>
        {note && <span className={`text-xs ${tone === 'dark' ? 'text-white/70' : 'text-gray-500'}`}>{note}</span>}
        {p.can_approve && <ShieldCheck className="h-3.5 w-3.5 text-brand-gold" aria-label="Can approve work" />}
      </button>
    )
  }

  const levelPill = (level: number) => (
    <span className="hidden w-20 shrink-0 rounded-full border border-purple-100 bg-purple-50 py-1 text-center text-[11px] font-bold uppercase tracking-widest text-brand-purple md:inline-block">
      Level {level}
    </span>
  )

  const squadCard = (squad: OrgSquad) => {
    const members = data.positions.filter(p => p.squad_id === squad.id && p.user_id !== squad.leader_id && p.position !== 'ops_manager')
    const leader = squad.leader_id ? posById[squad.leader_id] : null
    const statusStyle = squad.status === 'new'
      ? 'border-brand-gold bg-yellow-50'
      : squad.status === 'planned' ? 'border-dashed border-purple-300 bg-white' : 'border-gray-200 bg-white'
    const mine = currentUserId && (squad.leader_id === currentUserId || squad.manager_id === currentUserId || members.some(m => m.user_id === currentUserId))
    return (
      <div key={squad.id} className={`space-y-2 rounded-xl border p-3 ${statusStyle} ${mine ? 'ring-2 ring-brand-gold' : ''}`}>
        <div className="flex items-start gap-2">
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
            squad.status === 'new' ? 'bg-brand-gold text-brand-purple' : squad.status === 'planned' ? 'bg-purple-100 text-brand-purple' : 'bg-brand-purple text-white'
          }`}>{squad.number}</span>
          <div className="min-w-0">
            <p className="font-semibold leading-tight text-gray-900">{squad.name}</p>
            <p className="text-xs text-gray-500">
              {squad.status === 'new' && <span className="font-semibold text-yellow-700">New · </span>}
              {squad.status === 'planned' && <span className="font-semibold text-purple-700">Planned · </span>}
              {squad.description}
            </p>
          </div>
        </div>
        <div className="space-y-1.5 text-xs">
          <div className="flex items-center gap-1.5 text-gray-600">
            <UserCog className="h-3.5 w-3.5 text-brand-purple" />
            <span className="font-medium">Manager:</span>
            {squad.manager_id && posById[squad.manager_id]
              ? <button type="button" className="truncate font-medium text-brand-purple hover:underline" onClick={() => setOpenId(squad.manager_id)}>{name(squad.manager_id)}</button>
              : <span className="text-gray-400">Not set</span>}
          </div>
          <div className="flex items-center gap-1.5 text-gray-600">
            <Crown className="h-3.5 w-3.5 text-brand-gold" />
            <span className="font-medium">Leader:</span>
            {leader
              ? <button type="button" className="truncate font-medium text-brand-purple hover:underline" onClick={() => setOpenId(leader.user_id)}>{name(leader.user_id)}</button>
              : <span className="text-gray-400">Not set</span>}
          </div>
        </div>
        {members.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {members.map(m => (
              <button key={m.user_id} type="button" onClick={() => setOpenId(m.user_id)} title={name(m.user_id)}
                className={`rounded-full ${m.user_id === currentUserId ? 'ring-2 ring-brand-gold' : ''}`}>
                <Avatar name={name(m.user_id)} src={data.people[m.user_id]?.avatar_url ?? null} />
                <span className="sr-only">{name(m.user_id)}</span>
              </button>
            ))}
            <span className="self-center pl-1 text-xs text-gray-500">{members.length} member{members.length === 1 ? '' : 's'}</span>
          </div>
        ) : (
          <p className="text-xs text-gray-400">No members yet</p>
        )}
      </div>
    )
  }

  const open = openId ? posById[openId] : null
  const openSquad = open?.squad_id ? squadById[open.squad_id] : null
  const canDownload = !!open && (isAdmin || open.user_id === currentUserId)

  return (
    <div className="space-y-4">
      {/* Level 1 */}
      <div className="flex items-center gap-4">
        {levelPill(1)}
        <div className="flex-1 rounded-2xl bg-[#3b1f5c] p-5 text-center text-white shadow-md">
          <p className="text-xl font-extrabold tracking-wide">CEO</p>
          <p className="text-sm text-purple-200">{LEVELS[0].detail}</p>
          {atLevel(1).length > 0 && <div className="mt-3 flex flex-wrap justify-center gap-2">{atLevel(1).map(p => personChip(p, 'dark'))}</div>}
        </div>
      </div>

      {/* Level 2 */}
      <div className="flex items-center gap-4">
        {levelPill(2)}
        <div className="flex-1 rounded-2xl bg-brand-purple p-5 text-center text-white shadow-md md:mx-6">
          <p className="text-lg font-extrabold">Directorate &amp; Administrative Desk</p>
          <p className="text-sm font-semibold text-brand-gold">Managing Director + Administrative team</p>
          <p className="text-sm text-purple-100">{LEVELS[1].detail}</p>
          {atLevel(2).length > 0 && (
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {atLevel(2).map(p => personChip(p, 'dark', POSITION_LABEL[p.position]))}
            </div>
          )}
        </div>
      </div>

      {/* Level 3 */}
      <div className="flex items-center gap-4">
        {levelPill(3)}
        <div className="flex-1 rounded-2xl bg-brand-gold p-5 text-center text-brand-purple shadow-md md:mx-12">
          <p className="text-lg font-extrabold">Operational Managers</p>
          <p className="text-sm font-semibold">One leads each squad</p>
          <p className="text-sm text-[#5c3d00]">{LEVELS[2].detail}</p>
          {atLevel(3).length > 0 && (
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {atLevel(3).map(p => {
                const nums = managedBy(p.user_id)
                return personChip(p, 'light', nums.length ? `Squad ${nums.join(', ')}` : undefined)
              })}
            </div>
          )}
        </div>
      </div>

      {/* Level 4 */}
      <div className="flex items-center gap-4">
        {levelPill(4)}
        <div className="flex flex-1 flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-2xl border border-purple-100 bg-purple-50 px-5 py-4 text-center">
          <p className="font-extrabold text-brand-purple">Central Cohort Leadership</p>
          <p className="text-sm text-gray-600">Cohort Lead + Assistant Lead · elected monthly · welfare, attendance and the members’ voice</p>
          {cohort.map(p => (
            personChip(p, 'light',`${POSITION_LABEL[p.position]}${p.term_ends_on ? ` · until ${new Date(p.term_ends_on).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}`)
          ))}
        </div>
      </div>

      {/* Level 5 */}
      <div className="flex items-start gap-4">
        {levelPill(5)}
        <div className="flex-1 space-y-3">
          <p className="text-sm text-gray-600"><span className="font-extrabold text-brand-purple">8 squads in four units</span> · 3–5 members each, led by a Squad Leader</p>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {data.units.map(unit => {
              const style = UNIT_STYLE[unit.color]
              const squads = data.squads.filter(s => s.unit_id === unit.id)
              return (
                <div key={unit.id} className="overflow-hidden rounded-2xl border border-gray-200 bg-gray-50">
                  <div className={`${style.header} px-4 py-3`}>
                    <p className={`font-extrabold ${style.text}`}>{unit.name}</p>
                    <p className={`text-xs ${style.sub}`}>{unit.tagline}</p>
                  </div>
                  <div className="space-y-3 p-3">
                    {squads.map(s => squadCard(s))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Reporting line */}
      <div className="flex flex-wrap items-center gap-2 border-t border-gray-200 pt-4">
        <span className="mr-2 text-xs font-bold uppercase tracking-widest text-yellow-700">Reporting line</span>
        {REPORTING_LINE.map((step, i) => (
          <span key={step} className="flex items-center gap-2">
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${i === REPORTING_LINE.length - 1 ? 'bg-[#3b1f5c] text-white' : 'border border-gray-200 bg-white text-brand-purple'}`}>{step}</span>
            {i < REPORTING_LINE.length - 1 && <ArrowRight className="h-4 w-4 text-brand-gold" />}
          </span>
        ))}
      </div>

      <Dialog open={!!open} onOpenChange={o => { if (!o) setOpenId(null) }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{open ? name(open.user_id) : ''}</DialogTitle>
            <DialogDescription>
              {open ? `${POSITION_LABEL[open.position]} · Level ${open.level}${open.can_approve ? ' · Can approve work' : ''}` : ''}
            </DialogDescription>
          </DialogHeader>
          {open && (
            <StaffIdCard
              allowDownload={canDownload}
              info={{
                name: name(open.user_id),
                position: open.position,
                squadName: openSquad?.name,
                unitName: openSquad ? unitById[openSquad.unit_id]?.name : null,
                staffNumber: open.staff_number,
                appointedOn: open.appointed_on,
                avatarUrl: data.people[open.user_id]?.avatar_url,
                canApprove: open.can_approve,
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
