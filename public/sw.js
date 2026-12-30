/* DGG Workspace service worker: install-to-home-screen + push alerts.
   It does not cache pages, so staff always see live data. */

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

// A fetch handler is needed for the browser to offer "Install app".
self.addEventListener('fetch', () => {})

self.addEventListener('push', event => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { title: 'DGG Workspace', body: event.data ? event.data.text() : '' }
  }
  const title = data.title || 'DGG Workspace'
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      tag: data.tag || undefined,
      data: { url: data.url || '/dashboard' },
    })
  )
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const url = new URL((event.notification.data && event.notification.data.url) || '/dashboard', self.location.origin)
  if (url.origin !== self.location.origin) return
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const client of list) {
        if (new URL(client.url).origin === url.origin && 'focus' in client) {
          client.navigate(url.href)
          return client.focus()
        }
      }
      return self.clients.openWindow(url.href)
    })
  )
})
