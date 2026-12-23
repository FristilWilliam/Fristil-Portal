self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch (e) { data = { title: 'Fristil', body: event.data && event.data.text() } }
  event.waitUntil(self.registration.showNotification(data.title || 'Fristil', {
    body: data.body || '', icon: '/icon-180.png', badge: '/icon-180.png', data: { url: data.url || '/' },
  }))
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/'
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ('focus' in c) { c.focus(); return } }
    if (self.clients.openWindow) return self.openWindow ? self.openWindow(url) : self.clients.openWindow(url)
  }))
})
