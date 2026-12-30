import { NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { PUBLIC_BOOKING_OPEN } from '@/lib/bookings'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// The main website may post here directly.
const ALLOWED_ORIGINS = new Set([
  'https://dglobalgrowthfield.com',
  'https://www.dglobalgrowthfield.com',
  'https://workspace.dglobalgrowthfield.com',
])

function cors(origin: string | null) {
  const headers: Record<string, string> = { Vary: 'Origin' }
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS'
    headers['Access-Control-Allow-Headers'] = 'Content-Type'
  }
  return headers
}

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export async function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: cors(req.headers.get('origin')) })
}

/** Public meeting request (from /book or the main website). */
export async function POST(req: Request) {
  const headers = cors(req.headers.get('origin'))
  const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status, headers })

  if (!PUBLIC_BOOKING_OPEN) return fail(403, 'Online booking is closed. Please call +2349124923196 and press 5.')

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!url || !serviceKey) return fail(503, 'Booking is not available right now.')

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return fail(400, 'Please fill in the form again.')
  }

  // Honeypot: real people never fill this hidden field.
  if (clean(body.website, 200)) return NextResponse.json({ ok: true }, { headers })

  const name = clean(body.name, 120)
  const email = clean(body.email, 200).toLowerCase()
  const phone = clean(body.phone, 40)
  const organisation = clean(body.organisation, 160)
  const topic = clean(body.topic, 200)
  const message = clean(body.message, 3000)
  const preferredRaw = clean(body.preferred_at, 40)

  if (name.length < 2) return fail(400, 'Please enter your name.')
  if (topic.length < 2) return fail(400, 'Please tell us what the meeting is about.')
  if (!email && !phone) return fail(400, 'Please give an email or phone number so we can reach you.')
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail(400, 'Please check your email address.')
  if (phone && !/^[+()\d\s-]{7,40}$/.test(phone)) return fail(400, 'Please check your phone number.')

  let preferred_at: string | null = null
  if (preferredRaw) {
    const d = new Date(preferredRaw)
    const now = Date.now()
    if (Number.isNaN(d.getTime()) || d.getTime() < now - 60 * 60 * 1000 || d.getTime() > now + 180 * 24 * 60 * 60 * 1000) {
      return fail(400, 'Please pick a date within the next 6 months.')
    }
    preferred_at = d.toISOString()
  }

  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown'
  const ip_hash = createHash('sha256').update(`${ip}|${serviceKey.slice(-16)}`).digest('hex').slice(0, 32)

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  // Simple limits: 3 requests per hour per connection, 3 per day per email.
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const [byIp, byEmail] = await Promise.all([
    db.from('meeting_bookings').select('id', { count: 'exact', head: true }).eq('ip_hash', ip_hash).gte('created_at', hourAgo),
    email
      ? db.from('meeting_bookings').select('id', { count: 'exact', head: true }).eq('email', email).gte('created_at', dayAgo)
      : Promise.resolve({ count: 0 }),
  ])
  if ((byIp.count ?? 0) >= 3 || (byEmail.count ?? 0) >= 3) {
    return fail(429, 'We already have your request. Our team will contact you soon.')
  }

  const { error } = await db.from('meeting_bookings').insert({
    source: 'website',
    name,
    email: email || null,
    phone: phone || null,
    organisation: organisation || null,
    topic,
    message: message || null,
    preferred_at,
    ip_hash,
  })
  if (error) return fail(500, 'We could not send your request. Please try again or call +2349124923196.')

  return NextResponse.json({ ok: true }, { headers })
}
