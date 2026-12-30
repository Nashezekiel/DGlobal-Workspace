'use client'

import { useEffect, useState } from 'react'
import { CheckCircle2, CornerUpLeft, ArrowUpCircle, Loader2 } from 'lucide-react'
import { DECISION_LABEL, fetchTrail, stageWho, type TrailEntry } from '@/lib/reviews'

const ICON = {
  passed: <ArrowUpCircle className="h-4 w-4 text-brand-purple" />,
  returned: <CornerUpLeft className="h-4 w-4 text-orange-600" />,
  approved: <CheckCircle2 className="h-4 w-4 text-green-600" />,
}

/** Who checked a piece of work, in order. */
export function ReviewTrail({ taskId, refreshKey = 0 }: { taskId: string; refreshKey?: number }) {
  const [trail, setTrail] = useState<TrailEntry[] | null>(null)

  useEffect(() => {
    let live = true
    fetchTrail(taskId).then(t => { if (live) setTrail(t) })
    return () => { live = false }
  }, [taskId, refreshKey])

  if (trail === null) return <p className="flex items-center gap-1 text-xs text-gray-400"><Loader2 className="h-3 w-3 animate-spin" /> Loading checks…</p>
  if (trail.length === 0) return <p className="text-xs text-gray-400">No checks yet.</p>

  return (
    <ol className="space-y-2">
      {trail.map((t, i) => (
        <li key={i} className="flex gap-2 text-xs">
          <span className="mt-0.5 shrink-0">{ICON[t.decision]}</span>
          <div className="min-w-0">
            <p className="text-gray-800">
              <span className="font-semibold">{DECISION_LABEL[t.decision]}</span> by {t.reviewer_name}
              <span className="text-gray-500"> · {stageWho(t.stage)} · {new Date(t.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
            </p>
            {t.note && <p className="whitespace-pre-wrap text-gray-600">“{t.note}”</p>}
          </div>
        </li>
      ))}
    </ol>
  )
}
