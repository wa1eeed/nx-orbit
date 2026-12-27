'use strict';
/* Demo catalogue seed (owner request 2026-12-27): clearly-labelled test
 * services so the storefront design can be judged complete.
 * Enable:  ORBIT_DEMO_SEED=1      (idempotent, keyed by slug; an archived
 *                                  demo service is never resurrected)
 * Remove:  archive the «خدمة تجريبية» services in the dashboard
 *          (الخدمات الرقمية), or set ORBIT_DEMO_SEED=remove and redeploy
 *          to archive them all at once. Then unset the variable. */
const { pool } = require('../../db/pool');

const DEMO = [
  {
    slug: 'demo-smart-website', sort: 1, price: 1490, delivery: 7,
    name_ar: 'خدمة تجريبية: موقع ذكي للمنشآت', name_en: 'Demo service: Smart business website',
    summary_ar: 'محتوى تجريبي لعرض التصميم فقط — موقع يعكس نشاط منشأتك مع نماذج طلب ذكية.',
    summary_en: 'Demo content to preview the design only — a website reflecting your activity with smart request forms.',
    description_ar: 'هذه خدمة تجريبية أُضيفت لعرض تصميم المتجر مكتملًا، وليست عرضًا حقيقيًا للبيع.\n\nتشمل في صورتها الحقيقية: صفحات تعكس نشاط المنشأة، نماذج طلب تصل إلى لوحة متابعة واحدة، وربطًا بأدوات الذكاء الاصطناعي لإدارة المحتوى.',
    description_en: 'This is a demo service added to preview the complete store design; it is not a real offer.\n\nIn its real form it covers pages reflecting your activity, request forms landing in one dashboard, and AI tooling to manage content.',
    requirements_ar: 'للعرض فقط — لا حاجة لأي متطلبات.', requirements_en: 'For preview only — no requirements needed.',
    addons: [
      { name_ar: 'إضافة تجريبية: صفحة هبوط إضافية', name_en: 'Demo add-on: Extra landing page', price: 390 },
      { name_ar: 'إضافة تجريبية: نسخة إنجليزية كاملة', name_en: 'Demo add-on: Full English version', price: 590 },
    ],
  },
  {
    slug: 'demo-operations-automation', sort: 2, price: 2900, delivery: 14,
    name_ar: 'خدمة تجريبية: أتمتة العمليات اليومية', name_en: 'Demo service: Daily operations automation',
    summary_ar: 'محتوى تجريبي لعرض التصميم فقط — ربط الطلبات والتنبيهات والمتابعة في مسار واحد.',
    summary_en: 'Demo content to preview the design only — orders, alerts and follow-up in one flow.',
    description_ar: 'هذه خدمة تجريبية أُضيفت لعرض تصميم المتجر مكتملًا، وليست عرضًا حقيقيًا للبيع.\n\nتشمل في صورتها الحقيقية: استقبال الطلبات من الموقع والواتساب، تنبيهات فورية للفريق، ولوحة متابعة لحالة كل طلب حتى التسليم.',
    description_en: 'This is a demo service added to preview the complete store design; it is not a real offer.\n\nIn its real form it covers order intake from web and WhatsApp, instant team alerts, and a follow-up board for every order until delivery.',
    requirements_ar: 'للعرض فقط — لا حاجة لأي متطلبات.', requirements_en: 'For preview only — no requirements needed.',
    addons: [
      { name_ar: 'إضافة تجريبية: تقارير أسبوعية آلية', name_en: 'Demo add-on: Automated weekly reports', price: 490 },
    ],
  },
  {
    slug: 'demo-content-engine', sort: 3, price: 490, delivery: 3,
    name_ar: 'خدمة تجريبية: محرك محتوى للمدونة', name_en: 'Demo service: Blog content engine',
    summary_ar: 'محتوى تجريبي لعرض التصميم فقط — مقالات وجدولة نشر تعمل على مدار الساعة بإعداداتك.',
    summary_en: 'Demo content to preview the design only — articles and scheduled publishing around the clock, on your settings.',
    description_ar: 'هذه خدمة تجريبية أُضيفت لعرض تصميم المتجر مكتملًا، وليست عرضًا حقيقيًا للبيع.\n\nتشمل في صورتها الحقيقية: مدونة عربية وإنجليزية، جدولة نشر، وصور مشاركة مصممة بهوية منشأتك.',
    description_en: 'This is a demo service added to preview the complete store design; it is not a real offer.\n\nIn its real form it covers an Arabic/English blog, scheduled publishing, and share images in your identity.',
    requirements_ar: 'للعرض فقط — لا حاجة لأي متطلبات.', requirements_en: 'For preview only — no requirements needed.',
    addons: [
      { name_ar: 'إضافة تجريبية: ٤ مقالات إضافية', name_en: 'Demo add-on: 4 extra articles', price: 290 },
      { name_ar: 'إضافة تجريبية: صور مشاركة مخصصة', name_en: 'Demo add-on: Custom share images', price: 190 },
    ],
  },
];

async function ensureDemoCatalogue() {
  const mode = String(process.env.ORBIT_DEMO_SEED || '').trim();
  if (mode === 'remove') {
    const r = await pool.query(
      "UPDATE orbit_products SET status='archived', updated_at=now() WHERE slug = ANY($1) AND status <> 'archived'",
      [DEMO.map(d => d.slug)]);
    return r.rowCount ? `archived ${r.rowCount} demo service(s)` : null;
  }
  if (mode !== '1') return null;
  let created = 0;
  for (const d of DEMO) {
    const ins = await pool.query(
      `INSERT INTO orbit_products (slug,name_ar,name_en,summary_ar,summary_en,description_ar,description_en,
         requirements_ar,requirements_en,price_amount,currency,vat_included,delivery_days,status,sort,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'SAR',true,$11,'published',$12,'demo-seed')
       ON CONFLICT (slug) DO NOTHING RETURNING id`,
      [d.slug, d.name_ar, d.name_en, d.summary_ar, d.summary_en, d.description_ar, d.description_en,
       d.requirements_ar, d.requirements_en, d.price, d.delivery, d.sort]);
    if (!ins.rows.length) continue;
    created++;
    for (let i = 0; i < d.addons.length; i++) {
      const a = d.addons[i];
      await pool.query(
        'INSERT INTO orbit_product_addons (product_id,name_ar,name_en,price_amount,sort) VALUES ($1,$2,$3,$4,$5)',
        [ins.rows[0].id, a.name_ar, a.name_en, a.price, i]);
    }
  }
  return created ? `seeded ${created} demo service(s)` : null;
}

module.exports = { ensureDemoCatalogue };
