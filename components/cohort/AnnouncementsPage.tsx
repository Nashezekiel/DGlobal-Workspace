'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Eye, Loader2, Megaphone, Pin, Trash2 } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useActionDialog } from '@/components/ActionDialog'
import { fetchDirectory } from '@/lib/directory'
import { useMyAccess } from '@/lib/access'

interface Announcement {
  id: string
  author_id: string | null
  squad_id: string | null
  title: string
  body: string
  pinned: boolean
  created_at: string
}

type Squad = { id: string; number: number; name: string; leader_id: string | null; manager_id: string | null }

async function markRead(ids: string[]) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || ids.length === 0) return
  await supabase.from('announcement_reads').upsert(ids.map(id => ({ announcement_id: id, user_id: user.id })), { onConflict: 'announcement_id,user_id', ignoreDuplicates: true })
}

/** Announcements to everyone or one squad, with "seen" counts. */
export function AnnouncementsPage({ isAdmin }: { isAdmin: boolean }) {
  const access = useMyAccess()
  const [userId, setUserId] = useState<string | null>(null)
  const [items, setItems] = useState<Announcement[]>([])
  const [squads, setSquads] = useState<Squad[]>([])
  const [authors, setAuthors] = useState<Record<string, string>>({})
  const [seen, setSeen] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [notReady, setNotReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState({ title: '', body: '', audience: 'all', pinned: false })
  const [sending, setSending] = useState(false)
  const { confirm, dialog } = useActionDialog()

  const peopleLead = isAdmin || !!access?.is_people_lead
  const canSeeCounts = isAdmin || !!access?.is_exec

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    setUserId(user?.id ?? null)
    const [a, s] = await Promise.all([
      supabase.from('announcements').select('*').order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(100),
      supabase.from('org_squads').select('id, number, name, leader_id, manager_id').order('number'),
    ])
    if (a.error) {
      if (/does not exist|schema cache/i.test(a.error.message)) setNotReady(true)
      else setError("We couldn't load announcements.")
      setLoading(false)
      return
    }
    const list = (a.data || []) as Announcement[]
    setItems(list)
    setSquads((s.data || []) as Squad[])
    const dir = await fetchDirectory(list.map(x => x.author_id).filter((x): x is string => !!x))
    setAuthors(Object.fromEntries(Object.entries(dir).map(([k, v]) => [k, v.display_name || 'Staff member'])))
    setLoading(false)
    markRead(list.map(x => x.id))
  }, [])

  useEffect(() => { load() }, [load])

  // "Seen by" counts for the author, Admin and Level 1–2
  useEffect(() => {
    const mine = items.filter(i => canSeeCounts || i.author_id === userId)
    if (mine.length === 0) return
    Promise.all(mine.map(i => supabase.rpc('dgg_announcement_seen', { p_id: i.id }).then(r => [i.id, (r.data as number) || 0] as const)))
      .then(pairs => setSeen(Object.fromEntries(pairs)))
  }, [items, canSeeCounts, userId])

  const mySquads = squads.filter(s => peopleLead || s.leader_id === userId || s.manager_id === userId)
  const canPost = peopleLead || mySquads.length > 0
  const audienceDefault = peopleLead ? 'all' : mySquads[0]?.id || ''

  useEffect(() => { setForm(f => (f.audience === 'all' && !peopleLead && audienceDefault ? { ...f, audience: audienceDefault } : f)) }, [peopleLead, audienceDefault])

  const post = async () => {
    if (form.title.trim().length < 3 || !form.body.trim()) { setError('Add a title and a message.'); return }
    setSending(true)
    setError(null)
    const { error } = await supabase.from('announcements').insert({
      author_id: userId, title: form.title.trim(), body: form.body.trim(),
      squad_id: form.audience === 'all' ? null : form.audience, pinned: form.pinned,
    })
    setSending(false)
    if (error) { setError('Could not post that. Please try again.'); return }
    setForm({ title: '', body: '', audience: audienceDefault || 'all', pinned: false })
    load()
  }

  const remove = async (a: Announcement) => {
    if (!(await confirm({ title: 'Delete this announcement?', confirmLabel: 'Delete', destructive: true }))) return
    const { error } = await supabase.from('announcements').delete().eq('id', a.id)
    if (error) { setError('Could not delete that.'); return }
    load()
  }

  const togglePin = async (a: Announcement) => {
    const { error } = await supabase.from('announcements').update({ pinned: !a.pinned }).eq('id', a.id)
    if (error) { setError('Could not change that.'); return }
    load()
  }

  const squadName = (id: string | null) => (id ? squads.find(s => s.id === id)?.name || 'A squad' : 'Everyone')

  return (
    <div className="space-y-6">
      {dialog}
      <PageHeader title="Announcements" subtitle="News for everyone or for your squad" />
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {notReady && <Card><CardContent className="p-6 text-gray-600">Announcements aren&apos;t set up yet.</CardContent></Card>}

      {!notReady && canPost && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Megaphone className="h-5 w-5 text-brand-purple" /> New announcement</CardTitle></CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-[1fr_14rem]">
            <div className="space-y-1">
              <Label htmlFor="ann-title">Title</Label>
              <Input id="ann-title" maxLength={140} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ann-audience">Send to</Label>
              <Select value={form.audience} onValueChange={v => setForm({ ...form, audience: v })}>
                <SelectTrigger id="ann-audience"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {peopleLead && <SelectItem value="all">Everyone</SelectItem>}
                  {mySquads.map(s => <SelectItem key={s.id} value={s.id}>{s.number} · {s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1 md:col-span-2">
              <Label htmlFor="ann-body">Message</Label>
              <Textarea id="ann-body" rows={4} maxLength={4000} value={form.body} onChange={e => setForm({ ...form, body: e.target.value })} />
            </div>
            <div className="flex flex-wrap items-center gap-4 md:col-span-2">
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" className="h-4 w-4 accent-[#512d7c]" checked={form.pinned} onChange={e => setForm({ ...form, pinned: e.target.checked })} />
                Pin to the top
              </label>
              <Button onClick={post} disabled={sending} className="bg-brand-purple text-white hover:bg-brand-purple/90">
                {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Post and alert
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12 text-gray-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading…</div>
      ) : !notReady && items.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-gray-500">No announcements yet.</CardContent></Card>
      ) : (
        <div className="space-y-3">
          {items.map(a => {
            const own = a.author_id === userId
            return (
              <Card key={a.id} className={a.pinned ? 'border-brand-gold' : ''}>
                <CardContent className="space-y-2 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="font-semibold text-gray-900">{a.pinned && <Pin className="mr-1 inline h-4 w-4 text-brand-gold" />}{a.title}</h2>
                      <p className="text-xs text-gray-500">
                        {a.author_id ? authors[a.author_id] || 'Staff member' : 'Admin'} · to {squadName(a.squad_id)} · {new Date(a.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      {seen[a.id] !== undefined && <span className="flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600"><Eye className="h-3 w-3" /> Seen by {seen[a.id]}</span>}
                      {(own || isAdmin) && (
                        <>
                          <Button size="sm" variant="ghost" onClick={() => togglePin(a)} aria-label={a.pinned ? 'Unpin' : 'Pin'}><Pin className="h-4 w-4" /></Button>
                          <Button size="sm" variant="ghost" className="text-red-600 hover:bg-red-50" onClick={() => remove(a)} aria-label="Delete"><Trash2 className="h-4 w-4" /></Button>
                        </>
                      )}
                    </div>
                  </div>
                  <p className="whitespace-pre-wrap text-sm text-gray-800">{a.body}</p>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Latest unread pinned (or newest) announcement, for the dashboard. */
export function LatestAnnouncement({ href = '/announcements' }: { href?: string }) {
  const [item, setItem] = useState<Announcement | null>(null)

  useEffect(() => {
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const { data, error } = await supabase.from('announcements').select('*').order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(5)
      if (error || !data?.length) return
      const { data: reads } = await supabase.from('announcement_reads').select('announcement_id').eq('user_id', user.id).in('announcement_id', data.map(d => d.id))
      const readIds = new Set((reads || []).map((r: { announcement_id: string }) => r.announcement_id))
      const unread = (data as Announcement[]).find(d => !readIds.has(d.id))
      setItem(unread || null)
    }
    load()
  }, [])

  if (!item) return null
  return (
    <Link href={href} className="flex items-start gap-3 rounded-xl border border-brand-gold bg-yellow-50 px-4 py-3 transition hover:bg-yellow-100">
      <Megaphone className="mt-0.5 h-5 w-5 shrink-0 text-brand-purple" />
      <span className="min-w-0">
        <span className="block font-semibold text-gray-900">{item.title}</span>
        <span className="line-clamp-2 text-sm text-gray-700">{item.body}</span>
      </span>
    </Link>
  )
}
