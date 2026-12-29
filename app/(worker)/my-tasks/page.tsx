'use client'

import { useEffect, useState, useCallback } from 'react'
import { supabase } from '@/lib/supabase/client'
import { Task } from '@/types'
import { TaskCard } from '@/components/TaskCard'
import { TaskSubmissionDialog } from '@/components/TaskSubmissionDialog'
import { PageHeader } from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Filter, Loader2, ClipboardList } from 'lucide-react'
import {
  DndContext,
  DragEndEvent,
  DragOverEvent,
  DragOverlay,
  DragStartEvent,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  closestCenter,
  useDroppable,
} from '@dnd-kit/core'
import {
  SortableContext,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'

// Columns the worker is allowed to see and interact with
const COLUMNS: { key: Task['status']; title: string; color: string; description: string }[] = [
  { key: 'pending', title: 'To Do', color: 'bg-slate-100 border-slate-300', description: 'Assigned tasks waiting to be started' },
  { key: 'in_progress', title: 'In Progress', color: 'bg-blue-50 border-blue-200', description: 'Tasks you are currently working on' },
  { key: 'under_review', title: 'Review', color: 'bg-amber-50 border-amber-200', description: 'Submitted — awaiting admin approval' },
  { key: 'rejected', title: 'Rejected', color: 'bg-red-50 border-red-200', description: 'Needs revision based on admin feedback' },
  { key: 'completed', title: 'Done', color: 'bg-green-50 border-green-200', description: 'Approved and completed tasks' },
]

// Allowed drag transitions for workers
const ALLOWED_TRANSITIONS: Partial<Record<Task['status'], Task['status'][]>> = {
  pending: ['in_progress'],
  in_progress: ['pending', 'under_review'],
  rejected: ['in_progress'],
  completed: ['achieved'],
}

function DroppableColumn({
  id,
  column,
  colTasks,
  updateTaskStatus
}: {
  id: string
  column: typeof COLUMNS[number]
  colTasks: Task[]
  updateTaskStatus: (taskId: string, status: Task['status']) => void | Promise<boolean>
}) {
  const { setNodeRef } = useDroppable({ id })

  return (
    <div
      ref={setNodeRef}
      id={id}
      className={`rounded-xl border-2 ${column.color} flex flex-col min-h-[200px] overflow-hidden`}
    >
      <div className="p-2 border-b border-inherit bg-white/50">
        <div className="flex items-center justify-between mb-1">
          <h3 className="font-semibold text-sm text-gray-800">{column.title}</h3>
          <Badge variant="secondary" className="text-xs px-1.5 h-5">{colTasks.length}</Badge>
        </div>
        <p className="text-[10px] text-gray-500 leading-tight">{column.description}</p>
      </div>

      <SortableContext
        id={id}
        items={colTasks.map(t => t.id)}
        strategy={verticalListSortingStrategy}
      >
        <div className="flex flex-col gap-1.5 p-1.5 flex-1 min-h-[120px]">
          {colTasks.length === 0 ? (
            <div className="flex-1 flex items-center justify-center">
              <p className="text-xs text-gray-300">Drop here</p>
            </div>
          ) : (
            colTasks.map(task => (
              <TaskCard
                key={task.id}
                task={task}
                onUpdateStatus={updateTaskStatus}
                isWorkerView={true}
              />
            ))
          )}
        </div>
      </SortableContext>
    </div>
  )
}

export default function MyTasksPage() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'low' | 'medium' | 'high'>('all')
  const [activeTask, setActiveTask] = useState<Task | null>(null)
  const [submittingTask, setSubmittingTask] = useState<Task | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState(false)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  )

  useEffect(() => {
    const fetchTasks = async () => {
      setLoading(true)
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { setLoading(false); return }

      const { data: tasksData, error: tasksError } = await supabase
        .from('tasks')
        .select('*')
        .or(`assigned_to.eq.${user.id},and(assigned_role.eq.worker,assigned_to.is.null)`)
        .order('created_at', { ascending: false })

      if (tasksError) {
        setLoadError(true)
        setLoading(false)
        return
      }

      const { data: submissionsData } = await supabase
        .from('submissions')
        .select('task_id, status, admin_feedback, submitted_at')
        .eq('worker_id', user.id)
        .eq('status', 'rejected')
        .order('submitted_at', { ascending: false })

      const feedbackMap = new Map<string, string>()
        ; (submissionsData || []).forEach((s: { task_id: string; admin_feedback: string | null }) => {
          if (!feedbackMap.has(s.task_id) && s.admin_feedback) {
            feedbackMap.set(s.task_id, s.admin_feedback)
          }
        })

      // Only attach the latest rejection feedback to tasks that are *currently* rejected.
      // (Previously any old rejection forced the task back into the Rejected column.)
      const hydrated = ((tasksData || []) as Task[]).map(task => {
        const feedback = feedbackMap.get(task.id)
        if (task.status === 'rejected' && feedback && !task.admin_feedback) {
          return { ...task, admin_feedback: feedback }
        }
        return task
      })

      setTasks(hydrated)
      setLoading(false)
    }

    fetchTasks()
  }, [])

  const updateTaskStatus = useCallback(async (taskId: string, status: Task['status']): Promise<boolean> => {
    setActionError(null)
    // 'under_review' is only reached through TaskSubmissionDialog, which already saved
    // the submission, moved the task and alerted Admin. Just reflect it locally.
    if (status === 'under_review') {
      setTasks(prev => prev.map(t => t.id === taskId ? { ...t, status } : t))
      return true
    }

    const { error } = await supabase
      .from('tasks')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', taskId)

    if (error) {
      console.error('Error updating task status:', error)
      setActionError(`Couldn't update the task: ${error.message || 'unknown error'}. Please try again.`)
      return false
    }

    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, status } : t))
    return true
  }, [])

  const handleDragStart = (event: DragStartEvent) => {
    const task = tasks.find(t => t.id === event.active.id)
    setActiveTask(task || null)
  }

  const handleDragEnd = (event: DragEndEvent) => {
    const originalTask = activeTask
    setActiveTask(null)
    const { active, over } = event

    const taskId = active.id as string
    if (!originalTask) return

    // If over is null, the drag was cancelled or dropped outside, so we revert any optimistic update
    if (!over) {
      setTasks(prev => prev.map(t => t.id === taskId ? { ...t, status: originalTask.status } : t))
      return
    }

    // Find the task's current status in the UI (which includes any optimistic updates from handleDragOver)
    const currentUiTask = tasks.find(t => t.id === taskId)
    const currentUiStatus = currentUiTask?.status ?? originalTask.status

    // If the status didn't change from the original, we don't need to do anything
    if (currentUiStatus === originalTask.status) return

    // If it was moved to 'under_review', we must intercept it
    if (currentUiStatus === 'under_review') {
      // Revert local optimistic status back to 'in_progress' so the card returns to its column
      setTasks(prev => prev.map(t => t.id === taskId ? { ...t, status: 'in_progress' } : t))
      setSubmittingTask(originalTask)
      return
    }

    // Otherwise, persist the new status to the database (and undo the move if it fails)
    updateTaskStatus(taskId, currentUiStatus).then(ok => {
      if (!ok) setTasks(prev => prev.map(t => t.id === taskId ? { ...t, status: originalTask.status } : t))
    })
  }

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return

    const taskId = active.id as string
    const task = tasks.find(t => t.id === taskId)
    if (!task) return

    const targetStatus = COLUMNS.find(c => c.key === over.id)?.key
      ?? tasks.find(t => t.id === over.id)?.status

    if (!targetStatus || targetStatus === task.status) return

    const allowed = ALLOWED_TRANSITIONS[task.status]
    if (!allowed?.includes(targetStatus)) return

    // Optimistic update for smooth UI
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, status: targetStatus } : t))
  }

  const visibleTasks = tasks.filter(task => {
    if (search.trim()) {
      const term = search.toLowerCase()
      if (!task.title.toLowerCase().includes(term) && !(task.description || '').toLowerCase().includes(term)) return false
    }
    if (priorityFilter !== 'all' && task.priority !== priorityFilter) return false
    return true
  })

  return (
    <div className="space-y-6">
      <PageHeader title="My Tasks" subtitle="Your personal Kanban board — drag tasks or use the action buttons." />

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
        <Input
          placeholder="Search tasks..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="sm:max-w-xs"
        />
        <div className="flex items-center gap-2">
          <Filter className="h-4 w-4 text-gray-400" />
          <Select
            value={priorityFilter}
            onValueChange={(v: 'all' | 'low' | 'medium' | 'high') => setPriorityFilter(v)}
          >
            <SelectTrigger className="w-[140px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Priorities</SelectItem>
              <SelectItem value="high">High</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="low">Low</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-2 text-sm text-gray-500 ml-auto">
          <ClipboardList className="h-4 w-4" />
          <span>{visibleTasks.length} tasks</span>
        </div>
      </div>

      {actionError && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {actionError}
        </div>
      )}

      {loadError ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-10 text-center text-sm text-red-700">
          We couldn&apos;t load your tasks. Please refresh the page.
        </div>
      ) : loading ? (
        <div className="flex items-center gap-2 text-gray-500 py-12 justify-center">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Loading your tasks...</span>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2">
            {COLUMNS.map(column => {
              const colTasks = visibleTasks.filter(t => t.status === column.key)
              return (
                <DroppableColumn
                  key={column.key}
                  id={column.key}
                  column={column}
                  colTasks={colTasks}
                  updateTaskStatus={updateTaskStatus}
                />
              )
            })}
          </div>

          {/* Drag Overlay (ghost card while dragging) */}
          <DragOverlay>
            {activeTask && (
              <div className="rotate-2 scale-105 opacity-90">
                <TaskCard task={activeTask} isWorkerView={true} />
              </div>
            )}
          </DragOverlay>
        </DndContext>
      )}

      {submittingTask && (
        <TaskSubmissionDialog
          task={submittingTask}
          open={!!submittingTask}
          onOpenChange={(open) => {
            if (!open) setSubmittingTask(null)
          }}
          onSubmitted={() => {
            updateTaskStatus(submittingTask.id, 'under_review')
            setSubmittingTask(null)
          }}
        />
      )}
    </div>
  )
}