/*!
 * نظام مدرسة سماهيج — دالة إرسال التنبيهات (Supabase Edge Function: notify)
 * المؤلف: حمزة محمد بشير نظير (Hamza Mohammed Basheer Nazeer) · GitHub: hamzaalothman2003-a11y
 * MIT © 2026 حمزة محمد بشير نظير
 *
 * GET  → المفتاح العام VAPID ليشترك به المتصفح (تُولَّد المفاتيح أول مرة وتُحفظ في قاعدة البيانات).
 * POST {type, id} ← من قاعدة البيانات بعد الحفظ (push_event):
 *   coverage       تكليف بتأمين ← المعلم المؤمّن (مع زري: أقبل / أعتذر)
 *   leave_new      طلب استئذان ← المدير المساعد ومدير المدرسة
 *   leave_decided  قرار الاستئذان ← المعلم
 * POST {type:'evening'} ← من pg_cron الساعة 8 مساءً: حصص الغد لكل معلم (مرة واحدة في الليلة)
 * POST {type:'test'}    ← تنبيه تجريبي للمستخدم نفسه فقط (بجلسة دخوله)
 * الدالة تقرأ السجل بنفسها من قاعدة البيانات ولا تثق بمحتوى الطلب، وكل تنبيه يُرسل مرة واحدة فقط.
 * لا تحتاج أي مفتاح يُكتب يدويًا: تستخدم مفتاح الخادم الذي توفره Supabase تلقائيًا للدالة.
 */
import { generateVapidKeys, sendPush } from './webpush.js';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SUBJECT = Deno.env.get('PUSH_SUBJECT') || 'https://hamzaalothman2003-a11y.github.io/Samaheej-Intermediate-Boys-School/';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, authorization', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

type Sub = { endpoint: string; p256dh: string; auth: string };
type Msg = { to: string[]; title: string; body: string; url: string; tag: string; id?: number; actions?: { action: string; title: string }[] };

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

/** يسجّل الحدث في push_log؛ يرجع false إن كان قد أُرسل من قبل (فلا يتكرر التنبيه) */
async function once(kind: string, ref: number) {
  const r = await fetch(`${URL_}/rest/v1/push_log`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify({ kind, ref }) });
  if (r.status === 409) return false;
  if (!r.ok) throw new Error('push_log ' + r.status);
  return true;
}

/** يرسل لكل جهاز رسالته، ويحذف اشتراكات الأجهزة التي ألغت التنبيهات */
async function sendAll(items: { s: Sub; payload: string }[]) {
  const v = await vapid();
  let sent = 0;
  await Promise.all(items.map(async ({ s, payload }) => {
    try {
      const st = await sendPush(s, payload, v, SUBJECT);
      if (st === 404 || st === 410) await db(`push_subscriptions?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'DELETE' });
      else if (st < 300) sent++;
      else console.error('push status', st, new URL(s.endpoint).host);
    } catch (e) { console.error('push error', String(e)); }
  }));
  return sent;
}

const bhToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bahrain' }).format(new Date());
const bhHour = () => +new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bahrain', hour: '2-digit', hourCycle: 'h23' }).format(new Date());
const addDay = (d: string) => new Date(Date.parse(d + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
function dayLabel(d: string) {
  const t = bhToday();
  if (d === t) return 'اليوم';
  if (d === addDay(t)) return 'غدًا';
  return new Intl.DateTimeFormat('ar-BH', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));
}
const hm = (t: string) => { const [h, m] = t.slice(0, 5).split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`; };
const nameOf = async (id: string) => (await one(`profiles?id=eq.${id}&select=full_name`))?.full_name || 'معلم';
const lessonsWord = (n: number) => n === 1 ? 'حصة واحدة' : n === 2 ? 'حصتان' : `${n} حصص`;

/** يبني التنبيه ومستلميه من السجل الفعلي في قاعدة البيانات */
async function build(type: string, id: number): Promise<Msg | null> {
  if (type === 'coverage') {
    const c = await one(`coverage?id=eq.${id}&select=*`);
    if (!c || c.status !== 'assigned' || !c.covering_teacher_id) return null;
    return { to: [c.covering_teacher_id], title: 'تأمين حصة', url: '#home', tag: `cov-${id}`, id,
      actions: [{ action: 'accept', title: 'أقبل' }, { action: 'decline', title: 'أعتذر' }],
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

/** تذكير المساء: لكل معلم مشترك حصصه غدًا والتأمين المطلوب منه. لا يُرسل لمن ليس عنده شيء أو غائب غدًا */
async function evening() {
  if (bhHour() < 18) return { sent: 0, skipped: 'early' };
  const day = addDay(bhToday()), wd = new Date(day + 'T12:00:00Z').getUTCDay();
  if (wd > 4) return { sent: 0, skipped: 'no-school' };
  if (!(await once('evening', Number(day.replaceAll('-', ''))))) return { sent: 0, duplicate: true };
  type Row = { teacher_id: string; period: number; class_name: string };
  type Cov = { covering_teacher_id: string; period: number; class_name: string; status: string };
  const [s, subs, tt, cov, abs, act]: [{ periods: { n: number; from: string }[] } | null, (Sub & { user_id: string })[], Row[], Cov[], { teacher_id: string }[], { id: string }[]] = await Promise.all([
    one('settings?id=eq.1&select=periods'),
    db('push_subscriptions?select=user_id,endpoint,p256dh,auth'),
    db(`timetable?weekday=eq.${wd}&select=teacher_id,period,class_name`),
    db(`coverage?day=eq.${day}&status=in.(assigned,accepted)&select=covering_teacher_id,period,class_name,status`),
    db(`absences?from_day=lte.${day}&to_day=gte.${day}&select=teacher_id`),
    db('profiles?status=eq.active&select=id')]);
  const from = (n: number) => s?.periods?.find(p => p.n === n)?.from;
  const off = new Set(abs.map(a => a.teacher_id)), active = new Set(act.map(p => p.id));
  const msgs = new Map<string, string>();
  const message = (u: string) => {
    const mine = tt.filter(x => x.teacher_id === u).sort((a, b) => a.period - b.period);
    const covs = cov.filter(c => c.covering_teacher_id === u).sort((a, b) => a.period - b.period);
    const lines: string[] = [];
    if (mine.length) {
      const f = mine[0], t = from(f.period);
      lines.push(`${lessonsWord(mine.length)}، أولها الحصة ${f.period}${t ? ` (${hm(t)})` : ''} في ${f.class_name}`);
    }
    for (const c of covs) lines.push(`تأمين: الحصة ${c.period} · ${c.class_name}${c.status === 'assigned' ? ' (بانتظار ردك)' : ''}`);
    return lines.length ? JSON.stringify({ title: 'حصصك غدًا', body: lines.join('\n'), url: '#schedule', tag: 'evening' }) : '';
  };
  const items: { s: Sub; payload: string }[] = [];
  for (const sub of subs) {
    if (!active.has(sub.user_id) || off.has(sub.user_id)) continue;
    if (!msgs.has(sub.user_id)) msgs.set(sub.user_id, message(sub.user_id));
    const payload = msgs.get(sub.user_id)!;
    if (payload) items.push({ s: sub, payload });
  }
  return { sent: await sendAll(items), devices: items.length };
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
      const subs: Sub[] = await db(`push_subscriptions?user_id=eq.${me}&select=endpoint,p256dh,auth`);
      const payload = JSON.stringify({ title: 'مدرسة سماهيج', body: 'التنبيهات تعمل على هذا الجهاز ✓', url: '#account', tag: 'test' });
      return json({ sent: await sendAll(subs.map(s => ({ s, payload }))), devices: subs.length });
    }
    if (type === 'evening') return json(await evening());
    if (!['coverage', 'leave_new', 'leave_decided'].includes(type) || !Number.isInteger(id)) return json({ error: 'bad request' }, 400);
    const msg = await build(type, id);
    if (!msg || !msg.to.length) return json({ sent: 0 });
    if (!(await once(type, id))) return json({ sent: 0, duplicate: true });
    const subs: Sub[] = await db(`push_subscriptions?user_id=in.(${msg.to.join(',')})&select=endpoint,p256dh,auth`);
    const payload = JSON.stringify({ title: msg.title, body: msg.body, url: msg.url, tag: msg.tag, id: msg.id, actions: msg.actions });
    return json({ sent: await sendAll(subs.map(s => ({ s, payload }))), devices: subs.length });
  } catch (e) {
    console.error(e);
    return json({ error: String(e) }, 500);
  }
});
