'use strict';
/* Demo catalogue seed (owner request 2026-12-27): clearly-labelled test
 * services so the storefront design can be judged complete.
 * Enable:  ORBIT_DEMO_SEED=1      (idempotent, keyed by slug; an archived
 *                                  demo service is never resurrected)
 * Remove:  archive the «خدمة تجريبية» services in the dashboard
 *          (الخدمات الرقمية), or set ORBIT_DEMO_SEED=remove and redeploy
 *          to archive them all at once. Then unset the variable.
 * SaaS:    also creates the demo tenant 'demo-shop' (متجر تجريبي) on the
 *          demo-growth plan with two labelled demo services. Its owner
 *          password is a random hash nobody knows; a super admin sets a
 *          real one via POST /api/hub/saas/tenants/:id/reset-owner-password
 *          before anyone signs in as the demo tenant. Remove mode
 *          suspends the demo tenant and archives its products. */
const crypto = require('crypto');
const { pool } = require('../../db/pool');
const platformId = async () =>
  ((await pool.query("SELECT id FROM saas_tenants WHERE slug='orbit'")).rows[0] || {}).id || null;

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
    slug: 'demo-content-engine', sort: 3, price: 490, delivery: 3, kind: 'digital',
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

const DEMO_PHYSICAL = [
  {
    slug: 'demo-physical-starter-kit', sort: 11, price: 349, kind: 'physical', stock: 12, weight: 850, shipping: 25,
    name_ar: 'منتج تجريبي: صندوق بداية للمتاجر', name_en: 'Demo product: Store starter kit',
    summary_ar: 'محتوى تجريبي لعرض التصميم فقط — صندوق أدوات ملموس يصلك بالشحن مع عنوان توصيل.',
    summary_en: 'Demo content to preview the design only — a physical kit shipped to your delivery address.',
    description_ar: 'هذا منتج ملموس تجريبي أُضيف لعرض تصميم المتجر مكتملًا، وليس عرضًا حقيقيًا للبيع.\n\nفي صورته الحقيقية: منتج يُشحن لعنوان العميل، بمخزون ورسوم شحن واضحة قبل تأكيد الطلب.',
    description_en: 'This is a demo physical product added to preview the complete store design; it is not a real offer.\n\nIn its real form it ships to the customer address, with stock and a shipping fee shown before confirming.',
    requirements_ar: 'للعرض فقط — عنوان التوصيل يُطلب عند إتمام الطلب.', requirements_en: 'For preview only — the delivery address is collected at checkout.',
    addons: [],
  },
  {
    slug: 'demo-physical-desk-stand', sort: 12, price: 129, kind: 'physical', stock: 30, weight: 420, shipping: null,
    name_ar: 'منتج تجريبي: قاعدة مكتب ذكية', name_en: 'Demo product: Smart desk stand',
    summary_ar: 'محتوى تجريبي لعرض التصميم فقط — منتج ملموس برسوم شحن المتجر الموحدة.',
    summary_en: 'Demo content to preview the design only — a physical product on the store flat shipping fee.',
    description_ar: 'هذا منتج ملموس تجريبي أُضيف لعرض تصميم المتجر مكتملًا، وليس عرضًا حقيقيًا للبيع.',
    description_en: 'This is a demo physical product added to preview the complete store design; it is not a real offer.',
    requirements_ar: 'للعرض فقط.', requirements_en: 'For preview only.',
    addons: [{ name_ar: 'إضافة تجريبية: تغليف هدية', name_en: 'Demo add-on: Gift wrapping', price: 29 }],
  },
];
const DEMO_PLANS = [
  {
    slug: 'demo-plan-basic', sort: 1, price: 199,
    name_ar: 'باقة تجريبية: الأساسية', name_en: 'Demo plan: Basic',
    description_ar: 'محتوى تجريبي لعرض التصميم فقط — اشتراك شهري بمتابعة منظمة.',
    description_en: 'Demo content to preview the design only — a monthly subscription with organised follow-up.',
    features_ar: 'متابعة شهرية للطلبات\nتقرير أداء شهري\nدعم بالبريد',
    features_en: 'Monthly order follow-up\nMonthly performance report\nEmail support',
  },
  {
    slug: 'demo-plan-pro', sort: 2, price: 499,
    name_ar: 'باقة تجريبية: الاحترافية', name_en: 'Demo plan: Pro',
    description_ar: 'محتوى تجريبي لعرض التصميم فقط — كل الأساسية مع أولوية تنفيذ.',
    description_en: 'Demo content to preview the design only — everything in Basic with priority delivery.',
    features_ar: 'كل مزايا الأساسية\nأولوية في التنفيذ\nجلسة مراجعة شهرية\nدعم أسرع',
    features_en: 'Everything in Basic\nPriority delivery\nMonthly review session\nFaster support',
  },
];
const DEMO_BOOKING = {
  slug: 'demo-booking-consultation', sort: 1, price: 0,
  name_ar: 'خدمة حجز تجريبية: جلسة استشارة', name_en: 'Demo booking: Consultation session',
  description_ar: 'محتوى تجريبي لعرض التصميم فقط — اختر يومًا ووقتًا متاحًا واحجز موعدك.',
  description_en: 'Demo content to preview the design only — pick an available day and time and book.',
};

async function ensureDemoCatalogue() {
  const mode = String(process.env.ORBIT_DEMO_SEED || '').trim();
  if (mode === 'remove') {
    const pid = await platformId().catch(() => null);
    const r = await pool.query(
      "UPDATE orbit_products SET status='archived', updated_at=now() WHERE tenant_id=$2 AND slug = ANY($1) AND status <> 'archived'",
      [[...DEMO, ...DEMO_PHYSICAL].map(d => d.slug), pid]);
    const rp = await pool.query(
      "UPDATE orbit_plans SET status='archived', updated_at=now() WHERE tenant_id=$2 AND slug = ANY($1) AND status <> 'archived'",
      [DEMO_PLANS.map(d => d.slug), pid]).catch(() => ({ rowCount: 0 }));
    const rb = await pool.query(
      "UPDATE orbit_booking_services SET status='archived', updated_at=now() WHERE tenant_id=$2 AND slug=$1 AND status <> 'archived'",
      [DEMO_BOOKING.slug, pid]).catch(() => ({ rowCount: 0 }));
    const rc = await pool.query(
      "UPDATE content_items SET status='cancelled', updated_at=now() WHERE tenant_id=$1 AND created_by='demo-seed' AND status <> 'cancelled'",
      [pid]).catch(() => ({ rowCount: 0 }));
    const rt = await pool.query(
      `UPDATE orbit_products SET status='archived', updated_at=now()
        WHERE tenant_id=(SELECT id FROM saas_tenants WHERE slug='demo-shop')
          AND created_by='demo-seed' AND status <> 'archived'`).catch(() => ({ rowCount: 0 }));
    const rs = await pool.query(
      "UPDATE saas_tenants SET status='suspended', updated_at=now() WHERE slug='demo-shop' AND status <> 'suspended'")
      .catch(() => ({ rowCount: 0 }));
    const n = r.rowCount + rp.rowCount + rb.rowCount + rc.rowCount + rt.rowCount + rs.rowCount;
    return n ? `archived ${n} demo item(s)` : null;
  }
  if (mode !== '1') return null;
  const pid = await platformId();
  let created = 0;
  for (const d of [...DEMO, ...DEMO_PHYSICAL]) {
    const ins = await pool.query(
      `INSERT INTO orbit_products (tenant_id,slug,name_ar,name_en,summary_ar,summary_en,description_ar,description_en,
         requirements_ar,requirements_en,price_amount,currency,vat_included,delivery_days,status,sort,created_by,
         kind,stock_qty,weight_grams,shipping_fee)
       VALUES ($17,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'SAR',true,$11,'published',$12,'demo-seed',$13,$14,$15,$16)
       ON CONFLICT (tenant_id, slug) DO UPDATE SET kind=EXCLUDED.kind RETURNING id`,
      [d.slug, d.name_ar, d.name_en, d.summary_ar, d.summary_en, d.description_ar, d.description_en,
       d.requirements_ar, d.requirements_en, d.price, d.delivery, d.sort,
       d.kind || 'service', d.stock ?? null, d.weight ?? null, d.shipping ?? null, pid]);
    if (!ins.rows.length) continue;
    created++;
    await pool.query('DELETE FROM orbit_product_addons WHERE product_id=$1', [ins.rows[0].id]);
    for (let i = 0; i < d.addons.length; i++) {
      const a = d.addons[i];
      await pool.query(
        'INSERT INTO orbit_product_addons (product_id,name_ar,name_en,price_amount,sort) VALUES ($1,$2,$3,$4,$5)',
        [ins.rows[0].id, a.name_ar, a.name_en, a.price, i]);
    }
  }
  for (const pl of DEMO_PLANS) {
    const ins = await pool.query(
      `INSERT INTO orbit_plans (tenant_id,slug,name_ar,name_en,description_ar,description_en,features_ar,features_en,
         price_monthly,currency,vat_included,status,sort,created_by)
       VALUES ($10,$1,$2,$3,$4,$5,$6,$7,$8,'SAR',true,'published',$9,'demo-seed')
       ON CONFLICT (tenant_id, slug) DO NOTHING RETURNING id`,
      [pl.slug, pl.name_ar, pl.name_en, pl.description_ar, pl.description_en,
       pl.features_ar, pl.features_en, pl.price, pl.sort, pid]).catch(() => ({ rows: [] }));
    if (ins.rows.length) created++;
  }
  const bk = await pool.query(
    `INSERT INTO orbit_booking_services (tenant_id,slug,name_ar,name_en,description_ar,description_en,
       duration_min,slot_interval_min,buffer_min,capacity,working_days,start_time,end_time,
       price_amount,vat_included,cancel_free_hours,status,sort,created_by)
     VALUES ($8,$1,$2,$3,$4,$5,30,30,10,2,'[0,1,2,3,4]'::jsonb,'09:00','17:00',$6,true,24,'published',$7,'demo-seed')
     ON CONFLICT (tenant_id, slug) DO NOTHING RETURNING id`,
    [DEMO_BOOKING.slug, DEMO_BOOKING.name_ar, DEMO_BOOKING.name_en,
     DEMO_BOOKING.description_ar, DEMO_BOOKING.description_en, DEMO_BOOKING.price, DEMO_BOOKING.sort, pid])
    .catch(() => ({ rows: [] }));
  if (bk.rows.length) created++;
  // Demo content-calendar items (planned only; executor stays off, nothing publishes).
  const riyadhDay = (offset) => {
    const d = new Date(Date.now() + offset * 864e5);
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(d);
  };
  const DEMO_CONTENT = [
    { key: 'demo-content-article', stream: 'blog', kind: 'article', offset: 2,
      title: 'موضوع مقال تجريبي: كيف تبيع خدماتك ومنتجاتك من مكان واحد',
      data: { demo: true, note: 'محتوى تجريبي لعرض تقويم المحتوى فقط' } },
    { key: 'demo-content-social-1', stream: 'social', kind: 'post', offset: 3,
      title: 'موضوع سوشال تجريبي: تعريف بخدمات المتجر',
      data: { demo: true, channels: [], pillar: 'تجريبي', note: 'محتوى تجريبي لعرض تقويم المحتوى فقط' } },
    { key: 'demo-content-social-2', stream: 'social', kind: 'post', offset: 5,
      title: 'موضوع سوشال تجريبي: نصيحة أسبوعية للعملاء',
      data: { demo: true, channels: [], pillar: 'تجريبي', note: 'محتوى تجريبي لعرض تقويم المحتوى فقط' } },
  ];
  for (const c of DEMO_CONTENT) {
    const ins = await pool.query(
      `INSERT INTO content_items (tenant_id, stream, kind, status, title, planned_for, data, created_by)
       SELECT $7,$1,$2,'planned',$3,$4::date,$5::jsonb,'demo-seed'
       WHERE NOT EXISTS (SELECT 1 FROM content_items WHERE tenant_id=$7 AND data->>'demo_key'=$6)
       RETURNING id`,
      [c.stream, c.kind, c.title, riyadhDay(c.offset), JSON.stringify({ ...c.data, demo_key: c.key }), c.key, pid]
    ).catch(() => ({ rows: [] }));
    if (ins.rows.length) created++;
  }
  // Demo SaaS tenant (تجريبي): unknown random owner password, see header.
  try {
    const { hashPassword } = require('../../lib/auth');
    const plan = (await pool.query(
      "SELECT id FROM saas_plans WHERE slug='demo-growth'")).rows[0];
    const t = (await pool.query(
      `INSERT INTO saas_tenants(slug, name, owner_email, status, plan_id, branding)
       VALUES ('demo-shop', 'متجر تجريبي — Demo Shop', 'demo-shop@example.invalid', 'active', $1,
               '{"demo":true,"note":"متجر تجريبي لعرض تجربة المستأجر فقط"}'::jsonb)
       ON CONFLICT (slug) DO NOTHING RETURNING id`, [plan ? plan.id : null])).rows[0];
    const demoTenant = t || (await pool.query(
      "SELECT id FROM saas_tenants WHERE slug='demo-shop'")).rows[0];
    if (t) created++;
    if (demoTenant) {
      await require('../content/scope').ensureTenantContent(pool, demoTenant.id).catch(() => {});
      const hash = await hashPassword(crypto.randomBytes(32).toString('hex'));
      const u = (await pool.query(
        `INSERT INTO saas_tenant_users(tenant_id, email, password_hash, name, role)
         VALUES ($1,'demo-shop@example.invalid',$2,'مالك المتجر التجريبي','owner')
         ON CONFLICT (tenant_id, email) DO NOTHING RETURNING id`,
        [demoTenant.id, hash])).rows[0];
      if (u) created++;
      const DEMO_TENANT_PRODUCTS = [
        { slug: 'demo-shop-consulting', price: 750, sort: 1,
          name_ar: 'خدمة تجريبية: استشارة أعمال', name_en: 'Demo service: Business consulting',
          summary_ar: 'محتوى تجريبي داخل متجر تجريبي — لعرض تجربة المستأجر فقط.',
          summary_en: 'Demo content inside a demo store — tenant experience preview only.' },
        { slug: 'demo-shop-setup', price: 1950, sort: 2,
          name_ar: 'خدمة تجريبية: تجهيز متجر إلكتروني', name_en: 'Demo service: Online store setup',
          summary_ar: 'محتوى تجريبي داخل متجر تجريبي — ليست عرضًا حقيقيًا للبيع.',
          summary_en: 'Demo content inside a demo store — not a real offer.' },
      ];
      for (const d of DEMO_TENANT_PRODUCTS) {
        const ins = await pool.query(
          `INSERT INTO orbit_products(tenant_id, slug, name_ar, name_en, summary_ar, summary_en,
             price_amount, currency, vat_included, status, sort, created_by, kind)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'SAR',true,'published',$8,'demo-seed','service')
           ON CONFLICT (tenant_id, slug) DO NOTHING RETURNING id`,
          [demoTenant.id, d.slug, d.name_ar, d.name_en, d.summary_ar, d.summary_en, d.price, d.sort]);
        if (ins.rows.length) created++;
      }
    }
  } catch (e) { console.error('[demo-seed] demo tenant skipped:', e.message); }
  return created ? `seeded ${created} demo item(s)` : null;
}

module.exports = { ensureDemoCatalogue };
