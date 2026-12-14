-- اختبار الصلاحيات (RLS) ومنطق الدوال. يُشغَّل بعد stub.sql و schema.sql
-- المؤلف: حمزة محمد بشير نظير · MIT © 2026
\set ON_ERROR_STOP on
set client_min_messages = warning;

-- ثلاثة حسابات: الأول يصبح مدير النظام تلقائيًا
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-000000000001','hamza@samaheej.local','{"full_name":"حمزة محمد بشير نظير","username":"hamza","subject":"اللغة العربية"}'),
 ('00000000-0000-0000-0000-000000000002','ali@samaheej.local','{"full_name":"علي حسن","username":"ali","subject":"الرياضيات"}'),
 ('00000000-0000-0000-0000-000000000003','husam@samaheej.local','{"full_name":"أ. حسام","username":"husam"}');

do $$ begin
  assert (select role from profiles where username='hamza') = 'admin', 'first user must be admin';
  assert (select status from profiles where username='ali') = 'pending', 'later users pending';
end $$;

create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u, false); end $$;

-- معلم بانتظار التفعيل لا يرى شيئًا ولا يسجل حضورًا
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002');
do $$ begin
  assert (select count(*) from profiles) = 1, 'pending sees only self';
  begin perform check_in(null); raise exception 'pending check-in should fail';
  exception when others then if sqlerrm like '%should fail%' then raise; end if; end;
end $$;
-- لا يستطيع ترقية نفسه
update profiles set role='admin', status='active' where id = auth.uid();
reset role;
do $$ begin assert (select role from profiles where username='ali') = 'teacher', 'self-escalation blocked'; end $$;

-- مدير النظام يفعّل الحسابات ويعيّن حسام مديرًا مساعدًا
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001');
update profiles set status='active' where username in ('ali','husam');
update profiles set role='deputy' where username='husam';
insert into timetable (teacher_id, weekday, period, class_name, subject)
  values ('00000000-0000-0000-0000-000000000002', 0, 1, '6ب3', 'الرياضيات');
reset role;
do $$ begin assert (select role from profiles where username='husam') = 'deputy', 'admin can set role'; end $$;

-- المعلم: يرى زملاءه، لا يقرأ رمز البوابة، لا يكتب التأمين، يطلب استئذانًا
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002');
do $$ begin
  assert (select count(*) from profiles) = 3, 'active teacher sees colleagues';
  assert (select count(*) from gate) = 0, 'gate table hidden';
  begin perform get_gate_code(); raise exception 'teacher read gate code';
  exception when others then if sqlerrm like '%teacher read%' then raise; end if; end;
end $$;
insert into leave_requests (teacher_id, day, from_time, to_time, reason)
  values (auth.uid(), current_date, '11:45', '13:15', 'موعد طبي');
do $$ begin
  begin
    insert into coverage (day, period, absent_teacher_id, covering_teacher_id)
      values (current_date, 1, '00000000-0000-0000-0000-000000000001', auth.uid());
    raise exception 'teacher wrote coverage';
  exception when insufficient_privilege or check_violation then null;
           when others then if sqlerrm like '%teacher wrote%' then raise; end if; end;
  begin
    insert into leave_requests (teacher_id, day, from_time, to_time, reason, status)
      values (auth.uid(), current_date, '07:15', '08:00', 'محاولة', 'approved');
    raise exception 'teacher self-approved';
  exception when insufficient_privilege or check_violation then null;
           when others then if sqlerrm like '%self-approved%' then raise; end if; end;
end $$;
reset role;

-- المدير المساعد: يرى الطلب، يوافق، يكلّف بالتأمين
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000003');
do $$ begin assert (select count(*) from leave_requests) = 1, 'deputy sees leave'; end $$;
update leave_requests set status='approved', decided_by=auth.uid(), decided_at=now();
insert into coverage (day, period, class_name, absent_teacher_id, covering_teacher_id, reason)
  values (current_date, 6, '6ب3', '00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'استئذان');
select length(get_gate_code()) as gate_len;
reset role;

-- المكلَّف يعتذر بسبب، ولا يستطيع الرد على تكليف غيره
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002');
do $$ begin
  begin perform respond_coverage((select id from coverage limit 1), true); raise exception 'responded to other';
  exception when others then if sqlerrm like '%responded to other%' then raise; end if; end;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001');
do $$ begin
  begin perform respond_coverage((select id from coverage limit 1), false, ''); raise exception 'empty reason accepted';
  exception when others then if sqlerrm like '%empty reason%' then raise; end if; end;
end $$;
select status from respond_coverage((select id from coverage limit 1), false, 'عندي اختبار');
reset role;
do $$ begin assert (select status from coverage limit 1) = 'declined', 'decline recorded'; end $$;

-- كلمة مرور جديدة من الإدارة
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000003');
select admin_set_password('00000000-0000-0000-0000-000000000002', 'newpass123');
reset role;
do $$ begin assert (select encrypted_password is not null from auth.users where email='ali@samaheej.local'), 'password set'; end $$;

-- شاشة البوابة: المعلم لا يقرأ الرمز المتغير، والمدير المساعد يقرؤه
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002');
do $$ begin
  begin perform get_live_gate_code(); raise exception 'teacher read live code';
  exception when others then if sqlerrm like '%teacher read%' then raise; end if; end;
  begin perform gate_window_code('x', 1); raise exception 'teacher derived code';
  exception when insufficient_privilege then null; end;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-000000000003');
do $$ begin assert length(get_live_gate_code()->>'code') = 6, 'deputy reads live code'; end $$;
reset role;

-- تنبيهات الجوال: كل مستخدم يرى اشتراكاته فقط، والمفاتيح للخادم فقط
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002');
select save_push_subscription('https://push.example/ali', 'k1', 'a1');
do $$ begin
  assert (select count(*) from push_subscriptions) = 1, 'teacher sees own subscription';
  begin perform * from push_vapid; raise exception 'vapid readable';
  exception when insufficient_privilege then null; end;
  begin insert into push_subscriptions values ('https://x', auth.uid(), 'a', 'b'); raise exception 'direct insert allowed';
  exception when insufficient_privilege then null; end;
  begin perform save_push_subscription('http://insecure', 'a', 'b'); raise exception 'insecure endpoint accepted';
  exception when others then if sqlerrm like '%accepted%' then raise; end if; end;
end $$;
-- نفس الجهاز يسجّل عليه حسام: الاشتراك ينتقل له، وعلي لا يراه
select pg_temp.as_user('00000000-0000-0000-0000-000000000003');
select save_push_subscription('https://push.example/ali', 'k2', 'a2');
select pg_temp.as_user('00000000-0000-0000-0000-000000000002');
do $$ begin assert (select count(*) from push_subscriptions) = 0, 'shared device moved to last user'; end $$;
reset role;
-- رابط الإرسال مضبوط والإضافة غير متوفرة هنا: الحفظ لا يتعطل
update settings set notify_url = 'https://example.invalid/notify';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002');
insert into leave_requests (teacher_id, day, from_time, to_time, reason)
  values (auth.uid(), current_date + 1, '11:45', '13:15', 'اختبار التنبيه');
reset role;
update settings set notify_url = null;

-- سبب التأخير: المعلم يكتبه لتأخيره اليوم فقط، ولا يغيّر سببًا مكتوبًا
insert into attendance (teacher_id, day, status, checked_in_at)
  values ('00000000-0000-0000-0000-000000000002', bh_today(), 'late', now());
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002');
do $$ begin
  begin perform set_late_note('x'); raise exception 'short note accepted';
  exception when others then if sqlerrm like '%accepted%' then raise; end if; end;
end $$;
select set_late_note('زحمة طريق');
do $$ begin
  assert (select note from attendance where teacher_id = auth.uid() and day = bh_today()) = 'زحمة طريق', 'late note saved';
  begin perform set_late_note('سبب آخر'); raise exception 'note overwritten';
  exception when others then if sqlerrm like '%overwritten%' then raise; end if; end;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-000000000003');
do $$ begin
  begin perform set_late_note('زحمة طريق'); raise exception 'note without late record';
  exception when others then if sqlerrm like '%without late%' then raise; end if; end;
end $$;
reset role;

-- ملاحظات المعلمين: المعلم يرسل ويرى ملاحظاته فقط، والإدارة تغلقها
insert into teacher_notes (teacher_id, body) values ('00000000-0000-0000-0000-000000000001', 'ملاحظة معلم آخر');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002');
insert into teacher_notes (body) values ('جدولي فيه غلط: الحصة 3 يوم الأحد');
do $$ begin
  assert (select count(*) from teacher_notes) = 1, 'teacher sees only own note';
  assert (select teacher_id from teacher_notes) = auth.uid(), 'note owner defaults to self';
  begin insert into teacher_notes (teacher_id, body) values ('00000000-0000-0000-0000-000000000001', 'باسم غيري'); raise exception 'note as other';
  exception when insufficient_privilege or check_violation then null; end;
  update teacher_notes set done = true;
  assert not (select done from teacher_notes), 'teacher closed own note';
  begin update teacher_notes set body = 'تعديل'; raise exception 'body editable';
  exception when insufficient_privilege then null; end;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-000000000003');
do $$ begin assert (select count(*) from teacher_notes) = 2, 'deputy sees all notes'; end $$;
update teacher_notes set done = true;
reset role;
do $$ begin assert (select bool_and(done) from teacher_notes), 'deputy closed notes'; end $$;

-- أسباب الاعتذار: لا تُقرأ مباشرة؛ الإدارة تقرؤها عبر الدالة، والمعلم يرى أسبابه هو فقط
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000003');
insert into coverage (day, period, class_name, absent_teacher_id, covering_teacher_id)
  values (current_date, 2, '6ب4', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002');
select pg_temp.as_user('00000000-0000-0000-0000-000000000002');
select status from respond_coverage((select max(id) from coverage), false, 'ظرف طارئ');
do $$ begin
  begin perform decline_reason from coverage; raise exception 'reason column readable';
  exception when insufficient_privilege then null; end;
  begin perform * from coverage; raise exception 'select star allowed';
  exception when insufficient_privilege then null; end;
  perform id, day, period, class_name, subject, absent_teacher_id, covering_teacher_id,
          status, reason, plan, assigned_by, created_at, responded_at from coverage;
  assert (select count(*) from coverage) = 2, 'teacher still sees all coverage rows';
  assert (select count(*) from coverage_reasons()) = 1, 'teacher sees only own reason';
  assert (select decline_reason from coverage_reasons()) = 'ظرف طارئ', 'own reason text';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-000000000003');
do $$ begin
  assert (select count(*) from coverage_reasons()) = 2, 'deputy reads all reasons';
  assert (select count(*) from coverage_reasons(current_date + 1)) = 0, 'reasons date filter';
end $$;
delete from coverage where id = (select max(id) from coverage);
do $$ begin assert (select count(*) from coverage) = 1, 'deputy deletes coverage'; end $$;
reset role;
set role anon;
do $$ begin
  begin perform coverage_reasons(); raise exception 'anon read reasons';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- حماية الحسابات (1.3.1): المدير المساعد لا يمس حساب مدير النظام، ولا يغيّر صلاحيته بنفسه،
-- ولا يعيّن كلمة مرور إداري آخر؛ اسم المستخدم ثابت؛ ومدير النظام الوحيد لا يُنزل نفسه
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-000000000004','zain@samaheej.local','{"full_name":"أ. أحمد زين","username":"ahmed.zain"}');
update profiles set status = 'active', role = 'principal' where username = 'ahmed.zain';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-000000000003');
do $$ begin
  begin update profiles set status = 'disabled' where username = 'hamza'; raise exception 'deputy disabled admin';
  exception when others then if sqlerrm like '%deputy disabled%' then raise; end if; end;
  begin update profiles set full_name = 'اسم آخر' where username = 'hamza'; raise exception 'deputy renamed admin';
  exception when others then if sqlerrm like '%deputy renamed%' then raise; end if; end;
  begin update profiles set role = 'principal' where id = auth.uid(); raise exception 'deputy promoted self';
  exception when others then if sqlerrm like '%promoted self%' then raise; end if; end;
  begin perform admin_set_password('00000000-0000-0000-0000-000000000004', 'takeover123'); raise exception 'deputy reset principal password';
  exception when others then if sqlerrm like '%reset principal%' then raise; end if; end;
  update profiles set username = 'renamed' where username = 'ali';
  update profiles set full_name = 'علي حسن محمد' where username = 'ali';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-000000000001');
do $$ begin
  begin update profiles set role = 'teacher' where id = auth.uid(); raise exception 'last admin demoted';
  exception when others then if sqlerrm like '%last admin%' then raise; end if; end;
  begin update profiles set status = 'disabled' where id = auth.uid(); raise exception 'last admin disabled';
  exception when others then if sqlerrm like '%last admin%' then raise; end if; end;
end $$;
select admin_set_password('00000000-0000-0000-0000-000000000004', 'newpass123');
update profiles set role = 'admin' where username = 'ahmed.zain';
update profiles set role = 'teacher' where id = auth.uid();
reset role;
do $$ begin
  assert (select role from profiles where username = 'hamza') = 'teacher', 'admin steps down when another admin exists';
  assert (select status from profiles where username = 'hamza') = 'active', 'admin not disabled by deputy';
  assert exists (select 1 from profiles where username = 'ali' and full_name = 'علي حسن محمد'), 'deputy edits teacher';
  assert not exists (select 1 from profiles where username = 'renamed'), 'username is fixed';
  assert (select role from profiles where username = 'husam') = 'deputy', 'deputy role unchanged';
end $$;

select 'ALL RLS TESTS PASSED' as result;
