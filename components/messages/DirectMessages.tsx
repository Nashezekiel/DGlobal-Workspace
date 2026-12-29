'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase/client'
import { fetchAdminIds } from '@/lib/directory'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Loader2, Send, ShieldCheck, User } from 'lucide-react'
import type { RealtimeChannel, RealtimePostgresInsertPayload, RealtimePostgresUpdatePayload } from '@supabase/supabase-js'

export interface DirectMessage {
  id: string
  sender_id: string
  recipient_id: string
  content: string
  created_at: string
  read_at: string | null
}

interface StaffContact {
  id: string
  full_name: string
}

const STAFF_THREAD = 'admin' // staff have one thread: with Admin

function formatWhen(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/**
 * Private 1-to-1 messages. Admin can message any staff member; staff reply to Admin.
 * Admin always appears as "Admin" to staff.
 */
export function DirectMessages({
  isAdmin,
  currentUserId,
  onUnreadChange,
}: {
  isAdmin: boolean
  currentUserId: string
  onUnreadChange?: (count: number) => void
}) {
  const [all, setAll] = useState<DirectMessage[]>([])
  const [staff, setStaff] = useState<StaffContact[]>([])
  const [adminIds, setAdminIds] = useState<string[]>([])
  const [active, setActive] = useState<string>(isAdmin ? '' : STAFF_THREAD)
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [unavailable, setUnavailable] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [filter, setFilter] = useState('')
  const endRef = useRef<HTMLDivElement>(null)

  // Load everything this user may see (RLS limits it)
  useEffect(() => {
    if (!currentUserId) return
    let channel: RealtimeChannel | null = null
    const load = async () => {
      const { data, error } = await supabase
        .from('direct_messages')
        .select('id,sender_id,recipient_id,content,created_at,read_at')
        .order('created_at', { ascending: true })
        .limit(2000)
      if (error) {
        setUnavailable(true)
        setLoading(false)
        return
      }
      setAll((data || []) as DirectMessage[])

      if (isAdmin) {
        const { data: people } = await supabase
          .from('profiles')
          .select('id,full_name')
          .eq('role', 'worker')
          .eq('approval_status', 'approved')
          .order('full_name', { ascending: true })
        setStaff((people || []) as StaffContact[])
        // Open the conversation from a link such as /admin/messages?with=<id>#direct
        const wanted = new URLSearchParams(window.location.search).get('with')
        if (wanted) setActive(wanted)
      } else {
        setAdminIds(await fetchAdminIds())
      }
      setLoading(false)

      channel = supabase
        .channel(`dm:${currentUserId}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages' },
          (payload: RealtimePostgresInsertPayload<DirectMessage>) => {
            const msg = payload.new
            if (!isAdmin && msg.sender_id !== currentUserId && msg.recipient_id !== currentUserId) return
            setAll(prev => (prev.some(m => m.id === msg.id) ? prev : [...prev, msg]))
          })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'direct_messages' },
          (payload: RealtimePostgresUpdatePayload<DirectMessage>) => {
            const msg = payload.new
            setAll(prev => prev.map(m => (m.id === msg.id ? msg : m)))
          })
        .subscribe()
    }
    load()
    return () => {
      if (channel) supabase.removeChannel(channel)
    }
  }, [currentUserId, isAdmin])

  // Which staff member a message belongs to (admin view)
  const staffIdOf = useCallback(
    (m: DirectMessage) => (staff.some(s => s.id === m.sender_id) ? m.sender_id : m.recipient_id),
    [staff]
  )

  const thread = useMemo(() => {
    if (!active) return []
    if (!isAdmin) return all.filter(m => m.sender_id === currentUserId || m.recipient_id === currentUserId)
    return all.filter(m => m.sender_id === active || m.recipient_id === active)
  }, [all, active, isAdmin, currentUserId])

  const unreadFor = useCallback(
    (staffId: string) =>
      all.filter(m => m.sender_id === staffId && !m.read_at && (isAdmin ? true : m.recipient_id === currentUserId)).length,
    [all, isAdmin, currentUserId]
  )

  const totalUnread = useMemo(
    () => all.filter(m => !m.read_at && (isAdmin ? staff.some(s => s.id === m.sender_id) : m.recipient_id === currentUserId)).length,
    [all, staff, isAdmin, currentUserId]
  )
  useEffect(() => onUnreadChange?.(totalUnread), [totalUnread, onUnreadChange])

  // Mark the open thread as read
  useEffect(() => {
    const unread = thread.filter(m => !m.read_at && m.sender_id !== currentUserId && (isAdmin || m.recipient_id === currentUserId))
    if (unread.length === 0) return
    const ids = unread.map(m => m.id)
    const now = new Date().toISOString()
    supabase.from('direct_messages').update({ read_at: now }).in('id', ids).then(({ error }) => {
      if (!error) setAll(prev => prev.map(m => (ids.includes(m.id) ? { ...m, read_at: now } : m)))
    })
  }, [thread, currentUserId, isAdmin])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [thread.length])

  const conversations = useMemo(() => {
    if (!isAdmin) return []
    const last = new Map<string, DirectMessage>()
    for (const m of all) last.set(staffIdOf(m), m)
    const term = filter.trim().toLowerCase()
    return staff
      .filter(s => !term || s.full_name.toLowerCase().includes(term))
      .map(s => ({ ...s, last: last.get(s.id) }))
      .sort((a, b) => (b.last?.created_at || '').localeCompare(a.last?.created_at || '') || a.full_name.localeCompare(b.full_name))
  }, [all, staff, isAdmin, filter, staffIdOf])

  const activeName = isAdmin ? staff.find(s => s.id === active)?.full_name || 'Staff member' : 'Admin'

  const send = async () => {
    const text = draft.trim()
    if (!text || sending) return
    setSendError(null)

    let recipient = ''
    if (isAdmin) recipient = active
    else {
      // Reply to the admin who last wrote, otherwise the first admin
      const lastFromAdmin = [...thread].reverse().find(m => m.sender_id !== currentUserId)
      recipient = lastFromAdmin?.sender_id || adminIds[0] || ''
    }
    if (!recipient) {
      setSendError('No one to send this to yet.')
      return
    }

    setSending(true)
    const { data, error } = await supabase
      .from('direct_messages')
      .insert({ sender_id: currentUserId, recipient_id: recipient, content: text })
      .select('id,sender_id,recipient_id,content,created_at,read_at')
      .single()
    setSending(false)
    if (error || !data) {
      setSendError('Message not sent. Please try again.')
      return
    }
    setAll(prev => (prev.some(m => m.id === data.id) ? prev : [...prev, data as DirectMessage]))
    setDraft('')

    // In-app alert for the other person (best effort)
    await supabase.from('notifications').insert({
      user_id: recipient,
      type: 'message',
      title: isAdmin ? 'New message from Admin' : 'New reply from staff',
      message: text.length > 140 ? text.slice(0, 137) + '…' : text,
      link: isAdmin ? '/messages#direct' : `/admin/messages?with=${currentUserId}#direct`,
      is_read: false,
    })
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-gray-500">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading messages…
      </div>
    )
  }

  if (unavailable) {
    return (
      <div className="rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 px-4 py-12 text-center text-gray-600">
        Direct messages aren&apos;t switched on yet.
      </div>
    )
  }

  return (
    <div className="flex flex-col md:flex-row gap-4">
      {isAdmin && (
        <Card className="w-full md:w-72 flex flex-col max-h-[320px] md:max-h-none">
          <CardContent className="p-3 flex-1 overflow-y-auto">
            <label htmlFor="dm-filter" className="sr-only">Find a staff member</label>
            <Input
              id="dm-filter"
              placeholder="Find a staff member…"
              value={filter}
              onChange={e => setFilter(e.target.value)}
              className="mb-3"
            />
            {conversations.length === 0 ? (
              <p className="text-sm text-gray-500 px-1">No approved staff yet.</p>
            ) : (
              <ul className="space-y-1">
                {conversations.map(c => {
                  const unread = unreadFor(c.id)
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => setActive(c.id)}
                        aria-current={active === c.id ? 'true' : undefined}
                        className={`w-full text-left rounded-lg px-3 py-2 transition-colors ${
                          active === c.id ? 'bg-purple-50 text-purple-800' : 'hover:bg-gray-50'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-medium truncate flex-1">{c.full_name}</span>
                          {unread > 0 && (
                            <span className="rounded-full bg-brand-gold px-2 text-xs font-bold text-brand-purple">{unread}</span>
                          )}
                        </div>
                        <p className="text-xs text-gray-500 truncate">
                          {c.last ? c.last.content : 'No messages yet'}
                        </p>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      <Card className="flex-1 flex flex-col min-h-[420px]">
        <CardContent className="p-0 flex-1 flex flex-col">
          {!active ? (
            <div className="flex-1 flex items-center justify-center p-8 text-center text-gray-500">
              Pick a staff member to start a private conversation.
            </div>
          ) : (
            <>
              <div className="p-4 border-b flex items-center gap-3">
                <div className="p-2 bg-purple-100 rounded-lg">
                  {isAdmin ? <User className="h-5 w-5 text-purple-600" /> : <ShieldCheck className="h-5 w-5 text-purple-600" />}
                </div>
                <div>
                  <h3 className="font-semibold text-gray-900">{activeName}</h3>
                  <p className="text-xs text-gray-500">Private conversation</p>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0 max-h-[60vh]" aria-live="polite">
                {thread.length === 0 ? (
                  <p className="text-center text-gray-500 py-10">
                    {isAdmin ? 'No messages yet. Say hello.' : 'No messages from Admin yet. You can write to Admin here.'}
                  </p>
                ) : (
                  thread.map(m => {
                    const mine = m.sender_id === currentUserId
                    const who = mine ? 'You' : isAdmin ? (m.sender_id === active ? activeName : 'Admin') : 'Admin'
                    return (
                      <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                        <span className="text-xs text-gray-500 mb-1">
                          {who} · {formatWhen(m.created_at)}
                          {mine && m.read_at && <span className="ml-1 text-green-600">· Seen</span>}
                        </span>
                        <p
                          className={`max-w-[80%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
                            mine ? 'bg-purple-600 text-white rounded-tr-sm' : 'bg-white border border-gray-100 text-gray-800 rounded-tl-sm'
                          }`}
                        >
                          {m.content}
                        </p>
                      </div>
                    )
                  })
                )}
                <div ref={endRef} />
              </div>

              <div className="border-t bg-gray-50/50 p-3">
                {sendError && <p role="alert" className="pb-2 text-xs text-red-600">{sendError}</p>}
                <form
                  className="flex gap-2"
                  onSubmit={e => {
                    e.preventDefault()
                    send()
                  }}
                >
                  <Input
                    value={draft}
                    onChange={e => setDraft(e.target.value)}
                    placeholder={isAdmin ? `Message ${activeName}…` : 'Write to Admin…'}
                    aria-label="Message"
                    maxLength={4000}
                    className="flex-1"
                  />
                  <Button type="submit" disabled={!draft.trim() || sending} aria-label="Send message">
                    {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  </Button>
                </form>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
