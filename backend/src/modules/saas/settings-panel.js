'use strict';
/* Tenant settings panel (settings & integrations parity): the tenant
 * equivalents of the admin settings sections, each a live contract —
 * nothing saved here is dead: storefront/activity/seo drive the tenant
 * public page (orbit/public + publicConfig), general drives its contact
 * buttons, storage reports real usage/policy, email drives sender
 * identity + the new-order alert rule, leads-intake drives intake
 * limits, security drives session idle + login lock, health is the
 * tenant page health in the admin health contract shape.
 *
 * Contracts (all under /api/app, manager role for writes):
 *   GET/PUT /settings/storefront {theme,brand{primary,secondary,accent,
 *     radius,font,logo_url},site{name_ar,name_en,tagline_ar,tagline_en},
 *     shipping_flat} -> {ok,store,options}
 *   GET/PUT /settings/general {whatsapp,email,phone,quality_threshold?}
 *     -> {ok,contact,hub_contact,sections[],quality}
 *   GET     /settings/storage -> {ok,upload,usage,orphans,policy}
 *   PUT     /settings/storage {auto_delete_days,notice_days,grace_hours}
 *   GET/PUT /settings/activity {activity,apply_preset?,modules,sections,
 *     hidden_sections,featured,hero{...ar/en}} -> {ok,activity,...}
 *   GET/PUT /settings/seo {title_ar/en,description_ar/en,keywords,
 *     og_image,canonical,robots_index,faq[]} -> {ok,seo,urls}
 *   GET/PUT /settings/email {sender_name,from,customer_from,reply_to,
 *     new_order_alert{enabled,emails}} -> {ok,status,sender,alert,...}
 *   GET     /settings/email-events?limit= -> {ok,items}
 *   POST    /settings/email/test {to?} -> {ok,to,error}
 *   GET/PUT /settings/leads-intake {max_submissions_per_10min,min_fill_ms,
 *     duplicate_window_days,whatsapp_ref_days} -> {ok,...fields}
 *   GET/PUT /settings/security {idle_minutes,lock_after,lock_minutes}
 *     -> {ok,policy,defaults,limits,two_factor:{available:false,note_ar}}
 *   GET     /health -> {ok,checks[{key,label,state,detail}],summary
 *     {problems,attention},checked_at,last_runs,recent_errors}
 *   GET/PUT /settings/grouped (legacy frame, merge-only, never wipes)
 *   POST    /settings/secrets/reveal {id,password} -> {id,value}
 * Foreign ids 404; locked modules are not gated here (settings are the
 * business's own), role manager gates writes. */
const dns = require('dns').promises;
const { query, tx } = require('../../db/pool');
const S = require('./service');
const O = require('../orbit/service');
const { verifyPassword } = require('../../lib/auth');
const { HttpError } = require('../../lib/http');

const manager = (req) => {
  if (!['owner', 'admin'].includes(req.tenantUser.role)) {
    S.fail(403, 'this section is for the business owner and admins', 'forbidden_role');
  }
};
const settingsOf = (req) => req.tenant.settings || {};
async function freshTenant(req) {
  const t = await S.tenantById(req.tenant.id);
  if (t) { req.tenant = t; }
  return req.tenant;
}
async function saveSettings(req, patch) {
  const settings = { ...settingsOf(req), ...patch };
  await query('UPDATE saas_tenants SET settings=$2, updated_at=now() WHERE id=$1',
    [req.tenant.id, settings]);
  req.tenant.settings = settings;
  return settings;
}
const audit = (req, action, detail) => S.auditSaas({ query },
  `tenant:${req.tenantUser.email}`, req.tenant.id, action, detail).catch(() => null);
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i;
const addrOf = (v) => { const m = /<([^>]+)>/.exec(String(v || ''));
  return (m ? m[1] : String(v || '')).trim().toLowerCase(); };
const mailer = () => require('../../services/mailer');
let sendOverride = null; // tests stub the send; production uses the mailer
const _setSendForTest = (fn) => { sendOverride = fn || null; };
async function sendMail(args) {
  if (sendOverride) return sendOverride(args);
  await mailer().effective().catch(() => null);
  return mailer().send(args);
}

/* ---- store record (settings.store, sanitized like the platform one) ---- */
function storeOf(req) { return O.tenantStoreOf(req.tenant) || O.storeDefaults(); }
function mergeStore(cur, input = {}) {
  const b = input.store && typeof input.store === 'object' ? input.store : input;
  const merged = { ...cur, ...b,
    brand: { ...cur.brand, ...(b.brand || {}) },
    site: { ...cur.site, ...(b.site || {}) },
    hero: { ...cur.hero, ...(b.hero || {}) },
    seo: { ...cur.seo, ...(b.seo || {}) },
    modules: { ...cur.modules, ...(b.modules || {}) } };
  return O.sanitizeStore(merged, cur);
}
function contrastGuard(store) {
  const bg = O.THEME_BG[store.theme] || '#ffffff';
  for (const [key, label, against] of [['accent', 'اللون المميز', bg],
    ['secondary', 'اللون الثانوي', bg], ['primary', 'اللون الأساسي', '#ffffff']]) {
    const c = store.brand[key];
    if (c && O.contrastRatio(c, against) < 4.5) {
      S.fail(400, `${label} ${c} تباينه ${O.contrastRatio(c, against).toFixed(2)}:1، أقل من 4.5:1 — اختر لونًا أوضح`,
        'contrast');
    }
  }
}
async function saveStore(req, store) {
  contrastGuard(store);
  await saveSettings(req, { store });
  return store;
}
const storeOptions = () => ({ themes: O.THEMES, activities: O.ACTIVITIES,
  modules: O.MODULES, sections: O.SECTIONS,
  fonts: ['tajawal', 'system', 'segoe', 'tahoma', 'serif'],
  radius: ['sm', 'md', 'lg'] });

/* ---- quality gate (adapted, honest: a readiness score, not a blocker) ---- */
async function qualityOf(req) {
  const s = settingsOf(req); const store = storeOf(req);
  const counts = (await query(`SELECT
    (SELECT count(*)::int FROM orbit_products WHERE tenant_id=$1 AND status='published') AS items,
    (SELECT count(*)::int FROM orbit_plans WHERE tenant_id=$1 AND status='published') AS plans,
    (SELECT count(*)::int FROM content_items WHERE tenant_id=$1 AND status='published') AS content`,
  [req.tenant.id])).rows[0];
  const checks = [
    { key: 'name', label_ar: 'اسم المنشأة عربي وإنجليزي', weight: 15,
      ok: !!(store.site.name_ar && store.site.name_en) },
    { key: 'contact', label_ar: 'واتساب أو بريد تواصل', weight: 20,
      ok: !!(s.whatsapp || s.contact_email) },
    { key: 'logo', label_ar: 'شعار الصفحة', weight: 10, ok: !!store.brand.logo_url },
    { key: 'catalogue', label_ar: 'عنصر منشور واحد على الأقل', weight: 25,
      ok: counts.items + counts.plans > 0 },
    { key: 'seo', label_ar: 'وصف SEO للصفحة', weight: 15,
      ok: !!(store.seo.description_ar || store.seo.description_en) },
    { key: 'content', label_ar: 'محتوى منشور (مدونة/سوشال)', weight: 15,
      ok: counts.content > 0 },
  ];
  const score = checks.reduce((n, c) => n + (c.ok ? c.weight : 0), 0);
  const threshold = Math.min(100, Math.max(0,
    parseInt(s.quality_threshold, 10) || 85));
  return { threshold, score, passes: score >= threshold, checks,
    note_ar: 'بوابة جودة استرشادية لصفحة منشأتك: تقيس اكتمال الصفحة ولا تمنع النشر. بوابة النشر التحريرية في المنصة تخص صفحات الهبوط فقط.' };
}
async function sectionsStatus(req) {
  const s = settingsOf(req);
  const fresh = await freshTenant(req);
  const B = require('./billing');
  const tap = B.presentTenantTap(fresh);
  await mailer().effective().catch(() => null);
  const mailOk = !!mailer().status().configured;
  const keys = (await query(
    `SELECT count(*)::int AS active,
       count(*) FILTER (WHERE last_used_at IS NOT NULL)::int AS used
     FROM saas_tenant_api_tokens WHERE tenant_id=$1 AND revoked_at IS NULL`,
    [req.tenant.id]).catch(() => ({ rows: [{ active: 0, used: 0 }] }))).rows[0];
  const sec = (key, label_ar, ok, ok_ar, missing_ar) => ({ key, label_ar,
    ok, state: ok ? 'ok' : 'todo', detail_ar: ok ? ok_ar : missing_ar });
  return [
    sec('general', 'هوية المتجر', !!(s.whatsapp || s.contact_email),
      'بيانات التواصل موجودة وتظهر في أزرار صفحتك.',
      'ناقص: أضف بريد التواصل أو رقم واتساب الأعمال.'),
    sec('payments', 'الدفع Tap', !!(tap.enabled && tap.ready[tap.mode]),
      `الدفع مفعّل ببيئة ${tap.mode === 'live' ? 'حقيقية' : 'تجريبية'} ومفاتيحها جاهزة.`,
      'الدفع غير مفعّل: أضف مفاتيح Tap الخاصة بمنشأتك وفعّل البوابة.'),
    sec('email', 'البريد', mailOk, 'إرسال البريد مفعّل من المنصة.',
      'إرسال البريد غير مفعّل من المنصة حاليًا؛ التنبيهات داخل اللوحة تعمل.'),
    sec('storefront', 'إعدادات الواجهة', true,
      'القالب والألوان والشعار والنشاط وSEO من مكان واحد.', ''),
    sec('activity', 'النشاط والوحدات', true, 'نوع النشاط ووحدات المتجر وترتيب الأقسام.', ''),
    sec('seo', 'SEO/AEO/GEO', true, 'الميتا وJSON-LD وخريطة الموقع وllms.txt لصفحتك.', ''),
    sec('mcp', 'الربط MCP', keys.used > 0,
      `${keys.used} مساعد متصل فعليًا من ${keys.active} مفتاحًا فعّالًا.`,
      keys.active ? `${keys.active} مفتاح فعّال لكن لا مساعد اتصل بعد.`
        : 'لا مفاتيح بعد: أنشئ مفتاحًا لكل مساعد من صفحة الربط.'),
  ];
}

/* ---- email helpers ---- */
function emailSettingsOf(req) {
  const e = settingsOf(req).email || {};
  return { sender_name: e.sender_name || '', from: e.from || '',
    customer_from: e.customer_from || '', reply_to: e.reply_to || '',
    new_order_alert: e.new_order_alert || { enabled: true, emails: [] } };
}
async function senderState(req) {
  await mailer().effective().catch(() => null);
  const st = mailer().status();
  const platformFrom = st.from || '';
  const platformDomain = (addrOf(platformFrom).split('@')[1] || '').toLowerCase();
  const e = emailSettingsOf(req);
  const name = e.sender_name || req.tenant.name || 'NX Orbit';
  const withName = (addr) => addr
    ? `${String(name).replace(/[<>"/\r\n]/g, '').trim()} <${addrOf(addr)}>` : platformFrom;
  return { configured: !!st.configured, platform_from: platformFrom,
    platform_domain: platformDomain,
    effective_from: withName(e.from), effective_customer_from: withName(e.customer_from || e.from),
    reply_to: e.reply_to || settingsOf(req).contact_email || req.tenant.owner_email || '',
    domain_note_ar: platformDomain
      ? `المرسل يجب أن يكون من نطاق موثّق للإرسال: نطاق المنصة (${platformDomain}) أو دومينك الخاص الموثّق. اسم العرض والرد-إلى لك بالكامل.`
      : 'إرسال البريد غير مفعّل من المنصة حاليًا؛ إعداداتك محفوظة وتعمل فور تفعيله.' };
}
function checkFromDomain(req, value, platformDomain) {
  if (!value) return '';
  const addr = addrOf(value);
  if (!EMAIL_RE.test(addr)) S.fail(400, 'sender must look like: Name <hello@example.com>');
  const domain = addr.split('@')[1].toLowerCase();
  const own = req.tenant.custom_domain && req.tenant.domain_status === 'verified'
    ? req.tenant.custom_domain.toLowerCase() : null;
  if (platformDomain && domain !== platformDomain && domain !== own) {
    S.fail(400, `المرسل من نطاق ${domain} لن يُقبل من مزود البريد حتى يوثّق النطاق؛ استخدم نطاق المنصة (${platformDomain})${own ? ` أو دومينك الموثّق (${own})` : ''}، أو وثّق دومينك أولًا`,
      'sender_domain_unverified');
  }
  return value;
}
async function alertRule(req) {
  // The new-order alert is the tenant notification rule itself
  // (request.received / email), so what is saved here is what sends.
  const row = (await query(
    `SELECT active, emails, roles FROM notification_rules
      WHERE tenant_id=$1 AND event_type='request.received' AND channel='email'`,
    [req.tenant.id]).catch(() => ({ rows: [] }))).rows[0];
  if (row) return { enabled: !!row.active, emails: row.emails || [],
    roles: row.roles || [], source: 'notification_rule' };
  const e = emailSettingsOf(req);
  return { ...e.new_order_alert, roles: ['owner'], source: 'settings' };
}
async function saveAlertRule(req, alert) {
  await query(
    `INSERT INTO notification_rules(tenant_id, event_type, channel, roles, emails, active)
     VALUES ($1,'request.received','email',ARRAY['owner'],$2,$3)
     ON CONFLICT (tenant_id, event_type, channel)
     DO UPDATE SET emails=$2, active=$3`,
    [req.tenant.id, alert.emails, alert.enabled]).catch(() => null);
}

const LEADS_DEFAULTS = { max_submissions_per_10min: 5, min_fill_ms: 2500,
  duplicate_window_days: 30, whatsapp_ref_days: 30 };
const SECURITY_DEFAULTS = { idle_minutes: 720, lock_after: 5, lock_minutes: 15 };
const SECURITY_LIMITS = { idle_minutes: [15, 10080], lock_after: [3, 20],
  lock_minutes: [1, 1440] };
function securityOf(settings) {
  const sec = (settings && settings.security) || {};
  const out = { ...SECURITY_DEFAULTS };
  // legacy grouped form wrote session_hours; honour it as idle minutes
  if (sec.idle_minutes == null && sec.session_hours != null) {
    out.idle_minutes = Math.min(10080, Math.max(15, Number(sec.session_hours) * 60 || 720));
  }
  for (const k of Object.keys(SECURITY_LIMITS)) {
    const n = parseInt(sec[k], 10);
    if (Number.isInteger(n)) {
      out[k] = Math.min(SECURITY_LIMITS[k][1], Math.max(SECURITY_LIMITS[k][0], n));
    }
  }
  return out;
}

function mount(app, A) {
  /* ---------- storefront ---------- */
  const storefrontOut = async (req) => ({ ok: true, store: storeOf(req),
    options: storeOptions() });
  app.get('/settings/storefront', A(async (req) => { await freshTenant(req); return storefrontOut(req); }));
  app.put('/settings/storefront', A(async (req) => {
    manager(req); await freshTenant(req);
    const store = await saveStore(req, mergeStore(storeOf(req), req.body || {}));
    // mirror name/logo into branding for surfaces that read it
    await query('UPDATE saas_tenants SET branding=$2 WHERE id=$1',
      [req.tenant.id, { ...(req.tenant.branding || {}),
        logo_url: store.brand.logo_url || null,
        name_ar: store.site.name_ar, name_en: store.site.name_en }]).catch(() => null);
    await audit(req, 'settings.storefront', { theme: store.theme });
    return storefrontOut(req);
  }));

  /* ---------- general ---------- */
  const generalOut = async (req) => {
    const s = settingsOf(req);
    const contact = { whatsapp: s.whatsapp || '', email: s.contact_email || '',
      phone: s.contact_phone || '' };
    return { ok: true, contact, hub_contact: contact,
      identity: { contact_email: contact.email, contact_phone: contact.phone,
        whatsapp: contact.whatsapp, tagline_ar: s.tagline_ar || '',
        city: s.city || '', address: s.address || '' },
      sections: await sectionsStatus(req), quality: await qualityOf(req) };
  };
  app.get('/settings/general', A(async (req) => { await freshTenant(req); return generalOut(req); }));
  app.put('/settings/general', A(async (req) => {
    manager(req); await freshTenant(req);
    const b = req.body || {};
    const c = b.hub_contact || b.contact || b;
    const patch = {};
    if (c.whatsapp !== undefined) {
      const wa = String(c.whatsapp || '').replace(/[^0-9]/g, '');
      if (wa && !/^[1-9][0-9]{7,14}$/.test(wa)) {
        S.fail(400, 'whatsapp must be an international number, digits only (e.g. 9665XXXXXXXX)');
      }
      patch.whatsapp = wa;
    }
    if (c.email !== undefined || c.contact_email !== undefined) {
      const em = S.clean(c.email ?? c.contact_email, 200) || '';
      if (em && !EMAIL_RE.test(em)) S.fail(400, 'invalid email');
      patch.contact_email = em;
    }
    if (c.phone !== undefined || c.contact_phone !== undefined) {
      const ph = String(c.phone ?? c.contact_phone ?? '').replace(/[^0-9+]/g, '');
      if (ph && !/^\+?[1-9][0-9]{7,14}$/.test(ph)) S.fail(400, 'invalid phone');
      patch.contact_phone = ph;
    }
    if (b.tagline_ar !== undefined) patch.tagline_ar = S.clean(b.tagline_ar, 300) || '';
    if (b.city !== undefined) patch.city = S.clean(b.city, 80) || '';
    if (b.address !== undefined) patch.address = S.clean(b.address, 300) || '';
    if (b.quality_threshold !== undefined) {
      const n = parseInt(b.quality_threshold, 10);
      if (!Number.isInteger(n) || n < 0 || n > 100) S.fail(400, 'quality_threshold must be 0..100');
      patch.quality_threshold = n;
    }
    await saveSettings(req, patch);
    await audit(req, 'settings.general', { keys: Object.keys(patch) });
    return generalOut(req);
  }));

  /* ---------- storage ---------- */
  const storageOut = async (req) => {
    const ST = require('../media/storage');
    const ready = await ST.isReady().catch(() => false);
    const usage = (await query(`SELECT
      count(*)::int AS items, coalesce(sum(bytes),0)::bigint AS bytes,
      count(*) FILTER (WHERE lifecycle_status='orphaned')::int AS orphan_items,
      coalesce(sum(bytes) FILTER (WHERE lifecycle_status='orphaned'),0)::bigint AS orphan_bytes
      FROM media_assets WHERE tenant_id=$1 AND deleted_at IS NULL`,
    [req.tenant.id])).rows[0];
    await require('../content/scope').ensureTenantContent({ query }, req.tenant.id)
      .catch(() => null);
    const pol = (await query(
      `SELECT media_auto_delete_days, media_notice_days, media_grace_hours
       FROM tenant_content_connections WHERE tenant_id=$1`, [req.tenant.id])
      .catch(() => ({ rows: [] }))).rows[0] || {};
    const limit = req.ent && req.ent.limits ? req.ent.limits.media_items : null;
    return { ok: true,
      upload: { ready, max_bytes: ST.MAX_BYTES, types: Object.keys(ST.TYPES),
        note_ar: ready ? 'الرفع يعمل على تخزين المنصة؛ ملفاتك منفصلة عن ملفات أي منشأة أخرى.'
          : 'الرفع غير مفعّل من المنصة حاليًا (مفاتيح التخزين عند إدارة المنصة، لا تُعرض هنا).' },
      usage: { items: usage.items, bytes: Number(usage.bytes),
        limit_items: limit, percent: limit ? Math.min(100,
          Math.round(usage.items / limit * 100)) : null },
      orphans: { items: usage.orphan_items, bytes: Number(usage.orphan_bytes) },
      policy: { auto_delete_days: pol.media_auto_delete_days || 30,
        notice_days: pol.media_notice_days == null ? 7 : pol.media_notice_days,
        grace_hours: pol.media_grace_hours == null ? 24 : pol.media_grace_hours } };
  };
  app.get('/settings/storage', A(async (req) => storageOut(req)));
  app.put('/settings/storage', A(async (req) => {
    manager(req);
    const b = req.body || {};
    const int = (k, lo, hi, dflt) => {
      if (b[k] === undefined) return dflt;
      const v = parseInt(b[k], 10);
      if (!Number.isInteger(v) || v < lo || v > hi) S.fail(400, `${k} must be ${lo}..${hi}`);
      return v;
    };
    const cur = (await storageOut(req)).policy;
    const policy = { auto_delete_days: int('auto_delete_days', 1, 365, cur.auto_delete_days),
      notice_days: int('notice_days', 0, 60, cur.notice_days),
      grace_hours: int('grace_hours', 0, 720, cur.grace_hours) };
    await require('../content/scope').ensureTenantContent({ query }, req.tenant.id);
    await query(`UPDATE tenant_content_connections
      SET media_auto_delete_days=$2, media_notice_days=$3, media_grace_hours=$4
      WHERE tenant_id=$1`,
    [req.tenant.id, policy.auto_delete_days, policy.notice_days, policy.grace_hours]);
    await audit(req, 'settings.storage_policy', policy);
    return storageOut(req);
  }));

  /* ---------- activity ---------- */
  const activityOut = async (req) => {
    const store = storeOf(req);
    return { ok: true, activity: store.activity, modules: store.modules,
      sections: store.sections, hidden_sections: store.hidden_sections,
      featured: store.featured, hero: store.hero, options: storeOptions(),
      presets: O.ACTIVITY_PRESETS };
  };
  app.get('/settings/activity', A(async (req) => { await freshTenant(req); return activityOut(req); }));
  app.put('/settings/activity', A(async (req) => {
    manager(req); await freshTenant(req);
    const b = req.body || {};
    const cur = storeOf(req);
    let input = { ...b };
    if (O.ACTIVITIES.includes(b.activity) && b.activity !== cur.activity && b.apply_preset) {
      const preset = O.ACTIVITY_PRESETS[b.activity];
      input = { ...input, modules: { ...preset.modules, ...(b.modules || {}) },
        sections: b.sections || preset.sections };
    }
    const store = mergeStore(cur, input);
    // featured slugs must be the tenant's own published items; unknown
    // ones are dropped and named, never silently kept as dead entries
    let unknown = [];
    if (Array.isArray(b.featured)) {
      const known = new Set((await query(
        `SELECT slug FROM orbit_products WHERE tenant_id=$1
         UNION SELECT slug FROM orbit_plans WHERE tenant_id=$1
         UNION SELECT slug FROM orbit_booking_services WHERE tenant_id=$1`,
        [req.tenant.id])).rows.map(r => r.slug));
      unknown = store.featured.filter(x => !known.has(x));
      store.featured = store.featured.filter(x => known.has(x));
    }
    await saveStore(req, store);
    await query('UPDATE saas_tenants SET activity=$2, updated_at=now() WHERE id=$1',
      [req.tenant.id, store.activity]);
    req.tenant.activity = store.activity;
    await audit(req, 'settings.activity', { activity: store.activity });
    return { ...(await activityOut(req)), unknown_featured: unknown };
  }));

  /* ---------- seo ---------- */
  const seoUrls = (req) => {
    const base = S.storefrontUrl(req.tenant);
    const root = req.tenant.custom_domain && req.tenant.domain_status === 'verified';
    return { page: base,
      sitemap: root ? `${base}/sitemap.xml` : `${base}/sitemap.xml`,
      robots: root ? `${base}/robots.txt` : `${base}/robots.txt`,
      llms: root ? `${base}/llms.txt` : `${base}/llms.txt` };
  };
  const seoOut = async (req) => {
    const store = storeOf(req);
    const legacy = settingsOf(req).seo || {};
    return { ok: true, seo: { ...store.seo, keywords: legacy.keywords || '' },
      urls: seoUrls(req) };
  };
  app.get('/settings/seo', A(async (req) => { await freshTenant(req); return seoOut(req); }));
  app.put('/settings/seo', A(async (req) => {
    manager(req); await freshTenant(req);
    const b = req.body || {};
    const seoIn = b.seo && typeof b.seo === 'object' ? b.seo : b;
    if (seoIn.canonical) {
      let u; try { u = new URL(String(seoIn.canonical)); } catch (_) { S.fail(400, 'canonical must be a valid https URL'); }
      if (u.protocol !== 'https:') S.fail(400, 'canonical must be https');
      const base = S.storefrontUrl(req.tenant);
      const ownHost = req.tenant.custom_domain && req.tenant.domain_status === 'verified'
        ? req.tenant.custom_domain : null;
      const okHost = u.hostname === ownHost
        || (u.hostname === S.BASE_DOMAIN()
          && (u.pathname === `/${req.tenant.slug}` || u.pathname.startsWith(`/${req.tenant.slug}/`)));
      if (!okHost) {
        S.fail(400, `canonical يجب أن يكون على صفحتك (${base}) أو دومينك الموثّق، لا على نطاق آخر`,
          'canonical_foreign');
      }
    }
    const store = mergeStore(storeOf(req), { seo: seoIn });
    await saveStore(req, store);
    if (seoIn.keywords !== undefined) {
      await saveSettings(req, { seo: { ...(settingsOf(req).seo || {}),
        keywords: S.clean(seoIn.keywords, 400) || '' } });
    }
    await audit(req, 'settings.seo', { robots_index: store.seo.robots_index });
    return seoOut(req);
  }));

  /* ---------- email ---------- */
  const emailOut = async (req) => {
    const e = emailSettingsOf(req);
    const sender = await senderState(req);
    const counts = (await query(`SELECT
      (SELECT count(*)::int FROM outbound_emails WHERE tenant_id=$1 AND status='sent') AS sent,
      (SELECT count(*)::int FROM outbound_emails WHERE tenant_id=$1 AND status='failed') AS failed,
      (SELECT count(*)::int FROM outbound_emails WHERE tenant_id=$1 AND status='skipped') AS skipped,
      (SELECT error FROM outbound_emails WHERE tenant_id=$1 AND status='failed'
        ORDER BY id DESC LIMIT 1) AS last_error`, [req.tenant.id])
      .catch(() => ({ rows: [{ sent: 0, failed: 0, skipped: 0, last_error: null }] }))).rows[0];
    const st = mailer().status();
    return { ok: true,
      status: { configured: sender.configured, sent: counts.sent,
        failed: counts.failed, skipped: counts.skipped,
        last_error: counts.last_error
          ? { reason: counts.last_error } : (st.lastError || null) },
      sender: { sender_name: e.sender_name, from: e.from,
        customer_from: e.customer_from, reply_to: e.reply_to,
        effective_from: sender.effective_from,
        effective_customer_from: sender.effective_customer_from,
        effective_reply_to: sender.reply_to,
        platform_domain: sender.platform_domain,
        domain_note_ar: sender.domain_note_ar },
      new_order_alert: await alertRule(req),
      inbound: { note_ar: 'ردود العملاء على رسائل طلباتك تصل إلى الطلب نفسه في لوحتك (الاستقبال عبر المنصة)، بشرط أن يرد العميل من بريده المسجل في الطلب.' } };
  };
  app.get('/settings/email', A(async (req) => { await freshTenant(req); return emailOut(req); }));
  app.put('/settings/email', A(async (req) => {
    manager(req); await freshTenant(req);
    const b = req.body || {};
    const cur = emailSettingsOf(req);
    const sender = await senderState(req);
    const next = { ...cur };
    if (b.sender_name !== undefined) next.sender_name = S.clean(b.sender_name, 120) || '';
    if (b.from !== undefined) next.from = checkFromDomain(req, S.clean(b.from, 200) || '', sender.platform_domain);
    if (b.customer_from !== undefined) {
      next.customer_from = checkFromDomain(req, S.clean(b.customer_from, 200) || '', sender.platform_domain);
    }
    if (b.reply_to !== undefined) {
      const r = S.clean(b.reply_to, 200) || '';
      if (r && !EMAIL_RE.test(r)) S.fail(400, 'reply-to must be an email address');
      next.reply_to = r;
    }
    let alert = null;
    const alertIn = b.new_order_alert || (b.alert_enabled !== undefined
      ? { enabled: b.alert_enabled, emails: b.alert_emails } : null);
    if (alertIn) {
      const emails = [...new Set((Array.isArray(alertIn.emails)
        ? alertIn.emails : String(alertIn.emails || '').split(/[\s,]+/))
        .map(x => String(x).trim().toLowerCase()).filter(Boolean))].slice(0, 10);
      for (const em of emails) if (!EMAIL_RE.test(em)) S.fail(400, `invalid email ${em}`);
      alert = { enabled: alertIn.enabled !== false, emails };
      next.new_order_alert = alert;
    }
    await saveSettings(req, { email: next,
      ...(alert ? { notifications: { ...(settingsOf(req).notifications || {}),
        new_order: alert.enabled, notify_email: alert.emails[0] || '' } } : {}) });
    if (alert) await saveAlertRule(req, alert);
    await audit(req, 'settings.email', { from_set: !!next.from,
      customer_from_set: !!next.customer_from, reply_to_set: !!next.reply_to,
      alert: alert ? { enabled: alert.enabled, emails: alert.emails.length } : undefined });
    return emailOut(req);
  }));
  app.get('/settings/email-events', A(async (req) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 100);
    const rows = (await query(
      `SELECT e.id, e.type, e.recipient, e.subject, e.occurred_at, e.received_at,
         e.submission_id, e.outbound_id, s.ref_code
       FROM email_events e
       LEFT JOIN form_submissions s ON s.id=e.submission_id AND s.tenant_id=$1
       WHERE e.tenant_id=$1 ORDER BY e.id DESC LIMIT $2`,
      [req.tenant.id, limit]).catch(() => ({ rows: [] }))).rows;
    return { ok: true, items: rows.map(r => ({ id: Number(r.id), type: r.type,
      recipient: r.recipient, subject: r.subject,
      at: r.occurred_at || r.received_at,
      request: r.submission_id ? { id: Number(r.submission_id), ref_code: r.ref_code } : null,
      outbound_id: r.outbound_id ? Number(r.outbound_id) : null })) };
  }));
  app.post('/settings/email/test', A(async (req) => {
    manager(req); await freshTenant(req);
    const to = S.clean((req.body || {}).to, 200) || req.tenantUser.email;
    if (!EMAIL_RE.test(to)) S.fail(400, 'a valid recipient email is required');
    const sender = await senderState(req);
    const r = await sendMail({ to,
      subject: `رسالة اختبار من ${req.tenant.name}`,
      text: 'وصلت رسالة الاختبار من إعدادات بريد منشأتك على NX Orbit. البريد يعمل.',
      html: '<p dir="rtl">وصلت رسالة الاختبار من إعدادات بريد منشأتك على NX Orbit. البريد يعمل.</p>',
      from: sender.effective_from || undefined,
      replyTo: sender.reply_to || undefined })
      .catch((e) => ({ ok: false, error: e.message }));
    await audit(req, 'settings.email_test', { to, ok: !!r.ok });
    if (!r.ok) {
      S.fail(502, r.error || (r.skipped
        ? 'إرسال البريد غير مفعّل من المنصة حاليًا (لا مفتاح مزود)' : 'فشل الإرسال'),
        'mail_failed');
    }
    return { ok: true, to, error: null };
  }));

  /* ---------- leads intake ---------- */
  const leadsIntakeOf = (req) => ({ ...LEADS_DEFAULTS,
    ...(settingsOf(req).leads_intake || {}) });
  app.get('/settings/leads-intake', A(async (req) => {
    await freshTenant(req);
    return { ok: true, ...leadsIntakeOf(req), defaults: LEADS_DEFAULTS };
  }));
  app.put('/settings/leads-intake', A(async (req) => {
    manager(req); await freshTenant(req);
    const b = req.body || {};
    const next = { ...leadsIntakeOf(req) };
    const lim = { max_submissions_per_10min: [1, 100], min_fill_ms: [0, 30000],
      duplicate_window_days: [1, 365], whatsapp_ref_days: [1, 365] };
    for (const [k, [lo, hi]] of Object.entries(lim)) {
      if (b[k] === undefined) continue;
      const n = Number(b[k]);
      if (!Number.isInteger(n) || n < lo || n > hi) {
        S.fail(400, `${k} must be an integer between ${lo} and ${hi}`);
      }
      next[k] = n;
    }
    await saveSettings(req, { leads_intake: next,
      leads: { ...(settingsOf(req).leads || {}),
        dedupe_days: next.duplicate_window_days } });
    await audit(req, 'settings.leads_intake', next);
    return { ok: true, ...next, defaults: LEADS_DEFAULTS };
  }));

  /* ---------- security policy ---------- */
  const securityOut = (req) => ({ ok: true, policy: securityOf(settingsOf(req)),
    defaults: SECURITY_DEFAULTS, limits: SECURITY_LIMITS,
    two_factor: { available: false,
      note_ar: 'التحقق بخطوتين لحسابات المنشآت غير متاح بعد؛ الحماية الحالية: مهلة خمول الجلسة وقفل الحساب بعد محاولات فاشلة، وتعمل فعليًا من هذه الصفحة.' } });
  app.get('/settings/security', A(async (req) => { await freshTenant(req); return securityOut(req); }));
  app.put('/settings/security', A(async (req) => {
    manager(req); await freshTenant(req);
    const b = req.body || {};
    const next = { ...securityOf(settingsOf(req)) };
    for (const k of Object.keys(SECURITY_LIMITS)) {
      if (b[k] === undefined) continue;
      const n = parseInt(b[k], 10);
      const [lo, hi] = SECURITY_LIMITS[k];
      if (!Number.isInteger(n) || n < lo || n > hi) S.fail(400, `${k} must be ${lo}..${hi}`);
      next[k] = n;
    }
    await saveSettings(req, { security: { ...(settingsOf(req).security || {}), ...next } });
    await audit(req, 'settings.security', next);
    return securityOut(req);
  }));

  /* ---------- secret reveal (password + attempt limit + audit) ---------- */
  const revealAttempts = new Map();
  app.post('/settings/secrets/reveal', A(async (req) => {
    manager(req);
    const b = req.body || {};
    const key = `${req.tenant.id}:${req.tenantUser.id}`;
    const now = Date.now();
    const recent = (revealAttempts.get(key) || []).filter(t => now - t < 15 * 60e3);
    if (recent.length >= 10) {
      throw new HttpError(429, 'too many reveal attempts; wait 15 minutes', 'rate_limited');
    }
    const row = (await query(
      'SELECT password_hash FROM saas_tenant_users WHERE id=$1 AND tenant_id=$2',
      [req.tenantUser.id, req.tenant.id])).rows[0];
    const ok = row && await verifyPassword(String(b.password || ''), row.password_hash)
      .catch(() => false);
    if (!ok) {
      recent.push(now); revealAttempts.set(key, recent);
      await audit(req, 'secret.reveal_denied', { id: String(b.id || '') });
      throw new HttpError(401, 'password is incorrect', 'bad_credentials');
    }
    const actor = { type: 'user', id: `tenant-user:${req.tenantUser.id}`,
      label: `tenant:${req.tenantUser.email}`, roles: [req.tenantUser.role],
      permissions: new Set(['content.manage', 'settings.manage']),
      tenant_id: Number(req.tenant.id), tenantUserId: Number(req.tenantUser.id),
      tenantAudit: true };
    return require('../content/connections').revealTenantSecret(actor, b.id);
  }));

  /* ---------- page health (admin health contract, tenant page) ---------- */
  app.get('/health', A(async (req) => healthOf(req)));

  /* ---------- grouped (legacy frame; merge-only) ---------- */
  app.get('/settings/grouped', A(async (req) => {
    await freshTenant(req);
    const s = settingsOf(req); const store = storeOf(req);
    const { trackingOf } = require('./integrations-panel');
    const tr = trackingOf(s);
    return { ok: true, settings: {
      identity: { contact_email: s.contact_email || '', contact_phone: s.contact_phone || '',
        whatsapp: s.whatsapp || '', tagline_ar: s.tagline_ar || '',
        city: s.city || '', address: s.address || '' },
      notifications: s.notifications || { new_order: true, new_inquiry: true,
        new_booking: true, daily_summary: false, notify_email: '' },
      email: emailSettingsOf(req),
      leads: { dedupe_days: leadsIntakeOf(req).duplicate_window_days,
        auto_reply: !!(s.leads && s.leads.auto_reply) },
      leads_intake: leadsIntakeOf(req),
      tracking: tr,
      pixels: Object.fromEntries(Object.keys(require('../../core/site-settings').PIXEL_FORMATS)
        .map(k => [k, (s.pixels || {})[k] || ''])),
      seo: { ...store.seo, keywords: (s.seo || {}).keywords || '' },
      activity: { type: store.activity, modules: store.modules,
        sections: store.sections, hidden_sections: store.hidden_sections,
        featured: store.featured, hero: store.hero },
      storefront: store,
      security: securityOf(s),
      knowledge: s.knowledge || { facts: '', faq: '' },
      commission_rules: s.commission_rules || { rate: 10, type: 'percent',
        fixed_amount: 0, scope: 'all', first_payment_only: false,
        min_payment: 0, holding_days: 0, approval: 'manual', public_note: '' },
      finance_rules: s.finance_rules || { min_net_payment: 0,
        default_currency: 'SAR', four_eyes: false },
      tracking_policy: { session_minutes: tr.session_minutes,
        suspicious_per_hour: tr.suspicious_clicks_per_hour,
        cookie_days: tr.visitor_cookie_days, first_touch: true },
    } };
  }));
  app.put('/settings/grouped', A(async (req) => {
    manager(req); await freshTenant(req);
    const b = req.body || {};
    const s = settingsOf(req);
    const patch = {};
    // Every group merges into its live home; nothing outside the sent
    // groups is touched, and no group save wipes another group's keys.
    if (b.identity) {
      if (b.identity.contact_email !== undefined) patch.contact_email = S.clean(b.identity.contact_email, 200) || '';
      if (b.identity.contact_phone !== undefined) patch.contact_phone = S.clean(b.identity.contact_phone, 40) || '';
      if (b.identity.whatsapp !== undefined) patch.whatsapp = String(b.identity.whatsapp || '').replace(/[^0-9]/g, '');
      if (b.identity.tagline_ar !== undefined) patch.tagline_ar = S.clean(b.identity.tagline_ar, 300) || '';
      if (b.identity.city !== undefined) patch.city = S.clean(b.identity.city, 80) || '';
      if (b.identity.address !== undefined) patch.address = S.clean(b.identity.address, 300) || '';
    }
    if (b.notifications) patch.notifications = { ...(s.notifications || {}),
      ...Object.fromEntries(Object.entries(b.notifications)
        .filter(([k]) => ['new_order', 'new_inquiry', 'new_booking',
          'daily_summary', 'notify_email'].includes(k))) };
    if (b.email) patch.email = { ...(s.email || {}),
      ...(b.email.sender_name !== undefined ? { sender_name: S.clean(b.email.sender_name, 120) || '' } : {}),
      ...(b.email.reply_to !== undefined ? { reply_to: S.clean(b.email.reply_to, 200) || '' } : {}) };
    if (b.leads) {
      patch.leads = { ...(s.leads || {}),
        ...(b.leads.dedupe_days !== undefined
          ? { dedupe_days: Math.min(365, Math.max(0, parseInt(b.leads.dedupe_days, 10) || 30)) } : {}),
        ...(b.leads.auto_reply !== undefined ? { auto_reply: !!b.leads.auto_reply } : {}) };
      if (patch.leads.dedupe_days !== undefined) {
        patch.leads_intake = { ...leadsIntakeOf(req),
          duplicate_window_days: Math.max(1, patch.leads.dedupe_days) };
      }
    }
    if (b.tracking || b.tracking_policy) {
      const { trackingOf } = require('./integrations-panel');
      const cur = trackingOf(s);
      const t = b.tracking || {}; const tp = b.tracking_policy || {};
      const next = { ...cur,
        ...(t.attribution_days !== undefined ? { attribution_days: Math.min(365, Math.max(1, parseInt(t.attribution_days, 10) || 90)) } : {}),
        ...(t.session_minutes ?? tp.session_minutes) !== undefined
          ? { session_minutes: Math.min(240, Math.max(5, parseInt(t.session_minutes ?? tp.session_minutes, 10) || 30)) } : {},
        ...((t.suspicious_clicks_per_hour ?? tp.suspicious_per_hour) !== undefined
          ? { suspicious_clicks_per_hour: Math.min(1000, Math.max(3, parseInt(t.suspicious_clicks_per_hour ?? tp.suspicious_per_hour, 10) || 20)) } : {}),
        ...((t.visitor_cookie_days ?? tp.cookie_days) !== undefined
          ? { visitor_cookie_days: Math.min(395, Math.max(30, parseInt(t.visitor_cookie_days ?? tp.cookie_days, 10) || 180)) } : {}) };
      patch.tracking = { ...(s.tracking || {}), ...next };
      if (next.attribution_days !== cur.attribution_days) {
        patch.affiliate = { ...(s.affiliate || {}), cookie_days: next.attribution_days };
      }
    }
    let store = storeOf(req);
    let storeDirty = false;
    if (b.seo) { store = mergeStore(store, { seo: b.seo }); storeDirty = true;
      if (b.seo.keywords !== undefined) patch.seo = { ...(s.seo || {}),
        keywords: S.clean(b.seo.keywords, 400) || '' }; }
    if (b.activity) {
      store = mergeStore(store, { activity: b.activity.type || b.activity.activity,
        modules: b.activity.modules, sections: b.activity.sections,
        hidden_sections: b.activity.hidden_sections,
        featured: b.activity.featured, hero: b.activity.hero,
        modules_order: undefined });
      if (b.activity.modules_order && !b.activity.sections) {
        const order = String(b.activity.modules_order).split(/[\s,]+/)
          .filter(x => O.SECTIONS.includes(x));
        if (order.length) store.sections = [...new Set(order),
          ...O.SECTIONS.filter(x => !order.includes(x))];
      }
      storeDirty = true;
    }
    if (b.storefront) { store = mergeStore(store, b.storefront); storeDirty = true; }
    if (storeDirty) { contrastGuard(store); patch.store = store; }
    if (b.security) {
      const next = { ...securityOf(s) };
      if (b.security.session_hours !== undefined) {
        next.idle_minutes = Math.min(10080, Math.max(15,
          (parseInt(b.security.session_hours, 10) || 24) * 60));
      }
      if (b.security.idle_minutes !== undefined) next.idle_minutes = parseInt(b.security.idle_minutes, 10) || next.idle_minutes;
      if (b.security.lock_after !== undefined) next.lock_after = Math.min(20, Math.max(3, parseInt(b.security.lock_after, 10) || 5));
      if (b.security.lock_minutes !== undefined) next.lock_minutes = Math.min(1440, Math.max(1, parseInt(b.security.lock_minutes, 10) || 15));
      patch.security = { ...(s.security || {}), ...next };
    }
    if (b.knowledge) patch.knowledge = { ...(s.knowledge || {}),
      ...(b.knowledge.facts !== undefined ? { facts: S.clean(b.knowledge.facts, 20000) || '' } : {}),
      ...(b.knowledge.faq !== undefined ? { faq: S.clean(b.knowledge.faq, 20000) || '' } : {}) };
    if (b.commission_rules) patch.commission_rules = { ...(s.commission_rules || {}),
      ...b.commission_rules };
    if (b.finance_rules) {
      patch.finance_rules = { ...(s.finance_rules || {}), ...b.finance_rules };
      patch.finance = { ...(s.finance || {}),
        ...(b.finance_rules.min_net_payment !== undefined
          ? { min_success_payment: Math.max(0, Number(b.finance_rules.min_net_payment) || 0) } : {}),
        ...(b.finance_rules.default_currency !== undefined
          ? { default_currency: S.clean(b.finance_rules.default_currency, 8) || 'SAR' } : {}),
        ...(b.finance_rules.four_eyes !== undefined
          ? { four_eyes: !!b.finance_rules.four_eyes } : {}) };
    }
    await saveSettings(req, patch);
    await audit(req, 'settings.grouped', { groups: Object.keys(b) });
    return { ok: true };
  }));
}

async function healthOf(req) {
  const fresh = await freshTenant(req);
  const tid = req.tenant.id;
  const counts = (await query(`SELECT
    (SELECT count(*)::int FROM orbit_products WHERE tenant_id=$1 AND status='published') AS published_items,
    (SELECT count(*)::int FROM orbit_plans WHERE tenant_id=$1 AND status='published') AS published_plans,
    (SELECT count(*)::int FROM content_items WHERE tenant_id=$1 AND status='published') AS published_content,
    (SELECT count(*)::int FROM content_items WHERE tenant_id=$1 AND status='failed') AS failed_content,
    (SELECT count(*)::int FROM orbit_orders WHERE tenant_id=$1
      AND fulfillment_status='awaiting_payment') AS awaiting_payment`,
  [tid])).rows[0];
  const checks = [];
  const add = (key, label, state, detail) => checks.push({ key, label, state, detail });

  const suspended = fresh.status === 'suspended';
  add('page', 'صفحة منشأتك منشورة', suspended ? 'bad' : 'ok',
    suspended ? 'موقوفة: اشتراكك موقوف لفاتورة غير مدفوعة، فلا تظهر صفحتك للعملاء حتى تسددها من الفوترة.'
      : `تعمل على ${S.storefrontUrl(fresh)}`);

  if (!fresh.custom_domain) {
    add('domain', 'الدومين الخاص', 'todo',
      'غير مربوط؛ صفحتك على رابط المنصة. اربط دومينك من إعدادات الدومين متى شئت.');
  } else if (fresh.domain_status !== 'verified') {
    add('domain', 'الدومين الخاص', 'warn',
      `${fresh.custom_domain} مربوط لكن ملكيته غير موثّقة بعد؛ أكمل سجل TXT ثم اضغط التحقق.`);
  } else {
    let dnsOk = false; let dnsDetail = '';
    try {
      const [a, cname] = await Promise.all([
        dns.resolve4(fresh.custom_domain).catch(() => []),
        dns.resolveCname(fresh.custom_domain).catch(() => [])]);
      dnsOk = a.length > 0 || cname.length > 0;
      dnsDetail = dnsOk ? `${fresh.custom_domain} موثّق ويشير إلى المنصة.`
        : `${fresh.custom_domain} موثّق لكن لا سجل A/CNAME ظاهر له الآن؛ راجع DNS عند مزودك.`;
    } catch (_) { dnsDetail = `تعذر فحص DNS لـ ${fresh.custom_domain} الآن.`; }
    add('domain', 'الدومين الخاص', dnsOk ? 'ok' : 'warn', dnsDetail);
  }

  const B = require('./billing');
  const tap = B.presentTenantTap(fresh);
  if (tap.enabled && tap.ready[tap.mode]) {
    add('payments', 'دفع المتجر (Tap الخاص بك)', 'ok',
      `مفعّل ببيئة ${tap.mode === 'live' ? 'حقيقية' : 'تجريبية'} ومفاتيحها جاهزة.`);
  } else if (tap.enabled) {
    add('payments', 'دفع المتجر (Tap الخاص بك)', 'bad',
      `مفعّل ببيئة ${tap.mode === 'live' ? 'حقيقية' : 'تجريبية'} لكن مفاتيحها ناقصة؛ لن يكتمل دفع حتى تكملها.`);
  } else {
    add('payments', 'دفع المتجر (Tap الخاص بك)', 'todo',
      'غير مفعّل؛ طلباتك تُحفظ بانتظار الدفع ولا تُدفع إلكترونيًا.');
  }

  const conn = (await query(
    `SELECT buffer_api_key_sealed, buffer_channels, buffer_sync_error,
       buffer_paused_until FROM tenant_content_connections WHERE tenant_id=$1`,
    [tid]).catch(() => ({ rows: [] }))).rows[0] || {};
  const channels = Array.isArray(conn.buffer_channels) ? conn.buffer_channels : [];
  const disconnected = channels.filter(c => c && c.disconnected);
  if (!conn.buffer_api_key_sealed) {
    add('buffer', 'نشر السوشال عبر Buffer', 'todo',
      'غير مربوط؛ منشوراتك تُجهّز في اللوحة ولا تُنشر تلقائيًا.');
  } else if (disconnected.length) {
    add('buffer', 'نشر السوشال عبر Buffer', 'warn',
      `قنوات مفصولة في Buffer: ${disconnected.map(c => c.service || c.name || 'قناة').join('، ')}. أعد ربطها من Buffer.`);
  } else if (conn.buffer_paused_until && new Date(conn.buffer_paused_until) > new Date()) {
    add('buffer', 'نشر السوشال عبر Buffer', 'warn',
      'المزامنة متوقفة مؤقتًا بعد بلوغ حد Buffer؛ تعود تلقائيًا.');
  } else {
    add('buffer', 'نشر السوشال عبر Buffer', 'ok',
      channels.length ? `${channels.filter(c => c.enabled).length} قناة مفعّلة للنشر.`
        : 'مربوط؛ اختر قنوات النشر من صفحة السوشال.');
  }

  add('catalogue', 'عناصر منشورة للعملاء',
    counts.published_items + counts.published_plans > 0 ? 'ok' : 'todo',
    counts.published_items + counts.published_plans > 0
      ? `${counts.published_items} منتج/خدمة و${counts.published_plans} باقة منشورة.`
      : 'لا عناصر منشورة بعد؛ صفحتك بلا ما يُطلب منها.');
  add('content', 'المحتوى المنشور', counts.failed_content > 0 ? 'warn'
      : counts.published_content > 0 ? 'ok' : 'todo',
    counts.failed_content > 0
      ? `${counts.published_content} منشور، و${counts.failed_content} عنصر فشل نشره — راجعه في المحتوى.`
      : counts.published_content > 0 ? `${counts.published_content} عنصر منشور.`
        : 'لا محتوى منشور بعد.');

  const trialLeft = fresh.trial_ends_at
    ? Math.ceil((new Date(fresh.trial_ends_at) - Date.now()) / 864e5) : null;
  if (suspended) {
    add('billing', 'اشتراكك في المنصة', 'bad',
      'موقوف لفاتورة غير مدفوعة؛ سددها من الفوترة لتعود صفحتك ولوحتك كاملة.');
  } else if (fresh.status === 'past_due') {
    add('billing', 'اشتراكك في المنصة', 'warn',
      'فاتورة مستحقة في فترة السماح؛ سددها قبل الإيقاف.');
  } else if (fresh.status === 'trial') {
    add('billing', 'اشتراكك في المنصة', trialLeft != null && trialLeft <= 3 ? 'warn' : 'ok',
      trialLeft != null && trialLeft > 0
        ? `فترة تجريبية، باقي ${trialLeft} يوم.`
        : 'انتهت الفترة التجريبية؛ اختر باقة للاستمرار.');
  } else {
    add('billing', 'اشتراكك في المنصة', 'ok', 'اشتراكك فعّال.');
  }

  const lastRuns = (await query(
    `SELECT DISTINCT ON (stream) stream, status, error, created_at, finished_at
     FROM content_runs WHERE tenant_id=$1
     ORDER BY stream, created_at DESC`, [tid]).catch(() => ({ rows: [] }))).rows
    .map(r => ({ stream: r.stream, status: r.status, error: r.error,
      at: r.finished_at || r.created_at }));
  const recentErrors = [];
  const failedHooks = (await query(
    `SELECT d.event_type, d.last_error, d.created_at FROM webhook_deliveries d
     JOIN webhook_endpoints e ON e.id=d.endpoint_id
     WHERE e.tenant_id=$1 AND d.status='failed'
     ORDER BY d.id DESC LIMIT 5`, [tid]).catch(() => ({ rows: [] }))).rows;
  for (const r of failedHooks) recentErrors.push({ source: 'webhook',
    label_ar: `فشل إرسال Webhook (${r.event_type})`,
    error: r.last_error, at: r.created_at });
  const failedMail = (await query(
    `SELECT error, created_at FROM outbound_emails
     WHERE tenant_id=$1 AND status='failed' ORDER BY id DESC LIMIT 5`,
    [tid]).catch(() => ({ rows: [] }))).rows;
  for (const r of failedMail) recentErrors.push({ source: 'email',
    label_ar: 'فشل إرسال بريد', error: r.error, at: r.created_at });
  const failedRuns = (await query(
    `SELECT stream, error, created_at FROM content_runs
     WHERE tenant_id=$1 AND status='failed' ORDER BY id DESC LIMIT 5`,
    [tid]).catch(() => ({ rows: [] }))).rows;
  for (const r of failedRuns) recentErrors.push({ source: 'content',
    label_ar: `فشل تشغيل محتوى (${r.stream})`, error: r.error, at: r.created_at });
  recentErrors.sort((a, b) => new Date(b.at) - new Date(a.at));

  return { ok: true, checks,
    summary: { problems: checks.filter(c => c.state === 'bad').length,
      attention: checks.filter(c => ['warn', 'todo'].includes(c.state)).length },
    checked_at: new Date().toISOString(),
    last_runs: lastRuns, recent_errors: recentErrors.slice(0, 10),
    counts, tenant: S.presentTenant(fresh) };
}

module.exports = { mount, securityOf, SECURITY_DEFAULTS, SECURITY_LIMITS,
  LEADS_DEFAULTS, _setSendForTest, healthOf };
