/*!
 * نظام مدرسة سماهيج — الاشتراك في تنبيهات الجوال
 * المؤلف: حمزة محمد بشير نظير · GitHub: hamzaalothman2003-a11y · MIT © 2026
 */
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const keyBytes = k => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((k.length + 3) % 4)), c => c.charCodeAt(0));

/** يسجّل عامل الخدمة. onGo(hash) يُستدعى عند الضغط على تنبيه والصفحة مفتوحة */
export function registerSW(onGo) {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').catch(e => console.warn('sw', e));
  navigator.serviceWorker.addEventListener('message', e => {
    const go = e.data && e.data.go;
    if (typeof go === 'string' && /^(#[\w\-/]*)?$/.test(go)) onGo?.(go || '#');
  });
}

/** on | off | denied | ios-install | unsupported */
export async function pushState() {
  if (ios() && !installed()) return 'ios-install';
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

export async function enablePush(store) {
  if (!supported()) throw new Error('هذا المتصفح لا يدعم التنبيهات');
  if (await Notification.requestPermission() !== 'granted') throw new Error('لم يُسمح بالتنبيهات. فعّلها من إعدادات المتصفح');
  const key = await store.pushKey();
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  const j = sub.toJSON();
  await store.savePush(j.endpoint, j.keys.p256dh, j.keys.auth);
}

export async function disablePush(store) {
  if (!supported()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  try { await store.removePush(sub.endpoint); } catch (e) { console.warn(e); }
  await sub.unsubscribe();
}
