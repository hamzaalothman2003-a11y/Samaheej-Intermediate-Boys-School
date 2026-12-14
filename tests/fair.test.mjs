// اختبارات خوارزمية التأمين العادل — node --test tests/
// المؤلف: حمزة محمد بشير نظير · MIT © 2026
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsFor, candidates, autoPlan, tally } from '../assets/js/fair.js';

const settings = { term_start: '2026-09-01', max_cover_per_day: 2, periods: [
  { n: 1, from: '07:15', to: '08:00' }, { n: 2, from: '08:00', to: '08:45' }, { n: 3, from: '08:45', to: '09:30' },
  { n: 4, from: '10:00', to: '10:45' }, { n: 5, from: '10:45', to: '11:30' }, { n: 6, from: '11:45', to: '12:35' }, { n: 7, from: '12:35', to: '13:15' }] };
const P = (id, subject = '', role = 'teacher') => ({ id, full_name: id, subject, role, status: 'active' });
const day = '2026-12-06'; // الأحد
const base = () => ({
  settings, today: day,
  profiles: [P('absent', 'العلوم'), P('busy', 'العلوم'), P('heavy', 'الرياضيات'), P('light', 'العربية'), P('science', 'العلوم'), P('deputy', '', 'deputy')],
  timetable: [
    { teacher_id: 'absent', weekday: 0, period: 1, class_name: '6ب3', subject: 'العلوم' },
    { teacher_id: 'absent', weekday: 0, period: 2, class_name: '6ب4', subject: 'العلوم' },
    { teacher_id: 'busy', weekday: 0, period: 1, class_name: '5ب1', subject: 'العلوم' }],
  coverage: [
    { day: '2026-11-01', period: 1, covering_teacher_id: 'heavy', status: 'accepted' },
    { day: '2026-11-02', period: 1, covering_teacher_id: 'heavy', status: 'accepted' },
    { day: '2026-11-03', period: 1, covering_teacher_id: 'science', status: 'accepted' }],
  absences: [{ teacher_id: 'absent', from_day: day, to_day: day, kind: 'sick', lesson_plan: 'تمارين' }],
  attendance: [], leaves: []
});

test('يكتشف حصص الغائب', () => {
  const n = needsFor(day, base());
  assert.equal(n.length, 2);
  assert.equal(n[0].plan, 'تمارين');
});

test('يستبعد المشغول والمدير المساعد والغائب، ويقدّم الأقل تأمينًا', () => {
  const ctx = base(), [need] = needsFor(day, ctx);
  const ids = candidates(need, ctx).map(c => c.profile.id);
  assert.deepEqual(ids, ['light', 'science', 'heavy']);
});

test('عند التساوي يقدّم معلم نفس المادة', () => {
  const ctx = base(); ctx.coverage = [];
  const [need] = needsFor(day, ctx);
  assert.equal(candidates(need, ctx)[0].profile.id, 'science');
});

test('الاعتذار لا يُحسب تأمينًا، ويستبعد المعتذر من نفس الحصة', () => {
  const ctx = base();
  ctx.coverage.push({ day, period: 1, absent_teacher_id: 'absent', covering_teacher_id: 'light', status: 'declined' });
  assert.equal(tally(ctx).get('light').term, 0);
  assert.equal(tally(ctx).get('light').declined, 1);
  const [need] = needsFor(day, ctx);
  assert.ok(!candidates(need, ctx).some(c => c.profile.id === 'light'));
});

test('التوزيع التلقائي يوزّع الحمل ولا يكلّف نفس المعلم مرتين', () => {
  const ctx = base(), { plan, unfilled } = autoPlan(day, ctx);
  assert.equal(plan.length, 2); assert.equal(unfilled.length, 0);
  assert.notEqual(plan[0].covering_teacher_id, plan[1].covering_teacher_id);
});

test('يحترم الحد اليومي', () => {
  const ctx = base(); ctx.settings = { ...settings, max_cover_per_day: 1 };
  ctx.coverage.push({ day, period: 5, covering_teacher_id: 'light', status: 'accepted' });
  const [need] = needsFor(day, ctx);
  assert.ok(!candidates(need, ctx).some(c => c.profile.id === 'light'));
});

test('حصص المستأذن الموافق عليه تحتاج تأمينًا', () => {
  const ctx = base(); ctx.absences = [];
  ctx.leaves = [{ teacher_id: 'absent', day, from_time: '08:00', to_time: '09:00', status: 'approved' }];
  const n = needsFor(day, ctx);
  assert.equal(n.length, 1); assert.equal(n[0].period, 2); assert.equal(n[0].reason, 'استئذان');
});

test('لا تأمين في عطلة نهاية الأسبوع', () => {
  assert.equal(needsFor('2026-12-04', base()).length, 0);
});

test('تكليف لمعلم حُذف حسابه لا يُعد تأمينًا: الحصة تعود بلا تأمين', () => {
  const ctx = base();
  ctx.coverage.push({ day, period: 1, absent_teacher_id: 'absent', covering_teacher_id: null, status: 'assigned' });
  const [need] = needsFor(day, ctx);
  assert.equal(need.current, null);
  assert.equal(autoPlan(day, ctx).plan.length, 2);
});

test('أسباب الترشيح بصيغة العدد الصحيحة', () => {
  const ctx = base(), [need] = needsFor(day, ctx);
  const why = Object.fromEntries(candidates(need, ctx).map(c => [c.profile.id, c.why.join(' · ')]));
  assert.match(why.light, /^لا تأمين هذا الفصل/);
  assert.match(why.science, /^تأمين واحد هذا الفصل/);
  assert.match(why.heavy, /^تأمينان هذا الفصل/);
  assert.match(why.light, /٠ حصة اليوم$/);
});
