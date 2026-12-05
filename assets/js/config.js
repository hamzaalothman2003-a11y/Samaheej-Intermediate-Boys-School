/*!
 * نظام مدرسة سماهيج — إعدادات الربط
 * المؤلف: حمزة محمد بشير نظير · GitHub: hamzaalothman2003-a11y · MIT © 2026
 *
 * اترك القيم فارغة لتشغيل النسخة التجريبية (البيانات في المتصفح فقط).
 * للتشغيل الحقيقي: ضع رابط مشروع Supabase والمفتاح العام (anon / publishable).
 * المفتاح العام آمن في الواجهة لأن الصلاحيات مفروضة في قاعدة البيانات.
 * لا تضع هنا أبدًا مفتاح service_role.
 */
window.SCHOOL_CONFIG = {
  supabaseUrl: 'https://upsihehczhemmiqveosa.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVwc2loZWhjemhlbW1pcXZlb3NhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY0NjMwODksImV4cCI6MjExMjAzOTA4OX0.HN6nBhWl9izHgTdjz1rEByr7v2xDo4l7opvIWBiVzA4',
  // يُبنى منه بريد داخلي لكل اسم مستخدم (hamza → hamza@samaheej.local). لا تغيّره بعد التشغيل.
  emailDomain: 'samaheej.local'
};
