/*!
 * نظام مدرسة سماهيج — طبقة البيانات (Supabase)
 * المؤلف: حمزة محمد بشير نظير (Hamza Mohammed Basheer Nazeer) · GitHub: hamzaalothman2003-a11y
 * MIT © 2026 حمزة محمد بشير نظير
 *
 * كل الصلاحيات الحقيقية تُفرض في قاعدة البيانات (supabase/schema.sql).
 * الواجهة تخفي ما لا يخص المستخدم، لكن الأمان لا يعتمد عليها.
 */

export function createSupabaseStore(cfg) {
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true }
  });
  const email = u => `${u.trim().toLowerCase()}@${cfg.emailDomain}`;
  const ok = ({ data, error }) => { if (error) throw error; return data; };
  const range = (q, col, f) => { if (f?.from) q = q.gte(col, f.from); if (f?.to) q = q.lte(col, f.to); return q; };
  const t = s => s ? s.slice(0, 5) : s;
  const COV_COLS = 'id,day,period,class_name,subject,absent_teacher_id,covering_teacher_id,status,reason,plan,assigned_by,created_at,responded_at';

  return {
    mode: 'live',
    now: () => new Date(),

    async session() {
      const { data } = await sb.auth.getSession();
      if (!data.session) return null;
      const p = ok(await sb.from('profiles').select('*').eq('id', data.session.user.id).maybeSingle());
      return p;
    },
    async signIn(username, password) {
      ok(await sb.auth.signInWithPassword({ email: email(username), password }));
      return this.session();
    },
    async signUp({ full_name, username, subject, password }) {
      ok(await sb.auth.signUp({ email: email(username), password, options: { data: { full_name, username: username.toLowerCase(), subject } } }));
      return this.session();
    },
    async signOut() { await sb.auth.signOut(); },
    async changePassword(password) { ok(await sb.auth.updateUser({ password })); },

    profiles: async () => ok(await sb.from('profiles').select('*').order('full_name')),
    updateProfile: async (id, patch) => ok(await sb.from('profiles').update(patch).eq('id', id).select().single()),
    setPassword: async (id, password) => ok(await sb.rpc('admin_set_password', { p_user: id, p_password: password })),
    deleteProfile: async id => ok(await sb.from('profiles').delete().eq('id', id)),

    async settings() {
      const s = ok(await sb.from('settings').select('*').eq('id', 1).single());
      return { ...s, checkin_opens: t(s.checkin_opens), checkin_deadline: t(s.checkin_deadline) };
    },
    saveSettings: async patch => ok(await sb.from('settings').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', 1)),

    checkIn: async code => ok(await sb.rpc('check_in', { p_code: code || null })),
    attendance: async f => ok(await range(sb.from('attendance').select('*'), 'day', f)),
    setAttendance: async (teacher_id, day, status, note = '') => {
      const me = (await sb.auth.getUser()).data.user?.id;
      return ok(await sb.from('attendance').upsert({ teacher_id, day, status, note, recorded_by: me,
        checked_in_at: status === 'absent' ? null : new Date().toISOString() }, { onConflict: 'teacher_id,day' }));
    },
    clearAttendance: async id => ok(await sb.from('attendance').delete().eq('id', id)),

    async absences(f) {
      let q = sb.from('absences').select('*');
      if (f?.to) q = q.lte('from_day', f.to);
      if (f?.from) q = q.gte('to_day', f.from);
      return ok(await q.order('from_day', { ascending: false }));
    },
    addAbsence: async row => ok(await sb.from('absences').insert(row)),
    deleteAbsence: async id => ok(await sb.from('absences').delete().eq('id', id)),

    timetable: async () => ok(await sb.from('timetable').select('*')),
    async setCell(row) {
      return ok(await sb.from('timetable').upsert(row, { onConflict: 'teacher_id,weekday,period' }));
    },
    deleteCell: async (teacher_id, weekday, period) =>
      ok(await sb.from('timetable').delete().match({ teacher_id, weekday, period })),
    async replaceTimetable(teacherIds, rows) {
      if (teacherIds.length) ok(await sb.from('timetable').delete().in('teacher_id', teacherIds));
      for (let i = 0; i < rows.length; i += 500) ok(await sb.from('timetable').insert(rows.slice(i, i + 500)));
    },

    // سبب الاعتذار لا يُقرأ مباشرة؛ الإدارة تأخذه من coverage_reasons
    async coverage(f) {
      const rows = ok(await range(sb.from('coverage').select(COV_COLS), 'day', f).order('day', { ascending: false }));
      const { data: rs } = await sb.rpc('coverage_reasons', { p_from: f?.from || null });
      const m = new Map((rs || []).map(r => [r.id, r.decline_reason]));
      return rows.map(r => ({ ...r, decline_reason: m.get(r.id) || '' }));
    },
    async assign(rows) {
      const me = (await sb.auth.getUser()).data.user?.id;
      return ok(await sb.from('coverage').insert(rows.map(r => ({ ...r, assigned_by: me }))));
    },
    deleteCoverage: async id => ok(await sb.from('coverage').delete().eq('id', id)),
    respondCoverage: async (id, accept, reason) => ok(await sb.rpc('respond_coverage', { p_id: id, p_accept: accept, p_reason: reason || '' })),

    async leaves(f) {
      const rows = ok(await range(sb.from('leave_requests').select('*'), 'day', f).order('created_at', { ascending: false }));
      return rows.map(r => ({ ...r, from_time: t(r.from_time), to_time: t(r.to_time) }));
    },
    requestLeave: async row => ok(await sb.from('leave_requests').insert(row)),
    cancelLeave: async id => ok(await sb.from('leave_requests').delete().eq('id', id)),
    async decideLeave(id, approve, note) {
      const me = (await sb.auth.getUser()).data.user?.id;
      // فقط الطلب المعلّق: لا يُقلب قرار سابق (مدير آخر حسمه، أو صفحة قديمة مفتوحة)
      const rows = ok(await sb.from('leave_requests').update({
        status: approve ? 'approved' : 'rejected', decision_note: note || '',
        decided_by: me, decided_at: new Date().toISOString()
      }).eq('id', id).eq('status', 'pending').select('id'));
      if (!rows?.length) throw new Error('هذا الطلب حُسم من قبل');
      return rows;
    },

    async pushKey() {
      const r = await fetch(`${cfg.supabaseUrl}/functions/v1/notify`);
      if (!r.ok) throw new Error('خدمة التنبيهات غير جاهزة بعد');
      return (await r.json()).publicKey;
    },
    setLateNote: async note => ok(await sb.rpc('set_late_note', { p_note: note })),
    notes: async () => ok(await sb.from('teacher_notes').select('*').order('created_at', { ascending: false }).limit(50)),
    addNote: async body => ok(await sb.from('teacher_notes').insert({ body })),
    resolveNote: async id => ok(await sb.from('teacher_notes').update({ done: true }).eq('id', id)),
    async testPush() {
      const { data } = await sb.auth.getSession();
      const r = await fetch(`${cfg.supabaseUrl}/functions/v1/notify`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` }, body: JSON.stringify({ type: 'test' }) });
      return r.json();
    },
    savePush: async (endpoint, p256dh, auth) => ok(await sb.rpc('save_push_subscription', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth })),
    removePush: async endpoint => ok(await sb.from('push_subscriptions').delete().eq('endpoint', endpoint)),

    gateCode: async () => ok(await sb.rpc('get_gate_code')),
    liveGateCode: async () => ok(await sb.rpc('get_live_gate_code')),
    rotateGate: async () => ok(await sb.rpc('rotate_gate_code'))
  };
}
