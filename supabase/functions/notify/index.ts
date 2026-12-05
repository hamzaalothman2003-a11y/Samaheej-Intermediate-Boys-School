/*!
 * نظام مدرسة سماهيج — دالة إرسال التنبيهات (Supabase Edge Function: notify)
 * المؤلف: حمزة محمد بشير نظير (Hamza Mohammed Basheer Nazeer) · GitHub: hamzaalothman2003-a11y
 * MIT © 2026 حمزة محمد بشير نظير
 *
 * GET  → المفتاح العام VAPID ليشترك به المتصفح (تُولَّد المفاتيح أول مرة وتُحفظ في قاعدة البيانات).
 * POST {type, id} ← من قاعدة البيانات بعد الحفظ (push_event):
 *   coverage       تكليف بتأمين ← المعلم المؤمّن
 *   leave_new      طلب استئذان ← المدير المساعد ومدير المدرسة
 *   leave_decided  قرار الاستئذان ← المعلم
 *   test           تنبيه تجريبي ← المستخدم نفسه فقط (بجلسة دخوله)
 * الدالة تقرأ السجل بنفسها من قاعدة البيانات ولا تثق بمحتوى الطلب، وكل تنبيه يُرسل مرة واحدة فقط.
 * لا تحتاج أي مفتاح يُكتب يدويًا: تستخدم مفتاح الخادم الذي توفره Supabase تلقائيًا للدالة.
 */
import { generateVapidKeys, sendPush } from './webpush.js';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SUBJECT = Deno.env.get('PUSH_SUBJECT') || 'https://hamzaalothman2003-a11y.github.io/Samaheej-Intermediate-Boys-School/';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, authorization', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

/** طلب PostgREST بمفتاح الخادم */
async function db(path: string, init: RequestInit = {}) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  if (!r.ok && r.status !== 409) throw new Error(`db ${path}: ${r.status} ${await r.text()}`);
  const txt = r.status === 409 ? '' : await r.text();
  return txt ? JSON.parse(txt) : null;
}
const one = async (path: string) => (await db(path))?.[0] ?? null;

async function vapid() {
  let v = await one('push_vapid?id=eq.1&select=public_key,private_jwk');
  if (!v) {
    const k = await generateVapidKeys();
    await db('push_vapid', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ id: 1, public_key: k.publicKey, private_jwk: k.privateJwk }) });
    v = await one('push_vapid?id=eq.1&select=public_key,private_jwk');
  }
  return { publicKey: v.public_key, privateJwk: v.private_jwk };
}

const bhToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bahrain' }).format(new Date());
function dayLabel(d: string) {
  const t = bhToday(), tm = new Date(Date.parse(t + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
  if (d === t) return 'اليوم';
  if (d === tm) return 'غدًا';
  return new Intl.DateTimeFormat('ar-BH', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));
}
const hm = (t: string) => { const [h, m] = t.slice(0, 5).split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`; };
const nameOf = async (id: string) => (await one(`profiles?id=eq.${id}&select=full_name`))?.full_name || 'معلم';

/** يبني التنبيه ومستلميه من السجل الفعلي في قاعدة البيانات */
async function build(type: string, id: number) {
  if (type === 'coverage') {
    const c = await one(`coverage?id=eq.${id}&select=*`);
    if (!c || c.status !== 'assigned' || !c.covering_teacher_id) return null;
    return { to: [c.covering_teacher_id], title: 'تأمين حصة', url: '#home', tag: `cov-${id}`,
      body: `${dayLabel(c.day)} · الحصة ${c.period} · ${c.class_name}${c.subject ? ' ' + c.subject : ''}\nبدلًا من ${await nameOf(c.absent_teacher_id)}` };
  }
  const l = await one(`leave_requests?id=eq.${id}&select=*`);
  if (!l) return null;
  if (type === 'leave_new') {
    if (l.status !== 'pending') return null;
    let mgrs = await db(`profiles?status=eq.active&role=in.(deputy,principal)&select=id`);
    if (!mgrs.length) mgrs = await db(`profiles?status=eq.active&role=eq.admin&select=id`);
    return { to: mgrs.map((m: { id: string }) => m.id).filter((x: string) => x !== l.teacher_id), title: 'طلب استئذان', url: '#leaves', tag: `lv-${id}`,
      body: `${await nameOf(l.teacher_id)} · ${dayLabel(l.day)} ${hm(l.from_time)}–${hm(l.to_time)}\n${l.reason}` };
  }
  if (type === 'leave_decided') {
    if (l.status === 'pending') return null;
    const okd = l.status === 'approved';
    return { to: [l.teacher_id], title: okd ? 'تمت الموافقة على استئذانك' : 'لم تتم الموافقة على استئذانك', url: '#leave', tag: `lvd-${id}`,
      body: `${dayLabel(l.day)} ${hm(l.from_time)}–${hm(l.to_time)}${l.decision_note ? '\n' + l.decision_note : ''}` };
  }
  return null;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  try {
    if (req.method === 'GET') return json({ publicKey: (await vapid()).publicKey });
    if (req.method !== 'POST') return json({ error: 'method' }, 405);
    const { type, id } = await req.json();
    if (type === 'test') {
      const u = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: req.headers.get('Authorization') || '' } });
      if (!u.ok) return json({ error: 'سجّل الدخول أولًا' }, 401);
      const me = (await u.json()).id;
      const subs = await db(`push_subscriptions?user_id=eq.${me}&select=endpoint,p256dh,auth`);
      const v = await vapid();
      const sts = await Promise.all(subs.map((s: { endpoint: string; p256dh: string; auth: string }) =>
        sendPush(s, JSON.stringify({ title: 'مدرسة سماهيج', body: 'التنبيهات تعمل على هذا الجهاز ✓', url: '#account', tag: 'test' }), v, SUBJECT).catch(() => 0)));
      return json({ sent: sts.filter(x => x && x < 300).length, devices: subs.length, statuses: sts });
    }
    if (!['coverage', 'leave_new', 'leave_decided'].includes(type) || !Number.isInteger(id)) return json({ error: 'bad request' }, 400);
    const msg = await build(type, id);
    if (!msg || !msg.to.length) return json({ sent: 0 });
    // مرة واحدة فقط لكل حدث
    const r = await fetch(`${URL_}/rest/v1/push_log`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify({ kind: type, ref: id }) });
    if (r.status === 409) return json({ sent: 0, duplicate: true });
    if (!r.ok) throw new Error('push_log ' + r.status);
    const subs = await db(`push_subscriptions?user_id=in.(${msg.to.join(',')})&select=endpoint,p256dh,auth`);
    const v = await vapid();
    const payload = JSON.stringify({ title: msg.title, body: msg.body, url: msg.url, tag: msg.tag });
    let sent = 0;
    await Promise.all(subs.map(async (s: { endpoint: string; p256dh: string; auth: string }) => {
      try {
        const st = await sendPush(s, payload, v, SUBJECT);
        if (st === 404 || st === 410) await db(`push_subscriptions?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'DELETE' });
        else if (st < 300) sent++;
        else console.error('push status', st, new URL(s.endpoint).host);
      } catch (e) { console.error('push error', String(e)); }
    }));
    return json({ sent, devices: subs.length });
  } catch (e) {
    console.error(e);
    return json({ error: String(e) }, 500);
  }
});
