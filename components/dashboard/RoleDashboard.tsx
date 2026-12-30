'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  AlertTriangle, ArrowRight, CalendarClock, Video, CalendarCheck, CheckCircle2, ClipboardCheck, FileText, HeartHandshake,
  Hourglass, LineChart, ListTodo, ShieldCheck, Users,
} from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { fetchMyAccess, type MyAccess } from '@/lib/access'
import { POSITION_LABEL, type Position } from '@/lib/org'

interface ReviewItem { task_id: string; title: string; worker_name: string | null; stage: string; squad_name: string | null; submitted_at: string | null }
interface SquadStat { squad_id: string; members: number; open_tasks: number; in_review: number; completed_30d: number; overdue: number; report_status: 'draft' | 'submitted' | 'acknowledged' | null }
interface Squad { id: string; number: number; name: string; leader_id: string | null; manager_id: string | null }
interface Register { status: string | null }
interface Booking { id: string; topic: string; name: string; status: string; scheduled_at: string | null; meeting_link: string | null }
interface Welfare { needs_support: boolean; mood: number; followed_up: boolean }

interface Data {
  access: MyAccess
  position: Position | null
  userId: string
  reviews: ReviewItem[] | null
  stats: SquadStat[] | null
  squads: Squad[]
  register: Register[] | null
  welfare: Welfare[] | null
  bookings: Booking[] | null
}

const STAGE_LABEL: Record<string, string> = {
  squad_leader: 'Squad Leader check',
  manager: 'Manager check',
  admin: 'Final approval',
}

const REPORT: Record<string, { label: string; cls: string }> = {
  none: { label: 'Not started', cls: 'bg-gray-100 text-gray-700' },
  draft: { label: 'Draft', cls: 'bg-amber-50 text-amber-800' },
  submitted: { label: 'Submitted', cls: 'bg-purple-50 text-brand-purple' },
  acknowledged: { label: 'Signed off', cls: 'bg-green-50 text-green-700' },
}

function tile(label: string, value: number | string, Icon: typeof ListTodo, href?: string, alert = false) {
  const inner = (
    <div className={`h-full rounded-xl border p-3 transition-colors ${alert ? 'border-red-200 bg-red-50' : 'border-gray-100 bg-white hover:border-purple-200'}`}>
      <div className={`flex items-center gap-1.5 text-xs font-medium ${alert ? 'text-red-700' : 'text-gray-500'}`}>
        <Icon className="h-3.5 w-3.5" aria-hidden /> {label}
      </div>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${alert ? 'text-red-700' : 'text-gray-900'}`}>{value}</p>
    </div>
  )
  return href ? <Link key={label} href={href} className="block">{inner}</Link> : <div key={label}>{inner}</div>
}

function reportBadge(status: SquadStat['report_status']) {
  const r = REPORT[status || 'none']
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${r.cls}`}>{r.label}</span>
}

function sectionLink(href: string, label: string) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-purple hover:underline">
      {label} <ArrowRight className="h-3 w-3" />
    </Link>
  )
}

/**
 * Extra dashboard panels that depend on the person's level and permissions:
 * approvers see their review queue, squad leaders / managers see their squad,
 * the CEO and Directorate see the whole company, people leads see attendance
 * and welfare. Members see nothing extra.
 */
export function RoleDashboard() {
  const [data, setData] = useState<Data | null>(null)

  useEffect(() => {
    let live = true
    ;(async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const access = await fetchMyAccess()
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' })
      const seesSquads = access.is_exec || access.oversees_squad
      const seesPeople = access.is_people_lead || access.oversees_squad
      const [pos, rq, st, sq, reg, wf, bk] = await Promise.all([
        supabase.from('org_positions').select('position').eq('user_id', user.id).maybeSingle(),
        access.is_reviewer ? supabase.rpc('dgg_review_queue') : Promise.resolve({ data: null }),
        seesSquads ? supabase.rpc('dgg_squad_stats') : Promise.resolve({ data: null }),
        seesSquads ? supabase.from('org_squads').select('id, number, name, leader_id, manager_id').order('number') : Promise.resolve({ data: [] }),
        seesPeople ? supabase.rpc('dgg_attendance_register', { p_day: today }) : Promise.resolve({ data: null }),
        access.is_people_lead ? supabase.rpc('dgg_welfare_list', { p_days: 14 }) : Promise.resolve({ data: null }),
        access.can_bookings
          ? supabase.from('meeting_bookings').select('id, topic, name, status, scheduled_at, meeting_link')
              .or(`status.eq.new,and(status.eq.confirmed,scheduled_at.gte.${today}T00:00:00+01:00,scheduled_at.lte.${today}T23:59:59+01:00)`)
              .order('scheduled_at', { ascending: true, nullsFirst: false }).limit(50)
          : Promise.resolve({ data: null }),
      ])
      if (!live) return
      setData({
        access,
        userId: user.id,
        position: ((pos.data as { position?: Position } | null)?.position) ?? null,
        reviews: (rq.data as ReviewItem[] | null) ?? null,
        stats: (st.data as SquadStat[] | null) ?? null,
        squads: (sq.data as Squad[] | null) ?? [],
        register: (reg.data as Register[] | null) ?? null,
        welfare: (wf.data as Welfare[] | null) ?? null,
        bookings: (bk.data as Booking[] | null) ?? null,
      })
    })().catch(() => {})
    return () => { live = false }
  }, [])

  if (!data) return null
  const { access, position, reviews, stats, squads, register, welfare, bookings, userId } = data
  const isLeadership = access.is_exec
  const hasAnything = access.is_reviewer || access.oversees_squad || isLeadership || access.is_people_lead || access.can_bookings
  if (!hasAnything) return null

  const squadOf = (id: string) => squads.find(s => s.id === id)
  const statList = (stats || []).slice().sort((a, b) => (squadOf(a.squad_id)?.number ?? 99) - (squadOf(b.squad_id)?.number ?? 99))
  const mySquadStats = statList.filter(s => {
    const q = squadOf(s.squad_id)
    return q && (q.leader_id === userId || q.manager_id === userId)
  })
  const sum = (k: keyof Pick<SquadStat, 'open_tasks' | 'in_review' | 'overdue' | 'completed_30d' | 'members'>) =>
    statList.reduce((n, s) => n + (s[k] || 0), 0)
  const reportsWaiting = statList.filter(s => s.report_status === 'submitted').length
  const reportsMissing = statList.filter(s => !s.report_status || s.report_status === 'draft').length

  const reg = register || []
  const marked = reg.filter(r => r.status)
  const absent = reg.filter(r => r.status === 'absent').length
  const late = reg.filter(r => r.status === 'late').length
  const notYet = reg.length - marked.length
  const supportOpen = (welfare || []).filter(w => (w.needs_support || w.mood <= 2) && !w.followed_up).length

  const roleTitle = position ? POSITION_LABEL[position] : isLeadership ? 'Leadership' : 'Team member'
  const levelText = access.level ? `Level ${access.level}` : null
  const perks = [
    access.is_reviewer && 'Approves work',
    access.can_delegate && 'Can give permissions',
    isLeadership && 'Sees all reports',
    access.is_people_lead && 'People lead',
  ].filter(Boolean) as string[]

  return (
    <div className="space-y-4">
      {/* Role strip */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-purple-100 bg-gradient-to-r from-purple-50 to-white px-4 py-3">
        <ShieldCheck className="h-5 w-5 text-brand-purple" aria-hidden />
        <p className="font-semibold text-gray-900">{roleTitle}</p>
        {levelText && <span className="rounded-full bg-brand-purple px-2 py-0.5 text-[11px] font-semibold text-white">{levelText}</span>}
        {perks.map(p => (
          <span key={p} className="rounded-full bg-brand-gold/20 px-2 py-0.5 text-[11px] font-semibold text-[#7a5200]">{p}</span>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Approvers / reviewers */}
        {access.is_reviewer && reviews && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="flex items-center gap-2 text-base"><ClipboardCheck className="h-4 w-4 text-brand-purple" /> Waiting for your review</CardTitle>
              {sectionLink('/reviews', 'Open reviews')}
            </CardHeader>
            <CardContent>
              {reviews.length === 0 ? (
                <p className="flex items-center gap-2 text-sm text-gray-500"><CheckCircle2 className="h-4 w-4 text-green-600" /> All clear. Nothing waiting for you.</p>
              ) : (
                <>
                  <p className="mb-2 text-3xl font-bold text-gray-900 tabular-nums">{reviews.length}<span className="ml-2 text-sm font-medium text-gray-500">task{reviews.length === 1 ? '' : 's'}</span></p>
                  <ul className="divide-y text-sm">
                    {reviews.slice(0, 4).map(r => (
                      <li key={r.task_id} className="flex items-center justify-between gap-2 py-1.5">
                        <span className="min-w-0 truncate"><span className="font-medium text-gray-900">{r.title}</span><span className="text-gray-500"> · {r.worker_name || 'Staff member'}</span></span>
                        <span className="shrink-0 rounded-full bg-purple-50 px-2 py-0.5 text-[11px] font-medium text-brand-purple">{STAGE_LABEL[r.stage] || 'Review'}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </CardContent>
          </Card>
        )}

        {/* Bookings: new requests + today's meetings */}
        {bookings && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="flex items-center gap-2 text-base"><CalendarClock className="h-4 w-4 text-brand-purple" /> Meetings</CardTitle>
              {sectionLink('/bookings', 'Open bookings')}
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {tile('New requests', bookings.filter(b => b.status === 'new').length, ListTodo, '/bookings', false)}
                {tile('Today', bookings.filter(b => b.status === 'confirmed').length, CalendarClock, '/bookings')}
              </div>
              {bookings.filter(b => b.status === 'confirmed').slice(0, 4).map(b => (
                <div key={b.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate">
                    <span className="font-semibold tabular-nums text-gray-900">{b.scheduled_at ? new Date(b.scheduled_at).toLocaleTimeString('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit' }) : ''}</span>
                    <span className="text-gray-700"> {b.topic}</span><span className="text-gray-500"> · {b.name}</span>
                  </span>
                  {b.meeting_link && (
                    <a href={b.meeting_link} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 rounded-md bg-brand-purple px-2 py-1 text-xs font-medium text-white">
                      <Video className="h-3.5 w-3.5" /> Join
                    </a>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* People leads + squad leaders: attendance today */}
        {register && reg.length > 0 && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="flex items-center gap-2 text-base"><CalendarCheck className="h-4 w-4 text-brand-purple" /> Attendance today</CardTitle>
              {sectionLink('/attendance', 'Open register')}
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {tile('Checked in', `${marked.length - absent}/${reg.length}`, Users, '/attendance')}
              {tile('Late', late, Hourglass, '/attendance')}
              {tile('Absent', absent, AlertTriangle, '/attendance', absent > 0)}
              {tile('Not yet', notYet, ListTodo, '/attendance')}
              {welfare && (
                <div className="col-span-2 sm:col-span-4">
                  <Link href="/attendance#welfare" className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${supportOpen ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-600'}`}>
                    <HeartHandshake className="h-4 w-4" aria-hidden />
                    {supportOpen
                      ? `${supportOpen} ${supportOpen === 1 ? 'person needs' : 'people need'} a check-in from you (welfare)`
                      : 'No one is waiting for welfare support.'}
                  </Link>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* CEO / Directorate: company snapshot */}
      {isLeadership && stats && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="flex items-center gap-2 text-base"><LineChart className="h-4 w-4 text-brand-purple" /> Company snapshot</CardTitle>
            {sectionLink('/insights', 'Full insights')}
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {tile('People', sum('members'), Users)}
              {tile('Open tasks', sum('open_tasks'), ListTodo, '/insights')}
              {tile('In review', sum('in_review'), ClipboardCheck, '/insights')}
              {tile('Overdue', sum('overdue'), AlertTriangle, '/insights', sum('overdue') > 0)}
              {tile('Done (30 days)', sum('completed_30d'), CheckCircle2, '/insights')}
            </div>
            <div className="flex flex-wrap gap-2 text-sm">
              <Link href="/plans" className="inline-flex items-center gap-1.5 rounded-lg bg-purple-50 px-3 py-1.5 font-medium text-brand-purple hover:bg-purple-100">
                <FileText className="h-4 w-4" /> {reportsWaiting} weekly report{reportsWaiting === 1 ? '' : 's'} to read
              </Link>
              {reportsMissing > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-1.5 font-medium text-amber-800">
                  <Hourglass className="h-4 w-4" /> {reportsMissing} squad{reportsMissing === 1 ? '' : 's'} yet to submit this week
                </span>
              )}
            </div>
            {squadTable(statList, squadOf)}
          </CardContent>
        </Card>
      )}

      {/* Squad leaders / managers: their own squad(s) */}
      {!(access.level && access.level <= 2) && mySquadStats.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="flex items-center gap-2 text-base"><Users className="h-4 w-4 text-brand-purple" /> {mySquadStats.length === 1 ? 'Your squad' : 'Your squads'}</CardTitle>
            {sectionLink('/plans', 'Weekly plan')}
          </CardHeader>
          <CardContent className="space-y-4">
            {mySquadStats.map(s => {
              const q = squadOf(s.squad_id)
              return (
                <div key={s.squad_id} className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-gray-900">Squad {q?.number}: {q?.name}</p>
                    <span className="flex items-center gap-1.5 text-xs text-gray-500">This week&apos;s plan {reportBadge(s.report_status)}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {tile('Members', s.members, Users)}
                    {tile('Open', s.open_tasks, ListTodo, '/insights')}
                    {tile('In review', s.in_review, ClipboardCheck, '/reviews')}
                    {tile('Overdue', s.overdue, AlertTriangle, '/insights', s.overdue > 0)}
                    {tile('Done (30 days)', s.completed_30d, CheckCircle2)}
                  </div>
                  {(!s.report_status || s.report_status === 'draft') && (
                    <Link href="/plans" className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
                      <FileText className="h-4 w-4" /> This week&apos;s squad plan isn&apos;t submitted yet. Submit it now
                    </Link>
                  )}
                </div>
              )
            })}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function squadTable(stats: SquadStat[], squadOf: (id: string) => Squad | undefined) {
  if (stats.length === 0) return null
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[520px] text-sm">
        <caption className="sr-only">Squads at a glance</caption>
        <thead className="bg-gray-50 text-left text-xs text-gray-500">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">Squad</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Open</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">In review</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Overdue</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Done 30d</th>
            <th scope="col" className="px-3 py-2 font-medium">Weekly plan</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {stats.map(s => {
            const q = squadOf(s.squad_id)
            return (
              <tr key={s.squad_id}>
                <td className="px-3 py-2 font-medium text-gray-900">{q ? `${q.number}. ${q.name}` : 'Squad'}</td>
                <td className="px-3 py-2 text-right tabular-nums">{s.open_tasks}</td>
                <td className="px-3 py-2 text-right tabular-nums">{s.in_review}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${s.overdue > 0 ? 'font-semibold text-red-700' : ''}`}>
                  {s.overdue > 0 && <AlertTriangle className="mr-1 inline h-3.5 w-3.5" aria-label="Overdue" />}{s.overdue}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{s.completed_30d}</td>
                <td className="px-3 py-2">{reportBadge(s.report_status)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
