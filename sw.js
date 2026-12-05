/*!
 * نظام مدرسة سماهيج — عامل الخدمة: استقبال تنبيهات الجوال
 * المؤلف: حمزة محمد بشير نظير · GitHub: hamzaalothman2003-a11y · MIT © 2026
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  const opts = {
    body: d.body || '', tag: d.tag, renotify: !!d.tag, dir: 'rtl', lang: 'ar',
    icon: 'assets/img/icon-192.png', badge: 'assets/img/favicon.png', data: { url: d.url || '', id: d.id }
  };
  // زرّا "أقبل / أعتذر" على تنبيه التأمين (أندرويد والحاسوب؛ في الآيفون يفتح الضغط صفحتي وفيها الزران)
  if (Array.isArray(d.actions)) opts.actions = d.actions.slice(0, 2);
  e.waitUntil(self.registration.showNotification(d.title || 'مدرسة سماهيج', opts));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const d = e.notification.data || {}, scope = self.registration.scope;
  const hash = (e.action === 'accept' || e.action === 'decline') && d.id ? `#home/cov-${e.action}-${d.id}` : (d.url || '');
  const url = new URL('./' + hash, scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async wins => {
    const w = wins.find(x => x.url.startsWith(scope));
    if (!w) return self.clients.openWindow(url);
    try { await w.focus(); } catch { /* المتصفح قد يمنع التركيز */ }
    // رابط مختلف: ننقل الصفحة إليه. نفس الرابط (أو تعذر النقل): نطلب من الصفحة أن تعيد الرسم
    if (w.url !== url) { try { if (await w.navigate(url)) return; } catch { /* صفحة لا يتحكم بها عامل الخدمة */ } }
    w.postMessage({ go: hash });
  }));
});
