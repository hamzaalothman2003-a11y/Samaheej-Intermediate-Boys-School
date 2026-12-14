/*!
 * نظام مدرسة سماهيج الابتدائية الإعدادية للبنين — الواجهة
 * حضور المعلمين · تأمين الحصص بعدالة · الاستئذان
 *
 * فكرة وتصميم وبرمجة: حمزة محمد بشير نظير (Hamza Mohammed Basheer Nazeer)
 * GitHub: hamzaalothman2003-a11y · مملكة البحرين · 2026
 * MIT © 2026 حمزة محمد بشير نظير
 */
// رقم ?v= على كل ملف: يجبر المتصفح على تحميل النسخة الجديدة بعد كل تحديث (ارفعه في كل الملفات معًا)
import { createSupabaseStore } from './store-supabase.js?v=1.8';
import { createDemoStore } from './store-demo.js?v=1.8';
import * as U from './util.js?v=1.8';
import { needsFor, candidates, autoPlan, tally, absentOn, leavePeriodsOn } from './fair.js?v=1.8';
import { parseAsc, matchProfile } from './asc.js?v=1.8';
import { registerSW, pushState, enablePush, disablePush } from './push.js?v=1.8';

const { esc, fmtTime, fmtDay, fmtDayShort, arNum } = U;
export const VERSION = '1.3.1';
export const AUTHOR = 'حمزة محمد بشير نظير';

document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl';
const cfg = window.SCHOOL_CONFIG || {};
let store;
const S = { me: null, settings: null, profiles: [], byId: new Map(), day: null, covDay: null, ttTeacher: null, month: null, needs: new Map() };

/* ============================== أدوات ============================== */
const $ = (s, r = document) => r.querySelector(s);
const main = () => $('#main');
const isMgr = () => U.MANAGER_ROLES.includes(S.me?.role);
const isAdmin = () => S.me?.role === 'admin';
const nameOf = id => S.byId.get(id)?.full_name || 'معلم محذوف';
const bh = () => U.bhParts(store.now());
const today = () => bh().day;
const per = n => S.settings.periods.find(p => p.n === n) || { n, from: '', to: '' };
const firstName = n => String(n).replace(/^أ\.\s*/, '').split(/\s+/)[0];
const setProfiles = list => { S.profiles = list; S.byId = new Map(list.map(p => [p.id, p])); };
const coversRole = p => p.status === 'active' && (p.role === 'teacher' || p.role === 'admin');

function toast(msg, bad = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.className = '', bad ? 5000 : 3000);
}

/** نافذة تأكيد أو إدخال. ترجع القيم، أو null عند الإلغاء */
function ask({ title, html = '', fields = [], ok = 'تأكيد', extra = null, chips = null }) {
  const dlg = $('#dlg'), f = $('#dlg-form');
  const field = x => {
    const common = `id="dlg-${x.name}" name="${x.name}" ${x.required ? 'required' : ''} ${x.min ? `minlength="${x.min}"` : ''} placeholder="${esc(x.placeholder || '')}"`;
    return `<div style="margin-top:12px"><label for="dlg-${x.name}">${esc(x.label)}</label>${
      x.type === 'textarea' ? `<textarea ${common}>${esc(x.value || '')}</textarea>`
      : `<input type="${x.type || 'text'}" ${common} value="${esc(x.value || '')}" autocomplete="off">`}</div>`;
  };
  f.innerHTML = `<h2>${esc(title)}</h2>${html}${chips ? `<div class="chips" style="margin-top:10px">${chips.map(c => `<button type="button" class="chip" data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}${fields.map(field).join('')}
    <div class="row">${extra ? `<button class="btn danger" value="extra" formnovalidate>${esc(extra)}</button>` : ''}
    <button class="btn ghost" value="cancel" formnovalidate>إلغاء</button>
    <button class="btn primary" value="ok">${esc(ok)}</button></div>`;
  return new Promise(res => {
    dlg.addEventListener('close', () => {
      const v = dlg.returnValue;
      if (v !== 'ok' && v !== 'extra') return res(null);
      res({ ...Object.fromEntries(new FormData(f)), _btn: v });
    }, { once: true });
    f.querySelectorAll('[data-chip]').forEach(b => b.onclick = () => { const el = f.querySelector('input,textarea'); el.value = b.dataset.chip; el.focus(); });
    dlg.returnValue = ''; dlg.showModal();
    setTimeout(() => f.querySelector('input,textarea')?.focus(), 30);
  });
}

const cl = v => `<bdi>${esc(v)}</bdi>`; // اسم الفصل معزول عن الأرقام المجاورة، ويُقرأ كما يُكتب (6ب3)
const badge = (cls, text) => `<span class="badge ${cls}">${esc(text)}</span>`;
const empty = (title, text = '') => `<div class="empty"><b>${esc(title)}</b>${esc(text)}</div>`;
const periodLabel = n => { const p = per(n); return `الحصة ${arNum(n)} · ${fmtTime(p.from)}`; };
const covBadge = c => c.status === 'accepted' ? badge('b-ok', 'قبِل') : c.status === 'declined' ? badge('b-bad', 'اعتذر') : badge('b-late', 'بانتظار الرد');
const leaveBadge = l => l.status === 'approved' ? badge('b-ok', '✓ موافق') : l.status === 'rejected' ? badge('b-bad', '✕ مرفوض') : badge('b-late', '⏳ عند الإدارة');

/* ============================== التوجيه ============================== */
const ROUTES = {
  home:       { t: 'صفحتي', v: vHome },
  today:      { t: 'لوحة اليوم', v: vToday, mgr: true },
  coverage:   { t: 'التأمين', v: vCoverage, mgr: true },
  leaves:     { t: 'الاستئذان', v: vLeaves, mgr: true },
  teachers:   { t: 'المعلمون', v: vTeachers, mgr: true },
  timetables: { t: 'الجداول', v: vTimetables, mgr: true },
  reports:    { t: 'التقارير', v: vReports, mgr: true },
  gate:       { t: 'رمز البوابة', v: vGate, mgr: true },
  kiosk:      { t: 'شاشة البوابة', v: vKiosk, mgr: true },
  settings:   { t: 'الإعدادات', v: vSettings, admin: true },
  schedule:   { t: 'جدولي', v: vSchedule },
  leave:      { t: 'استئذان', v: vLeave },
  absence:    { t: 'غياب', v: vAbsence },
  board:      { t: 'العدالة', v: vBoard },
  account:    { t: 'حسابي', v: vAccount },
  record:     { t: 'سجلي الشهري', v: vRecord },
  about:      { t: 'عن النظام', v: vAbout, open: true }
};
const NAV_MGR = ['today', 'coverage', 'leaves', 'teachers', 'timetables', 'reports', 'gate', 'settings', '|', 'home', 'board'];
const NAV_T = ['home', 'schedule', 'leave', 'board'];
/** صفحات تُظهر في القائمة عنصرًا آخر نشطًا */
const NAV_ALIAS = { absence: 'leave', kiosk: 'gate', account: '', record: '' };

/** الانتقال لصفحة: يرسم مرة واحدة فقط (تغيير الرابط يطلق الرسم بنفسه) */
function go(hash) { if (location.hash === hash || (hash === '#' && !location.hash)) render(); else location.hash = hash; }
function route() { return (location.hash.slice(1) || '').split('/')[0]; }

let seq = 0;
async function render(quiet = false) {
  seq++;
  clearInterval(S.kioskTimer); document.body.classList.remove('kiosk');
  const r = route();
  if (r.startsWith('checkin-')) return gateLink(r.slice(8));
  const R = ROUTES[r];
  if (!S.me) {
    $('#nav').hidden = true; whoBox();
    if (R?.open) return show(r, quiet);
    return vLogin();
  }
  if (S.me.status !== 'active') { $('#nav').hidden = true; whoBox(); return vPending(); }
  const fallback = isMgr() ? 'today' : 'home';
  const sub = (location.hash.slice(1).split('/')[1] || '');
  if (r === 'home' && /^cov-(accept|decline)-\d+$/.test(sub)) {
    history.replaceState(null, '', '#home');
    const [, act, id] = sub.split('-');
    S.pendingCov = { act, id }; // يُنفَّذ بعد رسم صفحتي (show)
  }
  if (!R || (R.mgr && !isMgr()) || (R.admin && !isAdmin())) { location.replace('#' + fallback); return; }
  nav(NAV_ALIAS[r] ?? r); whoBox();
  return show(r, quiet);
}

async function show(r, quiet) {
  const R = ROUTES[r];
  document.title = `${R.t} | نظام مدرسة سماهيج`;
  const my = seq;
  if (!quiet) main().innerHTML = '<div class="wrap loading">جارِ التحميل…</div>';
  try {
    S.after = null;
    const html = await R.v();
    if (my !== seq) return; // صفحة أحدث فُتحت أثناء التحميل
    main().innerHTML = html;
    S.after?.();
    if (r === 'home' && S.pendingCov) pendingCov();
  }
  catch (e) {
    console.error(e);
    if (my !== seq) return;
    main().innerHTML = `<div class="wrap"><div class="card">${empty('تعذر تحميل الصفحة', U.errText(e))}<div class="row" style="justify-content:center"><button class="btn" data-act="reload">إعادة المحاولة</button></div></div></div>`;
  }
  tick();
}
const refresh = () => render(true);

/** الرد على التأمين من زر التنبيه: بعد رسم صفحتي يُضغط الزر نفسه (أقبل، أو أعتذر مع السبب) */
function pendingCov() {
  const { act, id } = S.pendingCov; S.pendingCov = null;
  const el = document.querySelector(`[data-act="cov-${act}"][data-id="${id}"]`);
  el ? el.click() : toast('هذا التأمين لم يعد بانتظار ردك');
}

function nav(active) {
  const n = $('#nav');
  if (!isMgr()) { // المعلم: شاشة واحدة، ورابط رجوع في الصفحات الأخرى
    n.hidden = active === 'home';
    n.innerHTML = `<div class="nav-in"><a href="#home" class="back">→ صفحتي</a></div>`;
    badges(); return;
  }
  n.hidden = false;
  const list = isMgr() ? NAV_MGR.filter(k => k === '|' || !ROUTES[k].admin || isAdmin()) : NAV_T;
  n.innerHTML = `<div class="nav-in">${list.map(k => k === '|' ? '<span class="sep"></span>' :
    `<a href="#${k}" ${k === active ? 'aria-current="page"' : ''}>${ROUTES[k].t}<span class="dot" data-badge="${k}" hidden></span></a>`).join('')}</div>`;
  n.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  badges();
}

async function badges() {
  const set = (k, n) => { const el = document.querySelector(`[data-badge="${k}"]`); if (el) { el.hidden = !n; el.textContent = arNum(n); } };
  try {
    if (isMgr()) {
      const [lv, pr] = await Promise.all([store.leaves({ from: U.addDays(today(), -30) }), store.profiles()]);
      set('leaves', lv.filter(l => l.status === 'pending').length);
      set('teachers', pr.filter(p => p.status === 'pending').length);
    }
    const cv = await store.coverage({ from: today() });
    set('home', cv.filter(c => c.covering_teacher_id === S.me.id && c.status === 'assigned').length);
  } catch { /* الشارات ليست ضرورية */ }
}

function whoBox() {
  const w = $('#who');
  if (!S.me) { w.innerHTML = ''; return; }
  w.innerHTML = `<a class="who-link" href="#account" title="حسابي"><span><b>${esc(S.me.full_name)}</b><span class="role">${esc(U.ROLE_LABEL[S.me.role])}</span></span><span class="av" aria-hidden="true">${esc(U.initials(S.me.full_name))}</span></a>`;
}

/* ساعة حية لكل عنصر data-clock و data-until */
function tick() {
  const { time } = bh();
  document.querySelectorAll('[data-clock]').forEach(el => el.textContent = fmtTime(time));
  document.querySelectorAll('[data-until]').forEach(el => {
    const d = U.toMin(el.dataset.until) - U.toMin(time);
    el.textContent = d > 0 ? `باقي ${U.plural(d, 'دقيقة', 'دقيقتان', 'دقائق', 'دقيقة')} على ${el.dataset.what}` : d === 0 ? `الآن موعد ${el.dataset.what}` : `مضى ${U.plural(-d, 'دقيقة', 'دقيقتان', 'دقائق', 'دقيقة')} على ${el.dataset.what}`;
  });
}

/* ============================== الأحداث ============================== */
const ACT = {}, FORM = {}, LIVE = {};
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = ACT[el.dataset.act]; if (!fn) return;
  e.preventDefault();
  if (el.disabled) return;
  el.disabled = true;
  try { await fn(el, e); } catch (err) { console.error(err); toast(U.errText(err), true); }
  finally { el.disabled = false; }
});
document.addEventListener('submit', async e => {
  const f = e.target.closest('form[data-form]'); if (!f) return;
  e.preventDefault();
  const btn = f.querySelector('[type=submit]'), errEl = f.querySelector('.err');
  if (errEl) errEl.textContent = '';
  if (btn) btn.disabled = true;
  try { await FORM[f.dataset.form](f, Object.fromEntries(new FormData(f))); }
  catch (err) { console.error(err); errEl ? errEl.textContent = U.errText(err) : toast(U.errText(err), true); }
  finally { if (btn) btn.disabled = false; }
});
['input', 'change'].forEach(type => document.addEventListener(type, e => {
  const el = e.target.closest('[data-live]'); if (el && LIVE[el.dataset.live]) LIVE[el.dataset.live](el, e);
}));
ACT.reload = () => render();
ACT.logout = async () => { await disablePush(store).catch(() => {}); await store.signOut(); S.me = null; go('#'); };

/* ============================== الدخول ============================== */
function vLogin() {
  document.title = 'تسجيل الدخول | نظام مدرسة سماهيج';
  const demo = store.mode === 'demo';
  const demoUsers = [['hamza', 'حمزة محمد بشير نظير', 'مدير النظام'], ['husam', 'أ. حسام', 'المدير المساعد'],
    ['ahmed.zain', 'أ. أحمد زين', 'مدير المدرسة'], ['ali.alsayed', 'علي السيد حسن', 'معلم رياضيات']];
  main().innerHTML = `<div class="wrap"><div class="login">
    <img class="login-logo" src="assets/img/logo.png" alt="مدرسة سماهيج الابتدائية الإعدادية للبنين · مملكة البحرين" width="300" height="298">
    <section class="card">
      <div class="tabs" role="tablist">
        <button type="button" role="tab" aria-selected="true" data-act="tab" data-tab="in">تسجيل الدخول</button>
        <button type="button" role="tab" aria-selected="false" data-act="tab" data-tab="up">حساب جديد</button>
      </div>
      <form data-form="login" id="f-in" autocomplete="on">
        <div class="stack-y">
          <div><label for="li-u">اسم المستخدم</label><input id="li-u" name="username" required autocomplete="username" dir="ltr" autocapitalize="none" spellcheck="false"></div>
          <div><label for="li-p">كلمة المرور</label><input id="li-p" name="password" type="password" required autocomplete="current-password" dir="ltr"></div>
          <button class="btn primary" type="submit" style="width:100%">دخول</button>
          <p class="err"></p>
        </div>
      </form>
      <form data-form="register" id="f-up" hidden autocomplete="on">
        <div class="stack-y">
          <div><label for="su-n">الاسم الكامل</label><input id="su-n" name="full_name" required minlength="3" maxlength="80" autocomplete="name"></div>
          <div><label for="su-u">اسم المستخدم</label><input id="su-u" name="username" required pattern="[a-zA-Z0-9_.]{3,30}" dir="ltr" autocapitalize="none" spellcheck="false" autocomplete="username"><p class="hint">بالإنجليزية، مثل: ali.hasan</p></div>
          <div><label for="su-s">المادة</label><input id="su-s" name="subject" list="subjects" placeholder="اختر مادتك" autocomplete="off">${U.subjectList()}</div>
          <div><label for="su-p">كلمة المرور</label><input id="su-p" name="password" type="password" required minlength="8" autocomplete="new-password" dir="ltr"><p class="hint">٨ أحرف على الأقل</p></div>
          <button class="btn primary" type="submit" style="width:100%">إنشاء الحساب</button>
          <p class="hint">يُفعَّل بعد موافقة الإدارة.</p>
          <p class="err"></p>
        </div>
      </form>
      ${demo ? `<div style="margin-top:18px;border-top:1px solid var(--line);padding-top:14px">
        <b class="small">دخول تجريبي:</b>
        <div class="demo-users">${demoUsers.map(([u, n, r]) => `<button class="btn sm" data-act="demo-login" data-u="${u}">${esc(n)}<small>${esc(r)}</small></button>`).join('')}</div>
      </div>` : ''}
    </section>
  </div></div>`;
}
ACT.tab = el => {
  const up = el.dataset.tab === 'up';
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', String(b === el)));
  $('#f-in').hidden = up; $('#f-up').hidden = !up;
};
async function afterLogin(me) {
  S.me = me;
  if (!me) return render();
  if (me.status === 'active') { S.settings = await store.settings(); setProfiles(await store.profiles()); }
  const code = sessionGet('gate');
  if (code && me.status === 'active') return doCheckIn(code, true);
  go(route() ? location.hash : (isMgr() ? '#today' : '#home'));
}
FORM.login = async (f, d) => afterLogin(await store.signIn(d.username, d.password));
FORM.register = async (f, d) => {
  if (!/^[a-zA-Z0-9_.]{3,30}$/.test(d.username)) throw new Error('اسم المستخدم بالأحرف الإنجليزية والأرقام فقط');
  const me = await store.signUp(d);
  if (!me) { f.querySelector('.err').textContent = 'تم إنشاء الحساب. سجّل الدخول بعد موافقة الإدارة.'; return; }
  afterLogin(me);
};
ACT['demo-login'] = async el => afterLogin(await store.signIn(el.dataset.u, '1234'));

function vPending() {
  main().innerHTML = `<div class="wrap"><div class="card" style="max-width:560px;margin:auto">
    ${empty(S.me.status === 'disabled' ? 'هذا الحساب موقوف' : 'حسابك بانتظار موافقة الإدارة', S.me.status === 'disabled' ? 'تواصل مع إدارة المدرسة.' : 'سيتم تفعيله من المدير المساعد أو مدير المدرسة، ثم يمكنك الدخول.')}
    <div class="row" style="justify-content:center"><button class="btn" data-act="recheck">تحديث</button><button class="btn ghost" data-act="logout">خروج</button></div></div></div>`;
}
ACT.recheck = async () => afterLogin(await store.session());

/* ============================== تسجيل الوصول ============================== */
function sessionGet(k) { try { return sessionStorage.getItem(k); } catch { return null; } }
function sessionSet(k, v) { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { } }

async function gateLink(code) {
  sessionSet('gate', code);
  history.replaceState(null, '', '#home');
  if (S.me?.status === 'active') return doCheckIn(code, true);
  toast('تم مسح رمز البوابة. سجّل الدخول ليُسجَّل وصولك');
  render();
}
async function doCheckIn(code, fromGate = false) {
  try {
    const rec = await store.checkIn(code);
    sessionSet('gate', null);
    // سجّلته الإدارة غائبًا قبل وصوله: لا نقول له "تم تسجيل وصولك" وهو ما زال غائبًا في السجل
    if (rec.status === 'absent') toast('سجّلتك الإدارة غائبًا اليوم، فلم يُسجَّل وصولك. راجع الإدارة لتصحيح السجل', true);
    else toast(rec.status === 'late' ? `سُجّل وصولك الساعة ${U.fmtStamp(rec.checked_in_at)} (متأخر)` : `تم تسجيل وصولك الساعة ${U.fmtStamp(rec.checked_in_at)}. صباح الخير`);
  } catch (e) { toast(U.errText(e), true); }
  if (fromGate) go('#home'); else refresh();
}
ACT.checkin = async () => doCheckIn($('#gate-code')?.value || sessionGet('gate'));

/* ============================== الرئيسية (للمعلم) ============================== */
async function vHome() {
  const t = today(), wd = U.weekday(t), s = S.settings, { time } = bh();
  const [att, cov, tt, abs, profiles, covTerm] = await Promise.all([
    store.attendance({ from: t, to: t }), store.coverage({ from: t }), store.timetable(), store.absences({ from: t, to: t }),
    store.profiles(), store.coverage({ from: s.term_start })]);
  setProfiles(profiles);
  const mine = att.find(a => a.teacher_id === S.me.id);
  const myAbs = abs.find(a => a.teacher_id === S.me.id);
  const myCov = cov.filter(c => c.covering_teacher_id === S.me.id && c.status !== 'declined').sort((a, b) => a.day.localeCompare(b.day) || a.period - b.period);
  const lessons = tt.filter(c => c.teacher_id === S.me.id && c.weekday === wd).map(c => ({ ...c, cover: false }))
    .concat(myCov.filter(c => c.day === t && c.status === 'accepted').map(c => ({ ...c, cover: true })))
    .sort((a, b) => a.period - b.period);
  const hour = +time.slice(0, 2), school = U.isSchoolDay(t), nowMin = U.toMin(time);

  /* الوصول: زر كبير قبل التسجيل، وسطر صغير بعده */
  let arrive;
  if (!school) arrive = `<p class="muted">لا يوجد دوام اليوم. نراك يوم ${esc(fmtDay(U.nextSchoolDay(t)))}.</p>`;
  else if (myAbs) arrive = `<p>غياب مُبلّغ: ${esc(U.ABS_KIND[myAbs.kind])}. سلامتك.</p>`;
  else if (mine) {
    const at = U.bhParts(new Date(mine.checked_in_at || store.now())).time;
    arrive = mine.status === 'absent' ? `<p>سُجّلت غائبًا اليوم. إذا كان خطأ، تواصل مع الإدارة.</p>`
      : `<div class="arrived ring-done"><span class="tick">✓</span><div><b>وصلت ${esc(fmtTime(at))}</b>${mine.status === 'late'
        ? `<div class="small muted">${mine.note ? esc(mine.note) : `<button class="link-btn" data-act="late-note">اكتب سبب التأخير</button>`}</div>` : ''}</div></div>`;
  } else if (nowMin < U.toMin(s.checkin_opens)) arrive = `<p class="muted">التسجيل يبدأ ${esc(fmtTime(s.checkin_opens))}، وآخر موعد ${esc(fmtTime(s.checkin_deadline))}.</p>`;
  else {
    const code = sessionGet('gate') || '';
    arrive = `${s.require_gate_code ? `<p class="small muted" style="margin:0 0 8px">أسرع طريقة: امسح رمز البوابة بكاميرا جوالك، ويُسجَّل وصولك مباشرة.</p>
        <div style="max-width:360px;margin:0 auto 10px"><input id="gate-code" value="${esc(code)}" dir="ltr" autocomplete="off" autocapitalize="characters" placeholder="أو اكتب رمز البوابة" aria-label="رمز البوابة"></div>` : ''}
      <button class="btn primary big-btn" data-act="checkin">وصلت</button>
      <p class="small muted" style="margin:8px 0 0" data-until="${esc(s.checkin_deadline)}" data-what="آخر موعد"></p>`;
  }

  /* التأمين المطلوب */
  const want = myCov.filter(c => c.status === 'assigned'), accepted = myCov.filter(c => c.status === 'accepted' && c.day >= t);
  const covItem = c => `<li><div class="top-line"><b>${c.day === t ? 'اليوم' : esc(fmtDayShort(c.day))} · الحصة ${arNum(c.period)} · ${cl(c.class_name)}</b>${c.status === 'accepted' ? badge('b-ok', 'قبلت') : ''}</div>
      <div class="small muted">بدل ${esc(nameOf(c.absent_teacher_id))} · ${esc(fmtTime(per(c.period).from))}</div>
      ${c.plan ? `<div class="plan">${esc(c.plan)}</div>` : ''}
      ${c.status === 'assigned' ? `<div class="row" style="margin-top:8px"><button class="btn ok" data-act="cov-accept" data-id="${esc(c.id)}">أقبل</button><button class="btn" data-act="cov-decline" data-id="${esc(c.id)}">أعتذر</button></div>` : ''}</li>`;

  /* الآن والتالية */
  let nowNext = '';
  if (school && lessons.length) {
    const cur = lessons.find(c => { const p = per(c.period); return U.toMin(p.from) <= nowMin && nowMin < U.toMin(p.to); });
    const upcoming = lessons.filter(c => U.toMin(per(c.period).from) > nowMin);
    const lineOf = c => `الحصة ${arNum(c.period)} · ${cl(c.class_name)}${c.cover ? ' ' + badge('b-late', 'تأمين') : ''}`;
    const curPeriod = S.settings.periods.find(p => U.toMin(p.from) <= nowMin && nowMin < U.toMin(p.to));
    const rows = [];
    if (cur) rows.push(`<div class="nn now"><span>الآن</span><b>${lineOf(cur)}</b></div>`);
    else if (curPeriod && nowMin < U.toMin(S.settings.periods.at(-1).to)) rows.push(`<div class="nn"><span>الآن</span><b>فراغ</b></div>`);
    if (upcoming[0]) rows.push(`<div class="nn"><span>التالية</span><b>${lineOf(upcoming[0])}</b><small data-until="${esc(per(upcoming[0].period).from)}" data-what="الحصة"></small></div>`);
    if (!cur && !upcoming.length) rows.push(`<div class="nn"><span>اليوم</span><b>انتهت حصصك</b></div>`);
    nowNext = `<section class="card"><div class="nownext">${rows.join('')}</div>
      <details class="today-list"><summary>حصصي اليوم (${arNum(lessons.length)})</summary><ul class="lessons">${lessons.map(c => {
        const p = per(c.period), past = U.toMin(p.to) <= nowMin;
        return `<li class="${past ? 'past' : ''}"><span class="t">${esc(fmtTime(p.from).split(' ')[0])}</span><span><b>${cl(c.class_name)}</b> <span class="muted small">الحصة ${arNum(c.period)}</span></span>${c.cover ? badge('b-late', 'تأمين') : ''}</li>`; }).join('')}</ul></details></section>`;
  }

  /* دورك في التأمين: كم معلمًا أقل منك تأمينًا هذا الفصل */
  let turn = '';
  if (coversRole(S.me)) {
    const counts = tally({ profiles, coverage: covTerm, settings: s, today: t });
    const pool = profiles.filter(coversRole), my = counts.get(S.me.id)?.term || 0;
    const before = pool.filter(p => (counts.get(p.id)?.term || 0) < my).length;
    const avg = pool.length ? pool.reduce((a, p) => a + (counts.get(p.id)?.term || 0), 0) / pool.length : 0;
    turn = `<section class="card turn"><div class="turn-n"><b>${before ? arNum(before) : '—'}</b><span>${before ? 'قبلك في الدور' : 'دورك قريب'}</span></div>
      <div><b>دورك في التأمين</b><p class="small muted" style="margin:4px 0 0">${before ? `${before === 1 ? 'معلم واحد أقل منك تأمينًا، يُكلَّف قبلك.' : before === 2 ? 'معلمان أقل منك تأمينًا، يُكلَّفان قبلك.' : `${U.plural(before, '', '', 'معلمين', 'معلمًا')} أقل منك تأمينًا، يُكلَّفون قبلك.`}` : 'أنت من الأقل تأمينًا هذا الفصل، فقد تُكلَّف قريبًا.'}
      أمّنت ${arNum(my)} هذا الفصل، والمتوسط ${arNum(Math.round(avg * 10) / 10)}.</p></div></section>`;
  }

  return `<div class="wrap narrow">
    <div class="head"><div><h1>${hour < 12 ? 'صباح الخير' : 'مساء الخير'}، ${esc(firstName(S.me.full_name))}</h1><p>${esc(fmtDay(t))}</p></div></div>
    <section class="card arrive">${arrive}</section>
    ${await pushCard()}
    ${want.length ? `<section class="card attn"><h2>مطلوب منك تأمين</h2><ul class="items">${want.map(covItem).join('')}</ul></section>` : ''}
    ${nowNext}
    ${accepted.length ? `<section class="card"><h2>تأمين قبلته</h2><ul class="items">${accepted.map(covItem).join('')}</ul></section>` : ''}
    ${turn}
    <div class="quick">
      <a class="btn" href="#leave">استئذان</a>
      <a class="btn" href="#absence">غياب</a>
    </div>
    <div class="quick-links small"><a href="#schedule">جدول الأسبوع</a><a href="#record">سجلي الشهري</a><a href="#board">العدالة</a><button class="link-btn" data-act="tt-report">جدولي فيه غلط؟</button></div>
  </div>`;
}
ACT['late-note'] = async () => {
  const r = await ask({ title: 'سبب التأخير', html: '<p class="muted small">يظهر لك وللإدارة فقط.</p>', fields: [{ name: 'note', label: 'السبب', required: true, min: 3, placeholder: 'مثل: زحمة على جسر الشيخ عيسى' }],
    chips: ['زحمة طريق', 'ظرف عائلي', 'موعد طبي'], ok: 'حفظ' });
  if (!r) return; await store.setLateNote(r.note.trim()); toast('حُفظ'); refresh();
};
ACT['tt-report'] = async () => {
  const r = await ask({ title: 'ملاحظة على جدولي', html: '<p class="muted small">تصل للإدارة لتصحيح الجدول.</p>', fields: [{ name: 'body', label: 'ما الغلط؟', type: 'textarea', required: true, min: 5, placeholder: 'مثل: حصة الأربعاء الثالثة في 6ب4 وليست 6ب3' }], ok: 'إرسال' });
  if (!r) return; await store.addNote(r.body.trim()); toast('وصلت ملاحظتك للإدارة');
};
ACT['note-done'] = async el => { await store.resolveNote(+el.dataset.id || el.dataset.id); refresh(); };
ACT['cov-accept'] = async el => { await store.respondCoverage(+el.dataset.id || el.dataset.id, true); toast('شكرًا لك، تم قبول التأمين'); refresh(); };
ACT['cov-decline'] = async el => {
  const r = await ask({ title: 'الاعتذار عن التأمين', html: '<p class="muted small">السبب يظهر للإدارة فقط.</p>', fields: [{ name: 'reason', label: 'السبب', type: 'textarea', required: true, min: 3 }],
    chips: ['عندي حصة في نفس الوقت', 'مراقبة اختبار', 'ظرف طارئ'], ok: 'إرسال' });
  if (!r) return;
  await store.respondCoverage(+el.dataset.id || el.dataset.id, false, r.reason); toast('تم إرسال اعتذارك للإدارة'); refresh();
};

/* ============================== سياق الإدارة ============================== */
async function ctxFor(day) {
  const s = S.settings;
  const from = day < s.term_start ? day : s.term_start;
  const [profiles, timetable, coverage, attendance, absences, leaves] = await Promise.all([
    store.profiles(), store.timetable(), store.coverage({ from }), store.attendance({ from: day, to: day }),
    store.absences({ from: day, to: day }), store.leaves({ from: day, to: day })]);
  setProfiles(profiles);
  return { profiles, timetable, coverage, attendance, absences, leaves, settings: s, today: day };
}

/* ============================== لوحة اليوم ============================== */
async function vToday() {
  const t = today(); S.day = S.day || t;
  const day = S.day, isToday = day === t, { time } = bh(), s = S.settings;
  const ctx = await ctxFor(day);
  const absent = absentOn(day, ctx), onLeave = leavePeriodsOn(day, ctx);
  const wd = U.weekday(day);
  const firstLesson = new Set(ctx.timetable.filter(c => c.weekday === wd && c.period === 1).map(c => c.teacher_id));
  const staff = ctx.profiles.filter(p => p.status === 'active');
  const overdue = isToday && U.toMin(time) > U.toMin(s.checkin_deadline);
  const lanes = { wait: [], bad: [], late: [], ok: [] };
  for (const p of staff) {
    const a = ctx.attendance.find(x => x.teacher_id === p.id);
    const lv = ctx.leaves.find(l => l.teacher_id === p.id && l.status === 'approved');
    const tags = [];
    if (lv) tags.push(`مستأذن ${fmtTime(lv.from_time)}–${fmtTime(lv.to_time)}`);
    let lane, meta, acts = '';
    if (absent.has(p.id) && absent.get(p.id).kind !== 'marked') { lane = 'bad'; meta = absent.get(p.id).label + ' (مُبلّغ)'; }
    else if (a?.status === 'absent') { lane = 'bad'; meta = 'غائب'; acts = `<button class="icon-btn" title="تراجع" aria-label="تراجع عن تسجيل الغياب" data-act="att-clear" data-id="${esc(a.id)}">↺</button>`; }
    else if (a) { lane = a.status === 'late' ? 'late' : 'ok'; meta = (a.status === 'late' ? 'متأخر · ' : 'وصل · ') + U.fmtStamp(a.checked_in_at); }
    else {
      lane = 'wait'; meta = overdue ? 'لم يصل بعد' : 'لم يسجل بعد';
      acts = `<button class="icon-btn" title="حاضر" aria-label="تسجيل ${esc(p.full_name)} حاضرًا" data-act="att-set" data-st="present" data-t="${esc(p.id)}">✓</button><button class="icon-btn" title="غائب" aria-label="تسجيل ${esc(p.full_name)} غائبًا" data-act="att-set" data-st="absent" data-t="${esc(p.id)}">✕</button>`;
    }
    lanes[lane].push({ p, meta: [meta, ...tags].join(' · '), acts, first: firstLesson.has(p.id), at: a?.checked_in_at || '' });
  }
  lanes.wait.sort((a, b) => b.first - a.first || a.p.full_name.localeCompare(b.p.full_name, 'ar'));
  lanes.ok.sort((a, b) => a.at.localeCompare(b.at)); lanes.late.sort((a, b) => a.at.localeCompare(b.at));
  const needs = needsFor(day, ctx), open = needs.filter(n => !n.current).length;
  const pending = (await store.leaves({ from: U.addDays(t, -30) })).filter(l => l.status === 'pending');
  const notes = (await store.notes().catch(() => [])).filter(n => !n.done);

  const person = (x, cls) => `<div class="person ${cls}${cls === 'wait' && overdue ? ' overdue' : ''}"><span class="av">${esc(U.initials(x.p.full_name))}</span><div><div class="nm">${esc(x.p.full_name)}${x.first && cls === 'wait' ? ' <span class="badge b-bad" title="عنده الحصة الأولى">الحصة ١</span>' : ''}</div><div class="meta">${esc(x.meta)}</div></div>${x.acts ? `<div class="acts">${x.acts}</div>` : ''}</div>`;
  const lane = (key, title, cls, note = '') => lanes[key].length ? `<div class="lane"><h3>${badge(cls, arNum(lanes[key].length))} ${esc(title)} <span class="muted small">${esc(note)}</span></h3><div class="people">${lanes[key].map(x => person(x, key)).join('')}</div></div>` : '';

  return `<div class="wrap">
    <div class="head">
      <div><h1>لوحة اليوم</h1><p>${esc(fmtDay(day))}${isToday ? '' : ' · ليس اليوم'}</p></div>
      <div class="row no-print"><button class="btn sm" data-act="day-shift" data-n="-1" aria-label="اليوم السابق">→</button><input type="date" value="${day}" data-live="day-pick" aria-label="اختر اليوم" style="width:auto"><button class="btn sm" data-act="day-shift" data-n="1" aria-label="اليوم التالي">←</button>${isToday ? '' : '<button class="btn sm" data-act="day-today">اليوم</button>'}</div>
    </div>
    ${await pushCard()}
    ${U.isSchoolDay(day) ? `
    ${lanes.wait.length || open ? `<div class="alert ${overdue && lanes.wait.length ? 'bad' : ''}">
      ${lanes.wait.length ? `<div><b>${arNum(lanes.wait.length)}</b> ${overdue ? 'لم يصلوا' : 'لم يسجلوا بعد'}</div>` : ''}
      ${open ? `<div><b>${arNum(open)}</b> حصة بلا تأمين <button class="btn primary" data-act="auto" data-day="${day}">وزّع التأمين</button></div>` : ''}
    </div>` : `<div class="alert ok"><div>${staff.length ? 'الكل وصل، ولا حصص بلا تأمين' : 'لا يوجد معلمون مفعّلون بعد'}</div></div>`}
    <div class="stats">
      <div class="stat ok"><b>${arNum(lanes.ok.length + lanes.late.length)}</b><span>وصلوا</span></div>
      <div class="stat late"><b>${arNum(lanes.late.length)}</b><span>متأخرون</span></div>
      <div class="stat bad"><b>${arNum(lanes.bad.length)}</b><span>غائبون</span></div>
    </div>
    <div class="grid g-main">
      <section class="card lanes">
        ${lane('wait', 'لم يسجلوا وصولهم', overdue ? 'b-bad' : '', overdue ? 'تجاوزوا الموعد' : '')}
        ${lane('bad', 'غائبون', 'b-bad')}
        ${lane('late', 'متأخرون', 'b-late')}
        ${lane('ok', 'وصلوا في الموعد', 'b-ok')}
      </section>
      <div>
        ${isToday ? `<section class="card"><div class="clock" data-clock></div>
          <p class="muted" style="margin:8px 0 0" data-until="${esc(s.checkin_deadline)}" data-what="آخر موعد للوصول"></p>
          <p class="muted" style="margin:0" data-until="${esc(per(1).from)}" data-what="الحصة الأولى"></p></section>` : ''}
        <section class="card"><h2>التأمين <a class="small" href="#coverage" data-act="go-cov" data-day="${day}">التفاصيل</a></h2>
          <p>${needs.length ? `${arNum(needs.length - open)} من ${arNum(needs.length)} مؤمّنة` : 'لا يوجد'}</p>
          <a class="small" href="#absence">+ غياب مسبق لمعلم</a></section>
        <section class="card"><h2>استئذان بانتظارك</h2>${pending.length ? `<ul class="items">${pending.map(l => `<li>
          <div class="top-line"><b>${esc(nameOf(l.teacher_id))}</b><span class="muted small">${esc(fmtDayShort(l.day))}</span></div>
          <div class="small">${esc(fmtTime(l.from_time))} إلى ${esc(fmtTime(l.to_time))} · ${esc(l.reason)}</div>
          <div class="row" style="margin-top:6px"><button class="btn ok sm" data-act="lv-ok" data-id="${esc(l.id)}">موافقة</button><button class="btn sm" data-act="lv-no" data-id="${esc(l.id)}">رفض</button></div></li>`).join('')}</ul>` : '<p class="muted">لا يوجد</p>'}</section>
        ${notes.length ? `<section class="card"><h2>ملاحظات المعلمين ${badge('b-late', arNum(notes.length))}</h2><ul class="items small">${notes.map(n => `<li><div class="top-line"><b>${esc(nameOf(n.teacher_id))}</b><button class="btn sm" data-act="note-done" data-id="${esc(n.id)}">تم</button></div><div>${esc(n.body)}</div></li>`).join('')}</ul></section>` : ''}
      </div>
    </div>` : `<div class="card">${empty('لا يوجد دوام في هذا اليوم', 'الدوام من الأحد إلى الخميس.')}</div>`}
  </div>`;
}
LIVE['day-pick'] = el => { if (el.value) { S.day = el.value; refresh(); } };
ACT['day-shift'] = el => { let d = U.addDays(S.day, +el.dataset.n); while (!U.isSchoolDay(d)) d = U.addDays(d, +el.dataset.n); S.day = d; refresh(); };
ACT['day-today'] = () => { S.day = today(); refresh(); };
ACT['go-cov'] = el => { S.covDay = el.dataset.day; location.hash = '#coverage'; };
ACT['att-set'] = async el => {
  const p = S.byId.get(el.dataset.t);
  if (el.dataset.st === 'absent') {
    const r = await ask({ title: `تسجيل ${p.full_name} غائبًا`, html: '<p class="muted">ستظهر حصصه في صفحة التأمين لتوزيعها.</p>', fields: [{ name: 'note', label: 'ملاحظة (اختياري)' }], ok: 'تسجيل الغياب' });
    if (!r) return;
    await store.setAttendance(p.id, S.day, 'absent', r.note); toast('سُجّل الغياب. وزّع حصصه من صفحة التأمين');
  } else { await store.setAttendance(p.id, S.day, 'present', 'سجّلته الإدارة'); toast('سُجّل حاضرًا'); }
  refresh();
};
ACT['att-clear'] = async el => { await store.clearAttendance(+el.dataset.id || el.dataset.id); refresh(); };

/* ============================== التأمين ============================== */
async function vCoverage() {
  const t = today(); S.covDay = S.covDay || (U.isSchoolDay(t) ? t : U.nextSchoolDay(t));
  const day = S.covDay, ctx = await ctxFor(day), counts = tally(ctx), needs = needsFor(day, ctx);
  S.needs = new Map(needs.map(n => [n.key, n]));
  const open = needs.filter(n => !n.current);
  const slot = n => {
    const p = per(n.period);
    let body;
    if (n.current) body = `<div class="row"><span>المؤمّن: <b>${esc(nameOf(n.current.covering_teacher_id))}</b></span>${covBadge(n.current)}<button class="btn sm ghost danger" data-act="cov-del" data-id="${esc(n.current.id)}">إلغاء</button></div>`;
    else {
      const list = candidates(n, ctx, counts);
      body = list.length ? `<div class="cands">${list.slice(0, 3).map((c, i) => `<div class="cand ${i === 0 ? 'best' : ''}"><div><b>${esc(c.profile.full_name)}</b> ${i === 0 ? badge('b-ok', 'الأنسب') : ''}<div class="why">${esc(c.why.join(' · '))}</div></div><button class="btn sm ${i === 0 ? 'primary' : ''}" data-act="cov-assign" data-k="${esc(n.key)}" data-t="${esc(c.profile.id)}">كلّفه</button></div>`).join('')}
        ${list.length > 3 ? `<div class="row"><select data-live="noop" id="pick-${esc(n.key)}" aria-label="معلم آخر" style="flex:1">${list.slice(3).map(c => `<option value="${esc(c.profile.id)}">${esc(c.profile.full_name)} (${arNum(c.term)})</option>`).join('')}</select><button class="btn sm" data-act="cov-assign-pick" data-k="${esc(n.key)}">تكليف</button></div>` : ''}</div>`
        : `<p class="err">لا يوجد معلم متاح</p>`;
    }
    return `<div class="slot ${n.current ? 'done' : 'open'}"><div class="pn"><b>${arNum(n.period)}</b><span>${esc(fmtTime(p.from))}</span></div><div>
      <div class="top-line"><b>${cl(n.class_name)} · ${esc(n.subject)}</b></div>
      <div class="muted small">بدلًا من ${esc(nameOf(n.absent_teacher_id))} · ${esc(n.reason)}</div>
      ${n.plan ? `<div class="plan"><b>المطلوب في الحصة:</b> ${esc(n.plan)}</div>` : ''}
      ${n.declined.map(d => `<div class="small" style="color:var(--bad);margin-top:4px">اعتذر ${esc(nameOf(d.covering_teacher_id))}: ${esc(d.decline_reason)}</div>`).join('')}
      <div style="margin-top:8px">${body}</div></div></div>`;
  };
  return `<div class="wrap">
    <div class="head"><div><h1>تأمين الحصص</h1><p>${esc(fmtDay(day))}</p></div>
      <div class="row"><button class="btn sm" data-act="cov-shift" data-n="-1" aria-label="اليوم السابق">→</button><input type="date" value="${day}" data-live="cov-pick" aria-label="اختر اليوم" style="width:auto"><button class="btn sm" data-act="cov-shift" data-n="1" aria-label="اليوم التالي">←</button></div></div>
    ${open.length ? `<div class="alert bad"><div><b>${arNum(open.length)}</b> من ${arNum(needs.length)} بلا تأمين <button class="btn primary" data-act="auto" data-day="${day}">وزّع التأمين</button></div></div>` : needs.length ? `<div class="alert ok"><div>كل الحصص مؤمّنة</div></div>` : ''}
    <div class="grid g-main">
      <section class="card">
        ${needs.length ? needs.map(slot).join('') : empty('لا توجد حصص تحتاج تأمينًا')}
      </section>
      <aside class="card"><details><summary><b>كيف يختار النظام؟</b></summary>
        <ol class="small" style="padding-inline-start:18px;margin:8px 0 0">
          <li>يستبعد من عنده حصة، أو غائب، أو مستأذن، أو أمّن ${arNum(S.settings.max_cover_per_day)} حصص اليوم، أو اعتذر عن نفس الحصة.</li>
          <li>يقدّم الأقل تأمينًا منذ بداية الفصل.</li>
          <li>ثم الأقل تأمينًا اليوم.</li>
          <li>ثم من يدرّس نفس المادة أو نفس الصف.</li>
          <li>ثم الأقل حصصًا في ذلك اليوم.</li>
        </ol></details>
      </aside>
    </div></div>`;
}
LIVE['cov-pick'] = el => { if (el.value) { S.covDay = el.value; refresh(); } };
ACT['cov-shift'] = el => { let d = U.addDays(S.covDay, +el.dataset.n); while (!U.isSchoolDay(d)) d = U.addDays(d, +el.dataset.n); S.covDay = d; refresh(); };
function needRow(n, teacher) {
  return { day: n.day, period: n.period, class_name: n.class_name, subject: n.subject, absent_teacher_id: n.absent_teacher_id,
    covering_teacher_id: teacher, status: 'assigned', reason: n.reason, plan: n.plan || '' };
}
ACT['cov-assign'] = async el => { const n = S.needs.get(el.dataset.k); await store.assign([needRow(n, el.dataset.t)]); toast(`كُلّف ${nameOf(el.dataset.t)}`); refresh(); };
ACT['cov-assign-pick'] = async el => { const n = S.needs.get(el.dataset.k), t = document.getElementById('pick-' + el.dataset.k).value; await store.assign([needRow(n, t)]); toast(`كُلّف ${nameOf(t)}`); refresh(); };
ACT['cov-del'] = async el => { await store.deleteCoverage(+el.dataset.id || el.dataset.id); toast('أُلغي التكليف'); refresh(); };
ACT.auto = async el => {
  const day = el.dataset.day, ctx = await ctxFor(day), { plan, unfilled } = autoPlan(day, ctx);
  if (!plan.length) { toast('لا يوجد معلمون متاحون للحصص المتبقية', true); return; }
  const needs = new Map(needsFor(day, ctx).map(n => [`${n.period}|${n.absent_teacher_id}`, n]));
  await store.assign(plan.map(p => ({ ...p, plan: needs.get(`${p.period}|${p.absent_teacher_id}`)?.plan || '' })));
  toast(`كُلّف ${U.plural(plan.length, 'معلم واحد', 'معلمان', 'معلمين', 'معلمًا')}${unfilled.length ? ` · ${U.plural(unfilled.length, 'حصة واحدة', 'حصتان', 'حصص', 'حصة')} بلا معلم متاح` : ''}`);
  S.covDay = day; if (route() === 'coverage') refresh(); else go('#coverage');
};

/* ============================== الاستئذان (للإدارة) ============================== */
async function vLeaves() {
  const t = today();
  const [lv, tt, profiles] = await Promise.all([store.leaves({ from: U.addDays(t, -90) }), store.timetable(), store.profiles()]);
  setProfiles(profiles);
  const pending = lv.filter(l => l.status === 'pending').sort((a, b) => a.day.localeCompare(b.day));
  const history = lv.filter(l => l.status !== 'pending').slice(0, 60);
  const monthMins = (tid, day) => lv.filter(x => x.teacher_id === tid && x.status === 'approved' && x.day.slice(0, 7) === day.slice(0, 7)).reduce((s, x) => s + U.minutesBetween(x.from_time, x.to_time), 0);
  const affected = l => { const ps = U.periodsInRange(S.settings.periods, l.from_time, l.to_time), wd = U.weekday(l.day); return tt.filter(c => c.teacher_id === l.teacher_id && c.weekday === wd && ps.includes(c.period)); };
  return `<div class="wrap">
    <div class="head"><div><h1>الاستئذان</h1></div></div>
    <div class="grid g2">
      <section class="card"><h2>بانتظار القرار ${badge(pending.length ? 'b-late' : '', arNum(pending.length))}</h2>
        ${pending.length ? `<ul class="items">${pending.map(l => { const a = affected(l), m = monthMins(l.teacher_id, l.day); return `<li>
          <div class="top-line"><b>${esc(nameOf(l.teacher_id))}</b><span class="small muted">${esc(fmtDay(l.day))}</span></div>
          <div>${esc(fmtTime(l.from_time))} إلى ${esc(fmtTime(l.to_time))} <span class="muted small">(${arNum(U.minutesBetween(l.from_time, l.to_time))} دقيقة)</span></div>
          <p class="small" style="margin:4px 0">${esc(l.reason)}</p>
          <div class="small muted">${a.length ? `يغيب عن ${U.plural(a.length, 'حصة واحدة', 'حصتين', 'حصص', 'حصة')}: ${esc(a.map(c => `${c.period} (${c.class_name})`).join('، '))}` : 'لا توجد عنده حصص في هذا الوقت'} · استأذن هذا الشهر ${arNum(Math.round(m / 6) / 10)} ساعة</div>
          <div class="row" style="margin-top:8px"><button class="btn ok sm" data-act="lv-ok" data-id="${esc(l.id)}">موافقة</button><button class="btn sm" data-act="lv-no" data-id="${esc(l.id)}">رفض</button></div></li>`; }).join('')}</ul>` : empty('لا توجد طلبات معلقة')}
      </section>
      <section class="card"><h2>السجل</h2>${history.length ? `<div class="scroll"><table class="stack"><thead><tr><th>المعلم</th><th>اليوم</th><th>الوقت</th><th>القرار</th></tr></thead><tbody>
        ${history.map(l => `<tr><td data-l="المعلم">${esc(nameOf(l.teacher_id))}</td><td data-l="اليوم" class="nowrap">${esc(fmtDayShort(l.day))}</td><td data-l="الوقت" class="nowrap">${esc(fmtTime(l.from_time))}–${esc(fmtTime(l.to_time))}</td><td data-l="القرار">${leaveBadge(l)}${l.decision_note ? `<div class="small muted">${esc(l.decision_note)}</div>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : empty('لا يوجد سجل بعد')}</section>
    </div></div>`;
}
ACT['lv-ok'] = async el => {
  const lv = (await store.leaves()).find(l => String(l.id) === el.dataset.id);
  if (!lv) { toast('هذا الطلب لم يعد موجودًا', true); refresh(); return; }
  await store.decideLeave(+el.dataset.id || el.dataset.id, true, '');
  const tt = await store.timetable(), ps = U.periodsInRange(S.settings.periods, lv.from_time, lv.to_time);
  const n = tt.filter(c => c.teacher_id === lv.teacher_id && c.weekday === U.weekday(lv.day) && ps.includes(c.period)).length;
  toast(n ? `تمت الموافقة. ${n === 1 ? 'حصة واحدة تحتاج تأمينًا وظهرت' : n === 2 ? 'حصتان تحتاجان تأمينًا وظهرتا' : `${U.plural(n, '', '', 'حصص', 'حصة')} تحتاج تأمينًا وظهرت`} في صفحة التأمين` : 'تمت الموافقة');
  S.covDay = lv.day; refresh(); badges();
};
ACT['lv-no'] = async el => {
  const r = await ask({ title: 'رفض طلب الاستئذان', fields: [{ name: 'note', label: 'سبب الرفض (يظهر للمعلم)', type: 'textarea' }], ok: 'رفض الطلب' });
  if (!r) return;
  await store.decideLeave(+el.dataset.id || el.dataset.id, false, r.note); toast('تم رفض الطلب'); refresh(); badges();
};

/* ============================== الاستئذان (للمعلم) ============================== */
const leaveTabs = cur => `<div class="tabs page-tabs" role="tablist">
  <a role="tab" href="#leave" aria-selected="${cur === 'leave'}">استئذان (ساعات)</a>
  <a role="tab" href="#absence" aria-selected="${cur === 'absence'}">غياب (يوم أو أكثر)</a></div>`;
async function vLeave() {
  const t = today(), s = S.settings;
  const [mine, tt] = await Promise.all([store.leaves({ from: U.addDays(t, -120) }), store.timetable()]);
  const my = mine.filter(l => l.teacher_id === S.me.id);
  const monthM = my.filter(l => l.status === 'approved' && l.day.startsWith(t.slice(0, 7))).reduce((a, l) => a + U.minutesBetween(l.from_time, l.to_time), 0);
  S.myTT = tt.filter(c => c.teacher_id === S.me.id);
  S.after = () => LIVE['lv-preview']();
  const d0 = U.nextSchoolDay(t);
  return `<div class="wrap">
    ${leaveTabs('leave')}
    <p class="muted small">${monthM ? `استأذنت هذا الشهر ${monthM < 60 ? `${arNum(monthM)} دقيقة` : Number.isInteger(monthM / 60) ? U.plural(monthM / 60, 'ساعة واحدة', 'ساعتين', 'ساعات', 'ساعة') : `${arNum(Math.round(monthM / 6) / 10)} ساعة`}.` : 'لم تستأذن هذا الشهر.'}</p>
    <div class="grid g2">
      <section class="card"><form data-form="leave">
        <div class="fields">
          <div class="full"><label for="lv-d">اليوم</label><input id="lv-d" type="date" name="day" value="${d0}" min="${t}" required data-live="lv-preview"></div>
          <div class="full"><span class="lbl">الحصص التي ستخرج فيها</span><div class="pchips" role="group" aria-label="الحصص">${s.periods.map(p => `<button type="button" class="pchip" data-act="lv-p" data-n="${p.n}" aria-pressed="false"><b>${arNum(p.n)}</b><small>${esc(fmtTime(p.from).split(' ')[0])}</small></button>`).join('')}</div>
            <details class="small" style="margin-top:6px"><summary>وقت مخصص</summary><div class="fields" style="margin-top:6px">
              <div><label for="lv-f">من</label><input id="lv-f" type="time" name="from_time" data-live="lv-preview"></div>
              <div><label for="lv-t">إلى</label><input id="lv-t" type="time" name="to_time" data-live="lv-preview"></div></div></details></div>
          <div class="full"><label for="lv-r">السبب</label><div class="chips" style="margin-bottom:6px">${['موعد طبي', 'ظرف عائلي', 'مراجعة جهة رسمية', 'مرافقة مريض'].map(c => `<button type="button" class="chip" data-act="lv-reason">${c}</button>`).join('')}</div>
            <textarea id="lv-r" name="reason" required minlength="3" maxlength="300" rows="2" placeholder="أو اكتب السبب"></textarea></div>
        </div>
        <p id="lv-aff" class="plan"></p>
        <button class="btn primary" type="submit">إرسال</button><p class="err"></p>
      </form></section>
      <section class="card"><h2>طلباتي</h2>${my.length ? `<ul class="items">${my.map(l => `<li><div class="top-line"><b>${esc(fmtDay(l.day))}</b>${leaveBadge(l)}</div>
        <div class="small">${esc(fmtTime(l.from_time))} إلى ${esc(fmtTime(l.to_time))} · ${esc(l.reason)}</div>
        ${l.decision_note ? `<div class="small muted">ملاحظة الإدارة: ${esc(l.decision_note)}</div>` : ''}
        ${l.status === 'pending' ? `<button class="btn sm ghost danger" data-act="lv-cancel" data-id="${esc(l.id)}" style="margin-top:6px">سحب</button>` : ''}</li>`).join('')}</ul>` : empty('لا يوجد')}</section>
    </div></div>`;
}
LIVE['lv-preview'] = () => {
  const d = $('#lv-d')?.value, f = $('#lv-f')?.value, to = $('#lv-t')?.value, out = $('#lv-aff');
  if (!out) return;
  if (!f || !to) { out.textContent = 'اختر الحصص التي ستخرج فيها.'; return; }
  if (!d || U.toMin(to) <= U.toMin(f)) { out.textContent = 'اختر وقتًا صحيحًا: النهاية بعد البداية.'; return; }
  if (!U.isSchoolDay(d)) { out.textContent = 'هذا اليوم ليس يوم دوام.'; return; }
  const ps = U.periodsInRange(S.settings.periods, f, to), wd = U.weekday(d);
  const mine = S.myTT.filter(c => c.weekday === wd && ps.includes(c.period)).sort((a, b) => a.period - b.period);
  out.textContent = mine.length ? `ستغيب عن ${U.plural(mine.length, 'حصة واحدة', 'حصتين', 'حصص', 'حصة')}: ${mine.map(c => `الحصة ${arNum(c.period)} (${c.class_name})`).join('، ')}` : 'لا حصص لك في هذا الوقت.';
};
ACT['lv-p'] = el => {
  el.setAttribute('aria-pressed', String(el.getAttribute('aria-pressed') !== 'true'));
  const on = [...document.querySelectorAll('.pchip[aria-pressed="true"]')].map(b => +b.dataset.n);
  if (!on.length) { $('#lv-f').value = $('#lv-t').value = ''; return LIVE['lv-preview'](); }
  const a = Math.min(...on), b = Math.max(...on); // نطاق متصل من أول حصة لآخر حصة
  document.querySelectorAll('.pchip').forEach(x => x.setAttribute('aria-pressed', String(+x.dataset.n >= a && +x.dataset.n <= b)));
  $('#lv-f').value = per(a).from; $('#lv-t').value = per(b).to; LIVE['lv-preview']();
};
ACT['lv-reason'] = el => { $('#lv-r').value = el.textContent; };
FORM.leave = async (f, d) => {
  if (!d.from_time || !d.to_time) throw new Error('اختر الحصص التي ستخرج فيها');
  await store.requestLeave({ teacher_id: S.me.id, day: d.day, from_time: d.from_time, to_time: d.to_time, reason: d.reason.trim() });
  toast('أُرسل الطلب'); refresh();
};
ACT['lv-cancel'] = async el => { await store.cancelLeave(+el.dataset.id || el.dataset.id); toast('سُحب الطلب'); refresh(); };

/* ============================== الغياب ============================== */
async function vAbsence() {
  const t = today(), mgr = isMgr();
  const [rows, profiles] = await Promise.all([store.absences({ from: U.addDays(t, -60) }), store.profiles()]);
  setProfiles(profiles);
  const list = mgr ? rows : rows.filter(r => r.teacher_id === S.me.id);
  const teachers = profiles.filter(coversRole).sort((a, b) => a.full_name.localeCompare(b.full_name, 'ar'));
  return `<div class="wrap">
    ${mgr ? '<div class="head"><div><h1>غياب مسبق</h1></div></div>' : leaveTabs('absence')}
    <div class="grid g2">
      <section class="card"><form data-form="absence"><div class="fields">
        ${mgr ? `<div class="full"><label for="ab-t">المعلم</label><select id="ab-t" name="teacher_id">${teachers.map(p => `<option value="${esc(p.id)}" ${p.id === S.me.id ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select></div>` : ''}
        <div><label for="ab-f">من يوم</label><input id="ab-f" type="date" name="from_day" value="${U.nextSchoolDay(t)}" required></div>
        <div><label for="ab-to">إلى يوم</label><input id="ab-to" type="date" name="to_day" value="${U.nextSchoolDay(t)}" required></div>
        <div class="full"><label for="ab-k">نوع الغياب</label><select id="ab-k" name="kind">${Object.entries(U.ABS_KIND).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div>
        
        <div class="full"><label for="ab-p">ماذا يعمل الطلاب؟ (يظهر للمؤمّن)</label><textarea id="ab-p" name="lesson_plan" maxlength="500" placeholder="مثل: حل تمارين صفحة ٤٥"></textarea></div>
      </div><button class="btn primary" type="submit" style="margin-top:14px">إرسال</button><p class="err"></p></form></section>
      <section class="card"><h2>${mgr ? 'الغياب المبلّغ عنه' : 'سجلي'}</h2>${list.length ? `<ul class="items">${list.map(a => `<li>
        <div class="top-line"><b>${mgr ? esc(nameOf(a.teacher_id)) + ' · ' : ''}${esc(U.ABS_KIND[a.kind])}</b>${a.to_day < t ? badge('', 'انتهى') : a.from_day <= t ? badge('b-bad', 'اليوم') : badge('b-info', 'قادم')}</div>
        <div class="small">${a.from_day === a.to_day ? esc(fmtDay(a.from_day)) : `من ${esc(fmtDayShort(a.from_day))} إلى ${esc(fmtDayShort(a.to_day))}`}${a.note ? ' · ' + esc(a.note) : ''}</div>
        ${(mgr || a.from_day > t) ? `<button class="btn sm ghost danger" data-act="ab-del" data-id="${esc(a.id)}" style="margin-top:6px">حذف</button>` : ''}</li>`).join('')}</ul>` : empty('لا يوجد غياب مسجل')}</section>
    </div></div>`;
}
FORM.absence = async (f, d) => {
  if (d.to_day < d.from_day) throw new Error('يوم النهاية قبل يوم البداية');
  await store.addAbsence({ teacher_id: d.teacher_id || S.me.id, from_day: d.from_day, to_day: d.to_day, kind: d.kind, note: d.note || '', lesson_plan: d.lesson_plan || '' });
  toast('تم الإبلاغ'); refresh();
};
ACT['ab-del'] = async el => { const r = await ask({ title: 'حذف الغياب؟', ok: 'حذف' }); if (!r) return; await store.deleteAbsence(+el.dataset.id || el.dataset.id); refresh(); };

/* ============================== لوحة العدالة ============================== */
async function vBoard() {
  const s = S.settings, t = today();
  const [profiles, coverage] = await Promise.all([store.profiles(), store.coverage({ from: s.term_start })]);
  setProfiles(profiles);
  const counts = tally({ profiles, coverage, settings: s, today: t });
  const rows = profiles.filter(coversRole).map(p => ({ p, ...counts.get(p.id) })).sort((a, b) => a.term - b.term || a.p.full_name.localeCompare(b.p.full_name, 'ar'));
  const max = Math.max(1, ...rows.map(r => r.term)), total = rows.reduce((a, r) => a + r.term, 0);
  const avg = rows.length ? total / rows.length : 0, spread = rows.length ? rows[rows.length - 1].term - rows[0].term : 0;
  const recent = coverage.slice().sort((a, b) => b.day.localeCompare(a.day) || b.period - a.period).slice(0, 15);
  return `<div class="wrap">
    <div class="head"><div><h1>عدالة التأمين</h1><p>منذ بداية الفصل · من الأقل تأمينًا</p></div></div>
    <div class="stats">
      <div class="stat"><b>${arNum(total)}</b><span>حصة أُمّنت هذا الفصل</span></div>
      <div class="stat"><b>${arNum(Math.round(avg * 10) / 10)}</b><span>المتوسط لكل معلم</span></div>
      <div class="stat ${spread > 4 ? 'late' : 'ok'}"><b>${arNum(spread)}</b><span>الفرق بين الأعلى والأقل</span></div>
    </div>
    <div class="grid g-main">
      <section class="card"><div class="scroll"><table><thead><tr><th>المعلم</th><th>هذا الفصل</th><th class="nowrap">هذا الشهر</th><th>اعتذار</th></tr></thead><tbody>
        ${rows.map((r, i) => { const show = isMgr() || r.p.id === S.me.id; return `<tr class="${r.p.id === S.me.id ? 'me' : ''}"><td>${show ? `<b>${esc(r.p.full_name)}</b><div class="small muted">${esc(r.p.subject || '')}${r.last ? ` · آخر تأمين ${esc(fmtDayShort(r.last))}` : ''}</div>` : `<span class="muted">معلم ${arNum(i + 1)}</span>`}</td>
          <td><div class="row" style="flex-wrap:nowrap"><b class="num" style="min-width:2ch">${arNum(r.term)}</b><div class="bar" style="flex:1"><i style="width:${Math.round(r.term / max * 100)}%"></i></div></div></td>
          <td class="num">${arNum(r.month)}</td><td class="num">${r.declined ? `<span style="color:var(--bad)">${arNum(r.declined)}</span>` : '٠'}</td></tr>`; }).join('')}
      </tbody></table></div></section>
      ${isMgr() ? `<section class="card"><h2>آخر التأمينات</h2>${recent.length ? `<ul class="items small">${recent.map(c => `<li><div class="top-line"><b>${esc(nameOf(c.covering_teacher_id))}</b>${covBadge(c)}</div><div class="muted">${esc(fmtDayShort(c.day))} · الحصة ${arNum(c.period)} · ${cl(c.class_name)}</div></li>`).join('')}</ul>` : empty('لا يوجد تأمين بعد')}</section>` : `<section class="card"><h2>كيف يُختار المؤمّن؟</h2><p class="small">الأقل تأمينًا منذ بداية الفصل أولًا، من المتفرغين في تلك الحصة. ترى ترتيبك بين زملائك، وأسماؤهم مخفية.</p></section>`}
    </div></div>`;
}

/* ============================== الجداول ============================== */
function ttGrid(cells, { edit = false, teacherId = '', mark = true } = {}) {
  const ps = S.settings.periods, t = today(), wdNow = U.weekday(t), { time } = bh();
  const cols = []; ps.forEach((p, i) => { if (i && ps[i - 1].to !== p.from) cols.push({ brk: true }); cols.push(p); });
  const at = (wd, n) => cells.find(c => c.weekday === wd && c.period === n);
  return `<div class="tt scroll"><table><thead><tr><th scope="col">اليوم</th>${cols.map(c => c.brk ? '<th class="brk" aria-label="فسحة"></th>' : `<th scope="col">${arNum(c.n)}<small dir="ltr">${esc(c.from)}–${esc(c.to)}</small></th>`).join('')}</tr></thead><tbody>
    ${[0, 1, 2, 3, 4].map(wd => `<tr><th scope="row">${U.DAYS[wd]}</th>${cols.map(c => {
      if (c.brk) return '<td class="brk"></td>';
      const x = at(wd, c.n), now = mark && wd === wdNow && U.toMin(c.from) <= U.toMin(time) && U.toMin(time) < U.toMin(c.to);
      const inner = x ? `<b>${cl(x.class_name)}</b><small>${esc(x.subject)}</small>` : '';
      return `<td class="${x ? 'has' : ''} ${now ? 'now' : ''}">${edit ? `<button class="cell" data-act="tt-cell" data-t="${esc(teacherId)}" data-wd="${wd}" data-p="${c.n}" aria-label="${U.DAYS[wd]} الحصة ${c.n}">${inner || '<span class="muted">+</span>'}</button>` : inner}</td>`;
    }).join('')}</tr>`).join('')}
  </tbody></table></div>`;
}
async function vSchedule() {
  const tt = (await store.timetable()).filter(c => c.teacher_id === S.me.id);
  return `<div class="wrap"><div class="head"><div><h1>جدولي</h1><p>${arNum(tt.length)} حصة في الأسبوع</p></div></div>
    ${tt.length ? ttGrid(tt) : `<div class="card">${empty('لم يُدخل جدولك بعد', 'تُدخل الإدارة الجداول من صفحة الجداول.')}</div>`}</div>`;
}
async function vTimetables() {
  const [tt, profiles] = await Promise.all([store.timetable(), store.profiles()]);
  setProfiles(profiles);
  const teachers = profiles.filter(coversRole).sort((a, b) => a.full_name.localeCompare(b.full_name, 'ar'));
  if (!S.ttTeacher || !S.byId.has(S.ttTeacher)) S.ttTeacher = teachers[0]?.id;
  const cnt = id => tt.filter(c => c.teacher_id === id).length;
  const missing = teachers.filter(p => !cnt(p.id));
  return `<div class="wrap">
    <div class="head"><div><h1>الجداول المدرسية</h1><p>النظام يعرف فراغ كل معلم من جدوله، فالجداول أساس التأمين العادل</p></div></div>
    ${missing.length ? `<div class="card" style="border-color:var(--late)"><b>${arNum(missing.length)} معلمين بلا جدول:</b> <span class="small">${esc(missing.map(p => p.full_name).join('، '))}</span></div>` : ''}
    <section class="card">
      <div class="row" style="margin-bottom:12px"><label for="tt-sel" style="margin:0">المعلم</label><select id="tt-sel" data-live="tt-sel" style="max-width:360px">${teachers.map(p => `<option value="${esc(p.id)}" ${p.id === S.ttTeacher ? 'selected' : ''}>${esc(p.full_name)} (${arNum(cnt(p.id))})</option>`).join('')}</select></div>
      ${S.ttTeacher ? ttGrid(tt.filter(c => c.teacher_id === S.ttTeacher), { edit: true, teacherId: S.ttTeacher, mark: false }) : empty('لا يوجد معلمون مفعّلون')}
      <p class="hint">اضغط على أي خانة لإضافة حصة أو تعديلها.</p>
    </section>
    <section class="card"><h2>استيراد من برنامج aSc Timetables ${badge('b-ok', 'الأسرع')}</h2>
      <p class="small muted">في برنامج aSc افتح جدول المدرسة، ثم <b>File ← Export ← aSc Timetables XML</b>، واختر الملف هنا. يطابق النظام كل معلم في الملف مع حسابه بالاسم، وتراجع المطابقة قبل الحفظ.</p>
      <label for="asc-file">ملف XML</label><input id="asc-file" type="file" accept=".xml,text/xml,application/xml" data-live="asc-file" style="max-width:420px">
      <div id="asc-preview" style="margin-top:12px"></div>
    </section>
    <section class="card"><h2>استيراد الجداول دفعة واحدة (نص)</h2>
      <p class="small muted">الصق سطرًا لكل حصة بهذا الشكل (مفصولة بفواصل): <b>المعلم، اليوم، الحصة، الصف، المادة</b>. المعلم يُكتب باسم المستخدم أو بالاسم الكامل كما في جدول المدرسة. اليوم رقم من ١ (الأحد) إلى ٥ (الخميس) أو اسمه. يمكن نسخها من Excel. الاستيراد يستبدل جداول المعلمين الموجودين في الملف فقط.</p>
      <form data-form="tt-import"><textarea name="csv" dir="ltr" rows="6" placeholder="hamza,الأحد,1,6ب3,اللغة العربية&#10;حمزة محمد بشير نظير,1,2,6ب4,اللغة العربية"></textarea>
      <button class="btn" type="submit" style="margin-top:8px">استيراد</button><p class="err"></p></form></section>
  </div>`;
}
LIVE['tt-sel'] = el => { S.ttTeacher = el.value; refresh(); };
LIVE['asc-file'] = async el => {
  const out = $('#asc-preview'), file = el.files?.[0];
  if (!file || el.dataset.busy) return;
  el.dataset.busy = '1';
  try {
    const { teachers, skipped } = parseAsc(await file.text(), { maxPeriod: S.settings.periods.length });
    const accounts = S.profiles.filter(p => p.status === 'active').sort((a, b) => a.full_name.localeCompare(b.full_name, 'ar'));
    S.asc = teachers.map(t => ({ ...t, match: matchProfile(t.name, accounts)?.id || '' }));
    const matched = S.asc.filter(t => t.match).length;
    out.innerHTML = `<p><b>${arNum(teachers.length)}</b> معلمًا في الملف، طابقت منهم <b>${arNum(matched)}</b> مع حساباتهم.${skipped ? ` <span class="muted small">(تجاهلت ${arNum(skipped)} حصة خارج أيام الدوام أو الحصص)</span>` : ''}</p>
      <div class="scroll"><table class="stack"><thead><tr><th>المعلم في الملف</th><th>الحصص</th><th>الحساب في النظام</th></tr></thead><tbody>
      ${S.asc.map((t, i) => `<tr><td data-l="في الملف"><b>${esc(t.name)}</b></td><td data-l="الحصص" class="num">${arNum(t.rows.length)}</td>
        <td data-l="الحساب"><select data-asc="${i}" aria-label="حساب ${esc(t.name)}" style="min-width:200px"><option value="">لا تستورد</option>${accounts.map(p => `<option value="${esc(p.id)}" ${p.id === t.match ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select></td></tr>`).join('')}
      </tbody></table></div>
      <p class="hint">المعلم الذي ليس له حساب بعد: اطلب منه التسجيل، ثم أعد الاستيراد. الحفظ يستبدل جداول المعلمين المختارين فقط.</p>
      <button class="btn primary" data-act="asc-save">حفظ الجداول</button>`;
  } catch (e) { out.innerHTML = `<p class="err">${esc(U.errText(e))}</p>`; }
  finally { delete el.dataset.busy; }
};
ACT['asc-save'] = async () => {
  const picks = [...document.querySelectorAll('[data-asc]')].map(sel => ({ t: S.asc[+sel.dataset.asc], id: sel.value })).filter(x => x.id);
  if (!picks.length) throw new Error('لم تختر أي حساب');
  const dup = picks.map(x => x.id).filter((id, i, a) => a.indexOf(id) !== i);
  if (dup.length) throw new Error(`اخترت نفس الحساب لأكثر من معلم: ${nameOf(dup[0])}`);
  const rows = picks.flatMap(x => x.t.rows.map(r => ({ ...r, teacher_id: x.id })));
  const ok = await ask({ title: 'حفظ الجداول', html: `<p>${arNum(rows.length)} حصة لـ ${arNum(picks.length)} معلمًا. ستُستبدل جداولهم الحالية.</p>`, ok: 'حفظ' });
  if (!ok) return;
  await store.replaceTimetable(picks.map(x => x.id), rows);
  toast('تم استيراد الجداول'); refresh();
};
ACT['tt-cell'] = async el => {
  const tid = el.dataset.t, wd = +el.dataset.wd, p = +el.dataset.p;
  const cur = (await store.timetable()).find(c => c.teacher_id === tid && c.weekday === wd && c.period === p);
  const r = await ask({ title: `${U.DAYS[wd]} · الحصة ${arNum(p)}`, html: `<p class="muted">${esc(nameOf(tid))}</p>`, ok: 'حفظ', extra: cur ? 'حذف الحصة' : null,
    fields: [{ name: 'class_name', label: 'الصف', value: cur?.class_name, required: true, placeholder: 'مثل: 6ب3' }, { name: 'subject', label: 'المادة', value: cur?.subject || S.byId.get(tid)?.subject }] });
  if (!r) return;
  if (r._btn === 'extra') await store.deleteCell(tid, wd, p);
  else await store.setCell({ teacher_id: tid, weekday: wd, period: p, class_name: r.class_name.trim(), subject: (r.subject || '').trim() });
  refresh();
};
FORM['tt-import'] = async (f, d) => {
  const byUser = new Map(S.profiles.map(p => [p.username, p.id]));
  const dayIdx = v => { v = v.trim(); if (/^[1-5]$/.test(v)) return +v - 1; const i = U.DAYS.findIndex(x => x === v || x.replace('ال', '') === v.replace('ال', '')); return i >= 0 && i <= 4 ? i : -1; };
  const rows = [], bad = [];
  d.csv.split(/\r?\n/).map(l => l.trim()).filter(Boolean).forEach((line, i) => {
    const [u, day, p, cls, subj = ''] = line.split(/[,\t؛;]/).map(x => x.trim());
    const tid = byUser.get((u || '').toLowerCase()) || (/[\u0600-\u06FF]/.test(u || '') ? matchProfile(u, S.profiles)?.id : null), wd = dayIdx(day || ''), n = +p;
    if (!tid || wd < 0 || !(n >= 1 && n <= 7) || !cls) { bad.push(i + 1); return; }
    rows.push({ teacher_id: tid, weekday: wd, period: n, class_name: cls, subject: subj });
  });
  if (bad.length) throw new Error(`أسطر غير صحيحة: ${bad.slice(0, 10).join('، ')}. تأكد من اسم المعلم (وأن حسابه موجود) واليوم والحصة`);
  if (!rows.length) throw new Error('لا توجد بيانات');
  const uniq = new Map(rows.map(r => [`${r.teacher_id}|${r.weekday}|${r.period}`, r]));
  const ids = [...new Set(rows.map(r => r.teacher_id))];
  const ok = await ask({ title: 'تأكيد الاستيراد', html: `<p>${arNum(uniq.size)} حصة لـ ${arNum(ids.length)} معلمين. ستُستبدل جداولهم الحالية.</p>`, ok: 'استيراد' });
  if (!ok) return;
  await store.replaceTimetable(ids, [...uniq.values()]); toast('تم الاستيراد'); refresh();
};

/* ============================== المعلمون ============================== */
async function vTeachers() {
  const [profiles, tt] = await Promise.all([store.profiles(), store.timetable()]);
  setProfiles(profiles);
  const pending = profiles.filter(p => p.status === 'pending');
  const rest = profiles.filter(p => p.status !== 'pending').sort((a, b) => a.full_name.localeCompare(b.full_name, 'ar'));
  const roles = isAdmin() ? ['teacher', 'deputy', 'principal', 'admin'] : ['teacher', 'deputy', 'principal'];
  return `<div class="wrap">
    <div class="head"><div><h1>المعلمون والحسابات</h1><p>${arNum(profiles.filter(p => p.status === 'active').length)} حساب مفعّل</p></div></div>
    ${pending.length ? `<section class="card" style="border-color:var(--late)"><h2>بانتظار الموافقة ${badge('b-late', arNum(pending.length))}</h2><ul class="items">${pending.map(p => `<li><div class="top-line"><div><b>${esc(p.full_name)}</b> <span class="muted small" dir="ltr">@${esc(p.username)}</span><div class="small muted">${esc(p.subject || 'بدون مادة')}</div></div>
      <div class="row"><button class="btn ok sm" data-act="pf-status" data-id="${esc(p.id)}" data-st="active">تفعيل</button><button class="btn sm" data-act="pf-status" data-id="${esc(p.id)}" data-st="disabled">رفض</button></div></div></li>`).join('')}</ul></section>` : ''}
    <section class="card"><div class="scroll"><table class="stack"><thead><tr><th>الاسم</th><th>المادة</th><th>الصلاحية</th><th>الحصص</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${rest.map(p => { const locked = p.role === 'admin' && !isAdmin(), noPass = !isAdmin() && U.MANAGER_ROLES.includes(p.role); return `<tr><td data-l="الاسم"><b>${esc(p.full_name)}</b><div class="small muted" dir="ltr" style="text-align:end">@${esc(p.username)}</div></td>
        <td data-l="المادة">${esc(p.subject || '—')}</td>
        <td data-l="الصلاحية">${locked || p.id === S.me.id ? esc(U.ROLE_LABEL[p.role]) : `<select data-live="pf-role" data-id="${esc(p.id)}" aria-label="صلاحية ${esc(p.full_name)}" style="min-width:130px">${roles.map(r => `<option value="${r}" ${r === p.role ? 'selected' : ''}>${U.ROLE_LABEL[r]}</option>`).join('')}</select>`}</td>
        <td data-l="الحصص" class="num">${arNum(tt.filter(c => c.teacher_id === p.id).length)}</td>
        <td data-l="الحالة">${badge(p.status === 'active' ? 'b-ok' : 'b-bad', U.STATUS_LABEL[p.status])}</td>
        <td data-l="">${p.id === S.me.id || locked ? '' : `<div class="row" style="flex-wrap:nowrap">${noPass ? '' : `<button class="btn sm" data-act="pf-pass" data-id="${esc(p.id)}">كلمة مرور</button>`}<button class="btn sm ghost" data-act="pf-status" data-id="${esc(p.id)}" data-st="${p.status === 'active' ? 'disabled' : 'active'}">${p.status === 'active' ? 'إيقاف' : 'تفعيل'}</button></div>`}</td></tr>`; }).join('')}
    </tbody></table></div>
    <p class="hint">المعلم ينشئ حسابه من صفحة الدخول، ثم تفعّله الإدارة هنا. إذا نسي كلمة المرور، اضغط "كلمة مرور" وأعطه كلمة جديدة.</p></section>
  </div>`;
}
ACT['pf-status'] = async el => { await store.updateProfile(el.dataset.id, { status: el.dataset.st }); toast(el.dataset.st === 'active' ? 'تم التفعيل' : 'تم الإيقاف'); refresh(); badges(); };
LIVE['pf-role'] = async el => {
  if (LIVE['pf-role'].busy) return; LIVE['pf-role'].busy = true;
  try { await store.updateProfile(el.dataset.id, { role: el.value }); toast('تم تغيير الصلاحية'); }
  catch (e) { toast(U.errText(e), true); refresh(); } finally { LIVE['pf-role'].busy = false; }
};
ACT['pf-pass'] = async el => {
  const r = await ask({ title: `كلمة مرور جديدة لـ ${nameOf(el.dataset.id)}`, fields: [{ name: 'pw', label: 'كلمة المرور الجديدة', required: true, min: 8 }], ok: 'حفظ' });
  if (!r) return; await store.setPassword(el.dataset.id, r.pw); toast('تم تغيير كلمة المرور. أبلغ المعلم بها');
};

/* ============================== التقارير ============================== */
async function vReports() {
  const t = today(); S.month = S.month || t.slice(0, 7);
  const { from, to } = U.monthRange(S.month);
  const [profiles, att, abs, lv, cov] = await Promise.all([store.profiles(), store.attendance({ from, to }), store.absences({ from, to }), store.leaves({ from, to }), store.coverage({ from, to })]);
  setProfiles(profiles);
  const days = []; for (let d = from; d <= to && d <= t; d = U.addDays(d, 1)) if (U.isSchoolDay(d)) days.push(d);
  const rows = profiles.filter(p => p.status === 'active').map(p => {
    const a = att.filter(x => x.teacher_id === p.id);
    const absDays = new Set(a.filter(x => x.status === 'absent').map(x => x.day));
    abs.filter(x => x.teacher_id === p.id).forEach(x => days.forEach(d => { if (d >= x.from_day && d <= x.to_day) absDays.add(d); }));
    const l = lv.filter(x => x.teacher_id === p.id && x.status === 'approved');
    const c = cov.filter(x => x.covering_teacher_id === p.id);
    return { p, onTime: a.filter(x => x.status === 'present').length, late: a.filter(x => x.status === 'late').length, absent: absDays.size,
      leaves: l.length, leaveH: Math.round(l.reduce((s, x) => s + U.minutesBetween(x.from_time, x.to_time), 0) / 6) / 10,
      cover: c.filter(x => x.status !== 'declined').length, declined: c.filter(x => x.status === 'declined').length };
  }).sort((a, b) => a.p.full_name.localeCompare(b.p.full_name, 'ar'));
  S.report = rows;
  const monthName = new Intl.DateTimeFormat('ar-BH', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(from + 'T12:00:00Z'));
  S.reportName = monthName;
  return `<div class="wrap">
    <div class="print-only"><h2>${esc(S.settings.school_name)}</h2><p>تقرير الكادر التعليمي · ${esc(monthName)}</p></div>
    <div class="head"><div><h1>تقرير ${esc(monthName)}</h1><p>${U.plural(days.length, 'يوم دوام واحد', 'يوما دوام', 'أيام دوام', 'يوم دوام')} حتى الآن</p></div>
      <div class="row no-print"><input type="month" value="${S.month}" data-live="rep-month" aria-label="الشهر" style="width:auto"><button class="btn" data-act="print">طباعة</button><button class="btn" data-act="csv">تنزيل Excel</button></div></div>
    <section class="card"><div class="scroll"><table class="stack"><thead><tr><th>المعلم</th><th>في الموعد</th><th>تأخر</th><th>غياب</th><th>استئذان</th><th>ساعات الاستئذان</th><th>تأمين</th><th>اعتذار</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td data-l="المعلم"><b>${esc(r.p.full_name)}</b></td><td data-l="في الموعد" class="num">${arNum(r.onTime)}</td><td data-l="تأخر" class="num">${r.late ? `<b style="color:var(--late)">${arNum(r.late)}</b>` : '٠'}</td><td data-l="غياب" class="num">${r.absent ? `<b style="color:var(--bad)">${arNum(r.absent)}</b>` : '٠'}</td><td data-l="استئذان" class="num">${arNum(r.leaves)}</td><td data-l="ساعات الاستئذان" class="num">${arNum(r.leaveH)}</td><td data-l="تأمين" class="num">${arNum(r.cover)}</td><td data-l="اعتذار" class="num">${arNum(r.declined)}</td></tr>`).join('')}
    </tbody></table></div></section>
    <p class="print-only small">أُعدّ من نظام مدرسة سماهيج · تصميم وبرمجة حمزة محمد بشير نظير</p></div>`;
}
LIVE['rep-month'] = el => { if (el.value) { S.month = el.value; refresh(); } };
ACT.print = () => window.print();
ACT.csv = () => {
  const head = ['المعلم', 'في الموعد', 'تأخر', 'غياب', 'استئذان', 'ساعات الاستئذان', 'تأمين', 'اعتذار'];
  const q = v => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [head, ...S.report.map(r => [r.p.full_name, r.onTime, r.late, r.absent, r.leaves, r.leaveH, r.cover, r.declined])].map(r => r.map(q).join(','));
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `تقرير-${S.month}.csv`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

/* ============================== رمز البوابة ============================== */
const checkinUrl = code => `${location.origin}${location.pathname}#checkin-${code}`;
function qrSvg(text) {
  if (!window.qrcode) return '<p class="err">تعذر تحميل مولّد الرمز. اكتب الرمز يدويًا.</p>';
  const q = window.qrcode(0, 'M'); q.addData(text); q.make();
  return q.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
}
async function vGate() {
  const code = await store.gateCode();
  const qr = qrSvg(checkinUrl(code));
  return `<div class="wrap">
    <section class="card no-print" style="margin-bottom:16px;border-color:var(--ok)"><h2>الطريقة الأقوى: شاشة عند البوابة ${badge('b-ok', 'موصى بها')}</h2>
      <p>ضع جهازًا لوحيًا أو جوالًا قديمًا عند البوابة وافتح عليه شاشة البوابة. يتغير الرمز كل دقيقة، فلا تنفع صورة الرمز لمن يحاول تسجيل حضوره من البيت.</p>
      <div class="row"><a class="btn primary" href="#kiosk">افتح شاشة البوابة</a><span class="small muted">${S.settings.gate_live_only ? 'مفعّل: لا يُقبل إلا رمز الشاشة.' : 'لقبول رمز الشاشة فقط، فعّل الخيار من الإعدادات.'}</span></div>
    </section>
    <div class="head no-print"><div><h2>الرمز المطبوع</h2><p>بديل بسيط: اطبع هذا الرمز وعلّقه عند البوابة. يمسحه المعلم بكاميرا جواله فيُسجَّل وصوله.</p></div>
      <div class="row"><button class="btn" data-act="print">طباعة</button><button class="btn" data-act="gate-rotate">تغيير الرمز</button></div></div>
    <section class="card"><div class="gate">
      <div class="qr">${qr}</div>
      <div style="text-align:center"><h2 style="justify-content:center">سجّل وصولك</h2><p>امسح الرمز بكاميرا الجوال</p><p class="muted small">أو اكتب هذا الرمز في الصفحة الرئيسية:</p><div class="code">${esc(code)}</div>
      <p class="muted small" style="margin-top:12px">${esc(S.settings.school_name)}</p></div>
    </div></section>
    <p class="hint no-print">${S.settings.require_gate_code ? 'إلزام رمز البوابة مفعّل: لا يُقبل تسجيل وصول بدون هذا الرمز.' : 'إلزام رمز البوابة غير مفعّل الآن، فيستطيع المعلم تسجيل وصوله بدون الرمز. فعّله من الإعدادات بعد تعليق الرمز.'} إذا تسرّب الرمز، اضغط "تغيير الرمز" واطبع الجديد.</p>
  </div>`;
}
/* شاشة البوابة: رمز يتغير كل دقيقة، تُعرض على جهاز عند البوابة */
async function vKiosk() {
  document.body.classList.add('kiosk');
  const paint = async () => {
    const box = $('#kiosk'); if (!box) return;
    try {
      const { code, expires_at } = await store.liveGateCode();
      S.kioskExp = new Date(expires_at).getTime();
      $('#kiosk-qr').innerHTML = qrSvg(checkinUrl(code));
      $('#kiosk-code').textContent = code;
      $('#kiosk-err').textContent = '';
    } catch (e) { $('#kiosk-err').textContent = U.errText(e); S.kioskExp = Date.now() + 10000; }
  };
  S.after = () => {
    paint();
    S.kioskTimer = setInterval(() => {
      const left = Math.max(0, Math.ceil((S.kioskExp - Date.now()) / 1000));
      const el = $('#kiosk-left'); if (el) el.textContent = `يتغير الرمز بعد ${arNum(left)} ثانية`;
      if (Date.now() >= S.kioskExp) { S.kioskExp = Date.now() + 5000; paint(); }
    }, 1000);
  };
  return `<div id="kiosk" class="kiosk-box">
    <div class="kiosk-head"><img src="assets/img/logo-mark.png" alt="" width="64" height="64"><div><b>${esc(S.settings.school_name)}</b><span>سجّل وصولك: امسح الرمز بكاميرا جوالك</span></div></div>
    <div class="qr kiosk-qr" id="kiosk-qr"></div>
    <div class="code" id="kiosk-code">······</div>
    <p class="muted" id="kiosk-left"></p><p class="err" id="kiosk-err"></p>
    <div class="clock" data-clock></div>
    <a class="btn ghost sm kiosk-exit" href="#gate">خروج من شاشة البوابة</a>
  </div>`;
}

ACT['gate-rotate'] = async () => { const r = await ask({ title: 'تغيير رمز البوابة؟', html: '<p>الرمز المطبوع حاليًا سيتوقف عن العمل، وتحتاج طباعة الجديد.</p>', ok: 'تغيير' }); if (!r) return; await store.rotateGate(); toast('تم تغيير الرمز'); refresh(); };

/* ============================== الإعدادات ============================== */
async function vSettings() {
  const s = S.settings = await store.settings();
  return `<div class="wrap"><div class="head"><div><h1>الإعدادات</h1><p>لمدير النظام فقط</p></div></div>
    <form data-form="settings" class="grid g2">
      <section class="card"><h2>الحضور والتأمين</h2><div class="fields">
        <div><label for="st-o">بداية التسجيل</label><input id="st-o" type="time" name="checkin_opens" value="${esc(s.checkin_opens)}" required></div>
        <div><label for="st-d">آخر موعد للوصول</label><input id="st-d" type="time" name="checkin_deadline" value="${esc(s.checkin_deadline)}" required><p class="hint">بعده يُسجَّل المعلم متأخرًا</p></div>
        <div><label for="st-t">بداية الفصل الدراسي</label><input id="st-t" type="date" name="term_start" value="${esc(s.term_start)}" required><p class="hint">تُحسب العدالة منه</p></div>
        <div><label for="st-m">أقصى تأمين للمعلم في اليوم</label><input id="st-m" type="number" name="max_cover_per_day" min="1" max="7" value="${esc(s.max_cover_per_day)}" required></div>
        <label class="check full"><input type="checkbox" name="require_gate_code" ${s.require_gate_code ? 'checked' : ''}> إلزام رمز البوابة عند تسجيل الوصول</label>
        <label class="check full"><input type="checkbox" name="gate_live_only" ${s.gate_live_only ? 'checked' : ''}> قبول رمز شاشة البوابة المتغير فقط (لا يُقبل الرمز المطبوع)</label>
      </div></section>
      <section class="card"><h2>أوقات الحصص</h2><div class="scroll"><table><thead><tr><th>الحصة</th><th>من</th><th>إلى</th></tr></thead><tbody>
        ${s.periods.map(p => `<tr><td>${arNum(p.n)}</td><td><input type="time" name="pf${p.n}" value="${esc(p.from)}" required aria-label="بداية الحصة ${p.n}"></td><td><input type="time" name="pt${p.n}" value="${esc(p.to)}" required aria-label="نهاية الحصة ${p.n}"></td></tr>`).join('')}
      </tbody></table></div></section>
      <div class="full"><button class="btn primary" type="submit">حفظ الإعدادات</button><p class="err"></p></div>
    </form>
    ${store.mode === 'demo' ? `<section class="card" style="margin-top:16px"><h2>النسخة التجريبية</h2><p class="muted">إعادة البيانات التجريبية كما كانت.</p><button class="btn danger" data-act="demo-reset">إعادة ضبط البيانات التجريبية</button></section>` : ''}
  </div>`;
}
FORM.settings = async (f, d) => {
  const periods = S.settings.periods.map(p => ({ n: p.n, from: d['pf' + p.n], to: d['pt' + p.n] }));
  for (let i = 0; i < periods.length; i++) {
    if (U.toMin(periods[i].to) <= U.toMin(periods[i].from)) throw new Error(`الحصة ${periods[i].n}: النهاية قبل البداية`);
    if (i && U.toMin(periods[i].from) < U.toMin(periods[i - 1].to)) throw new Error(`الحصة ${periods[i].n} تبدأ قبل نهاية التي قبلها`);
  }
  await store.saveSettings({ checkin_opens: d.checkin_opens, checkin_deadline: d.checkin_deadline, term_start: d.term_start,
    max_cover_per_day: +d.max_cover_per_day, require_gate_code: !!d.require_gate_code, gate_live_only: !!d.gate_live_only, periods });
  S.settings = await store.settings(); toast('حُفظت الإعدادات');
};
ACT['demo-reset'] = async () => { const r = await ask({ title: 'إعادة ضبط البيانات التجريبية؟', ok: 'إعادة الضبط' }); if (!r) return; store.reset(); location.hash = ''; location.reload(); };

/* ============================== حسابي ============================== */
async function vAccount() {
  S.pushHtml = await pushControls(true);
  return `<div class="wrap"><div class="head"><div><h1>حسابي</h1><p dir="ltr" style="text-align:end">@${esc(S.me.username)}</p></div><button class="btn" data-act="logout">تسجيل الخروج</button></div>
    <div class="grid g2">
      <section class="card"><h2>بياناتي</h2><form data-form="profile"><div class="stack-y">
        <div><label for="ac-n">الاسم الكامل</label><input id="ac-n" name="full_name" value="${esc(S.me.full_name)}" required minlength="3" maxlength="80"></div>
        <div><label for="ac-s">المادة</label><input id="ac-s" name="subject" list="subjects" autocomplete="off" value="${esc(S.me.subject || '')}">${U.subjectList()}</div>
        <button class="btn primary" type="submit">حفظ</button><p class="err"></p></div></form></section>
      <section class="card"><h2>التنبيهات</h2><div id="push-box">${S.pushHtml || ''}</div></section>
      <section class="card"><h2>تغيير كلمة المرور</h2><form data-form="password"><div class="stack-y">
        <div><label for="ac-p">كلمة المرور الجديدة</label><input id="ac-p" type="password" name="pw" required minlength="8" autocomplete="new-password" dir="ltr"></div>
        <div><label for="ac-p2">تأكيدها</label><input id="ac-p2" type="password" name="pw2" required minlength="8" autocomplete="new-password" dir="ltr"></div>
        <button class="btn primary" type="submit">تغيير</button><p class="err"></p></div></form></section>
    </div></div>`;
}
FORM.profile = async (f, d) => { S.me = { ...S.me, ...(await store.updateProfile(S.me.id, { full_name: d.full_name.trim(), subject: d.subject.trim() })) }; whoBox(); toast('حُفظت بياناتك'); };
FORM.password = async (f, d) => { if (d.pw !== d.pw2) throw new Error('كلمتا المرور غير متطابقتين'); await store.changePassword(d.pw); f.reset(); toast('تم تغيير كلمة المرور'); };

/* ============================== سجلي الشهري ============================== */
async function vRecord() {
  const t = today(); S.recMonth = S.recMonth || t.slice(0, 7);
  const { from, to } = U.monthRange(S.recMonth), s = S.settings, me = S.me.id;
  const [att, abs, lv, cov] = await Promise.all([store.attendance({ from, to }), store.absences({ from, to }), store.leaves({ from, to }), store.coverage({ from, to })]);
  const days = []; for (let d = from; d <= to && d <= t; d = U.addDays(d, 1)) if (U.isSchoolDay(d)) days.push(d);
  const a = att.filter(x => x.teacher_id === me);
  const absDays = new Set(a.filter(x => x.status === 'absent').map(x => x.day));
  abs.filter(x => x.teacher_id === me).forEach(x => days.forEach(d => { if (d >= x.from_day && d <= x.to_day) absDays.add(d); }));
  const late = a.filter(x => x.status === 'late');
  const lateMin = late.reduce((n, x) => n + Math.max(0, U.toMin(U.bhParts(new Date(x.checked_in_at)).time) - U.toMin(s.checkin_deadline)), 0);
  const l = lv.filter(x => x.teacher_id === me && x.status === 'approved');
  const c = cov.filter(x => x.covering_teacher_id === me && x.status !== 'declined');
  const monthName = new Intl.DateTimeFormat('ar-BH', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(from + 'T12:00:00Z'));
  const cell = (n, label, cls = '') => `<div class="stat ${cls}"><b>${arNum(n)}</b><span>${label}</span></div>`;
  return `<div class="wrap narrow">
    <div class="head"><div><h1>سجلي · ${esc(monthName)}</h1><p>${U.plural(days.length, 'يوم دوام واحد', 'يوما دوام', 'أيام دوام', 'يوم دوام')} حتى الآن</p></div>
      <input type="month" value="${S.recMonth}" data-live="rec-month" aria-label="الشهر" style="width:auto"></div>
    <div class="stats">
      ${cell(a.filter(x => x.status === 'present').length, 'في الموعد', 'ok')}
      ${cell(late.length, `تأخر${lateMin ? ` (${arNum(lateMin)} دقيقة)` : ''}`, late.length ? 'late' : '')}
      ${cell(absDays.size, 'غياب', absDays.size ? 'bad' : '')}
      ${cell(Math.round(l.reduce((n, x) => n + U.minutesBetween(x.from_time, x.to_time), 0) / 6) / 10, 'ساعات استئذان')}
      ${cell(c.length, 'حصص أمّنتها', 'info')}
    </div>
    ${late.length ? `<section class="card"><h2>أيام التأخير</h2><ul class="items small">${late.map(x => `<li><div class="top-line"><b>${esc(fmtDayShort(x.day))}</b><span>${esc(fmtTime(U.bhParts(new Date(x.checked_in_at)).time))}</span></div>${x.note ? `<div class="muted">${esc(x.note)}</div>` : ''}</li>`).join('')}</ul></section>` : ''}
    <p class="small muted">هذا سجلك أنت فقط، ولا يراه زملاؤك.</p>
  </div>`;
}
LIVE['rec-month'] = el => { if (el.value) { S.recMonth = el.value; refresh(); } };

/* ============================== التنبيهات ============================== */
function lsGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch { } }
async function pushControls(full) {
  if (store.mode === 'demo') return full ? '<p class="muted">تعمل في الموقع الحقيقي فقط.</p>' : '';
  const st = await pushState().catch(() => 'unsupported');
  const what = isMgr() ? 'طلبات الاستئذان والتأمين' : 'التأمين وقرار الاستئذان';
  if (st === 'on') return full ? `<p>${badge('b-ok', 'مفعّلة')} يصلك ${what} على هذا الجهاز.</p><div class="row"><button class="btn sm" data-act="push-test">تنبيه تجريبي</button><button class="btn sm ghost" data-act="push-off">إيقاف</button></div>` : '';
  if (st === 'ios-install') return `<p>لتصلك التنبيهات على الآيفون: اضغط زر <b>المشاركة</b> ثم <b>إضافة إلى الشاشة الرئيسية</b>، وافتح الموقع من أيقونته.</p>`;
  if (st === 'denied') return full ? '<p class="muted">التنبيهات ممنوعة في إعدادات المتصفح لهذا الموقع.</p>' : '';
  if (st === 'unsupported') return full ? '<p class="muted">هذا المتصفح لا يدعم التنبيهات.</p>' : '';
  return `<div class="row"><span>يصلك ${what} على جوالك</span><button class="btn primary sm" data-act="push-on">فعّل التنبيهات</button></div>`;
}
async function pushCard() {
  if (lsGet('push-hide') === S.me.id) return '';
  const html = await pushControls(false);
  return html ? `<section class="card push-card">${html}<button class="icon-btn push-x" data-act="push-hide" aria-label="إخفاء">✕</button></section>` : '';
}
ACT['push-on'] = async () => { await enablePush(store); toast('تم تفعيل التنبيهات'); refresh(); };
ACT['push-off'] = async () => { await disablePush(store); toast('أُوقفت التنبيهات على هذا الجهاز'); refresh(); };
ACT['push-test'] = async () => { const r = await store.testPush(); toast(r.sent ? 'أُرسل. سيصلك خلال ثوانٍ' : (r.error || 'لم يُرسل. أوقف التنبيهات وفعّلها من جديد'), !r.sent); };
ACT['push-hide'] = () => { lsSet('push-hide', S.me.id); refresh(); };

/* ============================== عن النظام ============================== */
function vAbout() {
  return `<div class="wrap"><article class="story">
    <h1>عن النظام وقصة بنائه</h1>
    <p class="muted">نظام مدرسة سماهيج الابتدائية الإعدادية للبنين · الإصدار ${VERSION}</p>
    <p>بعد أربعة أشهر كاملة من العمل في المدرسة، لاحظ <b>حمزة محمد بشير نظير</b> ثلاث مشكلات إدارية تتكرر كل يوم، فقرر أن يبني لها حلًا من الصفر بدل انتظار حل جاهز.</p>
    <h2>المشكلات الثلاث</h2>
    <ol>
      <li><b>غياب المعلمين يُكتشف متأخرًا.</b> الإدارة لا تعرف من الغائب إلا بعد مرور خمس دقائق من الحصة الأولى، والطلاب بلا معلم.</li>
      <li><b>تأمين الحصص يُرفض.</b> أغلب المعلمين يرفضون التأمين لأنهم يشعرون أن العبء لا يُوزّع بالتساوي.</li>
      <li><b>الاستئذان بلا نظام.</b> الطلبات شفهية، ولا سجل لها، ولا أحد يعرف أي الحصص ستبقى بلا معلم.</li>
    </ol>
    <h2>الحل</h2>
    <ul>
      <li>يسجل المعلم وصوله من جواله عند البوابة برمز QR، بتوقيت الخادم الذي لا يمكن تعديله، فتعرف الإدارة الغائب قبل الطابور.</li>
      <li>يرشّح النظام للتأمين المعلم المتفرغ الأقل تأمينًا منذ بداية الفصل، وعدد تأمينات كل معلم ظاهر للجميع في لوحة العدالة.</li>
      <li>يرسل المعلم طلب الاستئذان، ويوافق المدير المساعد أ. حسام بضغطة، وتنتقل حصص المستأذن إلى التأمين تلقائيًا.</li>
    </ul>
    <h2>مراحل البناء</h2>
    <ul class="timeline">
      <li><b>ديسمبر ٢٠٢٦: الفكرة.</b> رصد المشكلات بعد أربعة أشهر في المدرسة وتحديد ما يحتاجه المعلم والإدارة.</li>
      <li><b>التصميم.</b> هوية رسمية بألوان علم مملكة البحرين، وواجهة عربية بسيطة تعمل على الجوال أولًا.</li>
      <li><b>قاعدة البيانات.</b> جداول للحسابات والحضور والجداول والتأمين والاستئذان، مع صلاحيات تمنع أي معلم من رؤية ما لا يخصه.</li>
      <li><b>خوارزمية العدالة.</b> قواعد واضحة ومكتوبة لاختيار المؤمّن بدل الاختيار الشخصي.</li>
      <li><b>الإطلاق.</b> نشر النظام على الإنترنت ليدخل كل معلم باسمه وكلمة مروره.</li>
    </ul>
    <h2>التقنية</h2>
    <p>واجهة HTML وCSS وJavaScript مكتوبة من الصفر بدون قوالب جاهزة، وقاعدة بيانات PostgreSQL على Supabase مع صلاحيات على مستوى الصفوف (Row Level Security). الكود المصدري محفوظ في GitHub بتاريخ كل تعديل منذ السطر الأول.</p>
    <div class="sig"><p><b>فكرة وتصميم وبرمجة: حمزة محمد بشير نظير</b><br><span class="muted">Hamza Mohammed Basheer Nazeer · مملكة البحرين · ٢٠٢٦</span></p>
    <p class="small muted">مرخّص برخصة MIT © 2026 حمزة محمد بشير نظير. الاسم وحقوق التأليف تبقى مع أي نسخة أو تعديل.</p></div>
    ${S.me ? '' : '<p><a class="btn primary" href="#">الدخول إلى النظام</a></p>'}
  </article></div>`;
}

/* ============================== التشغيل ============================== */
async function boot() {
  try { store = (cfg.supabaseUrl && cfg.supabaseAnonKey) ? createSupabaseStore(cfg) : createDemoStore(); }
  catch (e) { main().innerHTML = `<div class="wrap"><div class="card">${empty('تعذر الاتصال بقاعدة البيانات', U.errText(e))}</div></div>`; return; }
  $('#ver').textContent = 'رقم الإصدار: ' + VERSION;
  if (store.mode === 'demo') {
    const bar = $('#demo-bar'), c = store.clock();
    bar.hidden = false;
    bar.textContent = 'نسخة تجريبية: الأسماء أمثلة، والبيانات محفوظة في هذا المتصفح فقط.' + (c.simulated ? ` الوقت المفترض: ${fmtDay(U.bhParts(c.date).day)} ${fmtTime(U.bhParts(c.date).time)}.` : '');
  }
  try {
    S.me = await store.session();
    if (S.me?.status === 'active') { S.settings = await store.settings(); setProfiles(await store.profiles()); }
  } catch (e) { console.error(e); S.me = null; }
  window.addEventListener('hashchange', () => render());
  // الرجوع للتطبيق بعد غياب دقيقة أو أكثر: تحديث صفحتي/اليوم بهدوء حتى لا تبقى بيانات قديمة
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 60000 && S.me?.status === 'active' && ['home', 'today'].includes(route() || (isMgr() ? 'today' : 'home'))) refresh();
  });
  registerSW(go);
  setInterval(tick, 1000);
  render();
}
console.info('%cنظام مدرسة سماهيج%c\nفكرة وتصميم وبرمجة: حمزة محمد بشير نظير · github.com/hamzaalothman2003-a11y', 'font-size:16px;font-weight:bold;color:#c8102e', '');
boot();
