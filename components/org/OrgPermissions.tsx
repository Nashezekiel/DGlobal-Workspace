'use client'

import { useState } from 'react'
import { KeyRound, ShieldCheck, Eye, Share2 } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { POSITION_LABEL, type OrgData, type OrgPosition } from '@/lib/org'

type Perm = 'approve_work' | 'view_reports' | 'delegate'

const PERMS: { id: Perm; label: string; help: string; icon: typeof ShieldCheck }[] = [
  { id: 'approve_work', label: 'Approve work', help: 'Give final approval on submitted work', icon: ShieldCheck },
  { id: 'view_reports', label: 'View reports', help: 'Read every squad’s weekly report and the insights', icon: Eye },
  { id: 'delegate', label: 'Give permissions', help: 'Pass the first two on to other Level 2–3 people', icon: Share2 },
]

const current = (p: OrgPosition & { can_view_reports?: boolean; can_delegate?: boolean }, perm: Perm) =>
  perm === 'approve_work' ? p.can_approve : perm === 'view_reports' ? !!p.can_view_reports : !!p.can_delegate

/** CEO, Admin and delegates: give Level 2–3 people permissions. */
export function OrgPermissions({
  data, currentUserId, canGiveDelegate, onChanged,
}: {
  data: OrgData
  currentUserId: string | null
  /** Only the CEO and Admin can give "Give permissions". */
  canGiveDelegate: boolean
  onChanged: () => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const people = data.positions
    .filter(p => (p.level === 2 || p.level === 3) && p.user_id !== currentUserId)
    .sort((a, b) => a.level - b.level || (data.people[a.user_id]?.name || '').localeCompare(data.people[b.user_id]?.name || ''))
  const name = (id: string) => data.people[id]?.name || 'Staff member'

  const toggle = async (p: OrgPosition, perm: Perm, on: boolean) => {
    setBusy(`${p.user_id}-${perm}`)
    setError(null)
    setNotice(null)
    const { error } = await supabase.rpc('dgg_set_permission', { p_user: p.user_id, p_perm: perm, p_on: on })
    setBusy(null)
    if (error) {
      setError(/cannot|only|Level 2/i.test(error.message) ? error.message : 'That change did not save. Please try again.')
      return
    }
    const label = PERMS.find(x => x.id === perm)?.label.toLowerCase()
    setNotice(on ? `${name(p.user_id)} can now ${label}. They have been told.` : `Removed “${label}” from ${name(p.user_id)}.`)
    onChanged()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg"><KeyRound className="h-5 w-5 text-brand-purple" /> Permissions</CardTitle>
        <p className="text-sm text-gray-600">
          Hand work off to your Directorate (Level 2) and Operational Managers (Level 3), so not everything waits for one person.
          The CEO can always approve.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        {notice && <div role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{notice}</div>}

        <div className="grid gap-2 text-xs text-gray-600 sm:grid-cols-3">
          {PERMS.map(p => (
            <div key={p.id} className="flex items-start gap-2 rounded-lg bg-purple-50 p-2">
              <p.icon className="mt-0.5 h-4 w-4 shrink-0 text-brand-purple" />
              <span><span className="font-semibold text-brand-purple">{p.label}:</span> {p.help}</span>
            </div>
          ))}
        </div>

        {people.length === 0 ? (
          <p className="text-sm text-gray-500">Nobody is at Level 2 or 3 yet. Admin can promote people in Structure → Manage.</p>
        ) : (
          <div className="divide-y divide-gray-100">
            {people.map(p => (
              <div key={p.user_id} className="grid items-center gap-3 py-3 md:grid-cols-[1fr_repeat(3,10rem)]">
                <div className="min-w-0">
                  <p className="truncate font-medium text-gray-900">{name(p.user_id)}</p>
                  <p className="text-xs text-gray-500">Level {p.level} · {POSITION_LABEL[p.position]}</p>
                </div>
                {PERMS.map(perm => {
                  const disabled = busy === `${p.user_id}-${perm.id}` || (perm.id === 'delegate' && !canGiveDelegate)
                  return (
                    <label key={perm.id} className={`flex items-center gap-2 text-sm ${disabled && perm.id === 'delegate' && !canGiveDelegate ? 'text-gray-400' : 'text-gray-700'}`}>
                      <Switch
                        checked={current(p, perm.id)}
                        disabled={disabled}
                        onCheckedChange={v => toggle(p, perm.id, v)}
                        aria-label={`${perm.label} for ${name(p.user_id)}`}
                      />
                      {perm.label}
                    </label>
                  )
                })}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
