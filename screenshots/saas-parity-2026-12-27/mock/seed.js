'use strict';
/* Screenshot harness seed (local throwaway DB only). */
const BASE = 'http://127.0.0.1:8792';
async function call(path, { method='GET', cookie, body } = {}) {
  const r = await fetch(BASE + path, { method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  const setCookie = (r.headers.get('set-cookie') || '').split(';')[0];
  return { status: r.status, json, cookie: setCookie };
}
async function main() {
  const pro = await call('/api/saas/register', { method: 'POST', body: {
    business_name: 'شركة الأفق للخدمات', slug: 'horizon', email: 'owner@horizon.example.sa',
    password: 'tenant-pass-1234', owner_name: 'مالك الأفق', activity: 'services',
    plan_slug: 'demo-pro', remember: true } });
  console.log('pro', pro.status);
  const starter = await call('/api/saas/register', { method: 'POST', body: {
    business_name: 'متجر البداية', slug: 'beta-shop', email: 'owner@beta.example.sa',
    password: 'tenant-pass-1234', owner_name: 'مالك البداية', activity: 'store',
    plan_slug: 'demo-starter', remember: true } });
  console.log('starter', starter.status);
  const c = pro.cookie;
  const put = (p, body) => call(p, { method: 'PUT', cookie: c, body });
  await put('/api/app/products', { slug: 'consulting', name_ar: 'استشارة تأسيس منشأة', kind: 'service', price_amount: 750, status: 'published', description_ar: 'جلسة استشارية كاملة لخطة الإطلاق.' });
  await put('/api/app/products', { slug: 'brand-kit', name_ar: 'حزمة الهوية البصرية', kind: 'digital', price_amount: 490, status: 'published' });
  await put('/api/app/products', { slug: 'office-chair', name_ar: 'كرسي مكتب احترافي', kind: 'physical', price_amount: 899, stock_qty: 14, status: 'published' });
  await put('/api/app/blog', { title: 'كيف تبني صفحة منشأتك وتستقبل طلباتك من مكان واحد', slug: 'launch-guide', status: 'published', category: 'نمو الأعمال', excerpt_ar: 'دليل عملي لإطلاق صفحة منشأتك وربط الطلبات والحجوزات والمدونة.', body_ar: 'فقرة أولى عن الإطلاق.\n\nفقرة ثانية عن النمو.' });
  await put('/api/app/blog', { title: 'خمسة أخطاء تضعف ثقة العميل في متجرك', slug: 'trust-mistakes', status: 'draft', category: 'تسويق', body_ar: 'مسودة قيد الإعداد.' });
  await put('/api/app/social/accounts', { platform: 'x', handle: '@horizon_sa', url: 'https://x.com/horizon_sa', status: 'active' });
  await put('/api/app/social/accounts', { platform: 'instagram', handle: '@horizon.sa', url: 'https://instagram.com/horizon.sa', status: 'active' });
  await put('/api/app/social/posts', { text: 'أطلقنا صفحة منشأتنا الجديدة — اطلب خدمتك واحجز موعدك من مكان واحد.', channel: 'x', status: 'published' });
  await put('/api/app/social/posts', { text: 'قريبًا: حزمة الهوية البصرية بسعر الإطلاق.', channel: 'instagram', status: 'planned' });
  await put('/api/app/leads', { name: 'سارة العتيبي', email: 'sara@example.com', phone: '0551234567', company: 'مقهى الصباح', interest: 'استشارة تأسيس', status: 'new' });
  await put('/api/app/leads', { name: 'محمد الشمري', email: 'mohammed@example.com', phone: '0557654321', interest: 'حزمة الهوية', status: 'in_progress' });
  await put('/api/app/customers', { kind: 'company', name: 'شركة الرواد', company_name: 'شركة الرواد للتجارة', email: 'info@rowad.example.sa', phone: '0112345678' });
  await put('/api/app/media', { url: 'https://images.unsplash.com/photo-1497366216548-37526070297c?w=800', alt_ar: 'مكتب الشركة', kind: 'image' });
  await put('/api/app/affiliates', { display_name: 'نورة المسوّقة', status: 'active' });
  await put('/api/app/links', { name: 'حملة الإطلاق', destination: '/horizon', channel: 'x', status: 'active' });
  await put('/api/app/campaigns', { name: 'إطلاق الصفحة', slug: 'launch', objective: 'طلبات جديدة', status: 'active', cost_amount: 1200 });
  // orders via storefront checkout (no tenant Tap keys -> awaiting payment; SQL marks some paid)
  for (const [slug, name, email] of [['consulting','خالد المطيري','khaled@example.com'],
      ['brand-kit','ريم القحطاني','reem@example.com'], ['consulting','عبدالله الحربي','abdullah@example.com']]) {
    const r = await call('/api/orbit/checkout?tenant=horizon', { method: 'POST',
      body: { slug, name, email, phone: '0551234567' } });
    console.log('checkout', slug, r.status);
  }
  await call('/api/orbit/inquiry?tenant=horizon', { method: 'POST',
    body: { name: 'فيصل الدوسري', email: 'faisal@example.com', phone: '0551112233', message: 'أحتاج عرض سعر لتأسيس منشأتي.' } })
    .then(r => console.log('inquiry', r.status));
  require('fs').writeFileSync(__dirname + '/cookies.json',
    JSON.stringify({ pro: c, starter: starter.cookie }));
}
main().catch(e => { console.error(e); process.exit(1); });
