import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import webpush from 'web-push'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Called by the database (pg_net) when a notification is added for someone who
 * turned on phone alerts. The body holds only the notification id. We claim the
 * notification by setting pushed_at, so each one is sent at most once, and only
 * if it is less than 10 minutes old.
 */
export async function POST(req: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim()
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim()
  const subject = process.env.VAPID_SUBJECT?.trim() || 'https://workspace.dglobalgrowthfield.com'
  if (!url || !serviceKey || !publicKey || !privateKey) {
    return NextResponse.json({ ok: false, reason: 'not configured' }, { status: 503 })
  }

  let id: unknown
  try {
    id = (await req.json())?.id
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 })
  }
  if (typeof id !== 'string' || !UUID.test(id)) {
    return NextResponse.json({ ok: false }, { status: 400 })
  }

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString()
  const { data: claimed } = await db
    .from('notifications')
    .update({ pushed_at: new Date().toISOString() })
    .eq('id', id)
    .is('pushed_at', null)
    .gte('created_at', since)
    .select('id, user_id, title, message, link')
    .maybeSingle()
  if (!claimed) return NextResponse.json({ ok: true, sent: 0 })

  const { data: subs } = await db
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('user_id', claimed.user_id)
  if (!subs?.length) return NextResponse.json({ ok: true, sent: 0 })

  webpush.setVapidDetails(subject, publicKey, privateKey)
  const link = typeof claimed.link === 'string' && claimed.link.startsWith('/') ? claimed.link : '/dashboard'
  const payload = JSON.stringify({
    title: claimed.title,
    body: claimed.message,
    url: link,
    tag: claimed.id,
  })

  let sent = 0
  const gone: string[] = []
  await Promise.all(
    subs.map(async s => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 12 })
        sent++
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode
        if (code === 404 || code === 410) gone.push(s.id)
      }
    })
  )
  if (gone.length) await db.from('push_subscriptions').delete().in('id', gone)
  if (sent) {
    await db.from('push_subscriptions').update({ last_used_at: new Date().toISOString() }).eq('user_id', claimed.user_id)
  }
  return NextResponse.json({ ok: true, sent })
}
