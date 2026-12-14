/*!
 * نظام مدرسة سماهيج — خوارزمية التأمين العادل
 * المؤلف: حمزة محمد بشير نظير (Hamza Mohammed Basheer Nazeer) · GitHub: hamzaalothman2003-a11y
 * MIT © 2026 حمزة محمد بشير نظير
 *
 * الفكرة: لا يقرر أحد "من يؤمّن" بمزاجه. النظام يرتب المعلمين المتاحين حسب:
 *   ١. الأقل تأمينًا منذ بداية الفصل (العدالة أولًا)
 *   ٢. الأقل تأمينًا في نفس اليوم
 *   ٣. من يدرّس نفس المادة أو نفس الصف (حتى لا تضيع الحصة)
 *   ٤. الأقل حصصًا في ذلك اليوم
 * ولا يُرشَّح من عنده حصة، أو غائب، أو مستأذن، أو بلغ الحد اليومي، أو اعتذر عن نفس الحصة.
 */
import { weekday, periodsInRange, ABS_KIND, arNum, plural } from './util.js?v=1.8';

const COVERING_ROLES = ['teacher', 'admin'];
// تكليف قائم: لم يُعتذر عنه، وما زال له معلم (حذف حساب المؤمّن يترك الحصة بلا تأمين)
const live = c => c.status !== 'declined' && !!c.covering_teacher_id;

/** الغائبون في يوم معين: غياب مبلّغ عنه أو مسجل من الإدارة */
export function absentOn(day, { absences, attendance }) {
  const map = new Map();
  for (const a of absences) if (a.from_day <= day && a.to_day >= day) map.set(a.teacher_id, { kind: a.kind, label: ABS_KIND[a.kind], plan: a.lesson_plan, note: a.note });
  for (const a of attendance) if (a.day === day && a.status === 'absent' && !map.has(a.teacher_id)) map.set(a.teacher_id, { kind: 'marked', label: 'غياب', plan: '', note: a.note });
  return map;
}

/** الحصص التي يغيب عنها المستأذنون في يوم معين: Map(teacher_id → Set(period)) */
export function leavePeriodsOn(day, { leaves, settings }) {
  const map = new Map();
  for (const l of leaves) {
    if (l.day !== day || l.status !== 'approved') continue;
    const set = map.get(l.teacher_id) || new Set();
    periodsInRange(settings.periods, l.from_time, l.to_time).forEach(p => set.add(p));
    map.set(l.teacher_id, set);
  }
  return map;
}

/** كل الحصص التي تحتاج تأمينًا في يوم، مع التأمين الحالي إن وجد */
export function needsFor(day, ctx) {
  const wd = weekday(day);
  if (wd > 4) return [];
  const absent = absentOn(day, ctx), onLeave = leavePeriodsOn(day, ctx);
  const out = [];
  for (const cell of ctx.timetable) {
    if (cell.weekday !== wd) continue;
    let reason = null, plan = '';
    if (absent.has(cell.teacher_id)) { const a = absent.get(cell.teacher_id); reason = a.label; plan = a.plan || ''; }
    else if (onLeave.get(cell.teacher_id)?.has(cell.period)) reason = 'استئذان';
    if (!reason) continue;
    const rows = ctx.coverage.filter(c => c.day === day && c.period === cell.period && c.absent_teacher_id === cell.teacher_id);
    out.push({
      key: `${day}|${cell.period}|${cell.teacher_id}`,
      day, period: cell.period, class_name: cell.class_name, subject: cell.subject,
      absent_teacher_id: cell.teacher_id, reason, plan,
      current: rows.find(live) || null,
      declined: rows.filter(c => c.status === 'declined')
    });
  }
  return out.sort((a, b) => a.period - b.period || a.class_name.localeCompare(b.class_name, 'ar'));
}

/** عدد التأمينات لكل معلم منذ بداية الفصل */
export function tally(ctx) {
  const t = new Map();
  for (const p of ctx.profiles) t.set(p.id, { term: 0, month: 0, declined: 0, last: null });
  const month = ctx.today.slice(0, 7);
  for (const c of ctx.coverage) {
    if (!c.covering_teacher_id || c.day < ctx.settings.term_start) continue;
    const r = t.get(c.covering_teacher_id); if (!r) continue;
    if (c.status === 'declined') { r.declined++; continue; }
    r.term++;
    if (c.day.startsWith(month)) r.month++;
    if (!r.last || c.day > r.last) r.last = c.day;
  }
  return t;
}

/** ترتيب المرشحين لحصة واحدة، مع أسباب مقروءة */
export function candidates(need, ctx, counts = tally(ctx)) {
  const { day, period } = need, wd = weekday(day);
  const absent = absentOn(day, ctx), onLeave = leavePeriodsOn(day, ctx);
  const busy = new Set(ctx.timetable.filter(c => c.weekday === wd && c.period === period).map(c => c.teacher_id));
  const coveringNow = new Set(ctx.coverage.filter(c => c.day === day && c.period === period && live(c)).map(c => c.covering_teacher_id));
  const declinedHere = new Set(need.declined.map(c => c.covering_teacher_id));
  const todayCount = new Map();
  for (const c of ctx.coverage) if (c.day === day && live(c)) todayCount.set(c.covering_teacher_id, (todayCount.get(c.covering_teacher_id) || 0) + 1);
  const lessons = new Map();
  for (const c of ctx.timetable) if (c.weekday === wd) lessons.set(c.teacher_id, (lessons.get(c.teacher_id) || 0) + 1);
  const teachesClass = new Set(ctx.timetable.filter(c => c.class_name && c.class_name === need.class_name).map(c => c.teacher_id));

  const list = [];
  for (const p of ctx.profiles) {
    if (p.status !== 'active' || !COVERING_ROLES.includes(p.role)) continue;
    if (p.id === need.absent_teacher_id || absent.has(p.id) || onLeave.get(p.id)?.has(period)) continue;
    if (busy.has(p.id) || coveringNow.has(p.id) || declinedHere.has(p.id)) continue;
    const today = todayCount.get(p.id) || 0;
    if (today >= ctx.settings.max_cover_per_day) continue;
    const sameSubject = !!(p.subject && need.subject && need.subject.includes(p.subject));
    const knowsClass = teachesClass.has(p.id);
    const term = counts.get(p.id)?.term || 0;
    const why = [`${term ? plural(term, 'تأمين واحد', 'تأمينان', 'تأمينات', 'تأمينًا') : 'لا تأمين'} هذا الفصل`];
    if (today) why.push(`${plural(today, 'تأمين واحد', 'تأمينان', 'تأمينات', 'تأمينًا')} اليوم`);
    if (sameSubject) why.push('نفس المادة');
    else if (knowsClass) why.push('يدرّس هذا الصف');
    why.push(`${plural(lessons.get(p.id) || 0, 'حصة واحدة', 'حصتان', 'حصص', 'حصة')} اليوم`);
    list.push({ profile: p, term, today, sameSubject, knowsClass, lessons: lessons.get(p.id) || 0, why });
  }
  list.sort((a, b) =>
    a.term - b.term || a.today - b.today ||
    (b.sameSubject - a.sameSubject) || (b.knowsClass - a.knowsClass) ||
    a.lessons - b.lessons || a.profile.full_name.localeCompare(b.profile.full_name, 'ar'));
  return list;
}

/** توزيع تلقائي لكل الحصص غير المؤمّنة، مع تحديث العدادات أثناء التوزيع حتى يتوزع الحمل */
export function autoPlan(day, ctx) {
  const work = { ...ctx, coverage: [...ctx.coverage] };
  const counts = tally(work);
  const plan = [], unfilled = [];
  for (const need of needsFor(day, work)) {
    if (need.current) continue;
    const best = candidates(need, work, counts)[0];
    if (!best) { unfilled.push(need); continue; }
    const row = {
      day, period: need.period, class_name: need.class_name, subject: need.subject,
      absent_teacher_id: need.absent_teacher_id, covering_teacher_id: best.profile.id,
      status: 'assigned', reason: need.reason
    };
    plan.push(row);
    work.coverage.push(row);
    counts.get(best.profile.id).term++;
  }
  return { plan, unfilled };
}
