/**
 * Фоновый обработчик страницы (как в Ocean): ничего не кэширует.
 * Пустой обработчик fetch нужен, чтобы Chrome на Android предлагал «Установить» приложение.
 * push и notificationclick — уведомления кабинета клиента (ritmo-app.uz; программа сотрудников — /staff).
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* запросы идут в сеть как обычно */ });

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Ritmo', {
    body: d.body || '', tag: d.tag || undefined, icon: '/icon-192.png', badge: '/favicon.png', lang: d.lang || 'ru', data: { url: d.url || '/' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    // открытое окно кабинета (любое, кроме программы сотрудников /staff): переходим в нём, не открывая новое
    for (const w of list) if (!new URL(w.url).pathname.startsWith('/staff') && 'focus' in w) { w.navigate(url).catch(() => {}); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
