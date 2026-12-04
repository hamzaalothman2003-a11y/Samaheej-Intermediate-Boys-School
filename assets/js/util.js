/*!
 * نظام مدرسة سماهيج — أدوات مساعدة
 * المؤلف: حمزة محمد بشير نظير (Hamza Mohammed Basheer Nazeer) · GitHub: hamzaalothman2003-a11y
 * MIT © 2026 حمزة محمد بشير نظير
 */

export const TZ = 'Asia/Bahrain';
/** مواد المدرسة كما في جدولها العام، لتوحيد كتابتها (التأمين يفضّل معلم المادة نفسها) */
export const SUBJECTS = ['التربية الإسلامية', 'اللغة العربية', 'اللغة الإنجليزية', 'الرياضيات', 'العلوم', 'الاجتماعيات', 'الرياضة', 'المجالات العملية'];
const subjectList = () => `<datalist id="subjects">${SUBJECTS.map(s => `<option value="${s}">`).join('')}</datalist>`;
export { subjectList };
export const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export const ROLE_LABEL = { teacher: 'معلم', deputy: 'مدير مساعد', principal: 'مدير المدرسة', admin: 'مدير النظام' };
export const STATUS_LABEL = { pending: 'بانتظار الموافقة', active: 'مفعّل', disabled: 'موقوف' };
export const ABS_KIND = { sick: 'إجازة مرضية', leave: 'إجازة', official: 'مهمة رسمية', other: 'أخرى' };
export const MANAGER_ROLES = ['deputy', 'principal', 'admin'];

/** نص آمن داخل HTML */
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** أجزاء التاريخ والوقت بتوقيت البحرين لأي لحظة */
export function bhParts(date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(date).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, sec: +p.second };
}

/** رقم اليوم في الأسبوع لتاريخ نصي: 0 الأحد … 6 السبت */
export function weekday(dayStr) { return new Date(dayStr + 'T12:00:00Z').getUTCDay(); }

export function addDays(dayStr, n) {
  const d = new Date(dayStr + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function isSchoolDay(dayStr) { return weekday(dayStr) <= 4; }

/** أقرب يوم دراسي في نفس اليوم أو بعده */
export function nextSchoolDay(dayStr) { let d = dayStr; while (!isSchoolDay(d)) d = addDays(d, 1); return d; }

export function fmtDay(dayStr, opts = {}) {
  return new Intl.DateTimeFormat('ar-BH', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', ...opts })
    .format(new Date(dayStr + 'T12:00:00Z'));
}
export function fmtDayShort(dayStr) {
  return new Intl.DateTimeFormat('ar-BH', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })
    .format(new Date(dayStr + 'T12:00:00Z'));
}

/** "07:05" → "7:05 ص" */
export function fmtTime(hhmm) {
  if (!hhmm) return '';
  let [h, m] = hhmm.slice(0, 5).split(':').map(Number);
  const suf = h < 12 ? 'ص' : 'م';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${suf}`;
}
export function fmtStamp(iso) { return iso ? fmtTime(bhParts(new Date(iso)).time) : ''; }

export function toMin(hhmm) { const [h, m] = hhmm.slice(0, 5).split(':').map(Number); return h * 60 + m; }
export function minutesBetween(a, b) { return toMin(b) - toMin(a); }

/** الحصص التي تتقاطع مع فترة زمنية */
export function periodsInRange(periods, from, to) {
  const a = toMin(from), b = toMin(to);
  return periods.filter(p => toMin(p.from) < b && toMin(p.to) > a).map(p => p.n);
}

export function monthRange(ym) {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}` };
}

export function arNum(n) { return new Intl.NumberFormat('ar-BH').format(n); }

export function initials(name) {
  const parts = String(name).replace(/^أ\.\s*/, '').trim().split(/\s+/);
  return (parts[0]?.[0] || '') + (parts[1]?.[0] || '');
}

export function plural(n, one, two, few, many) {
  if (n === 1) return one; if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${arNum(n)} ${few}`;
  return `${arNum(n)} ${many}`;
}

export function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }

/** رسالة خطأ مفهومة للمستخدم */
export function errText(e) {
  const m = e?.message || String(e);
  if (/Invalid login credentials/i.test(m)) return 'اسم المستخدم أو كلمة المرور غير صحيحة';
  if (/already registered|already exists|duplicate key.*username/i.test(m)) return 'اسم المستخدم مستخدم من قبل، اختر اسمًا آخر';
  if (/Password should be at least/i.test(m)) return 'كلمة المرور قصيرة، استخدم ٨ أحرف على الأقل';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'تعذر الاتصال بالخادم. تأكد من الإنترنت وحاول مرة أخرى';
  return m;
}
