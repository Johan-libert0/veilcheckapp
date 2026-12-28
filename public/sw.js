// Shows key alerts. The message that arrives is empty, so it can only say that something changed.
self.addEventListener('push', (e) => {
  e.waitUntil(self.registration.showNotification('VeilCheck key alert', {
    body: 'Something you’re watching has changed. Press to see what.',
    icon: '/icon.png',
    tag: 'veilcheck-alert',
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = pages.find((p) => new URL(p.url).pathname === '/watch');
    if (!open) return self.clients.openWindow('/watch');
    open.postMessage('check');
    return open.focus();
  })());
});
