'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  Phone, PhoneIncoming, PhoneOutgoing, PhoneMissed, Delete, Plus, Search, Loader2, Pencil, Settings2, PlugZap, ListChecks,
} from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { fetchDirectory, type DirectoryEntry } from '@/lib/directory'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  CALL_OUTCOMES, CALL_STATUSES, CALL_STATUS_LABEL, CALL_STATUS_STYLE, departmentLabel, formatCallTime, formatDuration,
  isValidPhone, normalizePhone, startOfTodayLagos, telHref,
  type CallAccessRequest, type CallDepartment, type CallDirection, type CallLog, type CallSettings, type CallStatus,
} from '@/lib/calls'
import { CallsAdminPanel } from './CallsAdminPanel'
import { CallsAccessRequest } from './CallsAccessRequest'

type Tab = 'dial' | 'log' | 'missed' | 'manage'

type LogForm = {
  id?: string
  originalStatus?: CallStatus
  department_id: string
  direction: CallDirection
  phone_number: string
  contact_name: string
  status: CallStatus
  minutes: string
  outcome: string
  notes: string
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#']

function sortDepartments(list: CallDepartment[]) {
  // IVR order: 1, 2, 3, 4 … then 0 (Reception), then any without a key
  const rank = (d: CallDepartment) => (d.ivr_digit == null ? 99 : d.ivr_digit === 0 ? 10 : d.ivr_digit)
  return [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}

export function CallsPage({ isAdmin }: { isAdmin: boolean }) {
  const [userId, setUserId] = useState<string | null>(null)
  const [settings, setSettings] = useState<CallSettings | null>(null)
  const [departments, setDepartments] = useState<CallDepartment[]>([])
  const [myDeptIds, setMyDeptIds] = useState<string[]>([])
  const [requests, setRequests] = useState<CallAccessRequest[]>([])
  const [logs, setLogs] = useState<CallLog[]>([])
  const [names, setNames] = useState<Record<string, DirectoryEntry>>({})
  const [loading, setLoading] = useState(true)
  const [notReady, setNotReady] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [tab, setTab] = useState<Tab>('dial')
  const [deptFilter, setDeptFilter] = useState<string>('all')
  const [search, setSearch] = useState('')

  const [dialNumber, setDialNumber] = useState('')
  const [dialName, setDialName] = useState('')
  const [dialDept, setDialDept] = useState<string>('')

  const [form, setForm] = useState<LogForm | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [showJoin, setShowJoin] = useState(false)

  const loadLogs = useCallback(async () => {
    const { data, error } = await supabase
      .from('call_logs')
      .select('*')
      .order('started_at', { ascending: false })
      .limit(300)
    if (error) return
    const rows = (data || []) as CallLog[]
    setLogs(rows)
    const ids = rows.flatMap(r => [r.handled_by, r.created_by]).filter((x): x is string => !!x)
    if (ids.length) {
      const dir = await fetchDirectory(ids)
      setNames(prev => ({ ...prev, ...dir }))
    }
  }, [])

  const loadAll = useCallback(async () => {
    setError(null)
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    setUserId(user.id)

    const settingsRes = await supabase.from('call_settings').select('*').eq('id', 1).maybeSingle()
    if (settingsRes.error) {
      const msg = settingsRes.error.message || ''
      if (settingsRes.error.code === '42P01' || settingsRes.error.code === 'PGRST205' || /does not exist|schema cache/i.test(msg)) {
        setNotReady(true)
      } else {
        setError("We couldn't load Calls. Please refresh the page.")
      }
      setLoading(false)
      return
    }
    setSettings(settingsRes.data as CallSettings | null)

    const deptRes = await supabase.from('call_departments').select('*')
    const depts = sortDepartments((deptRes.data || []) as CallDepartment[])
    setDepartments(depts)

    if (isAdmin) {
      setMyDeptIds(depts.map(d => d.id))
      const reqRes = await supabase.from('call_access_requests').select('*').order('created_at', { ascending: false }).limit(200)
      setRequests((reqRes.data || []) as CallAccessRequest[])
    } else {
      const memRes = await supabase.from('call_department_members').select('department_id').eq('user_id', user.id)
      const mine = new Set((memRes.data || []).map((m: { department_id: string }) => m.department_id))
      depts.forEach(d => { if (d.lead_id === user.id) mine.add(d.id) })
      setMyDeptIds(depts.filter(d => mine.has(d.id)).map(d => d.id))
      const reqRes = await supabase.from('call_access_requests').select('*').eq('user_id', user.id).order('created_at', { ascending: false })
      setRequests((reqRes.data || []) as CallAccessRequest[])
    }

    await loadLogs()
    setLoading(false)
  }, [isAdmin, loadLogs])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  // Open the Manage tab from an "access request" alert link
  useEffect(() => {
    if (isAdmin && typeof window !== 'undefined' && window.location.hash === '#access') setTab('manage')
  }, [isAdmin])

  // Live updates
  useEffect(() => {
    if (notReady) return
    const channel = supabase
      .channel('call-logs-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'call_logs' }, () => { loadLogs() })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [loadLogs, notReady])

  const myDepartments = useMemo(() => departments.filter(d => myDeptIds.includes(d.id)), [departments, myDeptIds])
  const deptById = useMemo(() => Object.fromEntries(departments.map(d => [d.id, d])), [departments])

  useEffect(() => {
    if (!dialDept && myDepartments.length) setDialDept(myDepartments[0].id)
  }, [dialDept, myDepartments])

  const visibleLogs = useMemo(() => {
    const term = search.trim().toLowerCase()
    return logs.filter(l =>
      (deptFilter === 'all' || l.department_id === deptFilter) &&
      (!term || l.phone_number.toLowerCase().includes(term) || (l.contact_name || '').toLowerCase().includes(term))
    )
  }, [logs, deptFilter, search])

  const missedLogs = useMemo(() => visibleLogs.filter(l => l.status === 'missed' || l.status === 'no_answer'), [visibleLogs])

  const today = useMemo(() => {
    const start = startOfTodayLagos()
    const list = logs.filter(l => l.started_at >= start && (deptFilter === 'all' || l.department_id === deptFilter))
    return {
      total: list.length,
      answered: list.filter(l => l.status === 'answered').length,
      missed: list.filter(l => l.status === 'missed').length,
    }
  }, [logs, deptFilter])

  const personName = (id: string | null) => {
    if (!id) return null
    if (id === userId) return 'You'
    return names[id]?.display_name || null
  }

  const openNewLog = (prefill?: Partial<LogForm>) => {
    setFormError(null)
    setForm({
      department_id: prefill?.department_id || dialDept || myDepartments[0]?.id || '',
      direction: prefill?.direction || 'outbound',
      phone_number: prefill?.phone_number || '',
      contact_name: prefill?.contact_name || '',
      status: prefill?.status || 'answered',
      minutes: '',
      outcome: '',
      notes: '',
    })
  }

  const openEditLog = (log: CallLog) => {
    setFormError(null)
    setForm({
      id: log.id,
      originalStatus: log.status,
      department_id: log.department_id,
      direction: log.direction,
      phone_number: log.phone_number,
      contact_name: log.contact_name || '',
      status: log.status,
      minutes: log.duration_seconds != null ? String(Math.round(log.duration_seconds / 6) / 10) : '',
      outcome: log.outcome || '',
      notes: log.notes || '',
    })
  }

  const saveLog = async () => {
    if (!form || !userId) return
    setFormError(null)
    if (!form.department_id) return setFormError('Pick a department.')
    if (!form.id && !isValidPhone(form.phone_number)) return setFormError('Enter a valid phone number.')
    const minutes = form.minutes.trim() === '' ? null : Number(form.minutes)
    if (minutes != null && (!Number.isFinite(minutes) || minutes < 0 || minutes > 1440)) return setFormError('Enter the call length in minutes.')

    setSaving(true)
    const shared = {
      status: form.status,
      contact_name: form.contact_name.trim() || null,
      outcome: form.outcome.trim() || null,
      notes: form.notes.trim() || null,
      duration_seconds: minutes == null ? null : Math.round(minutes * 60),
    }
    const res = form.id
      ? await supabase.from('call_logs').update({ ...shared, handled_by: form.status === 'answered' && form.originalStatus !== 'answered' ? userId : undefined }).eq('id', form.id)
      : await supabase.from('call_logs').insert({
          ...shared,
          department_id: form.department_id,
          direction: form.direction,
          phone_number: normalizePhone(form.phone_number),
          handled_by: form.status === 'answered' ? userId : null,
          created_by: userId,
          source: 'manual',
        })
    setSaving(false)
    if (res.error) {
      setFormError(
        /row-level security|42501/i.test(res.error.message + (res.error.code || ''))
          ? "You don't have access to that department's calls."
          : 'Could not save the call. Please try again.'
      )
      return
    }
    setForm(null)
    if (!form.id) {
      setDialNumber('')
      setDialName('')
    }
    loadLogs()
  }

  // ---------------------------------------------------------------- states
  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-gray-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading Calls…
      </div>
    )
  }

  if (notReady) {
    return (
      <div className="space-y-6">
        <PageHeader title="Calls" subtitle="Department phone lines" />
        <Card><CardContent className="p-6 text-gray-600">Calls isn&apos;t set up yet. Please check back soon.</CardContent></Card>
      </div>
    )
  }

  if (!isAdmin && !settings?.enabled) {
    return (
      <div className="space-y-6">
        <PageHeader title="Calls" subtitle="Department phone lines" />
        <Card><CardContent className="p-6 text-gray-600">Calls isn&apos;t switched on yet. Admin will let you know when it is.</CardContent></Card>
      </div>
    )
  }

  if (!isAdmin && myDepartments.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Calls" subtitle="Ask Admin for access to your department's calls" />
        {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        <CallsAccessRequest departments={departments} myDeptIds={myDeptIds} requests={requests} userId={userId} onChanged={loadAll} />
      </div>
    )
  }

  const tabs: { id: Tab; label: string; icon: typeof Phone; badge?: number }[] = [
    { id: 'dial', label: 'Dial pad', icon: Phone },
    { id: 'log', label: 'Call log', icon: ListChecks },
    { id: 'missed', label: 'Missed', icon: PhoneMissed, badge: missedLogs.filter(l => !l.outcome).length },
    ...(isAdmin ? [{ id: 'manage' as Tab, label: 'Manage', icon: Settings2 }] : []),
  ]

  const filterDepts = isAdmin ? departments : myDepartments

  return (
    <div className="space-y-6">
      <PageHeader
        title="Calls"
        subtitle={isAdmin ? 'All department lines, call logs and access' : `Your lines: ${myDepartments.map(d => d.name).join(', ')}`}
        actions={
          <Button onClick={() => openNewLog({ direction: 'inbound' })} className="bg-brand-purple hover:bg-brand-purple/90 text-white">
            <Plus className="mr-2 h-4 w-4" /> Log a call
          </Button>
        }
      />

      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      {isAdmin && !settings?.enabled && (
        <div className="rounded-lg border border-yellow-200 bg-yellow-50 px-4 py-3 text-sm text-yellow-800">
          <span>Calls is switched off, so staff can&apos;t see it yet.</span>{' '}
          <button type="button" className="font-semibold underline" onClick={() => setTab('manage')}>Go to Manage to turn it on</button>
        </div>
      )}

      {!settings?.provider_connected && (
        <div className="flex items-start gap-3 rounded-lg border border-purple-200 bg-purple-50 px-4 py-3 text-sm text-purple-900">
          <PlugZap className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Waiting for {settings?.provider_name || 'Airtel Business'} to be connected. Until then, calls go through your own phone
            and you log them here. Missed calls you log still create a call-back task for the department lead.
          </span>
        </div>
      )}

      {/* Today */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'Calls today', value: today.total, style: 'text-gray-900' },
          { label: 'Answered', value: today.answered, style: 'text-green-700' },
          { label: 'Missed', value: today.missed, style: 'text-red-700' },
        ].map(s => (
          <Card key={s.label}>
            <CardContent className="p-4">
              <p className="text-xs font-medium text-gray-500">{s.label}</p>
              <p className={`mt-1 text-2xl font-bold ${s.style}`}>{s.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Calls sections" className="inline-flex flex-wrap rounded-lg border border-gray-200 bg-white p-1">
          {tabs.map(t => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                tab === t.id ? 'bg-brand-purple text-white' : 'text-gray-700 hover:bg-gray-50'
              }`}
            >
              <t.icon className="h-4 w-4" />
              {t.label}
              {!!t.badge && <span className="rounded-full bg-brand-gold px-2 text-xs font-bold text-brand-purple">{t.badge}</span>}
            </button>
          ))}
        </div>

        {(tab === 'log' || tab === 'missed') && (
          <div className="flex flex-1 flex-wrap items-center gap-2">
            {filterDepts.length > 1 && (
              <Select value={deptFilter} onValueChange={setDeptFilter}>
                <SelectTrigger className="w-48 bg-white" aria-label="Department"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All departments</SelectItem>
                  {filterDepts.map(d => <SelectItem key={d.id} value={d.id}>{departmentLabel(d)}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <div className="relative min-w-[12rem] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search number or name" className="bg-white pl-9" aria-label="Search calls" />
            </div>
          </div>
        )}
      </div>

      {/* Dial pad */}
      {tab === 'dial' && (
        <Card className="max-w-md">
          <CardContent className="space-y-4 p-6">
            {myDepartments.length > 1 && (
              <div className="space-y-1">
                <Label htmlFor="dial-dept">Calling for</Label>
                <Select value={dialDept} onValueChange={setDialDept}>
                  <SelectTrigger id="dial-dept"><SelectValue placeholder="Department" /></SelectTrigger>
                  <SelectContent>
                    {myDepartments.map(d => <SelectItem key={d.id} value={d.id}>{departmentLabel(d)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="flex items-center gap-2">
              <Input
                value={dialNumber}
                onChange={e => setDialNumber(e.target.value.replace(/[^\d+*# ]/g, ''))}
                placeholder="Phone number"
                inputMode="tel"
                aria-label="Phone number"
                className="h-12 text-center text-xl tracking-wider"
              />
              <Button type="button" variant="ghost" size="icon" aria-label="Delete last digit" onClick={() => setDialNumber(n => n.slice(0, -1))}>
                <Delete className="h-5 w-5" />
              </Button>
            </div>
            <Input value={dialName} onChange={e => setDialName(e.target.value)} placeholder="Contact name (optional)" aria-label="Contact name" />
            <div className="grid grid-cols-3 gap-2">
              {KEYS.map(k => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setDialNumber(n => (n + k).slice(0, 20))}
                  className="h-14 rounded-xl border border-gray-200 bg-white text-xl font-semibold text-gray-900 transition-colors hover:bg-purple-50 active:bg-purple-100"
                >
                  {k}
                </button>
              ))}
            </div>
            {isValidPhone(dialNumber) ? (
              <a
                href={telHref(normalizePhone(dialNumber))}
                onClick={() => openNewLog({ phone_number: dialNumber, contact_name: dialName, direction: 'outbound', department_id: dialDept })}
                className="flex h-12 w-full items-center justify-center rounded-xl bg-green-600 text-base font-semibold text-white transition-colors hover:bg-green-700"
              >
                <Phone className="mr-2 h-5 w-5" /> Call {settings?.provider_connected ? '' : 'from my phone'}
              </a>
            ) : (
              <button type="button" disabled className="flex h-12 w-full cursor-not-allowed items-center justify-center rounded-xl bg-gray-200 text-base font-semibold text-gray-500">
                <Phone className="mr-2 h-5 w-5" /> Enter a number to call
              </button>
            )}
            <p className="text-center text-xs text-gray-500">After the call, add the outcome so the team can see it.</p>
          </CardContent>
        </Card>
      )}

      {(tab === 'log' || tab === 'missed') && (
        <CallList
          logs={tab === 'log' ? visibleLogs : missedLogs}
          empty={tab === 'log' ? 'No calls logged yet.' : 'No missed calls. Nice.'}
          deptById={deptById}
          personName={personName}
          isAdmin={isAdmin}
          onEdit={openEditLog}
        />
      )}

      {tab === 'manage' && isAdmin && settings && (
        <CallsAdminPanel settings={settings} departments={departments} requests={requests} onChanged={loadAll} />
      )}

      {!isAdmin && (
        <div>
          {!showJoin ? (
            <button type="button" className="text-sm font-medium text-brand-purple underline" onClick={() => setShowJoin(true)}>
              Need another department&apos;s line? Ask Admin
            </button>
          ) : (
            <CallsAccessRequest departments={departments} myDeptIds={myDeptIds} requests={requests} userId={userId} onChanged={loadAll} />
          )}
        </div>
      )}

      <Dialog open={!!form} onOpenChange={open => { if (!open) setForm(null) }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{form?.id ? 'Update call' : 'Log a call'}</DialogTitle>
            <DialogDescription>
              {form?.id ? 'Add the outcome and notes.' : 'Missed calls create a call-back task for the department lead.'}
            </DialogDescription>
          </DialogHeader>
          {form && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="log-dept">Department</Label>
                <Select value={form.department_id} onValueChange={v => setForm({ ...form, department_id: v })} disabled={!!form.id}>
                  <SelectTrigger id="log-dept"><SelectValue placeholder="Pick a department" /></SelectTrigger>
                  <SelectContent>
                    {(isAdmin ? departments : myDepartments).map(d => <SelectItem key={d.id} value={d.id}>{departmentLabel(d)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="log-direction">Direction</Label>
                <Select value={form.direction} onValueChange={v => setForm({ ...form, direction: v as CallDirection })} disabled={!!form.id}>
                  <SelectTrigger id="log-direction"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="inbound">Incoming</SelectItem>
                    <SelectItem value="outbound">Outgoing</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="log-status">Result</Label>
                <Select value={form.status} onValueChange={v => setForm({ ...form, status: v as CallStatus })}>
                  <SelectTrigger id="log-status"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {CALL_STATUSES.map(s => <SelectItem key={s} value={s}>{CALL_STATUS_LABEL[s]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="log-phone">Phone number</Label>
                <Input id="log-phone" inputMode="tel" value={form.phone_number} disabled={!!form.id}
                  onChange={e => setForm({ ...form, phone_number: e.target.value })} placeholder="0803 000 0000" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="log-name">Contact name</Label>
                <Input id="log-name" value={form.contact_name} maxLength={120}
                  onChange={e => setForm({ ...form, contact_name: e.target.value })} placeholder="Optional" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="log-minutes">Length (minutes)</Label>
                <Input id="log-minutes" inputMode="decimal" value={form.minutes}
                  onChange={e => setForm({ ...form, minutes: e.target.value })} placeholder="e.g. 3" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="log-outcome">Outcome</Label>
                <Select value={form.outcome || 'none'} onValueChange={v => setForm({ ...form, outcome: v === 'none' ? '' : v })}>
                  <SelectTrigger id="log-outcome"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Not set</SelectItem>
                    {CALL_OUTCOMES.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="log-notes">Notes</Label>
                <Textarea id="log-notes" rows={3} maxLength={2000} value={form.notes}
                  onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="What was the call about?" />
              </div>
              {formError && <p role="alert" className="text-sm text-red-600 sm:col-span-2">{formError}</p>}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>Cancel</Button>
            <Button onClick={saveLog} disabled={saving} className="bg-brand-purple hover:bg-brand-purple/90 text-white">
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function CallList({
  logs, empty, deptById, personName, isAdmin, onEdit,
}: {
  logs: CallLog[]
  empty: string
  deptById: Record<string, CallDepartment>
  personName: (id: string | null) => string | null
  isAdmin: boolean
  onEdit: (log: CallLog) => void
}) {
  if (logs.length === 0) {
    return <Card><CardContent className="p-8 text-center text-gray-500">{empty}</CardContent></Card>
  }
  return (
    <Card>
      <ul className="divide-y divide-gray-100">
        {logs.map(log => {
          const Icon = log.status === 'missed' || log.status === 'no_answer'
            ? PhoneMissed
            : log.direction === 'inbound' ? PhoneIncoming : PhoneOutgoing
          const dept = deptById[log.department_id]
          const handler = personName(log.handled_by)
          return (
            <li key={log.id} className="flex flex-wrap items-start gap-3 p-4">
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${CALL_STATUS_STYLE[log.status]}`}>
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-gray-900">{log.contact_name || log.phone_number}</span>
                  {log.contact_name && <span className="text-sm text-gray-500">{log.phone_number}</span>}
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${CALL_STATUS_STYLE[log.status]}`}>{CALL_STATUS_LABEL[log.status]}</span>
                  {log.outcome && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700">{log.outcome}</span>}
                </div>
                <p className="mt-0.5 text-xs text-gray-500">
                  {log.direction === 'inbound' ? 'Incoming' : 'Outgoing'}
                  {dept ? ` · ${dept.name}` : ''} · {formatCallTime(log.started_at)}
                  {log.duration_seconds ? ` · ${formatDuration(log.duration_seconds)}` : ''}
                  {handler ? ` · ${handler}` : ''}
                </p>
                {log.notes && <p className="mt-1 whitespace-pre-wrap text-sm text-gray-700">{log.notes}</p>}
                {log.callback_task_id && (
                  <Link
                    href={isAdmin ? `/admin/tasks/${log.callback_task_id}` : '/my-tasks'}
                    className="mt-1 inline-block text-xs font-medium text-brand-purple underline"
                  >
                    Call-back task created
                  </Link>
                )}
              </div>
              <div className="flex shrink-0 gap-2">
                <a
                  href={telHref(log.phone_number)}
                  onClick={() => onEdit(log)}
                  className="inline-flex h-9 items-center rounded-md bg-green-600 px-3 text-sm font-medium text-white hover:bg-green-700"
                  aria-label={`Call ${log.contact_name || log.phone_number}`}
                >
                  <Phone className="mr-1 h-4 w-4" /> {log.status === 'missed' ? 'Call back' : 'Call'}
                </a>
                <Button variant="outline" size="sm" onClick={() => onEdit(log)} aria-label="Update call">
                  <Pencil className="h-4 w-4" />
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
