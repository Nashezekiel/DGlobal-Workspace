'use client'

import { useState } from 'react'
import Image from 'next/image'
import { CalendarClock, CheckCircle2, Loader2 } from 'lucide-react'
import dgLogo from '@/app/DGlogo.png'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { PUBLIC_BOOKING_OPEN } from '@/lib/bookings'

const EMPTY = { name: '', email: '', phone: '', organisation: '', topic: '', message: '', date: '', time: '', website: '' }

/** Public "Book a meeting" form, linked from the main website. */
export function BookingForm() {
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    // The time is Lagos time (UTC+1, no daylight saving).
    const preferred_at = form.date ? `${form.date}T${form.time || '10:00'}:00+01:00` : ''
    try {
      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, preferred_at }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.ok) {
        setError(json.error || 'We could not send your request. Please try again.')
        return
      }
      setDone(true)
      setForm(EMPTY)
    } catch {
      setError('We could not send your request. Please check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' })

  return (
    <main className="min-h-screen bg-gradient-to-b from-purple-50 via-white to-white px-4 py-10">
      <div className="mx-auto max-w-xl">
        <div className="mb-6 flex flex-col items-center text-center">
          <Image src={dgLogo} alt="D-Global Growthfield" width={64} height={64} className="h-16 w-16 object-contain" priority />
          <h1 className="mt-3 text-2xl font-bold text-gray-900">Book a meeting</h1>
          <p className="mt-1 text-sm text-gray-600">Tell us a little about what you need and when suits you. Our team will confirm the time and send you the meeting link.</p>
        </div>

        <div className="rounded-2xl border border-purple-100 bg-white p-6 shadow-sm">
          {!PUBLIC_BOOKING_OPEN ? (
            <div className="space-y-3 py-6 text-center">
              <CalendarClock className="mx-auto h-12 w-12 text-brand-purple" />
              <h2 className="text-lg font-semibold text-gray-900">Book through our website or by phone</h2>
              <p className="text-sm text-gray-600">Call <a className="font-semibold text-brand-purple" href="tel:+2349124923196">+234 912 492 3196</a> and press <strong>5</strong> to schedule a meeting.</p>
            </div>
          ) : done ? (
            <div className="space-y-3 py-6 text-center" role="status">
              <CheckCircle2 className="mx-auto h-12 w-12 text-green-600" />
              <h2 className="text-lg font-semibold text-gray-900">Thank you, your request is in</h2>
              <p className="text-sm text-gray-600">We will contact you shortly to confirm. For anything urgent call <a className="font-semibold text-brand-purple" href="tel:+2349124923196">+234 912 492 3196</a>.</p>
              <Button variant="outline" onClick={() => setDone(false)} className="border-brand-purple text-brand-purple">Book another meeting</Button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4" noValidate>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="b-name">Your name *</Label>
                  <Input id="b-name" autoComplete="name" required maxLength={120} value={form.name} onChange={set('name')} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="b-email">Email</Label>
                  <Input id="b-email" type="email" autoComplete="email" maxLength={200} value={form.email} onChange={set('email')} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="b-phone">Phone</Label>
                  <Input id="b-phone" type="tel" autoComplete="tel" maxLength={40} value={form.phone} onChange={set('phone')} />
                </div>
                <p className="-mt-2 text-xs text-gray-500 sm:col-span-2">Give at least one so we can reach you.</p>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="b-org">Organisation or school (optional)</Label>
                  <Input id="b-org" autoComplete="organization" maxLength={160} value={form.organisation} onChange={set('organisation')} />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="b-topic">What is the meeting about? *</Label>
                  <Input id="b-topic" required maxLength={200} value={form.topic} onChange={set('topic')} placeholder="e.g. Partnership, sponsorship, campus programme" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="b-date">Preferred date</Label>
                  <Input id="b-date" type="date" min={today} value={form.date} onChange={set('date')} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="b-time">Preferred time (Lagos)</Label>
                  <Input id="b-time" type="time" value={form.time} onChange={set('time')} />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="b-msg">Anything else? (optional)</Label>
                  <Textarea id="b-msg" rows={4} maxLength={3000} value={form.message} onChange={set('message')} />
                </div>
                {/* Hidden from people; catches spam bots */}
                <div aria-hidden="true" className="absolute left-[-9999px] h-0 w-0 overflow-hidden">
                  <label htmlFor="b-website">Website</label>
                  <input id="b-website" tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} />
                </div>
              </div>
              {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <Button type="submit" disabled={busy} className="w-full bg-brand-purple text-white hover:bg-brand-purple/90">
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CalendarClock className="mr-2 h-4 w-4" />}
                Request meeting
              </Button>
            </form>
          )}
        </div>
        <p className="mt-6 text-center text-xs text-gray-500">D-Global Growthfield · Office 5, Silver Cross Plaza, M.K.O Abiola way, Abeokuta</p>
      </div>
    </main>
  )
}
