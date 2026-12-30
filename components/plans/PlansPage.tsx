'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Loader2, Send, Save } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useActionDialog } from '@/components/ActionDialog'
import { addWeeks, fetchMyAccess, thisMonday, weekLabel, type MyAccess } from '@/lib/access'
import { isMissingTable, type OrgSquad, type OrgUnit } from '@/lib/org'

type Status = 'draft' | 'submitted' | 'acknowledged'

interface Report {
  id: string
  squad_id: string
  author_id: string | null
  week_start: string
  plan: string | null
  progress: string | null
  blockers: string | null
  squad_meetings: number
  client_meetings: number
  screenings: number
  status: Status
  submitted_at: string | null
  acknowledged_at: string | null
  ack_note: string | null
}

type Form = Pick<Report, 'plan' | 'progress' | 'blockers'> & { squad_meetings: string; client_meetings: string; screenings: string }

const STATUS_STYLE: Record<Status | 'none', string> = {
  none: 'bg-gray-100 text-gray-600',
  draft: 'bg-yellow-100 text-yellow-800',
  submitted: 'bg-purple-100 text-brand-purple',
  acknowledged: 'bg-green-100 text-green-700',
}
const STATUS_LABEL: Record<Status | 'none', string> = {
  none: 'Not started', draft: 'Draft', submitted: 'Submitted', acknowledged: 'Acknowledged',
}

const toForm = (r?: Report | null): Form => ({
  plan: r?.plan || '', progress: r?.progress || '', blockers: r?.blockers || '',
  squad_meetings: String(r?.squad_meetings ?? 0), client_meetings: String(r?.client_meetings ?? 0), screenings: String(r?.screenings ?? 0),
})

const num = (v: string, max: number) => Math.min(max, Math.max(0, Math.floor(Number(v) || 0)))

/** Operational Managers write a weekly plan + report per squad; Level 1–2 read and acknowledge. */
export function PlansPage({ isAdmin }: { isAdmin: boolean }) {
  const [access, setAccess] = useState<MyAccess | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const [week, setWeek] = useState(thisMonday())
  const [units, setUnits] = useState<OrgUnit[]>([])
  const [squads, setSquads] = useState<OrgSquad[]>([])
  const [reports, setReports] = useState<Report[]>([])
  const [forms, setForms] = useState<Record<string, Form>>({})
  const [loading, setLoading] = useState(true)
  const [notReady, setNotReady] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const { prompt, dialog } = useActionDialog()

  const load = useCallback(async (w: string) => {
    const { data: { user } } = await supabase.auth.getUser()
    setUserId(user?.id ?? null)
    const [acc, unitRes, squadRes, repRes] = await Promise.all([
      fetchMyAccess(),
      supabase.from('org_units').select('id, name, tagline, color, sort_order').order('sort_order'),
      supabase.from('org_squads').select('id, unit_id, number, name, description, status, manager_id, leader_id').order('number'),
      supabase.from('squad_weekly_reports').select('*').eq('week_start', w),
    ])
    if (isMissingTable(repRes.error) || isMissingTable(squadRes.error)) {
      setNotReady(true)
      setLoading(false)
      return
    }
    setAccess(acc)
    setUnits((unitRes.data || []) as OrgUnit[])
    setSquads((squadRes.data || []) as OrgSquad[])
    const reps = (repRes.data || []) as Report[]
    setReports(reps)
    setForms(Object.fromEntries((squadRes.data || []).map((s: OrgSquad) => [s.id, toForm(reps.find(r => r.squad_id === s.id))])))
    setLoading(false)
  }, [])

  useEffect(() => { load(week) }, [load, week])

  const reportFor = useCallback((squadId: string) => reports.find(r => r.squad_id === squadId) || null, [reports])
  const mySquads = useMemo(() => squads.filter(s => s.manager_id && s.manager_id === userId), [squads, userId])
  const canSeeAll = isAdmin || !!access?.is_exec
  const readOnlySquads = useMemo(
    () => (canSeeAll ? [] : squads.filter(s => s.manager_id !== userId && reportFor(s.id))),
    [canSeeAll, squads, userId, reportFor]
  )

  const setField = (squadId: string, key: keyof Form, value: string) =>
    setForms(prev => ({ ...prev, [squadId]: { ...prev[squadId], [key]: value } }))

  const save = async (squad: OrgSquad, submit: boolean) => {
    const f = forms[squad.id]
    if (submit && !(f.plan || '').trim()) {
      setError('Add this week’s plan before submitting.')
      return
    }
    setBusy(squad.id)
    setError(null)
    setNotice(null)
    const payload = {
      plan: (f.plan || '').trim() || null,
      progress: (f.progress || '').trim() || null,
      blockers: (f.blockers || '').trim() || null,
      squad_meetings: num(f.squad_meetings, 50),
      client_meetings: num(f.client_meetings, 50),
      screenings: num(f.screenings, 500),
      status: (submit ? 'submitted' : reportFor(squad.id)?.status || 'draft') as Status,
    }
    const existing = reportFor(squad.id)
    const res = existing
      ? await supabase.from('squad_weekly_reports').update(payload).eq('id', existing.id)
      : await supabase.from('squad_weekly_reports').insert({ ...payload, squad_id: squad.id, author_id: userId, week_start: week })
    setBusy(null)
    if (res.error) {
      setError('That did not save. Please try again.')
      return
    }
    setNotice(submit ? `${squad.name} report submitted. Level 1–2 have been told.` : 'Saved.')
    load(week)
  }

  const acknowledge = async (squad: OrgSquad, report: Report) => {
    const note = await prompt({
      title: `Acknowledge ${squad.name}?`,
      message: 'Add a short note for the manager (optional).',
      label: 'Note',
      confirmLabel: 'Acknowledge',
    })
    if (note === null) return
    setBusy(squad.id)
    setError(null)
    const { error } = await supabase.from('squad_weekly_reports').update({ status: 'acknowledged', ack_note: note.trim() || null }).eq('id', report.id)
    setBusy(null)
    if (error) {
      setError('Could not acknowledge that report.')
      return
    }
    setNotice(`${squad.name} acknowledged. The manager has been told.`)
    load(week)
  }

  if (loading) {
    return <div className="flex items-center justify-center py-24 text-gray-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading plans…</div>
  }

  const isThisWeek = week === thisMonday()
  const submittedCount = squads.filter(s => {
    const st = reportFor(s.id)?.status
    return st === 'submitted' || st === 'acknowledged'
  }).length

  const reportView = (r: Report) => (
    <div className="space-y-3 text-sm">
      <div className="grid grid-cols-3 gap-2">
        {[['Squad meetings', r.squad_meetings], ['Client meetings', r.client_meetings], ['Screenings', r.screenings]].map(([l, v]) => (
          <div key={l as string} className="rounded-lg bg-gray-50 p-2 text-center">
            <p className="text-lg font-bold text-brand-purple">{v as number}</p>
            <p className="text-[11px] text-gray-500">{l as string}</p>
          </div>
        ))}
      </div>
      {[['Plan for the week', r.plan], ['What got done', r.progress], ['Blockers / help needed', r.blockers]].map(([l, v]) => v ? (
        <div key={l as string}>
          <p className="text-xs font-semibold text-gray-500">{l as string}</p>
          <p className="whitespace-pre-wrap text-gray-800">{v as string}</p>
        </div>
      ) : null)}
      {r.status === 'acknowledged' && (
        <p className="rounded-md bg-green-50 px-3 py-2 text-xs text-green-800">
          Acknowledged{r.acknowledged_at ? ` ${new Date(r.acknowledged_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}{r.ack_note ? `: “${r.ack_note}”` : ''}
        </p>
      )}
    </div>
  )

  return (
    <div className="space-y-6">
      {dialog}
      <PageHeader title="Weekly Plans" subtitle="Each Operational Manager’s weekly plan and report, squad by squad" />

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white p-1">
          <Button variant="ghost" size="icon" aria-label="Previous week" onClick={() => setWeek(w => addWeeks(w, -1))}><ChevronLeft className="h-4 w-4" /></Button>
          <span className="flex items-center gap-2 px-2 text-sm font-semibold text-gray-800">
            <CalendarDays className="h-4 w-4 text-brand-purple" /> {weekLabel(week)}{isThisWeek ? ' (this week)' : ''}
          </span>
          <Button variant="ghost" size="icon" aria-label="Next week" disabled={isThisWeek} onClick={() => setWeek(w => addWeeks(w, 1))}><ChevronRight className="h-4 w-4" /></Button>
        </div>
        {canSeeAll && <span className="text-sm text-gray-600"><span className="font-bold text-brand-purple">{submittedCount}</span> of {squads.length} squads reported</span>}
      </div>

      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {notice && <div role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{notice}</div>}
      {notReady && <Card><CardContent className="p-6 text-gray-600">Weekly plans aren&apos;t set up yet. Please check back soon.</CardContent></Card>}

      {/* Manager: write your squads' plans */}
      {mySquads.map(squad => {
        const r = reportFor(squad.id)
        const f = forms[squad.id] || toForm()
        const locked = r?.status === 'acknowledged'
        return (
          <Card key={squad.id} className="border-brand-purple/30">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-lg">{squad.number} · {squad.name} <span className="text-sm font-normal text-gray-500">· your squad</span></CardTitle>
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[r?.status || 'none']}`}>{STATUS_LABEL[r?.status || 'none']}</span>
            </CardHeader>
            <CardContent>
              {locked && r ? reportView(r) : (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <Label htmlFor={`plan-${squad.id}`}>Plan for the week</Label>
                    <Textarea id={`plan-${squad.id}`} rows={3} maxLength={4000} value={f.plan || ''} onChange={e => setField(squad.id, 'plan', e.target.value)}
                      placeholder="Goals, client meetings planned, screenings, who is doing what" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`progress-${squad.id}`}>What got done</Label>
                    <Textarea id={`progress-${squad.id}`} rows={3} maxLength={4000} value={f.progress || ''} onChange={e => setField(squad.id, 'progress', e.target.value)}
                      placeholder="Update this as the week goes on" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`blockers-${squad.id}`}>Blockers / help needed</Label>
                    <Textarea id={`blockers-${squad.id}`} rows={2} maxLength={2000} value={f.blockers || ''} onChange={e => setField(squad.id, 'blockers', e.target.value)} />
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    {([['squad_meetings', 'Squad meetings'], ['client_meetings', 'Client meetings'], ['screenings', 'Screenings']] as const).map(([k, l]) => (
                      <div key={k} className="space-y-1">
                        <Label htmlFor={`${k}-${squad.id}`}>{l}</Label>
                        <Input id={`${k}-${squad.id}`} inputMode="numeric" value={f[k]} onChange={e => setField(squad.id, k, e.target.value.replace(/\D/g, ''))} />
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" onClick={() => save(squad, false)} disabled={busy === squad.id}><Save className="mr-1 h-4 w-4" /> Save</Button>
                    {r?.status !== 'submitted' && (
                      <Button onClick={() => save(squad, true)} disabled={busy === squad.id} className="bg-brand-purple text-white hover:bg-brand-purple/90">
                        <Send className="mr-1 h-4 w-4" /> Submit to Level 2
                      </Button>
                    )}
                    {r?.status === 'submitted' && <p className="self-center text-xs text-gray-500">Submitted. You can still update it until it’s acknowledged.</p>}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )
      })}

      {/* Level 1–2 and allowed: every squad */}
      {canSeeAll && units.map(unit => (
        <div key={unit.id} className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-widest text-gray-500">{unit.name}</p>
          <div className="grid gap-3 md:grid-cols-2">
            {squads.filter(s => s.unit_id === unit.id).map(squad => {
              const r = reportFor(squad.id)
              const visible = r && r.status !== 'draft' ? r : null
              const st = r?.status || 'none'
              const own = squad.manager_id === userId
              return (
                <Card key={squad.id}>
                  <CardContent className="space-y-3 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <button type="button" className="text-left font-semibold text-gray-900 hover:text-brand-purple" disabled={!visible}
                        onClick={() => setOpenId(openId === squad.id ? null : squad.id)} aria-expanded={openId === squad.id}>
                        {squad.number} · {squad.name}
                      </button>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[st]}`}>{STATUS_LABEL[st]}</span>
                    </div>
                    {!squad.manager_id && <p className="text-xs text-yellow-700">No Operational Manager set.</p>}
                    {visible && openId === squad.id && reportView(visible)}
                    {visible && openId !== squad.id && <p className="line-clamp-2 text-sm text-gray-600">{visible.plan}</p>}
                    {visible?.status === 'submitted' && !own && (
                      <Button size="sm" onClick={() => acknowledge(squad, visible)} disabled={busy === squad.id} className="bg-green-600 text-white hover:bg-green-700">
                        <CheckCircle2 className="mr-1 h-4 w-4" /> Acknowledge
                      </Button>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </div>
      ))}

      {/* Leaders and members: their squad's report */}
      {readOnlySquads.map(squad => {
        const r = reportFor(squad.id)
        if (!r) return null
        return (
          <Card key={squad.id}>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-lg">{squad.number} · {squad.name}</CardTitle>
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
            </CardHeader>
            <CardContent>{reportView(r)}</CardContent>
          </Card>
        )
      })}

      {!notReady && !canSeeAll && mySquads.length === 0 && readOnlySquads.length === 0 && (
        <Card><CardContent className="p-6 text-center text-gray-500">No plan from your squad for this week yet.</CardContent></Card>
      )}
    </div>
  )
}
