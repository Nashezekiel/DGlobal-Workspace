'use client'

import { useState } from 'react'
import { Loader2, PhoneCall } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { departmentLabel, formatCallTime, type CallAccessRequest, type CallDepartment } from '@/lib/calls'

const STATUS_STYLE = {
  pending: 'bg-yellow-100 text-yellow-800',
  approved: 'bg-green-100 text-green-700',
  declined: 'bg-gray-100 text-gray-700',
} as const

const STATUS_LABEL = { pending: 'Waiting for Admin', approved: 'Approved', declined: 'Declined' } as const

/** Staff: ask Admin for access to one or more department lines. */
export function CallsAccessRequest({
  departments, myDeptIds, requests, userId, onChanged,
}: {
  departments: CallDepartment[]
  myDeptIds: string[]
  requests: CallAccessRequest[]
  userId: string | null
  onChanged: () => void
}) {
  const [picked, setPicked] = useState<string[]>([])
  const [reason, setReason] = useState('')
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const pendingIds = new Set(requests.filter(r => r.status === 'pending').map(r => r.department_id))
  const available = departments.filter(d => !myDeptIds.includes(d.id) && !pendingIds.has(d.id))
  const deptName = (id: string) => departments.find(d => d.id === id)?.name || 'Department'

  const toggle = (id: string) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]))

  const send = async () => {
    if (!userId || picked.length === 0) return
    setSending(true)
    setMessage(null)
    const { error } = await supabase.from('call_access_requests').insert(
      picked.map(department_id => ({ user_id: userId, department_id, reason: reason.trim() || null }))
    )
    setSending(false)
    if (error) {
      setMessage({ ok: false, text: 'Could not send your request. Please try again.' })
      return
    }
    setPicked([])
    setReason('')
    setMessage({ ok: true, text: 'Request sent. Admin has been told and you will get an alert when it is approved.' })
    onChanged()
  }

  const cancel = async (id: string) => {
    const { error } = await supabase.from('call_access_requests').delete().eq('id', id).eq('status', 'pending')
    if (error) setMessage({ ok: false, text: 'Could not cancel that request.' })
    else onChanged()
  }

  return (
    <Card className="max-w-2xl">
      <CardContent className="space-y-5 p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-purple-100 text-brand-purple">
            <PhoneCall className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-semibold text-gray-900">Request Calls access</h2>
            <p className="text-sm text-gray-600">Pick the department lines you handle. You can choose more than one.</p>
          </div>
        </div>

        {available.length > 0 ? (
          <>
            <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="sr-only">Departments</legend>
              {available.map(d => (
                <label
                  key={d.id}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors ${
                    picked.includes(d.id) ? 'border-brand-purple bg-purple-50 text-brand-purple' : 'border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[#512d7c]"
                    checked={picked.includes(d.id)}
                    onChange={() => toggle(d.id)}
                  />
                  {departmentLabel(d)}
                </label>
              ))}
            </fieldset>
            <div className="space-y-1">
              <Label htmlFor="calls-reason">Why do you need it? (optional)</Label>
              <Textarea id="calls-reason" rows={2} maxLength={500} value={reason} onChange={e => setReason(e.target.value)}
                placeholder="e.g. I answer the Programmes line on Mondays" />
            </div>
            <Button onClick={send} disabled={sending || picked.length === 0} className="bg-brand-purple hover:bg-brand-purple/90 text-white">
              {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Send request{picked.length > 1 ? ` (${picked.length})` : ''}
            </Button>
          </>
        ) : (
          <p className="text-sm text-gray-600">You have asked for every department line already.</p>
        )}

        {message && (
          <p role="status" className={`text-sm ${message.ok ? 'text-green-700' : 'text-red-600'}`}>{message.text}</p>
        )}

        {requests.length > 0 && (
          <div className="space-y-2 border-t border-gray-100 pt-4">
            <h3 className="text-sm font-semibold text-gray-900">Your requests</h3>
            <ul className="space-y-2">
              {requests.slice(0, 10).map(r => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-gray-800">{deptName(r.department_id)} <span className="text-gray-500">· {formatCallTime(r.created_at)}</span></span>
                  <span className="flex items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
                    {r.status === 'pending' && (
                      <button type="button" className="text-xs text-gray-500 underline hover:text-red-600" onClick={() => cancel(r.id)}>Cancel</button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
