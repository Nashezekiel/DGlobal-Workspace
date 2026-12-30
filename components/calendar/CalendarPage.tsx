'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { CalendarPlus, ChevronLeft, ChevronRight, ClipboardList, Loader2, MapPin, Trash2, Vote } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useActionDialog } from '@/components/ActionDialog'
import { useMyAccess } from '@/lib/access'

type Kind = 'event' | 'meeting' | 'holiday' | 'deadline' | 'training'

interface CalEvent {
  id: string
  title: string
  details: string
  kind: Kind
  starts_on: string
  ends_on: string
  start_time: string | null
  end_time: string | null
  location: string | null
  squad_id: string | null
  created_by: string | null
}

type Squad = { id: string; number: number; name: string; leader_id: string | null; manager_id: string | null }

/** One thing shown on a day. */
interface Item {
  key: string
  day: string
  title: string
  sub?: string
  tone: 'event' | 'meeting' | 'holiday' | 'deadline' | 'training' | 'task' | 'election'
  href?: string
  event?: CalEvent
}

const KIND_LABEL: Record<Kind, string> = {
  event: 'Event', meeting: 'Meeting', holiday: 'Holiday', deadline: 'Key date', training: 'Training',
}

// Light fills + dark text so every chip reads well; the label always says what it is.
const TONE: Record<Item['tone'], string> = {
  event: 'bg-purple-100 text-purple-900',
  meeting: 'bg-blue-100 text-blue-900',
  holiday: 'bg-green-100 text-green-900',
  deadline: 'bg-amber-100 text-amber-900',
  training: 'bg-teal-100 text-teal-900',
  task: 'bg-gray-100 text-gray-800',
  election: 'bg-yellow-100 text-yellow-900',
}

const DOT: Record<Item['tone'], string> = {
  event: 'bg-purple-500', meeting: 'bg-blue-500', holiday: 'bg-green-500', deadline: 'bg-amber-500',
  training: 'bg-teal-500', task: 'bg-gray-400', election: 'bg-yellow-500',
}

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const fromIso = (s: string) => new Date(`${s}T12:00:00`)
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }

function monthGrid(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1, 12)
  const start = addDays(first, -((first.getDay() + 6) % 7))
  return Array.from({ length: 42 }, (_, i) => addDays(start, i))
}

const longDate = (s: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(fromIso(s))

const EMPTY_FORM = { title: '', details: '', kind: 'event' as Kind, starts_on: '', ends_on: '', start_time: '', location: '', audience: 'all' }

function chip(i: Item, compact: boolean) {
  const body = (
    <span className={`block truncate rounded px-1.5 py-0.5 text-[11px] font-medium ${TONE[i.tone]}`} title={i.title}>
      {compact ? i.title : `${i.sub ? `${i.sub} · ` : ''}${i.title}`}
    </span>
  )
  return i.href ? <Link key={i.key} href={i.href}>{body}</Link> : <span key={i.key}>{body}</span>
}

export function CalendarPage({ isAdmin }: { isAdmin: boolean }) {
  const access = useMyAccess()
  const [userId, setUserId] = useState<string | null>(null)
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1, 12) })
  const [selected, setSelected] = useState(() => iso(new Date()))
  const [events, setEvents] = useState<CalEvent[]>([])
  const [tasks, setTasks] = useState<Item[]>([])
  const [elections, setElections] = useState<Item[]>([])
  const [bookings, setBookings] = useState<Item[]>([])
  const [squads, setSquads] = useState<Squad[]>([])
  const [loading, setLoading] = useState(true)
  const [notReady, setNotReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const { confirm, dialog } = useActionDialog()

  const grid = useMemo(() => monthGrid(month), [month])
  const from = iso(grid[0])
  const to = iso(grid[grid.length - 1])

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    setUserId(user?.id ?? null)
    let taskQuery = supabase.from('tasks')
      .select('id, title, due_date, status, assigned_to')
      .gte('due_date', from).lte('due_date', to)
      .in('status', ['pending', 'in_progress', 'under_review', 'rejected'])
      .limit(300)
    if (!isAdmin && user) taskQuery = taskQuery.or(`assigned_to.eq.${user.id},assigned_to.is.null`)
    const [e, t, el, s, bk] = await Promise.all([
      supabase.from('calendar_events').select('*').lte('starts_on', to).gte('ends_on', from).order('starts_on').order('start_time', { nullsFirst: true }),
      taskQuery,
      supabase.from('cohort_elections').select('id, term_month, closes_on, status').gte('closes_on', from).lte('closes_on', to),
      supabase.from('org_squads').select('id, number, name, leader_id, manager_id').order('number'),
      // Only people who can see bookings get rows back (database rules)
      supabase.from('meeting_bookings').select('id, topic, name, scheduled_at, status')
        .gte('scheduled_at', `${from}T00:00:00+01:00`).lte('scheduled_at', `${to}T23:59:59+01:00`)
        .in('status', ['confirmed', 'completed']),
    ])
    if (e.error) {
      if (/does not exist|schema cache/i.test(e.error.message)) setNotReady(true)
      else setError("We couldn't load the calendar.")
      setLoading(false)
      return
    }
    setEvents((e.data || []) as CalEvent[])
    setTasks(((t.data || []) as { id: string; title: string; due_date: string }[]).map(x => ({
      key: `t-${x.id}`, day: x.due_date, title: x.title, sub: 'Due', tone: 'task' as const,
      href: isAdmin ? '/admin/tasks/status' : '/my-tasks',
    })))
    setElections(((el.data || []) as { id: string; closes_on: string }[]).map(x => ({
      key: `e-${x.id}`, day: x.closes_on, title: 'Cohort Lead election closes', tone: 'election' as const,
      href: isAdmin ? '/admin/elections' : '/elections',
    })))
    setSquads((s.data || []) as Squad[])
    setBookings(((bk.data || []) as { id: string; topic: string; name: string; scheduled_at: string }[]).map(b => ({
      key: `b-${b.id}`,
      day: new Date(b.scheduled_at).toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }),
      title: `${b.topic} · ${b.name}`,
      sub: new Date(b.scheduled_at).toLocaleTimeString('en-GB', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit' }),
      tone: 'meeting' as const,
      href: isAdmin ? '/admin/bookings' : '/bookings',
    })))
    setLoading(false)
  }, [from, to, isAdmin])

  useEffect(() => { load() }, [load])

  const squadName = (id: string | null) => {
    if (!id) return null
    const s = squads.find(q => q.id === id)
    return s ? `Squad ${s.number}` : 'Squad'
  }

  const byDay = useMemo(() => {
    const map: Record<string, Item[]> = {}
    const push = (i: Item) => { (map[i.day] ||= []).push(i) }
    for (const ev of events) {
      let d = fromIso(ev.starts_on)
      const end = fromIso(ev.ends_on)
      while (d <= end) {
        push({
          key: `c-${ev.id}-${iso(d)}`, day: iso(d), title: ev.title, tone: ev.kind, event: ev,
          sub: ev.start_time ? ev.start_time.slice(0, 5) : KIND_LABEL[ev.kind],
        })
        d = addDays(d, 1)
      }
    }
    bookings.forEach(push)
    elections.forEach(push)
    tasks.forEach(push)
    return map
  }, [events, tasks, elections, bookings])

  const canAdd = isAdmin || !!access?.can_announce || !!access?.is_people_lead || !!access?.oversees_squad
  const wideAudience = isAdmin || !!access?.is_people_lead
  const mySquads = wideAudience ? squads : squads.filter(s => userId && (s.leader_id === userId || s.manager_id === userId))

  const openForm = () => {
    setForm({ ...EMPTY_FORM, starts_on: selected, ends_on: selected, audience: wideAudience ? 'all' : (mySquads[0]?.id ?? 'all') })
    setShowForm(true)
  }

  const save = async () => {
    setError(null)
    if (form.title.trim().length < 2 || !form.starts_on) {
      setError('Add a title and a date.')
      return
    }
    const ends = form.ends_on && form.ends_on >= form.starts_on ? form.ends_on : form.starts_on
    setSaving(true)
    const { error: err } = await supabase.from('calendar_events').insert({
      title: form.title.trim(),
      details: form.details.trim(),
      kind: form.kind,
      starts_on: form.starts_on,
      ends_on: ends,
      start_time: form.start_time || null,
      location: form.location.trim() || null,
      squad_id: form.audience === 'all' ? null : form.audience,
      created_by: userId,
    })
    setSaving(false)
    if (err) {
      setError(/check constraint/i.test(err.message) ? 'An event can last up to 60 days.' : "We couldn't add it. You may only add events for your own squad.")
      return
    }
    setShowForm(false)
    setSelected(form.starts_on)
    load()
  }

  const remove = async (ev: CalEvent) => {
    const ok = await confirm({ title: 'Remove this event?', message: `"${ev.title}" will be taken off the calendar.`, confirmLabel: 'Remove', destructive: true })
    if (!ok) return
    const { error: err } = await supabase.from('calendar_events').delete().eq('id', ev.id)
    if (err) setError("We couldn't remove it.")
    else load()
  }

  const today = iso(new Date())
  const dayItems = byDay[selected] || []
  const upcoming = useMemo(
    () => events.filter(e => e.ends_on >= today).slice(0, 6),
    [events, today],
  )

  return (
    <div className="space-y-6">
      <PageHeader title="Calendar" subtitle="Meetings, events, holidays and due dates in one place." />
      {dialog}
      {notReady && <Card><CardContent className="p-6 text-gray-600">The calendar isn&apos;t set up yet.</CardContent></Card>}
      {error && <p role="alert" className="rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>}

      {!notReady && (
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() - 1, 1, 12))}>
                  <ChevronLeft className="h-5 w-5" />
                </Button>
                <CardTitle className="min-w-[150px] text-center text-lg">
                  {new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(month)}
                </CardTitle>
                <Button variant="ghost" size="icon" aria-label="Next month" onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() + 1, 1, 12))}>
                  <ChevronRight className="h-5 w-5" />
                </Button>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1, 12)); setSelected(iso(d)) }}>
                  Today
                </Button>
                {canAdd && (
                  <Button size="sm" onClick={openForm} className="bg-brand-purple text-white hover:bg-brand-purple/90">
                    <CalendarPlus className="mr-1.5 h-4 w-4" /> Add
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-brand-purple" /></div>
              ) : (
                <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border bg-gray-200 text-sm">
                  {WEEK.map(d => <div key={d} className="bg-gray-50 py-1.5 text-center text-xs font-semibold text-gray-500">{d}</div>)}
                  {grid.map(d => {
                    const key = iso(d)
                    const inMonth = d.getMonth() === month.getMonth()
                    const items = byDay[key] || []
                    const isSel = key === selected
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSelected(key)}
                        aria-label={`${longDate(key)}, ${items.length} item${items.length === 1 ? '' : 's'}`}
                        aria-pressed={isSel}
                        className={`min-h-[64px] sm:min-h-[92px] bg-white p-1 text-left align-top transition-colors hover:bg-purple-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-purple ${isSel ? 'ring-2 ring-inset ring-brand-purple' : ''} ${inMonth ? '' : 'bg-gray-50/70 text-gray-400'}`}
                      >
                        <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${key === today ? 'bg-brand-purple text-white' : ''}`}>
                          {d.getDate()}
                        </span>
                        <span className="mt-0.5 hidden space-y-0.5 sm:block">
                          {items.slice(0, 3).map(i => (
                            <span key={i.key} className={`block truncate rounded px-1 py-px text-[10.5px] font-medium ${TONE[i.tone]}`}>{i.title}</span>
                          ))}
                          {items.length > 3 && <span className="block px-1 text-[10px] text-gray-500">+{items.length - 3} more</span>}
                        </span>
                        {items.length > 0 && (
                          <span className="mt-1 flex gap-0.5 sm:hidden" aria-hidden>
                            {items.slice(0, 4).map(i => <span key={i.key} className={`h-1.5 w-1.5 rounded-full ${DOT[i.tone]}`} />)}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
              <div className="mt-3 flex flex-wrap gap-2 text-[11px]" aria-label="Colour key">
                {(['meeting', 'event', 'training', 'holiday', 'deadline'] as Kind[]).map(k => (
                  <span key={k} className={`rounded px-1.5 py-0.5 font-medium ${TONE[k]}`}>{KIND_LABEL[k]}</span>
                ))}
                <span className={`rounded px-1.5 py-0.5 font-medium ${TONE.task}`}>Task due</span>
                <span className={`rounded px-1.5 py-0.5 font-medium ${TONE.election}`}>Election</span>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-6">
            {showForm && canAdd && (
              <Card>
                <CardHeader><CardTitle className="text-base">Add to calendar</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="ev-title">Title</Label>
                    <Input id="ev-title" value={form.title} maxLength={160} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1.5">
                      <Label>Type</Label>
                      <Select value={form.kind} onValueChange={v => setForm(f => ({ ...f, kind: v as Kind }))}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {(Object.keys(KIND_LABEL) as Kind[]).map(k => <SelectItem key={k} value={k}>{KIND_LABEL[k]}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>For</Label>
                      <Select value={form.audience} onValueChange={v => setForm(f => ({ ...f, audience: v }))}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {wideAudience && <SelectItem value="all">Everyone</SelectItem>}
                          {mySquads.map(s => <SelectItem key={s.id} value={s.id}>Squad {s.number}: {s.name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="ev-start">From</Label>
                      <Input id="ev-start" type="date" value={form.starts_on} onChange={e => setForm(f => ({ ...f, starts_on: e.target.value }))} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ev-end">To</Label>
                      <Input id="ev-end" type="date" value={form.ends_on} min={form.starts_on} onChange={e => setForm(f => ({ ...f, ends_on: e.target.value }))} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="ev-time">Time (optional)</Label>
                      <Input id="ev-time" type="time" value={form.start_time} onChange={e => setForm(f => ({ ...f, start_time: e.target.value }))} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ev-loc">Where (optional)</Label>
                      <Input id="ev-loc" value={form.location} maxLength={120} onChange={e => setForm(f => ({ ...f, location: e.target.value }))} placeholder="Office 5 / Google Meet" />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ev-details">Details (optional)</Label>
                    <Textarea id="ev-details" rows={2} value={form.details} onChange={e => setForm(f => ({ ...f, details: e.target.value }))} />
                  </div>
                  <p className="text-xs text-gray-500">Everyone it&apos;s for gets an alert.</p>
                  <div className="flex gap-2">
                    <Button onClick={save} disabled={saving} className="bg-brand-purple text-white hover:bg-brand-purple/90">
                      {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save
                    </Button>
                    <Button variant="ghost" onClick={() => setShowForm(false)}>Cancel</Button>
                  </div>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader><CardTitle className="text-base">{longDate(selected)}</CardTitle></CardHeader>
              <CardContent>
                {dayItems.length === 0 ? (
                  <p className="text-sm text-gray-500">Nothing on this day.</p>
                ) : (
                  <ul className="space-y-3">
                    {dayItems.map(i => (
                      <li key={i.key} className="flex items-start gap-2">
                        <span className="mt-0.5 shrink-0">
                          {i.tone === 'task' ? <ClipboardList className="h-4 w-4 text-gray-500" /> : i.tone === 'election' ? <Vote className="h-4 w-4 text-yellow-700" /> : <span className={`block h-3 w-3 rounded-full ${DOT[i.tone]}`} />}
                        </span>
                        <div className="min-w-0 flex-1">
                          {i.href ? <Link href={i.href} className="font-medium text-gray-900 hover:underline">{i.title}</Link> : <p className="font-medium text-gray-900">{i.title}</p>}
                          <p className="text-xs text-gray-500">
                            {i.event
                              ? [KIND_LABEL[i.event.kind], i.event.start_time?.slice(0, 5), squadName(i.event.squad_id) || 'Everyone'].filter(Boolean).join(' · ')
                              : i.tone === 'task' ? 'Task due' : i.tone === 'meeting' ? `Booked meeting · ${i.sub}` : 'Election'}
                          </p>
                          {i.event?.location && <p className="flex items-center gap-1 text-xs text-gray-500"><MapPin className="h-3 w-3" />{i.event.location}</p>}
                          {i.event?.details && <p className="mt-1 whitespace-pre-wrap text-sm text-gray-700">{i.event.details}</p>}
                        </div>
                        {i.event && (isAdmin || i.event.created_by === userId) && (
                          <Button variant="ghost" size="icon" onClick={() => remove(i.event!)} aria-label={`Remove ${i.title}`} className="h-8 w-8 text-red-600 hover:bg-red-50">
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">Coming up</CardTitle></CardHeader>
              <CardContent>
                {upcoming.length === 0 ? (
                  <p className="text-sm text-gray-500">No events coming up this month.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {upcoming.map(e => (
                      <li key={e.id}>
                        <button type="button" className="w-full text-left" onClick={() => setSelected(e.starts_on < today ? today : e.starts_on)}>
                          {chip({ key: e.id, day: e.starts_on, title: e.title, tone: e.kind, sub: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(fromIso(e.starts_on)) }, false)}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  )
}
