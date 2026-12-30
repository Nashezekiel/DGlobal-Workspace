'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarCheck, ChevronLeft, ChevronRight, ClipboardList, HeartHandshake, Loader2, Search } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useActionDialog } from '@/components/ActionDialog'
import { useMyAccess } from '@/lib/access'
import {
  ATTENDANCE_LABEL, ATTENDANCE_STYLE, MOODS, addDays, monthLabel, prettyDay, rpcError, todayLagos, type AttendanceStatus,
} from '@/lib/cohort'
import { CheckInCard } from './CheckInCard'

type Tab = 'mine' | 'register' | 'welfare'

interface RegisterRow { user_id: string; name: string; squad_name: string | null; status: AttendanceStatus | null; check_in_at: string | null; note: string | null; marked_by_lead: boolean }
interface SummaryRow { user_id: string; name: string; present: number; late: number; remote: number; leave: number; sick: number; absent: number }
interface WelfareRow { id: string; user_id: string; name: string; mood: number; needs_support: boolean; note: string | null; created_at: string; followed_up: boolean; follow_up_note: string | null; followed_up_by_name: string | null }

const STATUSES: AttendanceStatus[] = ['present', 'late', 'remote', 'leave', 'sick', 'absent']

export function AttendancePage({ isAdmin }: { isAdmin: boolean }) {
  const access = useMyAccess()
  const canRegister = isAdmin || !!access?.is_people_lead || !!access?.oversees_squad
  const canWelfare = isAdmin || !!access?.is_cohort_lead
  const [tab, setTab] = useState<Tab>(isAdmin ? 'register' : 'mine')

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#welfare' && canWelfare) setTab('welfare')
  }, [canWelfare])

  const tabs = [
    ...(!isAdmin ? [{ id: 'mine' as Tab, label: 'My attendance', Icon: CalendarCheck }] : []),
    ...(canRegister ? [{ id: 'register' as Tab, label: 'Register', Icon: ClipboardList }] : []),
    ...(canWelfare ? [{ id: 'welfare' as Tab, label: 'Welfare', Icon: HeartHandshake }] : []),
  ]

  return (
    <div className="space-y-6">
      <PageHeader title="Attendance" subtitle="Daily check-in, the register and team welfare" />
      {tabs.length > 1 && (
        <div role="tablist" aria-label="Attendance sections" className="inline-flex flex-wrap rounded-lg border border-gray-200 bg-white p-1">
          {tabs.map(({ id, label, Icon }) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium transition-colors ${tab === id ? 'bg-brand-purple text-white' : 'text-gray-700 hover:bg-gray-50'}`}>
              <Icon className="h-4 w-4" /> {label}
            </button>
          ))}
        </div>
      )}
      {tab === 'mine' && !isAdmin && <MyAttendance />}
      {tab === 'register' && canRegister && <Register />}
      {tab === 'welfare' && canWelfare && <Welfare />}
    </div>
  )
}

function MyAttendance() {
  const [month, setMonth] = useState(todayLagos().slice(0, 7) + '-01')
  const [rows, setRows] = useState<Record<string, AttendanceStatus>>({})

  useEffect(() => {
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const end = addDays(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 10), 0)
      const { data } = await supabase.from('attendance').select('day, status').eq('user_id', user.id).gte('day', month).lt('day', end)
      setRows(Object.fromEntries(((data || []) as Array<{ day: string; status: AttendanceStatus }>).map(r => [r.day, r.status])))
    }
    load()
  }, [month])

  const days = useMemo(() => {
    const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7))
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate()
    const firstDow = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7
    return { count, firstDow }
  }, [month])

  const counts = STATUSES.map(s => ({ s, n: Object.values(rows).filter(v => v === s).length })).filter(x => x.n > 0)
  const shiftMonth = (n: number) => {
    const d = new Date(`${month}T12:00:00Z`)
    d.setUTCMonth(d.getUTCMonth() + n)
    setMonth(d.toISOString().slice(0, 7) + '-01')
  }
  const today = todayLagos()

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,26rem)_1fr]">
      <CheckInCard />
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-lg">{monthLabel(month)}</CardTitle>
          <div className="flex gap-1">
            <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => shiftMonth(-1)}><ChevronLeft className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" aria-label="Next month" disabled={month >= today.slice(0, 7) + '-01'} onClick={() => shiftMonth(1)}><ChevronRight className="h-4 w-4" /></Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-gray-500">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <span key={d}>{d}</span>)}
            {Array.from({ length: days.firstDow }).map((_, i) => <span key={`e${i}`} />)}
            {Array.from({ length: days.count }).map((_, i) => {
              const iso = `${month.slice(0, 8)}${String(i + 1).padStart(2, '0')}`
              const st = rows[iso]
              return (
                <span key={iso} title={st ? ATTENDANCE_LABEL[st] : undefined}
                  className={`flex aspect-square items-center justify-center rounded-md text-xs ${st ? ATTENDANCE_STYLE[st] + ' font-semibold' : iso === today ? 'border border-brand-purple text-brand-purple' : 'bg-gray-50 text-gray-400'}`}>
                  {i + 1}
                </span>
              )
            })}
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            {counts.length === 0 ? <span className="text-gray-500">No check-ins this month yet.</span> : counts.map(({ s, n }) => (
              <span key={s} className={`rounded-full px-2 py-0.5 font-medium ${ATTENDANCE_STYLE[s]}`}>{ATTENDANCE_LABEL[s]}: {n}</span>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

function Register() {
  const today = todayLagos()
  const [day, setDay] = useState(today)
  const [rows, setRows] = useState<RegisterRow[]>([])
  const [summary, setSummary] = useState<SummaryRow[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [view, setView] = useState<'day' | 'month'>('day')

  const load = useCallback(async () => {
    setLoading(true)
    const [reg, sum] = await Promise.all([
      supabase.rpc('dgg_attendance_register', { p_day: day }),
      supabase.rpc('dgg_attendance_summary', { p_month: day }),
    ])
    if (reg.error) setError("We couldn't load the register. Please refresh the page.")
    setRows((reg.data || []) as RegisterRow[])
    setSummary((sum.data || []) as SummaryRow[])
    setLoading(false)
  }, [day])

  useEffect(() => { load() }, [load])

  const mark = async (row: RegisterRow, status: string) => {
    setBusy(row.user_id)
    setError(null)
    const { error } = await supabase.rpc('dgg_mark_attendance', { p_user: row.user_id, p_day: day, p_status: status, p_note: null })
    setBusy(null)
    const msg = rpcError(error, 'That did not save. Please try again.')
    if (msg) { setError(msg); return }
    load()
  }

  const filtered = rows.filter(r => !search.trim() || r.name.toLowerCase().includes(search.trim().toLowerCase()))
  const counts = STATUSES.map(s => ({ s, n: rows.filter(r => r.status === s).length }))
  const notIn = rows.filter(r => !r.status).length

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white p-1">
          <Button variant="ghost" size="icon" aria-label="Previous day" disabled={day <= addDays(today, -14)} onClick={() => setDay(d => addDays(d, -1))}><ChevronLeft className="h-4 w-4" /></Button>
          <span className="px-2 text-sm font-semibold text-gray-800">{prettyDay(day)}{day === today ? ' (today)' : ''}</span>
          <Button variant="ghost" size="icon" aria-label="Next day" disabled={day >= today} onClick={() => setDay(d => addDays(d, 1))}><ChevronRight className="h-4 w-4" /></Button>
        </div>
        <div role="tablist" aria-label="Register view" className="inline-flex rounded-lg border border-gray-200 bg-white p-1">
          {(['day', 'month'] as const).map(v => (
            <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${view === v ? 'bg-brand-purple text-white' : 'text-gray-700 hover:bg-gray-50'}`}>
              {v === 'day' ? 'Day' : `${monthLabel(day)} summary`}
            </button>
          ))}
        </div>
        <div className="relative min-w-[12rem] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search people" className="bg-white pl-9" aria-label="Search people" />
        </div>
      </div>

      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      {view === 'day' && (
        <div className="flex flex-wrap gap-2 text-xs">
          {counts.filter(c => c.n > 0).map(({ s, n }) => <span key={s} className={`rounded-full px-2 py-0.5 font-medium ${ATTENDANCE_STYLE[s]}`}>{ATTENDANCE_LABEL[s]}: {n}</span>)}
          <span className="rounded-full bg-gray-100 px-2 py-0.5 font-medium text-gray-600">Not checked in: {notIn}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12 text-gray-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading…</div>
      ) : view === 'day' ? (
        <Card>
          <ul className="divide-y divide-gray-100">
            {filtered.map(r => (
              <li key={r.user_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium text-gray-900">{r.name}</p>
                  <p className="text-xs text-gray-500">
                    {r.squad_name || 'No squad'}
                    {r.check_in_at ? ` · in at ${new Date(r.check_in_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' })}` : ''}
                    {r.note ? ` · ${r.note}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {r.status
                    ? <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${ATTENDANCE_STYLE[r.status]}`}>{ATTENDANCE_LABEL[r.status]}{r.marked_by_lead ? ' · marked' : ''}</span>
                    : <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">Not in yet</span>}
                  <Select value="" onValueChange={v => mark(r, v)} disabled={busy === r.user_id}>
                    <SelectTrigger className="h-8 w-32 text-xs" aria-label={`Mark ${r.name}`}><SelectValue placeholder="Mark as…" /></SelectTrigger>
                    <SelectContent>
                      {STATUSES.map(s => <SelectItem key={s} value={s}>{ATTENDANCE_LABEL[s]}</SelectItem>)}
                      {r.status && <SelectItem value="clear">Clear</SelectItem>}
                    </SelectContent>
                  </Select>
                </div>
              </li>
            ))}
            {filtered.length === 0 && <li className="px-4 py-8 text-center text-sm text-gray-500">No one to show.</li>}
          </ul>
        </Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Attendance summary for {monthLabel(day)}</caption>
            <thead className="bg-gray-50 text-left text-xs text-gray-500">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">Name</th>
                {STATUSES.map(s => <th key={s} scope="col" className="px-2 py-2 text-right font-medium">{ATTENDANCE_LABEL[s]}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {summary.filter(r => !search.trim() || r.name.toLowerCase().includes(search.trim().toLowerCase())).map(r => (
                <tr key={r.user_id}>
                  <td className="px-4 py-2 font-medium text-gray-900">{r.name}</td>
                  {STATUSES.map(s => <td key={s} className={`px-2 py-2 text-right tabular-nums ${r[s] > 0 && (s === 'absent' || s === 'late') ? 'font-semibold text-red-700' : 'text-gray-700'}`}>{r[s]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  )
}

function Welfare() {
  const [rows, setRows] = useState<WelfareRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const { prompt, dialog } = useActionDialog()

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('dgg_welfare_list', { p_days: 30 })
    if (error) setError("We couldn't load welfare check-ins.")
    setRows((data || []) as WelfareRow[])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const followUp = async (r: WelfareRow) => {
    const note = await prompt({ title: `Follow up with ${r.name}`, message: 'What did you do? (kept private to Cohort Leads and Admin)', label: 'Note', confirmLabel: 'Mark followed up' })
    if (note === null) return
    const { error } = await supabase.rpc('dgg_welfare_follow_up', { p_id: r.id, p_note: note })
    const msg = rpcError(error, 'That did not save.')
    if (msg) { setError(msg); return }
    load()
  }

  const needs = rows.filter(r => (r.needs_support || r.mood <= 2) && !r.followed_up).length

  return (
    <div className="space-y-4">
      {dialog}
      <p className="text-sm text-gray-600">Private to Cohort Leads and Admin. Last 30 days. {needs > 0 && <span className="font-semibold text-orange-700">{needs} need someone to reach out.</span>}</p>
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {loading ? (
        <div className="flex items-center justify-center py-12 text-gray-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading…</div>
      ) : rows.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-gray-500">No welfare check-ins yet.</CardContent></Card>
      ) : (
        <Card>
          <ul className="divide-y divide-gray-100">
            {rows.map(r => {
              const m = MOODS.find(x => x.value === r.mood)
              const flag = (r.needs_support || r.mood <= 2) && !r.followed_up
              return (
                <li key={r.id} className={`flex flex-wrap items-start justify-between gap-3 px-4 py-3 ${flag ? 'bg-orange-50/60' : ''}`}>
                  <div className="flex min-w-0 gap-3">
                    <span className="text-2xl" aria-label={m?.label}>{m?.emoji}</span>
                    <div className="min-w-0">
                      <p className="font-medium text-gray-900">{r.name} {r.needs_support && <span className="ml-1 rounded-full bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-800">Asked for support</span>}</p>
                      <p className="text-xs text-gray-500">{new Date(r.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' })} · {m?.label}</p>
                      {r.note && <p className="mt-1 whitespace-pre-wrap text-sm text-gray-700">{r.note}</p>}
                      {r.followed_up && <p className="mt-1 text-xs text-green-700">Followed up{r.followed_up_by_name ? ` by ${r.followed_up_by_name}` : ''}{r.follow_up_note ? `: ${r.follow_up_note}` : ''}</p>}
                    </div>
                  </div>
                  {!r.followed_up && <Button size="sm" variant="outline" onClick={() => followUp(r)}>Mark followed up</Button>}
                </li>
              )
            })}
          </ul>
        </Card>
      )}
    </div>
  )
}
