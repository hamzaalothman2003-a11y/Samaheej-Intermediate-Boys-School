/*!
 * نظام مدرسة سماهيج — إرسال تنبيهات Web Push (RFC 8291 + RFC 8292)
 * المؤلف: حمزة محمد بشير نظير (Hamza Mohammed Basheer Nazeer) · GitHub: hamzaalothman2003-a11y
 * MIT © 2026 حمزة محمد بشير نظير
 *
 * مكتوب بـ WebCrypto فقط، فيعمل في Supabase Edge Functions (Deno) وفي Node للاختبار،
 * بدون مكتبات خارجية.
 */

const te = new TextEncoder();
const subtle = globalThis.crypto.subtle;

export const b64u = {
  enc(buf) {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = ''; for (const x of b) s += String.fromCharCode(x);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  dec(str) {
    const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
    return Uint8Array.from(s, c => c.charCodeAt(0));
  }
};
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
};
const hkdf = async (salt, ikm, info, bytes) => new Uint8Array(await subtle.deriveBits(
  { name: 'HKDF', hash: 'SHA-256', salt, info }, await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), bytes * 8));

/** مفاتيح VAPID جديدة: { publicKey (base64url, 65 بايت), privateJwk } */
export async function generateVapidKeys() {
  const kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return { publicKey: b64u.enc(await subtle.exportKey('raw', kp.publicKey)), privateJwk: await subtle.exportKey('jwk', kp.privateKey) };
}

/** ترويسة Authorization لخدمة التنبيه (VAPID) */
export async function vapidHeader(endpoint, { publicKey, privateJwk }, subject) {
  const aud = new URL(endpoint).origin;
  const enc = o => b64u.enc(te.encode(JSON.stringify(o)));
  const unsigned = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })}`;
  const key = await subtle.importKey('jwk', { ...privateJwk, key_ops: ['sign'] }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(unsigned));
  return `vapid t=${unsigned}.${b64u.enc(sig)}, k=${publicKey}`;
}

/** تشفير الرسالة لمتصفح المشترك (aes128gcm) */
export async function encryptPayload(text, { p256dh, auth }) {
  const uaPublic = b64u.dec(p256dh), authSecret = b64u.dec(auth);
  const as = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await subtle.exportKey('raw', as.publicKey));
  const uaKey = await subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, concat(te.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const key = await subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(te.encode(text), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 0x10, 0]); // 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

/**
 * يرسل تنبيهًا واحدًا. يرجع رقم حالة خدمة التنبيه:
 * 201 تم، 404/410 الاشتراك انتهى (احذفه).
 */
export async function sendPush(sub, payload, vapid, subject, fetchFn = fetch) {
  const body = await encryptPayload(typeof payload === 'string' ? payload : JSON.stringify(payload), sub);
  const r = await fetchFn(sub.endpoint, {
    method: 'POST',
    headers: { Authorization: await vapidHeader(sub.endpoint, vapid, subject), 'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' },
    body
  });
  return r.status;
}
