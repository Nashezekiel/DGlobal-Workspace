'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Loader2, Plus, X, Crown, Pencil, CalendarClock } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { useActionDialog } from '@/components/ActionDialog'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  departmentLabel, formatCallTime, isValidPhone, normalizePhone,
  type CallAccessRequest, type CallDepartment, type CallMember, type CallSettings,
} from '@/lib/calls'

type Staff = { id: string; full_name: string | null; job_role: string | null }

/** Admin: switch Calls on/off, set leads, manage who handles each line, approve requests. */
export function CallsAdminPanel({
  settings, departments, requests, onChanged,
}: {
  settings: CallSettings
  departments: CallDepartment[]
  requests: CallAccessRequest[]
  onChanged: () => void
}) {
  const { confirm, dialog } = useActionDialog()
  const [staff, setStaff] = useState<Staff[]>([])
  const [members, setMembers] = useState<CallMember[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [mainNumber, setMainNumber] = useState(settings.main_number || '')
  const [newDept, setNewDept] = useState({ name: '', digit: '' })
  const [editDept, setEditDept] = useState<{ id: string; name: string; digit: string } | null>(null)

  const loadPeople = useCallback(async () => {
    const [staffRes, memRes] = await Promise.all([
      supabase.from('profiles').select('id, full_name, job_role').eq('approval_status', 'approved').neq('role', 'admin').order('full_name'),
      supabase.from('call_department_members').select('department_id, user_id, created_at'),
    ])
    setStaff((staffRes.data || []) as Staff[])
    setMembers((memRes.data || []) as CallMember[])
  }, [])

  useEffect(() => { loadPeople() }, [loadPeople])

  const staffName = useMemo(() => {
    const map = Object.fromEntries(staff.map(s => [s.id, s.full_name || 'Staff member']))
    return (id: string) => map[id] || 'Staff member'
  }, [staff])

  const run = async (key: string, action: () => PromiseLike<{ error: { message: string } | null }>, done?: string) => {
    setBusy(key)
    setError(null)
    setNotice(null)
    const { error } = await action()
    setBusy(null)
    if (error) {
      setError('That change did not save. Please try again.')
      return false
    }
    if (done) setNotice(done)
    await loadPeople()
    onChanged()
    return true
  }

  const toggleEnabled = (enabled: boolean) =>
    run('enabled', () => supabase.from('call_settings').update({ enabled, updated_at: new Date().toISOString() }).eq('id', 1),
      enabled ? 'Calls is now on for staff you have added.' : 'Calls is now off for staff.')

  const saveMainNumber = () => {
    const value = mainNumber.trim()
    if (value && !isValidPhone(value)) { setError('Enter a valid main number.'); return }
    run('main', () => supabase.from('call_settings').update({ main_number: value ? normalizePhone(value) : null, updated_at: new Date().toISOString() }).eq('id', 1), 'Main number saved.')
  }

  const setLead = (dept: CallDepartment, value: string) =>
    run(`lead-${dept.id}`, () => supabase.from('call_departments').update({ lead_id: value === 'none' ? null : value }).eq('id', dept.id),
      value === 'none' ? `${dept.name} has no lead now.` : `${staffName(value)} now leads ${dept.name}.`)

  const addMember = async (dept: CallDepartment, userId: string) => {
    const { data: { user } } = await supabase.auth.getUser()
    run(`add-${dept.id}`, () => supabase.from('call_department_members').insert({ department_id: dept.id, user_id: userId, added_by: user?.id ?? null }),
      `${staffName(userId)} added to ${dept.name}.`)
  }

  const removeMember = async (dept: CallDepartment, userId: string) => {
    const ok = await confirm({ title: `Remove ${staffName(userId)}?`, message: `They will lose access to ${dept.name} calls.`, confirmLabel: 'Remove', destructive: true })
    if (!ok) return
    run(`rm-${dept.id}-${userId}`, () => supabase.from('call_department_members').delete().eq('department_id', dept.id).eq('user_id', userId))
  }

  const decide = async (req: CallAccessRequest, status: 'approved' | 'declined') => {
    if (status === 'declined') {
      const ok = await confirm({ title: 'Decline this request?', confirmLabel: 'Decline', destructive: true })
      if (!ok) return
    }
    const { data: { user } } = await supabase.auth.getUser()
    run(`req-${req.id}`, () => supabase.from('call_access_requests')
      .update({ status, reviewed_by: user?.id ?? null, reviewed_at: new Date().toISOString() })
      .eq('id', req.id).eq('status', 'pending'),
      status === 'approved' ? `${staffName(req.user_id)} can now use Calls.` : 'Request declined.')
  }

  const addDepartment = () => {
    const name = newDept.name.trim()
    const digit = newDept.digit.trim()
    if (!name) { setError('Enter a department name.'); return }
    if (digit && !/^\d$/.test(digit)) { setError('The menu key must be a single number 0–9.'); return }
    if (digit && departments.some(d => d.ivr_digit === Number(digit))) { setError(`Key ${digit} is already used.`); return }
    run('new-dept', () => supabase.from('call_departments').insert({ name, ivr_digit: digit ? Number(digit) : null }), `${name} added.`)
      .then(ok => { if (ok) setNewDept({ name: '', digit: '' }) })
  }

  const pending = requests.filter(r => r.status === 'pending')
  const decided = requests.filter(r => r.status !== 'pending').slice(0, 8)
  const saveDept = () => {
    if (!editDept) return
    const name = editDept.name.trim()
    const digit = editDept.digit.trim()
    if (name.length < 2) { setError('Give the line a name.'); return }
    if (digit && !/^[0-9]$/.test(digit)) { setError('The key must be a single number from 0 to 9.'); return }
    if (digit && departments.some(d => d.id !== editDept.id && d.ivr_digit === Number(digit))) {
      setError(`Key ${digit} is already used by another line. Change that one first.`)
      return
    }
    const id = editDept.id
    run(`edit-${id}`, () => supabase.from('call_departments').update({ name, ivr_digit: digit ? Number(digit) : null }).eq('id', id), 'Line updated.')
    setEditDept(null)
  }

  const setHandlesBookings = (dept: CallDepartment, on: boolean) =>
    run(`book-${dept.id}`, () => supabase.from('call_departments').update({ handles_bookings: on }).eq('id', dept.id),
      on ? `${dept.name} can now see and add meeting bookings.` : `${dept.name} no longer handles bookings.`)

  const deptName = (id: string) => departments.find(d => d.id === id)?.name || 'Department'

  return (
    <div className="space-y-6">
      {dialog}
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {notice && <div role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{notice}</div>}

      <Card>
        <CardHeader><CardTitle className="text-lg">Calls switch</CardTitle></CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-medium text-gray-900">Calls for staff</p>
              <p className="text-sm text-gray-600">When off, only Admin sees Calls. When on, only staff you add below can use it.</p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <span className={`text-sm font-semibold ${settings.enabled ? 'text-green-700' : 'text-gray-500'}`}>{settings.enabled ? 'On' : 'Off'}</span>
              <Switch checked={settings.enabled} disabled={busy === 'enabled'} onCheckedChange={toggleEnabled} aria-label="Turn Calls on for staff" />
              <Button size="sm" variant={settings.enabled ? 'outline' : 'default'} disabled={busy === 'enabled'} onClick={() => toggleEnabled(!settings.enabled)}
                className={settings.enabled ? '' : 'bg-brand-purple hover:bg-brand-purple/90 text-white'}>
                {settings.enabled ? 'Turn off' : 'Turn on'}
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="main-number">Main office number</Label>
              <Input id="main-number" inputMode="tel" value={mainNumber} onChange={e => setMainNumber(e.target.value)} placeholder="e.g. 0700 000 0000" className="w-60" />
            </div>
            <Button variant="outline" onClick={saveMainNumber} disabled={busy === 'main'}>Save</Button>
          </div>
          <p className="text-sm text-gray-600">
            Phone provider: <span className="font-medium">{settings.provider_name}</span> ·{' '}
            {settings.provider_connected
              ? <span className="font-medium text-green-700">Connected</span>
              : <span className="font-medium text-yellow-700">Waiting for setup</span>}
          </p>
        </CardContent>
      </Card>

      <Card id="access">
        <CardHeader>
          <CardTitle className="text-lg">
            Access requests {pending.length > 0 && <span className="ml-2 rounded-full bg-brand-gold px-2 text-sm font-bold text-brand-purple">{pending.length}</span>}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {pending.length === 0 && <p className="text-sm text-gray-500">No requests waiting.</p>}
          {pending.map(r => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 p-3">
              <div className="min-w-0">
                <p className="font-medium text-gray-900">{staffName(r.user_id)} → {deptName(r.department_id)}</p>
                <p className="text-xs text-gray-500">{formatCallTime(r.created_at)}{r.reason ? ` · ${r.reason}` : ''}</p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => decide(r, 'approved')} disabled={busy === `req-${r.id}`} className="bg-green-600 hover:bg-green-700 text-white">
                  <Check className="mr-1 h-4 w-4" /> Approve
                </Button>
                <Button size="sm" variant="outline" onClick={() => decide(r, 'declined')} disabled={busy === `req-${r.id}`}>
                  <X className="mr-1 h-4 w-4" /> Decline
                </Button>
              </div>
            </div>
          ))}
          {decided.length > 0 && (
            <div className="border-t border-gray-100 pt-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Recent</p>
              <ul className="space-y-1 text-sm text-gray-600">
                {decided.map(r => (
                  <li key={r.id}>{staffName(r.user_id)} → {deptName(r.department_id)}: <span className={r.status === 'approved' ? 'text-green-700' : 'text-gray-500'}>{r.status}</span></li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Departments</CardTitle>
          <p className="text-sm text-gray-600">The key is what callers press on the phone menu. The lead gets a call-back task for every missed call.</p>
          <p className="text-sm text-gray-600">People you add here get an alert straight away.</p>
          {!settings.enabled && (
            <p className="mt-2 rounded-md bg-yellow-50 px-3 py-2 text-sm text-yellow-800">
              Staff you add won&apos;t see Calls in their menu until you turn on <span className="font-semibold">Calls for staff</span> above. They get an alert when you do.
            </p>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {departments.map(dept => {
            const deptMembers = members.filter(m => m.department_id === dept.id)
            const memberIds = new Set(deptMembers.map(m => m.user_id))
            const addable = staff.filter(s => !memberIds.has(s.id))
            return (
              <div key={dept.id} className="space-y-3 rounded-lg border border-gray-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {editDept?.id === dept.id ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input aria-label="Key" className="w-16" maxLength={1} inputMode="numeric" value={editDept.digit} onChange={e => setEditDept({ ...editDept, digit: e.target.value })} />
                      <Input aria-label="Line name" className="w-56" maxLength={60} value={editDept.name} onChange={e => setEditDept({ ...editDept, name: e.target.value })} />
                      <Button size="sm" onClick={saveDept} disabled={busy === `edit-${dept.id}`} className="bg-brand-purple text-white hover:bg-brand-purple/90">Save</Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditDept(null)}>Cancel</Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-gray-900">{departmentLabel(dept)}</h3>
                      <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Edit ${dept.name}`}
                        onClick={() => setEditDept({ id: dept.id, name: dept.name, digit: dept.ivr_digit == null ? '' : String(dept.ivr_digit) })}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <Label htmlFor={`lead-${dept.id}`} className="text-sm text-gray-600">Lead</Label>
                    <Select value={dept.lead_id || 'none'} onValueChange={v => setLead(dept, v)} disabled={busy === `lead-${dept.id}`}>
                      <SelectTrigger id={`lead-${dept.id}`} className="w-52"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">No lead yet</SelectItem>
                        {staff.map(s => <SelectItem key={s.id} value={s.id}>{s.full_name || 'Staff member'}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <Switch checked={!!dept.handles_bookings} disabled={busy === `book-${dept.id}`} onCheckedChange={v => setHandlesBookings(dept, v)} aria-label={`${dept.name} handles meeting bookings`} />
                  <CalendarClock className="h-4 w-4 text-brand-purple" aria-hidden />
                  Handles meeting bookings <span className="text-xs text-gray-500">(its lead and members can add meetings in Bookings)</span>
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {deptMembers.length === 0 && <span className="text-sm text-gray-500">No one handles this line yet.</span>}
                  {deptMembers.map(m => {
                    const isLead = m.user_id === dept.lead_id
                    return (
                      <span key={m.user_id} className="inline-flex items-center gap-1 rounded-full bg-purple-50 px-3 py-1 text-sm text-brand-purple">
                        {isLead && <Crown className="h-3.5 w-3.5 text-brand-gold" aria-label="Lead" />}
                        {staffName(m.user_id)}
                        {!isLead && (
                          <button type="button" aria-label={`Remove ${staffName(m.user_id)}`} className="ml-1 rounded-full p-0.5 hover:bg-purple-100"
                            onClick={() => removeMember(dept, m.user_id)}>
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </span>
                    )
                  })}
                  {addable.length > 0 && (
                    <Select value="" onValueChange={v => addMember(dept, v)} disabled={busy === `add-${dept.id}`}>
                      <SelectTrigger className="h-8 w-44 text-sm" aria-label={`Add someone to ${dept.name}`}>
                        <SelectValue placeholder="+ Add person" />
                      </SelectTrigger>
                      <SelectContent>
                        {addable.map(s => <SelectItem key={s.id} value={s.id}>{s.full_name || 'Staff member'}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              </div>
            )
          })}

          <div className="flex flex-wrap items-end gap-3 border-t border-gray-100 pt-4">
            <div className="space-y-1">
              <Label htmlFor="new-dept-name">New department</Label>
              <Input id="new-dept-name" value={newDept.name} maxLength={80} onChange={e => setNewDept({ ...newDept, name: e.target.value })} placeholder="Name" className="w-56" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="new-dept-digit">Menu key</Label>
              <Input id="new-dept-digit" value={newDept.digit} maxLength={1} inputMode="numeric" onChange={e => setNewDept({ ...newDept, digit: e.target.value })} placeholder="5" className="w-20" />
            </div>
            <Button variant="outline" onClick={addDepartment} disabled={busy === 'new-dept'}>
              {busy === 'new-dept' ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Plus className="mr-1 h-4 w-4" />} Add
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
