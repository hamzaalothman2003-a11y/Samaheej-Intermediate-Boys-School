/*!
 * نظام مدرسة سماهيج — عامل الخدمة: استقبال تنبيهات الجوال
 * المؤلف: حمزة محمد بشير نظير · GitHub: hamzaalothman2003-a11y · MIT © 2026
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'مدرسة سماهيج', {
    body: d.body || '', tag: d.tag, renotify: !!d.tag, dir: 'rtl', lang: 'ar',
    icon: 'assets/img/icon-192.png', badge: 'assets/img/favicon.png', data: { url: d.url || '' }
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL('./' + (e.notification.data && e.notification.data.url || ''), self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(wins => {
    for (const w of wins) if (w.url.startsWith(self.registration.scope)) { w.navigate(url); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
