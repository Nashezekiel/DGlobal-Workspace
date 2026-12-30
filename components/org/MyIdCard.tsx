'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { IdCard } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { POSITION_LEVEL, type OrgPosition } from '@/lib/org'
import { StaffIdCard, type IdCardInfo } from './StaffIdCard'

/** The signed-in person's staff ID card, shown on their profile page. */
export function MyIdCard({ name, avatarUrl }: { name: string; avatarUrl: string | null }) {
  const [info, setInfo] = useState<Omit<IdCardInfo, 'name' | 'avatarUrl'> | null>(null)
  const [level, setLevel] = useState<number | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'none'>('loading')

  useEffect(() => {
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return setState('none')
      const { data: pos, error } = await supabase
        .from('org_positions')
        .select('user_id, position, level, squad_id, staff_number, can_approve, term_ends_on, appointed_on')
        .eq('user_id', user.id)
        .maybeSingle()
      if (error || !pos) return setState('none')
      const p = pos as OrgPosition
      let squadName: string | null = null
      let unitName: string | null = null
      if (p.squad_id) {
        const { data: sq } = await supabase.from('org_squads').select('name, unit_id').eq('id', p.squad_id).maybeSingle()
        squadName = sq?.name ?? null
        if (sq?.unit_id) {
          const { data: unit } = await supabase.from('org_units').select('name').eq('id', sq.unit_id).maybeSingle()
          unitName = unit?.name ?? null
        }
      }
      setInfo({ position: p.position, squadName, unitName, staffNumber: p.staff_number, appointedOn: p.appointed_on, canApprove: p.can_approve })
      setLevel(POSITION_LEVEL[p.position])
      setState('ready')
    }
    load()
  }, [])

  if (state === 'none') return null

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <IdCard className="h-5 w-5" />
          My staff ID
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {state === 'loading' || !info ? (
          <div className="mx-auto h-[214px] max-w-[340px] animate-pulse rounded-2xl bg-gray-100" />
        ) : (
          <>
            <StaffIdCard info={{ ...info, name, avatarUrl }} />
            <p className="text-center text-xs text-gray-500">
              Level {level} · <Link href="/structure" className="font-medium text-brand-purple underline">See where you sit in Our Structure</Link>
            </p>
          </>
        )}
      </CardContent>
    </Card>
  )
}
