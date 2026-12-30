'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Network, Settings2 } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent } from '@/components/ui/card'
import { loadOrg, type OrgData } from '@/lib/org'
import { OrgChart } from './OrgChart'
import { OrgManage } from './OrgManage'

export function OrgStructurePage({ isAdmin }: { isAdmin: boolean }) {
  const [data, setData] = useState<OrgData | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [notReady, setNotReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<'chart' | 'manage'>('chart')

  const load = useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser()
      setUserId(user?.id ?? null)
      const org = await loadOrg()
      if (!org) setNotReady(true)
      else setData(org)
      setError(null)
    } catch {
      setError("We couldn't load the structure. Please refresh the page.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  if (loading) {
    return <div className="flex items-center justify-center py-24 text-gray-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading structure…</div>
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Our Structure" subtitle="How D-Global Growthfield is led, organised and kept accountable" />
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {notReady && <Card><CardContent className="p-6 text-gray-600">The structure isn&apos;t set up yet. Please check back soon.</CardContent></Card>}

      {data && (
        <>
          {isAdmin && (
            <div role="tablist" aria-label="Structure sections" className="inline-flex rounded-lg border border-gray-200 bg-white p-1">
              {([['chart', 'Chart', Network], ['manage', 'Manage', Settings2]] as const).map(([id, label, Icon]) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                  className={`flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium transition-colors ${tab === id ? 'bg-brand-purple text-white' : 'text-gray-700 hover:bg-gray-50'}`}>
                  <Icon className="h-4 w-4" /> {label}
                </button>
              ))}
            </div>
          )}
          {tab === 'chart' || !isAdmin
            ? <Card><CardContent className="p-4 md:p-6"><OrgChart data={data} currentUserId={userId} isAdmin={isAdmin} /></CardContent></Card>
            : <OrgManage data={data} onChanged={load} />}
        </>
      )}
    </div>
  )
}
