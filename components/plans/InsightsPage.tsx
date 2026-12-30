'use client'

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ChevronDown, ChevronRight, Loader2, Users } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent } from '@/components/ui/card'
import { isMissingTable, POSITION_LABEL, UNIT_STYLE, type OrgSquad, type OrgUnit, type Position } from '@/lib/org'

interface SquadStat {
  squad_id: string
  members: number
  open_tasks: number
  in_review: number
  completed_30d: number
  overdue: number
  report_status: 'draft' | 'submitted' | 'acknowledged' | null
}

interface PersonStat {
  user_id: string
  name: string
  squad_position: Position
  open_tasks: number
  in_review: number
  completed_30d: number
  overdue: number
}

// Validated categorical slots (light surface): open, in review, done
const SERIES = [
  { key: 'open_tasks', label: 'Open', color: '#7650aa' },
  { key: 'in_review', label: 'In review', color: '#c48407' },
  { key: 'completed_30d', label: 'Done (30 days)', color: '#1f9486' },
] as const

const REPORT_LABEL = { draft: 'Report in draft', submitted: 'Report in', acknowledged: 'Report acknowledged' }

function StackedBar({ values, max, label }: { values: number[]; max: number; label: string }) {
  const total = values.reduce((a, b) => a + b, 0)
  if (total === 0) return <div className="h-3 w-full rounded bg-gray-100" aria-label={`${label}: no tasks`} />
  return (
    <div className="flex h-3 w-full gap-[2px]" role="img" aria-label={`${label}: ${SERIES.map((s, i) => `${values[i]} ${s.label.toLowerCase()}`).join(', ')}`}>
      {values.map((v, i) => v > 0 && (
        <div
          key={SERIES[i].key}
          title={`${SERIES[i].label}: ${v}`}
          className="h-full first:rounded-l last:rounded-r transition-opacity hover:opacity-80"
          style={{ width: `${(v / max) * 100}%`, backgroundColor: SERIES[i].color, minWidth: 4 }}
        />
      ))}
    </div>
  )
}

/** Squad and unit numbers for Level 1–2, the allowed, and managers (their own squads). */
export function InsightsPage({ isAdmin }: { isAdmin: boolean }) {
  const [units, setUnits] = useState<OrgUnit[]>([])
  const [squads, setSquads] = useState<OrgSquad[]>([])
  const [stats, setStats] = useState<SquadStat[]>([])
  const [people, setPeople] = useState<Record<string, PersonStat[] | 'loading'>>({})
  const [openSquad, setOpenSquad] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [notReady, setNotReady] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [u, s, st] = await Promise.all([
      supabase.from('org_units').select('id, name, tagline, color, sort_order').order('sort_order'),
      supabase.from('org_squads').select('id, unit_id, number, name, description, status, manager_id, leader_id').order('number'),
      supabase.rpc('dgg_squad_stats'),
    ])
    if (isMissingTable(s.error) || /does not exist|schema cache/i.test(st.error?.message || '')) {
      setNotReady(true)
    } else if (u.error || s.error || st.error) {
      setError("We couldn't load insights. Please refresh the page.")
    } else {
      setUnits((u.data || []) as OrgUnit[])
      setSquads((s.data || []) as OrgSquad[])
      setStats((st.data || []) as SquadStat[])
    }
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const statById = useMemo(() => Object.fromEntries(stats.map(s => [s.squad_id, s])), [stats])
  const visibleSquads = squads.filter(s => statById[s.id])
  const max = Math.max(1, ...stats.map(s => s.open_tasks + s.in_review + s.completed_30d))

  const totals = stats.reduce(
    (a, s) => ({
      members: a.members + s.members, open: a.open + s.open_tasks, review: a.review + s.in_review,
      done: a.done + s.completed_30d, overdue: a.overdue + s.overdue,
      reports: a.reports + (s.report_status === 'submitted' || s.report_status === 'acknowledged' ? 1 : 0),
    }),
    { members: 0, open: 0, review: 0, done: 0, overdue: 0, reports: 0 }
  )

  const toggleSquad = async (id: string) => {
    if (openSquad === id) { setOpenSquad(null); return }
    setOpenSquad(id)
    if (people[id]) return
    setPeople(p => ({ ...p, [id]: 'loading' }))
    const { data } = await supabase.rpc('dgg_squad_people', { p_squad: id })
    setPeople(p => ({ ...p, [id]: (data || []) as PersonStat[] }))
  }

  if (loading) {
    return <div className="flex items-center justify-center py-24 text-gray-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading insights…</div>
  }

  const tiles = [
    { label: 'People in squads', value: totals.members },
    { label: 'Open tasks', value: totals.open },
    { label: 'Waiting for review', value: totals.review },
    { label: 'Done in 30 days', value: totals.done },
  ]

  return (
    <div className="space-y-6">
      <PageHeader title="Insights" subtitle="How each squad and unit is doing" />
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {notReady && <Card><CardContent className="p-6 text-gray-600">Insights aren&apos;t set up yet. Please check back soon.</CardContent></Card>}
      {!notReady && !error && visibleSquads.length === 0 && (
        <Card><CardContent className="p-6 text-gray-600">You don&apos;t have any squads to see yet.</CardContent></Card>
      )}

      {visibleSquads.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            {tiles.map(t => (
              <Card key={t.label}><CardContent className="p-4">
                <p className="text-xs font-medium text-gray-500">{t.label}</p>
                <p className="mt-1 text-2xl font-bold text-gray-900">{t.value}</p>
              </CardContent></Card>
            ))}
            <Card className={totals.overdue > 0 ? 'border-red-200 bg-red-50' : ''}><CardContent className="p-4">
              <p className="flex items-center gap-1 text-xs font-medium text-gray-600">
                <AlertTriangle className={`h-3.5 w-3.5 ${totals.overdue > 0 ? 'text-red-600' : 'text-gray-400'}`} /> Overdue
              </p>
              <p className="mt-1 text-2xl font-bold text-gray-900">{totals.overdue}</p>
            </CardContent></Card>
            <Card><CardContent className="p-4">
              <p className="text-xs font-medium text-gray-500">Weekly reports in</p>
              <p className="mt-1 text-2xl font-bold text-gray-900">{totals.reports}<span className="text-base font-medium text-gray-400"> / {visibleSquads.length}</span></p>
            </CardContent></Card>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-gray-600" aria-label="Legend">
            {SERIES.map(s => (
              <span key={s.key} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: s.color }} />{s.label}
              </span>
            ))}
            <span className="flex items-center gap-1.5"><AlertTriangle className="h-3.5 w-3.5 text-red-600" /> Overdue (past due date, not done)</span>
          </div>

          {units.map(unit => {
            const list = visibleSquads.filter(s => s.unit_id === unit.id)
            if (list.length === 0) return null
            const style = UNIT_STYLE[unit.color]
            const u = list.reduce((a, s) => {
              const st = statById[s.id]
              return { open: a.open + st.open_tasks, review: a.review + st.in_review, done: a.done + st.completed_30d, overdue: a.overdue + st.overdue }
            }, { open: 0, review: 0, done: 0, overdue: 0 })
            return (
              <Card key={unit.id} className="overflow-hidden">
                <div className={`${style.header} flex flex-wrap items-center justify-between gap-2 px-4 py-3`}>
                  <div>
                    <p className={`font-extrabold ${style.text}`}>{unit.name}</p>
                    <p className={`text-xs ${style.sub}`}>{unit.tagline}</p>
                  </div>
                  <p className={`text-xs font-semibold ${style.text}`}>
                    {u.open} open · {u.review} in review · {u.done} done{u.overdue ? ` · ${u.overdue} overdue` : ''}
                  </p>
                </div>
                <CardContent className="p-0">
                  <table className="w-full text-sm">
                    <caption className="sr-only">{unit.name} squads</caption>
                    <thead className="bg-gray-50 text-left text-xs text-gray-500">
                      <tr>
                        <th scope="col" className="px-4 py-2 font-medium">Squad</th>
                        <th scope="col" className="hidden w-2/5 px-4 py-2 font-medium md:table-cell">Tasks</th>
                        <th scope="col" className="px-2 py-2 text-right font-medium">Open</th>
                        <th scope="col" className="px-2 py-2 text-right font-medium">Review</th>
                        <th scope="col" className="px-2 py-2 text-right font-medium">Done</th>
                        <th scope="col" className="px-4 py-2 text-right font-medium">Overdue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {list.map(squad => {
                        const st = statById[squad.id]
                        const open = openSquad === squad.id
                        const ppl = people[squad.id]
                        return (
                          <Fragment key={squad.id}>
                            <tr className="hover:bg-purple-50/40">
                              <td className="px-4 py-3">
                                <button type="button" onClick={() => toggleSquad(squad.id)} aria-expanded={open} className="flex items-start gap-1 text-left">
                                  {open ? <ChevronDown className="mt-0.5 h-4 w-4 text-gray-400" /> : <ChevronRight className="mt-0.5 h-4 w-4 text-gray-400" />}
                                  <span>
                                    <span className="font-semibold text-gray-900">{squad.number} · {squad.name}</span>
                                    <span className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                                      <span className="flex items-center gap-1"><Users className="h-3 w-3" />{st.members}</span>
                                      <span>{st.report_status ? REPORT_LABEL[st.report_status] : 'No report this week'}</span>
                                    </span>
                                  </span>
                                </button>
                              </td>
                              <td className="hidden px-4 py-3 md:table-cell">
                                <StackedBar values={[st.open_tasks, st.in_review, st.completed_30d]} max={max} label={squad.name} />
                              </td>
                              <td className="px-2 py-3 text-right tabular-nums text-gray-800">{st.open_tasks}</td>
                              <td className="px-2 py-3 text-right tabular-nums text-gray-800">{st.in_review}</td>
                              <td className="px-2 py-3 text-right tabular-nums text-gray-800">{st.completed_30d}</td>
                              <td className="px-4 py-3 text-right tabular-nums">
                                {st.overdue > 0
                                  ? <span className="inline-flex items-center gap-1 font-semibold text-red-700"><AlertTriangle className="h-3.5 w-3.5" />{st.overdue}</span>
                                  : <span className="text-gray-400">0</span>}
                              </td>
                            </tr>
                            {open && (
                              <tr>
                                <td colSpan={6} className="bg-gray-50 px-4 py-3">
                                  {ppl === 'loading' || !ppl ? (
                                    <p className="flex items-center gap-1 text-xs text-gray-500"><Loader2 className="h-3 w-3 animate-spin" /> Loading people…</p>
                                  ) : ppl.length === 0 ? (
                                    <p className="text-xs text-gray-500">No one in this squad yet.</p>
                                  ) : (
                                    <ul className="grid gap-2 sm:grid-cols-2">
                                      {ppl.map(p => (
                                        <li key={p.user_id} className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-xs">
                                          <span className="min-w-0">
                                            <span className="block truncate font-medium text-gray-900">{p.name}</span>
                                            <span className="text-gray-500">{POSITION_LABEL[p.squad_position] || 'Member'}</span>
                                          </span>
                                          <span className="shrink-0 tabular-nums text-gray-700">
                                            {p.open_tasks} open · {p.in_review} review · {p.completed_30d} done
                                            {p.overdue > 0 && <span className="ml-1 font-semibold text-red-700">· {p.overdue} overdue</span>}
                                          </span>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        )
                      })}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            )
          })}

          <p className="text-xs text-gray-500">
            Counts tasks assigned to people in each squad. {isAdmin ? <Link href="/admin/plans" className="font-medium text-brand-purple underline">See weekly plans</Link> : <Link href="/plans" className="font-medium text-brand-purple underline">See weekly plans</Link>}
          </p>
        </>
      )}
    </div>
  )
}
