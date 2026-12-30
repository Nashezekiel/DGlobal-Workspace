'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { CalendarCheck, HeartHandshake, Loader2 } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import {
  ATTENDANCE_LABEL, ATTENDANCE_STYLE, MOODS, rpcError, todayLagos, type AttendanceStatus,
} from '@/lib/cohort'

const OPTIONS: { status: 'present' | 'remote' | 'leave' | 'sick'; label: string }[] = [
  { status: 'present', label: 'I’m in' },
  { status: 'remote', label: 'Working remote' },
  { status: 'leave', label: 'On leave' },
  { status: 'sick', label: 'Sick today' },
]

/** Daily check-in with an optional wellbeing check. */
export function CheckInCard({ compact = false }: { compact?: boolean }) {
  const [today, setToday] = useState<{ status: AttendanceStatus; check_in_at: string | null; marked_by_other: boolean } | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [mood, setMood] = useState<number | null>(null)
  const [support, setSupport] = useState(false)
  const [note, setNote] = useState('')
  const [welfareSent, setWelfareSent] = useState(false)

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    const { data, error } = await supabase.from('attendance').select('status, check_in_at, marked_by').eq('user_id', user.id).eq('day', todayLagos()).maybeSingle()
    if (error && /does not exist|schema cache/i.test(error.message)) { setHidden(true); return }
    if (data) setToday({ status: data.status as AttendanceStatus, check_in_at: data.check_in_at, marked_by_other: !!data.marked_by && data.marked_by !== user.id })
    setLoaded(true)
  }, [])

  useEffect(() => { load() }, [load])

  const checkIn = async (status: (typeof OPTIONS)[number]['status']) => {
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('dgg_check_in', { p_status: status, p_note: null })
    setBusy(false)
    const msg = rpcError(error, 'Could not check you in. Please try again.')
    if (msg) { setError(msg); return }
    load()
  }

  const sendWelfare = async () => {
    if (!mood) return
    setBusy(true)
    setError(null)
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase.from('welfare_checkins').insert({ user_id: user?.id, mood, needs_support: support, note: note.trim() || null })
    setBusy(false)
    if (error) { setError('Could not send that. Please try again.'); return }
    setWelfareSent(true)
  }

  if (hidden) return null

  return (
    <Card className="border-brand-purple/20">
      <CardContent className={`space-y-4 ${compact ? 'p-4' : 'p-5'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 font-semibold text-gray-900">
            <CalendarCheck className="h-5 w-5 text-brand-purple" /> Today&apos;s check-in
          </p>
          {today && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${ATTENDANCE_STYLE[today.status]}`}>
              {ATTENDANCE_LABEL[today.status]}
              {today.check_in_at ? ` · ${new Date(today.check_in_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' })}` : ''}
            </span>
          )}
        </div>

        {!loaded ? (
          <div className="h-9 animate-pulse rounded bg-gray-100" />
        ) : today?.marked_by_other ? (
          <p className="text-sm text-gray-600">Your attendance for today was recorded by a Cohort Lead. Ask them if it needs changing.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {OPTIONS.map(o => (
              <Button key={o.status} size="sm" disabled={busy}
                variant={today?.status === o.status || (o.status === 'present' && today?.status === 'late') ? 'default' : 'outline'}
                className={today?.status === o.status || (o.status === 'present' && today?.status === 'late') ? 'bg-brand-purple text-white hover:bg-brand-purple/90' : ''}
                onClick={() => checkIn(o.status)}>
                {o.label}
              </Button>
            ))}
            {busy && <Loader2 className="h-4 w-4 animate-spin self-center text-gray-400" />}
          </div>
        )}
        {!today && loaded && <p className="text-xs text-gray-500">Checking in after 10:00 counts as late.</p>}

        <div className="space-y-2 border-t border-gray-100 pt-3">
          <p className="flex items-center gap-2 text-sm font-medium text-gray-800">
            <HeartHandshake className="h-4 w-4 text-brand-gold" /> How are you doing? <span className="text-xs font-normal text-gray-500">(only Cohort Leads and Admin see this)</span>
          </p>
          {welfareSent ? (
            <p className="text-sm text-green-700">Thanks for sharing.{support ? ' A Cohort Lead will reach out.' : ''}</p>
          ) : (
            <>
              <div className="flex gap-1" role="radiogroup" aria-label="Mood">
                {MOODS.map(m => (
                  <button key={m.value} type="button" role="radio" aria-checked={mood === m.value} aria-label={m.label} title={m.label}
                    onClick={() => setMood(m.value)}
                    className={`flex h-10 w-10 items-center justify-center rounded-full text-xl transition ${mood === m.value ? 'bg-purple-100 ring-2 ring-brand-purple' : 'hover:bg-gray-100'}`}>
                    {m.emoji}
                  </button>
                ))}
              </div>
              {mood && (
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-sm text-gray-700">
                    <input type="checkbox" className="h-4 w-4 accent-[#512d7c]" checked={support} onChange={e => setSupport(e.target.checked)} />
                    I&apos;d like someone to check on me
                  </label>
                  <Textarea rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} placeholder="Anything you want to share (optional)" aria-label="Note" />
                  <Button size="sm" variant="outline" disabled={busy} onClick={sendWelfare}>Send</Button>
                </div>
              )}
            </>
          )}
        </div>

        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        {compact && <Link href="/attendance" className="text-xs font-medium text-brand-purple underline">See my attendance</Link>}
      </CardContent>
    </Card>
  )
}
