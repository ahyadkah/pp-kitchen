/**
 * Фоновый обработчик страницы (как в Ocean): ничего не кэширует.
 * Пустой обработчик fetch нужен, чтобы Chrome на Android предлагал «Установить» приложение.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* запросы идут в сеть как обычно */ });
