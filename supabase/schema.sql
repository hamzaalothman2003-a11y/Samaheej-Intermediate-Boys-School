-- =====================================================================
--  نظام مدرسة سماهيج الابتدائية الإعدادية للبنين
--  Samaheej Primary-Intermediate School for Boys — Staff System
--
--  المؤلف / Author : حمزة محمد بشير نظير (Hamza Mohammed Basheer Nazeer)
--  GitHub          : hamzaalothman2003-a11y
--  الملف           : supabase/schema.sql — قاعدة البيانات والصلاحيات
--  الترخيص         : MIT © 2026 حمزة محمد بشير نظير
--
--  يُشغَّل هذا الملف مرة واحدة في Supabase → SQL Editor.
--  آمن لإعادة التشغيل (يستخدم if not exists / or replace).
-- =====================================================================

-- ---------- الأنواع ----------
do $$ begin
  create type user_role as enum ('teacher','deputy','principal','admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type account_status as enum ('pending','active','disabled');
exception when duplicate_object then null; end $$;

-- ---------- الحسابات ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null check (char_length(full_name) between 3 and 80),
  username    text not null unique check (username ~ '^[a-z0-9_.]{3,30}$'),
  subject     text default '',
  role        user_role not null default 'teacher',
  status      account_status not null default 'pending',
  created_at  timestamptz not null default now()
);

-- ---------- الإعدادات (صف واحد) ----------
create table if not exists public.settings (
  id                 int primary key default 1 check (id = 1),
  school_name        text not null default 'مدرسة سماهيج الابتدائية الإعدادية للبنين',
  checkin_opens      time not null default '05:30',
  checkin_deadline   time not null default '07:00',
  require_gate_code  boolean not null default false,
  term_start         date not null default '2026-09-01',
  max_cover_per_day  int not null default 2 check (max_cover_per_day between 1 and 7),
  periods            jsonb not null default '[
    {"n":1,"from":"07:15","to":"08:00"},
    {"n":2,"from":"08:00","to":"08:45"},
    {"n":3,"from":"08:45","to":"09:30"},
    {"n":4,"from":"10:00","to":"10:45"},
    {"n":5,"from":"10:45","to":"11:30"},
    {"n":6,"from":"11:45","to":"12:35"},
    {"n":7,"from":"12:35","to":"13:15"}]'::jsonb,
  updated_at         timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict do nothing;

-- رمز البوابة: لا يقرؤه إلا الإدارة، حتى لا يسجل أحد حضوره من بيته
create table if not exists public.gate (
  id          int primary key default 1 check (id = 1),
  code        text not null default upper(substr(md5(random()::text), 1, 6)),
  rotated_at  timestamptz not null default now()
);
insert into public.gate (id) values (1) on conflict do nothing;
-- سر شاشة البوابة: منه يُشتق رمز يتغير كل دقيقة، فلا تنفع صورة قديمة للرمز
alter table public.gate add column if not exists secret text not null default md5(random()::text || clock_timestamp()::text);
alter table public.settings add column if not exists gate_live_only boolean not null default false;

-- ---------- الحضور ----------
create table if not exists public.attendance (
  id             bigint generated always as identity primary key,
  teacher_id     uuid not null references public.profiles(id) on delete cascade,
  day            date not null,
  status         text not null check (status in ('present','late','absent')),
  checked_in_at  timestamptz,
  note           text default '',
  recorded_by    uuid references public.profiles(id),
  unique (teacher_id, day)
);

-- غياب مُبلّغ عنه مسبقًا (مرض، إجازة، مهمة رسمية)
create table if not exists public.absences (
  id          bigint generated always as identity primary key,
  teacher_id  uuid not null references public.profiles(id) on delete cascade,
  from_day    date not null,
  to_day      date not null,
  kind        text not null check (kind in ('sick','leave','official','other')),
  note        text default '',
  lesson_plan text default '',
  created_at  timestamptz not null default now(),
  check (to_day >= from_day)
);

-- ---------- الجدول المدرسي ----------
-- weekday: 0 الأحد … 4 الخميس ، period: 1 … 7
create table if not exists public.timetable (
  id          bigint generated always as identity primary key,
  teacher_id  uuid not null references public.profiles(id) on delete cascade,
  weekday     int not null check (weekday between 0 and 4),
  period      int not null check (period between 1 and 7),
  class_name  text not null default '',
  subject     text not null default '',
  unique (teacher_id, weekday, period)
);

-- ---------- تأمين الحصص ----------
create table if not exists public.coverage (
  id                  bigint generated always as identity primary key,
  day                 date not null,
  period              int not null check (period between 1 and 7),
  class_name          text not null default '',
  subject             text not null default '',
  absent_teacher_id   uuid not null references public.profiles(id) on delete cascade,
  covering_teacher_id uuid references public.profiles(id) on delete set null,
  status              text not null default 'assigned'
                      check (status in ('assigned','accepted','declined')),
  decline_reason      text default '',
  reason              text default '',
  plan                text default '',
  assigned_by         uuid references public.profiles(id),
  created_at          timestamptz not null default now(),
  responded_at        timestamptz
);
create index if not exists coverage_day_idx on public.coverage(day);
alter table public.coverage add column if not exists plan text default '';

-- حذف حساب (معلم انتقل مثلًا) لا يتعطل بسبب سجلات سجّلها هو: يبقى السجل ويُفرّغ اسم المسجِّل
alter table public.attendance     drop constraint if exists attendance_recorded_by_fkey;
alter table public.attendance     add  constraint attendance_recorded_by_fkey foreign key (recorded_by) references public.profiles(id) on delete set null;
alter table public.coverage       drop constraint if exists coverage_assigned_by_fkey;
alter table public.coverage       add  constraint coverage_assigned_by_fkey foreign key (assigned_by) references public.profiles(id) on delete set null;


-- ---------- الاستئذان ----------
create table if not exists public.leave_requests (
  id            bigint generated always as identity primary key,
  teacher_id    uuid not null references public.profiles(id) on delete cascade,
  day           date not null,
  from_time     time not null,
  to_time       time not null,
  reason        text not null check (char_length(reason) between 3 and 300),
  status        text not null default 'pending'
                check (status in ('pending','approved','rejected')),
  decided_by    uuid references public.profiles(id),
  decided_at    timestamptz,
  decision_note text default '',
  created_at    timestamptz not null default now(),
  check (to_time > from_time)
);
alter table public.leave_requests drop constraint if exists leave_requests_decided_by_fkey;
alter table public.leave_requests add  constraint leave_requests_decided_by_fkey foreign key (decided_by) references public.profiles(id) on delete set null;

-- =====================================================================
--  دوال مساعدة
-- =====================================================================
create or replace function public.bh_today() returns date
language sql stable as $$ select (now() at time zone 'Asia/Bahrain')::date $$;

create or replace function public.is_active() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'active')
$$;

create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles
                 where id = auth.uid() and status = 'active'
                   and role in ('deputy','principal','admin'))
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles
                 where id = auth.uid() and status = 'active' and role = 'admin')
$$;

-- إنشاء الملف الشخصي تلقائيًا عند التسجيل. أول حساب في النظام يصبح "مدير النظام".
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare first boolean;
begin
  select not exists (select 1 from profiles) into first;
  insert into profiles (id, full_name, username, subject, role, status)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'full_name', 'بدون اسم'),
          lower(coalesce(new.raw_user_meta_data->>'username', split_part(new.email,'@',1))),
          coalesce(new.raw_user_meta_data->>'subject', ''),
          case when first then 'admin'::user_role else 'teacher'::user_role end,
          case when first then 'active'::account_status else 'pending'::account_status end);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- المعلم يعدّل اسمه ومادته فقط؛ الدور والحالة للإدارة
-- اسم المستخدم لا يتغير لأحد (منه يُبنى بريد الدخول، فتغييره يمنع صاحبه من الدخول)
-- المدير المساعد ومدير المدرسة: لا يعدّلان حساب مدير النظام، ولا صلاحيتهما أو حالتهما بنفسيهما
-- مدير النظام الوحيد لا يُنزل نفسه أو يوقف حسابه، حتى لا يبقى النظام بلا مدير
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.id := old.id; new.username := old.username; new.created_at := old.created_at;
  if not is_manager() then
    new.role := old.role; new.status := old.status;
  elsif not is_admin() then
    if (new.role = 'admin' or old.role = 'admin') and new.role <> old.role then
      raise exception 'تغيير صلاحية مدير النظام لمدير النظام فقط';
    end if;
    if old.role = 'admin' and (new.status <> old.status or new.full_name <> old.full_name or new.subject is distinct from old.subject) then
      raise exception 'حساب مدير النظام يعدّله مدير النظام فقط';
    end if;
    if old.id = auth.uid() and (new.role <> old.role or new.status <> old.status) then
      raise exception 'لا يمكنك تغيير صلاحيتك أو حالة حسابك بنفسك';
    end if;
  end if;
  if old.role = 'admin' and old.status = 'active' and (new.role <> 'admin' or new.status <> 'active')
     and not exists (select 1 from profiles where role = 'admin' and status = 'active' and id <> old.id) then
    raise exception 'هذا هو مدير النظام الوحيد. عيّن مديرًا آخر للنظام أولًا';
  end if;
  return new;
end $$;

drop trigger if exists guard_profile on public.profiles;
create trigger guard_profile before update on public.profiles
  for each row execute function public.guard_profile();

-- رمز شاشة البوابة لنافذة زمنية مدتها دقيقة
create or replace function public.gate_window_code(p_secret text, p_window bigint) returns text
language sql immutable as $$ select upper(substr(md5(p_secret || ':' || p_window::text), 1, 6)) $$;

-- تسجيل الحضور: الوقت من الخادم (توقيت البحرين) ولا يمكن تزويره
create or replace function public.check_in(p_code text default null)
returns public.attendance
language plpgsql security definer set search_path = public as $$
declare s settings; g gate; now_bh timestamp; rec attendance;
begin
  if not is_active() then raise exception 'الحساب غير مفعّل'; end if;
  select * into s from settings where id = 1;
  select * into g from gate where id = 1;
  now_bh := now() at time zone 'Asia/Bahrain';
  if extract(dow from now_bh) not between 0 and 4 then
    raise exception 'لا يوجد دوام اليوم';
  end if;
  if now_bh::time < s.checkin_opens then
    raise exception 'التسجيل يبدأ الساعة %', to_char(s.checkin_opens, 'HH24:MI');
  end if;
  if s.require_gate_code and not (
       (not s.gate_live_only and upper(coalesce(p_code,'')) = g.code)
       or upper(coalesce(p_code,'')) in (gate_window_code(g.secret, floor(extract(epoch from now()) / 60)::bigint),
                                         gate_window_code(g.secret, floor(extract(epoch from now()) / 60)::bigint - 1))) then
    raise exception 'رمز البوابة غير صحيح. امسح الرمز عند بوابة المدرسة';
  end if;
  insert into attendance (teacher_id, day, status, checked_in_at, recorded_by)
  values (auth.uid(), now_bh::date,
          case when now_bh::time <= s.checkin_deadline then 'present' else 'late' end,
          now(), auth.uid())
  on conflict (teacher_id, day) do nothing
  returning * into rec;
  if rec.id is null then
    select * into rec from attendance where teacher_id = auth.uid() and day = now_bh::date;
  end if;
  return rec;
end $$;

-- رد المعلم على التأمين: قبول أو اعتذار مع سبب
create or replace function public.respond_coverage(p_id bigint, p_accept boolean, p_reason text default '')
returns public.coverage
language plpgsql security definer set search_path = public as $$
declare rec coverage;
begin
  if not p_accept and char_length(coalesce(p_reason,'')) < 3 then
    raise exception 'اكتب سبب الاعتذار';
  end if;
  update coverage
     set status = case when p_accept then 'accepted' else 'declined' end,
         decline_reason = case when p_accept then '' else p_reason end,
         responded_at = now()
   where id = p_id and covering_teacher_id = auth.uid() and status = 'assigned'
  returning * into rec;
  if rec.id is null then raise exception 'لا يمكن الرد على هذا التأمين'; end if;
  return rec;
end $$;

create or replace function public.get_gate_code() returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not is_manager() then raise exception 'للإدارة فقط'; end if;
  select code into c from gate where id = 1; return c;
end $$;

-- رمز الشاشة الحالي وموعد انتهائه (للإدارة فقط، تعرضه شاشة البوابة)
create or replace function public.get_live_gate_code() returns json
language plpgsql security definer set search_path = public as $$
declare g gate; w bigint;
begin
  if not is_manager() then raise exception 'للإدارة فقط'; end if;
  select * into g from gate where id = 1;
  w := floor(extract(epoch from now()) / 60)::bigint;
  return json_build_object('code', gate_window_code(g.secret, w), 'expires_at', to_timestamp((w + 1) * 60));
end $$;

create or replace function public.rotate_gate_code() returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not is_manager() then raise exception 'للإدارة فقط'; end if;
  update gate set code = upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6)),
                  secret = md5(random()::text || clock_timestamp()::text),
                  rotated_at = now() where id = 1 returning code into c;
  return c;
end $$;

-- تعيين كلمة مرور جديدة لمعلم نسي كلمة مروره (للإدارة)
create extension if not exists pgcrypto with schema extensions;
create or replace function public.admin_set_password(p_user uuid, p_password text) returns void
language plpgsql security definer set search_path = public, extensions, auth as $$
begin
  if not is_manager() then raise exception 'للإدارة فقط'; end if;
  if char_length(coalesce(p_password,'')) < 8 then raise exception 'كلمة المرور ٨ أحرف على الأقل'; end if;
  if exists (select 1 from profiles where id = p_user and role = 'admin') and not is_admin() then
    raise exception 'كلمة مرور مدير النظام يغيّرها بنفسه';
  end if;
  -- كلمة مرور أحد الإداريين يعيّنها مدير النظام فقط (حتى لا يدخل إداري بحساب إداري آخر)
  if exists (select 1 from profiles where id = p_user and role in ('deputy','principal') and id <> auth.uid()) and not is_admin() then
    raise exception 'كلمة مرور الإداريين يعيّنها مدير النظام';
  end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
                        updated_at = now()
   where id = p_user;
end $$;

-- =====================================================================
--  صلاحيات الصفوف (Row Level Security)
-- =====================================================================
alter table public.profiles       enable row level security;
alter table public.settings       enable row level security;
alter table public.gate           enable row level security;
alter table public.attendance     enable row level security;
alter table public.absences       enable row level security;
alter table public.timetable      enable row level security;
alter table public.coverage       enable row level security;
alter table public.leave_requests enable row level security;

-- إعادة إنشاء السياسات بأمان
do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- الحسابات: كل معلم مفعّل يرى أسماء زملائه (لعدالة التأمين)، ويرى حسابه دائمًا
create policy profiles_read on public.profiles for select
  using (id = auth.uid() or is_active());
create policy profiles_update_self on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_update_mgr on public.profiles for update
  using (is_manager()) with check (is_manager());
create policy profiles_delete_admin on public.profiles for delete using (is_admin());

-- الإعدادات: قراءة للجميع المفعّلين، تعديل لمدير النظام
create policy settings_read on public.settings for select using (is_active());
create policy settings_write on public.settings for update using (is_admin()) with check (is_admin());

-- البوابة: لا قراءة مباشرة لأحد (عبر الدوال فقط)

-- الحضور: المعلم يرى حضوره، والإدارة ترى الكل وتعدّل
create policy att_read on public.attendance for select
  using (teacher_id = auth.uid() or is_manager());
create policy att_mgr_ins on public.attendance for insert with check (is_manager());
create policy att_mgr_upd on public.attendance for update using (is_manager()) with check (is_manager());
create policy att_mgr_del on public.attendance for delete using (is_manager());

-- الغياب المسبق
create policy abs_read on public.absences for select
  using (teacher_id = auth.uid() or is_manager());
create policy abs_ins on public.absences for insert
  with check ((teacher_id = auth.uid() and is_active()) or is_manager());
create policy abs_del on public.absences for delete
  using ((teacher_id = auth.uid() and from_day > bh_today()) or is_manager());

-- الجدول: يقرؤه الجميع، تعدّله الإدارة
create policy tt_read on public.timetable for select using (is_active());
create policy tt_write on public.timetable for all using (is_manager()) with check (is_manager());

-- التأمين: شفاف للجميع، تكتبه الإدارة، والمعلم يرد عبر respond_coverage
create policy cov_read on public.coverage for select using (is_active());
create policy cov_write on public.coverage for all using (is_manager()) with check (is_manager());

-- الاستئذان
create policy lv_read on public.leave_requests for select
  using (teacher_id = auth.uid() or is_manager());
create policy lv_ins on public.leave_requests for insert
  with check (teacher_id = auth.uid() and is_active() and status = 'pending');
create policy lv_del on public.leave_requests for delete
  using (teacher_id = auth.uid() and status = 'pending');
create policy lv_decide on public.leave_requests for update
  using (is_manager()) with check (is_manager());

-- صلاحيات الجداول صريحة (لا نعتمد على المنح التلقائي في Supabase)؛ الحماية الفعلية بسياسات RLS أعلاه
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on function public.check_in(text)                      to authenticated;
grant execute on function public.respond_coverage(bigint,boolean,text) to authenticated;
grant execute on function public.get_gate_code()                      to authenticated;
grant execute on function public.rotate_gate_code()                   to authenticated;
grant execute on function public.get_live_gate_code()                 to authenticated;
revoke execute on function public.gate_window_code(text,bigint)       from public, anon, authenticated;
grant execute on function public.admin_set_password(uuid,text)        to authenticated;

-- =====================================================================
--  تنبيهات الجوال (Web Push)
--  التكليف بالتأمين ← المعلم المؤمّن · طلب استئذان ← الإدارة · قرار الاستئذان ← المعلم
--  الإرسال من دالة Supabase Edge Function اسمها notify (supabase/functions/notify)
-- =====================================================================
do $$ begin create extension if not exists pg_net with schema extensions;
exception when others then raise notice 'pg_net غير متوفر هنا؛ التنبيهات معطلة'; end $$;

-- رابط دالة الإرسال؛ فارغ = التنبيهات معطلة
alter table public.settings add column if not exists notify_url text;

-- اشتراك كل جهاز (المتصفح) في التنبيهات
create table if not exists public.push_subscriptions (
  endpoint    text primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now()
);
-- مفاتيح VAPID (تولّدها الدالة أول مرة) وسجل ما أُرسل حتى لا يتكرر التنبيه: للخادم فقط
create table if not exists public.push_vapid (
  id          int primary key default 1 check (id = 1),
  public_key  text not null,
  private_jwk jsonb not null
);
create table if not exists public.push_log (
  kind     text not null,
  ref      bigint not null,
  sent_at  timestamptz not null default now(),
  primary key (kind, ref)
);
alter table public.push_subscriptions enable row level security;
alter table public.push_vapid         enable row level security;
alter table public.push_log           enable row level security;
create policy push_own_read on public.push_subscriptions for select using (user_id = auth.uid());
create policy push_own_del  on public.push_subscriptions for delete using (user_id = auth.uid());
revoke all on public.push_vapid, public.push_log from anon, authenticated;
revoke insert, update on public.push_subscriptions from anon, authenticated;

-- حفظ اشتراك الجهاز للمستخدم الحالي (الجهاز المشترك ينتقل لآخر من سجّل عليه)
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_active() then raise exception 'الحساب غير مفعّل'; end if;
  if p_endpoint !~ '^https://' or char_length(p_endpoint) > 1000 then raise exception 'اشتراك غير صالح'; end if;
  insert into push_subscriptions (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
end $$;
grant execute on function public.save_push_subscription(text,text,text) to authenticated;

-- إطلاق التنبيه بعد الحفظ؛ أي خطأ في التنبيه لا يعطّل العملية الأصلية
create or replace function public.push_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare url text; kind text;
begin
  select notify_url into url from settings where id = 1;
  if coalesce(url, '') = '' then return new; end if;
  if tg_table_name = 'coverage' then
    if new.covering_teacher_id is null or new.status <> 'assigned' then return new; end if;
    kind := 'coverage';
  elsif tg_op = 'INSERT' then kind := 'leave_new';
  elsif old.status = 'pending' and new.status <> 'pending' then kind := 'leave_decided';
  else return new;
  end if;
  begin
    perform net.http_post(url := url, body := jsonb_build_object('type', kind, 'id', new.id),
                          headers := '{"Content-Type":"application/json"}'::jsonb);
  exception when others then raise notice 'تعذر إطلاق التنبيه: %', sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists push_coverage on public.coverage;
create trigger push_coverage after insert on public.coverage for each row execute function public.push_event();
drop trigger if exists push_leave on public.leave_requests;
create trigger push_leave after insert or update of status on public.leave_requests for each row execute function public.push_event();

-- =====================================================================
--  تجربة المعلم (الإصدار 1.3)
--  سبب التأخير · ملاحظات المعلمين للإدارة · خصوصية أسباب الاعتذار · تذكير المساء
-- =====================================================================

-- سبب التأخير: يكتبه المعلم لسجل تأخيره اليوم فقط، ولا يغيّر سببًا كتبته الإدارة
create or replace function public.set_late_note(p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare n text := btrim(coalesce(p_note, ''));
begin
  if not is_active() then raise exception 'الحساب غير مفعّل'; end if;
  if char_length(n) < 3 then raise exception 'اكتب السبب'; end if;
  if char_length(n) > 200 then raise exception 'السبب طويل، اختصره'; end if;
  update attendance set note = n
   where teacher_id = auth.uid() and day = bh_today() and status = 'late' and coalesce(note, '') = '';
  if not found then raise exception 'لا يوجد تأخير اليوم بانتظار سببه'; end if;
end $$;
grant execute on function public.set_late_note(text) to authenticated;

-- ملاحظات المعلمين للإدارة (مثل: "جدولي فيه غلط")؛ المعلم يرى ملاحظاته، والإدارة ترى الكل وتغلقها
create table if not exists public.teacher_notes (
  id          bigint generated always as identity primary key,
  teacher_id  uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body        text not null check (char_length(body) between 3 and 500),
  done        boolean not null default false,
  created_at  timestamptz not null default now()
);
alter table public.teacher_notes enable row level security;
create policy notes_read    on public.teacher_notes for select using (teacher_id = auth.uid() or is_manager());
create policy notes_ins     on public.teacher_notes for insert with check (teacher_id = auth.uid() and is_active() and not done);
create policy notes_mgr_upd on public.teacher_notes for update using (is_manager()) with check (is_manager());
create policy notes_mgr_del on public.teacher_notes for delete using (is_manager());
grant select, insert, delete on public.teacher_notes to authenticated;
revoke update on public.teacher_notes from authenticated;
grant update (done) on public.teacher_notes to authenticated;

-- سبب الاعتذار عن التأمين للإدارة فقط: لا يقرأ أحد عمود decline_reason مباشرة،
-- والإدارة تقرؤه عبر coverage_reasons (والمعلم يرى أسبابه هو فقط)
revoke select on public.coverage from anon, authenticated;
grant select (id, day, period, class_name, subject, absent_teacher_id, covering_teacher_id,
              status, reason, plan, assigned_by, created_at, responded_at) on public.coverage to authenticated;
create or replace function public.coverage_reasons(p_from date default null)
returns table (id bigint, decline_reason text)
language sql stable security definer set search_path = public as $$
  select c.id, c.decline_reason from coverage c
   where is_active() and (is_manager() or c.covering_teacher_id = auth.uid())
     and c.status = 'declined' and coalesce(c.decline_reason, '') <> ''
     and (p_from is null or c.day >= p_from)
$$;
revoke execute on function public.coverage_reasons(date) from public, anon;
grant execute on function public.coverage_reasons(date) to authenticated;

-- تذكير المساء: 8 مساءً بتوقيت البحرين (17:00 UTC) في الليالي التي يليها يوم دوام (السبت إلى الأربعاء)
-- يحتاج pg_cron و pg_net (متوفرتان في Supabase). إعادة التشغيل تستبدل المهمة نفسها ولا تكررها.
do $$ begin
  create extension if not exists pg_cron with schema pg_catalog;
  execute 'grant usage on schema cron to postgres';
  execute 'grant all privileges on all tables in schema cron to postgres';
  perform cron.schedule('evening-reminder', '0 17 * * 0,1,2,3,6', $job$
    select net.http_post(url := s.notify_url, body := '{"type":"evening"}'::jsonb,
                         headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 30000)
      from public.settings s where s.id = 1 and coalesce(s.notify_url, '') <> ''
  $job$);
exception when others then raise notice 'تذكير المساء غير متوفر هنا: %', sqlerrm;
end $$;

-- منح أخيرة: التسلسلات للمستخدمين، وكل الجداول لدالة الإرسال (service_role غير موجود خارج Supabase)
grant usage, select on all sequences in schema public to authenticated;
do $$ begin
  execute 'grant usage on schema public to service_role';
  execute 'grant select, insert, update, delete on all tables in schema public to service_role';
exception when undefined_object then raise notice 'service_role غير موجود هنا';
end $$;
