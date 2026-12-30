'use client'

import { useEffect, useState, useCallback } from 'react'
import { supabase } from '@/lib/supabase/client'
import { parseSubmissionContent } from '@/lib/submission'
import { Task } from '@/types'
import { TaskCard } from '@/components/TaskCard'
import { PageHeader } from '@/components/PageHeader'
import {
  Loader2,
  Inbox,
  Link as LinkIcon,
  Image as ImageIcon,
  FileText,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Paperclip,
} from 'lucide-react'
import { ImageLightbox } from '@/components/ImageLightbox'
import { useActionDialog } from '@/components/ActionDialog'
import { ReviewTrail } from '@/components/reviews/ReviewTrail'
import { STAGE_LABEL, STAGE_STYLE, type ReviewStage } from '@/lib/reviews'

// ─── Extended type that includes the joined submissions ───────────────────────
interface TaskWithSubmissions extends Task {
  submissions?: Array<{
    id: string
    content: string
    status: string
    submitted_at: string
    profiles?: { full_name: string }
  }>
}

// ─── Collapsible evidence panel rendered below each TaskCard ─────────────────
function EvidencePanel({
  submissions,
}: {
  submissions: TaskWithSubmissions['submissions']
}) {
  const [open, setOpen] = useState(false)

  if (!submissions || submissions.length === 0) return null

  // Show the most recently submitted entry
  const latest = [...submissions].sort(
    (a, b) =>
      new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime()
  )[0]

  const content = parseSubmissionContent(latest.content)
  const hasEvidence = content.note || content.link || content.image

  if (!hasEvidence) return null

  // Build a short summary for the toggle button
  const badges: string[] = []
  if (content.note) badges.push('Note')
  if (content.link) badges.push('Link')
  if (content.image) badges.push('Image')

  return (
    <div className="rounded-b-xl border border-t-0 border-amber-200 overflow-hidden">
      {/* Toggle button */}
      <button
        onClick={() => setOpen(prev => !prev)}
        className="w-full flex items-center gap-2 px-3 py-2 bg-amber-50 hover:bg-amber-100 transition-colors text-left"
      >
        <Paperclip className="h-3.5 w-3.5 text-amber-600 flex-shrink-0" />
        <span className="text-xs font-semibold text-amber-700 flex-1">
          View Evidence
        </span>
        {/* Attachment type badges */}
        <span className="flex items-center gap-1">
          {badges.map(b => (
            <span
              key={b}
              className="text-[10px] bg-amber-200 text-amber-800 rounded-full px-1.5 py-0 font-medium"
            >
              {b}
            </span>
          ))}
        </span>
        {open
          ? <ChevronUp className="h-3.5 w-3.5 text-amber-500 flex-shrink-0" />
          : <ChevronDown className="h-3.5 w-3.5 text-amber-500 flex-shrink-0" />}
      </button>

      {/* Collapsible body */}
      {open && (
        <div className="bg-amber-50 border-t border-amber-100 p-3 space-y-2">
          {/* Submitted by + timestamp */}
          <p className="text-[10px] text-amber-500 flex items-center justify-between">
            {latest.profiles?.full_name && (
              <span className="font-medium text-amber-700">by {latest.profiles.full_name}</span>
            )}
            <span>Submitted: {new Date(latest.submitted_at).toLocaleString()}</span>
          </p>

          {/* Submission note */}
          {content.note && (
            <div className="flex gap-2 bg-white rounded-md px-3 py-2 border border-amber-100">
              <FileText className="h-3.5 w-3.5 text-gray-400 mt-0.5 flex-shrink-0" />
              <p className="text-sm text-amber-900 whitespace-pre-wrap leading-relaxed">{content.note}</p>
            </div>
          )}

          {/* Proof link */}
          {content.link && (
            <a
              href={content.link}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 text-sm text-blue-700 hover:text-blue-900 bg-white rounded-md px-3 py-2 border border-blue-100 hover:border-blue-300 transition-colors group"
            >
              <LinkIcon className="h-3.5 w-3.5 flex-shrink-0 text-blue-500" />
              <span className="truncate flex-1 text-xs">{content.link}</span>
              <ExternalLink className="h-3 w-3 flex-shrink-0 opacity-40 group-hover:opacity-100 transition-opacity" />
            </a>
          )}

          {/* Proof image — click to enlarge */}
          {content.image && (
            <div className="rounded-md overflow-hidden border border-amber-100 bg-white">
              <div className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-50 border-b border-amber-100">
                <ImageIcon className="h-3.5 w-3.5 text-green-600" />
                <span className="text-xs text-gray-500">Screenshot / Proof Image — click to enlarge</span>
              </div>
              <ImageLightbox src={content.image} alt="Proof submitted by worker" />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────
export default function AdminTaskReviewPage() {
  const [tasks, setTasks] = useState<TaskWithSubmissions[]>([])
  const [actionError, setActionError] = useState<string | null>(null)
  const { prompt, dialog } = useActionDialog()
  const [loading, setLoading] = useState(true)
  const [stages, setStages] = useState<Record<string, ReviewStage>>({})

  useEffect(() => {
    fetchReviewTasks()
  }, [])

  const fetchReviewTasks = async () => {
    setLoading(true)

    // Join the submissions table so the evidence is available immediately
    const { data } = await supabase
      .from('tasks')
      .select(`
        *,
        submissions(
          id,
          content,
          status,
          submitted_at,
          profiles!worker_id(full_name)
        )
      `)
      .eq('status', 'under_review')
      .order('updated_at', { ascending: false })

    const list = (data as TaskWithSubmissions[]) || []
    setTasks(list)

    // Where each task is in the approval chain (missing = straight to Admin)
    if (list.length) {
      const { data: st } = await supabase.from('task_review_stage').select('task_id, stage').in('task_id', list.map(t => t.id))
      setStages(Object.fromEntries(((st || []) as Array<{ task_id: string; stage: ReviewStage }>).map(r => [r.task_id, r.stage])))
    }
    setLoading(false)
  }

  const handleUpdateStatus = useCallback(
    async (taskId: string, status: Task['status']) => {
      const task = tasks.find(t => t.id === taskId)
      if (!task) return

      let feedback = ''

      setActionError(null)
      const countWords = (s: string) => s.split(/\s+/).filter(Boolean).length

      if (status === 'rejected') {
        const reason = await prompt({
          title: 'Reject this task?',
          message: `Tell the staff member what to fix on "${task.title}".`,
          label: 'Feedback (required)',
          confirmLabel: 'Reject',
          destructive: true,
        })
        if (reason === null) return // Admin cancelled
        feedback = reason
      } else if (status === 'completed') {
        const note = await prompt({
          title: 'Approve this task?',
          message: `Add an acceptance note for "${task.title}".`,
          label: 'Acceptance note (at least 5 words)',
          confirmLabel: 'Approve',
          validate: v => {
            const n = countWords(v)
            return n >= 5 ? null : `Please write at least 5 words (you have ${n}).`
          },
        })
        if (note === null) return // Admin cancelled
        feedback = note
      }

      // 1. Update the task status and feedback
      const { error: taskError } = await supabase
        .from('tasks')
        .update({ 
          status, 
          admin_feedback: feedback || null,
          updated_at: new Date().toISOString() 
        })
        .eq('id', taskId)

      if (taskError) {
        console.error('Failed to update task:', taskError)
        setActionError('Failed to update task. Please try again.')
        return
      }

      // 2. Stamp the most recent submission with the status and feedback
      if (status === 'completed' || status === 'rejected') {
        const { data: latestSubmission } = await supabase
          .from('submissions')
          .select('id')
          .eq('task_id', taskId)
          .order('submitted_at', { ascending: false })
          .limit(1)
          .single()

        if (latestSubmission) {
          await supabase
            .from('submissions')
            .update({
              status: status === 'completed' ? 'approved' : 'rejected',
              feedback: feedback || null,
              admin_feedback: feedback || null,
              reviewed_at: new Date().toISOString(),
            })
            .eq('id', latestSubmission.id)
        }
      }

      // 3. Notify the assigned worker
      if (task.assigned_to) {
        await supabase.from('notifications').insert({
          user_id: task.assigned_to,
          type: 'task',
          title: status === 'completed' ? 'Submission Approved ✅' : 'Submission Rejected',
          message:
            status === 'completed'
              ? `Your work on "${task.title}" was approved. Note from admin: ${feedback}`
              : `Your work on "${task.title}" was rejected. Feedback: ${feedback}`,
          link: '/my-tasks',
          is_read: false,
        })
      }

      // 4. Remove from the review queue
      setTasks(prev => prev.filter(t => t.id !== taskId))
    },
    [tasks, prompt]
  )

  return (
    <div className="space-y-6">
      {dialog}
      {actionError && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {actionError}
        </div>
      )}
      <PageHeader
        title="Task Review"
        subtitle="Work moves Member → Squad Leader → Operational Manager → you. You can approve at any step."
      />

      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 text-gray-500">
          <Loader2 className="h-8 w-8 animate-spin mb-4 text-brand-purple" />
          <p>Loading tasks under review...</p>
        </div>
      ) : tasks.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-gray-500 border-2 border-dashed border-gray-200 rounded-xl bg-gray-50">
          <Inbox className="h-12 w-12 text-gray-300 mb-3" />
          <p className="text-lg font-medium text-gray-600">No tasks to review</p>
          <p className="text-sm">All caught up! Workers haven&apos;t submitted any new tasks.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {tasks.map(task => (
            // Wrapper keeps the TaskCard and its EvidencePanel visually connected
            <div key={task.id} className="flex flex-col">
              <div className="mb-1 flex items-center gap-2">
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STAGE_STYLE[stages[task.id] || 'admin']}`}>
                  {STAGE_LABEL[stages[task.id] || 'admin']}
                </span>
              </div>
              <TaskCard
                task={task}
                onUpdateStatus={handleUpdateStatus}
                isWorkerView={false}
              />
              <EvidencePanel submissions={task.submissions} />
              <details className="mt-2 rounded-lg border border-gray-200 bg-white px-3 py-2">
                <summary className="cursor-pointer text-xs font-semibold text-gray-600">Checks so far</summary>
                <div className="pt-2"><ReviewTrail taskId={task.id} /></div>
              </details>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
