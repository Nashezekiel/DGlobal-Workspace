'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Crown, Loader2, Trophy, Vote } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useActionDialog } from '@/components/ActionDialog'
import { fetchStaffList, monthLabel, rpcError, todayLagos } from '@/lib/cohort'

type Role = 'cohort_lead' | 'assistant_cohort_lead'
type Status = 'nominating' | 'voting' | 'closed' | 'appointed' | 'cancelled'

interface Election { id: string; term_month: string; status: Status; closes_on: string | null; created_at: string }
interface Nomination { id: string; election_id: string; nominee_id: string; role: Role; nominated_by: string | null; statement: string | null }
interface Result { role: Role; nominee_id: string; name: string; votes: number }

const ROLE_LABEL: Record<Role, string> = { cohort_lead: 'Cohort Lead', assistant_cohort_lead: 'Assistant Cohort Lead' }
const STATUS_LABEL: Record<Status, string> = {
  nominating: 'Nominations open', voting: 'Voting open', closed: 'Voting closed', appointed: 'Appointed', cancelled: 'Cancelled',
}
const ROLES: Role[] = ['cohort_lead', 'assistant_cohort_lead']

function nextMonth(): string {
  const t = todayLagos()
  const d = new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)), 1))
  return d.toISOString().slice(0, 10)
}

/** Monthly Cohort Lead + Assistant election: nominate, vote in secret, appoint. */
export function ElectionsPage({ isAdmin }: { isAdmin: boolean }) {
  const [userId, setUserId] = useState<string | null>(null)
  const [elections, setElections] = useState<Election[]>([])
  const [noms, setNoms] = useState<Nomination[]>([])
  const [myVotes, setMyVotes] = useState<Record<string, string>>({})
  const [results, setResults] = useState<Result[]>([])
  const [turnout, setTurnout] = useState(0)
  const [staff, setStaff] = useState<Array<{ id: string; name: string }>>([])
  const [loading, setLoading] = useState(true)
  const [notReady, setNotReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [nominee, setNominee] = useState('')
  const [nomRole, setNomRole] = useState<Role>('cohort_lead')
  const [statement, setStatement] = useState('')
  const { confirm, dialog } = useActionDialog()

  const current = elections[0] || null

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    setUserId(user?.id ?? null)
    const { data: els, error } = await supabase.from('cohort_elections').select('*').order('term_month', { ascending: false }).limit(12)
    if (error) {
      if (/does not exist|schema cache/i.test(error.message)) setNotReady(true)
      else setError("We couldn't load elections.")
      setLoading(false)
      return
    }
    const list = (els || []) as Election[]
    setElections(list)
    const cur = list[0]
    if (cur) {
      const [n, v, r, t] = await Promise.all([
        supabase.from('cohort_nominations').select('*').eq('election_id', cur.id).order('created_at'),
        supabase.from('cohort_votes').select('role, nominee_id').eq('election_id', cur.id),
        supabase.rpc('dgg_election_results', { p_election: cur.id }),
        supabase.rpc('dgg_election_turnout', { p_election: cur.id }),
      ])
      setNoms((n.data || []) as Nomination[])
      setMyVotes(Object.fromEntries(((v.data || []) as Array<{ role: Role; nominee_id: string }>).map(x => [x.role, x.nominee_id])))
      setResults((r.data || []) as Result[])
      setTurnout(typeof t.data === 'number' ? t.data : 0)
    }
    setStaff(await fetchStaffList())
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const nameOf = useMemo(() => {
    const map = Object.fromEntries(staff.map(s => [s.id, s.name]))
    return (id: string | null) => (id ? map[id] || 'Staff member' : '')
  }, [staff])

  const run = async (fn: () => PromiseLike<{ error: { message?: string } | null }>, ok: string) => {
    setBusy(true)
    setError(null)
    setNotice(null)
    const { error } = await fn()
    setBusy(false)
    const msg = rpcError(error, 'That did not save. Please try again.')
    if (msg) { setError(msg); return false }
    setNotice(ok)
    load()
    return true
  }

  const open = () => run(
    () => supabase.from('cohort_elections').insert({ term_month: nextMonth(), created_by: userId }),
    `Nominations are open for ${monthLabel(nextMonth())}. Everyone has been told.`)

  const setStatus = async (status: Status) => {
    if (!current) return
    if (status === 'closed' && !(await confirm({ title: 'Close voting?', message: 'Results will be shown to everyone.', confirmLabel: 'Close voting' }))) return
    run(() => supabase.from('cohort_elections').update({ status }).eq('id', current.id), STATUS_LABEL[status] + '.')
  }

  const appoint = async () => {
    if (!current) return
    if (!(await confirm({ title: 'Appoint the winners?', message: `The top vote for each role becomes ${monthLabel(current.term_month)} Cohort Leadership. The current Cohort Leads go back to members.`, confirmLabel: 'Appoint' }))) return
    run(() => supabase.rpc('dgg_election_appoint', { p_election: current.id }), 'Appointed. Our Structure is updated and everyone has been told.')
  }

  const nominate = () => {
    if (!current || !nominee) return
    run(() => supabase.from('cohort_nominations').insert({
      election_id: current.id, nominee_id: nominee, role: nomRole, nominated_by: userId, statement: statement.trim() || null,
    }), `${nameOf(nominee)} nominated for ${ROLE_LABEL[nomRole]}.`).then(ok => { if (ok) { setNominee(''); setStatement('') } })
  }

  const withdraw = (n: Nomination) => run(() => supabase.from('cohort_nominations').delete().eq('id', n.id), 'Nomination removed.')

  const vote = (role: Role, nomineeId: string) => {
    if (!current || !userId) return
    run(() => supabase.from('cohort_votes').upsert({ election_id: current.id, role, voter_id: userId, nominee_id: nomineeId }, { onConflict: 'election_id,role,voter_id' }),
      `Vote saved for ${ROLE_LABEL[role]}. You can change it until voting closes.`)
  }

  if (loading) return <div className="flex items-center justify-center py-24 text-gray-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading…</div>

  const canOpenNew = isAdmin && (!current || ['appointed', 'cancelled'].includes(current.status)) && current?.term_month !== nextMonth()

  return (
    <div className="space-y-6">
      {dialog}
      <PageHeader title="Cohort Elections" subtitle="Elect the Cohort Lead and Assistant Lead every month. Votes are secret." />
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {notice && <div role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{notice}</div>}
      {notReady && <Card><CardContent className="p-6 text-gray-600">Elections aren&apos;t set up yet.</CardContent></Card>}

      {!notReady && !current && (
        <Card><CardContent className="space-y-3 p-6 text-gray-600">
          <p>No election yet.</p>
          {isAdmin && <Button onClick={open} disabled={busy} className="bg-brand-purple text-white hover:bg-brand-purple/90">Open nominations for {monthLabel(nextMonth())}</Button>}
        </CardContent></Card>
      )}

      {current && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
            <CardTitle className="flex items-center gap-2 text-lg"><Vote className="h-5 w-5 text-brand-purple" /> {monthLabel(current.term_month)} Cohort Leadership</CardTitle>
            <span className="rounded-full bg-purple-100 px-3 py-1 text-xs font-semibold text-brand-purple">{STATUS_LABEL[current.status]}</span>
          </CardHeader>
          <CardContent className="space-y-6">
            {isAdmin && (
              <div className="flex flex-wrap gap-2 rounded-lg bg-gray-50 p-3">
                {current.status === 'nominating' && <Button size="sm" disabled={busy || noms.length === 0} onClick={() => setStatus('voting')}>Start voting</Button>}
                {current.status === 'voting' && <Button size="sm" disabled={busy} onClick={() => setStatus('closed')}>Close voting</Button>}
                {current.status === 'closed' && <Button size="sm" disabled={busy} onClick={appoint} className="bg-brand-purple text-white hover:bg-brand-purple/90"><Crown className="mr-1 h-4 w-4" /> Appoint winners</Button>}
                {['nominating', 'voting'].includes(current.status) && <Button size="sm" variant="ghost" className="text-red-600" disabled={busy} onClick={() => setStatus('cancelled')}>Cancel election</Button>}
                {canOpenNew && <Button size="sm" variant="outline" disabled={busy} onClick={open}>Open {monthLabel(nextMonth())}</Button>}
                <span className="self-center text-xs text-gray-500">{turnout} voted so far</span>
              </div>
            )}

            {current.status === 'nominating' && (
              <div className="grid gap-3 rounded-lg border border-purple-100 p-4 md:grid-cols-[1fr_12rem]">
                <div className="space-y-1">
                  <Label htmlFor="nominee">Nominate someone (or yourself)</Label>
                  <Select value={nominee} onValueChange={setNominee}>
                    <SelectTrigger id="nominee"><SelectValue placeholder="Pick a person" /></SelectTrigger>
                    <SelectContent>{staff.map(s => <SelectItem key={s.id} value={s.id}>{s.name}{s.id === userId ? ' (you)' : ''}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="nom-role">For</Label>
                  <Select value={nomRole} onValueChange={v => setNomRole(v as Role)}>
                    <SelectTrigger id="nom-role"><SelectValue /></SelectTrigger>
                    <SelectContent>{ROLES.map(r => <SelectItem key={r} value={r}>{ROLE_LABEL[r]}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1 md:col-span-2">
                  <Label htmlFor="statement">Why them? (optional)</Label>
                  <Textarea id="statement" rows={2} maxLength={500} value={statement} onChange={e => setStatement(e.target.value)} />
                </div>
                <Button onClick={nominate} disabled={busy || !nominee} className="bg-brand-purple text-white hover:bg-brand-purple/90 md:w-fit">Nominate</Button>
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              {ROLES.map(role => {
                const list = noms.filter(n => n.role === role)
                const roleResults = results.filter(r => r.role === role)
                const maxVotes = Math.max(1, ...roleResults.map(r => r.votes))
                const showResults = ['closed', 'appointed'].includes(current.status) || (isAdmin && current.status === 'voting')
                return (
                  <div key={role} className="space-y-2">
                    <h3 className="font-semibold text-gray-900">{ROLE_LABEL[role]}</h3>
                    {list.length === 0 && <p className="text-sm text-gray-500">No nominations yet.</p>}
                    {list.map(n => {
                      const res = roleResults.find(r => r.nominee_id === n.nominee_id)
                      const mine = myVotes[role] === n.nominee_id
                      const isTop = showResults && res && res.votes === maxVotes && res.votes > 0
                      return (
                        <div key={n.id} className={`space-y-1 rounded-lg border p-3 ${mine ? 'border-brand-purple bg-purple-50' : 'border-gray-200'}`}>
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-medium text-gray-900">{isTop && <Trophy className="mr-1 inline h-4 w-4 text-brand-gold" />}{nameOf(n.nominee_id)}{n.nominee_id === userId ? ' (you)' : ''}</p>
                            {current.status === 'voting' && n.nominee_id !== userId && (
                              <Button size="sm" variant={mine ? 'default' : 'outline'} disabled={busy} onClick={() => vote(role, n.nominee_id)}
                                className={mine ? 'bg-brand-purple text-white hover:bg-brand-purple/90' : ''}>{mine ? 'Your vote' : 'Vote'}</Button>
                            )}
                            {current.status === 'nominating' && (n.nominated_by === userId || n.nominee_id === userId || isAdmin) && (
                              <button type="button" className="text-xs text-gray-500 underline hover:text-red-600" onClick={() => withdraw(n)}>Remove</button>
                            )}
                          </div>
                          {n.statement && <p className="text-sm text-gray-600">“{n.statement}”</p>}
                          {showResults && res && (
                            <div className="flex items-center gap-2" aria-label={`${res.votes} votes`}>
                              <div className="h-2 flex-1 rounded bg-gray-100">
                                <div className="h-2 rounded bg-brand-purple" style={{ width: `${(res.votes / maxVotes) * 100}%`, minWidth: res.votes ? 4 : 0 }} />
                              </div>
                              <span className="w-14 text-right text-xs tabular-nums text-gray-700">{res.votes} vote{res.votes === 1 ? '' : 's'}</span>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>
            {current.status === 'voting' && <p className="text-xs text-gray-500">Your vote is secret. Nobody in the workspace can see who you voted for.</p>}
          </CardContent>
        </Card>
      )}

      {elections.length > 1 && (
        <Card>
          <CardHeader><CardTitle className="text-base">Past elections</CardTitle></CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm text-gray-700">
              {elections.slice(1).map(e => <li key={e.id}>{monthLabel(e.term_month)} · {STATUS_LABEL[e.status]}</li>)}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
