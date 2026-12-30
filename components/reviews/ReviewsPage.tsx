'use client'

import { useCallback, useEffect, useState } from 'react'
import { ArrowUpCircle, CheckCircle2, CornerUpLeft, ExternalLink, FileText, Inbox, Link as LinkIcon, Loader2 } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { parseSubmissionContent } from '@/lib/submission'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { ImageLightbox } from '@/components/ImageLightbox'
import { useActionDialog } from '@/components/ActionDialog'
import {
  STAGE_LABEL, STAGE_STYLE, canApprove, reviewTask, wordCount,
  type QueueItem, type ReviewAction,
} from '@/lib/reviews'
import { ReviewTrail } from './ReviewTrail'

const PRIORITY_STYLE = { high: 'bg-red-100 text-red-700', medium: 'bg-yellow-100 text-yellow-800', low: 'bg-gray-100 text-gray-700' }

const ROLE_HELP = {
  leader: 'As Squad Leader, check the work and pass it up to your Operational Manager, or send it back.',
  manager: 'As Operational Manager, check the work and pass it up for final approval, or send it back.',
  approver: 'You are an Approver: give final approval, or send it back.',
  admin: 'You can give final approval at any step.',
}

/** Work waiting for the signed-in person to check (Squad Leaders, Managers, Approvers). */
export function ReviewsPage() {
  const [items, setItems] = useState<QueueItem[]>([])
  const [loading, setLoading] = useState(true)
  const [notReady, setNotReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const { prompt, dialog } = useActionDialog()

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('dgg_review_queue')
    if (error) {
      if (/does not exist|schema cache/i.test(error.message || '')) setNotReady(true)
      else setError("We couldn't load your reviews. Please refresh the page.")
    } else {
      setItems((data || []) as QueueItem[])
      setError(null)
    }
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const act = async (item: QueueItem, action: ReviewAction) => {
    let note: string | null = null
    if (action === 'pass') {
      const v = await prompt({
        title: 'Pass this work up?',
        message: `"${item.title}" will go to the next person in the chain.`,
        label: 'Note for the next reviewer (optional)',
        confirmLabel: 'Pass up',
      })
      if (v === null) return
      note = v || null
    } else if (action === 'return') {
      const v = await prompt({
        title: 'Send this back?',
        message: `Tell ${item.worker_name || 'them'} what to fix on "${item.title}".`,
        label: 'Feedback (required)',
        confirmLabel: 'Send back',
        destructive: true,
        validate: s => (s.trim() ? null : 'Please say what needs fixing.'),
      })
      if (v === null) return
      note = v
    } else {
      const v = await prompt({
        title: 'Approve this work?',
        message: `Add an acceptance note for "${item.title}".`,
        label: 'Acceptance note (at least 5 words)',
        confirmLabel: 'Approve',
        validate: s => (wordCount(s) >= 5 ? null : `Please write at least 5 words (you have ${wordCount(s)}).`),
      })
      if (v === null) return
      note = v
    }

    setBusy(item.task_id)
    setError(null)
    setNotice(null)
    const err = await reviewTask(item.task_id, action, note)
    setBusy(null)
    if (err) {
      setError(err)
      return
    }
    setNotice(action === 'pass' ? 'Passed up. The next reviewer has been told.' : action === 'approve' ? 'Approved. They have been told.' : 'Sent back with your feedback.')
    setItems(prev => prev.filter(i => i.task_id !== item.task_id))
  }

  if (loading) {
    return <div className="flex items-center justify-center py-24 text-gray-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading reviews…</div>
  }

  return (
    <div className="space-y-6">
      {dialog}
      <PageHeader title="Reviews" subtitle="Work from your squad waiting for you to check" />

      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
        <span className="font-bold uppercase tracking-widest text-yellow-700">Approval chain</span>
        {['Member', 'Squad Leader', 'Operational Manager', 'Admin / Approver'].map((s, i, arr) => (
          <span key={s} className="flex items-center gap-2">
            <span className="rounded-full border border-gray-200 bg-white px-3 py-1 font-semibold text-brand-purple">{s}</span>
            {i < arr.length - 1 && <span className="text-brand-gold">→</span>}
          </span>
        ))}
      </div>

      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {notice && <div role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{notice}</div>}
      {notReady && <Card><CardContent className="p-6 text-gray-600">Reviews aren&apos;t set up yet. Please check back soon.</CardContent></Card>}

      {!notReady && items.length === 0 && (
        <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 py-20 text-gray-500">
          <Inbox className="mb-3 h-12 w-12 text-gray-300" />
          <p className="text-lg font-medium text-gray-600">Nothing to check</p>
          <p className="text-sm">You&apos;ll get an alert when someone&apos;s work needs you.</p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {items.map(item => {
          const content = parseSubmissionContent(item.content)
          return (
            <Card key={item.task_id} className="overflow-hidden">
              <CardContent className="space-y-4 p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-semibold text-gray-900">{item.title}</h2>
                    <p className="text-sm text-gray-500">
                      {item.worker_name || 'Staff member'}{item.squad_name ? ` · ${item.squad_name}` : ''}
                      {item.submitted_at ? ` · submitted ${new Date(item.submitted_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STAGE_STYLE[item.stage]}`}>{STAGE_LABEL[item.stage]}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${PRIORITY_STYLE[item.priority] || PRIORITY_STYLE.low}`}>{item.priority}</span>
                  </div>
                </div>

                {item.description && <p className="line-clamp-3 whitespace-pre-wrap text-sm text-gray-700">{item.description}</p>}

                <div className="space-y-2 rounded-lg border border-amber-100 bg-amber-50 p-3">
                  <p className="text-xs font-semibold text-amber-700">Evidence</p>
                  {!content.note && !content.link && !content.image && <p className="text-xs text-amber-700">No evidence attached.</p>}
                  {content.note && (
                    <div className="flex gap-2 rounded-md border border-amber-100 bg-white px-3 py-2">
                      <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" />
                      <p className="whitespace-pre-wrap text-sm text-gray-800">{content.note}</p>
                    </div>
                  )}
                  {content.link && (
                    <a href={content.link} target="_blank" rel="noopener noreferrer"
                      className="flex items-center gap-2 rounded-md border border-blue-100 bg-white px-3 py-2 text-xs text-blue-700 hover:border-blue-300">
                      <LinkIcon className="h-3.5 w-3.5 shrink-0" /><span className="flex-1 truncate">{content.link}</span><ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {content.image && (
                    <div className="overflow-hidden rounded-md border border-amber-100 bg-white">
                      <ImageLightbox src={content.image} alt="Proof submitted" />
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-gray-500">Checks so far</p>
                  <ReviewTrail taskId={item.task_id} />
                </div>

                <p className="text-xs text-gray-500">{ROLE_HELP[item.my_role]}</p>
                <div className="flex flex-wrap gap-2">
                  {canApprove(item.my_role) ? (
                    <Button onClick={() => act(item, 'approve')} disabled={busy === item.task_id} className="bg-green-600 text-white hover:bg-green-700">
                      <CheckCircle2 className="mr-1 h-4 w-4" /> Approve
                    </Button>
                  ) : (
                    <Button onClick={() => act(item, 'pass')} disabled={busy === item.task_id} className="bg-brand-purple text-white hover:bg-brand-purple/90">
                      <ArrowUpCircle className="mr-1 h-4 w-4" /> Pass up
                    </Button>
                  )}
                  <Button variant="outline" onClick={() => act(item, 'return')} disabled={busy === item.task_id}>
                    <CornerUpLeft className="mr-1 h-4 w-4" /> Send back
                  </Button>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
