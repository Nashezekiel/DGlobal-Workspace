'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CalendarClock, Check, CheckCircle2, Copy, ExternalLink, Globe, KeyRound, Loader2, Mail, MapPin, Pencil,
  Phone, PhoneCall, Plus, UserRound, Video, X,
} from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useMyAccess } from '@/lib/access'
import { PUBLIC_BOOKING_OPEN } from '@/lib/bookings'

type Status = 'new' | 'confirmed' | 'completed' | 'cancelled' | 'no_show'
type Source = 'website' | 'call' | 'manual' | 'lms'

interface Booking {
  id: string
  source: Source
  status: Status
  name: string
  email: string | null
  phone: string | null
  organisation: string | null
  topic: string
  message: string | null
  preferred_at: string | null
  scheduled_at: string | null
  duration_min: number
  meeting_link: string | null
  location: string | null
  notes: string | null
  assigned_to: string | null
  created_by: string | null
  created_at: string
}

interface Person { id: string; name: string; level: number | null; granted: boolean }

const BOOK_URL = 'https://workspace.dglobalgrowthfield.com/book'

const STATUS: Record<Status, { label: string; cls: string }> = {
  new: { label: 'New request', cls: 'bg-brand-gold/20 text-[#7a5200]' },
  confirmed: { label: 'Confirmed', cls: 'bg-purple-50 text-brand-purple' },
  completed: { label: 'Done', cls: 'bg-green-50 text-green-700' },
  cancelled: { label: 'Cancelled', cls: 'bg-gray-100 text-gray-600' },
  no_show: { label: 'No-show', cls: 'bg-red-50 text-red-700' },
}

const SOURCE: Record<Source, { label: string; Icon: typeof Globe }> = {
  website: { label: 'Website', Icon: Globe },
  call: { label: 'Phone call', Icon: PhoneCall },
  manual: { label: 'Added by team', Icon: UserRound },
  lms: { label: 'From the LMS', Icon: Globe },
}

type View = 'requests' | 'upcoming' | 'past' | 'all'

/** ISO -> "YYYY-MM-DDTHH:mm" in Lagos time, for datetime-local inputs. */
function toLagosInput(iso: string | null) {
  if (!iso) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso))
  const g = (t: string) => parts.find(p => p.type === t)?.value || ''
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}`
}
const fromLagosInput = (v: string) => (v ? new Date(`${v}:00+01:00`).toISOString() : null)
const niceWhen = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : null

const EMPTY_NEW = {
  source: 'call' as Source, name: '', email: '', phone: '', organisation: '', topic: '', when: '', duration: '30',
  link: '', location: '', host: 'none', notes: '',
}

interface EditState { scheduled: string; duration: string; link: string; location: string; host: string; status: Status; notes: string }

export function BookingsPage({ isAdmin }: { isAdmin: boolean }) {
  const access = useMyAccess()
  const [userId, setUserId] = useState<string | null>(null)
  const [items, setItems] = useState<Booking[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [loading, setLoading] = useState(true)
  const [notReady, setNotReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [view, setView] = useState<View>('requests')
  const [showNew, setShowNew] = useState(false)
  const [form, setForm] = useState(EMPTY_NEW)
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [edit, setEdit] = useState<EditState | null>(null)
  const [copied, setCopied] = useState(false)
  const [showAccess, setShowAccess] = useState(false)

  const canManage = isAdmin || (access?.level != null && access.level <= 3) || !!people.find(p => p.id === userId)?.granted
  const canGrant = isAdmin || !!access?.can_grant_bookings

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    setUserId(user?.id ?? null)
    const [b, dir, pos] = await Promise.all([
      supabase.from('meeting_bookings').select('*').order('created_at', { ascending: false }).limit(500),
      supabase.from('profile_directory').select('id, display_name, role').neq('role', 'admin').order('display_name'),
      supabase.from('org_positions').select('user_id, level, can_manage_bookings'),
    ])
    if (b.error) {
      if (/does not exist|schema cache/i.test(b.error.message)) setNotReady(true)
      else setError("We couldn't load bookings.")
      setLoading(false)
      return
    }
    const posMap = new Map(((pos.data || []) as { user_id: string; level: number | null; can_manage_bookings: boolean | null }[]).map(p => [p.user_id, p]))
    setItems((b.data || []) as Booking[])
    setPeople(((dir.data || []) as { id: string; display_name: string | null }[]).map(d => ({
      id: d.id,
      name: d.display_name || 'Staff member',
      level: posMap.get(d.id)?.level ?? null,
      granted: !!posMap.get(d.id)?.can_manage_bookings,
    })))
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const nameOf = (id: string | null) => (id ? people.find(p => p.id === id)?.name || 'Staff member' : null)

  const now = Date.now()
  const lists = useMemo(() => {
    const when = (b: Booking) => new Date(b.scheduled_at || b.preferred_at || b.created_at).getTime()
    const requests = items.filter(b => b.status === 'new').sort((a, b) => when(a) - when(b))
    const upcoming = items.filter(b => b.status === 'confirmed' && (!b.scheduled_at || new Date(b.scheduled_at).getTime() >= now - 60 * 60 * 1000)).sort((a, b) => when(a) - when(b))
    const past = items.filter(b => !requests.includes(b) && !upcoming.includes(b)).sort((a, b) => when(b) - when(a))
    return { requests, upcoming, past, all: items }
  }, [items, now])

  const shown = lists[view]

  const addBooking = async () => {
    setError(null)
    setNotice(null)
    if (form.name.trim().length < 2 || form.topic.trim().length < 2) return setError('Add the person’s name and what the meeting is about.')
    if (!form.email.trim() && !form.phone.trim()) return setError('Add an email or phone number.')
    if (form.link && !/^https:\/\//i.test(form.link.trim())) return setError('The meeting link must start with https://')
    setSaving(true)
    const scheduled = fromLagosInput(form.when)
    const { error: err } = await supabase.from('meeting_bookings').insert({
      source: form.source,
      status: scheduled ? 'confirmed' : 'new',
      name: form.name.trim(),
      email: form.email.trim().toLowerCase() || null,
      phone: form.phone.trim() || null,
      organisation: form.organisation.trim() || null,
      topic: form.topic.trim(),
      scheduled_at: scheduled,
      duration_min: Number(form.duration) || 30,
      meeting_link: form.link.trim() || null,
      location: form.location.trim() || null,
      assigned_to: form.host === 'none' ? null : form.host,
      notes: form.notes.trim() || null,
      created_by: userId,
    })
    setSaving(false)
    if (err) return setError(/email_check/.test(err.message) ? 'Please check the email address.' : "We couldn't save the meeting.")
    setForm(EMPTY_NEW)
    setShowNew(false)
    setNotice('Meeting saved. Admin and leaders have been alerted.')
    setView(scheduled ? 'upcoming' : 'requests')
    load()
  }

  const startEdit = (b: Booking) => {
    setEditing(b.id)
    setEdit({
      scheduled: toLagosInput(b.scheduled_at || b.preferred_at),
      duration: String(b.duration_min),
      link: b.meeting_link || '',
      location: b.location || '',
      host: b.assigned_to || 'none',
      status: b.status === 'new' ? 'confirmed' : b.status,
      notes: b.notes || '',
    })
  }

  const saveEdit = async (b: Booking) => {
    if (!edit) return
    setError(null)
    if (edit.link && !/^https:\/\//i.test(edit.link.trim())) return setError('The meeting link must start with https://')
    if (edit.status === 'confirmed' && !edit.scheduled) return setError('Pick a date and time to confirm the meeting.')
    setSaving(true)
    const patch: Record<string, unknown> = {
      scheduled_at: fromLagosInput(edit.scheduled),
      duration_min: Number(edit.duration) || 30,
      meeting_link: edit.link.trim() || null,
      location: edit.location.trim() || null,
      status: edit.status,
      notes: edit.notes.trim() || null,
    }
    if (canManage) patch.assigned_to = edit.host === 'none' ? null : edit.host
    const { error: err } = await supabase.from('meeting_bookings').update(patch).eq('id', b.id)
    setSaving(false)
    if (err) return setError("We couldn't update the meeting.")
    setEditing(null)
    setEdit(null)
    load()
  }

  const quick = async (b: Booking, status: Status) => {
    const { error: err } = await supabase.from('meeting_bookings').update({ status }).eq('id', b.id)
    if (err) setError("We couldn't update the meeting.")
    else load()
  }

  const toggleAccess = async (p: Person, on: boolean) => {
    setError(null)
    const { error: err } = await supabase.rpc('dgg_set_booking_access', { p_user: p.id, p_on: on })
    if (err) setError(err.message.includes('cannot') || err.message.includes('Only') ? err.message : "We couldn't change that permission.")
    else load()
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(BOOK_URL)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setNotice(`Booking link: ${BOOK_URL}`)
    }
  }

  const hostOptions = people.filter(p => p.level !== null)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bookings"
        subtitle="Every meeting in one place. The team adds meetings booked by phone (key 5), on the LMS or in person; Admin and Levels 1–3 see them all. Confirmed meetings also show on the Calendar."
      />

      {notReady && <Card><CardContent className="p-6 text-gray-600">Bookings aren&apos;t set up yet.</CardContent></Card>}
      {error && <p role="alert" className="rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-md bg-green-50 px-4 py-2 text-sm text-green-700">{notice}</p>}

      {!notReady && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <Button onClick={() => setShowNew(s => !s)} className="bg-brand-purple text-white hover:bg-brand-purple/90">
                <Plus className="mr-1.5 h-4 w-4" /> Add meeting
              </Button>
            )}
            {canManage && PUBLIC_BOOKING_OPEN && (
              <Button variant="outline" onClick={copyLink} className="border-brand-purple text-brand-purple">
                {copied ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}
                {copied ? 'Copied' : 'Copy website booking link'}
              </Button>
            )}
            {canGrant && (
              <Button variant="outline" onClick={() => setShowAccess(s => !s)}>
                <KeyRound className="mr-1.5 h-4 w-4" /> Who can manage bookings
              </Button>
            )}
          </div>

          {showAccess && canGrant && (
            <Card>
              <CardHeader><CardTitle className="text-base">Who can manage bookings</CardTitle></CardHeader>
              <CardContent>
                <p className="mb-3 text-sm text-gray-600">Admin and Levels 1–3 can always see and add meetings. Turn this on for anyone else who takes bookings, for example front desk.</p>
                <ul className="divide-y">
                  {people.map(p => {
                    const auto = p.level !== null && p.level <= 3
                    return (
                      <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                        <span className="font-medium text-gray-900">{p.name}{p.level ? <span className="ml-2 text-xs font-normal text-gray-500">Level {p.level}</span> : null}</span>
                        {auto ? (
                          <span className="text-xs text-gray-500">Always (Level 1–3)</span>
                        ) : p.id === userId ? (
                          <span className="text-xs text-gray-400">You</span>
                        ) : (
                          <Switch checked={p.granted} onCheckedChange={v => toggleAccess(p, v)} aria-label={`Booking access for ${p.name}`} disabled={p.level === null} />
                        )}
                      </li>
                    )
                  })}
                </ul>
              </CardContent>
            </Card>
          )}

          {showNew && canManage && (
            <Card>
              <CardHeader><CardTitle className="text-base">Add a meeting</CardTitle></CardHeader>
              <CardContent className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Came in by</Label>
                  <Select value={form.source} onValueChange={v => setForm(f => ({ ...f, source: v as Source }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="call">Phone call (key 5)</SelectItem>
                      <SelectItem value="lms">LMS / main website</SelectItem>
                      <SelectItem value="manual">Other (in person, email, WhatsApp)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nb-name">Their name *</Label>
                  <Input id="nb-name" value={form.name} maxLength={120} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nb-phone">Phone</Label>
                  <Input id="nb-phone" type="tel" value={form.phone} maxLength={40} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nb-email">Email</Label>
                  <Input id="nb-email" type="email" value={form.email} maxLength={200} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nb-org">Organisation (optional)</Label>
                  <Input id="nb-org" value={form.organisation} maxLength={160} onChange={e => setForm(f => ({ ...f, organisation: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nb-topic">About *</Label>
                  <Input id="nb-topic" value={form.topic} maxLength={200} onChange={e => setForm(f => ({ ...f, topic: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nb-when">Date &amp; time (Lagos)</Label>
                  <Input id="nb-when" type="datetime-local" value={form.when} onChange={e => setForm(f => ({ ...f, when: e.target.value }))} />
                  <p className="text-xs text-gray-500">Leave empty if the time isn&apos;t agreed yet.</p>
                </div>
                <div className="space-y-1.5">
                  <Label>Length</Label>
                  <Select value={form.duration} onValueChange={v => setForm(f => ({ ...f, duration: v }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {['15', '30', '45', '60', '90', '120'].map(d => <SelectItem key={d} value={d}>{d} minutes</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nb-link">Meeting link (optional)</Label>
                  <Input id="nb-link" value={form.link} maxLength={500} placeholder="https://meet.google.com/..." onChange={e => setForm(f => ({ ...f, link: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nb-loc">Place (optional)</Label>
                  <Input id="nb-loc" value={form.location} maxLength={200} placeholder="Office 5 / Zoom" onChange={e => setForm(f => ({ ...f, location: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label>Host</Label>
                  <Select value={form.host} onValueChange={v => setForm(f => ({ ...f, host: v }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Not decided yet</SelectItem>
                      {hostOptions.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5 md:col-span-2">
                  <Label htmlFor="nb-notes">Notes for the team (optional)</Label>
                  <Textarea id="nb-notes" rows={2} value={form.notes} maxLength={3000} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
                </div>
                <div className="flex gap-2 md:col-span-2">
                  <Button onClick={addBooking} disabled={saving} className="bg-brand-purple text-white hover:bg-brand-purple/90">
                    {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save meeting
                  </Button>
                  <Button variant="ghost" onClick={() => setShowNew(false)}>Cancel</Button>
                </div>
              </CardContent>
            </Card>
          )}

          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Bookings">
            {([
              ['requests', 'New requests', lists.requests.length],
              ['upcoming', 'Upcoming', lists.upcoming.length],
              ['past', 'Past', lists.past.length],
              ['all', 'All', lists.all.length],
            ] as [View, string, number][]).map(([v, label, n]) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={`rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${view === v ? 'bg-brand-purple text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-purple-50'}`}
              >
                {label} <span className={`ml-1 text-xs ${view === v ? 'text-white/80' : 'text-gray-400'}`}>{n}</span>
              </button>
            ))}
          </div>

          {loading ? (
            <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-brand-purple" /></div>
          ) : shown.length === 0 ? (
            <Card><CardContent className="py-10 text-center text-sm text-gray-500">Nothing here yet.</CardContent></Card>
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {shown.map(b => {
                const S = SOURCE[b.source]
                const isEditing = editing === b.id && edit
                const host = nameOf(b.assigned_to)
                return (
                  <Card key={b.id} className={b.status === 'new' ? 'border-brand-gold/60' : ''}>
                    <CardContent className="space-y-3 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-gray-900">{b.topic}</p>
                          <p className="text-sm text-gray-600">{b.name}{b.organisation ? ` · ${b.organisation}` : ''}</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS[b.status].cls}`}>{STATUS[b.status].label}</span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-gray-50 px-2 py-0.5 text-[11px] text-gray-600"><S.Icon className="h-3 w-3" />{S.label}</span>
                        </div>
                      </div>

                      <div className="grid gap-1 text-sm text-gray-700">
                        {b.scheduled_at ? (
                          <p className="flex items-center gap-1.5 font-medium"><CalendarClock className="h-4 w-4 text-brand-purple" /> {niceWhen(b.scheduled_at)} · {b.duration_min} min</p>
                        ) : b.preferred_at ? (
                          <p className="flex items-center gap-1.5"><CalendarClock className="h-4 w-4 text-gray-400" /> Prefers {niceWhen(b.preferred_at)}</p>
                        ) : (
                          <p className="flex items-center gap-1.5 text-gray-500"><CalendarClock className="h-4 w-4" /> Time not set</p>
                        )}
                        {b.phone && <a href={`tel:${b.phone}`} className="flex items-center gap-1.5 hover:text-brand-purple"><Phone className="h-4 w-4 text-gray-400" /> {b.phone}</a>}
                        {b.email && <a href={`mailto:${b.email}`} className="flex items-center gap-1.5 break-all hover:text-brand-purple"><Mail className="h-4 w-4 text-gray-400" /> {b.email}</a>}
                        {b.location && <p className="flex items-center gap-1.5"><MapPin className="h-4 w-4 text-gray-400" /> {b.location}</p>}
                        <p className="flex items-center gap-1.5"><UserRound className="h-4 w-4 text-gray-400" /> Host: {host || <span className="text-gray-500">not decided</span>}</p>
                        {b.message && <p className="whitespace-pre-wrap rounded-md bg-gray-50 p-2 text-sm text-gray-700">{b.message}</p>}
                        {b.notes && <p className="whitespace-pre-wrap rounded-md bg-purple-50/60 p-2 text-xs text-gray-700"><span className="font-semibold">Team notes: </span>{b.notes}</p>}
                      </div>

                      {isEditing ? (
                        <div className="grid gap-2 rounded-lg border border-purple-100 bg-purple-50/40 p-3 sm:grid-cols-2">
                          <div className="space-y-1">
                            <Label htmlFor={`e-when-${b.id}`} className="text-xs">Date &amp; time (Lagos)</Label>
                            <Input id={`e-when-${b.id}`} type="datetime-local" value={edit.scheduled} onChange={e => setEdit({ ...edit, scheduled: e.target.value })} />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">Status</Label>
                            <Select value={edit.status} onValueChange={v => setEdit({ ...edit, status: v as Status })}>
                              <SelectTrigger><SelectValue /></SelectTrigger>
                              <SelectContent>
                                {(Object.keys(STATUS) as Status[]).map(s => <SelectItem key={s} value={s}>{STATUS[s].label}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`e-link-${b.id}`} className="text-xs">Meeting link</Label>
                            <Input id={`e-link-${b.id}`} value={edit.link} placeholder="https://..." onChange={e => setEdit({ ...edit, link: e.target.value })} />
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`e-loc-${b.id}`} className="text-xs">Place</Label>
                            <Input id={`e-loc-${b.id}`} value={edit.location} onChange={e => setEdit({ ...edit, location: e.target.value })} />
                          </div>
                          {canManage && (
                            <div className="space-y-1">
                              <Label className="text-xs">Host</Label>
                              <Select value={edit.host} onValueChange={v => setEdit({ ...edit, host: v })}>
                                <SelectTrigger><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="none">Not decided yet</SelectItem>
                                  {hostOptions.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                                </SelectContent>
                              </Select>
                            </div>
                          )}
                          <div className="space-y-1">
                            <Label className="text-xs">Length</Label>
                            <Select value={edit.duration} onValueChange={v => setEdit({ ...edit, duration: v })}>
                              <SelectTrigger><SelectValue /></SelectTrigger>
                              <SelectContent>
                                {['15', '30', '45', '60', '90', '120'].map(d => <SelectItem key={d} value={d}>{d} minutes</SelectItem>)}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1 sm:col-span-2">
                            <Label htmlFor={`e-notes-${b.id}`} className="text-xs">Team notes</Label>
                            <Textarea id={`e-notes-${b.id}`} rows={2} value={edit.notes} onChange={e => setEdit({ ...edit, notes: e.target.value })} />
                          </div>
                          <div className="flex gap-2 sm:col-span-2">
                            <Button size="sm" onClick={() => saveEdit(b)} disabled={saving} className="bg-brand-purple text-white hover:bg-brand-purple/90">
                              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Save
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => { setEditing(null); setEdit(null) }}>Cancel</Button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {b.meeting_link && (
                            <a href={b.meeting_link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-md bg-brand-purple px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-purple/90">
                              <Video className="h-4 w-4" /> Join <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                          <Button size="sm" variant="outline" onClick={() => startEdit(b)}>
                            <Pencil className="mr-1.5 h-4 w-4" /> {b.status === 'new' ? 'Confirm & schedule' : 'Edit'}
                          </Button>
                          {b.status === 'confirmed' && (
                            <>
                              <Button size="sm" variant="outline" onClick={() => quick(b, 'completed')} className="text-green-700">
                                <CheckCircle2 className="mr-1.5 h-4 w-4" /> Done
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => quick(b, 'no_show')}>No-show</Button>
                            </>
                          )}
                          {(b.status === 'new' || b.status === 'confirmed') && (
                            <Button size="sm" variant="ghost" onClick={() => quick(b, 'cancelled')} className="text-gray-600">
                              <X className="mr-1 h-4 w-4" /> Cancel
                            </Button>
                          )}
                        </div>
                      )}
                      <p className="text-[11px] text-gray-400">Received {new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' }).format(new Date(b.created_at))}</p>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </>
      )}
    </div>
  )
}
