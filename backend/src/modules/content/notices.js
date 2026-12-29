'use strict';
/* Arabic texts of the content engine notices (in-app and email, Spec §51). */
const { query } = require('../../db/pool');
const STREAM = { blog: 'مقال المدونة', blog_social: 'نشر المقالات في السوشال', social: 'محتوى السوشال ميديا', command: 'طلبك' };
const CH = { twitter: 'إكس', instagram: 'إنستقرام', tiktok: 'تيك توك', linkedin: 'لينكدإن', facebook: 'فيسبوك', threads: 'ثريدز' };
const SC = require('./scope');
const page = (stream, tab, tenant = false) => {
  const base = tenant ? '/app' : '/admin';
  return stream === 'command' ? `${base}/#/commands`
    : `${base}/#/content/${stream === 'social' ? 'social' : 'blog'}${tab ? `?tab=${tab}` : ''}`;
};
const fmt = (v) => v ? new Date(v).toLocaleString('ar-SA-u-nu-latn', { timeZone: 'Asia/Riyadh', dateStyle: 'medium', timeStyle: 'short' }) : null;
const STATUS = { queued: 'بانتظار المنفّذ', fired: 'بدأ فوريًا وبانتظار الاستلام', claimed: 'قيد التنفيذ', done: 'اكتمل', skipped: 'تُخطي', failed: 'فشل', missed: 'فات موعده', cancelled: 'أُلغي' };
const ORIGIN = { schedule: 'مجدول تلقائيًا', manual: 'تشغيل يدوي', chat: 'طلب عبر المساعد' };

async function describe(type, p) {
  const tenant = p.tenant_id ? !(await SC.isPlatformScope(p.tenant_id)) : false;
  if (type === 'executor.changed' && p.executor_change) { const x = p.executor_change;
    return { title: x.current_name ? `صار المنفّذ المثبّت «${x.current_name}»` : 'أُلغي تثبيت المنفّذ',
      body: `${x.previous_name ? `المساعد السابق «${x.previous_name}» في وضع الاحتياط الآن. ` : ''}${x.resume || ''}${x.fire_error ? ` تعذر البدء الفوري: ${x.fire_error}` : ''}`.trim(),
      link: tenant ? '/app/#/content/blog?tab=connections' : '/admin/#/ai?tab=mcp', extraEmails: [], badge: 'تبديل المنفّذ' }; }
  if (p.guide) { const G = require('./service').GUIDES; return { title: `تعديل مقترح على «${G[p.guide]}»`, body: 'راجع المقترح وقارنه بالنص الحالي ثم اعتمده أو ارفضه. لن يُطبق قبل اعتمادك.', link: page(/^social/.test(p.guide) ? 'social' : 'blog', 'guides', tenant), extraEmails: [] }; }
  if (p.run_id) {
    const r = (await query(`SELECT r.*, COALESCE(t.name, tt.name) AS executor_name FROM content_runs r
      LEFT JOIN api_tokens t ON t.id=r.assigned_token_id
      LEFT JOIN saas_tenant_api_tokens tt ON tt.id=r.assigned_tenant_token_id AND tt.tenant_id=r.tenant_id
      WHERE r.id=$1`, [p.run_id])).rows[0]; if (!r) return null; const s = STREAM[r.stream];
    const isTenant = !(await SC.isPlatformScope(r.tenant_id));
    const prev = (await query(`SELECT status, due_at, finished_at FROM content_runs WHERE tenant_id=$1 AND stream=$2 AND id<$3 AND status IN ('done','failed','missed','skipped') ORDER BY id DESC LIMIT 1`, [r.tenant_id, r.stream, r.id])).rows[0];
    const expected = { blog: 'مقال عربي وإنجليزي يُحفظ ويُجدول للنشر', blog_social: 'مشاركة المقالات المنشورة على قنوات السوشال', social: 'إعداد منشورات الأيام القادمة وجدولتها', command: 'تنفيذ الطلب المكتوب وإرسال تقريره' }[r.stream];
    const sections = [{ title: 'تفاصيل التشغيل', rows: [['المسار', s], ['رقم التشغيل', `#${r.id}`], ['نوع التشغيل', ORIGIN[r.origin] || r.origin],
      ['الموعد المجدول', fmt(r.due_at)], ['وقت التنبيه', fmt(r.alert_at)], ['المنفّذ المسند', r.executor_name || r.claimed_by || 'غير مسند بعد'],
      ['استلمه', r.claimed_by ? `${r.claimed_by}${r.claimed_at ? ` · ${fmt(r.claimed_at)}` : ''}` : 'لم يستلمه أحد بعد'],
      ['الحالة الآن', STATUS[r.status] || r.status], ['المتوقع إنجازه', expected],
      ['التشغيل السابق', prev ? `${STATUS[prev.status] || prev.status} · موعده ${fmt(prev.due_at)}${prev.finished_at ? ` · انتهى ${fmt(prev.finished_at)}` : ''}` : 'لا تشغيل سابق مسجل'],
      ['محاولات البدء الفوري', r.fire_attempts ? String(r.fire_attempts) : null], ['أنشأه', r.created_by]] }];
    if (type === 'command.done') return { title: `اكتمل طلبك: ${((r.request || {}).title || (r.request || {}).text || '').split('\n')[0].slice(0, 80)}`, body: String(r.report || '').slice(0, 300), link: page('command', null, isTenant), extraEmails: [], sections };
    if (type === 'content.review') return { title: `منشورات جديدة تنتظر اعتمادك (${p.posts || ''})`, body: `${s}: راجعها قبل مواعيدها، فلن تُنشر بدون اعتماد.`, link: page(r.stream, r.stream === 'blog_social' ? 'social' : '', isTenant), extraEmails: [], sections };
    const what = { fire: ['تعذر البدء الفوري للمساعد المنفّذ', r.fire_error], missed: ['لم يكتمل في وقته', r.fire_error || 'لم تصل نتيجة قبل وقت التنبيه.'], failed: ['انتهى بدون إنجاز', r.error] }[p.what] || ['مشكلة', r.error];
    const reason = what[1] || (p.what === 'missed' ? 'لم يستلم المنفّذ التشغيل أو لم تصل نتيجة قبل وقت التنبيه.' : 'لا سبب مسجل من المنفّذ.');
    sections[0].rows.push(['السبب', reason]);
    return { title: `${s}: ${what[0]}`, body: `${reason} التشغيل رقم #${r.id}، موعده ${fmt(r.due_at)}، والمنفّذ المسند ${r.executor_name || r.claimed_by || 'غير مسند بعد'}.`.trim(), link: page(r.stream, 'runs', isTenant), extraEmails: [], badge: 'تنبيه المحتوى', sections };
  }
  if (p.item_id) {
    const it = (await query('SELECT * FROM content_items WHERE id=$1', [p.item_id])).rows[0]; if (!it) return null; const t = it.title || it.slug || '';
    const isTenant = !(await SC.isPlatformScope(it.tenant_id));
    if (type === 'content.review') return { title: `مقال ينتظر اعتمادك: ${t}`, body: 'اجتاز الفحص الآلي. راجع المعاينة ثم اعتمده أو أعده بملاحظة.', link: page('blog', null, isTenant), extraEmails: [] };
    const itemSections = [{ title: 'تفاصيل المحتوى', rows: [['المسار', STREAM[it.stream] || it.stream], ['العنوان', t], ['القناة', CH[it.channel] || it.channel],
      ['موعد النشر', fmt(it.publish_at)], ['الحالة الآن', it.status], ['السبب', it.error || 'لا سبب مسجل']] }];
    if (p.what === 'article_not_live') return it.status === 'scheduled' ? { title: `مقال لم يظهر في موعده: ${t}`, body: `كان موعد نشره ${fmt(it.publish_at) || 'غير مسجل'} والمدونة لم تعرضه حتى الآن.`, link: page('blog', null, isTenant), extraEmails: [], badge: 'تنبيه المحتوى', sections: itemSections } : null;
    return { title: `منشور لم يُنشر على ${CH[it.channel] || it.channel}`, body: `${it.error || 'لا سبب مسجل'} · ${t}`, link: page(it.stream, it.stream === 'blog_social' ? 'social' : '', isTenant), extraEmails: [], badge: 'تنبيه المحتوى', sections: itemSections };
  }
  return null;
}
module.exports = { describe };
