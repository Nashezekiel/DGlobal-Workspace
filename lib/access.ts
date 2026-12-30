// What the signed-in person can do, for showing menus and tools.
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase/client'

export interface MyAccess {
  is_admin: boolean
  level: number | null
  is_reviewer: boolean
  is_manager: boolean
  in_squad: boolean
  is_exec: boolean
  can_delegate: boolean
  is_cohort_lead: boolean
  is_people_lead: boolean
  oversees_squad: boolean
  can_announce: boolean
  can_bookings: boolean
  can_grant_bookings: boolean
}

const NONE: MyAccess = {
  is_admin: false, level: null, is_reviewer: false, is_manager: false, in_squad: false, is_exec: false, can_delegate: false,
  is_cohort_lead: false, is_people_lead: false, oversees_squad: false, can_announce: false,
  can_bookings: false, can_grant_bookings: false,
}

export async function fetchMyAccess(): Promise<MyAccess> {
  const { data, error } = await supabase.rpc('dgg_my_access')
  if (error || !data) return NONE
  return { ...NONE, ...(data as Partial<MyAccess>) }
}

export function useMyAccess() {
  const [access, setAccess] = useState<MyAccess | null>(null)
  useEffect(() => {
    let live = true
    fetchMyAccess().then(a => { if (live) setAccess(a) })
    return () => { live = false }
  }, [])
  return access
}

// ---------------------------------------------------------------- weeks (Lagos)

/** Monday (YYYY-MM-DD) of the week containing today in Lagos. */
export function thisMonday(): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  return mondayOf(today)
}

export function mondayOf(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00Z`)
  const dow = (d.getUTCDay() + 6) % 7 // Monday = 0
  d.setUTCDate(d.getUTCDate() - dow)
  return d.toISOString().slice(0, 10)
}

export function addWeeks(monday: string, n: number): string {
  const d = new Date(`${monday}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n * 7)
  return d.toISOString().slice(0, 10)
}

export function weekLabel(monday: string): string {
  const start = new Date(`${monday}T12:00:00Z`)
  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + 6)
  const f = (d: Date) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(d)
  return `${f(start)} – ${f(end)}`
}
