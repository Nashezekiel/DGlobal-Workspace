'use client'

import Link from 'next/link'
import { useEffect, useState, useTransition } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { supabase } from '@/lib/supabase/client'
import { Profile } from '@/types'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  MessageSquare,
  ClipboardPlus,
  X,
  CheckCircle2,
  Loader2,
  CalendarClock,
  Flag,
  Users,
  Trash2,
  AlertTriangle,
} from 'lucide-react'
import Image from 'next/image'
import { deleteWorker } from './actions'
import { POSITION_LABEL, type Position } from '@/lib/org'

interface WorkerStats extends Profile {
  position?: Position | null
  staffNumber?: string | null
  tasksAssigned: number
  tasksCompleted: number
}

type TaskSummary = {
  assigned_to: string | null
  assigned_role: string | null
  status: string
}

const taskSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters'),
  description: z.string().trim().min(10, 'Description must be at least 10 characters'),
  due_date: z.string().min(1, 'Due date is required'),
  priority: z.enum(['low', 'medium', 'high']),
}).superRefine((values, ctx) => {
  const dueDate = new Date(values.due_date)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  if (!Number.isNaN(dueDate.getTime()) && dueDate < today) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['due_date'],
      message: 'Due date cannot be in the past',
    })
  }
})

type TaskFormValues = z.infer<typeof taskSchema>

function WorkerAvatar({ worker, size = 'md' }: { worker: WorkerStats; size?: 'sm' | 'md' | 'lg' }) {
  const sizeClasses = {
    sm: 'h-8 w-8 text-xs',
    md: 'h-10 w-10 text-sm',
    lg: 'h-14 w-14 text-lg',
  }

  if (worker.avatar_url) {
    return (
      <div className={`relative ${sizeClasses[size]} rounded-full overflow-hidden ring-2 ring-brand-purple/20 flex-shrink-0`}>
        <Image
          src={worker.avatar_url}
          alt={worker.full_name}
          fill
          className="object-cover"
        />
      </div>
    )
  }

  const initials = worker.full_name
    .split(' ')
    .slice(0, 2)
    .map((n) => n[0])
    .join('')
    .toUpperCase()

  return (
    <div
      className={`${sizeClasses[size]} rounded-full bg-brand-purple/10 text-brand-purple flex items-center justify-center font-bold ring-2 ring-brand-purple/20 flex-shrink-0`}
    >
      {initials}
    </div>
  )
}

export default function TeamManagementPage() {
  const [workers, setWorkers] = useState<WorkerStats[]>([])
  const [loading, setLoading] = useState(true)

  // Message dialog state
  const [messageDialog, setMessageDialog] = useState<{ open: boolean; worker: WorkerStats | null }>({
    open: false,
    worker: null,
  })
  const [message, setMessage] = useState('')
  const [isSendingMessage, setIsSendingMessage] = useState(false)
  const [messageError, setMessageError] = useState<string | null>(null)

  // Assign task panel state
  const [assignPanel, setAssignPanel] = useState<{ open: boolean; worker: WorkerStats | null }>({
    open: false,
    worker: null,
  })
  const [isAssigning, setIsAssigning] = useState(false)
  const [assignStatus, setAssignStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // Profile dialog state
  const [profileDialog, setProfileDialog] = useState<{ open: boolean; worker: WorkerStats | null }>({
    open: false,
    worker: null,
  })

  // Delete dialog state
  const [deleteDialog, setDeleteDialog] = useState<{ open: boolean; worker: WorkerStats | null }>({
    open: false,
    worker: null,
  })
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [isPendingDelete, startDeleteTransition] = useTransition()

  const taskForm = useForm<TaskFormValues>({
    resolver: zodResolver(taskSchema),
    defaultValues: {
      title: '',
      description: '',
      due_date: '',
      priority: 'medium',
    },
  })

  useEffect(() => {
    fetchWorkers()
  }, [])

  const fetchWorkers = async () => {
    setLoading(true)
    const [profilesResult, tasksResult, positionsResult] = await Promise.all([
      supabase.from('profiles').select('*').eq('role', 'worker').eq('approval_status', 'approved').order('full_name', { ascending: true }),
      supabase.from('tasks').select('assigned_to,assigned_role,status'),
      supabase.from('org_positions').select('user_id,position,staff_number'),
    ])
    const positions = new Map(
      ((positionsResult.data || []) as { user_id: string; position: Position; staff_number: string }[]).map(p => [p.user_id, p]),
    )

    const profiles: Profile[] = (profilesResult.data || []) as Profile[]
    const tasks: TaskSummary[] = (tasksResult.data || []) as TaskSummary[]

    const workersWithStats: WorkerStats[] = profiles.map((profile) => {
      const assignedSpecific = tasks.filter((task) => task.assigned_to === profile.id).length
      const completedSpecific = tasks.filter(
        (task) => task.assigned_to === profile.id && task.status === 'completed',
      ).length
      return {
        ...profile,
        position: positions.get(profile.id)?.position ?? null,
        staffNumber: positions.get(profile.id)?.staff_number ?? null,
        tasksAssigned: assignedSpecific,
        tasksCompleted: completedSpecific,
      }
    })

    setWorkers(workersWithStats)
    setLoading(false)
  }

  const handleSendMessage = async () => {
    if (!messageDialog.worker || !message.trim()) return
    setIsSendingMessage(true)

    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setIsSendingMessage(false); return }

    const text = message.trim()
    // Private message the staff member can reply to (Messages → Direct messages).
    const dm = await supabase.from('direct_messages').insert({
      sender_id: user.id,
      recipient_id: messageDialog.worker.id,
      content: text,
    })
    // In-app alert. If direct messages aren't switched on yet, this alert is the message.
    const { error } = await supabase.from('notifications').insert({
      user_id: messageDialog.worker.id,
      type: 'message',
      title: dm.error ? 'Message from Admin' : 'New message from Admin',
      message: text,
      link: dm.error ? '/notifications' : '/messages#direct',
      is_read: false,
    })

    setIsSendingMessage(false)
    if (error) {
      setMessageError('Message not sent. Please try again.')
      return
    }
    setMessageError(null)
    setMessageDialog({ open: false, worker: null })
    setMessage('')
  }

  const openAssignPanel = (worker: WorkerStats) => {
    taskForm.reset()
    setAssignStatus(null)
    setAssignPanel({ open: true, worker })
  }

  const closeAssignPanel = () => {
    setAssignPanel({ open: false, worker: null })
    setAssignStatus(null)
    taskForm.reset()
  }

  const handleAssignTask = async (values: TaskFormValues) => {
    if (!assignPanel.worker) return
    setIsAssigning(true)
    setAssignStatus(null)

    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      setAssignStatus({ type: 'error', text: 'Session expired. Please log in again.' })
      setIsAssigning(false)
      return
    }

    const { error } = await supabase.from('tasks').insert({
      title: values.title.trim(),
      description: values.description.trim(),
      due_date: values.due_date,
      priority: values.priority,
      status: 'pending',
      created_by: user.id,
      assigned_role: 'worker',
      assigned_to: assignPanel.worker.id,
    })

    if (!error) {
      // Send notification to the worker
      await supabase.from('notifications').insert({
        user_id: assignPanel.worker.id,
        type: 'task',
        title: 'New Task Assigned',
        message: `A new ${values.priority} priority task "${values.title}" was assigned to you.`,
        link: '/my-tasks',
        is_read: false,
        metadata: {
          task_title: values.title,
          priority: values.priority,
          action_required: true,
        },
      })

      setAssignStatus({ type: 'success', text: `Task successfully assigned to ${assignPanel.worker.full_name}!` })
      taskForm.reset()
      // Refresh worker stats
      fetchWorkers()
    } else {
      setAssignStatus({ type: 'error', text: 'Failed to assign task. Please try again.' })
    }

    setIsAssigning(false)
  }

  const completionRate = (worker: WorkerStats) => {
    if (worker.tasksAssigned === 0) return 0
    return Math.round((worker.tasksCompleted / worker.tasksAssigned) * 100)
  }

  const handleDeleteWorker = (worker: WorkerStats) => {
    setDeleteError(null)
    setDeleteDialog({ open: true, worker })
  }

  const confirmDelete = () => {
    if (!deleteDialog.worker) return
    const workerToDelete = deleteDialog.worker
    startDeleteTransition(async () => {
      const result = await deleteWorker(workerToDelete.id)
      if (result.success) {
        setWorkers(prev => prev.filter(w => w.id !== workerToDelete.id))
        setDeleteDialog({ open: false, worker: null })
        setProfileDialog({ open: false, worker: null })
      } else {
        setDeleteError(result.error || 'Failed to delete user.')
      }
    })
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Team Management" subtitle="View your team and assign tasks directly from here." />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-brand-purple" />
            Workers ({workers.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="h-8 w-8 animate-spin text-brand-purple" />
            </div>
          ) : workers.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-gray-500">
              <Users className="h-10 w-10 text-gray-300 mb-3" />
              <p className="font-medium">No workers found</p>
              <p className="text-sm mt-1">Approve worker accounts to see them here.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table className="min-w-[1000px]">
                <TableHeader>
                  <TableRow className="bg-gray-50/70">
                    {/* ── Sticky: avatar + first name ─────────────────────── */}
                    <TableHead className="pl-6 sticky left-0 z-20 bg-gray-50/95 after:absolute after:inset-y-0 after:right-0 after:w-px after:bg-gray-200 shadow-[2px_0_4px_-1px_rgba(0,0,0,0.06)]">
                      Member
                    </TableHead>
                    {/* ── Scrollable columns ──────────────────────────────── */}
                    <TableHead className="whitespace-nowrap">Member ID</TableHead>
                    <TableHead>Role/Track</TableHead>
                    <TableHead>Position</TableHead>
                    <TableHead>Tasks Assigned</TableHead>
                    <TableHead>Completed</TableHead>
                    <TableHead>Completion</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="pr-6">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {workers.map((worker) => (
                    <TableRow
                      key={worker.id}
                      className="cursor-pointer hover:bg-brand-purple/5 transition-colors group"
                      onClick={() => openAssignPanel(worker)}
                    >
                      {/* ── Sticky cell: entire area opens profile dialog ─── */}
                      <TableCell className="pl-0 py-0 sticky left-0 z-10 bg-white group-hover:bg-purple-50 transition-colors shadow-[2px_0_4px_-1px_rgba(0,0,0,0.06)]">
                        <button
                          className="flex items-center gap-3 pl-6 py-4 w-full text-left hover:bg-purple-50/60 transition-colors"
                          onClick={(e) => {
                            e.stopPropagation()
                            setProfileDialog({ open: true, worker })
                          }}
                          title="View profile"
                        >
                          <WorkerAvatar worker={worker} size="md" />
                          <div className="min-w-0">
                            <div className="font-semibold text-gray-900 group-hover:text-brand-purple transition-colors whitespace-nowrap">
                              {worker.full_name.split(' ')[0]}
                            </div>
                            <div className="text-xs text-gray-400 whitespace-nowrap">{worker.email.split('@')[0]}</div>
                          </div>
                        </button>
                      </TableCell>

                      {/* ── Member ID ─────────────────────────────────────── */}
                      <TableCell>
                        <span
                          className="font-mono text-[11px] bg-gray-100 text-gray-500 px-2 py-1 rounded tracking-wide select-all cursor-text"
                          title={worker.id}
                        >
                          {worker.id.slice(0, 8).toUpperCase()}
                        </span>
                      </TableCell>

                      <TableCell>
                        <span className="text-sm text-gray-700">{worker.job_role || 'Intern'}</span>
                      </TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-col gap-0.5">
                          <span className="text-sm font-medium text-gray-800 whitespace-nowrap">
                            {worker.position ? POSITION_LABEL[worker.position] : 'Not set'}
                          </span>
                          {worker.staffNumber && <span className="font-mono text-[10px] text-gray-400">{worker.staffNumber}</span>}
                          <Link href="/admin/structure?tab=manage" className="text-[11px] font-medium text-brand-purple hover:underline whitespace-nowrap">
                            Change in Structure
                          </Link>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="font-medium text-gray-900">{worker.tasksAssigned}</span>
                      </TableCell>
                      <TableCell>
                        <span className="font-medium text-gray-900">{worker.tasksCompleted}</span>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="w-20 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-brand-purple rounded-full transition-all"
                              style={{ width: `${completionRate(worker)}%` }}
                            />
                          </div>
                          <span className="text-xs text-gray-500">{completionRate(worker)}%</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="inline-flex items-center rounded-full bg-green-50 px-2 py-1 text-xs font-medium text-green-700 ring-1 ring-inset ring-green-600/20">
                          Active
                        </span>
                      </TableCell>
                      <TableCell className="pr-6">
                        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                          <Button
                            size="sm"
                            className="bg-brand-purple hover:bg-brand-purple/90 text-white text-xs gap-1.5"
                            onClick={(e) => { e.stopPropagation(); openAssignPanel(worker) }}
                          >
                            <ClipboardPlus className="h-3.5 w-3.5" />
                            Assign Task
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-xs gap-1.5"
                            onClick={(e) => {
                              e.stopPropagation()
                              setMessageDialog({ open: true, worker })
                            }}
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            Message
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-xs gap-1.5 text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleDeleteWorker(worker)
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ─── Profile Details Dialog ─── */}
      <Dialog
        open={profileDialog.open}
        onOpenChange={(open) => setProfileDialog({ open, worker: open ? profileDialog.worker : null })}
      >
        <DialogContent className="sm:max-w-md p-0 overflow-hidden gap-0">
          <DialogTitle className="sr-only">Worker Profile</DialogTitle>
          {profileDialog.worker && (() => {
            const w = profileDialog.worker
            const rate = completionRate(w)
            return (
              <div className="flex flex-col">
                {/* Banner + avatar */}
                <div className="bg-gradient-to-br from-brand-purple to-purple-700 px-6 pt-8 pb-14 relative">
                  <button
                    onClick={() => setProfileDialog({ open: false, worker: null })}
                    className="absolute top-4 right-4 rounded-full p-1.5 text-white/70 hover:text-white hover:bg-white/10 transition-colors"
                    aria-label="Close"
                  >
                    <X className="h-4 w-4" />
                  </button>
                  <div className="flex flex-col items-center text-center gap-3">
                    <WorkerAvatar worker={w} size="lg" />
                    <div>
                      <h2 className="text-white font-bold text-xl leading-tight">{w.full_name}</h2>
                      <p className="text-white/60 text-sm mt-0.5">{w.job_role || 'Intern'}</p>
                    </div>
                  </div>
                </div>

                {/* Stats strip */}
                <div className="-mt-6 mx-6 bg-white rounded-xl shadow-md border border-gray-100 flex divide-x divide-gray-100">
                  <div className="flex-1 text-center py-3">
                    <p className="text-[10px] text-gray-400 uppercase tracking-wide">Assigned</p>
                    <p className="font-bold text-gray-900 text-lg">{w.tasksAssigned}</p>
                  </div>
                  <div className="flex-1 text-center py-3">
                    <p className="text-[10px] text-gray-400 uppercase tracking-wide">Completed</p>
                    <p className="font-bold text-green-600 text-lg">{w.tasksCompleted}</p>
                  </div>
                  <div className="flex-1 text-center py-3">
                    <p className="text-[10px] text-gray-400 uppercase tracking-wide">Rate</p>
                    <p className="font-bold text-brand-purple text-lg">{rate}%</p>
                  </div>
                </div>

                {/* Profile details */}
                <div className="px-6 py-5 space-y-3">
                  {/* Email */}
                  <div className="flex items-start gap-3">
                    <span className="text-[10px] uppercase tracking-wide text-gray-400 w-20 pt-0.5 flex-shrink-0">Email</span>
                    <span className="text-sm text-gray-800 break-all">{w.email}</span>
                  </div>

                  {/* Member ID */}
                  <div className="flex items-start gap-3">
                    <span className="text-[10px] uppercase tracking-wide text-gray-400 w-20 pt-0.5 flex-shrink-0">Member ID</span>
                    <span className="font-mono text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded select-all" title={w.id}>
                      {w.id.slice(0, 16).toUpperCase()}…
                    </span>
                  </div>

                  {/* Phone */}
                  {w.phone && (
                    <div className="flex items-start gap-3">
                      <span className="text-[10px] uppercase tracking-wide text-gray-400 w-20 pt-0.5 flex-shrink-0">Phone</span>
                      <span className="text-sm text-gray-800">{w.phone}</span>
                    </div>
                  )}

                  {/* Location */}
                  {w.location && (
                    <div className="flex items-start gap-3">
                      <span className="text-[10px] uppercase tracking-wide text-gray-400 w-20 pt-0.5 flex-shrink-0">Location</span>
                      <span className="text-sm text-gray-800">{w.location}</span>
                    </div>
                  )}

                  {/* Bio */}
                  {w.bio && (
                    <div className="flex items-start gap-3">
                      <span className="text-[10px] uppercase tracking-wide text-gray-400 w-20 pt-0.5 flex-shrink-0">Bio</span>
                      <span className="text-sm text-gray-700 leading-relaxed">{w.bio}</span>
                    </div>
                  )}

                  {/* Joined */}
                  {w.created_at && (
                    <div className="flex items-start gap-3">
                      <span className="text-[10px] uppercase tracking-wide text-gray-400 w-20 pt-0.5 flex-shrink-0">Joined</span>
                      <span className="text-sm text-gray-800">
                        {new Date(w.created_at).toLocaleDateString(undefined, { dateStyle: 'long' })}
                      </span>
                    </div>
                  )}
                </div>

                {/* Action buttons */}
                <div className="px-6 pb-6 flex flex-col gap-3">
                  <div className="flex gap-3">
                    <Button
                      className="flex-1 bg-brand-purple hover:bg-brand-purple/90 text-white gap-2"
                      onClick={() => {
                        setProfileDialog({ open: false, worker: null })
                        openAssignPanel(w)
                      }}
                    >
                      <ClipboardPlus className="h-4 w-4" />
                      Assign Task
                    </Button>
                    <Button
                      variant="outline"
                      className="flex-1 gap-2"
                      onClick={() => {
                        setProfileDialog({ open: false, worker: null })
                        setMessageDialog({ open: true, worker: w })
                      }}
                    >
                      <MessageSquare className="h-4 w-4" />
                      Message
                    </Button>
                  </div>
                  <Button
                    variant="outline"
                    className="w-full gap-2 text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700"
                    onClick={() => {
                      setProfileDialog({ open: false, worker: null })
                      handleDeleteWorker(w)
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                    Delete Worker Account
                  </Button>
                </div>
              </div>
            )
          })()}
        </DialogContent>
      </Dialog>

      {/* ─── Assign Task Dialog ─── */}
      <Dialog
        open={assignPanel.open}
        onOpenChange={(open) => {
          if (!open) closeAssignPanel()
        }}
      >
        <DialogContent className="sm:max-w-lg p-0 overflow-hidden gap-0 [&>button]:hidden">
          <DialogTitle className="sr-only">Assign Task</DialogTitle>
          {assignPanel.worker && (
            <div className="flex flex-col max-h-[90vh]">
              {/* Header */}
              <div className="bg-brand-purple px-6 py-5 flex items-center justify-between flex-shrink-0">
                <div className="flex items-center gap-3">
                  <WorkerAvatar worker={assignPanel.worker} size="md" />
                  <div>
                    <p className="text-xs text-white/70 uppercase tracking-wider font-medium">Assigning task to</p>
                    <h2 className="text-white font-bold text-lg leading-tight">{assignPanel.worker.full_name}</h2>
                    <p className="text-white/60 text-xs">{assignPanel.worker.email}</p>
                  </div>
                </div>
                <button
                  onClick={closeAssignPanel}
                  className="rounded-full p-2 text-white/70 hover:text-white hover:bg-white/10 transition-colors"
                  aria-label="Close panel"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Worker stats bar */}
              <div className="bg-brand-purple/5 border-b border-brand-purple/10 px-6 py-3 flex gap-6 flex-shrink-0">
                <div className="text-center">
                  <p className="text-xs text-gray-500">Assigned</p>
                  <p className="font-bold text-gray-900">{assignPanel.worker.tasksAssigned}</p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-gray-500">Completed</p>
                  <p className="font-bold text-green-700">{assignPanel.worker.tasksCompleted}</p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-gray-500">Rate</p>
                  <p className="font-bold text-brand-purple">{completionRate(assignPanel.worker)}%</p>
                </div>
              </div>

              {/* Form */}
              <div className="flex-1 overflow-y-auto px-6 py-6">
                {assignStatus && (
                  <div
                    className={`mb-5 rounded-xl border px-4 py-3 text-sm flex items-center gap-2 ${
                      assignStatus.type === 'success'
                        ? 'border-green-200 bg-green-50 text-green-700'
                        : 'border-red-200 bg-red-50 text-red-700'
                    }`}
                  >
                    {assignStatus.type === 'success' && <CheckCircle2 className="h-4 w-4 flex-shrink-0" />}
                    {assignStatus.text}
                  </div>
                )}

                <Form {...taskForm}>
                  <form
                    id="assign-task-form"
                    onSubmit={taskForm.handleSubmit(handleAssignTask)}
                    className="space-y-5"
                  >
                    <FormField
                      control={taskForm.control}
                      name="title"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Task Title</FormLabel>
                          <FormControl>
                            <Input placeholder="e.g. Write weekly progress report" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={taskForm.control}
                      name="description"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Description</FormLabel>
                          <FormControl>
                            <Textarea
                              placeholder="Describe the expected outcome, steps, and deliverables."
                              className="min-h-28 resize-none"
                              {...field}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <div className="grid grid-cols-2 gap-4">
                      <FormField
                        control={taskForm.control}
                        name="due_date"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="flex items-center gap-1.5">
                              <CalendarClock className="h-3.5 w-3.5 text-gray-500" />
                              Due Date
                            </FormLabel>
                            <FormControl>
                              <Input type="date" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={taskForm.control}
                        name="priority"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="flex items-center gap-1.5">
                              <Flag className="h-3.5 w-3.5 text-gray-500" />
                              Priority
                            </FormLabel>
                            <Select onValueChange={field.onChange} value={field.value}>
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Select priority" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="low">
                                  <span className="flex items-center gap-1.5">
                                    <span className="h-2 w-2 rounded-full bg-emerald-500 inline-block" />
                                    Low
                                  </span>
                                </SelectItem>
                                <SelectItem value="medium">
                                  <span className="flex items-center gap-1.5">
                                    <span className="h-2 w-2 rounded-full bg-amber-500 inline-block" />
                                    Medium
                                  </span>
                                </SelectItem>
                                <SelectItem value="high">
                                  <span className="flex items-center gap-1.5">
                                    <span className="h-2 w-2 rounded-full bg-red-500 inline-block" />
                                    High
                                  </span>
                                </SelectItem>
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </form>
                </Form>
              </div>

              {/* Footer */}
              <div className="flex-shrink-0 border-t bg-gray-50 px-6 py-4 flex gap-3">
                <Button type="button" variant="outline" onClick={closeAssignPanel} className="flex-1">
                  Cancel
                </Button>
                <Button
                  type="submit"
                  form="assign-task-form"
                  disabled={isAssigning}
                  className="flex-1 bg-brand-purple hover:bg-brand-purple/90 text-white"
                >
                  {isAssigning ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Assigning…
                    </>
                  ) : (
                    <>
                      <ClipboardPlus className="h-4 w-4 mr-2" />
                      Assign Task
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ─── Delete Confirmation Dialog ─── */}
      <Dialog
        open={deleteDialog.open}
        onOpenChange={(open) => {
          if (!open) { setDeleteDialog({ open: false, worker: null }); setDeleteError(null) }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <AlertTriangle className="h-5 w-5" />
              Delete Worker Account
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-gray-700">
              Are you sure you want to permanently delete{' '}
              <span className="font-semibold">{deleteDialog.worker?.full_name}</span>?
            </p>
            <p className="text-sm text-gray-500">
              This will remove their account, profile, and all associated data. This action{' '}
              <span className="font-semibold text-red-600">cannot be undone</span>.
            </p>
            {deleteError && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
                {deleteError}
              </div>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => { setDeleteDialog({ open: false, worker: null }); setDeleteError(null) }}
              disabled={isPendingDelete}
            >
              Cancel
            </Button>
            <Button
              onClick={confirmDelete}
              disabled={isPendingDelete}
              className="bg-red-600 hover:bg-red-700 text-white gap-2"
            >
              {isPendingDelete ? (
                <><Loader2 className="h-4 w-4 animate-spin" />Deleting…</>
              ) : (
                <><Trash2 className="h-4 w-4" />Yes, Delete Account</>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Quick Message Dialog ─── */}
      <Dialog
        open={messageDialog.open}
        onOpenChange={(open) => { setMessageError(null); setMessageDialog({ open, worker: open ? messageDialog.worker : null }) }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3">
              {messageDialog.worker && (
                <WorkerAvatar worker={messageDialog.worker} size="sm" />
              )}
              Message {messageDialog.worker?.full_name}
            </DialogTitle>
          </DialogHeader>
          <Textarea
            placeholder="Enter your message…"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="min-h-28 resize-none"
            aria-label="Message"
          />
          {messageError && <p role="alert" className="text-sm text-red-600">{messageError}</p>}
          <DialogFooter>
            <Button
              onClick={() => setMessageDialog({ open: false, worker: null })}
              variant="outline"
            >
              Cancel
            </Button>
            {messageDialog.worker && (
              <Button asChild variant="ghost" className="text-brand-purple">
                <Link href={`/admin/messages?with=${messageDialog.worker.id}#direct`}>Open conversation</Link>
              </Button>
            )}
            <Button onClick={handleSendMessage} disabled={!message.trim() || isSendingMessage}>
              {isSendingMessage ? (
                <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Sending…</>
              ) : 'Send'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}