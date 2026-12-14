/*!
 * نظام مدرسة سماهيج — النسخة التجريبية (تعمل بدون خادم، والبيانات في هذا المتصفح فقط)
 * المؤلف: حمزة محمد بشير نظير (Hamza Mohammed Basheer Nazeer) · GitHub: hamzaalothman2003-a11y
 * MIT © 2026 حمزة محمد بشير نظير
 *
 * تحاكي قاعدة البيانات الحقيقية: نفس الدوال، ونفس قواعد الصلاحيات المهمة،
 * حتى تُجرَّب كل الشاشات قبل ربط Supabase. أسماء المعلمين هنا أمثلة فقط.
 */
import { bhParts, isSchoolDay, nextSchoolDay, addDays, weekday, toMin, MANAGER_ROLES } from './util.js?v=1.8';

const KEY = 'samaheej-demo-v1';
const DEFAULT_SETTINGS = {
  school_name: 'مدرسة سماهيج الابتدائية الإعدادية للبنين',
  checkin_opens: '05:30', checkin_deadline: '07:00', require_gate_code: false, gate_live_only: false,
  term_start: '2026-09-01', max_cover_per_day: 2,
  periods: [
    { n: 1, from: '07:15', to: '08:00' }, { n: 2, from: '08:00', to: '08:45' }, { n: 3, from: '08:45', to: '09:30' },
    { n: 4, from: '10:00', to: '10:45' }, { n: 5, from: '10:45', to: '11:30' },
    { n: 6, from: '11:45', to: '12:35' }, { n: 7, from: '12:35', to: '13:15' }]
};

/** ساعة النسخة التجريبية: الوقت الحقيقي في أيام الدوام، وإلا صباح أقرب يوم دراسي */
function demoNow() {
  const real = new Date(), p = bhParts(real);
  if (isSchoolDay(p.day) && toMin(p.time) < toMin('14:00')) return { date: real, simulated: false };
  const day = nextSchoolDay(isSchoolDay(p.day) ? addDays(p.day, 1) : p.day);
  return { date: new Date(`${day}T06:52:00+03:00`), simulated: true };
}

/** رمز شاشة البوابة لنافذة دقيقة واحدة (نسخة مبسطة من دالة قاعدة البيانات) */
function windowCode(secret, w) {
  let h = 2166136261;
  for (const ch of `${secret}:${w}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36).toUpperCase().padStart(7, '0').slice(-6);
}
const windowNow = () => Math.floor(Date.now() / 60000);

function rng(seed) { let s = seed; return () => (s = s * 16807 % 2147483647) / 2147483647; }

function seed() {
  const today = bhParts(demoNow().date).day;
  const R = rng(20261204);
  const people = [
    ['hamza', 'حمزة محمد بشير نظير', 'اللغة العربية', 'admin'],
    ['ahmed.zain', 'أ. أحمد زين', '', 'principal'],
    ['husam', 'أ. حسام', '', 'deputy'],
    ['ali.alsayed', 'علي السيد حسن', 'الرياضيات'], ['mohd.jaffar', 'محمد جعفر الحايكي', 'الرياضيات'],
    ['hasan.ebrahim', 'حسن إبراهيم العرادي', 'العلوم'], ['yousif.abdulla', 'يوسف عبدالله الدوسري', 'العلوم'],
    ['sayed.hashim', 'السيد هاشم الموسوي', 'اللغة الإنجليزية'], ['khalid.rashid', 'خالد راشد البوعينين', 'اللغة الإنجليزية'],
    ['abbas.mahdi', 'عباس مهدي الستراوي', 'اللغة العربية'], ['jassim.nasser', 'جاسم ناصر المناعي', 'التربية الإسلامية'],
    ['hussain.ali', 'حسين علي الجمري', 'المواد الاجتماعية'], ['fadhel.ahmed', 'فاضل أحمد العكري', 'التربية الرياضية'],
    ['mahmood.isa', 'محمود عيسى القصاب', 'الحاسوب'], ['salman.radhi', 'سلمان راضي الشهابي', 'التصميم والتقانة'],
    ['majid.saeed', 'ماجد سعيد الكعبي', 'التربية الفنية'], ['ammar.habib', 'عمار حبيب المحروس', 'الرياضيات'],
    ['redha.mansoor', 'رضا منصور السماهيجي', 'العلوم'], ['nabeel.adel', 'نبيل عادل الزياني', 'اللغة الإنجليزية'],
    ['qassim.jawad', 'قاسم جواد الدرازي', 'اللغة العربية'], ['ebrahim.kadhem', 'إبراهيم كاظم العصفور', 'المواطنة'],
    ['waleed.hamad', 'وليد حمد المسلم', 'التربية الإسلامية'], ['sadiq.jameel', 'صادق جميل البصري', 'المواد الاجتماعية']
  ];
  const profiles = people.map(([username, full_name, subject, role = 'teacher'], i) => ({
    id: 'u' + (i + 1), username, full_name, subject, role, status: 'active', created_at: '2026-09-01T05:00:00Z', password: '1234'
  }));
  profiles.push({ id: 'u99', username: 'new.teacher', full_name: 'منتظر علي الحداد', subject: 'العلوم', role: 'teacher', status: 'pending', created_at: new Date().toISOString(), password: '1234' });

  // جدول حمزة الحقيقي (من جدول aSc بتاريخ 24/10/2026)
  const timetable = [];
  const add = (teacher_id, wd, period, class_name, subject) => timetable.push({ id: timetable.length + 1, teacher_id, weekday: wd, period, class_name, subject });
  [[0, 1, '6ب3', 'اللغة العربية'], [0, 2, '6ب4', 'اللغة العربية'], [0, 4, '6ب3', 'اللغة العربية'],
   [1, 3, '6ب4', 'قراءة - عربي'], [1, 5, '6ب3', 'قراءة - عربي'],
   [2, 2, '6ب4', 'اللغة العربية'], [2, 5, '6ب4', 'اللغة العربية'], [2, 6, '6ب3', 'اللغة العربية'],
   [3, 4, '—', 'اجتماع اللغة العربية'], [3, 5, '6ب4', 'اللغة العربية'], [3, 6, '6ب3', 'اللغة العربية'],
   [4, 3, '6ب3', 'اللغة العربية'], [4, 6, '6ب4', 'اللغة العربية']].forEach(r => add('u1', ...r));
  const classes = []; for (let g = 1; g <= 9; g++) for (let n = 1; n <= 3; n++) classes.push(`${g}ب${n}`);
  for (const p of profiles.slice(3, 23)) {
    const load = 14 + Math.floor(R() * 7), mine = [classes[Math.floor(R() * 27)], classes[Math.floor(R() * 27)], classes[Math.floor(R() * 27)]];
    const used = new Set();
    while (used.size < load) {
      const wd = Math.floor(R() * 5), per = 1 + Math.floor(R() * 7), k = wd * 10 + per;
      if (used.has(k)) continue; used.add(k);
      add(p.id, wd, per, mine[Math.floor(R() * 3)], p.subject);
    }
  }

  // تاريخ تأمين سابق متفاوت، حتى تظهر العدالة في اللوحة
  const coverage = []; let cid = 1;
  const teachers = profiles.filter(p => p.role === 'teacher' && p.status === 'active');
  for (let back = 40; back >= 1; back--) {
    const day = addDays(today, -back); if (!isSchoolDay(day) || day < DEFAULT_SETTINGS.term_start) continue;
    const n = Math.floor(R() * 4);
    for (let k = 0; k < n; k++) {
      const absent = teachers[Math.floor(R() * teachers.length)], cover = teachers[Math.floor(R() ** 1.6 * teachers.length)];
      if (absent.id === cover.id) continue;
      const declined = R() < .12;
      coverage.push({ id: cid++, day, period: 1 + Math.floor(R() * 7), class_name: classes[Math.floor(R() * 27)], subject: absent.subject,
        absent_teacher_id: absent.id, covering_teacher_id: cover.id, status: declined ? 'declined' : 'accepted',
        decline_reason: declined ? 'عندي تصحيح اختبارات' : '', reason: 'غياب', assigned_by: 'u3', created_at: `${day}T04:00:00Z` });
    }
  }

  // صباح اليوم: بعض المعلمين وصلوا، واحد متأخر، واحد بلّغ عن غيابه مسبقًا
  const attendance = []; let aid = 1;
  const arrivals = ['06:21', '06:30', '06:34', '06:38', '06:40', '06:41', '06:44', '06:45', '06:47', '06:49', '06:50', '06:51'];
  ['u2', 'u3', 'u4', 'u5', 'u7', 'u8', 'u10', 'u11', 'u13', 'u15', 'u17', 'u19'].forEach((t, i) =>
    attendance.push({ id: aid++, teacher_id: t, day: today, status: 'present', checked_in_at: new Date(`${today}T${arrivals[i]}:00+03:00`).toISOString(), note: '', recorded_by: t }));
  const absences = [{ id: 1, teacher_id: 'u6', from_day: today, to_day: addDays(today, 1), kind: 'sick', note: 'إجازة مرضية', lesson_plan: 'حل تمارين صفحة ٤٥ و٤٦ من كتاب النشاط', created_at: new Date().toISOString() }];
  const leaves = [
    { id: 1, teacher_id: 'u9', day: today, from_time: '11:45', to_time: '13:15', reason: 'مراجعة مستشفى السلمانية مع والدي', status: 'pending', decided_by: null, decided_at: null, decision_note: '', created_at: new Date().toISOString() },
    { id: 2, teacher_id: 'u12', day: addDays(today, -7), from_time: '12:35', to_time: '13:15', reason: 'إنجاز معاملة في الجوازات', status: 'approved', decided_by: 'u3', decided_at: new Date().toISOString(), decision_note: '', created_at: new Date().toISOString() }
  ];
  return { profiles, timetable, coverage, attendance, absences, leaves, settings: DEFAULT_SETTINGS, gate: { code: 'SMJ482', secret: Math.random().toString(36).slice(2) }, session: null, seq: 1000 };
}

export function createDemoStore() {
  let db;
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch { db = null; }
  if (!db) db = seed();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* المتصفح يمنع التخزين: نكمل في الذاكرة */ } };
  save();
  const me = () => db.profiles.find(p => p.id === db.session);
  const clone = x => JSON.parse(JSON.stringify(x));
  const strip = p => { const { password, ...rest } = p; return rest; };
  const fail = m => { throw new Error(m); };
  const mgr = () => { const u = me(); if (!u || u.status !== 'active' || !MANAGER_ROLES.includes(u.role)) fail('هذا الإجراء للإدارة فقط'); return u; };
  const active = () => { const u = me(); if (!u || u.status !== 'active') fail('الحساب غير مفعّل'); return u; };
  const inRange = (d, f) => (!f?.from || d >= f.from) && (!f?.to || d <= f.to);
  const id = () => ++db.seq;
  const done = v => { save(); return clone(v); };

  return {
    mode: 'demo',
    clock: demoNow,
    now: () => demoNow().date,
    reset() { try { localStorage.removeItem(KEY); } catch { } },

    async session() { const u = me(); return u ? strip(clone(u)) : null; },
    async signIn(username, password) {
      const u = db.profiles.find(p => p.username === username.trim().toLowerCase());
      if (!u || u.password !== password) fail('Invalid login credentials');
      db.session = u.id; save(); return strip(clone(u));
    },
    async signUp({ full_name, username, subject, password }) {
      username = username.trim().toLowerCase();
      if (db.profiles.some(p => p.username === username)) fail('already registered');
      const u = { id: 'u' + id(), full_name, username, subject, password, role: 'teacher', status: 'pending', created_at: new Date().toISOString() };
      db.profiles.push(u); db.session = u.id; save(); return strip(clone(u));
    },
    async signOut() { db.session = null; save(); },
    async changePassword(pw) { active().password = pw; save(); },

    async profiles() { return db.profiles.map(p => strip(clone(p))); },
    async updateProfile(pid, patch) {
      const u = me(), t = db.profiles.find(p => p.id === pid) || fail('غير موجود');
      const isMgr = u && MANAGER_ROLES.includes(u.role) && u.status === 'active';
      if (!isMgr && pid !== u?.id) fail('غير مسموح');
      if (!isMgr) { delete patch.role; delete patch.status; }
      delete patch.username; delete patch.id;
      if (isMgr && u.role !== 'admin') {
        if (patch.role === 'admin' || (t.role === 'admin' && patch.role)) fail('تغيير صلاحية مدير النظام لمدير النظام فقط');
        if (t.role === 'admin') fail('حساب مدير النظام يعدّله مدير النظام فقط');
        if (t.id === u.id && ((patch.role && patch.role !== t.role) || (patch.status && patch.status !== t.status))) fail('لا يمكنك تغيير صلاحيتك أو حالة حسابك بنفسك');
      }
      const next = { ...t, ...patch };
      if (t.role === 'admin' && t.status === 'active' && (next.role !== 'admin' || next.status !== 'active')
        && !db.profiles.some(p => p.id !== t.id && p.role === 'admin' && p.status === 'active')) fail('هذا هو مدير النظام الوحيد. عيّن مديرًا آخر للنظام أولًا');
      Object.assign(t, patch); return done(strip(t));
    },
    async setPassword(pid, pw) {
      mgr(); const t = db.profiles.find(p => p.id === pid) || fail('غير موجود');
      if (String(pw).length < 8) fail('كلمة المرور ٨ أحرف على الأقل');
      if (t.role === 'admin' && me().role !== 'admin') fail('كلمة مرور مدير النظام يغيّرها بنفسه');
      if (['deputy', 'principal'].includes(t.role) && t.id !== me().id && me().role !== 'admin') fail('كلمة مرور الإداريين يعيّنها مدير النظام');
      t.password = pw; save();
    },
    async pushKey() { fail('التنبيهات تعمل في الموقع الحقيقي فقط، وليس في النسخة التجريبية'); },
    async savePush() { }, async removePush() { },
    async deleteProfile(pid) { if (me()?.role !== 'admin') fail('لمدير النظام فقط'); db.profiles = db.profiles.filter(p => p.id !== pid); save(); },

    async settings() { return clone(db.settings); },
    async saveSettings(patch) { if (me()?.role !== 'admin') fail('لمدير النظام فقط'); Object.assign(db.settings, patch); save(); },

    async checkIn(code) {
      const u = active(), { day, time } = bhParts(demoNow().date), s = db.settings;
      if (weekday(day) > 4) fail('لا يوجد دوام اليوم');
      if (toMin(time) < toMin(s.checkin_opens)) fail('التسجيل يبدأ الساعة ' + s.checkin_opens);
      const c = String(code || '').toUpperCase(), w = windowNow();
      const okCode = (!s.gate_live_only && c === db.gate.code) || c === windowCode(db.gate.secret, w) || c === windowCode(db.gate.secret, w - 1);
      if (s.require_gate_code && !okCode) fail('رمز البوابة غير صحيح. امسح الرمز عند بوابة المدرسة');
      let rec = db.attendance.find(a => a.teacher_id === u.id && a.day === day);
      if (!rec) {
        rec = { id: id(), teacher_id: u.id, day, status: toMin(time) <= toMin(s.checkin_deadline) ? 'present' : 'late',
          checked_in_at: demoNow().date.toISOString(), note: '', recorded_by: u.id };
        db.attendance.push(rec);
      }
      return done(rec);
    },
    async attendance(f) {
      const u = me(), isMgr = MANAGER_ROLES.includes(u?.role);
      return clone(db.attendance.filter(a => inRange(a.day, f) && (isMgr || a.teacher_id === u?.id)));
    },
    async setAttendance(teacher_id, day, status, note = '') {
      const u = mgr();
      let rec = db.attendance.find(a => a.teacher_id === teacher_id && a.day === day);
      if (!rec) { rec = { id: id(), teacher_id, day }; db.attendance.push(rec); }
      Object.assign(rec, { status, note, recorded_by: u.id, checked_in_at: status === 'absent' ? null : demoNow().date.toISOString() });
      return done(rec);
    },
    async clearAttendance(aid) { mgr(); db.attendance = db.attendance.filter(a => a.id !== aid); save(); },

    async absences(f) {
      const u = me(), isMgr = MANAGER_ROLES.includes(u?.role);
      return clone(db.absences.filter(a => (!f?.to || a.from_day <= f.to) && (!f?.from || a.to_day >= f.from) && (isMgr || a.teacher_id === u?.id)))
        .sort((a, b) => b.from_day.localeCompare(a.from_day));
    },
    async addAbsence(row) {
      const u = active();
      if (row.teacher_id !== u.id) mgr();
      db.absences.push({ ...row, id: id(), created_at: new Date().toISOString() }); save();
    },
    async deleteAbsence(aid) {
      const u = active(), a = db.absences.find(x => x.id === aid) || fail('غير موجود');
      const today = bhParts(demoNow().date).day;
      if (!(MANAGER_ROLES.includes(u.role) || (a.teacher_id === u.id && a.from_day > today))) fail('لا يمكن حذف غياب بدأ. تواصل مع الإدارة');
      db.absences = db.absences.filter(x => x.id !== aid); save();
    },

    async timetable() { return clone(db.timetable); },
    async setCell(row) {
      mgr();
      const c = db.timetable.find(x => x.teacher_id === row.teacher_id && x.weekday === row.weekday && x.period === row.period);
      if (c) Object.assign(c, row); else db.timetable.push({ ...row, id: id() });
      save();
    },
    async deleteCell(teacher_id, wd, period) {
      mgr(); db.timetable = db.timetable.filter(x => !(x.teacher_id === teacher_id && x.weekday === wd && x.period === period)); save();
    },
    async replaceTimetable(teacherIds, rows) {
      mgr(); const s = new Set(teacherIds);
      db.timetable = db.timetable.filter(x => !s.has(x.teacher_id)).concat(rows.map(r => ({ ...r, id: id() }))); save();
    },

    async coverage(f) {
      const u = active(), m = MANAGER_ROLES.includes(u.role);
      // سبب الاعتذار للإدارة ولصاحبه فقط
      return clone(db.coverage.filter(c => inRange(c.day, f))).map(c => m || c.covering_teacher_id === u.id ? c : { ...c, decline_reason: '' }).sort((a, b) => b.day.localeCompare(a.day));
    },
    async setLateNote(note) {
      const n = String(note || '').trim(), u = active();
      if (n.length < 3) fail('اكتب السبب');
      if (n.length > 200) fail('السبب طويل، اختصره');
      const rec = db.attendance.find(a => a.teacher_id === u.id && a.day === bhParts(demoNow().date).day && a.status === 'late' && !a.note) || fail('لا يوجد تأخير اليوم بانتظار سببه');
      rec.note = n; save();
    },
    async notes() { const u = active(); return clone((db.notes || []).filter(n => MANAGER_ROLES.includes(u.role) || n.teacher_id === u.id)).reverse(); },
    async addNote(body) {
      const u = active(), t = String(body || '').trim();
      if (t.length < 3 || t.length > 500) fail('اكتب الملاحظة باختصار');
      (db.notes ||= []).push({ id: id(), teacher_id: u.id, body: t, done: false, created_at: new Date().toISOString() }); save();
    },
    async resolveNote(nid) { mgr(); const n = (db.notes || []).find(x => x.id === nid); if (n) n.done = true; save(); },
    async assign(rows) {
      const u = mgr();
      rows.forEach(r => db.coverage.push({ ...r, id: id(), assigned_by: u.id, created_at: new Date().toISOString(), decline_reason: '' })); save();
    },
    async deleteCoverage(cid) { mgr(); db.coverage = db.coverage.filter(c => c.id !== cid); save(); },
    async respondCoverage(cid, accept, reason) {
      const u = active(), c = db.coverage.find(x => x.id === cid);
      if (!c || c.covering_teacher_id !== u.id || c.status !== 'assigned') fail('لا يمكن الرد على هذا التأمين');
      if (!accept && String(reason || '').trim().length < 3) fail('اكتب سبب الاعتذار');
      Object.assign(c, { status: accept ? 'accepted' : 'declined', decline_reason: accept ? '' : reason, responded_at: new Date().toISOString() });
      return done(c);
    },

    async leaves(f) {
      const u = me(), isMgr = MANAGER_ROLES.includes(u?.role);
      return clone(db.leaves.filter(l => inRange(l.day, f) && (isMgr || l.teacher_id === u?.id))).sort((a, b) => b.created_at.localeCompare(a.created_at));
    },
    async requestLeave(row) {
      const u = active();
      if (toMin(row.to_time) <= toMin(row.from_time)) fail('وقت النهاية يجب أن يكون بعد وقت البداية');
      db.leaves.push({ ...row, teacher_id: u.id, id: id(), status: 'pending', decided_by: null, decided_at: null, decision_note: '', created_at: new Date().toISOString() }); save();
    },
    async cancelLeave(lid) {
      const u = active(), l = db.leaves.find(x => x.id === lid);
      if (!l || l.teacher_id !== u.id || l.status !== 'pending') fail('لا يمكن إلغاء هذا الطلب');
      db.leaves = db.leaves.filter(x => x.id !== lid); save();
    },
    async decideLeave(lid, approve, note) {
      const u = mgr(), l = db.leaves.find(x => x.id === lid) || fail('غير موجود');
      if (l.status !== 'pending') fail('هذا الطلب حُسم من قبل');
      Object.assign(l, { status: approve ? 'approved' : 'rejected', decision_note: note || '', decided_by: u.id, decided_at: new Date().toISOString() }); save();
    },

    async gateCode() { mgr(); return db.gate.code; },
    async liveGateCode() { mgr(); const w = windowNow(); return { code: windowCode(db.gate.secret, w), expires_at: new Date((w + 1) * 60000).toISOString() }; },
    async rotateGate() { mgr(); db.gate.code = Math.random().toString(36).slice(2, 8).toUpperCase(); db.gate.secret = Math.random().toString(36).slice(2); save(); return db.gate.code; }
  };
}
