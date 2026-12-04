/*!
 * نظام مدرسة سماهيج — استيراد الجداول من برنامج aSc Timetables (ملف XML)
 * المؤلف: حمزة محمد بشير نظير (Hamza Mohammed Basheer Nazeer) · GitHub: hamzaalothman2003-a11y
 * MIT © 2026 حمزة محمد بشير نظير
 *
 * من البرنامج: ملف ← تصدير ← "aSc Timetables XML". الملف يحوي المعلمين والمواد والصفوف
 * والحصص (lessons) ومواضعها في الجدول (cards). نحوّلها إلى صفوف جدول النظام
 * ونطابق كل معلم في الملف مع حسابه في النظام بالاسم.
 */

/** توحيد الاسم العربي للمقارنة: بدون "أ."، والهمزات والتاء المربوطة والألف المقصورة موحدة */
export function normName(s) {
  return String(s || '').replace(/^\s*(أ|ا)\.\s*/, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/[ً-ْـ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
}

/** أفضل حساب مطابق لاسم من الملف، أو null */
export function matchProfile(name, profiles) {
  const n = normName(name); if (!n) return null;
  const words = n.split(' ');
  const list = profiles.map(p => ({ p, n: normName(p.full_name) }));
  return (list.find(x => x.n === n)
    || list.find(x => x.n.startsWith(n + ' ') || n.startsWith(x.n + ' '))
    || (words.length >= 2 && list.find(x => x.n.split(' ').slice(0, 2).join(' ') === words.slice(0, 2).join(' ')))
    || null)?.p || null;
}

/**
 * يقرأ نص XML ويرجع { teachers: [{ascId, name, rows: [...]}], skipped }
 * rows: { weekday 0..4, period 1..7, class_name, subject }
 */
export function parseAsc(xmlText, { maxPeriod = 7 } = {}) {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('الملف ليس XML صحيحًا. صدّره من aSc بصيغة aSc Timetables XML');
  const all = sel => [...doc.getElementsByTagName(sel)];
  if (!all('lesson').length || !all('card').length) throw new Error('لم أجد حصصًا في الملف. تأكد أنه تصدير XML من برنامج aSc Timetables');
  const byId = tag => new Map(all(tag).map(e => [e.getAttribute('id'), e]));
  const teachers = byId('teacher'), subjects = byId('subject'), classes = byId('class'), lessons = byId('lesson');
  const daysdefs = byId('daysdef');
  const tName = e => e.getAttribute('name') || [e.getAttribute('firstname'), e.getAttribute('lastname')].filter(Boolean).join(' ') || e.getAttribute('short') || '';
  const label = e => e ? (e.getAttribute('name') || e.getAttribute('short') || '') : '';
  const ids = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean);
  const daysOf = (card, lesson) => {
    let bits = card.getAttribute('days') || '';
    if (!bits && lesson) bits = daysdefs.get(lesson.getAttribute('daysdefid'))?.getAttribute('days') || '';
    return [...bits].map((b, i) => b === '1' ? i : -1).filter(i => i >= 0 && i <= 4);
  };
  const out = new Map(); let skipped = 0;
  for (const card of all('card')) {
    const lesson = lessons.get(card.getAttribute('lessonid'));
    const period = parseInt(card.getAttribute('period'), 10);
    if (!lesson || !(period >= 1)) { skipped++; continue; }
    const span = Math.max(1, parseInt(lesson.getAttribute('periodspercard') || '1', 10));
    const cls = ids(lesson.getAttribute('classids')).map(id => label(classes.get(id))).filter(Boolean).join('، ');
    const subj = label(subjects.get(lesson.getAttribute('subjectid')));
    for (const tid of ids(lesson.getAttribute('teacherids'))) {
      const t = teachers.get(tid); if (!t) continue;
      if (!out.has(tid)) out.set(tid, { ascId: tid, name: tName(t), rows: new Map() });
      for (const wd of daysOf(card, lesson)) for (let k = 0; k < span; k++) {
        const p = period + k; if (p > maxPeriod) { skipped++; continue; }
        out.get(tid).rows.set(`${wd}|${p}`, { weekday: wd, period: p, class_name: cls || '—', subject: subj });
      }
    }
  }
  return {
    teachers: [...out.values()].map(t => ({ ...t, rows: [...t.rows.values()] }))
      .filter(t => t.rows.length).sort((a, b) => a.name.localeCompare(b.name, 'ar')),
    skipped
  };
}
