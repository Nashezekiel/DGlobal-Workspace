'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { IdCard, Search, ShieldCheck } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  POSITIONS, POSITION_LABEL, POSITION_LEVEL, canHoldApproval,
  type OrgData, type OrgPosition, type OrgSquad, type Position, type SquadStatus,
} from '@/lib/org'
import { StaffIdCard } from './StaffIdCard'

type Staff = { id: string; full_name: string | null; job_role: string | null; avatar_url: string | null }

const STATUS_LABEL: Record<SquadStatus, string> = { active: 'Active', new: 'New', planned: 'Planned' }

/** Admin only: place people, promote, give approval rights, set squad managers and leaders. */
export function OrgManage({ data, onChanged }: { data: OrgData; onChanged: () => void }) {
  const [staff, setStaff] = useState<Staff[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [cardFor, setCardFor] = useState<string | null>(null)

  const loadStaff = useCallback(async () => {
    const { data: rows } = await supabase
      .from('profiles')
      .select('id, full_name, job_role, avatar_url')
      .eq('approval_status', 'approved')
      .neq('role', 'admin')
      .order('full_name')
    setStaff((rows || []) as Staff[])
  }, [])

  useEffect(() => { loadStaff() }, [loadStaff])

  const posById = useMemo(() => Object.fromEntries(data.positions.map(p => [p.user_id, p])), [data.positions])
  const squadById = useMemo(() => Object.fromEntries(data.squads.map(s => [s.id, s])), [data.squads])
  const unitById = useMemo(() => Object.fromEntries(data.units.map(u => [u.id, u])), [data.units])
  const staffName = (id: string) => staff.find(s => s.id === id)?.full_name || data.people[id]?.name || 'Staff member'

  const run = async (key: string, action: () => PromiseLike<{ error: { message: string } | null }>, done?: string) => {
    setBusy(key)
    setError(null)
    setNotice(null)
    const { error } = await action()
    setBusy(null)
    if (error) {
      setError('That change did not save. Please try again.')
      return
    }
    if (done) setNotice(done)
    onChanged()
  }

  const savePosition = async (userId: string, patch: Partial<Pick<OrgPosition, 'position' | 'squad_id' | 'can_approve' | 'term_ends_on'>>, done?: string) => {
    const { data: { user } } = await supabase.auth.getUser()
    const existing = posById[userId]
    run(`p-${userId}`, () =>
      existing
        ? supabase.from('org_positions').update({ ...patch, updated_by: user?.id ?? null }).eq('user_id', userId)
        : supabase.from('org_positions').insert({ user_id: userId, ...patch, updated_by: user?.id ?? null }),
      done)
  }

  const saveSquad = (squad: OrgSquad, patch: Partial<Pick<OrgSquad, 'manager_id' | 'leader_id' | 'status'>>, done?: string) =>
    run(`s-${squad.id}`, () => supabase.from('org_squads').update(patch).eq('id', squad.id), done)

  const filtered = staff.filter(s => !search.trim() || (s.full_name || '').toLowerCase().includes(search.trim().toLowerCase()))
  const unplaced = staff.filter(s => !posById[s.id]).length

  const cardPerson = cardFor ? posById[cardFor] : null
  const cardSquad = cardPerson?.squad_id ? squadById[cardPerson.squad_id] : null
  const cardStaff = cardFor ? staff.find(s => s.id === cardFor) : null

  return (
    <div className="space-y-6">
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {notice && <div role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{notice}</div>}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Squads</CardTitle>
          <p className="text-sm text-gray-600">Pick each squad&apos;s Operational Manager and Squad Leader. They&apos;re promoted and alerted automatically.</p>
        </CardHeader>
        <CardContent className="space-y-3">
          {data.units.map(unit => (
            <div key={unit.id} className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-widest text-gray-500">{unit.name}</p>
              {data.squads.filter(s => s.unit_id === unit.id).map(squad => (
                <div key={squad.id} className="grid items-center gap-2 rounded-lg border border-gray-200 p-3 md:grid-cols-[1fr_9rem_13rem_13rem]">
                  <p className="font-semibold text-gray-900">{squad.number} · {squad.name}</p>
                  <Select value={squad.status} onValueChange={v => saveSquad(squad, { status: v as SquadStatus }, `${squad.name} is now ${STATUS_LABEL[v as SquadStatus]}.`)} disabled={busy === `s-${squad.id}`}>
                    <SelectTrigger aria-label={`${squad.name} status`}><SelectValue /></SelectTrigger>
                    <SelectContent>{(Object.keys(STATUS_LABEL) as SquadStatus[]).map(s => <SelectItem key={s} value={s}>{STATUS_LABEL[s]}</SelectItem>)}</SelectContent>
                  </Select>
                  <Select value={squad.manager_id || 'none'} onValueChange={v => saveSquad(squad, { manager_id: v === 'none' ? null : v }, v === 'none' ? undefined : `${staffName(v)} manages ${squad.name}.`)} disabled={busy === `s-${squad.id}`}>
                    <SelectTrigger aria-label={`${squad.name} manager`}><SelectValue placeholder="Manager" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Manager: not set</SelectItem>
                      {staff.map(s => <SelectItem key={s.id} value={s.id}>Manager: {s.full_name || 'Staff member'}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Select value={squad.leader_id || 'none'} onValueChange={v => saveSquad(squad, { leader_id: v === 'none' ? null : v }, v === 'none' ? undefined : `${staffName(v)} leads ${squad.name}.`)} disabled={busy === `s-${squad.id}`}>
                    <SelectTrigger aria-label={`${squad.name} leader`}><SelectValue placeholder="Leader" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Leader: not set</SelectItem>
                      {staff.map(s => <SelectItem key={s.id} value={s.id}>Leader: {s.full_name || 'Staff member'}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">People and positions</CardTitle>
          <p className="text-sm text-gray-600">
            Promote people, place them in a squad and give Level 1–3 approval rights.
            {unplaced > 0 && <span className="font-medium text-yellow-700"> {unplaced} not placed yet.</span>}
          </p>
          <div className="relative mt-2 max-w-xs">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search staff" className="pl-9" aria-label="Search staff" />
          </div>
        </CardHeader>
        <CardContent>
          <div className="divide-y divide-gray-100">
            {filtered.map(s => {
              const p = posById[s.id]
              const position: Position = p?.position || 'member'
              const isCohort = position === 'cohort_lead' || position === 'assistant_cohort_lead'
              const key = `p-${s.id}`
              return (
                <div key={s.id} className="grid items-center gap-2 py-3 lg:grid-cols-[1fr_12rem_14rem_9rem_auto]">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-gray-900">{s.full_name || 'Staff member'}</p>
                    <p className="text-xs text-gray-500">
                      {p ? <span className="font-mono">{p.staff_number}</span> : <span className="text-yellow-700">Not placed</span>}
                      {p && ` · Level ${POSITION_LEVEL[position]}`}
                      {s.job_role ? ` · ${s.job_role}` : ''}
                    </p>
                  </div>
                  <Select value={p ? position : ''} onValueChange={v => savePosition(s.id, { position: v as Position }, `${s.full_name || 'Staff member'} is now ${POSITION_LABEL[v as Position]}.`)} disabled={busy === key}>
                    <SelectTrigger aria-label={`Position for ${s.full_name}`}><SelectValue placeholder="Place as…" /></SelectTrigger>
                    <SelectContent>
                      {POSITIONS.map(pos => <SelectItem key={pos} value={pos}>L{POSITION_LEVEL[pos]} · {POSITION_LABEL[pos]}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Select value={p?.squad_id || 'none'} onValueChange={v => savePosition(s.id, { squad_id: v === 'none' ? null : v })} disabled={busy === key}>
                    <SelectTrigger aria-label={`Squad for ${s.full_name}`}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No squad</SelectItem>
                      {data.squads.map(sq => <SelectItem key={sq.id} value={sq.id}>{sq.number} · {sq.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <div className="flex items-center gap-2">
                    {isCohort ? (
                      <Input type="date" aria-label="Term ends" value={p?.term_ends_on || ''} disabled={busy === key}
                        onChange={e => savePosition(s.id, { term_ends_on: e.target.value || null }, 'Term end saved.')} />
                    ) : canHoldApproval(position) ? (
                      <label className="flex items-center gap-2 text-sm text-gray-700">
                        <Switch checked={!!p?.can_approve} disabled={busy === key || !p}
                          onCheckedChange={v => savePosition(s.id, { can_approve: v }, v ? `${s.full_name || 'Staff member'} can now approve work.` : 'Approval rights removed.')}
                          aria-label={`Approval rights for ${s.full_name}`} />
                        <ShieldCheck className={`h-4 w-4 ${p?.can_approve ? 'text-brand-gold' : 'text-gray-300'}`} /> Approver
                      </label>
                    ) : <span className="text-xs text-gray-400">—</span>}
                  </div>
                  <Button variant="outline" size="sm" disabled={!p} onClick={() => setCardFor(s.id)}>
                    <IdCard className="mr-1 h-4 w-4" /> ID card
                  </Button>
                </div>
              )
            })}
            {filtered.length === 0 && <p className="py-6 text-center text-sm text-gray-500">No staff found.</p>}
          </div>
        </CardContent>
      </Card>

      <Dialog open={!!cardPerson} onOpenChange={o => { if (!o) setCardFor(null) }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Staff ID card</DialogTitle>
            <DialogDescription>Download and print, or send it to them.</DialogDescription>
          </DialogHeader>
          {cardPerson && (
            <StaffIdCard info={{
              name: cardStaff?.full_name || 'Staff member',
              position: cardPerson.position,
              squadName: cardSquad?.name,
              unitName: cardSquad ? unitById[cardSquad.unit_id]?.name : null,
              staffNumber: cardPerson.staff_number,
              appointedOn: cardPerson.appointed_on,
              avatarUrl: cardStaff?.avatar_url,
              canApprove: cardPerson.can_approve,
            }} />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
