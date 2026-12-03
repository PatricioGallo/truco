// Se suma al service worker de la app: muestra las notificaciones push
// y, al tocarlas, abre (o trae al frente) la app.

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Trucazo', {
      body: data.body || '',
      icon: 'icon-192.png',
      badge: 'favicon.png',
      tag: data.tag,
      renotify: Boolean(data.tag),
      data: { url: data.url || './' },
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || './', self.registration.scope).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.startsWith(self.registration.scope))
      if (!open) return self.clients.openWindow(url)
      // La app ya estaba abierta: que vaya a la partida del aviso (si tiene una)
      const roomId = new URL(url).searchParams.get('sala')
      if (roomId) open.postMessage({ type: 'open-room', roomId })
      const screen = new URL(url).searchParams.get('ir')
      if (screen) open.postMessage({ type: 'open-screen', screen })
      return open.focus()
    })
  )
})
