'use client'

import { useCallback, useEffect, useState } from 'react'
import { BellRing, BellOff, Download, Loader2, Smartphone } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'

type State = 'loading' | 'unsupported' | 'needs-install' | 'blocked' | 'off' | 'on' | 'not-configured'

interface InstallPrompt extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || ''

function keyToBytes(base64: string) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, c => c.charCodeAt(0))
}

const isIos = () => typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent)
const isStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true)

/** "Install on your phone" + "Turn on phone alerts". */
export function PhoneAlertsCard() {
  const [state, setState] = useState<State>('loading')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [install, setInstall] = useState<InstallPrompt | null>(null)
  const [installed, setInstalled] = useState(false)

  const check = useCallback(async () => {
    setInstalled(isStandalone())
    if (!PUBLIC_KEY) return setState('not-configured')
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      return setState(isIos() && !isStandalone() ? 'needs-install' : 'unsupported')
    }
    if (Notification.permission === 'denied') return setState('blocked')
    const reg = await navigator.serviceWorker.getRegistration('/')
    const sub = await reg?.pushManager.getSubscription()
    setState(sub ? 'on' : 'off')
  }, [])

  useEffect(() => {
    check()
    const onPrompt = (e: Event) => { e.preventDefault(); setInstall(e as InstallPrompt) }
    const onInstalled = () => { setInstalled(true); setInstall(null) }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [check])

  const turnOn = async () => {
    setBusy(true)
    setError(null)
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'blocked' : 'off')
        return
      }
      const reg = (await navigator.serviceWorker.getRegistration('/')) || (await navigator.serviceWorker.register('/sw.js', { scope: '/' }))
      await navigator.serviceWorker.ready
      const sub = (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(PUBLIC_KEY) }))
      const json = sub.toJSON()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user || !json.endpoint || !json.keys?.p256dh || !json.keys?.auth) throw new Error('subscribe failed')
      const { error: err } = await supabase.from('push_subscriptions').upsert(
        { user_id: user.id, endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth, user_agent: navigator.userAgent.slice(0, 200) },
        { onConflict: 'endpoint' },
      )
      if (err) throw err
      setState('on')
    } catch {
      setError("We couldn't turn on alerts on this device. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  const turnOff = async () => {
    setBusy(true)
    setError(null)
    try {
      const reg = await navigator.serviceWorker.getRegistration('/')
      const sub = await reg?.pushManager.getSubscription()
      if (sub) {
        await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
        await sub.unsubscribe()
      }
      setState('off')
    } catch {
      setError("We couldn't turn alerts off. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  const doInstall = async () => {
    if (!install) return
    await install.prompt()
    await install.userChoice
    setInstall(null)
  }

  if (state === 'not-configured') return null

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Smartphone className="h-5 w-5 text-brand-purple" /> Phone app &amp; alerts
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm text-gray-600">
        {!installed && (
          <div className="space-y-2">
            <p>Add DGG Workspace to your home screen so it opens like an app.</p>
            {install ? (
              <Button variant="outline" size="sm" onClick={doInstall} className="border-brand-purple text-brand-purple">
                <Download className="mr-1.5 h-4 w-4" /> Install app
              </Button>
            ) : isIos() ? (
              <p className="rounded-md bg-gray-50 p-2 text-xs">On iPhone: open this site in Safari, tap the Share button, then <strong>Add to Home Screen</strong>.</p>
            ) : (
              <p className="rounded-md bg-gray-50 p-2 text-xs">In Chrome: open the menu (⋮) and tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</p>
            )}
          </div>
        )}

        {state === 'loading' && <Loader2 className="h-4 w-4 animate-spin text-brand-purple" />}
        {state === 'unsupported' && <p>This browser can&apos;t show phone alerts. Try Chrome, Edge or the installed app.</p>}
        {state === 'needs-install' && <p>On iPhone, alerts work once the app is on your home screen (iOS 16.4 or newer). Add it, open it from the home screen, then come back here.</p>}
        {state === 'blocked' && <p>Alerts are blocked for this site. Allow notifications in your browser or phone settings, then reload this page.</p>}
        {(state === 'off' || state === 'on') && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="flex-1">
              {state === 'on'
                ? 'Alerts are on for this device. You will get new tasks, reviews, reminders and messages even when the app is closed.'
                : 'Get new tasks, reviews, reminders and messages on this device, even when the app is closed.'}
            </p>
            {state === 'on' ? (
              <Button variant="outline" size="sm" onClick={turnOff} disabled={busy}>
                {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <BellOff className="mr-1.5 h-4 w-4" />} Turn off
              </Button>
            ) : (
              <Button size="sm" onClick={turnOn} disabled={busy} className="bg-brand-purple text-white hover:bg-brand-purple/90">
                {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <BellRing className="mr-1.5 h-4 w-4" />} Turn on alerts
              </Button>
            )}
          </div>
        )}
        {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      </CardContent>
    </Card>
  )
}
