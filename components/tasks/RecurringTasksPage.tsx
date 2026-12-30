'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Pause, Play, Plus, Repeat, Trash2, Zap } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useActionDialog } from '@/components/ActionDialog'

type Frequency = 'daily' | 'weekly' | 'monthly'

interface Template {
  id: string
  title: string
  description: string
  priority: 'low' | 'medium' | 'high'
  assigned_to: string | null
  assigned_role: 'worker' | 'any' | null
  frequency: Frequency
  weekday: number | null
  month_day: number | null
  due_in_days: number
  skip_weekends: boolean
  active: boolean
  next_run_on: string
  last_run_on: string | null
}

type Person = { id: string; display_name: string | null }

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

const EMPTY_FORM = {
  title: '',
  description: '',
  priority: 'medium' as Template['priority'],
  target: 'all',
  frequency: 'weekly' as Frequency,
  weekday: '1',
  monthDay: '1',
  dueInDays: '0',
  skipWeekends: true,
}

function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

function scheduleText(t: Template) {
  if (t.frequency === 'daily') return t.skip_weekends ? 'Every weekday' : 'Every day'
  if (t.frequency === 'weekly') return `Every ${WEEKDAYS[(t.weekday || 1) - 1]}`
  return `Monthly on the ${ordinal(t.month_day || 1)}`
}

function niceDate(d: string | null) {
  if (!d) return '—'
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${d}T12:00:00`))
}

/** Admin: duties that repeat. The daily job (06:00 Lagos) creates each task and alerts the person. */
export function RecurringTasksPage() {
  const [items, setItems] = useState<Template[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [loading, setLoading] = useState(true)
  const [notReady, setNotReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [running, setRunning] = useState(false)
  const { confirm, dialog } = useActionDialog()

  const load = useCallback(async () => {
    const [t, p] = await Promise.all([
      supabase.from('task_templates').select('*').order('active', { ascending: false }).order('title'),
      supabase.from('profile_directory').select('id, display_name, role').neq('role', 'admin').order('display_name'),
    ])
    if (t.error) {
      if (/does not exist|schema cache/i.test(t.error.message)) setNotReady(true)
      else setError("We couldn't load recurring tasks.")
      setLoading(false)
      return
    }
    setItems((t.data || []) as Template[])
    setPeople((p.data || []) as Person[])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const nameOf = (id: string | null) => people.find(p => p.id === id)?.display_name || 'Staff member'

  const save = async () => {
    setError(null)
    setNotice(null)
    if (form.title.trim().length < 2) {
      setError('Give the task a title.')
      return
    }
    setSaving(true)
    const everyone = form.target === 'all'
    const { error: err } = await supabase.from('task_templates').insert({
      title: form.title.trim(),
      description: form.description.trim(),
      priority: form.priority,
      assigned_to: everyone ? null : form.target,
      assigned_role: everyone ? 'worker' : null,
      frequency: form.frequency,
      weekday: form.frequency === 'weekly' ? Number(form.weekday) : null,
      month_day: form.frequency === 'monthly' ? Number(form.monthDay) : null,
      due_in_days: Math.max(0, Math.min(60, Number(form.dueInDays) || 0)),
      skip_weekends: form.skipWeekends,
    })
    setSaving(false)
    if (err) {
      setError(/day of the/i.test(err.message) ? err.message : "We couldn't save it. Please check the details.")
      return
    }
    setForm(EMPTY_FORM)
    setNotice('Saved. It will be created automatically on its next date.')
    load()
  }

  const toggle = async (t: Template) => {
    const { error: err } = await supabase.from('task_templates').update({ active: !t.active }).eq('id', t.id)
    if (err) setError("We couldn't update it.")
    else load()
  }

  const remove = async (t: Template) => {
    const ok = await confirm({
      title: 'Delete this recurring task?',
      message: `"${t.title}" will stop repeating. Tasks it already created stay.`,
      confirmLabel: 'Delete',
      destructive: true,
    })
    if (!ok) return
    const { error: err } = await supabase.from('task_templates').delete().eq('id', t.id)
    if (err) setError("We couldn't delete it.")
    else load()
  }

  const runNow = async () => {
    setRunning(true)
    setError(null)
    const { data, error: err } = await supabase.rpc('dgg_run_daily_jobs_now')
    setRunning(false)
    if (err) {
      setError("We couldn't run it right now.")
      return
    }
    const r = (data || {}) as { tasks_created?: number; reminders_sent?: number }
    setNotice(`Done: ${r.tasks_created ?? 0} task(s) created, ${r.reminders_sent ?? 0} reminder(s) sent.`)
    load()
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Recurring Tasks"
        subtitle="Duties that repeat are created automatically every morning at 6:00, and staff get reminders the day before a task is due and the day after it is missed."
      />
      {dialog}

      {notReady && <Card><CardContent className="p-6 text-gray-600">Recurring tasks aren&apos;t set up yet.</CardContent></Card>}
      {error && <p role="alert" className="rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-md bg-green-50 px-4 py-2 text-sm text-green-700">{notice}</p>}

      {!notReady && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg"><Plus className="h-5 w-5 text-brand-purple" /> New recurring task</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="rt-title">Title</Label>
              <Input id="rt-title" value={form.title} maxLength={200} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="e.g. Weekly squad report" />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="rt-desc">What to do</Label>
              <Textarea id="rt-desc" rows={3} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder="Steps or notes for the person doing it" />
            </div>
            <div className="space-y-1.5">
              <Label>Who</Label>
              <Select value={form.target} onValueChange={v => setForm(f => ({ ...f, target: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All staff (shared task)</SelectItem>
                  {people.map(p => <SelectItem key={p.id} value={p.id}>{p.display_name || 'Staff member'}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Priority</Label>
              <Select value={form.priority} onValueChange={v => setForm(f => ({ ...f, priority: v as Template['priority'] }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">Low</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>How often</Label>
              <Select value={form.frequency} onValueChange={v => setForm(f => ({ ...f, frequency: v as Frequency }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">Daily</SelectItem>
                  <SelectItem value="weekly">Weekly</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {form.frequency === 'weekly' && (
              <div className="space-y-1.5">
                <Label>On</Label>
                <Select value={form.weekday} onValueChange={v => setForm(f => ({ ...f, weekday: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {WEEKDAYS.map((d, i) => <SelectItem key={d} value={String(i + 1)}>{d}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            {form.frequency === 'monthly' && (
              <div className="space-y-1.5">
                <Label>Day of the month</Label>
                <Select value={form.monthDay} onValueChange={v => setForm(f => ({ ...f, monthDay: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 28 }, (_, i) => <SelectItem key={i} value={String(i + 1)}>{ordinal(i + 1)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            {form.frequency === 'daily' && (
              <label className="flex items-center gap-2 self-end pb-2 text-sm text-gray-700">
                <input type="checkbox" className="h-4 w-4 accent-brand-purple" checked={form.skipWeekends} onChange={e => setForm(f => ({ ...f, skipWeekends: e.target.checked }))} />
                Weekdays only
              </label>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="rt-due">Due after (days)</Label>
              <Input id="rt-due" type="number" min={0} max={60} value={form.dueInDays} onChange={e => setForm(f => ({ ...f, dueInDays: e.target.value }))} />
              <p className="text-xs text-gray-500">0 means due the same day it is created.</p>
            </div>
            <div className="md:col-span-2 flex flex-wrap gap-2">
              <Button onClick={save} disabled={saving} className="bg-brand-purple text-white hover:bg-brand-purple/90">
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Repeat className="mr-2 h-4 w-4" />}
                Save recurring task
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {!notReady && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
            <CardTitle className="text-lg">Repeating duties</CardTitle>
            <Button variant="outline" size="sm" onClick={runNow} disabled={running} className="border-brand-purple text-brand-purple">
              {running ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Zap className="mr-2 h-4 w-4" />}
              Run today&apos;s job now
            </Button>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-brand-purple" /></div>
            ) : items.length === 0 ? (
              <p className="py-6 text-center text-sm text-gray-500">No recurring tasks yet.</p>
            ) : (
              <ul className="divide-y">
                {items.map(t => (
                  <li key={t.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <p className={`font-medium ${t.active ? 'text-gray-900' : 'text-gray-400 line-through'}`}>{t.title}</p>
                      <p className="text-xs text-gray-500">
                        {scheduleText(t)} · {t.assigned_to ? nameOf(t.assigned_to) : 'All staff'} · {t.priority} priority
                        {t.due_in_days > 0 ? ` · due ${t.due_in_days} day(s) later` : ' · due same day'}
                      </p>
                      <p className="text-xs text-gray-400">
                        {t.active ? `Next: ${niceDate(t.next_run_on)}` : 'Paused'}{t.last_run_on ? ` · Last: ${niceDate(t.last_run_on)}` : ''}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => toggle(t)} aria-label={t.active ? `Pause ${t.title}` : `Resume ${t.title}`}>
                        {t.active ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                        <span className="ml-1.5">{t.active ? 'Pause' : 'Resume'}</span>
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => remove(t)} className="text-red-600 hover:bg-red-50" aria-label={`Delete ${t.title}`}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
