'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Megaphone, ThumbsUp, Trash2, UserX } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useActionDialog } from '@/components/ActionDialog'
import { useMyAccess } from '@/lib/access'
import { VOICE_CATEGORIES, VOICE_STATUS_LABEL, rpcError, type VoiceCategory } from '@/lib/cohort'

interface Post {
  id: string
  category: VoiceCategory
  title: string
  body: string | null
  status: keyof typeof VOICE_STATUS_LABEL
  response: string | null
  responded_at: string | null
  responder_name: string | null
  created_at: string
  author_name: string | null
  is_mine: boolean
  votes: number
  i_voted: boolean
}

/** Members' Voice: ideas, concerns, praise and questions, with optional anonymity. */
export function VoicePage({ isAdmin }: { isAdmin: boolean }) {
  const access = useMyAccess()
  const canRespond = isAdmin || !!access?.is_people_lead
  const [posts, setPosts] = useState<Post[]>([])
  const [loading, setLoading] = useState(true)
  const [notReady, setNotReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | VoiceCategory>('all')
  const [form, setForm] = useState({ category: 'idea' as VoiceCategory, title: '', body: '', anonymous: false })
  const [sending, setSending] = useState(false)
  const { prompt, confirm, dialog } = useActionDialog()

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('dgg_voice_list')
    if (error) {
      if (/does not exist|schema cache/i.test(error.message)) setNotReady(true)
      else setError("We couldn't load Members' Voice. Please refresh the page.")
    } else setPosts((data || []) as Post[])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const send = async () => {
    if (form.title.trim().length < 3) { setError('Give it a short title.'); return }
    setSending(true)
    setError(null)
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase.from('voice_posts').insert({
      author_id: user?.id, category: form.category, title: form.title.trim(), body: form.body.trim() || null, anonymous: form.anonymous,
    })
    setSending(false)
    if (error) { setError('Could not post that. Please try again.'); return }
    setForm({ category: 'idea', title: '', body: '', anonymous: false })
    setNotice(form.anonymous ? 'Posted anonymously. Nobody can see it was you.' : 'Posted. The Cohort Leads have been told.')
    load()
  }

  const vote = async (p: Post) => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    setPosts(prev => prev.map(x => x.id === p.id ? { ...x, i_voted: !p.i_voted, votes: x.votes + (p.i_voted ? -1 : 1) } : x))
    const res = p.i_voted
      ? await supabase.from('voice_votes').delete().eq('post_id', p.id).eq('user_id', user.id)
      : await supabase.from('voice_votes').insert({ post_id: p.id, user_id: user.id })
    if (res.error) load()
  }

  const respond = async (p: Post, status: Post['status']) => {
    let text: string | null = ''
    if (status === 'responded') {
      text = await prompt({ title: 'Reply', message: `Reply to “${p.title}”. Everyone can read replies.`, label: 'Reply', confirmLabel: 'Post reply', validate: v => (v.trim() ? null : 'Write a reply.') })
      if (text === null) return
    }
    const { error } = await supabase.rpc('dgg_voice_respond', { p_post: p.id, p_status: status, p_response: text })
    const msg = rpcError(error, 'That did not save.')
    if (msg) { setError(msg); return }
    load()
  }

  const remove = async (p: Post) => {
    if (!(await confirm({ title: 'Delete this post?', confirmLabel: 'Delete', destructive: true }))) return
    const { error } = await supabase.from('voice_posts').delete().eq('id', p.id)
    if (error) { setError('Could not delete that.'); return }
    load()
  }

  const shown = posts.filter(p => filter === 'all' || p.category === filter)
  const cat = (id: VoiceCategory) => VOICE_CATEGORIES.find(c => c.id === id)!

  return (
    <div className="space-y-6">
      {dialog}
      <PageHeader title="Members' Voice" subtitle="Ideas, concerns, praise and questions. Cohort Leadership listens and replies." />
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {notice && <div role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{notice}</div>}
      {notReady && <Card><CardContent className="p-6 text-gray-600">Members&apos; Voice isn&apos;t set up yet.</CardContent></Card>}

      {!notReady && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,24rem)_1fr]">
          <Card className="h-fit">
            <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Megaphone className="h-5 w-5 text-brand-purple" /> Say something</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Type">
                {VOICE_CATEGORIES.map(c => (
                  <button key={c.id} type="button" role="radio" aria-checked={form.category === c.id} onClick={() => setForm({ ...form, category: c.id })}
                    className={`rounded-full px-3 py-1 text-sm font-medium transition ${form.category === c.id ? c.style + ' ring-2 ring-brand-purple/40' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                    {c.label}
                  </button>
                ))}
              </div>
              <div className="space-y-1">
                <Label htmlFor="voice-title">Title</Label>
                <Input id="voice-title" maxLength={140} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="In a few words" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="voice-body">Details (optional)</Label>
                <Textarea id="voice-body" rows={4} maxLength={3000} value={form.body} onChange={e => setForm({ ...form, body: e.target.value })} />
              </div>
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" className="h-4 w-4 accent-[#512d7c]" checked={form.anonymous} onChange={e => setForm({ ...form, anonymous: e.target.checked })} />
                <UserX className="h-4 w-4 text-gray-500" /> Post anonymously (nobody in the workspace sees it was you)
              </label>
              <Button onClick={send} disabled={sending} className="w-full bg-brand-purple text-white hover:bg-brand-purple/90">
                {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Post
              </Button>
            </CardContent>
          </Card>

          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {[{ id: 'all', label: 'All' }, ...VOICE_CATEGORIES].map(c => (
                <button key={c.id} type="button" onClick={() => setFilter(c.id as typeof filter)} aria-pressed={filter === c.id}
                  className={`rounded-full px-3 py-1 text-sm font-medium ${filter === c.id ? 'bg-brand-purple text-white' : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-50'}`}>
                  {c.label}
                </button>
              ))}
            </div>
            {loading ? (
              <div className="flex items-center justify-center py-12 text-gray-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading…</div>
            ) : shown.length === 0 ? (
              <Card><CardContent className="p-8 text-center text-gray-500">Nothing here yet. Be the first.</CardContent></Card>
            ) : shown.map(p => (
              <Card key={p.id}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start gap-3">
                    <button type="button" onClick={() => vote(p)} aria-pressed={p.i_voted} aria-label={`${p.i_voted ? 'Remove vote' : 'Vote'} (${p.votes})`}
                      className={`flex w-12 shrink-0 flex-col items-center rounded-lg border py-1.5 text-xs font-semibold transition ${p.i_voted ? 'border-brand-purple bg-purple-50 text-brand-purple' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                      <ThumbsUp className="h-4 w-4" />{p.votes}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${cat(p.category).style}`}>{cat(p.category).label}</span>
                        <span className="text-xs text-gray-500">{VOICE_STATUS_LABEL[p.status]}</span>
                      </div>
                      <h3 className="mt-1 font-semibold text-gray-900">{p.title}</h3>
                      {p.body && <p className="mt-1 whitespace-pre-wrap text-sm text-gray-700">{p.body}</p>}
                      <p className="mt-1 text-xs text-gray-500">
                        {p.author_name ? p.author_name : 'Anonymous'}{p.is_mine ? ' (you)' : ''} · {new Date(p.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                      </p>
                    </div>
                  </div>
                  {p.response && (
                    <div className="rounded-lg border-l-4 border-brand-gold bg-yellow-50 px-3 py-2 text-sm sm:ml-[3.75rem]">
                      <p className="text-xs font-semibold text-yellow-800">Reply from {p.responder_name || 'Cohort Leadership'}</p>
                      <p className="whitespace-pre-wrap text-gray-800">{p.response}</p>
                    </div>
                  )}
                  {(canRespond || (p.is_mine && p.status === 'open')) && (
                    <div className="flex flex-wrap gap-2 sm:ml-[3.75rem]">
                      {canRespond && (
                        <>
                          <Button size="sm" variant="outline" onClick={() => respond(p, 'responded')}>Reply</Button>
                          <Select value={p.status} onValueChange={v => respond(p, v as Post['status'])}>
                            <SelectTrigger className="h-8 w-40 text-xs" aria-label="Status"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {(Object.keys(VOICE_STATUS_LABEL) as Post['status'][]).filter(s => s !== 'responded' || p.response).map(s => (
                                <SelectItem key={s} value={s}>{VOICE_STATUS_LABEL[s]}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </>
                      )}
                      {(p.is_mine && p.status === 'open') && (
                        <Button size="sm" variant="ghost" className="text-red-600 hover:bg-red-50" onClick={() => remove(p)}><Trash2 className="mr-1 h-4 w-4" /> Delete</Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
