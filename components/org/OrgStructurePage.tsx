'use client'

import { useCallback, useEffect, useState } from 'react'
import { KeyRound, Loader2, Network, Settings2 } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent } from '@/components/ui/card'
import { loadOrg, type OrgData } from '@/lib/org'
import { useMyAccess } from '@/lib/access'
import { OrgPermissions } from './OrgPermissions'
import { OrgChart } from './OrgChart'
import { OrgManage } from './OrgManage'

export function OrgStructurePage({ isAdmin }: { isAdmin: boolean }) {
  const [data, setData] = useState<OrgData | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [notReady, setNotReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<'chart' | 'manage' | 'permissions'>('chart')
  const access = useMyAccess()
  const canDelegate = isAdmin || !!access?.can_delegate
  const tabs = [
    { id: 'chart' as const, label: 'Chart', Icon: Network },
    ...(isAdmin ? [{ id: 'manage' as const, label: 'Manage', Icon: Settings2 }] : []),
    ...(canDelegate ? [{ id: 'permissions' as const, label: 'Permissions', Icon: KeyRound }] : []),
  ]

  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('tab')
    if (wanted === 'manage' && isAdmin) setTab('manage')
    else if (wanted === 'permissions') setTab('permissions')
  }, [isAdmin])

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
          {tabs.length > 1 && (
            <div role="tablist" aria-label="Structure sections" className="inline-flex rounded-lg border border-gray-200 bg-white p-1">
              {tabs.map(({ id, label, Icon }) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                  className={`flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium transition-colors ${tab === id ? 'bg-brand-purple text-white' : 'text-gray-700 hover:bg-gray-50'}`}>
                  <Icon className="h-4 w-4" /> {label}
                </button>
              ))}
            </div>
          )}
          {tab === 'chart' && <Card><CardContent className="p-4 md:p-6"><OrgChart data={data} currentUserId={userId} isAdmin={isAdmin} /></CardContent></Card>}
          {tab === 'manage' && isAdmin && <OrgManage data={data} onChanged={load} />}
          {tab === 'permissions' && canDelegate && (
            <OrgPermissions data={data} currentUserId={userId} canGiveDelegate={isAdmin || access?.level === 1} onChanged={load} />
          )}
        </>
      )}
    </div>
  )
}
