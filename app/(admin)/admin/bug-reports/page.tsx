'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase/client'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Bug, Loader2 } from 'lucide-react'
import type { BugReport } from '@/types'

type Row = BugReport & { profiles?: { full_name: string } | null }

const STATUSES: BugReport['status'][] = ['open', 'in_progress', 'resolved', 'closed']
const STATUS_LABEL: Record<BugReport['status'], string> = {
  open: 'Open',
  in_progress: 'In progress',
  resolved: 'Resolved',
  closed: 'Closed',
}
const SEVERITY_STYLE: Record<BugReport['severity'], string> = {
  critical: 'bg-red-100 text-red-700',
  high: 'bg-orange-100 text-orange-700',
  medium: 'bg-yellow-100 text-yellow-800',
  low: 'bg-gray-100 text-gray-700',
}

export default function AdminBugReportsPage() {
  const [reports, setReports] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | BugReport['status']>('open')

  useEffect(() => {
    const load = async () => {
      const { data, error } = await supabase
        .from('bug_reports')
        .select('id,title,description,severity,status,reported_by,created_at,resolved_at,profiles!reported_by(full_name)')
        .order('created_at', { ascending: false })
        .limit(200)
      if (error) setError("We couldn't load bug reports. Please refresh the page.")
      else setReports((data || []) as unknown as Row[])
      setLoading(false)
    }
    load()
  }, [])

  const updateStatus = async (id: string, status: BugReport['status']) => {
    setError(null)
    const { data: { user } } = await supabase.auth.getUser()
    const done = status === 'resolved' || status === 'closed'
    const patch = {
      status,
      resolved_at: done ? new Date().toISOString() : null,
      resolved_by: done ? user?.id ?? null : null,
    }
    const { error } = await supabase.from('bug_reports').update(patch).eq('id', id)
    if (error) {
      setError('Could not update that report. Please try again.')
      return
    }
    setReports(prev => prev.map(r => (r.id === id ? { ...r, ...patch, resolved_at: patch.resolved_at ?? undefined, resolved_by: patch.resolved_by ?? undefined } : r)))
  }

  const visible = filter === 'all' ? reports : reports.filter(r => r.status === filter)

  return (
    <div className="space-y-6">
      <PageHeader title="Bug Reports" subtitle="Problems reported by staff. Update the status as you work through them." />

      <div className="flex items-center gap-2">
        <label htmlFor="bug-filter" className="text-sm text-gray-600">Show</label>
        <Select value={filter} onValueChange={v => setFilter(v as typeof filter)}>
          <SelectTrigger id="bug-filter" className="w-[160px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All reports</SelectItem>
            {STATUSES.map(s => (
              <SelectItem key={s} value={s}>{STATUS_LABEL[s]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-gray-500">
          <Loader2 className="h-5 w-5 animate-spin" /> Loading bug reports...
        </div>
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 py-16 text-gray-500">
          <Bug className="mb-3 h-10 w-10 text-gray-300" />
          <p className="font-medium text-gray-600">No bug reports here</p>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map(r => (
            <Card key={r.id}>
              <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-gray-900">{r.title}</h3>
                    <Badge className={SEVERITY_STYLE[r.severity] || SEVERITY_STYLE.low}>{r.severity}</Badge>
                  </div>
                  <p className="whitespace-pre-wrap break-words text-sm text-gray-600">{r.description}</p>
                  <p className="text-xs text-gray-400">
                    {r.profiles?.full_name || 'Staff member'} · {new Date(r.created_at).toLocaleString()}
                  </p>
                </div>
                <div className="flex-shrink-0">
                  <label htmlFor={`status-${r.id}`} className="sr-only">Status for {r.title}</label>
                  <Select value={r.status} onValueChange={v => updateStatus(r.id, v as BugReport['status'])}>
                    <SelectTrigger id={`status-${r.id}`} className="w-[150px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {STATUSES.map(s => (
                        <SelectItem key={s} value={s}>{STATUS_LABEL[s]}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
