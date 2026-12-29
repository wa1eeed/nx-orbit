/* NX Orbit subscriber panel at /app (multi-tenant SaaS).
 * Vanilla JS, no build step. DOM built with createElement/textContent only:
 * no server or user data is ever parsed as HTML.
 * The panel mirrors the super-admin dashboard, scoped to the subscriber's
 * business: overview statistics, content (blog/calendar/social/media),
 * sales (orders, services, products, subscriptions, bookings, leads,
 * customers), marketing (analytics, tracking links, campaigns,
 * verification), affiliate partners, finance, subscription billing,
 * assistant (MCP) connections, team, custom domain and settings.
 * Every module outside the plan stays visible with a lock + upgrade
 * prompt (features are selling points, never hidden); the server enforces
 * the same gate with 403 {code:'upgrade_required', module}.
 * Username = tenant slug: the subscriber page is orbit.nx.sa/{username}. */
(() => {
  'use strict';
  const $app = document.getElementById('app');
  const DOMAIN = 'orbit.nx.sa';
  const THEME_KEY = 'orbit-app-theme';
  const theme = () => { try { return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'; } catch (_) { return 'light'; } };
  const applyTheme = (t) => { document.documentElement.dataset.appTheme = t; document.documentElement.style.colorScheme = t; };
  applyTheme(theme());
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    add(el, kids);
    return el;
  }
  function add(el, kids) {
    for (const k of kids.flat(Infinity)) {
      if (k == null || k === false) continue;
      el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
    }
    return el;
  }
  const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
  const SVGNS = 'http://www.w3.org/2000/svg';
  function icon(name, cls) {
    const s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('class', 'icon ' + (cls || '')); s.setAttribute('aria-hidden', 'true');
    const u = document.createElementNS(SVGNS, 'use');
    u.setAttribute('href', `/admin/_a/vendor/icons.svg?v=9#${name}`); s.appendChild(u); return s;
  }
  function themeIcon(dark) {
    const s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('class', 'icon'); s.setAttribute('aria-hidden', 'true');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
    s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    const p = document.createElementNS(SVGNS, 'path');
    p.setAttribute('d', dark
      ? 'M12 3v2m0 14v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M3 12h2m14 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4'
      : 'M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z');
    s.appendChild(p);
    if (dark) { const c = document.createElementNS(SVGNS, 'circle');
      c.setAttribute('cx', '12'); c.setAttribute('cy', '12'); c.setAttribute('r', '4'); s.appendChild(c); }
    return s;
  }
  function themeToggleBtn() {
    const dark = theme() === 'dark';
    const label = dark ? 'الوضع الفاتح' : 'الوضع الداكن';
    return h('button', { class: 'tb-btn', type: 'button', 'aria-label': label, title: label,
      'aria-pressed': dark ? 'true' : 'false',
      onclick: () => { const next = theme() === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem(THEME_KEY, next); } catch (_) {}
        applyTheme(next); route(); } }, themeIcon(dark));
  }
  const num = (n) => Number(n || 0).toLocaleString('ar-SA-u-nu-latn');
  const fmtDate = (v) => (v ? new Date(v).toLocaleString('ar-SA-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
  const fmtDay = (v) => (v ? new Date(v).toLocaleDateString('ar-SA-u-nu-latn', { dateStyle: 'medium' }) : '—');
  const groupDigits = (str) => { const [i, d] = String(str).split('.'); const neg = i.startsWith('-');
    const g = i.replace('-', '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + g + (d && !/^0+$/.test(d) ? '.' + d : ''); };
  function moneyEl(v, cur) {
    if (v == null || v === '') return '—';
    const c = String(cur || 'SAR').toUpperCase();
    return h('span', { class: 'money' }, h('bdi', null, groupDigits(v)),
      c === 'SAR' ? icon('riyal', 'sar') : ' ' + c);
  }
  function toast(msg, isErr) {
    let box = document.querySelector('.toast-region');
    if (!box) { box = h('div', { class: 'toast-region', 'aria-live': 'polite' }); document.body.appendChild(box); }
    clear(box).appendChild(h('div', { class: 'toast' + (isErr ? ' err' : ''), role: isErr ? 'alert' : 'status' }, msg));
    setTimeout(() => clear(box), isErr ? 7000 : 4000);
  }
  const copyBtn = (text, label) => h('button', { class: 'btn sm', type: 'button',
    onclick: async () => {
      try { await navigator.clipboard.writeText(text); toast('نُسخ الرابط.'); }
      catch (_) { toast('تعذّر النسخ التلقائي؛ انسخه يدويًا.', true); }
    } }, icon('copy'), label || 'نسخ');
  class ApiError extends Error {
    constructor(j, status) { super((j && (j.error || j.message)) || `HTTP ${status}`);
      this.code = j && j.code; this.module = (j && j.details && j.details.module) || (j && j.module);
      this.status = status; this.data = j; }
  }
  async function api(method, path, body) {
    let r;
    try {
      r = await fetch(path, { method, credentials: 'same-origin',
        headers: body !== undefined ? { 'content-type': 'application/json' } : {},
        body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (_) { const e = new Error('تعذّر الاتصال بالخادم. تحقق من اتصالك ثم حاول مرة أخرى.'); e.network = true; throw e; }
    let j = {};
    try { j = await r.json(); } catch (_) { j = { error: `HTTP ${r.status}` }; }
    if (!r.ok || j.ok === false) throw new ApiError(j, r.status);
    return j;
  }
  const ERR_AR = {
    upgrade_required: 'هذه الوحدة غير مفعلة في باقتك الحالية. رقِّ باقتك لتفعيلها.',
    bad_credentials: 'البريد أو كلمة المرور غير صحيحة.',
    slug_taken: 'اسم المستخدم هذا مستخدم من منشأة أخرى. جرّب اسمًا مختلفًا.',
    reserved_slug: 'اسم المستخدم هذا محجوز للنظام. اختر اسمًا آخر.',
    invalid_slug: 'اسم المستخدم غير صالح: حروف إنجليزية صغيرة وأرقام وشرطات فقط، من 3 إلى 31 حرفًا.',
    tenant_suspended: 'حساب منشأتك موقوف بسبب فاتورة غير مدفوعة. ادفعها من قسم الفوترة لإعادة التفعيل.',
    trial_expired: 'انتهت فترتك التجريبية. اختر باقة من قسم الفوترة للمتابعة.',
    limit_reached: 'وصلت إلى حد باقتك الحالي. رقِّ باقتك لإضافة المزيد.',
    payment_not_configured: 'الدفع الإلكتروني غير مفعّل بعد. الفاتورة محفوظة بانتظار الدفع.',
    forbidden_role: 'هذا القسم متاح لمالك المنشأة والمديرين فقط.',
    weak_password: 'كلمة المرور ضعيفة: 10 أحرف على الأقل، وليست شائعة، ولا تحتوي اسم بريدك.',
    already_subscribed: 'هذه باقتك الحالية بالفعل في الفترة الجارية.',
    invite_expired: 'انتهت صلاحية الدعوة. اطلب دعوة جديدة من مالك المنشأة.',
    invite_invalid: 'رابط الدعوة غير صالح أو استُخدم من قبل.',
    reset_expired: 'انتهت صلاحية رابط إعادة التعيين. اطلب رابطًا جديدًا.',
    reset_invalid: 'رابط إعادة التعيين غير صالح أو استُخدم من قبل.',
    domain_taken: 'هذا الدومين مربوط بمنشأة أخرى بالفعل.',
    invalid_domain: 'أدخل دومينًا صحيحًا مثل shop.example.sa',
    ai_key_missing: 'اربط مفتاح الذكاء حقك أولًا عشان تشتغل محادثة التصميم.',
    ai_key_invalid: 'المفتاح مرفوض من المزود. تأكد منه ومن اسم النموذج ثم حاول مرة أخرى.',
  };
  const errText = (e) => (e && ERR_AR[e.code]) || (e && e.message) || 'حدث خطأ غير متوقع. حاول مرة أخرى.';
  const errBox = (e) => h('div', { class: 'alert err', role: 'alert' }, errText(e));
  const itemsOf = (d, ...keys) => {
    if (Array.isArray(d)) return d;
    for (const k of ['items', ...keys]) if (d && Array.isArray(d[k])) return d[k];
    return [];
  };
  const nameOf = (x) => (x && (x.name_ar || x.name || x.title_ar || x.title || x.slug)) || '—';
  const priceOf = (x) => (x.price_amount != null ? x.price_amount : x.price != null ? x.price
    : x.price_monthly != null ? x.price_monthly : x.total != null ? x.total : x.amount);
  const STATUS_AR = { draft: 'مسودة', published: 'منشورة', archived: 'مؤرشفة', active: 'نشط',
    suspended: 'موقوف', trial: 'تجريبي', past_due: 'متأخر السداد', cancelled: 'ملغي', canceled: 'ملغي',
    new: 'جديد', pending: 'بانتظار التأكيد', confirmed: 'مؤكد', completed: 'مكتمل', delivered: 'تم التسليم',
    in_progress: 'قيد التنفيذ', awaiting_payment: 'بانتظار الدفع', paid: 'مدفوع', failed: 'فشل',
    refunded: 'مسترد', attended: 'حضر', no_show: 'لم يحضر', expired: 'منتهي', open: 'مفتوح',
    closed: 'مغلق', planned: 'مخطط', scheduled: 'مجدول', issued: 'مُصدرة', void: 'ملغاة',
    partially_paid: 'مدفوعة جزئيًا', shipped: 'تم الشحن', waiting_customer: 'بانتظار العميل',
    contacted: 'تم التواصل', qualified: 'مؤهل', unqualified: 'غير مؤهل', converted: 'تحوّل لعميل',
    lost: 'خسرناه', spam: 'مزعج', approved: 'معتمد', rejected: 'مرفوض', paused: 'متوقف',
    ended: 'منتهية', disabled: 'معطّل', verified: 'موثّق', none: 'غير مربوط',
    accepted: 'قُبلت', revoked: 'أُلغيت', owner: 'مالك', admin: 'مدير', staff: 'موظف' };
  const statusBadge = (s) => {
    const tone = ['published', 'active', 'confirmed', 'completed', 'delivered', 'paid', 'attended',
      'verified', 'approved', 'converted', 'qualified'].includes(s) ? ' ok'
      : ['suspended', 'cancelled', 'canceled', 'failed', 'refunded', 'expired', 'no_show',
        'void', 'rejected', 'spam', 'disabled', 'revoked'].includes(s) ? ' bad'
      : ['draft', 'pending', 'awaiting_payment', 'trial', 'past_due', 'new', 'planned',
        'scheduled', 'issued', 'partially_paid'].includes(s) ? ' warn' : '';
    return h('span', { class: 'badge' + tone }, STATUS_AR[s] || s || '—');
  };
  const MODULES = [
    { key: 'services', label: 'الخدمات', icon: 'clipboard-list', href: '#/services',
      desc: 'خدماتك بأسعارها وحالتها، تظهر لعملائك عند نشرها.' },
    { key: 'digital', label: 'المنتجات الرقمية', icon: 'download', href: '#/services',
      desc: 'منتجات رقمية تُسلَّم إلكترونيًا بعد الدفع.' },
    { key: 'physical', label: 'المنتجات الملموسة', icon: 'building-store', href: '#/products',
      desc: 'منتجات بمخزون وشحن وعنوان توصيل عند الطلب.' },
    { key: 'subscriptions', label: 'الاشتراكات', icon: 'repeat', href: '#/plans',
      desc: 'باقات اشتراك شهرية تعرضها على عملائك بسعر معلن.' },
    { key: 'bookings', label: 'الحجوزات', icon: 'calendar', href: '#/bookings',
      desc: 'خدمات حجز بمواعيد وسعة، وحجوزات عملائك.' },
    { key: 'blog', label: 'المدونة', icon: 'book', href: '#/blog',
      desc: 'مقالات منشورة على صفحة منشأتك تجلب عملاءك من البحث.' },
    { key: 'content-calendar', label: 'تقويم المحتوى', icon: 'calendar-event', href: '#/calendar',
      desc: 'خطة محتواك كاملة في تقويم واحد: مقالات ومنشورات.' },
    { key: 'social', label: 'السوشال ميديا', icon: 'device-mobile', href: '#/social',
      desc: 'حساباتك الاجتماعية ومنشوراتك المخططة والمجدولة.' },
    { key: 'media', label: 'مكتبة الصور والمقاطع', icon: 'photo', href: '#/media',
      desc: 'صورك ومقاطعك وملفاتك في مكتبة واحدة لمنشأتك.' },
    { key: 'customers', label: 'العملاء والعملاء المحتملون', icon: 'users', href: '#/customers',
      desc: 'عملاؤك وحساباتهم وطلباتهم، والعملاء المحتملون ومتابعتهم.' },
    { key: 'analytics', label: 'التحليلات والإحصاءات', icon: 'chart-bar', href: '#/analytics',
      desc: 'زيارات صفحتك ومصادرها ومبيعاتك وقمع التحويل بالأرقام.' },
    { key: 'tracking', label: 'روابط التتبع', icon: 'link', href: '#/links',
      desc: 'روابط قصيرة لحملاتك تقيس النقرات والتحويل.' },
    { key: 'campaigns', label: 'الحملات التسويقية', icon: 'speakerphone', href: '#/campaigns',
      desc: 'حملاتك التسويقية وأهدافها وتكلفتها وحالتها.' },
    { key: 'affiliate', label: 'شركاء التسويق', icon: 'users-group', href: '#/affiliates',
      desc: 'مسوقون بروابط خاصة وعمولة على كل طلب مدفوع.' },
    { key: 'finance', label: 'المالية والفواتير', icon: 'receipt', href: '#/finance',
      desc: 'فواتير طلباتك ومدفوعاتك وفواتيرك اليدوية ومفاتيح دفعك.' },
    { key: 'verification', label: 'مركز التحقق والرصد', icon: 'shield-check', href: '#/verification',
      desc: 'فحص ورصد حسابات ومحتوى السوشال بأدوات مجانية.' },
    { key: 'mcp', label: 'ربط الذكاء الاصطناعي (MCP)', icon: 'sparkles', href: '#/mcp',
      desc: 'اربط مساعدك الذكي بلوحتك بمفتاح خاص باسم مساعدك.' },
    { key: 'design', label: 'تصميم الصفحة بالذكاء', icon: 'palette', href: '#/design',
      desc: 'صمم صفحتك جذريًا بنفسك أو بمساعدك الذكي، وانشر فورًا بدون انتظار.' },
  ];
  const modByKey = (k) => MODULES.find((m) => m.key === k);
  const planHasModule = (p, key) => {
    const mods = (p && p.modules) || {};
    if (Array.isArray(mods)) return mods.includes(key);
    const v = mods[key];
    return v === true || (v && typeof v === 'object' && v.enabled !== false);
  };
  const NAV = [
    [null, [{ href: '#/', label: 'نظرة عامة', icon: 'layout-dashboard' }]],
    ['المحتوى', [
      { href: '#/calendar', label: 'تقويم المحتوى', icon: 'calendar-event', module: 'content-calendar' },
      { href: '#/blog', label: 'المدونة', icon: 'book', module: 'blog' },
      { href: '#/social', label: 'السوشال ميديا', icon: 'device-mobile', module: 'social' },
      { href: '#/media', label: 'مكتبة الصور والمقاطع', icon: 'photo', module: 'media' },
    ]],
    ['المبيعات', [
      { href: '#/orders', label: 'الطلبات والاستفسارات', icon: 'inbox' },
      { href: '#/services', label: 'الخدمات والمنتجات الرقمية', icon: 'clipboard-list', module: 'services' },
      { href: '#/products', label: 'المنتجات', icon: 'building-store', module: 'physical' },
      { href: '#/plans', label: 'الاشتراكات', icon: 'repeat', module: 'subscriptions' },
      { href: '#/bookings', label: 'الحجوزات', icon: 'calendar', module: 'bookings' },
      { href: '#/leads', label: 'إدارة العملاء المحتملين', icon: 'user-search', module: 'customers' },
      { href: '#/customers', label: 'العملاء', icon: 'users', module: 'customers' },
    ]],
    ['التسويق', [
      { href: '#/analytics', label: 'التحليلات والإحصاءات', icon: 'chart-bar', module: 'analytics' },
      { href: '#/links', label: 'روابط التتبع', icon: 'link', module: 'tracking' },
      { href: '#/campaigns', label: 'الحملات', icon: 'speakerphone', module: 'campaigns' },
      { href: '#/verification', label: 'مركز التحقق والرصد الذكي', icon: 'shield-check', module: 'verification' },
    ]],
    ['شركاء التسويق', [
      { href: '#/affiliates', label: 'المسوقون والإحالات والعمولات', icon: 'users-group', module: 'affiliate' },
    ]],
    ['المالية', [
      { href: '#/finance', label: 'الفواتير والمدفوعات', icon: 'receipt', module: 'finance' },
      { href: '#/billing', label: 'فوترة الاشتراك والباقة', icon: 'credit-card' },
    ]],
    ['النظام', [
      { href: '#/design', label: 'تصميم الصفحة بالذكاء', icon: 'palette', module: 'design' },
      { href: '#/mcp', label: 'الذكاء الاصطناعي والربط', icon: 'sparkles', module: 'mcp' },
      { href: '#/team', label: 'الفريق والأدوار', icon: 'users-group' },
      { href: '#/domain', label: 'الدومين وصفحة المنشأة', icon: 'world' },
      { href: '#/settings', label: 'الإعدادات', icon: 'settings' },
      { href: '#/audit', label: 'سجل التدقيق', icon: 'history' },
      { href: '#/plan', label: 'الباقة والوحدات', icon: 'award' },
    ]],
  ];
  const S = { me: null };
  const modulesOf = () => (S.me && S.me.entitlements && S.me.entitlements.modules) || {};
  const moduleEnabled = (key) => {
    const m = modulesOf()[key];
    return m == null ? null : (typeof m === 'boolean' ? m : m.enabled !== false);
  };
  const planOf = () => (S.me && S.me.plan) || null;
  const planName = () => { const p = planOf(); return p ? (p.name_ar || p.slug || '—') : '—'; };
  const tenantOf = () => (S.me && S.me.tenant) || {};
  const pageUrl = () => tenantOf().page_url || `https://${DOMAIN}/${tenantOf().slug || ''}`;
  const usageOf = () => (S.me && S.me.usage) || {};
  const limitsOf = () => (S.me && S.me.entitlements && S.me.entitlements.limits) || {};
  const LIMIT_AR = { products: 'الخدمات والمنتجات', selling_plans: 'باقات الاشتراك',
    booking_services: 'خدمات الحجز', orders_per_month: 'طلبات الشهر',
    bookings_per_month: 'حجوزات الشهر', users: 'أعضاء الفريق', content_items: 'عناصر المحتوى',
    media_items: 'ملفات المكتبة', affiliate_partners: 'المسوقون',
    api_tokens: 'مفاتيح المساعدين', verify_runs_month: 'فحوص التحقق الشهرية' };
  function usageBar(used, limit) {
    if (limit == null) return h('div', { class: 'kpi-foot' }, `${num(used)} · بدون حد`);
    if (!(Number(limit) > 0)) return h('div', { class: 'kpi-foot' }, `${num(used)} من ${num(limit)}`);
    const pct = Math.min(100, Math.round((Number(used || 0) / Number(limit)) * 100));
    return h('div', null,
      h('div', { class: 'usage-bar', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100,
        'aria-label': `استخدمت ${num(used)} من ${num(limit)}` },
        h('i', { class: pct >= 100 ? 'full' : pct >= 80 ? 'near' : '', style: `width:${pct}%` })),
      h('div', { class: 'kpi-foot' }, `${num(used)} من ${num(limit)}`));
  }

  const closeNav = () => document.body.classList.remove('nav-open');
  function billingBanner() {
    const t = tenantOf();
    if (t.status === 'suspended') {
      return h('div', { class: 'alert err', role: 'alert' },
        'حساب منشأتك موقوف بسبب فاتورة اشتراك غير مدفوعة، وصفحتك متوقفة عن العملاء. ',
        h('a', { href: '#/billing' }, 'ادفع الفاتورة من قسم الفوترة لإعادة التفعيل فورًا.'));
    }
    if (t.status === 'past_due') {
      return h('div', { class: 'alert warn', role: 'alert' },
        `اشتراكك متأخر السداد وأنت في فترة السماح${t.grace_ends_at ? ` حتى ${fmtDay(t.grace_ends_at)}` : ''}. `,
        h('a', { href: '#/billing' }, 'ادفع فاتورة التجديد قبل انتهائها حتى لا تتوقف صفحتك.'));
    }
    if (t.status === 'trial' && t.trial_ends_at) {
      const days = Math.max(0, Math.ceil((new Date(t.trial_ends_at) - Date.now()) / 864e5));
      return h('div', { class: 'alert info' },
        `أنت في الفترة التجريبية (${num(days)} يوم متبقٍ) على باقة «${planName()}». `,
        h('a', { href: '#/billing' }, 'فعّل اشتراكك من قسم الفوترة ليستمر عملك دون توقف.'));
    }
    return null;
  }
  function shell(title, lead, actions, ...content) {
    const cur = (location.hash || '#/').split('?')[0];
    const tenant = tenantOf();
    const nav = h('nav', { class: 'snav', 'aria-label': 'أقسام اللوحة' });
    for (const [group, links] of NAV) {
      if (group) nav.appendChild(h('div', { class: 'snav-h' }, group));
      for (const item of links) {
        const locked = item.module && moduleEnabled(item.module) === false;
        const on = cur === item.href;
        nav.appendChild(h('a', { href: item.href, class: 'snav-a' + (on ? ' on' : ''),
          'aria-current': on ? 'page' : null, onclick: closeNav,
          'aria-label': locked ? `${item.label} — غير مفعلة في باقتك، اضغط للترقية` : null },
          icon(item.icon), h('span', null, item.label),
          locked ? h('span', { class: 'lock-chip' }, icon('lock'), 'ترقية') : null));
      }
    }
    const side = h('aside', { class: 'side', id: 'side' },
      h('a', { class: 'side-brand', href: '#/' }, h('span', { class: 'orb-mark', 'aria-hidden': 'true' }),
        h('span', null, h('b', null, tenant.name || 'NX Orbit'),
          h('small', { class: 'mono' }, tenant.slug ? `${DOMAIN}/${tenant.slug}` : 'لوحة المشترك'))),
      nav,
      h('div', { class: 'side-foot' },
        h('a', { href: pageUrl(), target: '_blank', rel: 'noopener' }, icon('external-link'), h('span', null, 'عرض صفحتي')),
        h('button', { type: 'button', onclick: logout }, icon('logout'), h('span', null, 'تسجيل الخروج'))));
    const top = h('header', { class: 'topbar' },
      h('button', { class: 'tb-btn menu-btn', type: 'button', 'aria-label': 'فتح القائمة',
        'aria-controls': 'side', onclick: () => document.body.classList.toggle('nav-open') }, icon('menu-2')),
      h('div', { class: 'tenant' }, h('b', null, tenant.name || 'منشأتي'),
        h('small', null, `الباقة: ${planName()}`)),
      h('span', { class: 'spacer' }),
      tenant.status && tenant.status !== 'active' ? statusBadge(tenant.status) : null,
      themeToggleBtn());
    const acts = actions ? [].concat(actions).filter(Boolean) : [];
    const main = h('main', { class: 'main', id: 'main' },
      h('div', { class: 'page-head' },
        h('div', null, h('div', { class: 'page-pretitle' }, 'لوحة المشترك'),
          h('h1', { class: 'page-title' }, title),
          lead ? h('p', { class: 'page-lead' }, lead) : null),
        acts.length ? h('div', { class: 'row' }, acts) : null),
      billingBanner(),
      content);
    closeNav();
    clear($app).appendChild(h('div', { class: 'layout' }, side,
      h('div', { class: 'scrim', onclick: closeNav }), h('div', { class: 'page' }, top, main)));
    document.title = `${title} · لوحة المشترك NX Orbit`;
    return main;
  }
  const loading = (main) => { const s = h('div', null, h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }));
    main.appendChild(s); return s; };
  const emptyCard = (ic, title, sub, action) => h('div', { class: 'card empty' }, icon(ic),
    h('b', null, title), h('p', null, sub), action || null);
  function lockedView(mod) {
    const main = shell(mod.label, null, null);
    main.appendChild(h('div', { class: 'card locked-hero' },
      h('span', { class: 'lock-ic' }, icon('lock')),
      h('h2', null, `وحدة «${mod.label}» غير مفعلة في باقتك`),
      h('p', null, `${mod.desc} باقتك الحالية «${planName()}» لا تشمل هذه الوحدة. ` +
        'رقِّ باقتك لتفعيلها فورًا دون أن تفقد أي بيانات، وستظهر هنا مباشرة.'),
      h('div', { class: 'row', style: 'justify-content:center;margin-top:24px' },
        h('a', { class: 'btn primary', href: '#/billing' }, icon('award'), 'عرض الباقات والترقية'),
        h('a', { class: 'btn', href: '#/' }, 'عودة إلى نظرة عامة'))));
  }
  async function section(moduleKey, title, lead, actions, load) {
    const mod = moduleKey ? modByKey(moduleKey) : null;
    if (mod && moduleEnabled(moduleKey) === false) { lockedView(mod); return; }
    const main = shell(title, lead, actions);
    const sk = loading(main);
    try { const nodes = await load(main); sk.remove(); if (nodes) add(main, [].concat(nodes)); }
    catch (e) {
      sk.remove();
      if (e.status === 401) { S.me = null; renderAuth('login'); return; }
      if (e.code === 'upgrade_required') {
        const m = modByKey(e.module) || mod;
        if (m) { lockedView(m); return; }
      }
      if (e.code === 'tenant_suspended' && !location.hash.startsWith('#/billing')) {
        location.hash = '#/billing'; return;
      }
      main.appendChild(errBox(e));
      main.appendChild(h('button', { class: 'btn', type: 'button', onclick: () => route() },
        icon('refresh'), 'حاول مرة أخرى'));
    }
  }
  function dataTable(headers, rows) {
    return h('div', { class: 'table-wrap' }, h('table', { class: 'cards' },
      h('thead', null, h('tr', null, headers.map(t => h('th', null, t)))),
      h('tbody', null, rows)));
  }
  const td = (label, ...kids) => h('td', { 'data-label': label }, kids);
  const fld = (label, el, hint) => h('label', { class: 'f' }, h('span', null, label), el,
    hint ? h('small', null, hint) : null);
  const textIn = (v, ph, ltr) => h('input', { type: 'text', value: v || '', placeholder: ph || null, class: ltr ? 'ltr' : null });
  const numIn = (v, ph) => h('input', { type: 'number', min: 0, step: '0.01', value: v == null ? '' : v, placeholder: ph || null, class: 'ltr' });
  const areaIn = (v, ph, ltr) => { const t = h('textarea', { placeholder: ph || null, class: ltr ? 'ltr' : null }); t.value = v || ''; return t; };
  const selIn = (options, v) => { const s = h('select', null,
      options.map(([k, l]) => h('option', { value: k }, l)));
    if (v != null) s.value = v; return s; };
  const slugify = (v) => String(v || '').toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/;
  function formCard(title, fields, saveLabel, onSave, note) {
    const out = h('div');
    const els = {};
    const grid = h('div', { class: 'grid2' });
    for (const f of fields) {
      let el;
      if (f.type === 'textarea') el = areaIn(f.value, f.ph, f.ltr);
      else if (f.type === 'select') el = selIn(f.options, f.value);
      else if (f.type === 'number') el = numIn(f.value, f.ph);
      else if (f.type === 'date') el = h('input', { type: 'date', value: f.value || '', class: 'ltr' });
      else if (f.type === 'datetime') el = h('input', { type: 'datetime-local', value: f.value || '', class: 'ltr' });
      else if (f.type === 'checkbox') {
        el = h('input', { type: 'checkbox', checked: !!f.value });
        els[f.key] = el;
        grid.appendChild(h('label', { class: 'check' }, el, f.label));
        continue;
      } else el = textIn(f.value, f.ph, f.ltr);
      els[f.key] = el;
      const node = fld(f.label, el, f.hint);
      if (f.wide) node.style.gridColumn = '1 / -1';
      grid.appendChild(node);
    }
    const values = () => Object.fromEntries(fields.map((f) => {
      const el = els[f.key];
      if (f.type === 'checkbox') return [f.key, el.checked];
      if (f.type === 'number') return [f.key, el.value === '' ? null : Number(el.value)];
      return [f.key, el.value.trim ? el.value.trim() : el.value];
    }));
    const save = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      clear(out); save.disabled = true;
      try { await onSave(values(), els); }
      catch (e) { out.appendChild(errBox(e)); }
      save.disabled = false;
    } }, saveLabel);
    const card = h('div', { class: 'card' }, h('h3', null, title),
      note ? h('p', { class: 'small muted' }, note) : null, out, grid, save);
    return { card, els, values, out };
  }
  function barChart(series, key, label) {
    const W = 560, H = 160, pad = 24;
    const n = Math.max(series.length, 1), bw = W / n;
    const max = Math.max(1, ...series.map(d => Number(d[key] || 0)));
    const mk = (t, a) => { const e = document.createElementNS(SVGNS, t);
      for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
    const svg = mk('svg', { viewBox: `0 0 ${W} ${H + 18}`, class: 'chart', role: 'img',
      'aria-label': `${label}: آخر ${num(n)} يومًا` });
    [0, 0.5, 1].forEach(f => svg.appendChild(mk('line',
      { x1: 0, x2: W, y1: pad + (H - pad) * (1 - f), y2: pad + (H - pad) * (1 - f), class: 'grid-l' })));
    series.forEach((d, i) => {
      const v = Number(d[key] || 0), bh = v ? Math.max(3, (H - pad) * v / max) : 0;
      const x = W - (i + 1) * bw + 3;
      const g = mk('g', { class: 'bar-g' });
      g.appendChild(mk('rect', { x, y: pad, width: bw - 6, height: H - pad, class: 'hit' }));
      if (bh) g.appendChild(mk('rect', { x, y: H - bh, width: bw - 6, height: bh, rx: 4, class: 'bar' }));
      const t = mk('title', {}); t.textContent = `${d.day}: ${num(v)} ${label}`; g.appendChild(t);
      if (i % 2 === 0 || n <= 8) {
        const tx = mk('text', { x: x + (bw - 6) / 2, y: H + 14, class: 'ax' });
        tx.textContent = String(d.day).slice(8) + '/' + String(d.day).slice(5, 7); g.appendChild(tx);
      }
      svg.appendChild(g);
    });
    const mx = mk('text', { x: W - 2, y: pad - 6, class: 'ax', 'text-anchor': 'start' });
    mx.textContent = num(max); svg.appendChild(mx);
    return svg;
  }
  const chartCard = (title, sub, node) => h('div', { class: 'card chart-card' },
    h('div', { class: 'row' }, h('h3', { style: 'margin:0' }, title),
      h('span', { class: 'spacer' }), h('span', { class: 'small muted' }, sub)), node);
  const kpiCard = (ic, title, value, foot, href, extra) => h(href ? 'a' : 'div',
    { class: 'card kpi', href: href || null },
    h('div', { class: 'kpi-top' }, icon(ic), h('span', null, title)),
    h('div', { class: 'kpi-v' }, value),
    foot ? h('div', { class: 'kpi-foot' }, foot) : null, extra || null);

  const ORD_TONE = { awaiting_payment: 'warn', pending: 'warn', confirmed: 'ok',
    in_progress: 'info', delivered: 'ok', cancelled: 'bad', refunded: 'bad' };
  const ordBadge = (s) => h('span', { class: 'badge ' + (ORD_TONE[s] || '') }, STATUS_AR[s] || s);
  const ordersTable = (items, compact) => dataTable(
    compact ? ['المرجع', 'العميل', 'الإجمالي', 'الحالة', 'الوقت']
      : ['المرجع', 'العميل', 'العنصر', 'الإجمالي', 'الحالة', 'طريقة الدفع', 'الوقت'],
    items.map(o => h('tr', null,
      td('المرجع', h('span', { class: 'mono' }, o.ref_code || o.ref || o.id)),
      td('العميل', o.customer_name || o.name || '—'),
      compact ? null : td('العنصر', o.items_ar || o.item_title || o.title || '—'),
      td('الإجمالي', moneyEl(priceOf(o), o.currency)),
      td('الحالة', ordBadge(o.fulfillment_status || o.status)),
      compact ? null : td('طريقة الدفع', o.paid_at ? 'مدفوع' : 'غير مدفوع بعد'),
      td('الوقت', fmtDate(o.created_at)))));
  async function viewOverview() {
    await section(null, 'نظرة عامة', 'صفحتك ومبيعاتك وحجوزاتك واستفساراتك في مكان واحد.', null, async () => {
      const d = await api('GET', '/api/app/dashboard');
      S.me = await api('GET', '/api/saas/me').catch(() => S.me);
      const st = d.stats || {}, series = d.series || [], u = d.usage || usageOf(), lim = d.limits || limitsOf();
      const k = { visits_30d: st.visits_30d, orders_30d: st.orders_30d,
        awaiting_payment: st.orders_awaiting_payment, revenue_month: st.revenue_paid_month,
        revenue_total: st.revenue_paid_total, bookings_upcoming: st.bookings_upcoming,
        subscriptions_active: st.subscriptions_active, inquiries_30d: st.inquiries_30d,
        leads_total: st.leads_total, clients_total: st.clients_total,
        accounts_total: st.clients_total, published_services: st.products_published,
        published_articles: st.content_published, affiliates_total: st.affiliates_active };
      const hour = new Date().getHours();
      const greet = hour < 12 ? 'صباح الخير' : 'مساء الخير';
      const ownerName = (S.me.user && S.me.user.name) || '';
      const trend = st.visits_prev_30d > 0
        ? Math.round(((st.visits_30d - st.visits_prev_30d) / st.visits_prev_30d) * 100) : null;
      const usageCards = Object.keys(LIMIT_AR).map((key) => {
        const used = u[key] ?? (key === 'products' ? k.published_services : 0);
        return h('div', { class: 'card kpi' },
          h('div', { class: 'kpi-top' }, icon('chart-bar'), h('span', null, LIMIT_AR[key])),
          usageBar(used || 0, lim[key]));
      });
      const f = d.funnel || {};
      const funnelMax = Math.max(1, f.visits || 0);
      const funnelRow = (label, v, href) => h('a', { class: 'funnel-row', href },
        h('span', { class: 'funnel-label' }, label),
        h('span', { class: 'funnel-track' },
          h('i', { style: `width:${Math.max(2, Math.round((v / funnelMax) * 100))}%` })),
        h('b', null, num(v)));
      return [
        h('h2', { class: 'greet' }, `${greet}${ownerName ? '، ' + ownerName : ''}`,
          h('small', null, ` · ${tenantOf().name || ''} · باقة ${planName()}`)),
        h('div', { class: 'card page-link-card' },
          h('span', { class: 'orb-mark', 'aria-hidden': 'true' }),
          h('div', { class: 'grow' }, h('b', null, 'صفحة منشأتك'),
            h('div', { class: 'mono small', dir: 'ltr' }, pageUrl().replace('https://', ''))),
          copyBtn(pageUrl()),
          h('a', { class: 'btn sm primary', href: pageUrl(), target: '_blank', rel: 'noopener' },
            icon('external-link'), 'فتح الصفحة')),
        h('div', { class: 'grid4' },
          kpiCard('eye', 'الزيارات (30 يومًا)', num(k.visits_30d),
            trend == null ? 'زيارات صفحتك' : `${trend >= 0 ? '▲' : '▼'} ${num(Math.abs(trend))}% عن الفترة السابقة`,
            '#/analytics'),
          kpiCard('inbox', 'طلبات 30 يومًا', num(k.orders_30d),
            `بانتظار الدفع: ${num(k.awaiting_payment)}`, '#/orders'),
          kpiCard('wallet', 'إيرادات الشهر', moneyEl(k.revenue_month, 'SAR'),
            `الإجمالي: ${groupDigits(k.revenue_total || 0)} ر.س`, '#/finance'),
          kpiCard('calendar', 'حجوزات قادمة', num(k.bookings_upcoming),
            `اشتراكات نشطة لدى عملائك: ${num(k.subscriptions_active)}`, '#/bookings'),
          kpiCard('message-2', 'استفسارات 30 يومًا', num(k.inquiries_30d),
            `عملاء محتملون: ${num(k.leads_total)}`, '#/orders'),
          kpiCard('users', 'عملاؤك', num(k.clients_total),
            `حسابات على صفحتك: ${num(k.accounts_total)}`, '#/customers'),
          kpiCard('clipboard-list', 'منشور في صفحتك', num(k.published_services),
            `مقالات منشورة: ${num(k.published_articles)}`, '#/services'),
          kpiCard('users-group', 'مسوقوك', num(k.affiliates_total),
            'إحالات بانتظار الاعتماد في صفحة شركاء التسويق', '#/affiliates')),
        h('div', { class: 'grid2' },
          chartCard('زيارات الصفحة', 'آخر 14 يومًا', barChart(series, 'visits', 'زيارة')),
          chartCard('الطلبات', 'آخر 14 يومًا', barChart(series, 'orders', 'طلب'))),
        h('div', { class: 'grid2' },
          chartCard('الإيرادات اليومية', 'آخر 14 يومًا · ريال', barChart(series, 'revenue', 'ريال')),
          chartCard('الاستفسارات', 'آخر 14 يومًا', barChart(series, 'inquiries', 'استفسار'))),
        h('div', { class: 'grid2' },
          h('div', { class: 'card' }, h('h3', null, 'قمع التحويل (30 يومًا)'),
            h('p', { class: 'small muted' }, 'من الزيارة إلى الدفع: أين يقف عميلك؟'),
            funnelRow('الزيارات', f.visits || 0, '#/analytics'),
            funnelRow('الاستفسارات', f.inquiries || 0, '#/orders'),
            funnelRow('الطلبات', f.orders || 0, '#/orders'),
            funnelRow('المدفوعة', f.paid || 0, '#/finance')),
          h('div', { class: 'card' }, h('h3', null, 'استخدامك مقابل حدود باقتك'),
            h('p', { class: 'small muted' }, 'عند بلوغ الحد تحتاج الترقية لإضافة المزيد.'),
            h('div', { class: 'grid2 usage-grid' }, usageCards.slice(0, 6)),
            h('a', { class: 'btn sm', href: '#/plan' }, 'كل الحدود والوحدات'))),
        h('h2', { class: 'sec-h' }, 'وحدات باقتك'),
        h('p', { class: 'muted' }, 'الوحدات المقفلة ظاهرة لأنها من مزايا الباقات الأعلى؛ اضغطها لترى ما تفعله وكيف تفعّلها.'),
        h('div', { class: 'grid3' }, MODULES.map((m) => {
          const on = moduleEnabled(m.key);
          return h('a', { class: 'card module-card' + (on === false ? ' is-locked' : ''), href: m.href },
            h('div', { class: 'row' }, h('span', { class: 'mod-ic' }, icon(m.icon)),
              h('b', null, m.label), h('span', { class: 'spacer' }),
              on === false ? h('span', { class: 'badge warn' }, icon('lock'), ' ترقية')
                : h('span', { class: 'badge ok' }, 'مفعلة')),
            h('p', null, m.desc));
        })),
        h('div', { class: 'grid2' },
          h('div', { class: 'card' }, h('h3', null, 'أحدث الطلبات'),
            (d.recent_orders || []).length ? ordersTable(d.recent_orders, true)
              : emptyCard('inbox', 'لا طلبات بعد', 'شارك رابط صفحتك مع عملائك لتصلك أول طلباتهم.',
                copyBtn(pageUrl(), 'نسخ رابط صفحتي'))),
          h('div', { class: 'card' }, h('h3', null, 'محتوى قادم'),
            (d.upcoming_content || []).length
              ? h('ul', { class: 'plain-list' }, d.upcoming_content.map(c => h('li', null,
                  statusBadge(c.status), ' ', c.title, h('small', { class: 'muted' }, ' · ' + fmtDay(c.publish_at || c.scheduled_at)))))
              : emptyCard('calendar-event', 'لا محتوى مجدول', 'خطط مقالاتك ومنشوراتك من تقويم المحتوى.',
                h('a', { class: 'btn sm primary', href: '#/calendar' }, 'فتح التقويم')))),
      ];
    });
  }
  async function viewAnalytics() {
    await section('analytics', 'التحليلات والإحصاءات', 'زيارات صفحتك ومصادرها ومبيعاتك خلال آخر 30 يومًا.', null, async () => {
      const d = await api('GET', '/api/app/analytics');
      const st = d.stats || {}, series = d.series || [];
      const k = { visits_30d: st.visits_30d, unique_30d: st.visitors_30d,
        orders_30d: st.orders_30d, awaiting_payment: st.orders_awaiting_payment,
        revenue_month: st.revenue_paid_month, revenue_total: st.revenue_paid_total,
        inquiries_30d: st.inquiries_30d, bookings_upcoming: st.bookings_upcoming };
      const listCard = (title, rows) => h('div', { class: 'card' }, h('h3', null, title),
        rows && rows.length ? h('ul', { class: 'plain-list' }, rows.map(r => h('li', { class: 'row' },
          h('span', { class: 'grow mono', dir: 'ltr' }, r.name), h('b', null, num(r.n)))))
          : h('p', { class: 'muted' }, 'لا بيانات بعد في هذه الفترة.'));
      return [
        h('div', { class: 'grid4' },
          kpiCard('eye', 'الزيارات', num(k.visits_30d), `زوار فريدون: ${num(k.unique_30d)}`),
          kpiCard('inbox', 'الطلبات', num(k.orders_30d), `بانتظار الدفع: ${num(k.awaiting_payment)}`),
          kpiCard('wallet', 'إيرادات الشهر', moneyEl(k.revenue_month, 'SAR'), `الإجمالي: ${groupDigits(k.revenue_total || 0)}`),
          kpiCard('message-2', 'الاستفسارات', num(k.inquiries_30d), `حجوزات قادمة: ${num(k.bookings_upcoming)}`)),
        h('div', { class: 'grid2' },
          chartCard('الزيارات', 'آخر 14 يومًا', barChart(series, 'visits', 'زيارة')),
          chartCard('الطلبات', 'آخر 14 يومًا', barChart(series, 'orders', 'طلب'))),
        h('div', { class: 'grid2' },
          chartCard('الإيرادات اليومية', 'آخر 14 يومًا · ريال', barChart(series, 'revenue', 'ريال')),
          chartCard('الاستفسارات', 'آخر 14 يومًا', barChart(series, 'inquiries', 'استفسار'))),
        h('div', { class: 'grid3' },
          listCard('أهم المصادر', (d.sources || []).map(r => ({ name: r.source, n: r.visits }))),
          listCard('أهم الصفحات', (d.top_pages || []).map(r => ({ name: r.path, n: r.visits }))),
          listCard('الطلبات حسب الحالة', (d.orders_by_status || []).map(r =>
            ({ name: STATUS_AR[r.status] || r.status, n: r.n })))),
      ];
    });
  }

  function catalogueView(kind, title, lead, moduleKey) {
    const isPlans = kind === 'plans';
    const isBookings = kind === 'bookings';
    const base = isPlans ? '/api/app/plans' : isBookings ? '/api/app/booking-services' : '/api/app/products';
    const listKeys = [];
    const newLabel = isPlans ? 'باقة جديدة' : isBookings ? 'خدمة حجز جديدة' : kind === 'physical' ? 'منتج جديد' : 'خدمة جديدة';
    return section(moduleKey, title, lead, null, async (main) => {
      const loadItems = async () => {
        let items = itemsOf(await api('GET', base), ...listKeys);
        if (kind === 'physical') items = items.filter(i => i.kind === 'physical');
        if (kind === 'services') items = items.filter(i => i.kind !== 'physical');
        return items;
      };
      let items = await loadItems();
      const wrap = h('div');
      const renderList = () => {
        clear(wrap);
        if (!items.length) {
          wrap.appendChild(emptyCard('building-store', 'لا عناصر بعد',
            'أنشئ أول عنصر وفعّله منشورًا ليظهر في صفحتك مباشرة.'));
          return;
        }
        wrap.appendChild(dataTable(['الاسم', 'السعر', 'الحالة', 'إجراءات'],
          items.map((item) => h('tr', null,
            td('الاسم', h('b', null, nameOf(item)),
              item.slug ? h('div', { class: 'mono small muted', dir: 'ltr' }, item.slug) : null),
            td('السعر', moneyEl(priceOf(item), item.currency)),
            td('الحالة', statusBadge(item.status)),
            td('إجراءات', h('div', { class: 'row' },
              h('button', { class: 'btn sm', type: 'button', onclick: () => showForm(item) }, icon('pencil'), 'تحرير'),
              h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
                if (!confirm(`أرشفة «${nameOf(item)}»؟ لن يظهر في صفحتك بعد الآن.`)) return;
                try { await api('PUT', base, { ...item, status: 'archived',
                  price_amount: priceOf(item), price_monthly: priceOf(item) });
                  toast('أُرشف العنصر.'); route(); }
                catch (e) { toast(errText(e), true); }
              } }, icon('trash'), 'أرشفة')))))));
      };
      const formWrap = h('div');
      const showForm = (item) => {
        const editing = item && item.id;
        const common = [
          { key: 'name_ar', label: 'الاسم بالعربية', value: item && (item.name_ar || item.title_ar || item.name), wide: true },
          { key: 'name_en', label: 'الاسم بالإنجليزية', value: item && (item.name_en || item.title_en), ltr: true, wide: true },
          { key: 'slug', label: 'الرابط المختصر (إنجليزي)', value: item && item.slug, ltr: true,
            hint: 'حروف إنجليزية صغيرة وأرقام وشرطات. اتركه فارغًا ليُنشأ من الاسم الإنجليزي.' },
          { key: 'price', label: isPlans ? 'السعر الشهري (ريال)' : 'السعر (ريال)', type: 'number', value: item && priceOf(item) },
          { key: 'status', label: 'الحالة', type: 'select', value: item && item.status,
            options: [['draft', 'مسودة — لا تظهر للعملاء'], ['published', 'منشورة — تظهر للعملاء'], ['archived', 'مؤرشفة']] },
          { key: 'description_ar', label: 'الوصف بالعربية', type: 'textarea', wide: true,
            value: item && (item.description_ar || item.description) },
          { key: 'description_en', label: 'الوصف بالإنجليزية', type: 'textarea', ltr: true, wide: true,
            value: item && item.description_en },
        ];
        if (!isPlans && !isBookings) {
          common.splice(4, 0,
            { key: 'kind', label: 'النوع', type: 'select', value: (item && item.kind) || (kind === 'physical' ? 'physical' : 'service'),
              options: [['service', 'خدمة'], ['digital', 'منتج رقمي'], ['physical', 'منتج ملموس']] },
            { key: 'stock_qty', label: 'المخزون (للملموس)', type: 'number', value: item && item.stock_qty },
            { key: 'image_url', label: 'رابط صورة', value: item && item.image_url, ltr: true, wide: true });
        }
        if (isPlans) common.push(
          { key: 'features_ar', label: 'المزايا (سطر لكل ميزة)', type: 'textarea', wide: true,
            value: item && item.features_ar });
        if (isBookings) common.push(
          { key: 'duration_min', label: 'المدة (دقيقة)', type: 'number', value: item && item.duration_min },
          { key: 'capacity', label: 'السعة لكل موعد', type: 'number', value: item && item.capacity },
          { key: 'slot_interval_min', label: 'الفاصل بين المواعيد (دقيقة)', type: 'number', value: item && item.slot_interval_min },
          { key: 'start_time', label: 'بداية الدوام', value: (item && item.start_time) || '09:00', ltr: true },
          { key: 'end_time', label: 'نهاية الدوام', value: (item && item.end_time) || '17:00', ltr: true });
        const { card } = formCard(editing ? `تحرير: ${nameOf(item)}` : newLabel, common,
          editing ? 'حفظ التغييرات' : 'إنشاء', async (v) => {
            if (!v.name_ar) throw new Error('أدخل الاسم بالعربية.');
            v.slug = slugify(v.slug) || slugify(v.name_en) || `item-${Date.now().toString(36)}`;
            if (!SLUG_RE.test(v.slug)) throw new Error('الرابط المختصر غير صالح.');
            if (isPlans) v.price_monthly = v.price;
            else v.price_amount = v.price;
            if (editing) v.id = item.id;
            await api('PUT', base, v);
            toast(editing ? 'حُفظت التغييرات.' : 'أُنشئ العنصر.');
            clear(formWrap); items = await loadItems(); renderList();
          });
        clear(formWrap).appendChild(card);
        card.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
      renderList();
      main.appendChild(h('div', { class: 'row', style: 'margin-bottom:16px' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => showForm(null) }, icon('plus'), newLabel),
        h('a', { class: 'btn', href: pageUrl(), target: '_blank', rel: 'noopener' }, icon('external-link'), 'معاينة الصفحة')));
      main.appendChild(formWrap);
      main.appendChild(wrap);
      return null;
    });
  }
  async function viewOrders() {
    await section(null, 'الطلبات والاستفسارات', 'طلبات عملائك على صفحتك وحالة تنفيذ كل طلب.', null, async () => {
      const [orders, leads] = await Promise.all([
        api('GET', '/api/app/orders').catch(() => ({})),
        api('GET', '/api/app/leads').catch(() => ({})),
      ]);
      const o = itemsOf(orders), r = leads.requests || [];
      const statusEditor = (order) => {
        const s = selIn([['awaiting_payment', 'بانتظار الدفع'], ['in_progress', 'قيد التنفيذ'],
          ['waiting_customer', 'بانتظار العميل'], ['shipped', 'تم الشحن'],
          ['delivered', 'تم التسليم'], ['cancelled', 'ملغي'], ['refunded', 'مسترد']],
          order.fulfillment_status);
        const note = textIn('', 'ملاحظة التسليم (اختياري)');
        const link = textIn('', 'رابط التسليم (اختياري)', true);
        const btn = h('button', { class: 'btn sm', type: 'button', onclick: async () => {
          btn.disabled = true;
          try {
            await api('PUT', `/api/app/orders/${order.id}`, { fulfillment_status: s.value,
              delivery_note: note.value.trim() || undefined,
              delivery_url: link.value.trim() || undefined,
              allow_unpaid: ['in_progress', 'shipped', 'delivered'].includes(s.value)
                && !order.paid_at ? confirm('هذا الطلب غير مدفوع بعد. متابعة التنفيذ قبل الدفع؟') : undefined });
            toast('حُدثت حالة الطلب.'); route();
          } catch (e) { toast(errText(e), true); btn.disabled = false; }
        } }, 'تحديث');
        return h('div', { class: 'stack-sm' }, s, note, link, btn);
      };
      return [
        h('h2', { class: 'sec-h' }, 'الطلبات'),
        o.length ? dataTable(['المرجع', 'العميل', 'العنصر', 'الإجمالي', 'الحالة', 'الدفع', 'الوقت', 'تنفيذ الطلب'],
          o.map(x => h('tr', null,
            td('المرجع', h('span', { class: 'mono' }, x.ref_code || x.id)),
            td('العميل', x.customer_name || '—', x.customer_email
              ? h('div', { class: 'small muted', dir: 'ltr' }, x.customer_email) : null),
            td('العنصر', x.items_ar || '—'),
            td('الإجمالي', moneyEl(priceOf(x), x.currency)),
            td('الحالة', ordBadge(x.fulfillment_status)),
            td('الدفع', x.paid_at ? 'مدفوع' : 'غير مدفوع بعد'),
            td('الوقت', fmtDate(x.created_at)),
            td('تنفيذ الطلب', statusEditor(x)))))
          : emptyCard('inbox', 'لا طلبات بعد', 'شارك رابط صفحتك لتصلك طلبات عملائك هنا.', copyBtn(pageUrl())),
        h('h2', { class: 'sec-h' }, 'الاستفسارات'),
        r.length ? dataTable(['الاسم', 'التواصل', 'الاهتمام', 'الرسالة', 'الحالة', 'الوقت'],
          r.map(x => {
            const st = selIn([['new', 'جديد'], ['in_progress', 'قيد المعالجة'],
              ['waiting_customer', 'بانتظار العميل'], ['done', 'منجز'], ['closed', 'مغلق'],
              ['spam', 'مزعج']], x.status);
            st.addEventListener('change', async () => {
              try { await api('PUT', `/api/app/requests/${x.id}/status`, { status: st.value }); toast('حُدثت حالة الاستفسار.'); }
              catch (e) { toast(errText(e), true); route(); }
            });
            return h('tr', null,
              td('الاسم', h('b', null, x.name || '—')),
              td('التواصل', h('span', { dir: 'ltr' }, x.email || x.phone || '—')),
              td('الاهتمام', x.interest || x.service || '—'),
              td('الرسالة', x.message || '—'),
              td('الحالة', st),
              td('الوقت', fmtDate(x.created_at)));
          }))
          : emptyCard('message-2', 'لا استفسارات بعد', 'استفسارات نموذج صفحتك تظهر هنا فور وصولها.'),
      ];
    });
  }
  async function viewBookings() {
    await section('bookings', 'الحجوزات', 'خدمات الحجز التي تعرضها وحجوزات عملائك عليها.',
      h('a', { class: 'btn primary', href: '#/booking-services' }, icon('plus'), 'إدارة خدمات الحجز'),
      async (main) => {
      const [svc, bk] = await Promise.all([
        api('GET', '/api/app/booking-services').catch(() => ({})),
        api('GET', '/api/app/bookings').catch(() => ({})),
      ]);
      const bookings = itemsOf(bk);
      main.appendChild(h('h2', { class: 'sec-h' }, 'حجوزات العملاء'));
      main.appendChild(bookings.length
        ? dataTable(['المرجع', 'العميل', 'الخدمة', 'الموعد', 'الحالة', 'تحديث'],
          bookings.map(b => {
            const st = selIn([['confirmed', 'مؤكد'], ['attended', 'حضر'],
              ['cancelled', 'ملغي'], ['no_show', 'لم يحضر']], b.status);
            st.addEventListener('change', async () => {
              try { await api('PUT', `/api/app/bookings/${b.id}/status`, { status: st.value }); toast('حُدثت حالة الحجز.'); }
              catch (e) { toast(errText(e), true); route(); }
            });
            return h('tr', null,
              td('المرجع', h('span', { class: 'mono' }, b.ref_code || b.id)),
              td('العميل', b.customer_name || b.name || '—'),
              td('الخدمة', b.service_ar || '—'),
              td('الموعد', fmtDate(b.starts_at)),
              td('الحالة', statusBadge(b.status)), td('تحديث', st));
          }))
        : emptyCard('calendar', 'لا حجوزات بعد', 'حجوزات عملائك من صفحتك تظهر هنا.'));
      main.appendChild(h('h2', { class: 'sec-h' }, 'خدمات الحجز'));
      const services = itemsOf(svc);
      main.appendChild(services.length
        ? dataTable(['الخدمة', 'السعر', 'المدة', 'الحالة'],
          services.map(s => h('tr', null,
            td('الخدمة', h('b', null, nameOf(s))),
            td('السعر', moneyEl(priceOf(s), s.currency)),
            td('المدة', s.duration_min ? `${num(s.duration_min)} دقيقة` : '—'),
            td('الحالة', statusBadge(s.status)))))
        : emptyCard('calendar', 'لا خدمات حجز', 'أنشئ خدمة حجز ليحجز عملاؤك مواعيدهم من صفحتك.',
            h('a', { class: 'btn sm primary', href: '#/booking-services' }, 'إنشاء خدمة حجز')));
      return null;
    });
  }

  async function viewBlog() {
    await section('blog', 'المدونة', 'مقالاتك المنشورة على صفحة منشأتك. المسودة لا تظهر للعملاء.',
      h('a', { class: 'btn', href: pageUrl() + '/blog', target: '_blank', rel: 'noopener' },
        icon('external-link'), 'مدونتي'), async (main) => {
      let items = itemsOf(await api('GET', '/api/app/blog'));
      const wrap = h('div'), formWrap = h('div');
      const renderList = () => {
        clear(wrap);
        if (!items.length) {
          wrap.appendChild(emptyCard('book', 'لا مقالات بعد',
            'اكتب أول مقال وارفعه منشورًا ليظهر في مدونة صفحتك ويجلب عملاء من البحث.'));
          return;
        }
        wrap.appendChild(dataTable(['العنوان', 'التصنيف', 'الحالة', 'النشر', 'إجراءات'],
          items.map(a => h('tr', null,
            td('العنوان', h('b', null, a.title),
              h('div', { class: 'mono small muted', dir: 'ltr' }, a.slug)),
            td('التصنيف', a.category || '—'),
            td('الحالة', statusBadge(a.status)),
            td('النشر', fmtDay(a.publish_at)),
            td('إجراءات', h('div', { class: 'row' },
              a.status === 'published'
                ? h('a', { class: 'btn sm', href: `${pageUrl()}/blog/${a.slug}`, target: '_blank', rel: 'noopener' }, 'عرض')
                : null,
              h('button', { class: 'btn sm', type: 'button', onclick: () => showForm(a) }, icon('pencil'), 'تحرير'),
              h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
                if (!confirm(`حذف مقال «${a.title}»؟`)) return;
                try { await api('DELETE', `/api/app/blog/${a.id}`); toast('حُذف المقال.'); route(); }
                catch (e) { toast(errText(e), true); }
              } }, icon('trash'), 'حذف')))))));
      };
      const showForm = (a) => {
        const editing = a && a.id;
        const dt = a && a.publish_at ? new Date(a.publish_at).toISOString().slice(0, 16) : '';
        const { card } = formCard(editing ? `تحرير: ${a.title}` : 'مقال جديد', [
          { key: 'title', label: 'العنوان بالعربية', value: a && a.title, wide: true },
          { key: 'title_en', label: 'العنوان بالإنجليزية', value: a && a.title_en, ltr: true, wide: true },
          { key: 'slug', label: 'الرابط المختصر (إنجليزي)', value: a && a.slug, ltr: true,
            hint: 'يظهر في رابط المقال. اتركه فارغًا ليُنشأ من العنوان الإنجليزي.' },
          { key: 'category', label: 'التصنيف', value: a && a.category },
          { key: 'status', label: 'الحالة', type: 'select', value: (a && a.status) || 'draft',
            options: [['draft', 'مسودة — لا تظهر'], ['scheduled', 'مجدولة للنشر'],
              ['published', 'منشورة الآن']] },
          { key: 'publish_at', label: 'وقت النشر (للمجدولة)', type: 'datetime', value: dt },
          { key: 'cover_url', label: 'رابط صورة الغلاف', value: a && a.cover_url, ltr: true, wide: true,
            hint: 'ارفع الصورة من مكتبة الصور والمقاطع ثم الصق رابطها هنا.' },
          { key: 'excerpt_ar', label: 'ملخص بالعربية', type: 'textarea', wide: true, value: a && a.excerpt_ar },
          { key: 'body_ar', label: 'نص المقال بالعربية', type: 'textarea', wide: true, value: a && a.body_ar,
            hint: 'سطر فارغ بين الفقرات. يُعرض كما هو في صفحتك.' },
          { key: 'body_en', label: 'نص المقال بالإنجليزية', type: 'textarea', ltr: true, wide: true, value: a && a.body_en },
        ], editing ? 'حفظ المقال' : 'إنشاء المقال', async (v) => {
          if (!v.title) throw new Error('أدخل عنوان المقال.');
          v.slug = slugify(v.slug) || slugify(v.title_en) || `article-${Date.now().toString(36)}`;
          if (v.publish_at) v.publish_at = new Date(v.publish_at).toISOString();
          else delete v.publish_at;
          if (editing) v.id = a.id;
          await api('PUT', '/api/app/blog', v);
          toast('حُفظ المقال.'); clear(formWrap);
          items = itemsOf(await api('GET', '/api/app/blog')); renderList();
        });
        clear(formWrap).appendChild(card);
        card.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
      main.appendChild(h('div', { class: 'row', style: 'margin-bottom:16px' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => showForm(null) },
          icon('plus'), 'مقال جديد')));
      main.appendChild(formWrap); main.appendChild(wrap); renderList();
      return null;
    });
  }
  async function viewCalendar() {
    await section('content-calendar', 'تقويم المحتوى',
      'كل محتواك المخطط والمجدول والمنشور في عرض واحد مرتب بالأيام.', null, async (main) => {
      const d = await api('GET', '/api/app/calendar');
      const items = itemsOf(d);
      const formWrap = h('div');
      const addBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => {
        const { card } = formCard('عنصر محتوى مخطط', [
          { key: 'title', label: 'العنوان', wide: true },
          { key: 'stream', label: 'النوع', type: 'select',
            options: [['blog', 'مقال مدونة'], ['social', 'منشور سوشال']] },
          { key: 'channel', label: 'القناة (للسوشال)', type: 'select',
            options: [['', '—'], ['x', 'X'], ['instagram', 'إنستغرام'], ['tiktok', 'تيك توك'],
              ['linkedin', 'لينكدإن'], ['facebook', 'فيسبوك'], ['youtube', 'يوتيوب']] },
          { key: 'scheduled_at', label: 'الموعد المخطط', type: 'datetime' },
          { key: 'body_ar', label: 'النص أو الملخص', type: 'textarea', wide: true },
        ], 'إضافة للتقويم', async (v) => {
          if (!v.title) throw new Error('أدخل العنوان.');
          if (v.scheduled_at) v.scheduled_at = new Date(v.scheduled_at).toISOString();
          if (v.stream === 'social') await api('PUT', '/api/app/social/posts',
            { text: v.body_ar || v.title, channel: v.channel || 'x',
              publish_at: v.scheduled_at || undefined,
              status: v.scheduled_at ? 'scheduled' : 'planned' });
          else await api('PUT', '/api/app/blog', { title: v.title, body_ar: v.body_ar,
            status: v.scheduled_at ? 'scheduled' : 'draft', publish_at: v.scheduled_at || undefined,
            slug: `article-${Date.now().toString(36)}` });
          toast('أُضيف إلى تقويمك.'); route();
        });
        clear(formWrap).appendChild(card);
      } }, icon('plus'), 'عنصر جديد');
      main.appendChild(h('div', { class: 'row', style: 'margin-bottom:16px' }, addBtn,
        h('a', { class: 'btn', href: '#/blog' }, 'إدارة المقالات'),
        h('a', { class: 'btn', href: '#/social' }, 'إدارة المنشورات')));
      main.appendChild(formWrap);
      if (!items.length) {
        main.appendChild(emptyCard('calendar-event', 'تقويمك فارغ',
          'أضف مقالًا أو منشورًا بموعد مخطط وسيظهر هنا مرتبًا بالأيام.'));
        return null;
      }
      const groups = new Map();
      for (const c of items) {
        const day = (c.scheduled_at || c.publish_at || c.created_at || '').slice(0, 10) || 'بدون موعد';
        if (!groups.has(day)) groups.set(day, []);
        groups.get(day).push(c);
      }
      for (const [day, list] of groups) {
        main.appendChild(h('h3', { class: 'cal-day' }, day === 'بدون موعد' ? day : fmtDay(day)));
        main.appendChild(h('div', { class: 'grid3' }, list.map(c => h('div', { class: 'card' },
          h('div', { class: 'row' },
            h('span', { class: 'badge info' }, c.stream === 'social' ? 'سوشال' : 'مدونة'),
            c.channel ? h('span', { class: 'badge' }, c.channel) : null,
            statusBadge(c.status)),
          h('b', { style: 'display:block;margin-top:8px' }, c.title),
          c.text ? h('p', { class: 'small muted' }, String(c.text).slice(0, 140)) : null,
          h('small', { class: 'muted' }, fmtDate(c.scheduled_at || c.publish_at || c.created_at))))));
      }
      return null;
    });
  }
  async function viewSocial() {
    await section('social', 'السوشال ميديا',
      'حساباتك الاجتماعية ومنشوراتك. النشر الفعلي على المنصات يتم من حساباتك؛ هنا تخطط وتجدول وتوثّق.',
      null, async (main) => {
      const soc = await api('GET', '/api/app/social');
      const accounts = soc.accounts || [], list = soc.posts || [];
      const formWrap = h('div');
      const accountForm = (a) => {
        const { card } = formCard(a && a.id ? `تحرير حساب ${a.handle}` : 'ربط حساب اجتماعي', [
          { key: 'platform', label: 'المنصة', type: 'select', value: a && a.platform,
            options: [['x', 'X'], ['instagram', 'إنستغرام'], ['tiktok', 'تيك توك'],
              ['linkedin', 'لينكدإن'], ['facebook', 'فيسبوك'], ['youtube', 'يوتيوب'],
              ['snapchat', 'سناب شات'], ['whatsapp', 'واتساب'], ['other', 'أخرى']] },
          { key: 'handle', label: 'اسم المستخدم', value: a && a.handle, ltr: true },
          { key: 'url', label: 'رابط الحساب', value: a && a.url, ltr: true, wide: true },
          { key: 'status', label: 'الحالة', type: 'select', value: (a && a.status) || 'active',
            options: [['active', 'نشط'], ['paused', 'متوقف']] },
        ], 'حفظ الحساب', async (v) => {
          if (!v.handle) throw new Error('أدخل اسم المستخدم.');
          await api('PUT', '/api/app/social/accounts', v);
          toast('حُفظ الحساب.'); route();
        });
        clear(formWrap).appendChild(card); card.scrollIntoView({ behavior: 'smooth' });
      };
      const postForm = (p) => {
        const dt = p && p.publish_at ? new Date(p.publish_at).toISOString().slice(0, 16) : '';
        const { card } = formCard(p && p.id ? 'تحرير منشور' : 'منشور جديد', [
          { key: 'text', label: 'نص المنشور', type: 'textarea', wide: true, value: p && p.text },
          { key: 'channel', label: 'القناة', type: 'select', value: p && p.channel,
            options: [['x', 'X'], ['instagram', 'إنستغرام'], ['tiktok', 'تيك توك'],
              ['linkedin', 'لينكدإن'], ['facebook', 'فيسبوك'], ['youtube', 'يوتيوب']] },
          { key: 'status', label: 'الحالة', type: 'select', value: (p && p.status) || 'planned',
            options: [['planned', 'مخطط'], ['scheduled', 'مجدول'], ['published', 'منشور']] },
          { key: 'publish_at', label: 'موعد النشر', type: 'datetime', value: dt },
        ], 'حفظ المنشور', async (v) => {
          if (!v.text) throw new Error('أدخل نص المنشور.');
          if (v.publish_at) v.publish_at = new Date(v.publish_at).toISOString();
          else delete v.publish_at;
          if (p && p.id) v.id = p.id;
          await api('PUT', '/api/app/social/posts', v);
          toast('حُفظ المنشور.'); route();
        });
        clear(formWrap).appendChild(card); card.scrollIntoView({ behavior: 'smooth' });
      };
      main.appendChild(h('div', { class: 'row', style: 'margin-bottom:16px' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => postForm(null) }, icon('plus'), 'منشور جديد'),
        h('button', { class: 'btn', type: 'button', onclick: () => accountForm(null) }, icon('plus'), 'ربط حساب')));
      main.appendChild(formWrap);
      main.appendChild(h('h2', { class: 'sec-h' }, 'حساباتي'));
      main.appendChild(accounts.length
        ? h('div', { class: 'grid3' }, accounts.map(a => h('div', { class: 'card' },
            h('div', { class: 'row' }, icon('device-mobile'), h('b', null, a.platform),
              h('span', { class: 'spacer' }), statusBadge(a.status)),
            h('p', { class: 'mono', dir: 'ltr' }, a.handle),
            h('p', { class: 'small muted' }, a.url || ''),
            h('div', { class: 'row' },
              a.url ? h('a', { class: 'btn sm', href: a.url, target: '_blank', rel: 'noopener' }, 'فتح الحساب') : null,
              h('button', { class: 'btn sm', type: 'button', onclick: () => accountForm(a) }, 'تحرير'),
              h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
                if (!confirm(`حذف حساب ${a.handle}؟`)) return;
                try { await api('DELETE', `/api/app/social/accounts/${a.id}`); toast('حُذف الحساب.'); route(); }
                catch (e) { toast(errText(e), true); }
              } }, 'حذف')))))
        : emptyCard('device-mobile', 'لا حسابات مربوطة', 'اربط حسابات منشأتك لتظهر في صفحتك وتخطط منشوراتها هنا.'));
      main.appendChild(h('h2', { class: 'sec-h' }, 'المنشورات'));
      main.appendChild(list.length
        ? dataTable(['المنشور', 'القناة', 'الحالة', 'الموعد', 'إجراءات'],
          list.map(p => h('tr', null,
            td('المنشور', h('b', null, p.title),
              p.text ? h('div', { class: 'small muted' }, String(p.text).slice(0, 120)) : null),
            td('القناة', p.channel || '—'), td('الحالة', statusBadge(p.status)),
            td('الموعد', fmtDate(p.publish_at)),
            td('إجراءات', h('div', { class: 'row' },
              h('button', { class: 'btn sm', type: 'button', onclick: () => postForm(p) }, 'تحرير'),
              h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
                if (!confirm('حذف هذا المنشور؟')) return;
                try { await api('DELETE', `/api/app/social/posts/${p.id}`); toast('حُذف المنشور.'); route(); }
                catch (e) { toast(errText(e), true); }
              } }, 'حذف'))))))
        : emptyCard('speakerphone', 'لا منشورات بعد', 'خطط منشوراتك وجدولها، وستظهر في تقويم المحتوى.'));
      return null;
    });
  }
  async function viewMedia() {
    await section('media', 'مكتبة الصور والمقاطع',
      'صور منشأتك ومقاطعها وملفاتها. انسخ رابط أي ملف لاستخدامه في مقال أو منتج أو منشور.',
      null, async (main) => {
      const d = await api('GET', '/api/app/media');
      const items = itemsOf(d);
      const out = h('div');
      const urlForm = formCard('إضافة ملف برابط', [
        { key: 'url', label: 'رابط الصورة أو المقطع (https)', ltr: true, wide: true },
        { key: 'alt_ar', label: 'وصف بديل للصورة', wide: true },
      ], 'إضافة للمكتبة', async (v) => {
        if (!v.url) throw new Error('الصق رابط الملف.');
        await api('PUT', '/api/app/media', v); toast('أُضيف الملف إلى مكتبتك.'); route();
      });
      const fileIn = h('input', { type: 'file', accept: 'image/*,video/mp4,application/pdf',
        'aria-label': 'اختيار ملف للرفع' });
      const upBtn = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        const file = fileIn.files && fileIn.files[0];
        if (!file) { toast('اختر ملفًا أولًا.', true); return; }
        if (file.size > 3.5 * 1024 * 1024) { toast('الملف أكبر من 3.5 ميغابايت؛ ارفعه برابط بدلًا من ذلك.', true); return; }
        upBtn.disabled = true; clear(out);
        try {
          const dataUrl = await new Promise((res, rej) => {
            const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej;
            r.readAsDataURL(file);
          });
          await api('PUT', '/api/app/media',
            { filename: file.name, content_type: file.type, data: String(dataUrl) });
          toast('رُفع الملف إلى مكتبتك.'); route();
        } catch (e) { out.appendChild(errBox(e)); upBtn.disabled = false; }
      } }, icon('upload'), 'رفع الملف');
      main.appendChild(h('div', { class: 'grid2' }, urlForm.card,
        h('div', { class: 'card' }, h('h3', null, 'رفع ملف من جهازك'),
          h('p', { class: 'small muted' }, d.upload_ready
            ? 'صورة أو مقطع MP4 أو PDF حتى 3.5 ميغابايت.'
            : 'التخزين المباشر غير مفعّل في المنصة بعد؛ أضف ملفاتك بروابطها من البطاقة المجاورة.'),
          out, fld('الملف', fileIn), upBtn)));
      main.appendChild(h('h2', { class: 'sec-h' }, `ملفاتي (${num(items.length)})`));
      main.appendChild(items.length
        ? h('div', { class: 'media-grid' }, items.map(m => h('div', { class: 'card media-card' },
            m.kind === 'image'
              ? h('img', { src: m.url, alt: m.alt_ar || '', loading: 'lazy' })
              : h('div', { class: 'media-ph' }, icon(m.kind === 'video' ? 'video' : 'file')),
            h('p', { class: 'small mono', dir: 'ltr' }, String(m.url).split('/').pop().slice(0, 40)),
            h('p', { class: 'small muted' }, m.alt_ar || m.kind || ''),
            h('div', { class: 'row' }, copyBtn(m.url, 'نسخ الرابط'),
              h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
                if (!confirm('حذف هذا الملف من مكتبتك؟')) return;
                try { await api('DELETE', `/api/app/media/${m.id}`); toast('حُذف الملف.'); route(); }
                catch (e) { toast(errText(e), true); }
              } }, 'حذف')))))
        : emptyCard('photo', 'مكتبتك فارغة', 'أضف صور منتجاتك ومقالاتك بروابطها أو ارفعها من جهازك.'));
      return null;
    });
  }

  async function viewCustomers() {
    await section('customers', 'العملاء',
      'حسابات عملائك على صفحتك، ومشترو طلباتك، وعملاؤك الذين تضيفهم يدويًا.', null, async (main) => {
      const d = await api('GET', '/api/app/customers');
      const accounts = d.accounts || [], buyers = d.buyers || [], manual = d.manual || [];
      const formWrap = h('div');
      const manualForm = (c) => {
        const { card } = formCard(c && c.id ? `تحرير عميل: ${c.name}` : 'عميل يدوي جديد', [
          { key: 'name', label: 'الاسم', value: c && c.name, wide: true },
          { key: 'email', label: 'البريد الإلكتروني', value: c && c.email, ltr: true },
          { key: 'phone', label: 'الجوال', value: c && c.phone, ltr: true },
          { key: 'company_name', label: 'المنشأة', value: c && c.company_name },
          { key: 'kind', label: 'النوع', type: 'select', value: (c && c.kind) || 'person',
            options: [['person', 'فرد'], ['company', 'منشأة']] },
        ], 'حفظ العميل', async (v) => {
          if (!v.name) throw new Error('أدخل اسم العميل.');
          if (c && c.id) v.id = c.id;
          await api('PUT', '/api/app/customers', v);
          toast('حُفظ العميل.'); route();
        }, 'العميل اليدوي يصلح لإصدار فواتير يدوية له من قسم المالية.');
        clear(formWrap).appendChild(card); card.scrollIntoView({ behavior: 'smooth' });
      };
      main.appendChild(h('div', { class: 'row', style: 'margin-bottom:16px' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => manualForm(null) },
          icon('plus'), 'عميل يدوي'),
        h('a', { class: 'btn', href: '#/leads' }, 'العملاء المحتملون')));
      main.appendChild(formWrap);
      main.appendChild(h('h2', { class: 'sec-h' }, 'حسابات على صفحتك'));
      main.appendChild(accounts.length
        ? dataTable(['العميل', 'البريد', 'الجوال', 'طلباته', 'مدفوعاته', 'منذ'],
          accounts.map(c => h('tr', null,
            td('العميل', h('b', null, c.name || '—')),
            td('البريد', h('span', { dir: 'ltr' }, c.email || '—')),
            td('الجوال', h('span', { dir: 'ltr' }, c.phone || '—')),
            td('طلباته', num(c.orders_count)),
            td('مدفوعاته', moneyEl(c.paid_total, 'SAR')),
            td('منذ', fmtDay(c.created_at)))))
        : emptyCard('users', 'لا حسابات بعد', 'عملاؤك يسجلون حساباتهم من صفحتك ويظهرون هنا.'));
      main.appendChild(h('h2', { class: 'sec-h' }, 'مشترو الطلبات'));
      main.appendChild(buyers.length
        ? dataTable(['العميل', 'البريد', 'الطلبات', 'المدفوعة', 'إجمالي الإنفاق', 'آخر طلب'],
          buyers.map(c => h('tr', null,
            td('العميل', h('b', null, c.name || '—')),
            td('البريد', h('span', { dir: 'ltr' }, c.email || '—')),
            td('الطلبات', num(c.orders_count)), td('المدفوعة', moneyEl(c.paid_total, 'SAR')),
            td('إجمالي الإنفاق', moneyEl(c.paid_total, 'SAR')),
            td('آخر طلب', fmtDay(c.last_order_at)))))
        : emptyCard('clipboard-list', 'لا مشترين بعد', 'من يشتري من صفحتك يظهر هنا مع إجمالي إنفاقه.'));
      main.appendChild(h('h2', { class: 'sec-h' }, 'عملائي اليدويون'));
      main.appendChild(manual.length
        ? dataTable(['العميل', 'التواصل', 'المنشأة', 'إجراءات'],
          manual.map(c => h('tr', null,
            td('العميل', h('b', null, c.name)),
            td('التواصل', h('span', { dir: 'ltr' }, c.email || c.phone || '—')),
            td('المنشأة', c.company_name || '—'),
            td('إجراءات', h('button', { class: 'btn sm', type: 'button',
              onclick: () => manualForm(c) }, icon('pencil'), 'تحرير')))))
        : emptyCard('user-check', 'لا عملاء يدويين', 'أضف عملاء تتعامل معهم خارج الصفحة لتفوتر لهم يدويًا.'));
      return null;
    });
  }
  async function viewLeads() {
    await section('customers', 'إدارة العملاء المحتملين',
      'من استفسر أو ترك بياناته عندك: تابعه حتى يصبح عميلًا.', null, async (main) => {
      const d = await api('GET', '/api/app/leads');
      const leads = itemsOf(d);
      const formWrap = h('div');
      const leadForm = (l) => {
        const { card } = formCard(l && l.id ? `تحرير: ${l.name}` : 'عميل محتمل جديد', [
          { key: 'name', label: 'الاسم', value: l && l.name, wide: true },
          { key: 'email', label: 'البريد', value: l && l.email, ltr: true },
          { key: 'phone', label: 'الجوال', value: l && l.phone, ltr: true },
          { key: 'company', label: 'المنشأة', value: l && l.company },
          { key: 'status', label: 'الحالة', type: 'select', value: (l && l.status) || 'new',
            options: [['new', 'جديد'], ['contacted', 'تم التواصل'], ['qualified', 'مؤهل'],
              ['converted', 'تحوّل لعميل'], ['lost', 'خسرناه'], ['spam', 'مزعج']] },
          { key: 'interest', label: 'الاهتمام', value: l && l.interest },
          { key: 'message', label: 'رسالته أو ملاحظات المتابعة', type: 'textarea', wide: true, value: l && l.message },
        ], 'حفظ', async (v) => {
          if (!v.name) throw new Error('أدخل الاسم.');
          if (l && l.id) v.id = l.id;
          await api('PUT', '/api/app/leads', v);
          toast('حُفظ العميل المحتمل.'); route();
        });
        clear(formWrap).appendChild(card); card.scrollIntoView({ behavior: 'smooth' });
      };
      main.appendChild(h('div', { class: 'row', style: 'margin-bottom:16px' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => leadForm(null) },
          icon('plus'), 'عميل محتمل')));
      main.appendChild(formWrap);
      main.appendChild(leads.length
        ? dataTable(['الاسم', 'التواصل', 'الاهتمام', 'المصدر', 'الحالة', 'الوقت', 'إجراءات'],
          leads.map(l => {
            const st = selIn([['new', 'جديد'], ['contacted', 'تم التواصل'], ['qualified', 'مؤهل'],
              ['converted', 'تحوّل لعميل'], ['lost', 'خسرناه'], ['spam', 'مزعج']], l.status);
            st.addEventListener('change', async () => {
              try { await api('PUT', '/api/app/leads', { id: l.id, status: st.value }); toast('حُدثت الحالة.'); }
              catch (e) { toast(errText(e), true); route(); }
            });
            return h('tr', null,
              td('الاسم', h('b', null, l.name || '—')),
              td('التواصل', h('span', { dir: 'ltr' }, l.email || l.phone || '—')),
              td('الاهتمام', l.interest || '—'), td('المصدر', l.source || '—'),
              td('الحالة', st), td('الوقت', fmtDate(l.created_at)),
              td('إجراءات', h('button', { class: 'btn sm', type: 'button',
                onclick: () => leadForm(l) }, 'تحرير')));
          }))
        : emptyCard('user-search', 'لا عملاء محتملين بعد',
          'استفسارات صفحتك تتحول تلقائيًا إلى عملاء محتملين هنا.'));
      return null;
    });
  }
  async function viewFinance() {
    await section('finance', 'الفواتير والمدفوعات',
      'فواتير طلبات عملائك ومدفوعاتهم وفواتيرك اليدوية. مفاتيح دفع متجرك في الإعدادات.',
      h('a', { class: 'btn', href: '#/settings' }, icon('credit-card'), 'مفاتيح الدفع'), async (main) => {
      const [d, cust] = await Promise.all([api('GET', '/api/app/finance'),
        api('GET', '/api/app/customers').catch(() => ({}))]);
      const t = d.totals || {};
      const formWrap = h('div');
      const manualForm = () => {
        const customers = cust.manual || [];
        if (!customers.length) {
          clear(formWrap).appendChild(h('div', { class: 'alert warn' },
            'أضف عميلًا يدويًا أولًا من صفحة العملاء، ثم أصدر فاتورته هنا. ',
            h('a', { href: '#/customers' }, 'فتح العملاء')));
          return;
        }
        const { card } = formCard('فاتورة يدوية جديدة', [
          { key: 'customer_id', label: 'العميل', type: 'select',
            options: customers.map(c => [c.id, c.name]) },
          { key: 'notes', label: 'الوصف', wide: true },
          { key: 'subtotal', label: 'المبلغ قبل الضريبة (ريال) — تُضاف 15% ضريبة', type: 'number' },
          { key: 'due_at', label: 'تاريخ الاستحقاق', type: 'date' },
        ], 'إصدار الفاتورة', async (v) => {
          if (!(v.subtotal > 0)) throw new Error('أدخل مبلغ الفاتورة.');
          v.customer_id = Number(v.customer_id);
          await api('PUT', '/api/app/finance/invoices', v);
          toast('صدرت الفاتورة.'); route();
        });
        clear(formWrap).appendChild(card); card.scrollIntoView({ behavior: 'smooth' });
      };
      main.appendChild(h('div', { class: 'grid4' },
        kpiCard('wallet', 'المقبوض من الطلبات', moneyEl(t.collected_total, 'SAR'), `${num(t.paid_orders)} طلب مدفوع · هذا الشهر ${groupDigits(t.collected_month || 0)}`),
        kpiCard('inbox', 'بانتظار الدفع', moneyEl(t.awaiting_total, 'SAR'), 'طلبات لم تُدفع بعد'),
        kpiCard('receipt', 'الضريبة المحصلة', moneyEl(t.vat_collected, 'SAR'), 'من طلباتك المدفوعة'),
        kpiCard('receipt', 'فواتيري اليدوية', num((d.manual_invoices || []).length), 'فاتورة يدوية صادرة')));
      main.appendChild(h('div', { class: 'row', style: 'margin:16px 0' },
        h('button', { class: 'btn primary', type: 'button', onclick: manualForm },
          icon('plus'), 'فاتورة يدوية')));
      main.appendChild(formWrap);
      main.appendChild(h('h2', { class: 'sec-h' }, 'فواتير الطلبات'));
      main.appendChild((d.order_invoices || []).length
        ? dataTable(['المرجع', 'العميل', 'العنصر', 'الإجمالي', 'الحالة', 'الوقت'],
          d.order_invoices.map(o => h('tr', null,
            td('المرجع', h('span', { class: 'mono' }, o.invoice_ref || o.ref_code)),
            td('العميل', o.customer_name || '—'), td('العنصر', o.paid_at ? 'مدفوع' : 'غير مدفوع بعد'),
            td('الإجمالي', moneyEl(o.total, o.currency)), td('الحالة', ordBadge(o.fulfillment_status)),
            td('الوقت', fmtDate(o.created_at)))))
        : emptyCard('receipt', 'لا فواتير طلبات بعد', 'طلبات عملائك المدفوعة والمفتوحة تظهر هنا.'));
      main.appendChild(h('h2', { class: 'sec-h' }, 'المدفوعات'));
      main.appendChild((d.payments || []).length
        ? dataTable(['المرجع', 'العميل', 'المبلغ', 'الحالة', 'الوقت'],
          d.payments.map(p => h('tr', null,
            td('المرجع', h('span', { class: 'mono' }, p.ref_code || p.id)),
            td('العميل', p.mode === 'live' ? 'فعلي' : 'تجريبي'),
            td('المبلغ', moneyEl(p.amount, p.currency)),
            td('الحالة', statusBadge(p.status)), td('الوقت', fmtDate(p.created_at)))))
        : emptyCard('credit-card', 'لا مدفوعات بعد', 'مدفوعات بوابة الدفع على صفحتك تظهر هنا.'));
      main.appendChild(h('h2', { class: 'sec-h' }, 'فواتيري اليدوية'));
      main.appendChild((d.manual_invoices || []).length
        ? dataTable(['الرقم', 'العميل', 'الوصف', 'الإجمالي', 'الحالة', 'الاستحقاق', 'إجراءات'],
          d.manual_invoices.map(inv => h('tr', null,
            td('الرقم', h('span', { class: 'mono' }, inv.number || inv.ref || inv.id)),
            td('العميل', inv.customer_name || '—'), td('الوصف', inv.notes || '—'),
            td('الإجمالي', moneyEl(inv.total, 'SAR')), td('الحالة', statusBadge(inv.status)),
            td('الاستحقاق', fmtDay(inv.due_at)),
            td('إجراءات', inv.status === 'issued' ? h('div', { class: 'row' },
              h('button', { class: 'btn sm primary', type: 'button', onclick: async () => {
                try { await api('PUT', `/api/app/finance/invoices/${inv.id}/status`, { status: 'paid' });
                  toast('عُلّمت الفاتورة مدفوعة.'); route(); }
                catch (e) { toast(errText(e), true); }
              } }, 'تعليم مدفوعة'),
              h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
                if (!confirm('إلغاء هذه الفاتورة؟')) return;
                try { await api('PUT', `/api/app/finance/invoices/${inv.id}/status`, { status: 'void' });
                  toast('أُلغيت الفاتورة.'); route(); }
                catch (e) { toast(errText(e), true); }
              } }, 'إلغاء')) : null))))
        : emptyCard('receipt', 'لا فواتير يدوية', 'أصدر فاتورة لعميل يدوي خارج طلبات الصفحة.'));
      return null;
    });
  }
  async function viewAffiliates() {
    await section('affiliate', 'المسوقون والإحالات والعمولات',
      'مسوقون برابط خاص لكل واحد، وعمولة على كل طلب مدفوع يأتي من رابطهم.', null, async (main) => {
      const d = await api('GET', '/api/app/affiliates');
      const partners = d.partners || [], refs = d.referrals || [];
      const totals = { due: partners.reduce((a, p) => a + Number(p.commission_due || 0), 0),
        paid: partners.reduce((a, p) => a + Number(p.commission_paid || 0), 0) };
      const formWrap = h('div');
      const partnerForm = (p) => {
        const { card } = formCard(p && p.id ? `تحرير مسوق: ${p.display_name}` : 'مسوق جديد', [
          { key: 'display_name', label: 'اسم المسوق', value: p && p.display_name, wide: true,
            hint: 'يُنشأ له رابط خاص تلقائيًا: صفحتك/?ref=رمز' },
          { key: 'status', label: 'الحالة', type: 'select', value: (p && p.status) || 'active',
            options: [['active', 'نشط'], ['suspended', 'موقوف']] },
        ], 'حفظ المسوق', async (v) => {
          if (!v.display_name) throw new Error('أدخل اسم المسوق.');
          if (p && p.id) v.id = p.id;
          await api('PUT', '/api/app/affiliates', v);
          toast('حُفظ المسوق.'); route();
        });
        clear(formWrap).appendChild(card); card.scrollIntoView({ behavior: 'smooth' });
      };
      const rateForm = formCard('نسبة العمولة', [
        { key: 'commission_rate', label: 'عمولة المسوق من إجمالي الطلب المدفوع %', type: 'number',
          value: d.commission_rate, hint: 'تُحتسب لحظة تأكد الدفع، وتُثبَّت نسبتها على كل إحالة.' },
      ], 'حفظ النسبة', async (v) => {
        await api('PUT', '/api/app/affiliates', v); toast('حُفظت نسبة العمولة.'); route();
      });
      main.appendChild(h('div', { class: 'grid4' },
        kpiCard('users-group', 'المسوقون', num(partners.length), 'برابط خاص لكل مسوق'),
        kpiCard('link', 'الإحالات', num(refs.length), 'طلبات واستفسارات من روابطهم'),
        kpiCard('wallet', 'عمولات مستحقة', moneyEl(totals.due, 'SAR'), 'معتمدة بانتظار الصرف'),
        kpiCard('wallet', 'عمولات مدفوعة', moneyEl(totals.paid, 'SAR'), 'صُرفت لمسوقيك')));
      main.appendChild(h('div', { class: 'grid2', style: 'margin-top:16px' }, rateForm.card,
        h('div', { class: 'card' }, h('h3', null, 'كيف تعمل؟'),
          h('p', { class: 'small muted' },
            'شارك كل مسوق رابطه الخاص. أي طلب أو استفسار أو حجز يأتي منه يُسجَّل إحالة، ' +
            'وعند تأكد دفع الطلب تُعتمد العمولة تلقائيًا، ثم تعلّمها مدفوعة بعد صرفها.'))));
      main.appendChild(h('div', { class: 'row', style: 'margin:16px 0' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => partnerForm(null) },
          icon('plus'), 'مسوق جديد')));
      main.appendChild(formWrap);
      main.appendChild(h('h2', { class: 'sec-h' }, 'المسوقون'));
      main.appendChild(partners.length
        ? dataTable(['المسوق', 'الرابط الخاص', 'إحالاته', 'عمولاته المستحقة', 'المدفوعة له', 'الحالة', 'إجراءات'],
          partners.map(p => h('tr', null,
            td('المسوق', h('b', null, p.display_name)),
            td('الرابط الخاص', h('span', { class: 'mono small', dir: 'ltr' }, p.link), ' ', copyBtn(p.link)),
            td('إحالاته', num(p.referrals_count)),
            td('عمولاته المستحقة', moneyEl(p.commission_due, 'SAR')),
            td('المدفوعة له', moneyEl(p.commission_paid, 'SAR')),
            td('الحالة', statusBadge(p.status)),
            td('إجراءات', h('button', { class: 'btn sm', type: 'button',
              onclick: () => partnerForm(p) }, 'تحرير')))))
        : emptyCard('users-group', 'لا مسوقين بعد', 'أضف أول مسوق وشاركه رابطه الخاص.'));
      main.appendChild(h('h2', { class: 'sec-h' }, 'الإحالات'));
      main.appendChild(refs.length
        ? dataTable(['المسوق', 'النوع', 'العميل', 'الطلب', 'قيمة الطلب', 'العمولة', 'الحالة', 'إجراءات'],
          refs.map(r => h('tr', null,
            td('المسوق', r.partner_name || '—'),
            td('النوع', 'إحالة'),
            td('العميل', h('span', { class: 'mono', dir: 'ltr' }, r.code || '—')),
            td('الطلب', h('span', { class: 'mono' }, r.ref_code || '—')),
            td('قيمة الطلب', moneyEl(r.order_total, 'SAR')),
            td('العمولة', moneyEl(r.commission_amount, 'SAR')),
            td('الحالة', statusBadge(r.status)),
            td('إجراءات', h('div', { class: 'row' },
              r.status === 'pending' ? h('button', { class: 'btn sm', type: 'button', onclick: async () => {
                try { await api('PUT', `/api/app/affiliates/referrals/${r.id}/status`, { status: 'approved' });
                  toast('اعتُمدت الإحالة.'); route(); } catch (e) { toast(errText(e), true); }
              } }, 'اعتماد') : null,
              r.status === 'approved' ? h('button', { class: 'btn sm primary', type: 'button', onclick: async () => {
                try { await api('PUT', `/api/app/affiliates/referrals/${r.id}/status`, { status: 'paid' });
                  toast('عُلّمت العمولة مدفوعة.'); route(); } catch (e) { toast(errText(e), true); }
              } }, 'تعليم مدفوعة') : null,
              ['pending', 'approved'].includes(r.status)
                ? h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
                  if (!confirm('رفض هذه الإحالة؟')) return;
                  try { await api('PUT', `/api/app/affiliates/referrals/${r.id}/status`, { status: 'rejected' });
                    toast('رُفضت الإحالة.'); route(); } catch (e) { toast(errText(e), true); }
                } }, 'رفض') : null)))))
        : emptyCard('link', 'لا إحالات بعد', 'أول طلب من رابط مسوق يظهر هنا.'));
      return null;
    });
  }
  async function viewLinks() {
    await section('tracking', 'روابط التتبع',
      'روابط قصيرة لحملاتك تقيس النقرات. الرابط يقود إلى صفحة في موقعك.', null, async (main) => {
      const items = itemsOf(await api('GET', '/api/app/links'));
      const formWrap = h('div');
      const linkForm = (l) => {
        const { card } = formCard(l && l.id ? `تحرير رابط: ${l.name}` : 'رابط تتبع جديد', [
          { key: 'name', label: 'اسم الرابط', value: l && l.name, wide: true },
          { key: 'destination', label: 'الوجهة داخل صفحتك', value: l && l.destination, ltr: true, wide: true,
            hint: 'مثال: /services أو /blog' },
          { key: 'status', label: 'الحالة', type: 'select', value: (l && l.status) || 'active',
            options: [['active', 'نشط'], ['paused', 'متوقف'], ['archived', 'مؤرشف']] },
        ], 'حفظ الرابط', async (v) => {
          if (!v.name) throw new Error('أدخل اسم الرابط.');
          if (l && l.id) v.id = l.id;
          await api('PUT', '/api/app/links', v);
          toast('حُفظ الرابط.'); route();
        });
        clear(formWrap).appendChild(card); card.scrollIntoView({ behavior: 'smooth' });
      };
      main.appendChild(h('div', { class: 'row', style: 'margin-bottom:16px' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => linkForm(null) },
          icon('plus'), 'رابط جديد')));
      main.appendChild(formWrap);
      main.appendChild(items.length
        ? dataTable(['الرابط', 'الرابط القصير', 'الوجهة', 'النقرات', 'الحالة', 'إجراءات'],
          items.map(l => h('tr', null,
            td('الرابط', h('b', null, l.name)),
            td('الرابط القصير', h('span', { class: 'mono small', dir: 'ltr' }, l.short_url), ' ', copyBtn(l.short_url)),
            td('الوجهة', h('span', { class: 'mono small', dir: 'ltr' }, l.destination)),
            td('النقرات', num(l.clicks)), td('الحالة', statusBadge(l.status)),
            td('إجراءات', h('button', { class: 'btn sm', type: 'button',
              onclick: () => linkForm(l) }, 'تحرير')))))
        : emptyCard('link', 'لا روابط تتبع', 'أنشئ رابطًا لكل حملة لتعرف أيها يجلب العملاء.'));
      return null;
    });
  }
  async function viewCampaigns() {
    await section('campaigns', 'الحملات التسويقية',
      'حملاتك بأهدافها وتكلفتها وحالتها، لتقارن عائدها بإيراداتك.', null, async (main) => {
      const items = itemsOf(await api('GET', '/api/app/campaigns'));
      const formWrap = h('div');
      const campForm = (c) => {
        const { card } = formCard(c && c.id ? `تحرير حملة: ${c.name}` : 'حملة جديدة', [
          { key: 'name', label: 'اسم الحملة', value: c && c.name, wide: true },
          { key: 'slug', label: 'الرابط المختصر (إنجليزي)', value: c && c.slug, ltr: true },
          { key: 'status', label: 'الحالة', type: 'select', value: (c && c.status) || 'draft',
            options: [['draft', 'مسودة'], ['active', 'جارية'], ['paused', 'متوقفة'], ['ended', 'منتهية']] },
          { key: 'objective', label: 'الهدف والقناة', value: c && c.objective, wide: true },
          { key: 'cost_amount', label: 'التكلفة الفعلية (ريال)', type: 'number', value: c && c.cost_amount },
        ], 'حفظ الحملة', async (v) => {
          if (!v.name) throw new Error('أدخل اسم الحملة.');
          v.slug = slugify(v.slug) || slugify(v.name) || `campaign-${Date.now().toString(36)}`;
          if (c && c.id) v.id = c.id;
          await api('PUT', '/api/app/campaigns', v);
          toast('حُفظت الحملة.'); route();
        });
        clear(formWrap).appendChild(card); card.scrollIntoView({ behavior: 'smooth' });
      };
      main.appendChild(h('div', { class: 'row', style: 'margin-bottom:16px' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => campForm(null) },
          icon('plus'), 'حملة جديدة')));
      main.appendChild(formWrap);
      main.appendChild(items.length
        ? dataTable(['الحملة', 'الهدف والقناة', 'التكلفة', 'الحالة', 'إجراءات'],
          items.map(c => h('tr', null,
            td('الحملة', h('b', null, c.name)),
            td('الهدف والقناة', c.objective || '—'),
            td('التكلفة', moneyEl(c.cost_amount, 'SAR')), td('الحالة', statusBadge(c.status)),
            td('إجراءات', h('button', { class: 'btn sm', type: 'button',
              onclick: () => campForm(c) }, 'تحرير')))))
        : emptyCard('speakerphone', 'لا حملات بعد', 'وثّق أول حملة لتقارن تكلفتها بما تجلبه.'));
      return null;
    });
  }

  async function viewVerification() {
    await section('verification', 'مركز التحقق والرصد الذكي',
      'فحص ورصد حسابات ومحتوى السوشال بأدوات مجانية. نتائجك خاصة بمنشأتك وحدها.', null, async (main) => {
      const d = await api('GET', '/api/app/verification');
      const catalog = (d.catalog || []).filter(c => c.enabled !== false);
      const runs = d.runs || [];
      const u = d.usage || {};
      const out = h('div'), resultWrap = h('div');
      const toolSel = h('select', { 'aria-label': 'أداة الفحص' });
      catalog.forEach((c, i) => toolSel.appendChild(h('option', { value: i },
        `${c.platform || c.provider} — ${c.display_name || c.endpoint}`)));
      const hint = h('p', { class: 'small muted' });
      const inputIn = areaIn('{}', null, true);
      const paintHint = () => {
        const c = catalog[Number(toolSel.value)];
        hint.textContent = c
          ? (c.instructions_ar || c.description || 'أدخل مدخلات الأداة بصيغة JSON كما في تعليماتها.')
          : 'لا أدوات متاحة الآن.';
        if (c && c.input_schema) {
          const ex = c.input_schema.example || c.input_schema.example_input;
          if (ex) inputIn.value = JSON.stringify(ex, null, 2);
        }
      };
      toolSel.addEventListener('change', paintHint);
      paintHint();
      const runBtn = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        clear(out); clear(resultWrap);
        const c = catalog[Number(toolSel.value)];
        if (!c) { out.appendChild(errBox(new Error('اختر أداة فحص أولًا.'))); return; }
        let input;
        try { input = JSON.parse(inputIn.value || '{}'); }
        catch (_) { out.appendChild(errBox(new Error('المدخلات ليست JSON صالحًا.'))); return; }
        runBtn.disabled = true;
        try {
          const r = await api('POST', '/api/app/verification/run',
            { provider: c.provider, endpoint: c.endpoint, input });
          toast('اكتمل الفحص.');
          resultWrap.appendChild(h('div', { class: 'card' }, h('h3', null, 'نتيجة الفحص'),
            h('pre', { class: 'code-block', dir: 'ltr' },
              JSON.stringify(r.result || r, null, 2).slice(0, 6000))));
        } catch (e) { out.appendChild(errBox(e)); }
        runBtn.disabled = false;
      } }, icon('shield-check'), 'تشغيل الفحص');
      main.appendChild(h('div', { class: 'grid4' },
        kpiCard('shield-check', 'فحوص هذا الشهر', num(u.verify_runs_month),
          u.limit == null ? 'بدون حد شهري' : `من حد ${num(u.limit)} في باقتك`),
        kpiCard('world', 'الأدوات المتاحة', num(catalog.length), 'أدوات مجانية فقط'),
        kpiCard('history', 'فحوص سابقة', num(runs.length), 'نتائجك محفوظة لك وحدك')));
      main.appendChild(h('div', { class: 'card', style: 'margin-top:16px' },
        h('h3', null, 'فحص جديد'), out,
        fld('أداة الفحص', toolSel), hint,
        fld('مدخلات الفحص (JSON)', inputIn), runBtn,
        h('p', { class: 'small muted' }, d.note_ar ||
          'الفحص يستخدم الأدوات المجانية فقط ولا يخصم منك شيئًا.')));
      main.appendChild(resultWrap);
      main.appendChild(h('h2', { class: 'sec-h' }, 'فحوصي السابقة'));
      main.appendChild(runs.length
        ? dataTable(['المنصة', 'الأداة', 'الحالة', 'الوقت', 'النتيجة'],
          runs.map(r => h('tr', null,
            td('المنصة', r.platform || r.provider),
            td('الأداة', h('span', { class: 'mono small' }, r.endpoint)),
            td('الحالة', statusBadge(r.status)), td('الوقت', fmtDate(r.created_at)),
            td('النتيجة', r.result_id ? h('button', { class: 'btn sm', type: 'button', onclick: async () => {
              clear(resultWrap);
              try {
                const dd = await api('GET', `/api/app/verification/results/${r.result_id}`);
                resultWrap.appendChild(h('div', { class: 'card' }, h('h3', null, 'نتيجة الفحص'),
                  h('pre', { class: 'code-block', dir: 'ltr' },
                    JSON.stringify(dd.result || dd, null, 2).slice(0, 6000))));
                resultWrap.scrollIntoView({ behavior: 'smooth' });
              } catch (e) { toast(errText(e), true); }
            } }, 'عرض') : null))))
        : emptyCard('shield-check', 'لا فحوص بعد', 'شغّل أول فحص وستُحفظ نتيجته هنا.'));
      return null;
    });
  }

  async function viewDesign() {
    await section('design', 'تصميم الصفحة بالذكاء',
      'صمم صفحتك جذريًا: قوالب مختلفة فعلًا، ألوان وهيرو وأقسام بترتيبك، أو خلّ مساعدك الذكي يصممها بالكلام. النشر فوري بدون انتظار، والتراجع بضغطة.',
      null, async (main) => {
      const d = await api('GET', '/api/app/design');
      const opts = d.options || {};
      let draft = JSON.parse(JSON.stringify(d.draft || {}));
      const out = h('div');
      const previewBox = h('div', { class: 'card' }, h('h3', null, 'معاينة حية'),
        h('p', { class: 'small muted' }, 'احفظ المسودة ثم حدّث المعاينة لترى صفحتك الحقيقية بالتصميم الجديد قبل نشره.'));
      const frame = h('iframe', { title: 'معاينة تصميم الصفحة', class: 'design-frame',
        style: 'width:100%;height:560px;border:1px solid var(--line,#ddd);border-radius:16px;background:#fff' });
      previewBox.appendChild(frame);
      const refreshPreview = async () => {
        const r = await api('POST', '/api/app/design/preview');
        frame.src = r.preview_url;
        return r.preview_url;
      };
      const save = async (publish) => {
        clear(out);
        await api('PUT', '/api/app/design', { design: draft });
        if (publish) await api('POST', '/api/app/design/publish', {});
        toast(publish ? 'نُشر تصميمك على صفحتك فورًا.' : 'حُفظت المسودة.');
        await refreshPreview();
        if (publish) setTimeout(() => route(), 600);
      };
      const actionRow = h('div', { class: 'row', style: 'gap:10px;flex-wrap:wrap' },
        h('button', { class: 'btn', type: 'button', onclick: async (e) => {
          e.target.disabled = true; try { await save(false); } catch (err) { out.appendChild(errBox(err)); }
          e.target.disabled = false; } }, 'حفظ مسودة ومعاينة'),
        h('button', { class: 'btn primary', type: 'button', onclick: async (e) => {
          if (!confirm('نشر هذا التصميم على صفحتك الآن؟')) return;
          e.target.disabled = true; try { await save(true); } catch (err) { out.appendChild(errBox(err)); }
          e.target.disabled = false; } }, 'نشر التصميم الآن'),
        h('button', { class: 'btn', type: 'button', onclick: async () => {
          try { const u = await refreshPreview(); window.open(u, '_blank', 'noopener'); }
          catch (err) { toast(errText(err), true); } } }, 'فتح المعاينة في نافذة'),
        d.has_unpublished ? h('span', { class: 'badge warn' }, 'عندك مسودة غير منشورة') : null,
        h('span', { class: 'badge' }, `المنشور: نسخة ${d.published_version || 1}`));
      main.appendChild(out);
      /* ---- design v2: chat, AI key, background/hero/header/motion/pages ---- */
      const ensureObj = (k) => (draft[k] && typeof draft[k] === 'object' && !Array.isArray(draft[k]))
        ? draft[k] : (draft[k] = {});
      const bg = ensureObj('background'), hm = ensureObj('hero_media'),
        hd = ensureObj('header'), mo = ensureObj('motion'), pages = ensureObj('pages');
      const PAGE_DEFS = [['home', 'الرئيسية'], ['services', 'الخدمات والاشتراكات'],
        ['products', 'المنتجات'], ['bookings', 'الحجوزات'], ['blog', 'المدونة'],
        ['inquiry', 'الاستفسار'], ['login', 'الدخول والحساب']];
      for (const [k] of PAGE_DEFS) {
        if (!pages[k] || typeof pages[k] !== 'object') pages[k] = {};
        pages[k].enabled = pages[k].enabled === true;
        pages[k].html = pages[k].html || ''; pages[k].css = pages[k].css || '';
        pages[k].scope_class = pages[k].scope_class || '';
      }
      const sel2 = (label, obj, key, options, def) => {
        if (obj[key] == null) obj[key] = def;
        const s = selIn(options, obj[key]);
        s.addEventListener('change', () => { obj[key] = s.value; });
        return fld(label, s);
      };
      const color2 = (label, obj, key, def) => {
        const v = /^#[0-9a-f]{6}$/i.test(obj[key] || '') ? obj[key] : def;
        if (!obj[key]) obj[key] = v;
        const input = h('input', { type: 'color', value: v });
        input.addEventListener('input', () => { obj[key] = input.value; });
        return fld(label, input);
      };
      const text2 = (label, obj, key, ph, ltr) => {
        const input = textIn(obj[key], ph, ltr);
        input.addEventListener('input', () => { obj[key] = input.value.trim(); });
        return fld(label, input);
      };
      const num2 = (label, obj, key, min, max, step, def) => {
        if (obj[key] == null) obj[key] = def;
        const input = h('input', { type: 'number', min, max, step, value: obj[key], class: 'ltr' });
        input.addEventListener('change', () => { obj[key] = Number(input.value); });
        return fld(label, input);
      };
      const range2 = (label, obj, key, min, max, step, def, fmt) => {
        if (obj[key] == null) obj[key] = def;
        const out2 = h('output', { class: 'range-val' }, fmt ? fmt(obj[key]) : String(obj[key]));
        const input = h('input', { type: 'range', min, max, step, value: obj[key],
          'aria-label': label });
        input.addEventListener('input', () => {
          obj[key] = Number(input.value);
          out2.textContent = fmt ? fmt(obj[key]) : String(obj[key]);
        });
        return fld(label, h('span', { class: 'range-row' }, input, out2));
      };
      const pctRange = (label, obj, key, def) => {
        /* stored 0..1, shown 0..100% */
        const wrap = { get v() { return Math.round((obj[key] == null ? def : obj[key]) * 100); },
          set v(x) { obj[key] = x / 100; } };
        if (obj[key] == null) obj[key] = def;
        const out2 = h('output', { class: 'range-val' }, `${wrap.v}%`);
        const input = h('input', { type: 'range', min: 0, max: 100, step: 5, value: wrap.v,
          'aria-label': label });
        input.addEventListener('input', () => { wrap.v = Number(input.value); out2.textContent = `${input.value}%`; });
        return fld(label, h('span', { class: 'range-row' }, input, out2));
      };
      const check2 = (label, obj, key, def) => {
        if (obj[key] == null) obj[key] = def;
        return h('label', { class: 'check' },
          h('input', { type: 'checkbox', checked: !!obj[key],
            onchange: (e) => { obj[key] = e.target.checked; } }), label);
      };
      /* media picker: images from the subscriber library */
      const mediaPickers = [];
      const mediaFld = (label, obj, key, ph) => {
        const input = textIn(obj[key], ph || 'https://…', true);
        input.addEventListener('input', () => { obj[key] = input.value.trim(); });
        const sel = selIn([['', 'اختر من مكتبة الصور…']], '');
        sel.addEventListener('change', () => {
          if (sel.value) { input.value = sel.value; obj[key] = sel.value; }
        });
        mediaPickers.push(sel);
        return h('div', { class: 'media-fld' }, fld(label, input), fld('من مكتبتي', sel));
      };
      api('GET', '/api/app/media').then((md) => {
        const imgs = itemsOf(md).filter((m) => m && m.url &&
          (m.kind === 'image' || /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(m.url)));
        for (const sel of mediaPickers) {
          for (const m of imgs) {
            sel.appendChild(h('option', { value: m.url },
              m.alt_ar || String(m.url).split('/').pop().slice(0, 48)));
          }
          if (!imgs.length) sel.appendChild(h('option', { value: '', disabled: true },
            'مكتبتك فاضية — أضف صورًا من قسم الصور والمقاطع'));
        }
      }).catch(() => {});
      const savePart = async (endpoint, payload, msg, btn) => {
        clear(out); if (btn) btn.disabled = true;
        try {
          await api('PUT', '/api/app/design', { design: draft });
          await api('POST', endpoint, payload);
          toast(msg); await refreshPreview();
        } catch (err) { out.appendChild(errBox(err)); out.scrollIntoView({ behavior: 'smooth' }); }
        if (btn) btn.disabled = false;
      };
      const partCard = (title, desc, body, endpoint, payloadFn, msg) =>
        h('div', { class: 'card design-part' }, h('h3', null, title),
          desc ? h('p', { class: 'small muted' }, desc) : null, body,
          h('div', { class: 'row', style: 'margin-top:8px' },
            h('button', { class: 'btn', type: 'button',
              onclick: (e) => savePart(endpoint, payloadFn(), msg, e.currentTarget) },
              'حفظ هذا الجزء ومعاينة')));

      /* chat with the design assistant (client's own AI key) */
      const aiKey = d.ai_key || {};
      let chatHistory = [];
      try { chatHistory = JSON.parse(sessionStorage.getItem('orbit-design-chat') || '[]'); }
      catch (_) { chatHistory = []; }
      if (!Array.isArray(chatHistory)) chatHistory = [];
      const chatBox = h('div', { class: 'design-chat-msgs', 'aria-live': 'polite' });
      const drawChat = () => {
        clear(chatBox);
        if (!chatHistory.length) {
          chatBox.appendChild(h('p', { class: 'small muted' },
            'اكتب وش تبي يتغير في صفحتك، مثل: «خلّ الخلفية صورة من مكتبتي وغمّقها شوي، وكبّر الشعار، وخلّ الحركة سينمائية». بيعدّل المسودة وتشوف المعاينة، والنشر ما يصير إلا بضغطتك.'));
        }
        for (const m of chatHistory) {
          chatBox.appendChild(h('div', { class: `chat-msg ${m.role === 'user' ? 'me' : 'ai'}` },
            h('b', null, m.role === 'user' ? 'أنت' : 'مساعد التصميم'),
            h('p', null, m.content)));
        }
        chatBox.scrollTop = chatBox.scrollHeight;
      };
      drawChat();
      const chatPage = selIn([['', 'التصميم العام (كل الصفحات)'],
        ...PAGE_DEFS.map(([k, l]) => [k, `صفحة ${l}`])], '');
      const chatInput = areaIn('', 'صف التصميم اللي تبيه…');
      chatInput.rows = 3;
      const chatSend = h('button', { class: 'btn primary', type: 'button' }, icon('sparkles'), 'أرسل للمساعد');
      const aiCardRef = { el: null };
      const sendChat = async () => {
        const message = chatInput.value.trim();
        if (!message) { toast('اكتب طلبك أولًا.', true); return; }
        chatHistory.push({ role: 'user', content: message });
        chatInput.value = ''; drawChat();
        chatSend.disabled = true; chatSend.textContent = 'يشتغل على تصميمك…';
        try {
          await api('PUT', '/api/app/design', { design: draft });
          const r = await api('POST', '/api/app/design/chat', {
            message, page: chatPage.value || undefined,
            history: chatHistory.slice(0, -1).slice(-20) });
          chatHistory.push({ role: 'assistant',
            content: r.reply || r.message || 'عدّلت المسودة. شوف المعاينة تحت، وإذا عجبك انشر.' });
          try { sessionStorage.setItem('orbit-design-chat',
            JSON.stringify(chatHistory.slice(-30))); } catch (_) {}
          toast('خلص المساعد. حدّثنا الصفحة بالمسودة الجديدة والمعاينة.');
          route();
        } catch (err) {
          chatHistory.pop(); drawChat();
          if (err.code === 'ai_key_missing') {
            toast('اربط مفتاح الذكاء حقك أولًا من البطاقة اللي تحت.', true);
            if (aiCardRef.el) aiCardRef.el.scrollIntoView({ behavior: 'smooth' });
          } else toast(errText(err), true);
          chatSend.disabled = false;
          clear(chatSend).append(icon('sparkles'), 'أرسل للمساعد');
        }
      };
      chatSend.addEventListener('click', sendChat);
      chatInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); }
      });
      const chatIdeas = ['خلّ الخلفية متدرجة بألوان هويتي وخلّ الحركة حيوية',
        'صمم صفحة الرئيسية كاملة بأسلوب فاخر هادئ وحط خدماتي فيها',
        'كبّر الشعار وخلّ القائمة عائمة زجاجية وأزرارها دائرية',
        'حط صورة كبيرة في أول الصفحة وغمّقها عشان العنوان يوضح'];
      const chatCard = h('div', { class: 'card design-chat' },
        h('h3', null, 'صمم بالكلام هنا'),
        h('p', { class: 'small muted' },
          'المساعد يعدّل مسودة تصميمك بمفتاح الذكاء حقك (التكلفة على حسابك عند المزود، غالبًا هللات لكل طلب). قبل الإرسال نحفظ تعديلاتك اليدوية في المسودة، والنشر يبقى بيدك.'),
        chatBox,
        h('div', { class: 'chat-ideas' }, chatIdeas.map((idea) =>
          h('button', { class: 'btn sm', type: 'button',
            onclick: () => { chatInput.value = idea; chatInput.focus(); } }, idea))),
        h('div', { class: 'grid2' }, fld('وش يعدّل؟', chatPage), fld('طلبك', chatInput)),
        h('div', { class: 'row' }, chatSend,
          chatHistory.length ? h('button', { class: 'btn sm', type: 'button', onclick: () => {
            chatHistory = [];
            try { sessionStorage.removeItem('orbit-design-chat'); } catch (_) {}
            drawChat();
          } }, 'مسح المحادثة') : null));

      /* AI key connect card (+ MCP alternative) */
      const providerOpts = (Array.isArray(opts.ai_providers) && opts.ai_providers.length
        ? opts.ai_providers.map((x) => Array.isArray(x) ? x : [x.value || x, x.label_ar || x.label || x.value || x])
        : [['openai', 'OpenAI'], ['anthropic', 'Anthropic (Claude)'],
           ['openai-compatible', 'مزود آخر متوافق مع OpenAI (مثل OpenRouter)']]);
      const keyProvider = selIn(providerOpts, aiKey.provider || providerOpts[0][0]);
      const keyModel = textIn(aiKey.model, 'فارغ = النموذج الافتراضي عند المزود', true);
      const keyBase = textIn(aiKey.base_url, 'اختياري — لمزود مخصص فقط', true);
      const keyInput = h('input', { type: 'password', class: 'ltr', autocomplete: 'off',
        placeholder: aiKey.configured ? 'الصق مفتاحًا جديدًا للاستبدال' : 'الصق مفتاحك هنا' });
      const mcpPrompt = 'أنت متصل بلوحة منشأتي في NX Orbit عبر MCP. صمم صفحة منشأتي: اقرأ التصميم الحالي أولًا، ثم عدّل المسودة (الألوان والخلفية وصورة أول الصفحة والقائمة والحركة، أو صفحة كاملة مخصصة لأي صفحة باستخدام العناصر الجاهزة مثل {{services}} و{{products}} و{{booking_form}}). ورّني رابط المعاينة ولا تنشر إلا بعد ما أقول لك انشر.';
      const aiCard = h('div', { class: 'card design-ai-key' },
        h('h3', null, aiKey.configured ? 'مفتاح الذكاء مربوط' : 'اربط مفتاح الذكاء حقك عشان تصمم بالكلام'),
        h('p', { class: 'small muted' }, aiKey.configured
          ? `مربوط الآن: ${aiKey.provider || ''}${aiKey.model ? ` · ${aiKey.model}` : ''}. تكلفة كل طلب تصميم تُحسب على حسابك عند المزود، والمفتاح محفوظ عندنا بشكل آمن ولا يظهر مرة ثانية.`
          : 'المحادثة اللي فوق تشتغل بمفتاحك أنت، فالتكلفة على حسابك عند المزود (غالبًا هللات لكل طلب) وبدون أي رسوم إضافية منا. المفتاح يُحفظ بشكل آمن ولا يظهر بعد حفظه.'),
        h('div', { class: 'grid2' },
          fld('المزود', keyProvider), fld('النموذج', keyModel),
          fld('رابط المزود الأساسي (اختياري)', keyBase), fld('المفتاح', keyInput)),
        h('div', { class: 'row', style: 'gap:10px;flex-wrap:wrap' },
          h('button', { class: 'btn primary', type: 'button', onclick: async (e) => {
            if (!keyInput.value.trim()) { toast('الصق المفتاح أولًا.', true); return; }
            e.currentTarget.disabled = true;
            try {
              await api('PUT', '/api/app/design/ai-key', {
                provider: keyProvider.value, model: keyModel.value.trim() || undefined,
                base_url: keyBase.value.trim() || undefined, api_key: keyInput.value.trim() });
              keyInput.value = '';
              toast('رُبط مفتاحك. جرّب المحادثة فوق الحين.'); route();
            } catch (err) { toast(errText(err), true); e.currentTarget.disabled = false; }
          } }, aiKey.configured ? 'استبدال المفتاح' : 'ربط المفتاح'),
          aiKey.configured ? h('button', { class: 'btn danger', type: 'button', onclick: async () => {
            if (!confirm('حذف مفتاح الذكاء؟ بتوقف محادثة التصميم لين تربط مفتاح جديد.')) return;
            try { await api('DELETE', '/api/app/design/ai-key'); toast('حُذف المفتاح.'); route(); }
            catch (err) { toast(errText(err), true); }
          } }, 'حذف المفتاح') : null),
        h('p', { class: 'small muted', style: 'margin-top:16px' },
          'أو صمم بمساعدك الخارجي عبر MCP بدون مفتاح هنا: اربطه من قسم «الذكاء الاصطناعي والربط» بصلاحية التصميم، والصق له هذا الطلب:'),
        h('div', { class: 'card mcp-prompt' }, h('p', null, mcpPrompt), copyBtn(mcpPrompt, 'نسخ الطلب')));
      aiCardRef.el = aiCard;
      main.appendChild(chatCard);
      main.appendChild(aiCard);
      main.appendChild(actionRow);

      /* background / hero media / header / motion controls */
      main.appendChild(partCard('خلفية الصفحة',
        'لون ثابت أو تدرج أو صورة من مكتبتك، مع طبقة تفتيح أو تغميق فوقها عشان النص يبقى واضح.',
        h('div', { class: 'grid3' },
          sel2('النوع', bg, 'type', [['color', 'لون ثابت'], ['gradient', 'تدرج لوني'], ['image', 'صورة']], 'color'),
          color2('لون الخلفية', bg, 'color', '#faf6ee'),
          color2('التدرج: من', bg, 'gradient_from', '#0e6b5c'),
          color2('التدرج: إلى', bg, 'gradient_to', '#faf6ee'),
          range2('زاوية التدرج', bg, 'gradient_angle', 0, 360, 5, 135, (v) => `${v}°`),
          mediaFld('صورة الخلفية', bg, 'image_url'),
          color2('لون الطبقة فوقها', bg, 'overlay_color', '#0b1220'),
          pctRange('قوة الطبقة فوقها', bg, 'overlay_opacity', 0.55),
          range2('تمويه الصورة', bg, 'blur', 0, 24, 1, 0, (v) => `${v}px`),
          sel2('مكان الصورة', bg, 'position', [['center', 'في المنتصف'], ['top', 'من فوق'],
            ['bottom', 'من تحت']], 'center'),
          check2('الخلفية ثابتة أثناء التمرير', bg, 'fixed', false)),
        '/api/app/design/background', () => ({ ...bg, background: { ...bg } }),
        'حُفظت الخلفية في المسودة. شوف المعاينة.'));
      main.appendChild(partCard('صورة أول الصفحة (الهيرو)',
        'صورة كبيرة ورا عنوانك الرئيسي. غمّقها بما يكفي عشان العنوان الأبيض يوضح عليها.',
        h('div', { class: 'grid3' },
          check2('إظهار الصورة', hm, 'show', false),
          mediaFld('الصورة', hm, 'image_url'),
          mediaFld('صورة بديلة (بوستر)', hm, 'poster_url'),
          sel2('ملء المساحة', hm, 'fit', [['cover', 'تغطي المساحة'], ['contain', 'تظهر كاملة']], 'cover'),
          range2('مكانها أفقيًا', hm, 'position_x', 0, 100, 1, 50, (v) => `${v}%`),
          range2('مكانها عموديًا', hm, 'position_y', 0, 100, 1, 50, (v) => `${v}%`),
          pctRange('تغميق فوق الصورة', hm, 'overlay_opacity', 0.25),
          sel2('ارتفاع أول الصفحة', hm, 'height', [['compact', 'قصير'], ['standard', 'متوسط'],
            ['tall', 'طويل'], ['full', 'بكامل الشاشة']], 'standard')),
        '/api/app/design/hero-media', () => ({ ...hm, hero_media: { ...hm } }),
        'حُفظت صورة أول الصفحة في المسودة. شوف المعاينة.'));
      main.appendChild(partCard('القائمة العلوية وأزرارها',
        'شكل القائمة وحجم الشعار والأزرار متناسقة مع بعضها. تقدر تخفي أزرار الدخول أو اللغة، وتضيف زر خاص فيك.',
        h('div', { class: 'grid3' },
          sel2('شكل القائمة', hd, 'variant', [['classic', 'كلاسيكية'], ['floating', 'عائمة'],
            ['minimal', 'بسيطة'], ['centered', 'في المنتصف'], ['dark-bar', 'شريط داكن']], 'classic'),
          range2('حجم الشعار', hd, 'logo_size', 24, 72, 2, 40, (v) => `${v}px`),
          sel2('مكان روابط القائمة', hd, 'nav_align', [['start', 'في البداية'], ['center', 'في المنتصف'],
            ['end', 'في الطرف']], 'start'),
          sel2('شكل الأزرار', hd, 'button_style', [['solid', 'ممتلئة'], ['outline', 'بإطار'],
            ['soft', 'خفيفة'], ['pill', 'دائرية'], ['minimal', 'نص فقط']], 'solid'),
          sel2('حجم الأزرار', hd, 'button_size', [['sm', 'صغيرة'], ['md', 'متوسطة'], ['lg', 'كبيرة']], 'md'),
          range2('انحناء زوايا الأزرار', hd, 'button_radius', 0, 99, 1, 12, (v) => `${v}px`),
          sel2('قائمة الجوال', hd, 'mobile_menu', [['panel', 'لوحة تحت القائمة'],
            ['fullscreen', 'بكامل الشاشة'], ['dropdown', 'قائمة منسدلة صغيرة']], 'panel'),
          check2('القائمة ثابتة فوق أثناء التمرير', hd, 'sticky', true),
          check2('خلفية القائمة شفافة', hd, 'transparent', false),
          check2('خلفية القائمة زجاجية', hd, 'glass', false),
          check2('إظهار زر دخول العملاء', hd, 'show_login', true),
          check2('إظهار زر حساب جديد', hd, 'show_register', true),
          check2('إظهار زر اللغة', hd, 'show_language', true),
          text2('نص زر خاص فيك (عربي)', hd, 'cta_label_ar', 'مثال: احجز الآن'),
          text2('نص الزر الخاص (إنجليزي)', hd, 'cta_label_en', 'Book now'),
          text2('رابط الزر الخاص', hd, 'cta_href', '/booking', true)),
        '/api/app/design/header', () => ({ ...hd, header: { ...hd } }),
        'حُفظت القائمة في المسودة. شوف المعاينة.'));
      main.appendChild(partCard('الحركة',
        'حركة دخول العنوان وظهور الأقسام والأرقام المعدودة. نحترم إعداد تقليل الحركة في جهاز الزائر دائمًا.',
        h('div', { class: 'grid3' },
          sel2('أسلوب الحركة العام', mo, 'preset', [['none', 'بدون حركة'], ['subtle', 'هادئة'],
            ['lively', 'حيوية'], ['cinematic', 'سينمائية'], ['playful', 'مرحة']], 'subtle'),
          sel2('دخول أول الصفحة', mo, 'hero_entrance', [['rise', 'يطلع من تحت'], ['fade', 'يظهر بهدوء'],
            ['zoom', 'يكبر شوي'], ['slide', 'يدخل من الطرف'], ['none', 'بدون']], 'rise'),
          sel2('ظهور الأقسام أثناء التمرير', mo, 'reveal', [['rise', 'تطلع من تحت'], ['fade', 'تظهر بهدوء'],
            ['stagger', 'تظهر واحد ورا الثاني'], ['none', 'بدون']], 'rise'),
          sel2('حركة البطاقات عند المرور عليها', mo, 'hover', [['lift', 'ترتفع'], ['glow', 'تتوهج بلونك'],
            ['tilt', 'تميل'], ['none', 'بدون']], 'lift'),
          range2('سرعة الحركة', mo, 'speed', 0.5, 2, 0.25, 1, (v) => `${v}×`),
          check2('شريط الكلمات المتحرك', mo, 'marquee', false),
          check2('الأرقام تُعدّ تصاعديًا', mo, 'counters', false),
          check2('صورة أول الصفحة تتحرك مع التمرير', mo, 'parallax', false)),
        '/api/app/design/motion', () => ({ ...mo, motion: { ...mo } }),
        'حُفظت الحركة في المسودة. شوف المعاينة.'));

      /* full custom page editor */
      const PLACEHOLDERS = [['{{services}}', 'خدماتك الحقيقية'], ['{{products}}', 'منتجاتك'],
        ['{{plans}}', 'باقات الاشتراك'], ['{{booking_form}}', 'خدمات الحجز'],
        ['{{inquiry_form}}', 'نموذج الاستفسار'], ['{{blog_posts}}', 'مقالات المدونة'],
        ['{{tenant_name}}', 'اسم منشأتك'], ['{{tagline}}', 'شعارك القصير'],
        ['{{logo}}', 'شعارك'], ['{{nav}}', 'روابط القائمة'],
        ['{{account_buttons}}', 'أزرار حساب العميل'], ['{{hero_title}}', 'عنوانك الرئيسي'],
        ['{{contact_email}}', 'بريدك'], ['{{contact_phone}}', 'جوالك']];
      let pageKey = 'home';
      const pageEditorBox = h('div');
      const drawPageEditor = () => {
        clear(pageEditorBox);
        const pg = pages[pageKey];
        const tabs = h('div', { class: 'page-tabs', role: 'tablist' },
          PAGE_DEFS.map(([k, l]) => h('button', { type: 'button', role: 'tab',
            class: `btn sm${k === pageKey ? ' primary' : ''}`,
            'aria-selected': k === pageKey ? 'true' : 'false',
            onclick: () => { pageKey = k; drawPageEditor(); } },
            l, pages[k].enabled ? ' ●' : '')));
        const htmlIn = areaIn(pg.html, '<section>… {{services}} …</section>', true);
        htmlIn.rows = 14; htmlIn.classList.add('code-in');
        htmlIn.addEventListener('input', () => { pg.html = htmlIn.value; });
        const cssIn = areaIn(pg.css, '.hero { … }', true);
        cssIn.rows = 8; cssIn.classList.add('code-in');
        cssIn.addEventListener('input', () => { pg.css = cssIn.value; });
        const chips = h('div', { class: 'ph-chips' }, PLACEHOLDERS.map(([ph, l]) =>
          h('button', { class: 'btn sm ph-chip', type: 'button', title: `إدراج: ${l}`,
            onclick: () => {
              const at = htmlIn.selectionStart == null ? htmlIn.value.length : htmlIn.selectionStart;
              htmlIn.value = htmlIn.value.slice(0, at) + ph + htmlIn.value.slice(htmlIn.selectionEnd || at);
              pg.html = htmlIn.value; htmlIn.focus();
              htmlIn.selectionStart = htmlIn.selectionEnd = at + ph.length;
            } }, h('span', { class: 'mono' }, ph), ` ${l}`)));
        pageEditorBox.append(tabs,
          h('label', { class: 'check' },
            h('input', { type: 'checkbox', checked: pg.enabled,
              onchange: (e) => { pg.enabled = e.target.checked; drawPageEditor(); } }),
            'استخدم هذا التصميم المخصص لهذه الصفحة بدل الشكل العادي'),
          h('p', { class: 'small muted' },
            'اضغط أي عنصر جاهز عشان يندرج في مكانه داخل الصفحة، وبيتعوض ببياناتك الحقيقية عند العرض. القائمة العلوية والفوتر يبقون بشكلهم العادي.'),
          chips,
          fld('محتوى الصفحة (HTML)', htmlIn),
          fld('تنسيق الصفحة (CSS)', cssIn),
          h('p', { class: 'small muted' }, 'تنسيقك محصور تلقائيًا داخل هذه الصفحة بصنف ',
            h('span', { class: 'mono' }, `.orbit-page-${pageKey}`), ' فما يأثر على باقي الصفحات.'),
          h('div', { class: 'row', style: 'gap:10px;flex-wrap:wrap' },
            h('button', { class: 'btn', type: 'button', onclick: (e) =>
              savePart('/api/app/design/page',
                { page: pageKey, ...pg, pages: { [pageKey]: { ...pg } } },
                'حُفظ تصميم الصفحة في المسودة. شوف المعاينة.', e.currentTarget) },
              'حفظ الصفحة في المسودة ومعاينة'),
            h('button', { class: 'btn primary', type: 'button', onclick: async (e) => {
              if (!confirm('نشر التصميم كله (بما فيه هذه الصفحة) على صفحتك الآن؟')) return;
              e.currentTarget.disabled = true;
              try {
                await api('PUT', '/api/app/design', { design: draft });
                await api('POST', '/api/app/design/page',
                  { page: pageKey, ...pg, pages: { [pageKey]: { ...pg } } });
                await api('POST', '/api/app/design/publish', {});
                toast('نُشر تصميمك على صفحتك فورًا.'); route();
              } catch (err) { toast(errText(err), true); e.currentTarget.disabled = false; }
            } }, 'حفظ ونشر الآن')));
      };
      drawPageEditor();
      main.appendChild(h('div', { class: 'card design-pages' },
        h('h3', null, 'تصميم صفحة كاملة بنفسك أو بالذكاء'),
        h('p', { class: 'small muted' },
          'لكل صفحة تصميمها الخاص إذا فعّلته. النقطة جنب اسم الصفحة تعني إن تصميمها المخصص مفعّل.'),
        pageEditorBox));


      // Templates: demonstrably different starting points.
      const tplGrid = h('div', { class: 'grid3' });
      for (const tpl of (opts.templates || [])) {
        const tk = (tpl.design && tpl.design.tokens) || {};
        tplGrid.appendChild(h('div', { class: 'card' },
          h('div', { style: `height:72px;border-radius:12px;background:${tk.bg || '#eee'};border:1px solid ${tk.line || '#ddd'};display:flex;align-items:end;padding:10px;gap:6px` },
            h('span', { style: `width:34px;height:14px;border-radius:99px;background:${tk.accent || '#333'}` }),
            h('span', { style: `width:22px;height:14px;border-radius:99px;background:${tk.accent2 || '#999'}` })),
          h('h3', { style: 'margin-top:16px' }, tpl.name_ar),
          h('p', { class: 'small muted', style: 'margin-top:14px' }, `شكل مختلف فعلًا: ألوان وهيرو وقائمة وترتيب أقسام خاصة بهذا النشاط.`),
          h('button', { class: 'btn sm', type: 'button', onclick: () => {
            draft = JSON.parse(JSON.stringify(tpl.design));
            toast('طُبّق القالب على المسودة. احفظ وعاين، ثم انشر إذا عجبك.');
            route();
          } }, 'استخدم هذا القالب')));
      }
      main.appendChild(h('h2', { class: 'sec-h' }, 'قوالب بداية مختلفة جذريًا'));
      main.appendChild(tplGrid);

      // Tokens + layout + hero controls bound straight into the draft.
      const tk = draft.tokens = draft.tokens || {};
      const lay = draft.layout = draft.layout || {};
      const hero = draft.hero = draft.hero || {};
      const colorFld = (label, key) => {
        const input = h('input', { type: 'color', value: tk[key] || '#000000',
          onchange: (e) => { tk[key] = e.target.value; } });
        return fld(label, input);
      };
      const AR_OPT = { split:'مقسوم', centered:'في المنتصف', 'full-bleed':'صورة كاملة',
        'product-showcase':'عرض منتجات', 'booking-first':'الحجز أولًا', editorial:'تحريري ضخم',
        classic:'كلاسيكية', floating:'عائمة', minimal:'بسيطة', 'dark-bar':'شريط داكن',
        dark:'داكن', cta:'دعوة ختامية', light:'فاتح', compact:'مضغوطة',
        comfortable:'مريحة', spacious:'واسعة', none:'بدون', soft:'ناعم', strong:'قوي',
        subtle:'هادئة', lively:'حيوية', tajawal:'تجوال', system:'خط الجهاز',
        serif:'خط كلاسيكي (نسخ)', rounded:'خط مستدير' };
      const selFld = (label, obj, key, options) => fld(label,
        selIn(options.map(o => [o, AR_OPT[o] || o]), obj[key] || options[0]));
      const bindSel = (node, obj, key) => {
        const s = node.querySelector('select');
        s.addEventListener('change', () => { obj[key] = s.value; });
        return node;
      };
      const numFld = (label, key, min, max, step) => {
        const input = h('input', { type: 'number', min, max, step, value: tk[key],
          onchange: (e) => { tk[key] = Number(e.target.value); } });
        return fld(label, input);
      };
      const textFld = (label, obj, key, ph) => {
        const input = textIn(obj[key], ph);
        input.addEventListener('change', () => { obj[key] = input.value.trim(); });
        return fld(label, input);
      };
      main.appendChild(h('div', { class: 'card' }, h('h3', null, 'الألوان والخط والشكل'),
        h('div', { class: 'grid3' },
          colorFld('الخلفية', 'bg'), colorFld('السطح', 'surface'), colorFld('النص', 'ink'),
          colorFld('النص الثانوي', 'muted'), colorFld('اللون الرئيسي', 'accent'),
          colorFld('اللون الثاني', 'accent2'), colorFld('الخطوط الفاصلة', 'line'),
          bindSel(selFld('الوضع', tk, 'mode', opts.modes || ['light', 'dark']), tk, 'mode'),
          bindSel(selFld('كثافة المساحات', tk, 'density', opts.density || []), tk, 'density'),
          bindSel(selFld('الظل', tk, 'shadow', opts.shadows || []), tk, 'shadow'),
          bindSel(selFld('الحركة', tk, 'motion', opts.motion || []), tk, 'motion'),
          bindSel(selFld('الخط', tk, 'font', opts.fonts || ['tajawal', 'system', 'serif', 'rounded']), tk, 'font'),
          numFld('انحناء الزوايا', 'radius', 0, 40, 1),
          numFld('حجم الخطوط', 'typeScale', 0.85, 1.35, 0.05))));
      main.appendChild(h('div', { class: 'card' }, h('h3', null, 'شكل الهيرو والقائمة والفوتر'),
        h('div', { class: 'grid3' },
          bindSel(selFld('شكل الهيرو', lay, 'hero', opts.heroes || []), lay, 'hero'),
          bindSel(selFld('شكل القائمة', lay, 'navbar', opts.navbars || []), lay, 'navbar'),
          bindSel(selFld('شكل الفوتر', lay, 'footer', opts.footers || []), lay, 'footer')),
        h('div', { class: 'grid2' },
          textFld('كلمة صغيرة فوق العنوان', hero, 'eyebrow_ar'),
          textFld('العنوان الرئيسي', hero, 'title_ar', 'فارغ = اسم منشأتك'),
          textFld('الوصف تحت العنوان', hero, 'subtitle_ar'),
          textFld('نص الزر الرئيسي', hero, 'cta_ar'),
          textFld('رابط الزر', hero, 'cta_href', '#booking'),
          textFld('صورة الهيرو من مكتبتك', hero, 'image_url', '/مسار-الصورة'))));

      // Section order + visibility.
      const secList = h('div');
      const drawSections = () => {
        clear(secList);
        (draft.sections || []).forEach((sec, i) => {
          secList.appendChild(h('div', { class: 'row card', style: 'align-items:center;gap:10px;padding:12px 16px' },
            h('b', null, sec.title_ar || ({services:'الخدمات',products:'المنتجات',subscriptions:'الاشتراكات',
              booking:'الحجوزات',how:'كيف نعمل',faq:'الأسئلة الشائعة',inquiry:'الاستفسار',
              features:'المميزات',gallery:'المعرض',testimonials:'آراء العملاء',pricing:'الأسعار',
              stats:'الأرقام',cta:'دعوة ختامية',custom:'قسم مخصص بالذكاء'}[sec.type] || sec.type)),
            h('span', { class: 'badge' }, sec.type === 'custom' ? 'مخصص' : sec.type),
            h('span', { class: 'spacer' }),
            h('label', { class: 'check' },
              h('input', { type: 'checkbox', checked: sec.visible !== false,
                onchange: (e) => { sec.visible = e.target.checked; } }), 'ظاهر'),
            h('button', { class: 'btn sm', type: 'button', disabled: i === 0 || null,
              onclick: () => { const a = draft.sections; [a[i - 1], a[i]] = [a[i], a[i - 1]]; drawSections(); } }, '↑'),
            h('button', { class: 'btn sm', type: 'button',
              disabled: i === draft.sections.length - 1 || null,
              onclick: () => { const a = draft.sections; [a[i + 1], a[i]] = [a[i], a[i + 1]]; drawSections(); } }, '↓')));
        });
      };
      drawSections();
      main.appendChild(h('div', { class: 'card' }, h('h3', null, 'ترتيب الأقسام وظهورها'),
        h('p', { class: 'small muted' }, 'الأقسام المخصصة اللي يصنعها مساعدك الذكي تظهر هنا أيضًا.'),
        secList));
      main.appendChild(previewBox);
      refreshPreview().catch(() => {});

      // AI + inspiration guidance.
      const prompts = [
        'صمم صفحتي بروح هذا الموقع اللي أرفقت صورته: نفس الهدوء والألوان وحجم العناوين، لكن بمحتوى نشاطي واسمي.',
        'شوف رابط هذا الموقع وصمم صفحتي بأسلوب قريب منه: هيرو كبير ومساحات واسعة، بدون نسخ نصوصه أو صوره.',
        'أبغى تصميم جذري مختلف تمامًا: خلفية داكنة، عناوين ضخمة، وقسم مخصص من عندك يعرض قصتنا.',
        'غيّر الألوان لهوية نشاطي وخلّ الحجز أول شيء يشوفه الزائر، وورّني معاينة قبل النشر.'];
      main.appendChild(h('div', { class: 'card' },
        h('h3', null, 'صمم بالكلام مع مساعدك الذكي'),
        h('ol', { class: 'steps-list' },
          h('li', null, 'اربط مساعدك من قسم «الذكاء الاصطناعي والربط» بمفتاح فيه صلاحية التصميم.'),
          h('li', null, 'أرفق له صورة موقع يعجبك أو الصق رابطه، أو صف له الأسلوب اللي تبيه.'),
          h('li', null, 'اطلب منه يصمم ويورّيك معاينة، ولا ينشر إلا بعد موافقتك.')),
        h('div', { class: 'grid2' }, prompts.map(p => h('div', { class: 'card' },
          h('p', null, p), copyBtn(p, 'نسخ المثال')))),
        h('p', { class: 'small muted' },
          'الإلهام يعني الروح والأسلوب فقط: ترتيب وألوان وأحجام خطوط وإيقاع أقسام. لا ننسخ نصوص أي موقع أو صوره أو شعاره أو هويته؛ النتيجة تصميم أصلي لنشاطك بمحتواك أنت.')));
      // Version history + rollback.
      const versions = d.versions || [];
      main.appendChild(h('h2', { class: 'sec-h' }, 'نسخ التصميم والتراجع'));
      main.appendChild(versions.length
        ? dataTable(['النسخة', 'المصدر', 'من', 'متى', 'إجراء'], versions.map(v => h('tr', null,
            td('النسخة', h('b', null, `نسخة ${v.version}`)),
            td('المصدر', v.source === 'mcp' ? 'مساعد ذكي' : 'اللوحة'),
            td('من', v.actor || '—'), td('متى', fmtDate(v.created_at)),
            td('إجراء', h('button', { class: 'btn sm', type: 'button', onclick: async () => {
              if (!confirm(`الرجوع لنسخة التصميم ${v.version} ونشرها الآن؟`)) return;
              try { await api('POST', '/api/app/design/rollback', { version: v.version });
                toast('رجع تصميمك للنسخة المطلوبة.'); route(); }
              catch (e) { toast(errText(e), true); }
            } }, 'ارجع لهذه النسخة')))))
        : emptyCard('palette', 'لا نسخ منشورة بعد', 'أول نشر لتصميمك سيُحفظ هنا لتقدر ترجع له أي وقت.'));
      return null;
    });
  }

  async function viewMcp() {
    await section('mcp', 'الذكاء الاصطناعي والربط (MCP)',
      'اربط مساعدك الذكي بلوحتك بمفتاح خاص باسم مساعدك. المفتاح يرى بيانات منشأتك وحدها.',
      null, async (main) => {
      const d = await api('GET', '/api/app/mcp');
      const tokens = d.items || [];
      const out = h('div');
      const createForm = formCard('مفتاح مساعد جديد', [
        { key: 'name', label: 'اسم المساعد', ph: 'مثال: مساعدي في ChatGPT', wide: true },
        { key: 'write', label: 'السماح بكتابة مسودات مقالات وتصميم الصفحة (النشر بموافقتك)', type: 'checkbox' },
        { key: 'expires_days', label: 'الصلاحية بالأيام (فارغ = بدون انتهاء)', type: 'number' },
      ], 'إنشاء المفتاح', async (v) => {
        if (!v.name) throw new Error('سمِّ مساعدك أولًا.');
        const r = await api('POST', '/api/app/mcp/tokens', {
          name: v.name, scopes: v.write ? ['read', 'content.write', 'design.write'] : ['read'],
          expires_days: v.expires_days || undefined });
        clear(out).appendChild(h('div', { class: 'alert warn', role: 'alert' },
          h('b', null, 'انسخ مفتاحك الآن — لن يظهر مرة أخرى. '),
          h('div', { class: 'mono token-box', dir: 'ltr' }, r.token),
          copyBtn(r.token, 'نسخ المفتاح')));
        toast('أُنشئ مفتاح المساعد.');
      }, 'القراءة دائمًا مفعلة: نظرة عامة، منتجات، طلبات، حجوزات، مقالات، عملاء محتملون، فوترة.');
      main.appendChild(h('div', { class: 'card' }, h('h3', null, 'كيف تربط مساعدك؟'),
        h('ol', { class: 'steps-list' },
          h('li', null, 'أنشئ مفتاحًا باسم مساعدك من البطاقة التالية وانسخه.'),
          h('li', null, 'في مساعدك الذكي أضف خادم MCP بهذا العنوان:'),
          h('li', null, h('span', { class: 'mono', dir: 'ltr' }, d.mcp_url), ' ', copyBtn(d.mcp_url, 'نسخ العنوان')),
          h('li', null, 'وأرسل المفتاح في ترويسة التفويض: ',
            h('span', { class: 'mono', dir: 'ltr' }, 'Authorization: Bearer <المفتاح>')),
          h('li', null, 'اطلب من مساعدك: «اعرض نظرة عامة على منشأتي وآخر الطلبات».')),
        h('p', { class: 'small muted' },
          'إذا نزلت باقتك عن وحدة MCP يتوقف المفتاح فورًا. إلغاء المفتاح من هنا يوقفه في اللحظة نفسها.')));
      main.appendChild(out);
      main.appendChild(createForm.card);
      main.appendChild(h('h2', { class: 'sec-h' }, 'مفاتيح مساعديّ'));
      main.appendChild(tokens.length
        ? dataTable(['الاسم', 'المفتاح', 'الصلاحيات', 'آخر استخدام', 'ينتهي', 'الحالة', 'إجراءات'],
          tokens.map(t => h('tr', null,
            td('الاسم', h('b', null, t.name)),
            td('المفتاح', h('span', { class: 'mono', dir: 'ltr' }, 'orb_tenant_…')),
            td('الصلاحيات', (t.scopes || []).includes('design.write') ? 'قراءة + مسودات + تصميم' : (t.scopes || []).includes('content.write') ? 'قراءة + مسودات' : 'قراءة'),
            td('آخر استخدام', fmtDate(t.last_used_at)),
            td('ينتهي', t.expires_at ? fmtDay(t.expires_at) : 'بدون انتهاء'),
            td('الحالة', t.revoked_at ? statusBadge('revoked') : statusBadge('active')),
            td('إجراءات', t.revoked_at ? null
              : h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
                if (!confirm(`إلغاء مفتاح «${t.name}»؟ سيتوقف مساعدك عن الوصول فورًا.`)) return;
                try { await api('DELETE', `/api/app/mcp/tokens/${t.id}`); toast('أُلغي المفتاح.'); route(); }
                catch (e) { toast(errText(e), true); }
              } }, 'إلغاء')))))
        : emptyCard('sparkles', 'لا مفاتيح بعد', 'أنشئ مفتاحًا لمساعدك الذكي ليدير معك منشأتك.'));
      return null;
    });
  }
  const planCard = (p, current, action) => h('div',
    { class: 'card plan-card' + (current ? ' is-current' : '') },
    h('div', { class: 'row' }, h('h3', { style: 'margin:0' }, p.name_ar || p.slug),
      h('span', { class: 'spacer' }), current ? h('span', { class: 'badge ok' }, 'باقتك') : null),
    h('div', { class: 'plan-price' },
      Number(p.price_monthly) > 0 ? moneyEl(p.price_monthly, p.currency) : 'مجانية',
      Number(p.price_monthly) > 0 ? h('small', null, ' / شهر + ضريبة القيمة المضافة') : null),
    p.description_ar ? h('p', { class: 'muted' }, p.description_ar) : null,
    h('ul', { class: 'plan-modules' }, MODULES.map(m => {
      const on = planHasModule(p, m.key);
      return h('li', { class: on ? '' : 'off' }, icon(on ? 'check' : 'lock'), m.label);
    })),
    action || null);
  async function viewBilling() {
    await section(null, 'فوترة الاشتراك والباقة',
      'اشتراكك في المنصة وفواتيره. مدفوعات عملائك لمتجرك منفصلة وتذهب لحسابك أنت.', null, async (main) => {
      const d = await api('GET', '/api/app/billing');
      S.me = await api('GET', '/api/saas/me').catch(() => S.me);
      const sub = d.subscription || {}, out = h('div');
      const isOwner = S.me && S.me.user && S.me.user.role === 'owner';
      const subscribe = async (plan, btn) => {
        clear(out); btn.disabled = true;
        try {
          const r = await api('POST', '/api/app/billing/subscribe', { plan_slug: plan.slug });
          if (r.payment_url) { window.location.assign(r.payment_url); return; }
          toast(r.note_ar || r.message_ar || 'صدرت فاتورتك.');
          out.appendChild(h('div', { class: 'alert warn' }, r.note_ar || r.message_ar ||
            'صدرت فاتورتك وهي بانتظار الدفع في الجدول أسفله.'));
          setTimeout(() => route(), 1500);
        } catch (e) { out.appendChild(errBox(e)); btn.disabled = false; }
      };
      const stateLines = [
        ['الباقة الحالية', planName()],
        ['الحالة', STATUS_AR[sub.status] || sub.status || '—'],
        sub.trial_ends_at && sub.status === 'trial' ? ['ينتهي التجريبي', fmtDay(sub.trial_ends_at)] : null,
        sub.current_period_end ? ['الفترة المدفوعة حتى', fmtDay(sub.current_period_end)] : null,
        sub.grace_ends_at && sub.status === 'past_due' ? ['تنتهي فترة السماح', fmtDay(sub.grace_ends_at)] : null,
        sub.pending_plan_name ? ['باقة مجدولة للفترة القادمة', sub.pending_plan_name] : null,
      ].filter(Boolean);
      const autoChk = h('input', { type: 'checkbox', checked: !!sub.auto_renew, disabled: !isOwner });
      autoChk.addEventListener('change', async () => {
        try { await api('PUT', '/api/app/billing/auto-renew', { auto_renew: autoChk.checked });
          toast(autoChk.checked ? 'سيُصدر التجديد تلقائيًا قبل انتهاء فترتك.' : 'أُوقف إصدار التجديد التلقائي.'); }
        catch (e) { toast(errText(e), true); autoChk.checked = !autoChk.checked; }
      });
      main.appendChild(out);
      main.appendChild(h('div', { class: 'card' }, h('h3', null, 'اشتراكك الحالي'),
        h('dl', { class: 'kv' }, stateLines.map(([k, v]) =>
          h('div', null, h('dt', null, k), h('dd', null, v)))),
        h('label', { class: 'check' }, autoChk,
          'إصدار فاتورة التجديد تلقائيًا قبل انتهاء الفترة (لا نحفظ بطاقتك ولا نخصم منها؛ تدفع من رابط الفاتورة)'),
        d.payment_enabled ? null : h('div', { class: 'alert warn' },
          'الدفع الإلكتروني لاشتراكات المنصة غير مفعّل بعد من إدارة المنصة. ' +
          'يمكنك اختيار باقة وستصدر فاتورتك محفوظة، وتدفعها من هنا فور تفعيل الدفع.'),
        isOwner ? null : h('p', { class: 'small muted' },
          'تغيير الباقة والدفع لمالك المنشأة فقط؛ أنت ترى الفواتير للاطلاع.')));
      main.appendChild(h('h2', { class: 'sec-h' }, 'الباقات'));
      main.appendChild(h('p', { class: 'muted' },
        'الترقية أثناء فترة مدفوعة تُحسب بفرق السعر عن الأيام المتبقية فقط، وتسري فور الدفع. ' +
        'النزول لباقة أقل يسري من الفترة القادمة دون استرداد للفترة الجارية. الأسعار قبل ضريبة القيمة المضافة 15%.'));
      main.appendChild(h('div', { class: 'grid3' }, (d.plans || []).map((p) => {
        const current = planOf() && planOf().slug === p.slug && sub.status === 'active';
        const btn = h('button', { class: 'btn ' + (current ? '' : 'primary'), type: 'button',
          disabled: !isOwner || current, onclick: () => subscribe(p, btn) },
          current ? 'باقتك الحالية'
            : sub.status === 'trial' ? 'تفعيل هذه الباقة بعد التجريبي'
            : 'اختيار هذه الباقة');
        return planCard(p, current, btn);
      })));
      main.appendChild(h('h2', { class: 'sec-h' }, 'فواتير اشتراكي'));
      main.appendChild((d.invoices || []).length
        ? dataTable(['المرجع', 'الباقة', 'الوصف', 'الإجمالي شامل الضريبة', 'الحالة', 'الاستحقاق', 'إجراءات'],
          d.invoices.map(inv => {
            const payBtn = h('button', { class: 'btn sm primary', type: 'button',
              disabled: !isOwner, onclick: async () => {
                payBtn.disabled = true; clear(out);
                try {
                  const r = await api('POST', `/api/app/billing/invoices/${inv.id}/pay`, {});
                  if (r.payment_url) { window.location.assign(r.payment_url); return; }
                  out.appendChild(h('div', { class: 'alert warn' }, r.note_ar || r.message_ar ||
                    'الدفع الإلكتروني غير مفعّل بعد؛ فاتورتك محفوظة هنا.'));
                } catch (e) { out.appendChild(errBox(e)); }
                payBtn.disabled = false;
              } }, 'ادفع الآن');
            return h('tr', null,
              td('المرجع', h('span', { class: 'mono' }, inv.ref)),
              td('الباقة', inv.plan_name_ar || inv.plan_name || '—'),
              td('الوصف', { subscription: 'اشتراك باقة', renewal: 'تجديد اشتراك', upgrade: 'ترقية باقة' }[inv.kind] || inv.kind || '—',
                inv.note ? h('div', { class: 'small muted' }, inv.note) : null),
              td('الإجمالي شامل الضريبة', moneyEl(inv.total, inv.currency),
                h('div', { class: 'small muted' }, `شامل ضريبة ${groupDigits(inv.vat_amount || 0)}`)),
              td('الحالة', statusBadge(inv.status)),
              td('الاستحقاق', fmtDay(inv.due_at)),
              td('إجراءات', inv.status === 'issued' ? payBtn : null));
          }))
        : emptyCard('receipt', 'لا فواتير بعد', 'أول فاتورة اشتراك تصدر عند اختيار باقة أو انتهاء التجريبي.'));
      if ((d.payments || []).length) {
        main.appendChild(h('h2', { class: 'sec-h' }, 'محاولات الدفع'));
        main.appendChild(dataTable(['الفاتورة', 'المبلغ', 'الوضع', 'الحالة', 'الوقت'],
          d.payments.map(p => h('tr', null,
            td('الفاتورة', h('span', { class: 'mono' }, p.invoice_ref || '—')),
            td('المبلغ', moneyEl(p.amount, p.currency)),
            td('الوضع', p.mode === 'live' ? 'فعلي' : 'تجريبي — لا يؤكد الدفع'),
            td('الحالة', statusBadge(p.status)), td('الوقت', fmtDate(p.created_at))))));
      }
      return null;
    });
  }
  async function viewPlan() {
    await section(null, 'الباقة والوحدات', 'وحدات باقتك وحدودها، والوحدات المقفلة التي تفتحها الترقية.',
      h('a', { class: 'btn primary', href: '#/billing' }, icon('credit-card'), 'الفوترة والترقية'), async () => {
      const [ent, plans] = await Promise.all([
        api('GET', '/api/app/entitlements').catch(() => ({})),
        api('GET', '/api/saas/plans-public').catch(() => ({})),
      ]);
      const mods = ent.modules || modulesOf(), u = ent.usage || usageOf(), lim = ent.limits || limitsOf();
      return [
        h('div', { class: 'card' }, h('h3', null, `باقتك: ${planName()}`),
          h('p', { class: 'muted' }, 'الوحدات المقفلة ظاهرة لأنها مزايا باقات أعلى؛ الترقية تفعّلها فورًا.'),
          h('div', { class: 'grid3' }, MODULES.map((m) => {
            const st = mods[m.key];
            const on = st == null ? moduleEnabled(m.key) : (typeof st === 'boolean' ? st : st.enabled !== false);
            return h('a', { class: 'card module-card' + (on === false ? ' is-locked' : ''), href: m.href },
              h('div', { class: 'row' }, h('span', { class: 'mod-ic' }, icon(m.icon)),
                h('b', null, m.label), h('span', { class: 'spacer' }),
                on === false ? h('span', { class: 'badge warn' }, icon('lock'), ' ترقية')
                  : h('span', { class: 'badge ok' }, 'مفعلة')),
              h('p', null, m.desc));
          }))),
        h('div', { class: 'card' }, h('h3', null, 'حدود الاستخدام'),
          h('div', { class: 'grid3 usage-grid' }, Object.keys(LIMIT_AR).map(key =>
            h('div', { class: 'card kpi' },
              h('div', { class: 'kpi-top' }, icon('chart-bar'), h('span', null, LIMIT_AR[key])),
              usageBar(u[key] || 0, lim[key]))))),
        h('h2', { class: 'sec-h' }, 'قارن الباقات'),
        h('div', { class: 'grid3' }, itemsOf(plans, 'plans').map(p =>
          planCard(p, planOf() && planOf().slug === p.slug,
            h('a', { class: 'btn primary', href: '#/billing' }, 'اختيار من الفوترة')))),
      ];
    });
  }

  async function viewTeam() {
    await section(null, 'الفريق والأدوار',
      'ادعُ فريقك للعمل معك: المالك يدير الفوترة، المدير يدير كل شيء عداها، والموظف يدير العمليات اليومية.',
      null, async (main) => {
      const d = await api('GET', '/api/app/team');
      const members = d.users || [], invites = d.invites || [];
      const myRole = S.me.user && S.me.user.role;
      const canManage = ['owner', 'admin'].includes(myRole);
      const out = h('div');
      const inviteForm = formCard('دعوة عضو جديد', [
        { key: 'email', label: 'بريد العضو', ltr: true, wide: true },
        { key: 'role', label: 'الدور', type: 'select',
          options: [['staff', 'موظف — عمليات يومية'], ['admin', 'مدير — كل شيء عدا الفوترة'],
            ] },
      ], 'إرسال الدعوة', async (v) => {
        if (!v.email) throw new Error('أدخل بريد العضو.');
        const r = await api('POST', '/api/app/team/invites', v);
        clear(out).appendChild(h('div', { class: 'alert info' },
          h('b', null, r.mail_sent ? 'أُرسلت الدعوة بالبريد. ' : 'رابط الدعوة جاهز للنسخ والمشاركة. '),
          r.note_ar ? h('span', null, r.note_ar + ' ') : null,
          h('div', { class: 'mono token-box', dir: 'ltr' }, r.invite_link),
          copyBtn(r.invite_link, 'نسخ رابط الدعوة'),
          h('div', { class: 'small' }, `تنتهي صلاحية الرابط في ${fmtDay(r.invite && r.invite.expires_at)} ويُستخدم مرة واحدة.`)));
        toast('أُنشئت الدعوة.');
      }, 'تصل الدعوة بالبريد إن كان مهيأ، ويظهر لك رابطها دائمًا للنسخ والمشاركة بنفسك.');
      main.appendChild(out);
      if (canManage) main.appendChild(inviteForm.card);
      else main.appendChild(h('div', { class: 'alert info' },
        'أنت عضو بصلاحية موظف؛ دعوة الأعضاء وتغيير الأدوار للمالك والمديرين.'));
      main.appendChild(h('h2', { class: 'sec-h' }, 'أعضاء الفريق'));
      main.appendChild(dataTable(['العضو', 'البريد', 'الدور', 'الحالة', 'آخر دخول', 'إجراءات'],
        members.map(m => {
          const roleSel = selIn([['owner', 'مالك'], ['admin', 'مدير'], ['staff', 'موظف']], m.role);
          const saveBtn = h('button', { class: 'btn sm', type: 'button', onclick: async () => {
            try { await api('PUT', `/api/app/team/members/${m.id}`, { role: roleSel.value });
              toast('حُدث دور العضو.'); route(); } catch (e) { toast(errText(e), true); }
          } }, 'حفظ الدور');
          const toggleBtn = h('button', { class: 'btn sm ' + (m.status === 'active' ? 'danger' : ''),
            type: 'button', onclick: async () => {
              try { await api('PUT', `/api/app/team/members/${m.id}`,
                { status: m.status === 'active' ? 'disabled' : 'active' });
                toast('حُدثت حالة العضو.'); route(); } catch (e) { toast(errText(e), true); }
            } }, m.status === 'active' ? 'تعطيل' : 'تفعيل');
          return h('tr', null,
            td('العضو', h('b', null, m.name || '—')),
            td('البريد', h('span', { dir: 'ltr' }, m.email)),
            td('الدور', myRole === 'owner' ? roleSel : statusBadge(m.role)),
            td('الحالة', statusBadge(m.status)),
            td('آخر دخول', fmtDate(m.last_login_at)),
            td('إجراءات', myRole === 'owner'
              ? h('div', { class: 'row' }, saveBtn, toggleBtn) : null));
        })));
      if (invites.length) {
        main.appendChild(h('h2', { class: 'sec-h' }, 'الدعوات'));
        main.appendChild(dataTable(['البريد', 'الدور', 'الحالة', 'تنتهي', 'إجراءات'],
          invites.map(i => h('tr', null,
            td('البريد', h('span', { dir: 'ltr' }, i.email)),
            td('الدور', statusBadge(i.role)), td('الحالة', statusBadge(i.state)),
            td('تنتهي', fmtDay(i.expires_at)),
            td('إجراءات', i.state === 'pending' && canManage
              ? h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
                try { await api('DELETE', `/api/app/team/invites/${i.id}`);
                  toast('أُلغيت الدعوة.'); route(); } catch (e) { toast(errText(e), true); }
              } }, 'إلغاء الدعوة') : null)))));
      }
      return null;
    });
  }
  async function viewDomain() {
    await section(null, 'الدومين وصفحة المنشأة',
      'صفحتك تعمل باسم المستخدم، ويمكنك ربط دومينك الخاص بعد إثبات ملكيته.', null, async (main) => {
      const dd = await api('GET', '/api/app/domain');
      const d = { ...(dd.tenant || {}), instructions: dd.instructions,
        page_url: (dd.tenant || {}).page_url,
        subdomain_url: `https://${(dd.tenant || {}).slug}.orbit.nx.sa` };
      const out = h('div');
      const myRole = S.me.user && S.me.user.role;
      const canManage = ['owner', 'admin'].includes(myRole);
      main.appendChild(h('div', { class: 'grid2' },
        h('div', { class: 'card' }, h('h3', null, 'صفحة منشأتك الحالية'),
          h('p', { class: 'mono', dir: 'ltr' }, d.page_url), copyBtn(d.page_url),
          h('a', { class: 'btn sm primary', href: d.page_url, target: '_blank', rel: 'noopener' }, 'فتح الصفحة'),
          h('p', { class: 'small muted' },
            'هذا رابطك الدائم باسم المستخدم؛ شاركه مع عملائك وفي حساباتك الاجتماعية.')),
        h('div', { class: 'card' }, h('h3', null, 'الدومين الفرعي'),
          h('p', { class: 'mono', dir: 'ltr' }, d.subdomain_url),
          h('p', { class: 'small muted' },
            'يعمل بعد تفعيل إعدادات النطاق الشاملة في المنصة من إدارة المنصة. رابط اسم المستخدم يعمل الآن دائمًا.'))));
      main.appendChild(out);
      if (!canManage) {
        main.appendChild(h('div', { class: 'alert info' },
          'ربط الدومين الخاص للمالك والمديرين. دومينك الحالي: ' + (d.custom_domain || 'لا دومين خاص بعد.')));
        return null;
      }
      const domainForm = formCard('ربط دومين خاص', [
        { key: 'domain', label: 'دومينك', value: d.custom_domain || '', ltr: true, wide: true,
          ph: 'shop.example.sa', hint: 'بدون https وبدون مسارات. مثال: shop.example.sa' },
      ], 'حفظ الدومين وإظهار خطوات الإثبات', async (v) => {
        if (!v.domain) throw new Error('أدخل دومينك.');
        await api('PUT', '/api/app/domain', v);
        toast('حُفظ الدومين. أكمل خطوات إثبات الملكية أسفله.'); route();
      });
      main.appendChild(domainForm.card);
      if (d.custom_domain) {
        const ins = d.instructions || {};
        const verifyBtn = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
          verifyBtn.disabled = true; clear(out);
          try {
            const r = await api('POST', '/api/app/domain/verify', {});
            out.appendChild(h('div', { class: 'alert ' + (r.verified ? 'info' : 'warn') },
              r.note_ar || (r.verified ? 'تم إثبات ملكية دومينك.' : 'لم نجد سجل الإثبات بعد.')));
            if (r.verified) setTimeout(() => route(), 1200);
          } catch (e) { out.appendChild(errBox(e)); }
          verifyBtn.disabled = false;
        } }, icon('shield-check'), 'تحقق من الملكية الآن');
        main.appendChild(h('div', { class: 'card' },
          h('h3', null, `دومينك: ${d.custom_domain}`),
          h('p', null, 'الحالة: ', statusBadge(d.domain_status || 'none'),
            d.domain_verified_at ? h('span', { class: 'small muted' }, ` · وُثّق في ${fmtDay(d.domain_verified_at)}`) : null),
          h('ol', { class: 'steps-list' },
            h('li', null, 'في إعدادات DNS عند مزود دومينك أضف سجل TXT:',
              h('div', { class: 'mono token-box', dir: 'ltr' },
                `TXT  ${(ins.txt || {}).host || ''}  →  ${(ins.txt || {}).value || ''}`),
              copyBtn((ins.txt || {}).value || '', 'نسخ قيمة السجل')),
            h('li', null, 'وجّه الدومين إلى المنصة بسجل CNAME:',
              h('div', { class: 'mono token-box', dir: 'ltr' },
                `CNAME  ${d.custom_domain}  →  ${(ins.point || {}).value || DOMAIN}`),
              h('div', { class: 'small muted' }, (ins.point || {}).note_ar || '')),
            h('li', null, 'انتظر انتشار DNS (دقائق إلى ساعات) ثم اضغط التحقق.')),
          h('div', { class: 'row' }, verifyBtn,
            h('button', { class: 'btn danger', type: 'button', onclick: async () => {
              if (!confirm('إزالة الدومين الخاص؟ ستعود صفحتك لرابط اسم المستخدم.')) return;
              try { await api('DELETE', '/api/app/domain'); toast('أُزيل الدومين الخاص.'); route(); }
              catch (e) { toast(errText(e), true); }
            } }, 'إزالة الدومين'))));
      }
      return null;
    });
  }
  async function viewSettings() {
    await section(null, 'الإعدادات',
      'بيانات منشأتك وهويتها ومفاتيح دفع متجرك وحسابك.', null, async (main) => {
      const [d, pay] = await Promise.all([
        api('GET', '/api/app/settings'),
        api('GET', '/api/app/settings/payments').catch(() => ({})),
      ]);
      const t = d.tenant || {}, st = t.settings || {}, branding = t.branding || {};
      const myRole = S.me.user && S.me.user.role;
      const canManage = ['owner', 'admin'].includes(myRole);
      main.appendChild(h('div'));
      if (!canManage) {
        main.appendChild(h('div', { class: 'alert info' },
          'إعدادات المنشأة ومفاتيح الدفع للمالك والمديرين. يمكنك تغيير كلمة مرورك أسفله.'));
      } else {
        const profile = formCard('بيانات المنشأة', [
          { key: 'name', label: 'اسم المنشأة', value: t.name, wide: true },
          { key: 'activity', label: 'نوع النشاط', type: 'select', value: t.activity || 'general',
            options: [['general', 'نشاط عام'], ['services', 'خدمات'], ['store', 'متجر منتجات'],
              ['clinic', 'عيادة وحجوزات'], ['subscriptions', 'اشتراكات']] },
          { key: 'contact_email', label: 'بريد التواصل', value: st.contact_email, ltr: true },
          { key: 'contact_phone', label: 'جوال التواصل', value: st.contact_phone, ltr: true },
          { key: 'tagline_ar', label: 'الشعار النصي لصفحتك', value: st.tagline_ar, wide: true },
          { key: 'primary_color', label: 'اللون الأساسي (HEX)', value: branding.primary, ltr: true, ph: '#0F766E' },
          { key: 'logo_url', label: 'رابط الشعار', value: branding.logo_url, ltr: true, wide: true,
            hint: 'ارفع شعارك من مكتبة الصور والمقاطع ثم الصق رابطه.' },
        ], 'حفظ بيانات المنشأة', async (v) => {
          const { tagline_ar, primary_color, logo_url, contact_email, contact_phone, ...tenant } = v;
          await api('PUT', '/api/app/settings', { ...tenant,
            branding: { ...branding, primary: primary_color || undefined, logo_url: logo_url || undefined },
            settings: { ...st, tagline_ar, contact_email, contact_phone } });
          toast('حُفظت بيانات منشأتك.'); S.me = await api('GET', '/api/saas/me').catch(() => S.me); route();
        });
        main.appendChild(profile.card);
        const tap = pay.tap || {};
        const secretHint = (s) => s && s.set ? `محفوظ وينتهي بـ ${s.last4} — اتركه فارغًا للإبقاء عليه` : 'غير محفوظ بعد';
        const payForm = formCard('مفاتيح دفع متجرك (Tap)', [
          { key: 'enabled', label: 'تفعيل الدفع الإلكتروني في متجرك', type: 'checkbox', value: tap.enabled },
          { key: 'mode', label: 'وضع الدفع', type: 'select', value: tap.mode || 'test',
            options: [['test', 'تجريبي — للاختبار فقط ولا يؤكد طلبات'],
              ['live', 'فعلي — يستقبل مدفوعات عملائك']] },
          { key: 'test_public_key', label: 'المفتاح العام التجريبي', value: (tap.test || {}).public_key, ltr: true, wide: true },
          { key: 'test_secret_key', label: 'المفتاح السري التجريبي', ltr: true, wide: true,
            hint: secretHint((tap.test || {}).secret_key) },
          { key: 'live_public_key', label: 'المفتاح العام الفعلي', value: (tap.live || {}).public_key, ltr: true, wide: true },
          { key: 'live_secret_key', label: 'المفتاح السري الفعلي', ltr: true, wide: true,
            hint: secretHint((tap.live || {}).secret_key) },
        ], 'حفظ مفاتيح الدفع', async (v) => {
          await api('PUT', '/api/app/settings/payments', { enabled: v.enabled, mode: v.mode,
            test: { public_key: v.test_public_key, secret_key: v.test_secret_key || undefined },
            live: { public_key: v.live_public_key, secret_key: v.live_secret_key || undefined } });
          toast('حُفظت مفاتيح دفع متجرك مشفرة.'); route();
        }, 'مدفوعات عملائك تذهب لحساب Tap الخاص بك أنت، لا لحساب المنصة. المفاتيح السرية تُحفظ مشفرة ولا تظهر بعد حفظها. ' +
          'بدون مفاتيحك يظهر لعميلك عند الدفع أن الدفع الإلكتروني غير مفعّل، ويبقى طلبه محفوظًا عندك.');
        main.appendChild(payForm.card);
        main.appendChild(h('div', { class: 'card' }, h('h3', null, 'رابط إشعارات الدفع (Webhook)'),
          h('p', { class: 'small muted' },
            'في لوحة Tap الخاصة بك أضف هذا الرابط لإشعارات الدفع حتى تُؤكَّد طلبات عملائك تلقائيًا:'),
          h('div', { class: 'mono token-box', dir: 'ltr' },
            `https://${DOMAIN}/api/orbit/payments/webhooks/tap`),
          copyBtn(`https://${DOMAIN}/api/orbit/payments/webhooks/tap`, 'نسخ الرابط')));
      }
      const pwForm = formCard('تغيير كلمة المرور', [
        { key: 'current_password', label: 'كلمة المرور الحالية', wide: true },
        { key: 'new_password', label: 'كلمة المرور الجديدة', wide: true,
          hint: '10 أحرف على الأقل، وليست شائعة، ولا تحتوي اسم بريدك.' },
      ], 'تغيير كلمة المرور', async (v, els) => {
        await api('POST', '/api/app/settings/password', v);
        els.current_password.value = ''; els.new_password.value = '';
        toast('غُيّرت كلمة مرورك.');
      });
      pwForm.els.current_password.type = 'password';
      pwForm.els.new_password.type = 'password';
      pwForm.els.current_password.autocomplete = 'current-password';
      pwForm.els.new_password.autocomplete = 'new-password';
      main.appendChild(pwForm.card);
      main.appendChild(h('div', { class: 'card' }, h('h3', null, 'حسابك'),
        h('p', null, `${(S.me.user && S.me.user.name) || ''} · ${S.me.user && S.me.user.email} · دورك: ${STATUS_AR[myRole] || myRole}`),
        h('p', { class: 'small muted' }, `صفحة منشأتك: ${pageUrl()}`),
        h('button', { class: 'btn danger', type: 'button', onclick: logout }, icon('logout'), 'تسجيل الخروج')));
      return null;
    });
  }
  async function viewAudit() {
    await section(null, 'سجل التدقيق', 'من فعل ماذا في لوحة منشأتك، مرتبًا بالأحدث.', null, async () => {
      const d = await api('GET', '/api/app/audit');
      const rows = itemsOf(d);
      if (!rows.length) return [emptyCard('history', 'لا نشاط مسجل بعد',
        'إجراءات فريقك المهمة في اللوحة تظهر هنا.')];
      return [dataTable(['الإجراء', 'المنفذ', 'الوقت'],
        rows.map(r => h('tr', null,
          td('الإجراء', h('span', { class: 'mono small' }, r.action || r.event || '—'),
            r.detail ? h('div', { class: 'small muted' }, JSON.stringify(r.detail).slice(0, 160)) : null),
          td('المنفذ', r.actor_name || r.actor_email || r.actor || '—'),
          td('الوقت', fmtDate(r.at || r.created_at)))))];
    });
  }
  async function logout() {
    try { await api('POST', '/api/saas/logout', {}); } catch (_) {}
    S.me = null; location.hash = '#/login'; route();
  }

  // ---------------- auth: login / onboarding / invite / reset ----------------
  const RESERVED = new Set(['admin', 'app', 'api', 'www', 'blog', 'orbit', 'nx', 'mail', 'support',
    'help', 'login', 'register', 'signup', 'account', 'dashboard', 'hub', 'mcp', 'assets', 'static',
    'cdn', 'pay', 'checkout', 'en', 'ar', 'demo', 'system', 'root', 'test', 'saas', 'tenants', 'plans',
    'pricing', 'affiliate', 'services', 'products', 'subscriptions', 'subscribe', 'booking', 'bookings',
    'inquiry', 'thanks', 'pay-order', 'orbit-assets', 'landing', 'legal', 't', 'go', 'settings',
    'billing', 'team', 'domain', 'orders', 'requests', 'leads', 'customers', 'forms', 'emails',
    'media', 'content', 'links', 'campaigns', 'analytics', 'affiliates', 'referrals', 'invoices',
    'payments', 'commissions', 'payouts', 'ai', 'health', 'audit', 'commands', 'pages', 'social',
    'calendar', 'verification', 'invite', 'reset', 'forgot', 'onboarding', 'start', 'join']);
  const USERNAME_RE = /^[a-z0-9](?:[a-z0-9-]{1,29}[a-z0-9])?$/;
  function usernameProblem(u) {
    if (!u) return 'اختر اسم مستخدم لصفحتك.';
    if (u.length < 3) return 'اسم المستخدم قصير: 3 أحرف على الأقل.';
    if (u.length > 31) return 'اسم المستخدم طويل: 31 حرفًا كحد أقصى.';
    if (!USERNAME_RE.test(u)) return 'حروف إنجليزية صغيرة وأرقام وشرطات فقط، ولا يبدأ أو ينتهي بشرطة.';
    if (u.includes('--')) return 'لا تستخدم شرطتين متتاليتين.';
    if (RESERVED.has(u)) return 'هذا الاسم محجوز للنظام؛ اختر اسمًا آخر.';
    return null;
  }
  function passwordStrength(pw) {
    let score = 0;
    if (pw.length >= 10) score++;
    if (pw.length >= 14) score++;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
    if (/\d/.test(pw)) score++;
    if (/[^A-Za-z0-9]/.test(pw)) score++;
    return Math.min(4, score);
  }
  const STRENGTH_AR = ['ضعيفة جدًا', 'ضعيفة', 'متوسطة', 'قوية', 'ممتازة'];
  function passwordField(label, autocomplete, withMeter) {
    const input = h('input', { type: 'password', autocomplete, required: true });
    const toggle = h('button', { class: 'pw-toggle', type: 'button',
      'aria-label': 'إظهار كلمة المرور', 'aria-pressed': 'false', onclick: () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        toggle.textContent = show ? 'إخفاء' : 'إظهار';
        toggle.setAttribute('aria-pressed', show ? 'true' : 'false');
        toggle.setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
        input.focus();
      } }, 'إظهار');
    const meter = withMeter ? h('div', { class: 'pw-meter', 'aria-hidden': 'true' },
      h('i'), h('i'), h('i'), h('i')) : null;
    const meterText = withMeter ? h('small', { class: 'pw-meter-text', 'aria-live': 'polite' },
      '10 أحرف على الأقل، وليست شائعة، ولا تحتوي اسم بريدك.') : null;
    if (withMeter) input.addEventListener('input', () => {
      const s = passwordStrength(input.value);
      [...meter.children].forEach((bar, i) => { bar.className = i < s ? `on s${s}` : ''; });
      meterText.textContent = input.value
        ? `قوة كلمة المرور: ${STRENGTH_AR[s]}${input.value.length < 10 ? ' — أكملها إلى 10 أحرف على الأقل' : ''}`
        : '10 أحرف على الأقل، وليست شائعة، ولا تحتوي اسم بريدك.';
    });
    const node = h('label', { class: 'f' }, h('span', null, label),
      h('span', { class: 'pw-wrap' }, input, toggle), meter, meterText);
    return { node, input };
  }
  function authShell(title, lead, ...content) {
    clear($app).appendChild(h('div', { class: 'auth-wrap' },
      h('div', { class: 'auth-top' },
        h('a', { class: 'side-brand', href: '/' }, h('span', { class: 'orb-mark', 'aria-hidden': 'true' }),
          h('span', null, h('b', null, 'NX Orbit'), h('small', null, 'لوحة المشترك'))),
        themeToggleBtn()),
      h('main', { class: 'auth-card', id: 'main' },
        h('h1', null, title), lead ? h('p', { class: 'muted' }, lead) : null, content)));
    document.title = `${title} · NX Orbit`;
    return $('#main') || document.getElementById('main');
  }
  const $ = (s) => document.querySelector(s);
  function renderAuth(mode) {
    if (mode === 'register') return renderOnboarding();
    const out = h('div');
    const email = h('input', { type: 'email', autocomplete: 'email', required: true, class: 'ltr' });
    const pw = passwordField('كلمة المرور', 'current-password', false);
    const remember = h('input', { type: 'checkbox' });
    const tenantWrap = h('div', { hidden: true });
    const tenantIn = h('input', { type: 'text', class: 'ltr', autocomplete: 'organization' });
    tenantWrap.appendChild(fld('اسم مستخدم منشأتك', tenantIn,
      'بريدك مسجل في أكثر من منشأة؛ أدخل اسم مستخدم المنشأة التي تريد دخولها.'));
    const btn = h('button', { class: 'btn primary auth-btn', type: 'submit' }, 'دخول اللوحة');
    const form = h('form', { novalidate: true, onsubmit: async (e) => {
      e.preventDefault(); clear(out);
      if (!email.value.trim() || !pw.input.value) {
        out.appendChild(errBox(new Error('أدخل بريدك وكلمة المرور.'))); return;
      }
      btn.disabled = true; btn.textContent = 'جارٍ الدخول…';
      try {
        const r = await api('POST', '/api/saas/login', { email: email.value.trim(),
          password: pw.input.value, remember: remember.checked,
          slug: tenantIn.value.trim() || undefined });
        S.me = r.me || await api('GET', '/api/saas/me');
        location.hash = '#/'; route();
      } catch (err) {
        if (err.code === 'tenant_required') {
          tenantWrap.hidden = false;
          out.appendChild(h('div', { class: 'alert info' },
            'بريدك مسجل في أكثر من منشأة: ' +
            (((err.data && err.data.details && err.data.details.slugs) ||
              (err.data && err.data.slugs) || [])).join('، ') +
            '. أدخل اسم مستخدم المنشأة ثم سجّل الدخول مجددًا.'));
          tenantIn.focus();
        } else out.appendChild(errBox(err));
        btn.disabled = false; btn.textContent = 'دخول اللوحة';
      }
    } },
      out,
      fld('البريد الإلكتروني', email),
      pw.node,
      tenantWrap,
      h('div', { class: 'row' },
        h('label', { class: 'check' }, remember, 'تذكّرني على هذا الجهاز'),
        h('span', { class: 'spacer' }),
        h('a', { href: '#/forgot' }, 'نسيت كلمة المرور؟')),
      btn,
      h('p', { class: 'auth-alt' }, 'ليس لديك حساب؟ ',
        h('a', { href: '#/register' }, 'أنشئ منشأتك وابدأ تجربتك')));
    authShell('تسجيل الدخول', 'ادخل لوحة منشأتك على NX Orbit.', form);
    email.focus();
  }
  function renderForgot() {
    const out = h('div');
    const email = h('input', { type: 'email', autocomplete: 'email', required: true, class: 'ltr' });
    const btn = h('button', { class: 'btn primary auth-btn', type: 'submit' }, 'إرسال رابط إعادة التعيين');
    const form = h('form', { novalidate: true, onsubmit: async (e) => {
      e.preventDefault(); clear(out); btn.disabled = true;
      try {
        const r = await api('POST', '/api/saas/forgot-password', { email: email.value.trim() });
        out.appendChild(h('div', { class: 'alert info', role: 'status' },
          r.message_ar || 'إذا كان البريد مسجلًا فسيصلك رابط إعادة التعيين.'));
      } catch (err) { out.appendChild(errBox(err)); }
      btn.disabled = false;
    } }, out, fld('البريد الإلكتروني المسجل', email), btn,
      h('p', { class: 'auth-alt' }, h('a', { href: '#/login' }, 'عودة لتسجيل الدخول')));
    authShell('نسيت كلمة المرور؟',
      'أدخل بريدك وسنرسل لك رابطًا لإعادة تعيينها صالحًا لمدة ساعة.', form);
    email.focus();
  }
  function renderReset(token) {
    const out = h('div');
    const pw = passwordField('كلمة المرور الجديدة', 'new-password', true);
    const pw2 = passwordField('تأكيد كلمة المرور', 'new-password', false);
    const btn = h('button', { class: 'btn primary auth-btn', type: 'submit' }, 'حفظ كلمة المرور');
    const form = h('form', { novalidate: true, onsubmit: async (e) => {
      e.preventDefault(); clear(out);
      if (pw.input.value !== pw2.input.value) {
        out.appendChild(errBox(new Error('كلمتا المرور غير متطابقتين.'))); return;
      }
      btn.disabled = true;
      try {
        await api('POST', '/api/saas/reset-password', { token, password: pw.input.value });
        toast('حُفظت كلمة مرورك الجديدة. سجّل الدخول بها الآن.');
        location.hash = '#/login'; route();
      } catch (err) { out.appendChild(errBox(err)); btn.disabled = false; }
    } }, out, pw.node, pw2.node, btn,
      h('p', { class: 'auth-alt' }, h('a', { href: '#/login' }, 'عودة لتسجيل الدخول')));
    authShell('إعادة تعيين كلمة المرور', 'اختر كلمة مرور جديدة لحسابك.', form);
    pw.input.focus();
  }
  async function renderInvite(token) {
    const out = h('div');
    authShell('دعوة للانضمام', 'جارٍ التحقق من الدعوة…', out);
    let info;
    try { info = await api('POST', '/api/saas/invite/accept', { token, preview: true }); }
    catch (e) {
      clear(out).appendChild(errBox(e));
      out.appendChild(h('p', { class: 'auth-alt' }, h('a', { href: '#/login' }, 'تسجيل الدخول')));
      return;
    }
    const name = h('input', { type: 'text', autocomplete: 'name', required: true });
    const pw = passwordField('كلمة المرور', 'new-password', true);
    const remember = h('input', { type: 'checkbox' });
    const btn = h('button', { class: 'btn primary auth-btn', type: 'submit' }, 'قبول الدعوة ودخول اللوحة');
    const form = h('form', { novalidate: true, onsubmit: async (e) => {
      e.preventDefault(); clear(out);
      if (!name.value.trim()) { out.appendChild(errBox(new Error('أدخل اسمك.'))); return; }
      btn.disabled = true;
      try {
        const r = await api('POST', '/api/saas/invite/accept',
          { token, name: name.value.trim(), password: pw.input.value, remember: remember.checked });
        S.me = r.me || await api('GET', '/api/saas/me');
        toast('أهلًا بك في الفريق.');
        location.hash = '#/'; route();
      } catch (err) { out.appendChild(errBox(err)); btn.disabled = false; }
    } },
      h('div', { class: 'alert info' },
        `دُعيت للانضمام إلى «${(info.tenant || {}).name || ''}» بدور ${STATUS_AR[info.role] || info.role} بالبريد ${info.email}.`),
      out, fld('اسمك', name), pw.node,
      h('label', { class: 'check' }, remember, 'تذكّرني على هذا الجهاز'),
      btn);
    authShell('قبول الدعوة', 'أكمل بياناتك لتدخل لوحة المنشأة.', form);
    name.focus();
  }
  const ACTIVITIES = [
    ['general', 'نشاط عام', 'صفحة تعريفية وطلبات واستفسارات لنشاطك أيًا كان.'],
    ['services', 'خدمات', 'خدمات بأسعار وطلبات تنفيذ، مثل الاستشارات والصيانة.'],
    ['store', 'متجر منتجات', 'منتجات رقمية وملموسة بمخزون وشحن ودفع إلكتروني.'],
    ['clinic', 'عيادة وحجوزات', 'خدمات حجز بمواعيد وسعة، مثل العيادات والصالونات.'],
    ['subscriptions', 'اشتراكات', 'باقات اشتراك شهرية لعملائك بسعر معلن.'],
  ];
  function renderOnboarding() {
    const state = { step: 1, name: '', email: '', password: '', business: '',
      username: '', activity: 'general', plan: null, plans: [], usernameOk: false };
    const out = h('div');
    const body = h('div');
    const stepsBar = h('ol', { class: 'onb-steps', 'aria-label': 'خطوات إنشاء المنشأة' });
    const progress = h('div', { class: 'onb-progress', 'aria-hidden': 'true' }, h('i'));
    const stepHead = (t, d) => h('div', { class: 'step-head' }, h('h2', null, t), h('p', null, d));
    const STEP_AR = ['حسابك', 'اسم المستخدم وصفحتك', 'نوع النشاط', 'الباقة والتجربة'];
    const drawSteps = () => {
      progress.firstChild.style.width = (Math.min(state.step, 4) / 4 * 100) + '%';
      clear(stepsBar);
      STEP_AR.forEach((label, i) => {
        stepsBar.appendChild(h('li', { class: state.step === i + 1 ? 'on' : state.step > i + 1 ? 'done' : '',
          'aria-current': state.step === i + 1 ? 'step' : null },
          h('span', { class: 'onb-dot' }, state.step > i + 1 ? '✓' : num(i + 1)),
          h('span', { class: 'onb-label' }, label)));
      });
    };
    const navRow = (backLabel, nextLabel, onNext, nextDisabled) => {
      const next = h('button', { class: 'btn primary auth-btn', type: 'button',
        disabled: !!nextDisabled, onclick: () => onNext(next) }, nextLabel);
      return h('div', { class: 'onb-nav' },
        state.step > 1 ? h('button', { class: 'btn', type: 'button',
          onclick: () => { state.step--; draw(); } }, backLabel || 'السابق') : h('span'),
        next);
    };
    function draw() {
      drawSteps(); clear(out); clear(body);
      if (state.step === 1) {
        const name = h('input', { type: 'text', autocomplete: 'name', value: state.name, required: true });
        const email = h('input', { type: 'email', autocomplete: 'email', value: state.email, required: true, class: 'ltr' });
        const pw = passwordField('كلمة المرور', 'new-password', true);
        pw.input.value = state.password;
        pw.input.dispatchEvent(new Event('input'));
        body.append(
          stepHead('حسابك', 'بيانات دخولك للوحة منشأتك.'),
          fld('اسمك', name), fld('البريد الإلكتروني', email), pw.node,
          navRow(null, 'التالي: اسم المستخدم', () => {
            state.name = name.value.trim(); state.email = email.value.trim();
            state.password = pw.input.value;
            if (!state.name) { out.appendChild(errBox(new Error('أدخل اسمك.'))); name.focus(); return; }
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.email)) {
              out.appendChild(errBox(new Error('أدخل بريدًا إلكترونيًا صحيحًا.'))); email.focus(); return;
            }
            if (state.password.length < 10) {
              out.appendChild(errBox(new Error('كلمة المرور 10 أحرف على الأقل.'))); pw.input.focus(); return;
            }
            state.step = 2; draw();
          }),
          h('p', { class: 'auth-alt' }, 'لديك حساب؟ ', h('a', { href: '#/login' }, 'سجّل الدخول')));
        name.focus();
      } else if (state.step === 2) {
        const business = h('input', { type: 'text', autocomplete: 'organization',
          value: state.business, required: true, placeholder: 'مثال: استوديو نور للتصميم' });
        const username = h('input', { type: 'text', value: state.username, required: true,
          class: 'ltr username-input', autocomplete: 'off', autocapitalize: 'none',
          spellcheck: 'false', placeholder: 'yourname', 'aria-describedby': 'username-help' });
        const preview = h('div', { class: 'url-preview', dir: 'ltr', 'aria-live': 'polite' });
        const status = h('p', { class: 'username-status', id: 'username-help', 'aria-live': 'polite' });
        let timer = null, checkSeq = 0;
        const paint = () => {
          const u = username.value.trim().toLowerCase();
          clear(preview).append(
            h('span', { class: 'url-domain' }, DOMAIN + '/'),
            h('span', { class: 'url-user' + (u ? '' : ' placeholder') }, u || 'username'));
        };
        const check = async () => {
          const u = username.value.trim().toLowerCase();
          state.username = u; state.usernameOk = false;
          const problem = usernameProblem(u);
          if (problem) { status.className = 'username-status err'; status.textContent = problem; return; }
          status.className = 'username-status'; status.textContent = 'جارٍ التحقق من التوفر…';
          const seq = ++checkSeq;
          try {
            const r = await api('GET', `/api/saas/username-available?username=${encodeURIComponent(u)}`);
            if (seq !== checkSeq) return;
            state.usernameOk = !!r.available;
            status.className = 'username-status ' + (r.available ? 'ok' : 'err');
            status.textContent = r.available
              ? `متاح! صفحتك ستكون ${DOMAIN}/${u}`
              : ({ taken: 'اسم المستخدم هذا مستخدم من منشأة أخرى. جرّب اسمًا مختلفًا.',
                   reserved: 'هذا الاسم محجوز للنظام؛ اختر اسمًا آخر.',
                   invalid: 'اسم المستخدم غير صالح بالصيغة المطلوبة.' }[r.reason]
                 || 'هذا الاسم غير متاح؛ جرّب اسمًا آخر.');
          } catch (_) {
            if (seq !== checkSeq) return;
            status.className = 'username-status err';
            status.textContent = 'تعذّر التحقق الآن؛ سنؤكد التوفر عند إنشاء الحساب.';
            state.usernameOk = true;
          }
        };
        username.addEventListener('input', () => {
          username.value = username.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
          paint(); clearTimeout(timer); timer = setTimeout(check, 400);
        });
        paint(); if (state.username) check();
        body.append(
          stepHead('اسم المستخدم وصفحتك', 'هذا رابط صفحة منشأتك الذي يراه عملاؤك.'),
          fld('اسم منشأتك', business),
          h('label', { class: 'f' }, h('span', null, 'اسم المستخدم — رابط صفحتك'),
            h('span', { class: 'username-wrap', dir: 'ltr' },
              h('span', { class: 'username-prefix' }, DOMAIN + '/'), username),
            h('small', null, 'حروف إنجليزية صغيرة وأرقام وشرطات، من 3 إلى 31 حرفًا، ولا يبدأ أو ينتهي بشرطة. الأسماء المحجوزة للنظام (مثل admin وapp وblog) غير متاحة.'),
            h('small', { class: 'domain-note' },
              'بإمكانك اختيار دومين خاص بك بعد إكمال التسجيل من إعدادات اللوحة')),
          preview, status,
          navRow('السابق', 'التالي: نوع النشاط', () => {
            state.business = business.value.trim();
            state.username = username.value.trim().toLowerCase();
            if (!state.business) { out.appendChild(errBox(new Error('أدخل اسم منشأتك.'))); business.focus(); return; }
            const problem = usernameProblem(state.username);
            if (problem) { out.appendChild(errBox(new Error(problem))); username.focus(); return; }
            if (!state.usernameOk) {
              out.appendChild(errBox(new Error('اسم المستخدم غير متاح أو لم يُتحقق منه بعد. انتظر لحظة أو جرّب اسمًا آخر.')));
              username.focus(); return;
            }
            state.step = 3; draw();
          }));
        business.focus();
      } else if (state.step === 3) {
        const cards = h('div', { class: 'activity-grid', role: 'radiogroup', 'aria-label': 'نوع النشاط' });
        for (const [key, label, desc] of ACTIVITIES) {
          const btn = h('button', { type: 'button', role: 'radio',
            'aria-checked': state.activity === key ? 'true' : 'false',
            class: 'activity-card' + (state.activity === key ? ' on' : ''),
            onclick: () => { state.activity = key; draw(); } },
            h('span', { class: 'pick-check', 'aria-hidden': 'true' }, '✓'),
            h('b', null, label), h('span', null, desc));
          cards.appendChild(btn);
        }
        body.append(
          stepHead('نوع النشاط', 'اختر الأقرب لنشاطك؛ يضبط صفحتك ووحداتك الافتراضية، وتقدر تغيّره لاحقًا من الإعدادات.'),
          cards,
          navRow('السابق', 'التالي: الباقة', () => { state.step = 4; draw(); }));
      } else if (state.step === 4) {
        const plansWrap = h('div', { class: 'plan-pick' }, h('p', { class: 'muted' }, 'جارٍ تحميل الباقات…'));
        body.append(
          stepHead('الباقة والتجربة', 'اختر باقتك وابدأ فترتك التجريبية المجانية.'),
          h('div', { class: 'alert info' },
            'تبدأ بفترة تجريبية مجانية على الباقة التي تختارها، بكل وحداتها. ' +
            'لا نطلب بطاقة الآن؛ تدفع من قسم الفوترة متى قررت الاستمرار.'),
          plansWrap,
          navRow('السابق', 'إنشاء منشأتي وبدء التجربة', async (btn) => {
            btn.disabled = true; btn.textContent = 'جارٍ إنشاء منشأتك…'; clear(out);
            try {
              const r = await api('POST', '/api/saas/register', {
                owner_name: state.name, email: state.email, password: state.password,
                business_name: state.business, slug: state.username,
                activity: state.activity, plan_slug: state.plan || undefined, remember: true });
              S.me = r.me || await api('GET', '/api/saas/me');
              state.step = 5; draw();
            } catch (e) {
              out.appendChild(errBox(e));
              if (e.code === 'slug_taken' || e.code === 'reserved_slug' || e.code === 'invalid_slug') {
                state.usernameOk = false; state.step = 2;
                setTimeout(draw, 1600);
              }
              btn.disabled = false; btn.textContent = 'إنشاء منشأتي وبدء التجربة';
            }
          }));
        api('GET', '/api/saas/plans-public').then((d) => {
          state.plans = itemsOf(d, 'plans');
          if (!state.plan && state.plans.length) {
            const growth = state.plans.find(p => p.slug === 'demo-growth');
            state.plan = (growth || state.plans[0]).slug;
          }
          clear(plansWrap);
          for (const p of state.plans) {
            const on = state.plan === p.slug;
            plansWrap.appendChild(h('button', { type: 'button', role: 'radio',
              'aria-checked': on ? 'true' : 'false',
              class: 'plan-pick-card' + (on ? ' on' : ''),
              onclick: () => { state.plan = p.slug; draw(); } },
              h('span', { class: 'pick-check', 'aria-hidden': 'true' }, '✓'),
              h('span', { class: 'row' }, h('b', null, p.name_ar || p.slug),
                h('span', { class: 'spacer' }),
                Number(p.price_monthly) > 0
                  ? h('span', null, moneyEl(p.price_monthly, p.currency), ' / شهر')
                  : h('span', null, 'مجانية')),
              p.description_ar ? h('span', { class: 'small muted' }, p.description_ar) : null,
              h('span', { class: 'small' },
                MODULES.filter(m => planHasModule(p, m.key)).map(m => m.label).join(' · '))));
          }
        }).catch((e) => { clear(plansWrap).appendChild(errBox(e)); });
      } else {
        const url = pageUrl();
        body.append(
          h('div', { class: 'onb-done' }, h('span', { class: 'done-ic' }, icon('check')),
            h('h2', null, 'منشأتك جاهزة!'),
            h('p', null, 'صفحتك تعمل الآن على رابط اسم المستخدم، وبدأت فترتك التجريبية.'),
            h('div', { class: 'url-preview big', dir: 'ltr' }, url.replace('https://', '')),
            h('div', { class: 'row', style: 'justify-content:center' },
              copyBtn(url, 'نسخ رابط صفحتي'),
              h('a', { class: 'btn', href: url, target: '_blank', rel: 'noopener' },
                icon('external-link'), 'فتح صفحتي')),
            h('ol', { class: 'steps-list', style: 'text-align:start' },
              h('li', null, 'أضف خدماتك أو منتجاتك وانشرها من لوحتك.'),
              h('li', null, 'فعّل مفاتيح دفع متجرك من الإعدادات لاستقبال مدفوعات عملائك.'),
              h('li', null, 'بإمكانك اختيار دومين خاص بك بعد إكمال التسجيل من إعدادات اللوحة — قسم الدومين وصفحة المنشأة.')),
            h('button', { class: 'btn primary auth-btn', type: 'button',
              onclick: () => { location.hash = '#/'; route(); } }, 'دخول لوحتي')));
      }
    }
    authShell('أنشئ منشأتك على NX Orbit',
      'صفحة لنشاطك ولوحة كاملة لإدارته. أربع خطوات قصيرة وتبدأ تجربتك المجانية.',
      stepsBar, progress, out, body);
    draw();
  }
  // ---------------- router ----------------
  const ROUTES = {
    '': viewOverview, '/': viewOverview,
    '/orders': viewOrders,
    '/services': () => catalogueView('services', 'الخدمات والمنتجات الرقمية',
      'خدماتك ومنتجاتك الرقمية المنشورة على صفحتك.', 'services'),
    '/products': () => catalogueView('physical', 'المنتجات',
      'منتجاتك الملموسة بمخزونها وشحنها.', 'physical'),
    '/plans': () => catalogueView('plans', 'الاشتراكات التي تبيعها',
      'باقات اشتراك شهرية تعرضها على عملائك.', 'subscriptions'),
    '/bookings': viewBookings,
    '/booking-services': () => catalogueView('bookings', 'خدمات الحجز',
      'خدمات الحجز بمدتها وسعتها ومواعيدها.', 'bookings'),
    '/blog': viewBlog, '/content': viewBlog,
    '/calendar': viewCalendar, '/social': viewSocial, '/media': viewMedia,
    '/customers': viewCustomers, '/leads': viewLeads,
    '/analytics': viewAnalytics, '/links': viewLinks, '/campaigns': viewCampaigns,
    '/verification': viewVerification, '/affiliates': viewAffiliates,
    '/finance': viewFinance, '/billing': viewBilling, '/plan': viewPlan,
    '/mcp': viewMcp, '/design': viewDesign, '/team': viewTeam, '/domain': viewDomain,
    '/settings': viewSettings, '/audit': viewAudit,
  };
  async function route() {
    const raw = (location.hash || '#/').slice(1);
    const [path, qs] = raw.split('?');
    const params = new URLSearchParams(qs || '');
    if (path === '/login') return renderAuth('login');
    if (path === '/register') return renderAuth('register');
    if (path === '/forgot') return renderForgot();
    if (path === '/reset') return renderReset(params.get('token') || '');
    if (path === '/invite') return renderInvite(params.get('token') || '');
    if (!S.me) {
      try { S.me = await api('GET', '/api/saas/me'); }
      catch (_) { return renderAuth('login'); }
    }
    const view = ROUTES[path] || viewOverview;
    window.scrollTo(0, 0);
    await view();
  }
  window.addEventListener('hashchange', route);
  route();
})();
