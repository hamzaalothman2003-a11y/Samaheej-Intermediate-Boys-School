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
  supabaseUrl: '',
  supabaseAnonKey: '',
  // يُبنى منه بريد داخلي لكل اسم مستخدم (hamza → hamza@samaheej.local). لا تغيّره بعد التشغيل.
  emailDomain: 'samaheej.local'
};
