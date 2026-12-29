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
  const applyTheme = (t) => { document.documentElement.dataset.appTheme = t; document.documentElement.dataset.adminTheme = t; document.documentElement.style.colorScheme = t; };
  applyTheme(theme());
  // Same class mapping as the admin panel (admin.js mapCls): legacy short
  // names land on the shared Tabler + admin.css design system, so both
  // panels render identical buttons, fields, tables and alerts. Original
  // names are kept alongside for tenant-only components in subscriber.css.
  const CLS = { row: 'nx-row', grid: 'nx-grid', grid2: 'nx-grid2', steps: 'nx-steps', toast: 'nx-toast', timeline: 'nx-timeline', muted: 'text-secondary' };
  function mapCls(tag, v) {
    const t = String(v).split(/\s+/).filter(Boolean);
    const has = (x) => t.includes(x);
    let out = t.map(x => CLS[x] || x);
    if (has('btn')) out = out.map(x => x === 'primary' ? 'btn-primary' : x === 'danger' ? 'btn-outline-danger' : x === 'sm' ? 'btn-sm' : x);
    if (has('card') && !has('card-body') && !has('raw')) out.push('card-body');
    if (has('msg')) out = out.map(x => x === 'msg' ? 'alert' : x === 'err' ? 'alert-danger' : x === 'ok' ? 'alert-success' : x === 'info' ? 'alert-info' : x);
    if (has('notice')) out.push('alert', 'alert-warning');
    return out.join(' ');
  }
  const FIELD_SKIP = new Set(['checkbox', 'radio', 'hidden', 'submit', 'button', 'color', 'range']);
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (tag === 'input' && !FIELD_SKIP.has(String((attrs && attrs.type) || 'text'))) el.className = 'form-control';
    else if (tag === 'input' && ['checkbox', 'radio'].includes(attrs && attrs.type)) el.className = 'form-check-input';
    else if (tag === 'select') el.className = 'form-select';
    else if (tag === 'textarea') el.className = 'form-control';
    else if (tag === 'table') el.className = 'table table-vcenter';
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = (el.className ? el.className + ' ' : '') + mapCls(tag, v);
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
    { key: 'emails', label: 'المراسلات', icon: 'mail', href: '#/emails',
      desc: 'راسل عملاءك وعملاءك المحتملين وحملات بريدية من لوحتك.' },
    { key: 'forms', label: 'النماذج', icon: 'forms', href: '#/forms',
      desc: 'نماذج مخصصة بحقولك، وردودها محفوظة عندك.' },
    { key: 'integrations', label: 'التكاملات والبكسلات', icon: 'plug', href: '#/integrations',
      desc: 'Webhooks وبكسلات إعلاناتك وربط Buffer وقنواته.' },
    { key: 'commands', label: 'الأوامر', icon: 'bolt', href: '#/commands',
      desc: 'اطلب عملًا من مساعدك المرتبط بلوحتك وتابع تنفيذه وتقريره.' },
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
  // Sidebar mirrors the super-admin sidebar group by group, page by page
  // (docs/PANEL-PARITY.md); only SaaS administration and platform health
  // are super-admin-only, adapted here to billing/plan and page health.
  const NAV = [
    [null, [
      { href: '#/', label: 'نظرة عامة', icon: 'layout-dashboard' },
      { href: '#/commands', label: 'الأوامر', icon: 'bolt', module: 'commands' },
    ]],
    ['المحتوى', [
      { href: '#/calendar', label: 'تقويم المحتوى', icon: 'calendar-event', module: 'content-calendar' },
      { href: '#/blog', label: 'المدونة', icon: 'book', module: 'blog' },
      { href: '#/social', label: 'السوشال ميديا', icon: 'device-mobile', module: 'social' },
      { href: '#/media', label: 'مكتبة الصور والمقاطع', icon: 'photo', module: 'media' },
    ]],
    ['المبيعات', [
      { href: '#/orders', label: 'الطلبات', icon: 'inbox' },
      { href: '#/services', label: 'الخدمات الرقمية', icon: 'shopping-cart', module: 'services' },
      { href: '#/products', label: 'المنتجات', icon: 'package', module: 'physical' },
      { href: '#/plans', label: 'الاشتراكات', icon: 'repeat', module: 'subscriptions' },
      { href: '#/bookings', label: 'الحجوزات', icon: 'calendar', module: 'bookings' },
      { href: '#/leads', label: 'إدارة العملاء المحتملين', icon: 'user-search', module: 'customers' },
      { href: '#/emails', label: 'المراسلات', icon: 'mail', module: 'emails' },
      { href: '#/customers', label: 'العملاء', icon: 'users', module: 'customers' },
      { href: '#/forms', label: 'النماذج', icon: 'forms', module: 'forms' },
    ]],
    ['التسويق', [
      { href: '#/links', label: 'روابط التتبع', icon: 'link', module: 'tracking' },
      { href: '#/campaigns', label: 'الحملات', icon: 'speakerphone', module: 'campaigns' },
      { href: '#/analytics', label: 'التحليلات', icon: 'chart-bar', module: 'analytics' },
      { href: '#/verification', label: 'مركز التحقق والرصد الذكي', icon: 'shield-check', module: 'verification' },
    ]],
    ['شركاء التسويق', [
      { href: '#/affiliates', label: 'المسوقون', icon: 'users-group', module: 'affiliate' },
      { href: '#/referrals', label: 'الإحالات', icon: 'arrows-split-2', module: 'affiliate' },
      { href: '#/affiliate-program', label: 'برنامج التسويق بالعمولة', icon: 'award', module: 'affiliate' },
    ]],
    ['المالية', [
      { href: '#/invoices', label: 'الفواتير والقيود', icon: 'receipt', module: 'finance' },
      { href: '#/payments', label: 'المدفوعات', icon: 'credit-card', module: 'finance' },
      { href: '#/commissions', label: 'العمولات', icon: 'coins', module: 'affiliate' },
      { href: '#/payouts', label: 'الصرف والسحب', icon: 'cash', module: 'affiliate' },
    ]],
    ['المشتركون', [
      { href: '#/billing', label: 'فوترة الاشتراك والباقة', icon: 'users-group' },
      { href: '#/plan', label: 'الباقة والوحدات', icon: 'award' },
    ]],
    ['النظام', [
      { href: '#/mcp', label: 'الذكاء الاصطناعي والربط', icon: 'sparkles', module: 'mcp' },
      { href: '#/health', label: 'حالة صفحتي', icon: 'server' },
      { href: '#/settings', label: 'الإعدادات', icon: 'settings' },
      { href: '#/audit', label: 'سجل التدقيق', icon: 'history' },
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

  function bellBtn() {
    const badge = h('span', { class: 'tb-count', hidden: true });
    const btn = h('a', { class: 'tb-btn', href: '#/notifications',
      'aria-label': 'الإشعارات', title: 'الإشعارات' }, icon('bell'), badge);
    api('GET', '/api/app/notifications').then((d) => {
      const n = d.unread || 0; // same as admin bell: unread only
      if (n) { badge.textContent = n > 99 ? '99+' : n; badge.hidden = false; }
    }).catch(() => {});
    return btn;
  }
  function openPalette() {
    const old = document.querySelector('.palette-wrap'); if (old) old.remove();
    const input = h('input', { type: 'text', placeholder: 'ابحث عن قسم في لوحتك…',
      'aria-label': 'بحث عن قسم' });
    const list = h('div', { class: 'palette-list' });
    const items = [...NAV.flatMap(([g, links]) => links.map(l => ({ ...l, group: g || 'الرئيسية' }))),
      { href: '#/notifications', label: 'الإشعارات', icon: 'bell', group: 'النظام' },
      { href: '#/design', label: 'تصميم الصفحة', icon: 'palette', group: 'الإعدادات', module: 'design' },
      { href: '#/domain', label: 'الدومين وصفحة المنشأة', icon: 'world', group: 'الإعدادات' },
      { href: '#/integrations', label: 'التكاملات والبكسلات', icon: 'plug', group: 'الإعدادات', module: 'integrations' },
      { href: '#/team', label: 'الفريق والأدوار', icon: 'users', group: 'الإعدادات' },
      { href: '#/account', label: 'حسابي والأمان', icon: 'shield-lock', group: 'النظام' },
      { href: '#/finance', label: 'ملخص المالية', icon: 'wallet', group: 'المالية', module: 'finance' },
      { href: '#/landing-performance', label: 'أداء الصفحات', icon: 'chart-bar', group: 'التسويق', module: 'analytics' }];
    const draw = () => {
      clear(list);
      const q = input.value.trim();
      for (const it of items.filter(i => !q || i.label.includes(q) || i.group.includes(q))) {
        list.appendChild(h('a', { href: it.href, class: 'palette-item',
          onclick: () => wrap.remove() }, icon(it.icon),
          h('span', { class: 'grow' }, it.label),
          h('small', { class: 'muted' }, it.group),
          it.module && moduleEnabled(it.module) === false
            ? h('span', { class: 'lock-chip' }, icon('lock'), 'ترقية') : null));
      }
      if (!list.children.length) list.appendChild(h('p', { class: 'muted' }, 'لا قسم بهذا الاسم.'));
    };
    input.addEventListener('input', draw);
    const wrap = h('div', { class: 'palette-wrap', role: 'dialog', 'aria-label': 'بحث وتنقل سريع',
      onclick: (e) => { if (e.target === wrap) wrap.remove(); } },
      h('div', { class: 'palette card' }, input, list));
    document.body.appendChild(wrap); draw(); input.focus();
  }
  const toolbar = (...kids) => h('div', { class: 'toolbar' }, kids);
  const tabsRow = (tabs, current, onPick) => h('div', { class: 'tabs', role: 'tablist' },
    tabs.map(([k, label]) => h('button', { type: 'button', role: 'tab',
      'aria-selected': current === k ? 'true' : 'false',
      class: 'tab' + (current === k ? ' on' : ''), onclick: () => onPick(k) }, label)));
  const howCard = (title, lines) => h('details', { class: 'card how' },
    h('summary', null, icon('info-circle'), ' ', title || 'كيف يعمل هذا القسم؟'),
    (lines || []).map(l => h('p', { class: 'small muted' }, l)));
  const statStrip = (cells) => h('div', { class: 'grid4' }, cells.map(([ic, label, value]) =>
    h('div', { class: 'card stat-cell' }, h('div', { class: 'row' }, icon(ic),
      h('span', { class: 'small muted' }, label)), h('b', null, value))));
  function searchFilter(items, q, fields) {
    const needle = String(q || '').trim().toLowerCase();
    if (!needle) return items;
    return items.filter(i => fields.some(f => String(i[f] || '').toLowerCase().includes(needle)));
  }
  // Bold sections mirror admin BOLD_SECTIONS (same pages, same hero stage);
  // content calendar/blog/social stay plain in both panels.
  const BOLD_SECTIONS = [
    [/^#\/?$/, 'overview', 'نظرة عامة'],
    [/^#\/(orders|leads|emails|customers|forms|notifications)(\/|$)/, 'sales', 'المبيعات'],
    [/^#\/(links|campaigns|analytics|landing-performance|verification)(\/|$)/, 'marketing', 'التسويق والعروض'],
    [/^#\/(affiliates|referrals|affiliate-program)(\/|$)/, 'partners', 'شركاء التسويق'],
    [/^#\/(invoices|payments|commissions|payouts|finance|billing|plan)(\/|$)/, 'finance', 'المالية'],
    [/^#\/(mcp|health|settings|audit|account|commands|design|domain|integrations|team)(\/|$)/, 'system', 'النظام والربط'],
    [/^#\/media(\/|$)/, 'media', 'مكتبة الصور والمقاطع'],
  ];
  const boldSection = (hash) => { for (const [re, key, label] of BOLD_SECTIONS) if (re.test(hash)) return { key, label }; return null; };
  const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  let sideScroll = 0;
  function shell(title, lead, actions, ...content) {
    const prevSide = document.querySelector('.side');
    if (prevSide) sideScroll = prevSide.scrollTop;
    const cur = (location.hash || '#/').split('?')[0];
    const tenant = tenantOf();
    const nav = h('nav', { class: 'snav', 'aria-label': 'القائمة الرئيسية' });
    let groupOfPage = null;
    for (const [group, links] of NAV) {
      if (group) nav.appendChild(h('div', { class: 'snav-h' }, group));
      for (const item of links) {
        const locked = item.module && moduleEnabled(item.module) === false;
        const on = item.href === '#/' ? cur === '#/' || cur === '#' : (cur === item.href || cur.startsWith(item.href + '/'));
        if (on) groupOfPage = group;
        nav.appendChild(h('a', { href: item.href, class: 'snav-a' + (on ? ' on' : ''),
          'aria-current': on ? 'page' : null, onclick: closeNav, 'data-nav': item.href,
          'aria-label': locked ? `${item.label} — غير مفعلة في باقتك، اضغط للترقية` : null },
          icon(item.icon), h('span', null, item.label),
          locked ? h('span', { class: 'lock-chip' }, icon('lock'), 'ترقية') : null));
      }
    }
    const user = (S.me && S.me.user) || {};
    const roleAr = { owner: 'مالك المنشأة', admin: 'مدير', staff: 'فريق العمل' }[user.role] || user.role || '';
    const side = h('aside', { class: 'side', id: 'side' },
      h('a', { class: 'side-brand', href: '#/' }, h('span', { class: 'orb-mark', 'aria-hidden': 'true' }),
        h('span', null, tenant.name || 'NX Orbit')),
      nav,
      h('div', { class: 'side-foot' },
        h('a', { href: pageUrl(), target: '_blank', rel: 'noopener' }, icon('external-link'), h('span', null, 'عرض صفحتي'))));
    const cmdBtn = h('button', { class: 'tb-cmdk', type: 'button', 'aria-label': 'بحث وتنقل سريع (Ctrl+K)',
      title: 'بحث وتنقل سريع', onclick: () => openPalette() },
      icon('search'), h('span', { class: 'tb-cmdk-t' }, 'بحث سريع'), h('kbd', { dir: 'ltr' }, 'Ctrl K'));
    const menu = h('details', { class: 'tb-user' },
      h('summary', { 'aria-label': 'الحساب' },
        h('span', { class: 'avatar avatar-sm' }, initials(user.name || user.email)),
        h('span', { class: 'tb-user-t' }, h('b', null, user.name || user.email || ''), h('small', null, roleAr)),
        icon('chevron-down', 'tb-caret')),
      h('div', { class: 'tb-menu' },
        h('div', { class: 'tb-menu-h' }, h('b', null, user.name || ''), h('small', { class: 'mono' }, user.email || '')),
        h('a', { href: '#/account' }, icon('shield-lock'), 'حسابي والأمان'),
        h('a', { href: '#/settings' }, icon('settings'), 'الإعدادات'),
        h('a', { href: '#/notifications' }, icon('bell'), 'الإشعارات'),
        h('button', { type: 'button', onclick: logout }, icon('logout'), 'تسجيل الخروج')));
    const top = h('header', { class: 'topbar' },
      h('button', { class: 'tb-btn menu-btn', type: 'button', 'aria-label': 'فتح القائمة',
        'aria-controls': 'side', onclick: () => document.body.classList.toggle('nav-open') }, icon('menu-2')),
      h('span', { class: 'orb-mark', 'aria-hidden': 'true' }), h('span', { class: 'spacer' }),
      cmdBtn, themeToggleBtn(), bellBtn(), menu);
    const acts = actions ? [].concat(actions).filter(Boolean) : [];
    const bold = boldSection(cur);
    const head = h('div', { class: 'page-head' + (bold ? ' nx-hero' : '') },
      bold ? h('span', { class: 'nx-hero-orbs', 'aria-hidden': 'true' }) : null,
      h('div', { class: 'nx-hero-t' },
        bold ? h('span', { class: 'nx-hero-chip' }, icon('sparkles'), bold.label) : null,
        h('div', { class: 'page-pretitle' }, groupOfPage || 'لوحة التحكم'),
        h('h1', { class: 'page-title' }, title)),
      acts.length ? h('div', { class: 'nx-row actions' }, acts) : null);
    const main = h('main', { class: 'main' + (bold ? ` nx-bold nx-sec-${bold.key}` : ''), id: 'main' },
      head, billingBanner(), content);
    api('GET', '/api/app/notifications').then((d) => {
      const a = d.attention || {}; const n = (a.new_inquiries || 0);
      const el = nav.querySelector('[data-nav="#/orders"]');
      if (n && el) el.appendChild(h('span', { class: 'snav-count', title: `${n} استفسار جديد` }, n > 99 ? '99+' : n));
    }).catch(() => {});
    closeNav();
    clear($app).appendChild(h('div', { class: 'layout' + (bold ? ` nx-bold-layout nx-sec-${bold.key}` : '') },
      side, h('div', { class: 'scrim', onclick: closeNav }), h('div', { class: 'page' }, top, main)));
    side.scrollTop = sideScroll;
    side.addEventListener('scroll', () => { sideScroll = side.scrollTop; }, { passive: true });
    const onEl = nav.querySelector('.snav-a.on');
    if (onEl) {
      const sr = side.getBoundingClientRect(); const r = onEl.getBoundingClientRect();
      if (r.top < sr.top + 8) side.scrollTop -= (sr.top + 8 - r.top);
      else if (r.bottom > sr.bottom - 8) side.scrollTop += (r.bottom - (sr.bottom - 8));
      sideScroll = side.scrollTop;
    }
    document.title = `${title} · لوحة تحكم NX Orbit`;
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
    const W = 560, H = 140, pad = 22;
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
  const DONUT_COLORS = ['#205295', '#2C74B3', '#1F7A4D', '#E59A00', '#7C5CFC', '#D64570', '#0E7C86', '#8A94A6'];
  function donutChart(parts, { label = 'التوزيع', format = (v) => num(v) } = {}) {
    const data = (parts || []).map(([l, v]) => [l, Math.max(0, parseFloat(v) || 0)]).filter(([, v]) => v > 0);
    const total = data.reduce((a, [, v]) => a + v, 0);
    if (!total) return h('p', { class: 'small muted' }, 'لا بيانات كافية للرسم بعد.');
    const R = 62, C = 2 * Math.PI * R; let off = 0;
    const mk = (t, a) => { const e = document.createElementNS(SVGNS, t); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
    const svg = mk('svg', { viewBox: '0 0 160 160', class: 'nx-donut', role: 'img', 'aria-label': label });
    svg.appendChild(mk('circle', { cx: 80, cy: 80, r: R, class: 'nx-donut-bg' }));
    data.forEach(([l, v], i) => {
      const frac = v / total;
      const seg = mk('circle', { cx: 80, cy: 80, r: R, class: 'nx-donut-seg',
        stroke: DONUT_COLORS[i % DONUT_COLORS.length],
        'stroke-dasharray': `${Math.max(0, frac * C - 2).toFixed(1)} ${C.toFixed(1)}`,
        'stroke-dashoffset': (-off * C).toFixed(1) });
      const fv = format(v); const t = mk('title', {}); t.textContent = `${l}: ${fv && fv.nodeType ? fv.textContent : fv} (${Math.round(frac * 100)}%)`; seg.appendChild(t);
      svg.appendChild(seg); off += frac;
    });
    const c1 = mk('text', { x: 80, y: 78, class: 'nx-donut-total' }); const ft = format(total); c1.textContent = ft && ft.nodeType ? ft.textContent : ft; svg.appendChild(c1);
    const c2 = mk('text', { x: 80, y: 96, class: 'nx-donut-cap' }); c2.textContent = 'الإجمالي'; svg.appendChild(c2);
    return h('div', { class: 'nx-donut-wrap' }, svg,
      h('ul', { class: 'nx-donut-legend' }, data.map(([l, v], i) =>
        h('li', null, h('span', { class: 'fin-dot nx-donut-dot c' + (i % DONUT_COLORS.length) }),
          h('span', null, l), h('b', null, format(v)), h('small', { class: 'muted' }, `${Math.round(v / total * 100)}%`)))));
  }
  function emptyState(ic, title, sub, action) {
    return h('div', { class: 'nx-empty', role: 'status' }, icon(ic || 'inbox'),
      h('b', null, title), sub ? h('span', null, sub) : null, action || null);
  }
  function filterChips(items, label) {
    return h('nav', { class: 'nx-filter-chips', 'aria-label': label || 'تصفية' }, items.filter(Boolean).map(it =>
      it.href
        ? h('a', { class: 'nx-chip' + (it.active ? ' on' : ''), href: it.href, 'aria-current': it.active ? 'page' : null },
            it.icon ? icon(it.icon) : null, it.label, it.count != null ? h('span', { class: 'nx-chip-n' }, num(it.count)) : null)
        : h('button', { class: 'nx-chip' + (it.active ? ' on' : ''), type: 'button', 'aria-pressed': it.active ? 'true' : 'false', onclick: it.onClick },
            it.icon ? icon(it.icon) : null, it.label, it.count != null ? h('span', { class: 'nx-chip-n' }, num(it.count)) : null)));
  }
  // KPI card identical to admin kpi(): icon tile, title, trend chip, big
  // value, breakdown rows, foot — same classes, styled by admin.css.
  function kpi({ title, ic, value, unit, small, href, trend, rows, foot, tone }) {
    const tr = trend && trend.prev != null ? (() => {
      const { now, prev } = trend; if (!prev && !now) return null;
      const pct = prev ? Math.round(((now - prev) / prev) * 100) : null;
      const up = now >= prev;
      return h('span', { class: 'kpi-trend ' + (up ? 'up' : 'down'), title: `الفترة السابقة: ${num(prev)}` }, icon(up ? 'trending-up' : 'trending-down'), pct == null ? 'جديد' : `${pct > 0 ? '+' : ''}${pct}%`);
    })() : null;
    return h(href ? 'a' : 'div', { class: 'card raw kpi' + (tone ? ' ' + tone : ''), href },
      h('div', { class: 'kpi-top' }, h('span', { class: 'kpi-ic' }, icon(ic)), h('span', { class: 'kpi-t' }, title), h('span', { class: 'spacer' }), tr),
      h('div', { class: 'kpi-v' + (small ? ' small' : '') }, value, unit ? h('span', { class: 'kpi-unit' }, unit) : null),
      rows && rows.length ? h('div', { class: 'kpi-rows' }, rows.filter(Boolean).map(([l, v, cls]) => h('div', { class: 'kpi-r' + (cls ? ' ' + cls : '') }, h('span', null, l), h('b', null, v)))) : null,
      foot ? h('div', { class: 'kpi-foot' }, foot) : null);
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
    const d = await api('GET', '/api/app/dashboard');
    S.me = await api('GET', '/api/saas/me').catch(() => S.me);
    const hr = new Date().getHours();
    const first = ((S.me.user && S.me.user.name) || '').split(' ')[0] || '';
    const main = shell(`${hr < 12 ? 'صباح الخير' : 'مساء الخير'}${first ? '، ' + first : ''}`, null, [
      h('a', { class: 'btn primary', href: '#/design' }, icon('plus'), 'صفحة هبوط'),
      h('a', { class: 'btn', href: '#/links?new=1' }, icon('link'), 'رابط تتبع')]);
    main.querySelector('.page-pretitle').textContent =
      new Date().toLocaleDateString('ar-SA-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const o = d, series = d.series || [];
    const cards = [];
    if (o.traffic) cards.push(kpi({ title: 'الزيارات · 30 يوماً', ic: 'chart-bar', href: '#/analytics', value: num(o.traffic.visits), trend: { now: o.traffic.visits, prev: o.traffic.prev },
      rows: [['زوار فريدون', num(o.traffic.visitors)], ['على صفحات الهبوط', num(o.traffic.landing)], ['من حملات وروابط تتبع', num(o.traffic.campaign)]] }));
    if (o.orbit) {
      cards.push(kpi({ title: 'طلبات المتجر · 30 يوماً', ic: 'shopping-cart', href: '#/orders', value: num(o.orbit.orders_30d),
        rows: [['بانتظار الدفع', num(o.orbit.orders_awaiting), o.orbit.orders_awaiting ? 'warn' : ''],
          ['استفسارات · 30 يوماً', num(o.orbit.inquiries_30d)],
          ['محصّل المتجر هذا الشهر', moneyEl(o.orbit.collected_month)]] }));
      cards.push(kpi({ title: 'الحجوزات والاشتراكات', ic: 'calendar-event', href: '#/bookings', value: num(o.orbit.bookings_upcoming), foot: 'حجز قادم مؤكد',
        rows: [['اشتراكات نشطة', num(o.orbit.subscriptions_active), 'good'],
          ['خدمات ومنتجات منشورة', num(o.orbit.catalogue_published)],
          ['خطط اشتراك منشورة', num(o.orbit.plans_published)]] }));
    }
    if (o.leads) cards.push(kpi({ title: 'العملاء المحتملون · 30 يوماً', ic: 'user-search', href: '#/leads', value: num(o.leads.month), trend: { now: o.leads.month, prev: o.leads.prev },
      rows: [['جدد بانتظار التواصل', num(o.leads.new), o.leads.new ? 'warn' : ''], ['بدون مسؤول', num(o.leads.unassigned), o.leads.unassigned ? 'bad' : ''], ['مؤهلون', num(o.leads.qualified)], ['تحوّلوا لعملاء', num(o.leads.converted), 'good']] }));
    if (o.finance) {
      const m = (o.finance.month || [])[0];
      cards.push(kpi({ title: 'المحصّل هذا الشهر', ic: 'wallet', href: '#/payments', value: m ? moneyEl(m.collected, m.currency) : moneyEl('0'),
        rows: [['دفعات مؤكدة', num(m ? m.n : 0)], ['بانتظار التأكيد', [num(o.finance.payments.pending), ' · ', moneyEl(o.finance.pending_amount)], o.finance.payments.pending ? 'warn' : ''],
          m && m.gross !== m.collected ? ['قبل الاسترداد', moneyEl(m.gross, m.currency)] : null] }));
      const ca = o.finance.commission_amounts;
      if (o.finance.commissions) cards.push(kpi({ title: 'عمولات المسوقين', ic: 'coins', href: '#/commissions', value: moneyEl(ca ? ca.payable || '0' : '0'), foot: 'مستحقة الصرف الآن',
        rows: [['تحت المراجعة', [num(o.finance.commissions.under_review + o.finance.commissions.pending), ' · ', moneyEl(String(Number(ca && ca.under_review || 0) + Number(ca && ca.pending || 0)))], o.finance.commissions.under_review ? 'warn' : ''],
          ['معتمدة', moneyEl(ca && ca.approved || '0')], ['مدفوعة', moneyEl(ca && ca.paid || '0'), 'good']] }));
    }
    if (o.affiliates) cards.push(kpi({ title: 'المسوقون', ic: 'users-group', href: '#/affiliates', value: num(o.affiliates.active), foot: 'مسوق نشط',
      rows: [['طلبات بانتظار الموافقة', num(o.affiliates.pending), o.affiliates.pending ? 'warn' : ''], ['موقوفون', num(o.affiliates.suspended)],
        o.affiliates.referrals ? ['إحالات مفتوحة', num(o.affiliates.referrals.open)] : null, o.affiliates.referrals ? ['إحالات ناجحة', num(o.affiliates.referrals.successful), 'good'] : null] }));
    if (o.content_by_status) {
      const by = Object.fromEntries(o.content_by_status.map(r => [r.status, r.n]));
      const total = o.content_by_status.reduce((a, r) => a + r.n, 0);
      cards.push(kpi({ title: 'المحتوى', ic: 'file-text', href: '#/calendar', value: num(by.published || 0), foot: `منشور من أصل ${num(total)}`,
        rows: [['مخطط', num(by.planned || 0)], ['مجدول', num(by.scheduled || 0)], ['بانتظار الاعتماد', num(by.review || 0), by.review ? 'warn' : ''], ['ملغي', num(by.cancelled || 0)]] }));
    }
    // attention bar (admin attn-bar pattern): referrals awaiting approval
    if (o.affiliates && o.affiliates.referrals && o.affiliates.referrals.open) {
      main.appendChild(h('a', { class: 'attn-bar', href: '#/referrals' }, icon('alert-triangle'),
        h('span', null, h('b', null, `${num(o.affiliates.referrals.open)} إحالة بانتظار الاعتماد. `),
          'العمولة لا تُحتسب إلا على طلب مدفوع ومؤكد.'),
        h('span', { class: 'spacer' }), h('span', { class: 'btn sm' }, 'راجعها')));
    }
    // next publishing tiles (admin cd-tiles pattern), tenant content only
    const up = (d.upcoming_content || []);
    const tile = (title, ic, href, item) => h('button', { type: 'button',
      class: 'cd-tile ' + (item ? 'cd-scheduled' : 'cd-empty'), onclick: () => { location.hash = href; } },
      h('span', { class: 'cd-ringbox' }, (() => {
        const svg = document.createElementNS(SVGNS, 'svg');
        svg.setAttribute('viewBox', '0 0 40 40'); svg.setAttribute('class', 'cd-ring');
        svg.setAttribute('aria-hidden', 'true');
        const bg = document.createElementNS(SVGNS, 'circle');
        for (const [k, v] of Object.entries({ cx: 20, cy: 20, r: 17, fill: 'none', pathLength: 100, class: 'bg' })) bg.setAttribute(k, v);
        svg.appendChild(bg); return svg;
      })(), icon(ic)),
      h('span', { class: 'cd-tile-b' },
        h('span', { class: 'cd-tile-t' }, title),
        h('span', { class: 'cd-mini' }, item
          ? fmtDate(item.publish_at || item.planned_for) : 'لا يوجد شيء مجدول'),
        item ? h('span', { class: 'cd-tile-x', dir: 'auto' }, item.title || 'موضوع يختاره المنفّذ') : null));
    main.appendChild(h('div', { class: 'cd-tiles' },
      tile('مقال الموقع', 'book', '#/blog', up.find(c => c.stream === 'blog')),
      tile('مشاركة المقالات', 'repeat', '#/social', up.find(c => c.stream === 'blog_social')),
      tile('السوشال ميديا', 'device-mobile', '#/social', up.find(c => c.stream === 'social'))));
    const allZero = (!o.traffic || !o.traffic.visits) && (!o.leads || !o.leads.month) &&
      (!o.orbit || (!o.orbit.orders_30d && !o.orbit.inquiries_30d && !o.orbit.bookings_upcoming));
    if (allZero) main.appendChild(h('div', { class: 'attn-bar' }, icon('info-circle'),
      h('span', null, h('b', null, 'لا بيانات بعد. '),
        'هذه الأرقام حقيقية وتُحسب من زيارات صفحتك وطلباتها واستفساراتها وحجوزاتها. ستظهر الأرقام مع أول زوار وطلبات فعليين — المحتوى التجريبي لا يُحتسب مبيعات.')));
    main.appendChild(h('div', { class: 'kpi-grid' }, cards));
    if (series.length) main.appendChild(h('div', { class: 'nx-grid2 charts' },
      h('div', { class: 'card raw' }, h('div', { class: 'card-header' }, h('h3', { class: 'card-title' }, 'الزيارات اليومية'), h('span', { class: 'spacer' }), h('span', { class: 'small text-secondary' }, 'آخر 14 يوماً')), h('div', { class: 'card-body' }, barChart(series, 'visits', 'زيارة'))),
      h('div', { class: 'card raw' }, h('div', { class: 'card-header' }, h('h3', { class: 'card-title' }, 'العملاء المحتملون يومياً'), h('span', { class: 'spacer' }), h('span', { class: 'small text-secondary' }, 'آخر 14 يوماً')), h('div', { class: 'card-body' }, barChart(series, 'leads', 'عميل محتمل')))));
    const donutCards = [];
    if (o.content_by_status && o.content_by_status.length) donutCards.push(h('div', { class: 'card raw' },
      h('div', { class: 'card-header' }, h('h3', { class: 'card-title' }, 'توزيع المحتوى حسب الحالة')),
      h('div', { class: 'card-body' }, donutChart(o.content_by_status.map(r => [STATUS_AR[r.status] || r.status, r.n]), { label: 'توزيع المحتوى حسب الحالة' }))));
    if (o.finance && o.finance.commission_amounts) { const ca = o.finance.commission_amounts;
      donutCards.push(h('div', { class: 'card raw' },
        h('div', { class: 'card-header' }, h('h3', { class: 'card-title' }, 'توزيع مبالغ العمولات')),
        h('div', { class: 'card-body' }, donutChart([['مستحقة الصرف', ca.payable], ['معتمدة', ca.approved],
          ['تحت المراجعة والمعلقة', Number(ca.under_review || 0) + Number(ca.pending || 0)], ['مدفوعة', ca.paid]],
          { label: 'توزيع مبالغ العمولات', format: (v) => moneyEl(String(Math.round(v * 100) / 100)) })))); }
    if (donutCards.length) main.appendChild(h('div', { class: 'nx-grid2 charts' }, donutCards));
    const recentPanel = (title, href, ic, tone, count, body) => h('section', { class: 'card raw nx-recent nx-recent-' + tone },
      h('div', { class: 'card-header nx-recent-h' }, h('span', { class: 'nx-recent-ic' }, icon(ic)),
        h('h3', { class: 'card-title' }, title), h('span', { class: 'nx-recent-n' }, num(count)),
        h('span', { class: 'spacer' }), h('a', { class: 'btn sm', href }, 'عرض الكل', icon('chevron-left'))), body);
    const lists = [];
    if (o.recent_leads && o.recent_leads.length) lists.push(recentPanel('آخر العملاء المحتملين', '#/leads', 'user-search', 'leads', o.recent_leads.length,
      h('div', { class: 'nx-recent-list' }, o.recent_leads.map(l => h('a', { class: 'nx-recent-r', href: `#/leads/${l.id}` },
        h('span', { class: 'nx-recent-av', 'aria-hidden': 'true' }, initials(l.name || l.company || l.ref_code)),
        h('span', { class: 'nx-recent-main' }, h('b', null, l.name || 'غير محدد'),
          h('small', null, [l.company, l.interest].filter(Boolean).join(' · ') || l.ref_code)),
        h('span', { class: 'nx-recent-meta' }, statusBadge(l.status),
          h('small', null, fmtDate(l.created_at))),
        icon('chevron-left', 'nx-recent-go'))))));
    lists.push(recentPanel('آخر الطلبات', '#/orders', 'inbox', 'pages', (d.recent_orders || []).length,
      (d.recent_orders || []).length
        ? h('div', { class: 'nx-recent-list' }, d.recent_orders.slice(0, 8).map(ord => h('a', { class: 'nx-recent-r', href: `#/orders/${ord.id}` },
            h('span', { class: 'nx-recent-av nx-recent-tile', 'aria-hidden': 'true' }, icon('shopping-cart')),
            h('span', { class: 'nx-recent-main' }, h('b', null, ord.customer_name || 'عميل'),
              h('small', { class: 'mono', dir: 'ltr' }, ord.ref_code || '')),
            h('span', { class: 'nx-recent-meta' }, statusBadge(ord.fulfillment_status),
              h('small', null, moneyEl(ord.total, ord.currency), ' · ', fmtDate(ord.created_at))),
            icon('chevron-left', 'nx-recent-go'))))
        : h('div', { class: 'nx-recent-empty' }, emptyState('inbox', 'لا طلبات بعد', 'شارك رابط صفحتك مع عملائك لتصلك أول طلباتهم.'))));
    if (lists.length) main.appendChild(h('div', { class: 'nx-grid2 nx-recent-grid' }, lists));
    if (o.recent_activity && o.recent_activity.length) main.appendChild(h('div', { class: 'card raw' },
      h('div', { class: 'card-header' }, h('h3', { class: 'card-title' }, 'آخر النشاطات'),
        h('span', { class: 'spacer' }), h('a', { class: 'btn sm', href: '#/audit' }, 'عرض الكل', icon('chevron-left'))),
      dataTable(['الفاعل', 'الإجراء', 'الوقت'], o.recent_activity.map(a => h('tr', null,
        td('الفاعل', a.actor || '—'), td('الإجراء', a.action || '—'), td('الوقت', fmtDate(a.at)))))));
  }
  async function viewAnalytics() {
    await section('analytics', 'التحليلات',
      'زيارات صفحتك ومصادرها وأجهزتها ومبيعاتك وقمع التحويل — بنطاقات زمنية كلوحة الإدارة.',
      null, async (main) => {
      let days = 30; let tab = 'overview';
      const wrap = h('div');
      const draw = async () => {
        clear(wrap);
        const [d, r] = await Promise.all([
          api('GET', '/api/app/analytics'),
          api('GET', `/api/app/analytics/range?days=${days}`).catch(() => ({})),
        ]);
        const st = d.stats || {};
        const series = r.series || d.series || [];
        const f = r.funnel || d.funnel || {};
        const funnelMax = Math.max(1, f.visits || 0);
        const funnelRow = (label, v, href) => h('a', { class: 'funnel-row', href },
          h('span', { class: 'funnel-label' }, label),
          h('span', { class: 'funnel-track' },
            h('i', { style: `width:${Math.max(2, Math.round((v / funnelMax) * 100))}%` })),
          h('b', null, num(v)));
        const listCard = (title, rows) => h('div', { class: 'card' }, h('h3', null, title),
          rows && rows.length ? h('ul', { class: 'plain-list' }, rows.map(x => h('li', { class: 'row' },
            h('span', { class: 'grow' }, x.name), h('b', null, num(x.n)))))
            : h('p', { class: 'muted' }, 'لا بيانات بعد في هذه الفترة.'));
        wrap.appendChild(toolbar(tabsRow(
          [[7, '7 أيام'], [14, '14 يومًا'], [30, '30 يومًا'], [90, '90 يومًا']],
          days, (k) => { days = k; draw(); }),
          h('a', { class: 'btn', href: '#/landing-performance' }, 'أداء الصفحات')));
        wrap.appendChild(tabsRow([['overview', 'نظرة عامة'], ['pages', 'الصفحات'],
          ['sources', 'المصادر'], ['visits', 'الزيارات'], ['audience', 'الجمهور'],
          ['conversion', 'التحويل']], tab, (k) => { tab = k; draw(); }));
        wrap.appendChild(h('div', { class: 'grid4' },
          kpiCard('eye', 'الزيارات', num(st.visits_30d), `زوار فريدون: ${num(st.visitors_30d)}`),
          kpiCard('inbox', 'الطلبات', num(st.orders_30d), `بانتظار الدفع: ${num(st.orders_awaiting_payment)}`, '#/orders'),
          kpiCard('wallet', 'إيرادات الشهر', moneyEl(st.revenue_paid_month, 'SAR'),
            `الإجمالي: ${groupDigits(st.revenue_paid_total || 0)}`, '#/finance'),
          kpiCard('message-2', 'الاستفسارات', num(st.inquiries_30d),
            `حجوزات قادمة: ${num(st.bookings_upcoming)}`, '#/orders')));
        wrap.appendChild(h('div', { class: 'grid2' },
          chartCard('الزيارات', `آخر ${num(days)} يومًا`, barChart(series, 'visits', 'زيارة')),
          chartCard('الطلبات', `آخر ${num(days)} يومًا`, barChart(series, 'orders', 'طلب'))));
        wrap.appendChild(h('div', { class: 'grid2' },
          chartCard('الإيرادات اليومية', `آخر ${num(days)} يومًا · ريال`, barChart(series, 'revenue', 'ريال')),
          chartCard('الاستفسارات', `آخر ${num(days)} يومًا`, barChart(series, 'inquiries', 'استفسار'))));
        wrap.appendChild(h('div', { class: 'grid2' },
          h('div', { class: 'card' }, h('h3', null, `قمع التحويل (${num(days)} يومًا)`),
            h('p', { class: 'small muted' }, 'من الزيارة إلى الدفع: أين يقف عميلك؟'),
            funnelRow('الزيارات', f.visits || 0, '#/landing-performance'),
            funnelRow('الاستفسارات', f.inquiries || 0, '#/orders'),
            funnelRow('الطلبات', f.orders || 0, '#/orders'),
            funnelRow('المدفوعة', f.paid || 0, '#/payments')),
          listCard('الأجهزة', (r.devices || []).map(x => ({ name: x.device, n: x.visits })))));
        wrap.appendChild(h('div', { class: 'grid3' },
          listCard('أهم المصادر', (r.sources || d.sources || [])
            .map(x => ({ name: x.source, n: x.visits }))),
          listCard('أهم الصفحات', (d.top_pages || []).map(x => ({ name: x.path, n: x.visits }))),
          listCard('الطلبات حسب الحالة', (d.orders_by_status || []).map(x =>
            ({ name: STATUS_AR[x.status] || x.status, n: x.n })))));
      };
      main.appendChild(wrap);
      await draw();
      return null;
    });
  }
  async function viewOrders() {
    await section(null, 'الطلبات', 'طلبات عملائك على صفحتك وحالة تنفيذ كل طلب.', null, async () => {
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
        howCard(null, [
          'الطلب يصل من صفحتك، والاستفسار من نموذج التواصل. حدّث حالة التنفيذ من نفس الصف.',
          'الطلب غير المدفوع يبقى بانتظار الدفع حتى تؤكد بوابة الدفع أو تسجل الدفعة يدويًا.']),
        h('div', { class: 'grid4' },
          kpiCard('inbox', 'طلبات آخر 30 يومًا', num(o.length),
            `جديدة: ${num(r.filter(x => x.status === 'new').length)}`),
          kpiCard('clock', 'بانتظار الدفع', num(o.filter(x => !x.paid_at).length), null, '#/payments'),
          kpiCard('truck-delivery', 'قيد التنفيذ', num(o.filter(x => x.fulfillment_status === 'in_progress').length)),
          kpiCard('check', 'مكتملة', num(o.filter(x => ['delivered', 'done'].includes(x.fulfillment_status)).length))),
        h('h2', { class: 'sec-h' }, 'الطلبات'),
        o.length ? dataTable(['المرجع', 'العميل', 'العنصر', 'الإجمالي', 'الحالة', 'الدفع', 'الوقت', 'تنفيذ الطلب'],
          o.map(x => h('tr', null,
            td('المرجع', h('a', { href: `#/orders/${x.id}`, class: 'mono' }, x.ref_code || x.id)),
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
              td('الاسم', h('a', { href: `#/orders/${x.id}` }, h('b', null, x.name || '—'))),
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
            td('الحالة', flowBadge(a.status === 'draft' ? 'planned' : a.status)),
            td('النشر', fmtDay(a.publish_at)),
            td('إجراءات', h('div', { class: 'row' },
              a.status === 'published'
                ? h('a', { class: 'btn sm', href: `${pageUrl()}/blog/${a.slug}`, target: '_blank', rel: 'noopener' }, 'عرض')
                : null,
              h('button', { class: 'btn sm', type: 'button', onclick: () => showForm(a) }, icon('pencil'), 'تحرير'),
              workflowBtns({ ...a, status: a.status === 'draft' ? 'planned' : a.status }),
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
      const byStatus = (st) => items.filter(a => a.status === st).length;
      main.appendChild(statStrip([
        ['clock', 'التشغيل القادم', items.find(a => a.status === 'scheduled') ? fmtDate(items.find(a => a.status === 'scheduled').publish_at) : 'لا شيء مجدول'],
        ['check', 'ينتظر اعتمادك', num(byStatus('draft'))],
        ['calendar', 'جاهز ومجدول', num(byStatus('scheduled'))],
        ['book', 'منشور', num(byStatus('published'))]]));
      main.appendChild(howCard(null, [
        'المسودة لا تظهر لعملائك، والمجدولة تُنشر في وقتها، والمنشورة ظاهرة في مدونة صفحتك.',
        'اكتب مقالًا بنفسك أو خطط موضوعًا في تقويم المحتوى.']));
      main.appendChild(tabsRow([['articles', 'المقالات'], ['social', 'النشر في السوشال'],
        ['guide', 'التعليمات'], ['log', 'السجل'], ['settings', 'الإعدادات']], 'articles',
        (k) => { location.hash = { social: '#/social', guide: '#/calendar',
          log: '#/audit', settings: '#/settings' }[k] || '#/blog'; }));
      main.appendChild(h('div', { class: 'row', style: 'margin-bottom:16px' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => showForm(null) },
          icon('plus'), 'مقال جديد')));
      main.appendChild(formWrap); main.appendChild(wrap); renderList();
      return null;
    });
  }
  async function viewCalendar() {
    await section('content-calendar', 'تقويم المحتوى',
      'كل محتواك المخطط والمراجَع والمجدول والمنشور — عرض شهري وأسبوعي وقائمة، نفس تقويم لوحة الإدارة.',
      null, async (main) => {
      const d = await api('GET', '/api/app/calendar');
      const items = itemsOf(d);
      let mode = 'month', cursor = new Date(), fStream = 'all', fStatus = 'all', q = '';
      const formWrap = h('div');
      const dayOf = (c) => String(c.planned_for || c.publish_at || c.created_at || '').slice(0, 10);
      const filtered = () => searchFilter(items.filter(c =>
        (fStream === 'all' || c.stream === fStream) &&
        (fStatus === 'all' || c.status === fStatus)), q, ['title', 'text', 'channel']);
      const addForm = (day) => {
        const { card } = formCard('عنصر محتوى جديد', [
          { key: 'title', label: 'العنوان', wide: true },
          { key: 'stream', label: 'النوع', type: 'select',
            options: [['blog', 'مقال مدونة'], ['social', 'منشور سوشال']] },
          { key: 'channel', label: 'القناة (للسوشال)', type: 'select',
            options: [['', '—'], ['x', 'X'], ['instagram', 'إنستغرام'], ['tiktok', 'تيك توك'],
              ['linkedin', 'لينكدإن'], ['facebook', 'فيسبوك'], ['youtube', 'يوتيوب']] },
          { key: 'scheduled_at', label: 'الموعد المخطط', type: 'datetime',
            value: day ? `${day}T09:00` : '' },
          { key: 'body_ar', label: 'النص أو الملخص', type: 'textarea', wide: true },
        ], 'إضافة للتقويم', async (v) => {
          if (!v.title) throw new Error('أدخل العنوان.');
          if (v.scheduled_at) v.scheduled_at = new Date(v.scheduled_at).toISOString();
          if (v.stream === 'social') await api('PUT', '/api/app/social/posts',
            { text: v.body_ar || v.title, channel: v.channel || 'x',
              publish_at: v.scheduled_at || undefined,
              status: v.scheduled_at ? 'scheduled' : 'planned' });
          else await api('PUT', '/api/app/blog', { title: v.title, body_ar: v.body_ar,
            status: v.scheduled_at ? 'scheduled' : 'draft',
            publish_at: v.scheduled_at || undefined,
            slug: `article-${Date.now().toString(36)}` });
          toast('أُضيف إلى تقويمك.'); route();
        }, 'يبدأ مخططًا، ثم يمر بالمراجعة والاعتماد والجدولة حتى النشر — نفس سير المحتوى في لوحة الإدارة.');
        clear(formWrap).appendChild(card); card.scrollIntoView({ behavior: 'smooth' });
      };
      const itemCard = (c) => h('div', { class: 'card' },
        h('div', { class: 'row' },
          h('span', { class: 'badge info' }, c.stream === 'social' ? 'سوشال' : 'مدونة'),
          c.channel ? h('span', { class: 'badge' }, c.channel) : null,
          flowBadge(c.status)),
        h('b', { style: 'display:block;margin-top:8px' }, c.title),
        c.text ? h('p', { class: 'small muted' }, String(c.text).slice(0, 140)) : null,
        h('small', { class: 'muted' }, fmtDate(c.publish_at || c.planned_for || c.created_at)),
        workflowBtns(c),
        h('div', { class: 'row' },
          h('a', { class: 'btn sm', href: c.stream === 'social' ? '#/social' : '#/blog' },
            'فتح في قسمه')));
      const wrap = h('div');
      const draw = () => {
        clear(wrap);
        const list = filtered();
        const search = h('input', { type: 'search', placeholder: 'ابحث في المحتوى…',
          'aria-label': 'بحث في المحتوى', value: q });
        search.addEventListener('input', () => { q = search.value; draw(); });
        const streamSel = selIn([['all', 'كل الأنواع'], ['blog', 'مدونة'], ['social', 'سوشال']], fStream);
        streamSel.addEventListener('change', () => { fStream = streamSel.value; draw(); });
        const statusSel = selIn([['all', 'كل الحالات'], ['planned', 'مخطط'],
          ['in_progress', 'قيد العمل'], ['review', 'بانتظار المراجعة'],
          ['approved', 'معتمد'], ['scheduled', 'مجدول'], ['published', 'منشور'],
          ['failed', 'فشل']], fStatus);
        statusSel.addEventListener('change', () => { fStatus = statusSel.value; draw(); });
        wrap.appendChild(toolbar(
          h('button', { class: 'btn primary', type: 'button', onclick: () => addForm(null) },
            icon('plus'), 'عنصر جديد'),
          tabsRow([['month', 'شهري'], ['week', 'أسبوعي'], ['list', 'قائمة']], mode,
            (k) => { mode = k; draw(); }),
          search, streamSel, statusSel));
        if (mode === 'list') {
          if (!list.length) {
            wrap.appendChild(emptyCard('calendar-event', 'لا محتوى مطابق',
              'غيّر الفلاتر أو أضف عنصر محتوى جديدًا.'));
            return;
          }
          const groups = new Map();
          for (const c of list) {
            const day = dayOf(c) || 'بدون موعد';
            if (!groups.has(day)) groups.set(day, []);
            groups.get(day).push(c);
          }
          for (const [day, rows] of [...groups.entries()].sort()) {
            wrap.appendChild(h('h3', { class: 'cal-day' },
              day === 'بدون موعد' ? day : fmtDay(day)));
            wrap.appendChild(h('div', { class: 'grid3' }, rows.map(itemCard)));
          }
          return;
        }
        const byDay = new Map();
        for (const c of list) {
          const day = dayOf(c);
          if (!byDay.has(day)) byDay.set(day, []);
          byDay.get(day).push(c);
        }
        const iso = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        let start, count, title;
        if (mode === 'month') {
          start = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
          start.setDate(start.getDate() - start.getDay());
          count = 42;
          title = cursor.toLocaleDateString('ar-SA-u-nu-latn', { month: 'long', year: 'numeric' });
        } else {
          start = new Date(cursor); start.setDate(start.getDate() - start.getDay());
          count = 7;
          title = `أسبوع ${fmtDay(iso(start))}`;
        }
        const step = mode === 'month'
          ? (n) => { cursor = new Date(cursor.getFullYear(), cursor.getMonth() + n, 1); draw(); }
          : (n) => { cursor = new Date(cursor); cursor.setDate(cursor.getDate() + 7 * n); draw(); };
        wrap.appendChild(toolbar(
          h('button', { class: 'btn sm', type: 'button', onclick: () => step(-1) }, 'السابق'),
          h('b', { class: 'grow' }, title),
          h('button', { class: 'btn sm', type: 'button',
            onclick: () => { cursor = new Date(); draw(); } }, 'اليوم'),
          h('button', { class: 'btn sm', type: 'button', onclick: () => step(1) }, 'التالي')));
        const grid = h('div', { class: 'cal-grid' },
          ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
            .map(x => h('div', { class: 'cal-dow' }, x)));
        const today = iso(new Date());
        for (let i = 0; i < count; i++) {
          const dt = new Date(start); dt.setDate(start.getDate() + i);
          const day = iso(dt);
          const cell = h('div', { class: 'cal-cell' +
              (mode === 'month' && dt.getMonth() !== cursor.getMonth() ? ' out' : '') +
              (day === today ? ' today' : '') },
            h('div', { class: 'row' }, h('span', { class: 'dnum grow' }, num(dt.getDate())),
              h('button', { class: 'btn sm', type: 'button', title: 'إضافة في هذا اليوم',
                'aria-label': `إضافة محتوى في ${day}`, onclick: () => addForm(day) }, '+')));
          for (const c of (byDay.get(day) || []).slice(0, 4)) {
            cell.appendChild(h('button', { class: 'cal-chip ' + c.stream, type: 'button',
              title: `${c.title} — ${FLOW_AR[c.status] || STATUS_AR[c.status] || c.status}`,
              onclick: () => {
                clear(formWrap).appendChild(itemCard(c));
                formWrap.scrollIntoView({ behavior: 'smooth' });
              } }, c.title));
          }
          const extra = (byDay.get(day) || []).length - 4;
          if (extra > 0) cell.appendChild(h('small', { class: 'muted' }, `+${num(extra)} أخرى`));
          grid.appendChild(cell);
        }
        wrap.appendChild(grid);
      };
      main.appendChild(formWrap);
      main.appendChild(wrap);
      draw();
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
      main.appendChild(statStrip([
        ['clock', 'التشغيل القادم', list.find(x => x.status === 'scheduled') ? fmtDate(list.find(x => x.status === 'scheduled').publish_at) : 'لا شيء مجدول'],
        ['check', 'ينتظر اعتمادك', num(list.filter(x => x.status === 'planned').length)],
        ['calendar', 'جاهز ومجدول', num(list.filter(x => x.status === 'scheduled').length)],
        ['device-mobile', 'منشور', num(list.filter(x => x.status === 'published').length)]]));
      main.appendChild(howCard(null, [
        'هنا تخطط منشوراتك وتجدولها وتوثّقها. النشر الفعلي على المنصات يتم من حساباتك ما لم يُربط حسابك بأداة نشر.',
        'اربط حساباتك أولًا ثم أضف منشورًا وحدد قناته وموعد نشره.']));
      main.appendChild(tabsRow([['schedule', 'الجدول'], ['guide', 'التعليمات'],
        ['log', 'السجل'], ['settings', 'الإعدادات']], 'schedule',
        (k) => { location.hash = { guide: '#/calendar', log: '#/audit',
          settings: '#/settings' }[k] || '#/social'; }));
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
      const queue = list.filter(x => ['scheduled', 'approved', 'review'].includes(x.status))
        .sort((a, b) => String(a.publish_at || '').localeCompare(String(b.publish_at || '')));
      main.appendChild(h('h2', { class: 'sec-h' }, 'قائمة النشر'));
      main.appendChild(h('p', { class: 'small muted' },
        soc.publishing_note_ar || 'المنشورات المجدولة مرتبة بموعدها؛ انشرها من حساباتك أو عبر Buffer عند اكتمال ربطه من التكاملات.'));
      main.appendChild(queue.length
        ? dataTable(['الترتيب', 'المنشور', 'القناة', 'الموعد', 'الحالة', 'سير العمل'],
          queue.map((x, i) => h('tr', null,
            td('الترتيب', num(i + 1)), td('المنشور', String(x.text || x.title).slice(0, 100)),
            td('القناة', x.channel || '—'), td('الموعد', fmtDate(x.publish_at)),
            td('الحالة', flowBadge(x.status)),
            td('سير العمل', h('div', { class: 'row' }, workflowBtns(x),
              h('button', { class: 'btn sm', type: 'button', onclick: async () => {
                try { await api('POST', `/api/app/social/posts/${x.id}/duplicate`, {});
                  toast('نُسخ المنشور مخططًا.'); route(); }
                catch (e) { toast(errText(e), true); }
              } }, 'نسخ'))))))
        : emptyCard('calendar-event', 'قائمة النشر فارغة',
            'جدول منشورًا معتمدًا وسيظهر هنا بترتيب موعده.'));
      main.appendChild(h('div', { class: 'row' },
        h('a', { class: 'btn', href: '#/integrations' }, 'ربط Buffer وقنواته'),
        h('a', { class: 'btn', href: '#/verification' }, 'مركز التحقق والرصد')));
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
      const mediaWrap = h('div');
      let mq = '', mkind = 'all';
      const drawMedia = () => {
        clear(mediaWrap);
        const rows = searchFilter(items.filter(m => mkind === 'all' || m.kind === mkind),
          mq, ['alt_ar', 'alt_en', 'url', 'kind']);
        mediaWrap.appendChild(rows.length
          ? h('div', { class: 'media-grid' }, rows.map(m => h('div', { class: 'card media-card' },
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
              } }, 'حذف'),
              h('button', { class: 'btn sm', type: 'button', onclick: async () => {
                const alt = prompt('الوصف البديل للصورة', m.alt_ar || '');
                if (alt == null) return;
                try { await api('PUT', `/api/app/media/${m.id}`, { alt_ar: alt });
                  toast('حُفظ الوصف.'); route(); }
                catch (e) { toast(errText(e), true); }
              } }, 'تحرير الوصف')))))
          : emptyCard('photo', 'لا ملفات مطابقة', 'غيّر البحث أو النوع، أو أضف ملفًا جديدًا.'));
      };
      const mSearch = h('input', { type: 'search', placeholder: 'ابحث في مكتبتك…',
        'aria-label': 'بحث في المكتبة' });
      mSearch.addEventListener('input', () => { mq = mSearch.value; drawMedia(); });
      const mKind = selIn([['all', 'كل الأنواع'], ['image', 'صور'], ['video', 'مقاطع'],
        ['document', 'ملفات']], 'all');
      mKind.addEventListener('change', () => { mkind = mKind.value; drawMedia(); });
      main.appendChild(toolbar(mSearch, mKind));
      main.appendChild(mediaWrap);
      drawMedia();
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
    await section('affiliate', 'المسوقون',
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
            td('المسوق', h('a', { href: `#/affiliates/${p.id}` }, h('b', null, p.display_name))),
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
    await section('tracking', 'روابط التتبع والروابط المختصرة',
      'روابط قصيرة لحملاتك تقيس النقرات. الرابط يقود إلى صفحة في موقعك.', null, async (main) => {
      const items = itemsOf(await api('GET', '/api/app/links'));
      const formWrap = h('div');
      const linkForm = (l) => {
        const { card } = formCard(l && l.id ? `تحرير رابط: ${l.name}` : 'رابط تتبع جديد', [
          { key: 'name', label: 'اسم الرابط', value: l && l.name, wide: true },
          { key: 'destination', label: 'الوجهة داخل صفحتك', value: l && l.destination, ltr: true, wide: true,
            hint: 'مثال: /services أو /blog' },
          { key: 'channel', label: 'القناة', value: l && l.channel,
            hint: 'مثال: instagram أو google أو whatsapp' },
          { key: 'utm_source', label: 'utm_source', value: l && l.params && l.params.utm_source, ltr: true },
          { key: 'utm_medium', label: 'utm_medium', value: l && l.params && l.params.utm_medium, ltr: true },
          { key: 'utm_campaign', label: 'utm_campaign', value: l && l.params && l.params.utm_campaign, ltr: true },
          { key: 'utm_content', label: 'utm_content', value: l && l.params && l.params.utm_content, ltr: true },
          { key: 'utm_term', label: 'utm_term', value: l && l.params && l.params.utm_term, ltr: true },
          { key: 'expires_at', label: 'ينتهي في', type: 'date',
            value: l && l.expires_at ? String(l.expires_at).slice(0, 10) : '' },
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
            td('الرابط', h('a', { href: `#/links/${l.id}` }, h('b', null, l.name))),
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
    await section('campaigns', 'الحملات',
      'حملاتك بأهدافها وتكلفتها وحالتها، لتقارن عائدها بإيراداتك.', null, async (main) => {
      const items = itemsOf(await api('GET', '/api/app/campaigns'));
      const formWrap = h('div');
      const campForm = (c) => {
        const { card } = formCard(c && c.id ? `تحرير حملة: ${c.name}` : 'حملة جديدة', [
          { key: 'name', label: 'اسم الحملة', value: c && c.name, wide: true },
          { key: 'slug', label: 'الرابط المختصر (إنجليزي)', value: c && c.slug, ltr: true },
          { key: 'status', label: 'الحالة', type: 'select', value: (c && c.status) || 'draft',
            options: [['draft', 'مسودة'], ['active', 'جارية'], ['paused', 'متوقفة'], ['ended', 'منتهية']] },
          { key: 'objective', label: 'الهدف', value: c && c.objective, wide: true },
          { key: 'channel', label: 'القناة', value: c && c.channel },
          { key: 'starts_at', label: 'تبدأ في', type: 'date',
            value: c && c.starts_at ? String(c.starts_at).slice(0, 10) : '' },
          { key: 'ends_at', label: 'تنتهي في', type: 'date',
            value: c && c.ends_at ? String(c.ends_at).slice(0, 10) : '' },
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
        ? dataTable(['الحملة', 'الهدف', 'القناة', 'الفترة', 'التكلفة', 'الحالة', 'إجراءات'],
          items.map(c => h('tr', null,
            td('الحملة', h('a', { href: `#/campaigns/${c.id}` }, h('b', null, c.name)),
              h('div', { class: 'small muted mono', dir: 'ltr' }, c.slug)),
            td('الهدف', c.objective || '—'),
            td('القناة', c.channel || '—'),
            td('الفترة', c.starts_at ? `${fmtDay(c.starts_at)} – ${c.ends_at ? fmtDay(c.ends_at) : '…'}` : '—'),
            td('التكلفة', moneyEl(c.cost_amount, 'SAR')), td('الحالة', statusBadge(c.status)),
            td('إجراءات', h('button', { class: 'btn sm', type: 'button',
              onclick: () => campForm(c) }, 'تحرير')))))
        : emptyCard('speakerphone', 'لا حملات بعد', 'وثّق أول حملة لتقارن تكلفتها بما تجلبه.'));
      return null;
    });
  }

  function verifyResultCard(data) {
    const rows = [];
    const walk = (v, key, depth) => {
      if (rows.length > 60 || depth > 3) return;
      if (v == null || typeof v !== 'object') {
        if (key) rows.push([key, String(v)]); return;
      }
      if (Array.isArray(v)) { v.slice(0, 12).forEach((x, i) => walk(x, `${key || 'عنصر'} ${i + 1}`, depth + 1)); return; }
      for (const [k, x] of Object.entries(v)) walk(x, k, depth + 1);
    };
    walk(data, '', 0);
    const imgs = rows.filter(([, v]) => /^https?:\/\/\S+\.(png|jpe?g|webp|gif)(\?|$)/i.test(v));
    return h('div', { class: 'card' }, h('h3', null, 'نتيجة الفحص'),
      imgs.length ? h('div', { class: 'grid3' }, imgs.slice(0, 6).map(([, v]) =>
        h('img', { src: v, alt: 'صورة من نتيجة الفحص', loading: 'lazy',
          style: 'max-width:100%;border-radius:12px' }))) : null,
      rows.length ? h('div', null, rows.map(([k, v]) => kv(k, /^https?:\/\//.test(v)
        ? h('a', { href: v, target: '_blank', rel: 'noopener', dir: 'ltr' }, v) : v)))
        : h('p', { class: 'muted' }, 'لا بيانات في النتيجة.'),
      h('details', null, h('summary', null, 'النتيجة الخام (للمطورين)'),
        h('pre', { class: 'code-block', dir: 'ltr' },
          JSON.stringify(data, null, 2).slice(0, 6000))));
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
      const fieldsWrap = h('div');
      const fieldEls = {};
      const paintHint = () => {
        const c = catalog[Number(toolSel.value)];
        hint.textContent = c
          ? (c.instructions_ar || c.description || 'أدخل مدخلات الأداة بصيغة JSON كما في تعليماتها.')
          : 'لا أدوات متاحة الآن.';
        clear(fieldsWrap); for (const k of Object.keys(fieldEls)) delete fieldEls[k];
        if (c && c.input_schema) {
          const ex = c.input_schema.example || c.input_schema.example_input;
          if (ex) inputIn.value = JSON.stringify(ex, null, 2);
          const props = (c.input_schema.properties) || {};
          for (const [key, spec] of Object.entries(props)) {
            const el = spec && spec.type === 'number' ? numIn(ex && ex[key])
              : spec && Array.isArray(spec.enum) ? selIn(spec.enum.map(v => [v, v]), ex && ex[key])
              : textIn(ex && ex[key] != null ? String(ex[key]) : '', key, true);
            fieldEls[key] = el;
            fieldsWrap.appendChild(fld((spec && (spec.title || spec.description)) || key, el));
          }
        }
      };
      toolSel.addEventListener('change', paintHint);
      paintHint();
      const runBtn = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        clear(out); clear(resultWrap);
        const c = catalog[Number(toolSel.value)];
        if (!c) { out.appendChild(errBox(new Error('اختر أداة فحص أولًا.'))); return; }
        let input;
        if (Object.keys(fieldEls).length) {
          input = {};
          for (const [k, el] of Object.entries(fieldEls)) if (el.value !== '') input[k] = el.value;
        } else {
          try { input = JSON.parse(inputIn.value || '{}'); }
          catch (_) { out.appendChild(errBox(new Error('المدخلات ليست JSON صالحًا.'))); return; }
        }
        runBtn.disabled = true;
        try {
          const r = await api('POST', '/api/app/verification/run',
            { provider: c.provider, endpoint: c.endpoint, input });
          toast('اكتمل الفحص.');
          resultWrap.appendChild(verifyResultCard(r.result || r));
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
        fld('أداة الفحص', toolSel), hint, fieldsWrap,
        h('details', null, h('summary', null, 'مدخلات متقدمة (JSON)'),
          fld('مدخلات الفحص (JSON)', inputIn)), runBtn,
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
                resultWrap.appendChild(verifyResultCard(dd.result || dd));
                resultWrap.scrollIntoView({ behavior: 'smooth' });
              } catch (e) { toast(errText(e), true); }
            } }, 'عرض') : null))))
        : emptyCard('shield-check', 'لا فحوص بعد', 'شغّل أول فحص وستُحفظ نتيجته هنا.'));
      return null;
    });
  }

  // ---------- parity pages: same pages/workflows as the admin panel ----------
  const FLOW_AR = { in_progress: 'قيد العمل', review: 'بانتظار المراجعة',
    changes: 'يحتاج تعديلًا', approved: 'معتمد', sending: 'جارٍ الإرسال',
    failed: 'فشل', queued: 'في الانتظار', claimed: 'قيد التنفيذ',
    done: 'منجز', skipped: 'تخطّي', missed: 'فات موعده', fired: 'بدأ' };
  const flowBadge = (s) => h('span', { class: 'badge ' +
    (['approved', 'done', 'published'].includes(s) ? 'ok'
      : ['failed', 'changes', 'missed'].includes(s) ? 'bad'
      : ['review', 'scheduled', 'queued', 'claimed', 'in_progress'].includes(s) ? 'warn' : '') },
    FLOW_AR[s] || STATUS_AR[s] || s || '—');
  async function contentTransition(item, action, extra) {
    try {
      await api('POST', `/api/app/content/${item.id}/transition`, { action, ...(extra || {}) });
      toast('حُدثت حالة المحتوى.'); route();
    } catch (e) { toast(errText(e), true); }
  }
  function workflowBtns(item) {
    const btn = (label, action, cls) => h('button',
      { class: 'btn sm ' + (cls || ''), type: 'button',
        onclick: () => contentTransition(item, action) }, label);
    const out = [];
    if (['planned', 'changes'].includes(item.status)) out.push(btn('بدء العمل', 'start'));
    if (['planned', 'in_progress', 'changes'].includes(item.status)) out.push(btn('إرسال للمراجعة', 'submit'));
    if (item.status === 'review') { out.push(btn('اعتماد', 'approve', 'primary')); out.push(btn('إرجاع للتعديل', 'return')); }
    if (item.status === 'approved') out.push(btn('نشر الآن', 'publish', 'primary'));
    if (item.status === 'scheduled') out.push(btn('نشر الآن', 'publish', 'primary'));
    if (item.status === 'failed') out.push(btn('إعادة جدولة', 'retry'));
    if (!['published', 'cancelled'].includes(item.status)) out.push(btn('إلغاء', 'cancel', 'danger'));
    return h('div', { class: 'row' }, out);
  }

  async function viewCommands() {
    await section('commands', 'الأوامر',
      'اطلب عملًا من مساعدك المرتبط بلوحتك، وتابع حالته وتقريره — نفس سير أوامر لوحة الإدارة.',
      null, async (main) => {
      const d = await api('GET', '/api/app/commands');
      const items = itemsOf(d);
      const form = formCard('أمر جديد', [
        { key: 'kind', label: 'نوع العمل', type: 'select',
          options: [['free', 'طلب حر'], ['content', 'محتوى'], ['blog', 'مقال مدونة'],
            ['social', 'منشور سوشال'], ['report', 'تقرير']] },
        { key: 'text', label: 'ماذا تريد أن ينفذ مساعدك؟', type: 'textarea', wide: true },
        { key: 'publish_at', label: 'موعد النشر إن وجد', type: 'datetime' },
      ], 'إرسال الأمر', async (v) => {
        if (!v.text) throw new Error('اكتب نص الأمر.');
        if (v.publish_at) v.publish_at = new Date(v.publish_at).toISOString();
        await api('POST', '/api/app/commands', v);
        toast('أُرسل الأمر وينتظر التنفيذ.'); route();
      }, d.note_ar);
      main.appendChild(form.card);
      main.appendChild(h('h2', { class: 'sec-h' }, 'أوامري'));
      main.appendChild(items.length
        ? dataTable(['الأمر', 'النوع', 'الحالة', 'الوقت', 'التقرير', 'إجراءات'],
          items.map(c => h('tr', null,
            td('الأمر', h('b', null, String((c.request || {}).text || '—').slice(0, 120))),
            td('النوع', (c.request || {}).kind || '—'),
            td('الحالة', flowBadge(c.status)),
            td('الوقت', fmtDate(c.created_at)),
            td('التقرير', c.report ? String(c.report).slice(0, 160)
              : (c.error ? h('span', { class: 'badge bad' }, String(c.error).slice(0, 80)) : '—')),
            td('إجراءات', ['queued', 'fired'].includes(c.status)
              ? h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
                  try { await api('POST', `/api/app/commands/${c.id}/cancel`, {});
                    toast('أُلغي الأمر.'); route(); }
                  catch (e) { toast(errText(e), true); }
                } }, 'إلغاء') : null))))
        : emptyCard('bolt', 'لا أوامر بعد', 'أرسل أول أمر لمساعدك وستتابع تنفيذه هنا.'));
      return null;
    });
  }

  async function viewNotifications() {
    await section(null, 'الإشعارات', 'ما يحتاج انتباهك في منشأتك، وإشعارات لوحتك.',
      h('button', { class: 'btn', type: 'button', onclick: async () => {
        try { await api('POST', '/api/app/notifications/read-all', {}); route(); }
        catch (e) { toast(errText(e), true); }
      } }, 'تعليم الكل كمقروء'), async (main) => {
      const d = await api('GET', '/api/app/notifications');
      const a = d.attention || {};
      const att = [
        ['استفسارات جديدة', a.new_inquiries, '#/orders', 'message-2'],
        ['طلبات بانتظار الدفع', a.awaiting_payment, '#/orders', 'wallet'],
        ['حجوزات خلال 48 ساعة', a.bookings_soon, '#/bookings', 'calendar'],
        ['عملاء محتملون جدد', a.new_leads, '#/leads', 'user-search'],
        ['إحالات بانتظار الاعتماد', a.pending_referrals, '#/referrals', 'users-group'],
      ];
      main.appendChild(h('div', { class: 'attention-grid' },
        att.map(([label, n, href, ic]) => kpiCard(ic, label, num(n), null, href))));
      const items = itemsOf(d);
      main.appendChild(items.length
        ? h('div', null, items.map(n => h('div', { class: 'card' },
            h('div', { class: 'row' }, h('b', { class: 'grow' }, n.title),
              n.read_at ? statusBadge('closed') : h('span', { class: 'badge warn' }, 'جديد'),
              h('small', { class: 'muted' }, fmtDate(n.created_at))),
            n.body ? h('p', { class: 'small muted' }, n.body) : null,
            h('div', { class: 'row' },
              n.link ? h('a', { class: 'btn sm primary', href: n.link }, 'فتح') : null,
              n.read_at ? null : h('button', { class: 'btn sm', type: 'button', onclick: async () => {
                try { await api('POST', `/api/app/notifications/${n.id}/read`, {}); route(); }
                catch (e) { toast(errText(e), true); }
              } }, 'تعليم كمقروء')))))
        : emptyCard('bell', 'لا إشعارات بعد', 'إشعارات منشأتك تظهر هنا فور حدوثها.'));
      return null;
    });
  }

  async function viewEmails() {
    await section('emails', 'المراسلات',
      'راسل عميلًا واحدًا أو شريحة أو كل عملائك، وتابع حالة كل رسالة وحملة.',
      null, async (main) => {
      let days = 30; let tab = 'overview';
      const wrap = h('div');
      const draw = async () => {
        clear(wrap);
        const d = await api('GET', `/api/app/emails?days=${days}`);
        const o = d.overview || {};
        if (d.note_ar) wrap.appendChild(h('div', { class: 'alert warn' }, d.note_ar));
        wrap.appendChild(toolbar(
          tabsRow([[7, '7 أيام'], [30, '30 يومًا'], [90, '90 يومًا']], days,
            (k) => { days = k; draw(); })));
        wrap.appendChild(h('div', { class: 'grid4' },
          kpiCard('mail', 'كل الرسائل', num(o.total), `خلال ${num(days)} يومًا`),
          kpiCard('check', 'أُرسلت', num(o.sent), null),
          kpiCard('x', 'فشلت', num(o.failed), null),
          kpiCard('history', 'تخطّيت', num(o.skipped), 'الإرسال غير مهيأ بعد')));
        const formWrap = h('div');
        const compose = () => {
          const { card } = formCard('رسالة جديدة', [
            { key: 'kind', label: 'الجمهور', type: 'select',
              options: [['single', 'عميل واحد من عملائك'],
                ['segment', 'شريحة حسب حالة العميل المحتمل'],
                ['all', 'كل عملائك وعملائك المحتملين']] },
            { key: 'to_addr', label: 'بريد العميل (لرسالة فردية)', ltr: true },
            { key: 'segment_status', label: 'حالة الشريحة', type: 'select',
              options: [['new', 'جديد'], ['contacted', 'تم التواصل'],
                ['qualified', 'مؤهل'], ['converted', 'تحوّل لعميل']] },
            { key: 'subject', label: 'العنوان', wide: true },
            { key: 'body_text', label: 'نص الرسالة', type: 'textarea', wide: true },
          ], 'إرسال', async (v) => {
            if (!v.subject || !v.body_text) throw new Error('أدخل العنوان ونص الرسالة.');
            const r = await api('POST', '/api/app/emails', v);
            toast(`أُرسلت إلى ${num(r.sent)} من ${num(r.recipients)}.`); route();
          }, 'المستلمون دائمًا من عملائك وعملائك المحتملين المسجلين عندك فقط.');
          clear(formWrap).appendChild(card);
        };
        wrap.appendChild(toolbar(h('button', { class: 'btn primary', type: 'button',
          onclick: compose }, icon('plus'), 'رسالة جديدة')));
        wrap.appendChild(formWrap);
        wrap.appendChild(h('h2', { class: 'sec-h' }, 'الحملات'));
        wrap.appendChild((d.campaigns || []).length
          ? dataTable(['الحملة', 'العنوان', 'الجمهور', 'المستلمون', 'الحالة', 'الوقت'],
            d.campaigns.map(c => h('tr', null,
              td('الحملة', h('b', null, c.name)), td('العنوان', c.subject),
              td('الجمهور', { single: 'فردية', segment: 'شريحة', all: 'الكل' }[c.kind] || c.kind),
              td('المستلمون', num(c.recipients)), td('الحالة', statusBadge(c.status)),
              td('الوقت', fmtDate(c.created_at)))))
          : emptyCard('mail', 'لا حملات بعد', 'أول رسالة ترسلها تظهر حملتها هنا.'));
        wrap.appendChild(h('h2', { class: 'sec-h' }, 'الرسائل'));
        wrap.appendChild((d.items || []).length
          ? dataTable(['إلى', 'العنوان', 'الحالة', 'آخر حدث', 'الوقت'],
            d.items.map(m => h('tr', null,
              td('إلى', h('span', { dir: 'ltr' }, m.to_addr),
                m.to_name ? h('div', { class: 'small muted' }, m.to_name) : null),
              td('العنوان', m.subject), td('الحالة', statusBadge(m.status)),
              td('آخر حدث', m.last_event || '—'), td('الوقت', fmtDate(m.created_at)))))
          : emptyCard('mail', 'لا رسائل بعد', 'رسائلك لعملائك تظهر هنا بحالتها.'));
      };
      main.appendChild(wrap);
      await draw();
      return null;
    });
  }

  async function viewForms() {
    await section('forms', 'النماذج',
      'نماذجك المخصصة بحقولك، وردود كل نموذج محفوظة عندك.',
      null, async (main) => {
      const d = await api('GET', '/api/app/forms');
      const items = itemsOf(d);
      const formWrap = h('div');
      const showForm = (f) => {
        const fieldsText = f ? (f.fields || []).map(x =>
          `${x.label} | ${x.type}${x.required ? ' | مطلوب' : ''}`).join('\n') : '';
        const { card } = formCard(f ? `تحرير: ${f.name}` : 'نموذج جديد', [
          { key: 'name', label: 'اسم النموذج', value: f && f.name, wide: true },
          { key: 'key', label: 'المفتاح الإنجليزي', value: f && f.key, ltr: true,
            hint: 'حروف إنجليزية صغيرة وشرطات.' },
          { key: 'fields_text', label: 'الحقول (سطر لكل حقل: الاسم | النوع | مطلوب)',
            type: 'textarea', wide: true, value: fieldsText,
            hint: 'الأنواع: text, email, phone, textarea, select, number. مثال: الاسم | text | مطلوب' },
          { key: 'submit_label', label: 'نص زر الإرسال', value: f && f.settings && f.settings.submit_label },
          { key: 'success_message', label: 'رسالة النجاح', value: f && f.settings && f.settings.success_message, wide: true },
          { key: 'status', label: 'الحالة', type: 'select', value: (f && f.status) || 'active',
            options: [['active', 'نشط'], ['archived', 'مؤرشف']] },
        ], 'حفظ النموذج', async (v) => {
          const fields = String(v.fields_text || '').split('\n').map((line, i) => {
            const [label, type, req] = line.split('|').map(x => (x || '').trim());
            return { key: `f${i + 1}`, label, type: type || 'text',
              required: /مطلوب|required/.test(req || '') };
          }).filter(x => x.label);
          if (!v.name || !fields.length) throw new Error('أدخل الاسم وحقلًا واحدًا على الأقل.');
          await api('PUT', '/api/app/forms', { id: f && f.id, name: v.name, key: v.key,
            fields, submit_label: v.submit_label, success_message: v.success_message,
            status: v.status });
          toast('حُفظ النموذج.'); route();
        });
        clear(formWrap).appendChild(card); card.scrollIntoView({ behavior: 'smooth' });
      };
      main.appendChild(toolbar(h('button', { class: 'btn primary', type: 'button',
        onclick: () => showForm(null) }, icon('plus'), 'نموذج جديد')));
      main.appendChild(formWrap);
      if (d.inquiry_form) {
        main.appendChild(h('div', { class: 'card' },
          h('div', { class: 'row' }, icon('forms'),
            h('b', { class: 'grow' }, d.inquiry_form.name),
            h('span', { class: 'badge ok' }, `${num(d.inquiry_form.submissions)} رد`)),
          h('p', { class: 'small muted' }, d.inquiry_form.note_ar),
          h('a', { class: 'btn sm', href: '#/orders' }, 'عرض الاستفسارات')));
      }
      main.appendChild(items.length
        ? dataTable(['النموذج', 'الحقول', 'الردود', 'الحالة', 'إجراءات'],
          items.map(f => h('tr', null,
            td('النموذج', h('b', null, f.name),
              h('div', { class: 'mono small muted', dir: 'ltr' }, f.key)),
            td('الحقول', num((f.fields || []).length)),
            td('الردود', num(f.submissions)),
            td('الحالة', statusBadge(f.status)),
            td('إجراءات', h('div', { class: 'row' },
              h('a', { class: 'btn sm', href: `#/forms/${f.id}` }, 'الردود'),
              h('button', { class: 'btn sm', type: 'button', onclick: () => showForm(f) }, 'تحرير'),
              h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
                if (!confirm(`أرشفة نموذج «${f.name}»؟`)) return;
                try { await api('POST', `/api/app/forms/${f.id}/archive`, {});
                  toast('أُرشف النموذج.'); route(); }
                catch (e) { toast(errText(e), true); }
              } }, 'أرشفة'))))))
        : emptyCard('forms', 'لا نماذج مخصصة بعد', 'أنشئ نموذجًا بحقولك لطلبات خاصة بنشاطك.'));
      return null;
    });
  }

  async function viewFormSubmissions(id) {
    await section('forms', 'ردود النموذج', null,
      h('a', { class: 'btn', href: '#/forms' }, 'عودة إلى النماذج'), async (main) => {
      const d = await api('GET', `/api/app/forms/${id}/submissions`);
      main.appendChild(h('h2', { class: 'sec-h' }, d.form.name));
      main.appendChild(itemsOf(d).length
        ? dataTable(['المرجع', 'البيانات', 'الحالة', 'الوقت'],
          itemsOf(d).map(s => h('tr', null,
            td('المرجع', h('span', { class: 'mono' }, s.ref_code || s.id)),
            td('البيانات', Object.entries(s.data || {})
              .map(([k, v]) => `${k}: ${v}`).join(' · ').slice(0, 240)),
            td('الحالة', statusBadge(s.status)),
            td('الوقت', fmtDate(s.created_at)))))
        : emptyCard('forms', 'لا ردود بعد', 'ردود هذا النموذج تظهر هنا فور وصولها.'));
      return null;
    });
  }

  const referralTable = (items, withActions) => dataTable(
    ['المسوق', 'الطلب', 'قيمة الطلب', 'العمولة', 'الحالة', 'الوقت', withActions ? 'إجراءات' : ''].filter(Boolean),
    items.map(r => h('tr', null,
      td('المسوق', h('a', { href: `#/affiliates/${r.profile_id}` }, h('b', null, r.partner_name || '—')),
        r.code ? h('div', { class: 'mono small muted', dir: 'ltr' }, r.code) : null),
      td('الطلب', h('span', { class: 'mono' }, r.ref_code || '—')),
      td('قيمة الطلب', moneyEl(r.order_total, 'SAR')),
      td('العمولة', h('a', { href: `#/commissions/${r.id}` }, moneyEl(r.commission_amount, 'SAR')),
        h('div', { class: 'small muted' }, `${num(r.commission_rate)}%`)),
      td('الحالة', statusBadge(r.status)),
      td('الوقت', fmtDate(r.created_at)),
      withActions ? td('إجراءات', h('div', { class: 'row' },
        r.status === 'pending' ? h('button', { class: 'btn sm primary', type: 'button',
          onclick: () => referralStatus(r, 'approved') }, 'اعتماد') : null,
        r.status === 'pending' ? h('button', { class: 'btn sm danger', type: 'button',
          onclick: () => referralStatus(r, 'rejected') }, 'رفض') : null,
        r.status === 'approved' ? h('button', { class: 'btn sm primary', type: 'button',
          onclick: () => referralStatus(r, 'paid') }, 'تعليم كمدفوعة') : null)) : null)));
  async function referralStatus(r, status) {
    try {
      await api('PUT', `/api/app/affiliates/referrals/${r.id}/status`, { status });
      toast('حُدثت حالة الإحالة.'); route();
    } catch (e) { toast(errText(e), true); }
  }

  async function viewReferrals() {
    await section('affiliate', 'الإحالات',
      'كل طلب جاء عن طريق مسوق: بانتظار الاعتماد، ثم معتمد، ثم مدفوع — نفس سير لوحة الإدارة.',
      null, async (main) => {
      const d = await api('GET', '/api/app/referrals');
      const items = itemsOf(d);
      let tab = 'all';
      const wrap = h('div');
      const draw = () => {
        clear(wrap);
        wrap.appendChild(tabsRow([['all', 'الكل'], ['pending', 'بانتظار الاعتماد'],
          ['approved', 'معتمدة'], ['paid', 'مدفوعة'], ['rejected', 'مرفوضة']], tab,
          (k) => { tab = k; draw(); }));
        const rows = tab === 'all' ? items : items.filter(r => r.status === tab);
        wrap.appendChild(rows.length ? referralTable(rows, true)
          : emptyCard('arrows-split-2', 'لا إحالات هنا', 'إحالات مسوقيك تظهر هنا فور شراء عميل برابطهم.'));
      };
      main.appendChild(wrap); draw();
      return null;
    });
  }

  async function viewAffiliateProgram() {
    await section('affiliate', 'برنامج التسويق بالعمولة',
      'قواعد برنامجك: نسبة العمولة ومدة الإسناد وحد الصرف وشروطك للمسوقين.',
      null, async (main) => {
      const d = await api('GET', '/api/app/affiliate-program');
      const p = d.program || {}, st = d.stats || {};
      main.appendChild(h('div', { class: 'grid4' },
        kpiCard('users-group', 'المسوقون', num(st.partners), `نشطون: ${num(st.active)}`, '#/affiliates'),
        kpiCard('arrows-split-2', 'الإحالات', num(st.referrals), null, '#/referrals'),
        kpiCard('coins', 'عمولات مستحقة', moneyEl(st.due, 'SAR'), null, '#/commissions'),
        kpiCard('cash', 'عمولات مدفوعة', moneyEl(st.paid, 'SAR'), null, '#/payouts')));
      const form = formCard('قواعد البرنامج', [
        { key: 'enabled', label: 'البرنامج مفعّل', type: 'checkbox', value: p.enabled },
        { key: 'commission_rate', label: 'نسبة العمولة %', type: 'number', value: p.commission_rate },
        { key: 'cookie_days', label: 'مدة الإسناد (يوم)', type: 'number', value: p.cookie_days },
        { key: 'min_payout', label: 'الحد الأدنى للصرف (ريال)', type: 'number', value: p.min_payout },
        { key: 'terms_ar', label: 'شروط البرنامج بالعربية', type: 'textarea', wide: true, value: p.terms_ar },
        { key: 'terms_en', label: 'الشروط بالإنجليزية', type: 'textarea', wide: true, ltr: true, value: p.terms_en },
      ], 'حفظ القواعد', async (v) => {
        await api('PUT', '/api/app/affiliate-program', v);
        toast('حُفظت قواعد برنامجك.'); route();
      }, 'العمولة تُحتسب فقط على طلب مدفوع فعلًا، وتظهر إحالته بانتظار اعتمادك قبل الصرف.');
      main.appendChild(form.card);
      return null;
    });
  }

  async function viewInvoices() {
    await section('finance', 'الفواتير والقيود',
      'فواتير طلباتك وفواتيرك اليدوية، وحالة كل فاتورة ودفعاتها.',
      null, async (main) => {
      const d = await api('GET', '/api/app/finance/invoices');
      let tab = 'invoices'; let chip = 'all'; let q = '';
      const wrap = h('div');
      const formWrap = h('div');
      const draw = () => {
        clear(wrap);
        wrap.appendChild(tabsRow([['invoices', 'الفواتير'], ['ledger', 'القيود المحاسبية']],
          tab, (k) => { tab = k; draw(); }));
        if (tab === 'ledger') {
          const rows = d.ledger || [];
          wrap.appendChild(rows.length
            ? dataTable(['القيد', 'الفاتورة', 'مدين', 'دائن', 'الطريقة', 'الحالة', 'الوقت'],
              rows.map(x => h('tr', null,
                td('القيد', h('span', { class: 'mono' }, x.ref)),
                td('الفاتورة', h('span', { class: 'mono' }, x.invoice_ref || '—')),
                td('مدين', moneyEl(x.amount, 'SAR')), td('دائن', moneyEl(x.amount, 'SAR')),
                td('الطريقة', x.method || '—'), td('الحالة', statusBadge(x.status)),
                td('الوقت', fmtDate(x.paid_at || x.created_at)))))
            : emptyCard('receipt', 'لا قيود بعد', 'كل دفعة تسجلها على فاتورة تظهر قيدها هنا.'));
        } else {
          const all = [...(d.order_invoices || []).map(i => ({ ...i, kind: 'order',
              status: i.paid_at ? 'paid' : 'issued', refLabel: i.invoice_ref || i.ref_code })),
            ...(d.manual_invoices || []).map(i => ({ ...i, kind: 'manual', refLabel: i.number || i.ref }))];
          wrap.appendChild(filterChips([['all', 'الكل'], ['issued', 'صادرة'],
            ['partially_paid', 'مدفوعة جزئيًا'], ['paid', 'مدفوعة'], ['void', 'ملغاة']]
            .map(([k, label]) => ({ label, active: chip === k,
              onClick: () => { chip = k; draw(); } })), 'حالة الفاتورة'));
          const search = h('input', { type: 'search', value: q,
            placeholder: 'تصفية فورية في المعروض من الفواتير…' });
          search.addEventListener('input', () => { q = search.value; draw();
            const el = wrap.querySelector('input[type=search]');
            if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
          wrap.appendChild(toolbar(search,
            h('a', { class: 'btn primary', href: '#/finance' }, icon('plus'), 'فاتورة يدوية جديدة')));
          const rows = searchFilter(chip === 'all' ? all : all.filter(i => i.status === chip),
            q, ['refLabel', 'customer_name']);
          wrap.appendChild(rows.length
            ? dataTable(['الفاتورة', 'العميل', 'الإجمالي', 'الحالة', 'الإصدار', 'إجراءات'],
              rows.map(i => h('tr', null,
                td('الفاتورة', h('a', { href: `#/invoices/${i.id}`, class: 'mono' }, i.refLabel || i.id),
                  h('div', { class: 'small muted' }, i.kind === 'order' ? 'فاتورة طلب' : 'فاتورة يدوية')),
                td('العميل', i.customer_name || '—'),
                td('الإجمالي', moneyEl(i.total, i.currency)),
                td('الحالة', statusBadge(i.status)),
                td('الإصدار', fmtDay(i.issued_at || i.invoice_issued_at || i.created_at)),
                td('إجراءات', i.kind === 'manual' && i.status !== 'paid' && i.status !== 'void'
                  ? h('button', { class: 'btn sm', type: 'button', onclick: () => payForm(i) },
                      'تسجيل دفعة') : null))))
            : emptyCard('receipt', 'لا فواتير بعد', 'أصدر أول فاتورة من قيمة صفقة متفق عليها.'));
        }
        wrap.appendChild(formWrap);
      };
      const payForm = (inv) => {
        const { card } = formCard(`تسجيل دفعة — ${inv.number || inv.ref}`, [
          { key: 'amount', label: 'المبلغ المستلم (ريال)', type: 'number' },
          { key: 'method', label: 'طريقة الدفع', type: 'select',
            options: [['bank_transfer', 'تحويل بنكي'], ['card', 'بطاقة'],
              ['payment_gateway', 'بوابة دفع'], ['other', 'أخرى']] },
          { key: 'notes', label: 'ملاحظة', wide: true },
        ], 'تسجيل الدفعة', async (v) => {
          const r = await api('POST', `/api/app/finance/invoices/${inv.id}/payments`, v);
          toast(r.status === 'paid' ? 'اكتمل سداد الفاتورة.' : 'سُجلت الدفعة جزئيًا.');
          route();
        }, 'حالة الفاتورة تتحرك تلقائيًا: مُصدرة ← مدفوعة جزئيًا ← مدفوعة عند اكتمال المبلغ.');
        clear(formWrap).appendChild(card); card.scrollIntoView({ behavior: 'smooth' });
      };
      main.appendChild(wrap); draw();
      return null;
    });
  }

  async function viewInvoiceDetail(id) {
    await section('finance', 'تفاصيل الفاتورة', null,
      h('a', { class: 'btn', href: '#/invoices' }, 'عودة إلى الفواتير'), async (main) => {
      const d = await api('GET', `/api/app/finance/invoices/${id}`);
      const i = d.item;
      main.appendChild(h('div', { class: 'detail-grid' },
        h('div', { class: 'card' }, h('h3', null, 'الفاتورة'),
          kv('المرجع', i.invoice_ref || i.number || i.ref || i.ref_code),
          kv('العميل', i.customer_name), kv('البريد', i.customer_email),
          kv('الحالة', i.status ? STATUS_AR[i.status] || i.status
            : (i.paid_at ? 'مدفوعة' : 'بانتظار الدفع')),
          kv('الإصدار', fmtDay(i.invoice_issued_at || i.issued_at || i.created_at)),
          kv('الاستحقاق', fmtDay(i.due_at))),
        h('div', { class: 'card' }, h('h3', null, 'المبالغ'),
          kv('قبل الضريبة', moneyEl(i.subtotal, i.currency)),
          kv('ضريبة القيمة المضافة', moneyEl(i.vat_amount, i.currency)),
          kv('الإجمالي', moneyEl(i.total, i.currency)),
          d.collected != null ? kv('المحصّل', moneyEl(d.collected, i.currency)) : null,
          d.outstanding != null ? kv('المتبقي', moneyEl(d.outstanding, i.currency)) : null,
          i.notes ? kv('ملاحظات', i.notes) : null)));
      if ((d.payments || []).length) main.appendChild(h('div', { class: 'card' },
        h('h3', null, 'دفعات الفاتورة'),
        dataTable(['المرجع', 'المبلغ', 'الطريقة', 'الحالة', 'الوقت'],
          d.payments.map(x => h('tr', null,
            td('المرجع', h('span', { class: 'mono' }, x.ref)),
            td('المبلغ', moneyEl(x.amount, i.currency)),
            td('الطريقة', x.method || '—'), td('الحالة', statusBadge(x.status)),
            td('الوقت', fmtDate(x.paid_at || x.created_at)))))));
      return null;
    });
  }
  const kv = (k, v) => h('div', { class: 'kv' }, h('span', null, k),
    h('b', null, v == null || v === '' ? '—' : v));

  async function viewPayments() {
    await section('finance', 'المدفوعات',
      'محاولات دفع عملائك على طلباتهم وحالة كل عملية.',
      null, async (main) => {
      const d = await api('GET', '/api/app/finance/payments');
      const items = itemsOf(d);
      let q = '';
      const wrap = h('div');
      const draw = () => {
        clear(wrap);
        const rows = searchFilter(items, q, ['ref_code', 'customer_name', 'charge_id', 'status']);
        wrap.appendChild(rows.length
          ? dataTable(['الطلب', 'العميل', 'المبلغ', 'الحالة', 'الوضع', 'الوقت'],
            rows.map(p => h('tr', null,
              td('الطلب', h('a', { href: `#/payments/${p.id}`, class: 'mono' }, p.ref_code || p.id)),
              td('العميل', p.customer_name || '—'),
              td('المبلغ', moneyEl(p.amount, p.currency)),
              td('الحالة', statusBadge(String(p.status || '').toLowerCase())),
              td('الوضع', p.mode === 'live' ? 'فعلي' : 'تجريبي'),
              td('الوقت', fmtDate(p.created_at)))))
          : emptyCard('credit-card', 'لا مدفوعات بعد', 'مدفوعات عملائك عبر Tap تظهر هنا.'));
      };
      const search = h('input', { type: 'search', placeholder: 'ابحث برقم الطلب أو العميل…',
        'aria-label': 'بحث في المدفوعات' });
      search.addEventListener('input', () => { q = search.value; draw(); });
      main.appendChild(toolbar(search));
      main.appendChild(wrap); draw();
      return null;
    });
  }

  async function viewPaymentDetail(id) {
    await section('finance', 'تفاصيل الدفعة', null,
      h('a', { class: 'btn', href: '#/payments' }, 'عودة إلى المدفوعات'), async (main) => {
      const d = await api('GET', `/api/app/finance/payments/${id}`);
      const p = d.item;
      main.appendChild(h('div', { class: 'card' }, h('h3', null, 'عملية الدفع'),
        kv('الطلب', p.ref_code), kv('العميل', p.customer_name), kv('البريد', p.customer_email),
        kv('المبلغ', moneyEl(p.amount, p.currency)),
        kv('الحالة', STATUS_AR[String(p.status || '').toLowerCase()] || p.status),
        kv('الوضع', p.mode === 'live' ? 'فعلي' : 'تجريبي'),
        kv('مرجع البوابة', h('span', { class: 'mono' }, p.charge_id || '—')),
        kv('الوقت', fmtDate(p.created_at)),
        h('a', { class: 'btn sm', href: `#/orders/${p.submission_id}` }, 'فتح الطلب')));
      return null;
    });
  }

  async function viewCommissions() {
    await section('affiliate', 'العمولات',
      'عمولة كل إحالة: بانتظار الاعتماد، معتمدة، أو مدفوعة.',
      null, async (main) => {
      const d = await api('GET', '/api/app/finance/commissions');
      const t = d.totals || {};
      main.appendChild(h('div', { class: 'grid3' },
        kpiCard('history', 'بانتظار الاعتماد', moneyEl(t.pending, 'SAR'), null, '#/referrals'),
        kpiCard('check', 'معتمدة جاهزة للصرف', moneyEl(t.approved, 'SAR'), null, '#/payouts'),
        kpiCard('cash', 'مدفوعة', moneyEl(t.paid, 'SAR'), null)));
      main.appendChild(itemsOf(d).length ? referralTable(itemsOf(d), true)
        : emptyCard('coins', 'لا عمولات بعد', 'عمولات مسوقيك على الطلبات المدفوعة تظهر هنا.'));
      return null;
    });
  }

  async function viewCommissionDetail(id) {
    await section('affiliate', 'تفاصيل العمولة', null,
      h('a', { class: 'btn', href: '#/commissions' }, 'عودة إلى العمولات'), async (main) => {
      const d = await api('GET', `/api/app/finance/commissions/${id}`);
      const r = d.item;
      const act = async (status, label) => {
        if (!confirm(`${label} هذه العمولة؟`)) return;
        try {
          await api('PUT', `/api/app/affiliates/referrals/${r.id}/status`, { status });
          toast('حُدثت حالة العمولة.'); route();
        } catch (e) { toast(errText(e), true); }
      };
      main.appendChild(h('div', { class: 'detail-grid' },
        h('div', { class: 'card' }, h('h3', null, 'العمولة'),
          kv('المسوق', r.partner_name), kv('كود المسوق', r.code),
          kv('الطلب', r.ref_code), kv('قيمة الطلب', moneyEl(r.order_total, 'SAR')),
          kv('النسبة', r.commission_rate != null ? `${num(r.commission_rate)}%` : '—'),
          kv('مبلغ العمولة', moneyEl(r.commission_amount, 'SAR')),
          kv('الحالة', STATUS_AR[r.status] || r.status),
          kv('الوقت', fmtDate(r.created_at))),
        h('div', { class: 'card' }, h('h3', null, 'الإجراءات'),
          h('p', { class: 'small muted' },
            'العمولة لا تُحتسب إلا على طلب مدفوع ومؤكد. الاعتماد يجعلها جاهزة للصرف من صفحة الصرف والسحب.'),
          h('div', { class: 'row' },
            r.status === 'pending'
              ? h('button', { class: 'btn primary', type: 'button',
                  onclick: () => act('approved', 'اعتماد') }, 'اعتماد العمولة') : null,
            r.status === 'pending'
              ? h('button', { class: 'btn danger', type: 'button',
                  onclick: () => act('rejected', 'رفض') }, 'رفض') : null,
            r.status === 'approved'
              ? h('a', { class: 'btn primary', href: '#/payouts' }, 'الصرف من صفحة الصرف والسحب') : null,
            h('a', { class: 'btn', href: `#/affiliates/${r.profile_id}` }, 'صفحة المسوق')))));
      return null;
    });
  }

  async function viewPayouts() {
    await section('affiliate', 'الصرف والسحب',
      'مستحقات كل مسوق المعتمدة، وصرفها دفعة واحدة عند بلوغ الحد الأدنى.',
      null, async (main) => {
      const d = await api('GET', '/api/app/finance/payouts');
      main.appendChild(h('p', { class: 'muted' },
        `الحد الأدنى للصرف في برنامجك: ${num(d.min_payout)} ريال. ` +
        'الصرف هنا يسجل العمولات مدفوعة في لوحتك؛ تحويل المبلغ للمسوق يتم منك مباشرة.'));
      main.appendChild(itemsOf(d).length
        ? dataTable(['المسوق', 'جاهز للصرف', 'بانتظار الاعتماد', 'مدفوع سابقًا', 'إجراءات'],
          itemsOf(d).map(p => h('tr', null,
            td('المسوق', h('a', { href: `#/affiliates/${p.profile_id}` }, p.partner_name),
              h('div', null, statusBadge(p.status))),
            td('جاهز للصرف', moneyEl(p.approved_due, 'SAR'),
              h('div', { class: 'small muted' }, `${num(p.approved_count)} عمولة`)),
            td('بانتظار الاعتماد', moneyEl(p.pending, 'SAR')),
            td('مدفوع سابقًا', moneyEl(p.paid_total, 'SAR')),
            td('إجراءات', p.approved_due > 0
              ? h('button', { class: 'btn sm primary', type: 'button', onclick: async () => {
                  if (!confirm(`صرف ${p.approved_due} ريال لـ ${p.partner_name} وتسجيلها مدفوعة؟`)) return;
                  try {
                    const r = await api('POST', `/api/app/finance/payouts/${p.profile_id}/pay`, {});
                    toast(`صُرفت ${num(r.paid_total)} ريال (${num(r.paid_count)} عمولة).`); route();
                  } catch (e) { toast(errText(e), true); }
                } }, p.ready ? 'صرف الآن' : 'صرف رغم الحد') : null))))
        : emptyCard('cash', 'لا مستحقات بعد', 'عند اعتماد عمولات مسوقيك تظهر مستحقاتهم هنا للصرف.'));
      return null;
    });
  }

  async function viewIntegrations() {
    await section('integrations', 'التكاملات والبكسلات',
      'Webhooks لأنظمتك، وبكسلات إعلاناتك، وقنوات Buffer، ومدة الإسناد.',
      null, async (main) => {
      const d = await api('GET', '/api/app/integrations');
      const formWrap = h('div');
      const hookForm = (hook) => {
        const { card } = formCard(hook ? `تحرير: ${hook.name}` : 'Webhook جديد', [
          { key: 'name', label: 'الاسم', value: hook && hook.name, wide: true },
          { key: 'url', label: 'رابط الاستقبال (https)', value: hook && hook.url, ltr: true, wide: true },
          { key: 'events', label: 'الأحداث (مفصولة بفاصلة)', wide: true,
            value: hook ? (hook.events || []).join(', ') : 'order.paid, inquiry.created, booking.created' },
          { key: 'active', label: 'مفعّل', type: 'checkbox', value: !hook || hook.active },
        ], 'حفظ', async (v) => {
          const r = await api('PUT', '/api/app/integrations/webhooks',
            { id: hook && hook.id, name: v.name, url: v.url, active: v.active,
              events: String(v.events || '').split(',').map(x => x.trim()).filter(Boolean) });
          if (r.secret) {
            clear(formWrap).appendChild(h('div', { class: 'card' },
              h('h3', null, 'مفتاح التوقيع — يظهر مرة واحدة'),
              h('div', { class: 'mono token-box', dir: 'ltr' }, r.secret),
              copyBtn(r.secret, 'نسخ المفتاح'),
              h('button', { class: 'btn primary', type: 'button', onclick: () => route() }, 'حفظته، متابعة')));
          } else { toast('حُفظ الـ Webhook.'); route(); }
        });
        clear(formWrap).appendChild(card); card.scrollIntoView({ behavior: 'smooth' });
      };
      main.appendChild(h('h2', { class: 'sec-h' }, 'Webhooks'));
      main.appendChild(toolbar(h('button', { class: 'btn primary', type: 'button',
        onclick: () => hookForm(null) }, icon('plus'), 'Webhook جديد')));
      main.appendChild(formWrap);
      main.appendChild((d.webhooks || []).length
        ? dataTable(['الاسم', 'الرابط', 'الأحداث', 'الحالة', 'إجراءات'],
          d.webhooks.map(w => h('tr', null,
            td('الاسم', h('b', null, w.name)),
            td('الرابط', h('span', { class: 'mono small', dir: 'ltr' }, w.url)),
            td('الأحداث', (w.events || []).join('، ')),
            td('الحالة', statusBadge(w.active ? 'active' : 'paused')),
            td('إجراءات', h('div', { class: 'row' },
              h('button', { class: 'btn sm', type: 'button', onclick: () => hookForm(w) }, 'تحرير'),
              h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
                if (!confirm(`حذف Webhook «${w.name}»؟`)) return;
                try { await api('DELETE', `/api/app/integrations/webhooks/${w.id}`);
                  toast('حُذف.'); route(); }
                catch (e) { toast(errText(e), true); }
              } }, 'حذف'))))))
        : emptyCard('plug', 'لا Webhooks بعد', 'اربط نظامك الخارجي ليصله إشعار فوري عند كل طلب أو استفسار.'));
      const px = d.pixels || {};
      const pixelForm = formCard('بكسلات الإعلانات والتحليلات', [
        { key: 'ga4', label: 'Google Analytics 4', value: px.ga4, ltr: true },
        { key: 'gtm', label: 'Google Tag Manager', value: px.gtm, ltr: true },
        { key: 'meta', label: 'Meta Pixel', value: px.meta, ltr: true },
        { key: 'tiktok', label: 'TikTok Pixel', value: px.tiktok, ltr: true },
        { key: 'snapchat', label: 'Snapchat Pixel', value: px.snapchat, ltr: true },
        { key: 'x', label: 'X Pixel', value: px.x, ltr: true },
        { key: 'linkedin', label: 'LinkedIn Insight', value: px.linkedin, ltr: true },
        { key: 'attribution_days', label: 'مدة الإسناد (يوم)', type: 'number',
          value: (d.tracking || {}).attribution_days || 90 },
      ], 'حفظ البكسلات', async (v) => {
        await api('PUT', '/api/app/integrations/pixels', v);
        toast('حُفظت بكسلاتك.'); route();
      }, 'البكسلات تعمل على صفحتك بعد موافقة الزائر على ملفات تعريف الارتباط.');
      main.appendChild(h('h2', { class: 'sec-h' }, 'البكسلات والتتبع'));
      main.appendChild(pixelForm.card);
      const buf = d.buffer || {};
      const bufForm = formCard('ربط Buffer للنشر الاجتماعي', [
        { key: 'account_id', label: 'معرف حساب Buffer', value: buf.account_id, ltr: true, wide: true },
        { key: 'channels', label: 'القنوات (سطر لكل قناة: المنصة = معرف القناة)',
          type: 'textarea', wide: true, ltr: true,
          value: (buf.channels || []).map(c => `${c.platform} = ${c.channel_id}`).join('\n') },
      ], 'حفظ ربط Buffer', async (v) => {
        const channels = String(v.channels || '').split('\n').map(line => {
          const [platform, channel_id] = line.split('=').map(x => (x || '').trim());
          return { platform, channel_id };
        }).filter(c => c.platform && c.channel_id);
        const r = await api('PUT', '/api/app/social/buffer',
          { account_id: v.account_id, channels });
        toast(r.note_ar || 'حُفظ الربط.'); route();
      }, 'منشوراتك المجدولة في قسم السوشال هي قائمة النشر؛ Buffer ينشرها على قنواتك عند اكتمال الربط.');
      main.appendChild(h('h2', { class: 'sec-h' }, 'النشر الاجتماعي'));
      main.appendChild(bufForm.card);
      return null;
    });
  }

  async function viewAccount() {
    await section(null, 'حسابي والأمان', 'بيانات حسابك وجلساتك وكلمة مرورك.',
      null, async (main) => {
      const d = await api('GET', '/api/app/account');
      const u = d.user || {};
      const nameForm = formCard('بياناتي', [
        { key: 'name', label: 'الاسم', value: u.name, wide: true },
      ], 'حفظ الاسم', async (v) => {
        await api('PUT', '/api/app/account', v);
        toast('حُفظ اسمك.'); S.me = await api('GET', '/api/saas/me').catch(() => S.me); route();
      }, `بريدك: ${u.email} · دورك: ${STATUS_AR[u.role] || u.role}`);
      main.appendChild(nameForm.card);
      main.appendChild(h('h2', { class: 'sec-h' }, 'جلساتي النشطة'));
      main.appendChild((d.sessions || []).length
        ? dataTable(['الجلسة', 'بدأت', 'آخر نشاط', 'تنتهي', 'إجراءات'],
          d.sessions.map(s => h('tr', null,
            td('الجلسة', h('span', { class: 'mono' }, s.id)),
            td('بدأت', fmtDate(s.created_at)), td('آخر نشاط', fmtDate(s.last_seen_at)),
            td('تنتهي', fmtDay(s.expires_at)),
            td('إجراءات', h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
              if (!confirm('إنهاء هذه الجلسة؟')) return;
              try { await api('DELETE', `/api/app/account/sessions/${s.id}`);
                toast('أُنهيت الجلسة.'); route(); }
              catch (e) { toast(errText(e), true); }
            } }, 'إنهاء')))))
        : emptyCard('shield-lock', 'لا جلسات ظاهرة', 'جلستك الحالية هي الوحيدة.'));
      main.appendChild(h('div', { class: 'card' }, h('h3', null, 'كلمة المرور والأمان'),
        h('p', { class: 'small muted' }, 'غيّر كلمة مرورك من قسم الإعدادات، وفعّل حماية حسابك بكلمة قوية لا تستخدمها في مكان آخر.'),
        h('a', { class: 'btn', href: '#/settings' }, 'فتح الإعدادات')));
      return null;
    });
  }

  async function viewHealth() {
    await section(null, 'حالة صفحتي',
      'فحص سريع لصفحة منشأتك: النشر والدومين والدفع والكتالوج والاشتراك.',
      null, async (main) => {
      const d = await api('GET', '/api/app/health');
      main.appendChild(h('div', { class: 'grid2' },
        (d.checks || []).map(c => h('div', { class: 'card' },
          h('div', { class: 'row' }, icon(c.ok ? 'check' : 'x'),
            h('b', { class: 'grow' }, c.label_ar),
            h('span', { class: 'badge ' + (c.ok ? 'ok' : 'warn') }, c.ok ? 'سليم' : 'يحتاج انتباهك')),
          h('p', { class: 'small muted' }, c.detail_ar)))));
      main.appendChild(h('div', { class: 'row' },
        h('a', { class: 'btn primary', href: pageUrl(), target: '_blank', rel: 'noopener' },
          icon('external-link'), 'فتح صفحتي'),
        h('a', { class: 'btn', href: '#/domain' }, 'الدومين'),
        h('a', { class: 'btn', href: '#/settings' }, 'مفاتيح الدفع')));
      return null;
    });
  }

  async function viewLandingPerformance() {
    await section('analytics', 'أداء الصفحات',
      'أي صفحاتك تجلب الزيارات، وكيف تتحول إلى استفسارات وطلبات مدفوعة.',
      null, async (main) => {
      let days = 30; let tab = 'overview';
      const wrap = h('div');
      const draw = async () => {
        clear(wrap);
        const d = await api('GET', `/api/app/landing-performance?days=${days}`);
        const t = d.totals || {};
        const conv = t.visits ? Math.round((t.paid / t.visits) * 1000) / 10 : 0;
        wrap.appendChild(toolbar(tabsRow([[7, '7 أيام'], [30, '30 يومًا'], [90, '90 يومًا']],
          days, (k) => { days = k; draw(); })));
        wrap.appendChild(h('div', { class: 'grid4' },
          kpiCard('eye', 'الزيارات', num(t.visits), null),
          kpiCard('message-2', 'الاستفسارات', num(t.inquiries), null, '#/orders'),
          kpiCard('inbox', 'الطلبات', num(t.orders), `مدفوعة: ${num(t.paid)}`, '#/orders'),
          kpiCard('chart-bar', 'نسبة التحويل للدفع', `${num(conv)}%`, 'من الزيارة إلى الدفع')));
        wrap.appendChild(h('h2', { class: 'sec-h' }, 'الصفحات'));
        wrap.appendChild((d.pages || []).length
          ? dataTable(['الصفحة', 'الزيارات', 'الزوار'],
            d.pages.map(p => h('tr', null,
              td('الصفحة', h('span', { class: 'mono', dir: 'ltr' }, p.path)),
              td('الزيارات', num(p.visits)), td('الزوار', num(p.visitors)))))
          : emptyCard('chart-bar', 'لا زيارات بعد', 'شارك رابط صفحتك وستظهر زياراتها هنا.'));
        wrap.appendChild(h('h2', { class: 'sec-h' }, 'الحملات الجالبة للزيارات'));
        wrap.appendChild((d.campaigns || []).length
          ? dataTable(['الحملة', 'الزيارات'],
            d.campaigns.map(c => h('tr', null,
              td('الحملة', c.campaign), td('الزيارات', num(c.visits)))))
          : emptyCard('speakerphone', 'لا حملات مقاسة بعد',
              'استخدم روابط التتبع ومعاملات utm_campaign لقياس حملاتك.'));
      };
      main.appendChild(wrap);
      await draw();
      return null;
    });
  }

  // ---------- detail pages (admin detail views, tenant-scoped) ----------
  async function viewRequestDetail(id) {
    await section(null, 'تفاصيل الطلب', null,
      h('a', { class: 'btn', href: '#/orders' }, 'عودة إلى الطلبات'), async (main) => {
      const d = await api('GET', `/api/app/requests/${id}`);
      const s = d.item, o = d.order;
      main.appendChild(h('div', { class: 'detail-grid' },
        h('div', { class: 'card' }, h('h3', null, `الطلب ${s.ref_code || s.id}`),
          kv('الحالة', STATUS_AR[s.status] || s.status),
          kv('النموذج', s.form_key), kv('الوقت', fmtDate(s.created_at)),
          ...Object.entries(s.data || {}).map(([k, v]) => kv(k, String(v).slice(0, 200)))),
        o ? h('div', { class: 'card' }, h('h3', null, 'طلب الشراء'),
          kv('الحالة', STATUS_AR[o.fulfillment_status] || o.fulfillment_status),
          kv('الإجمالي', moneyEl(o.total, o.currency)),
          kv('الدفع', o.paid_at ? `مدفوع ${fmtDate(o.paid_at)}` : 'غير مدفوع بعد'),
          kv('الفاتورة', o.invoice_ref), kv('متطلبات العميل', o.requirements),
          kv('ملاحظة التسليم', o.delivery_note)) : null));
      const noteWrap = h('div');
      const noteForm = formCard('ملاحظة داخلية', [
        { key: 'body', label: 'الملاحظة', type: 'textarea', wide: true },
      ], 'حفظ الملاحظة', async (v) => {
        await api('POST', `/api/app/requests/${id}/notes`, v);
        toast('حُفظت الملاحظة.'); route();
      });
      const replyForm = formCard('رد على العميل بالبريد', [
        { key: 'subject', label: 'العنوان', wide: true },
        { key: 'body', label: 'نص الرد', type: 'textarea', wide: true },
      ], 'إرسال الرد', async (v) => {
        const r = await api('POST', `/api/app/requests/${id}/reply`, v);
        toast(r.note_ar || 'أُرسل الرد وحُفظ في المحادثة.'); route();
      }, 'الرد يُحفظ في محادثة الطلب، وتتحرك حالته إلى «بانتظار العميل».');
      main.appendChild(h('div', { class: 'grid2' }, noteForm.card, replyForm.card));
      main.appendChild(noteWrap);
      main.appendChild(h('h2', { class: 'sec-h' }, 'المحادثة'));
      main.appendChild((d.messages || []).length
        ? h('div', null, d.messages.map(m => h('div', { class: 'card' },
            h('div', { class: 'row' },
              h('span', { class: 'badge ' + (m.direction === 'out' ? 'info' : 'ok') },
                m.direction === 'out' ? 'منك' : 'من العميل'),
              h('b', { class: 'grow' }, m.subject || '—'),
              statusBadge(m.status), h('small', { class: 'muted' }, fmtDate(m.created_at))),
            h('p', null, m.body_text || ''))))
        : emptyCard('mail', 'لا رسائل بعد', 'ردودك على العميل وردوده تظهر هنا.'));
      main.appendChild(h('h2', { class: 'sec-h' }, 'سجل الأحداث'));
      main.appendChild((d.events || []).length
        ? dataTable(['الحدث', 'المنفذ', 'الوقت'],
          d.events.map(e => h('tr', null,
            td('الحدث', e.body || e.kind), td('المنفذ', e.actor_label || '—'),
            td('الوقت', fmtDate(e.at)))))
        : emptyCard('history', 'لا أحداث مسجلة', 'تغيرات حالة الطلب وملاحظاته تظهر هنا.'));
      return null;
    });
  }

  async function viewLeadDetail(id) {
    await section('customers', 'تفاصيل العميل المحتمل', null,
      h('a', { class: 'btn', href: '#/leads' }, 'عودة إلى العملاء المحتملين'), async (main) => {
      const d = await api('GET', `/api/app/leads/${id}`);
      const l = d.item;
      main.appendChild(h('div', { class: 'card' },
        h('div', { class: 'row' }, h('h3', { class: 'grow', style: 'margin:0' },
          `${l.name || '—'} · ${l.ref_code || ''}`), statusBadge(l.status)),
        kv('البريد', l.email), kv('الجوال', l.phone), kv('الشركة', l.company),
        kv('الاهتمام', l.interest), kv('المصدر', l.source),
        kv('الرسالة', l.message), kv('وصل', fmtDate(l.created_at))));
      main.appendChild(toolbar(
        l.status !== 'converted' ? h('button', { class: 'btn primary', type: 'button',
          onclick: async () => {
            try {
              const r = await api('POST', `/api/app/leads/${id}/convert`, {});
              toast('حُوّل إلى عميل.'); location.hash = `#/customers/${r.customer_id}`;
            } catch (e) { toast(errText(e), true); }
          } }, 'تحويل إلى عميل') : null,
        h('button', { class: 'btn danger', type: 'button', onclick: async () => {
          if (!confirm('أرشفة هذا العميل المحتمل؟')) return;
          try { await api('POST', `/api/app/leads/${id}/archive`, {});
            toast('أُرشف.'); location.hash = '#/leads'; }
          catch (e) { toast(errText(e), true); }
        } }, 'أرشفة')));
      const noteForm = formCard('ملاحظة متابعة', [
        { key: 'body', label: 'الملاحظة', type: 'textarea', wide: true },
      ], 'حفظ', async (v) => {
        await api('POST', `/api/app/leads/${id}/notes`, v);
        toast('حُفظت الملاحظة.'); route();
      });
      main.appendChild(noteForm.card);
      main.appendChild(h('h2', { class: 'sec-h' }, 'النشاط'));
      main.appendChild((d.activities || []).length
        ? dataTable(['النشاط', 'المنفذ', 'الوقت'],
          d.activities.map(a => h('tr', null,
            td('النشاط', a.body || a.kind), td('المنفذ', a.actor_label || '—'),
            td('الوقت', fmtDate(a.at)))))
        : emptyCard('history', 'لا نشاط بعد', 'ملاحظاتك وتغيرات حالة العميل المحتمل تظهر هنا.'));
      return null;
    });
  }

  async function viewCustomerDetail(id) {
    await section('customers', 'تفاصيل العميل', null,
      h('a', { class: 'btn', href: '#/customers' }, 'عودة إلى العملاء'), async (main) => {
      const d = await api('GET', `/api/app/customers/${id}`);
      const c = d.item;
      main.appendChild(h('div', { class: 'card' },
        h('h3', null, c.name || '—'),
        kv('النوع', c.source === 'account' ? 'حساب على صفحتك'
          : (c.kind === 'company' ? 'شركة' : 'شخص')),
        kv('الشركة', c.company_name), kv('البريد', c.email), kv('الجوال', c.phone),
        kv('منذ', fmtDay(c.created_at))));
      main.appendChild(h('h2', { class: 'sec-h' }, 'طلباته'));
      main.appendChild((d.orders || []).length
        ? dataTable(['المرجع', 'الإجمالي', 'الحالة', 'الدفع', 'الوقت'],
          d.orders.map(o => h('tr', null,
            td('المرجع', h('a', { href: `#/orders/${o.id}`, class: 'mono' }, o.ref_code || o.id)),
            td('الإجمالي', moneyEl(o.total, o.currency)),
            td('الحالة', ordBadge(o.fulfillment_status)),
            td('الدفع', o.paid_at ? 'مدفوع' : 'غير مدفوع بعد'),
            td('الوقت', fmtDate(o.created_at)))))
        : emptyCard('inbox', 'لا طلبات', 'طلبات هذا العميل تظهر هنا.'));
      main.appendChild(h('h2', { class: 'sec-h' }, 'فواتيره'));
      main.appendChild((d.invoices || []).length
        ? dataTable(['المرجع', 'الإجمالي', 'الحالة', 'الاستحقاق'],
          d.invoices.map(i => h('tr', null,
            td('المرجع', h('a', { href: `#/invoices/${i.id}`, class: 'mono' }, i.number || i.ref)),
            td('الإجمالي', moneyEl(i.total, i.currency)),
            td('الحالة', statusBadge(i.status)), td('الاستحقاق', fmtDay(i.due_at)))))
        : emptyCard('receipt', 'لا فواتير يدوية', 'فواتير هذا العميل اليدوية تظهر هنا.'));
      return null;
    });
  }

  async function viewAffiliateDetail(id) {
    await section('affiliate', 'تفاصيل المسوق', null,
      h('a', { class: 'btn', href: '#/affiliates' }, 'عودة إلى المسوقين'), async (main) => {
      const d = await api('GET', `/api/app/affiliates/${id}`);
      const p = d.item, t = d.totals || {};
      main.appendChild(h('div', { class: 'card' },
        h('div', { class: 'row' }, h('h3', { class: 'grow', style: 'margin:0' }, p.display_name),
          statusBadge(p.status)),
        kv('الكود', p.code), kv('رابطه', p.link ? h('span', { class: 'mono small', dir: 'ltr' }, p.link) : null),
        kv('مستحق له', moneyEl(t.due, 'SAR')), kv('مدفوع له', moneyEl(t.paid, 'SAR')),
        p.link ? copyBtn(p.link, 'نسخ رابط المسوق') : null));
      main.appendChild(h('h2', { class: 'sec-h' }, 'إحالاته وعمولاته'));
      main.appendChild((d.referrals || []).length ? referralTable(d.referrals, true)
        : emptyCard('users-group', 'لا إحالات بعد', 'طلبات عملائه برابطه تظهر هنا بعمولاتها.'));
      return null;
    });
  }

  async function viewLinkDetail(id) {
    await section('tracking', 'تفاصيل رابط التتبع', null,
      h('a', { class: 'btn', href: '#/links' }, 'عودة إلى روابط التتبع'), async (main) => {
      const d = await api('GET', `/api/app/links/${id}`);
      const l = d.item, t = d.totals || {};
      main.appendChild(h('div', { class: 'grid3' },
        kpiCard('link', 'النقرات', num(t.clicks), null),
        kpiCard('users', 'زوار فريدون', num(t.visitors), null),
        kpiCard('chart-bar', 'الحالة', STATUS_AR[l.status] || l.status, l.channel || '')));
      main.appendChild(chartCard('نقرات الرابط', 'آخر 30 يومًا',
        barChart((d.series || []).map(s => ({ day: s.day, clicks: s.clicks })), 'clicks', 'نقرة')));
      main.appendChild(h('div', { class: 'card' }, h('h3', null, l.name),
        kv('الكود', l.code), kv('الوجهة', l.destination), kv('القناة', l.channel),
        kv('معاملات التتبع', Object.entries(l.params || {}).map(([k, v]) => `${k}=${v}`).join(' · ') || '—'),
        kv('ينتهي في', l.expires_at ? fmtDay(l.expires_at) : 'بدون انتهاء'),
        kv('أُنشئ', fmtDate(l.created_at))));
      return null;
    });
  }

  async function viewCampaignDetail(id) {
    await section('campaigns', 'تفاصيل الحملة', null,
      h('a', { class: 'btn', href: '#/campaigns' }, 'عودة إلى الحملات'), async (main) => {
      const d = await api('GET', `/api/app/campaigns/${id}`);
      const c = d.item, p = d.performance || {};
      main.appendChild(h('div', { class: 'grid3' },
        kpiCard('eye', 'زيارات الحملة', num(p.visits), 'بمعامل utm_campaign'),
        kpiCard('users', 'زوار فريدون', num(p.visitors), null),
        kpiCard('wallet', 'تكلفة الحملة', moneyEl(c.cost_amount, c.currency), null)));
      main.appendChild(h('div', { class: 'card' }, h('h3', null, c.name),
        kv('الرابط المختصر', c.slug), kv('الهدف', c.objective), kv('القناة', c.channel),
        kv('الفترة', c.starts_at ? `${fmtDay(c.starts_at)} – ${c.ends_at ? fmtDay(c.ends_at) : '…'}` : '—'),
        kv('الحالة', STATUS_AR[c.status] || c.status), kv('أُنشئت', fmtDate(c.created_at)),
        h('p', { class: 'small muted' },
          `لقياسها أضف ?utm_campaign=${c.slug} إلى روابط إعلاناتك أو استخدم رابط تتبع.`)));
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
    await section('mcp', 'الذكاء الاصطناعي والربط',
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

  // Settings frame identical to admin: same groups, keys, labels, icons and
  // descriptions (admin SETTINGS), rendered with set-wrap/set-nav/set-body
  // from admin.css. Tenant scope only: storefront = own page design,
  // users = own team, tokens/knowledge = own assistant.
  const SETTINGS = [
    ['الواجهة والهوية', [['storefront', 'إعدادات الواجهة', 'palette', 'القالب، الألوان، الشعار، اسم المتجر والصفحة الرئيسية'],
      ['general', 'هوية المتجر والتواصل', 'adjustments', 'بيانات التواصل المعتمدة وبوابة الجودة'],
      ['storage', 'التخزين والوسائط', 'cloud-upload', 'رفع الملفات إلى Cloudflare R2 (نفس تخزين المدونة)']]],
    ['النشاط والوحدات', [['activity', 'النشاط والوحدات', 'layout-grid', 'نوع نشاطك، وحدات المتجر، ترتيب الأقسام والمميز']]],
    ['SEO/AEO/GEO', [['seo', 'SEO/AEO/GEO', 'search', 'العناوين والوصف، خريطة الموقع، llms.txt والأسئلة الشائعة']]],
    ['المالية', [['payments', 'الدفع الإلكتروني (Tap)', 'credit-card', 'المفاتيح، البيئة التجريبية والحقيقية، وقواعد المالية'],
      ['commission-rules', 'قواعد العمولة', 'percentage', 'كيف تُحتسب عمولة المسوقين']]],
    ['البريد والإشعارات', [['email', 'البريد الإلكتروني', 'mail', 'مزوّد الإرسال، تنبيه الطلبات الجديدة، ومراسلة العملاء وردودهم'],
      ['notifications', 'الإشعارات', 'bell', 'من يُبلَّغ، وبأي قناة'],
      ['leads', 'استقبال العملاء المحتملين', 'user-search', 'الحماية من التكرار والإرسال الآلي']]],
    ['الربط MCP', [['claude', 'الذكاء الاصطناعي والربط', 'sparkles', 'اتصالات MCP لأي مساعد، والمنصات، وClaude API، وحالة كل ربط'],
      ['tokens', 'مفاتيح الوصول', 'key', 'مفاتيح MCP والـ API وصلاحياتها'],
      ['knowledge', 'قاعدة المعرفة', 'book', 'ماذا يقول عن منشأتك: الحقائق المعتمدة فقط'],
      ['tracking', 'التتبع والإسناد', 'route', 'مدة الإسناد ومعاملات التتبع'],
      ['integrations', 'التكاملات والبكسلات', 'plug', 'Webhooks وبكسلات الإعلانات']]],
    ['الفريق والأمان', [['users', 'المستخدمون والأدوار', 'users', 'الحسابات والصلاحيات'],
      ['security', 'سياسة الأمان', 'shield-lock', 'التحقق بخطوتين، مهلة الجلسة، قفل الحساب']]],
  ];
  async function viewSettings(key) {
    const params = new URLSearchParams((location.hash.split('?')[1] || ''));
    const legacyMap = { identity: 'general', legacy: 'payments' };
    const wanted = key || legacyMap[params.get('g')] || params.get('g') || 'storefront';
    const items = SETTINGS.flatMap(([, it]) => it);
    const sec = items.find(x => x[0] === wanted) || items[0];
    const main = shell('الإعدادات', null, null);
    const side = h('nav', { class: 'set-nav', 'aria-label': 'أقسام الإعدادات' });
    for (const [g, list] of SETTINGS) {
      side.appendChild(h('div', { class: 'set-h' }, g));
      for (const [k, l, ic, d] of list) side.appendChild(h('a', {
        href: `#/settings/${k}`, class: 'set-a' + (k === sec[0] ? ' on' : ''),
        'aria-current': k === sec[0] ? 'page' : null },
        h('span', { class: 'set-ic' }, icon(ic)), h('span', null, h('b', null, l), h('small', null, d))));
    }
    const body = h('div', { class: 'set-body' },
      h('div', { class: 'set-head' }, h('div', null, h('h2', null, sec[1]), h('p', null, sec[3]))));
    main.appendChild(h('div', { class: 'set-wrap' }, side, body));
    document.title = `${sec[1]} · الإعدادات · NX Orbit`;
    const sk = loading(body);
    try {
      const d = await api('GET', '/api/app/settings/grouped').catch(() => ({ settings: {} }));
      const st = d.settings || {};
      const save = async (patch) => {
        await api('PUT', '/api/app/settings/grouped', patch);
        toast('حُفظت الإعدادات.'); route();
      };
      const linkCard = (title, text, href, label) => h('div', { class: 'card' },
        h('h3', null, title), h('p', { class: 'small muted' }, text),
        h('a', { class: 'btn primary', href }, label));
      const pane = [];
      if (sec[0] === 'storefront') {
        pane.push(linkCard('إعدادات الواجهة',
          'القالب والألوان والشعار وترتيب أقسام صفحتك من مصمم الصفحة، واسم المنشأة من هوية المتجر.',
          '#/design', 'فتح مصمم الصفحة'));
        pane.push(linkCard('الدومين وصفحة المنشأة',
          `صفحتك الحالية: ${pageUrl()} — اربط دومينك الخاص من هنا.`,
          '#/domain', 'إعدادات الدومين'));
      } else if (sec[0] === 'general') {
        const i = st.identity || {};
        pane.push(formCard('هوية المنشأة والتواصل', [
          { key: 'contact_email', label: 'بريد التواصل', value: i.contact_email, ltr: true },
          { key: 'contact_phone', label: 'جوال التواصل', value: i.contact_phone, ltr: true },
          { key: 'tagline_ar', label: 'الشعار النصي لصفحتك', value: i.tagline_ar, wide: true },
          { key: 'city', label: 'المدينة', value: i.city },
          { key: 'address', label: 'العنوان', value: i.address, wide: true },
        ], 'حفظ', (v) => save({ identity: v })).card);
        pane.push(linkCard('بيانات المنشأة', 'اسم المنشأة ونوع النشاط واللون الأساسي والشعار.',
          '#/settings/payments', 'بيانات المنشأة ومفاتيح الدفع'));
      } else if (sec[0] === 'storage') {
        pane.push(linkCard('التخزين والوسائط',
          'صورك ومقاطعك محفوظة في مكتبة الصور والمقاطع على تخزين المنصة. حدود باقتك تظهر في صفحة الباقة والوحدات.',
          '#/media', 'فتح مكتبة الصور والمقاطع'));
      } else if (sec[0] === 'activity') {
        const a = st.activity || {};
        pane.push(formCard('النشاط والوحدات', [
          { key: 'type', label: 'نوع النشاط', type: 'select', value: a.type || 'general',
            options: [['general', 'نشاط عام'], ['services', 'خدمات'], ['store', 'متجر منتجات'],
              ['clinic', 'عيادة وحجوزات'], ['subscriptions', 'اشتراكات']] },
          { key: 'modules_order', label: 'ترتيب أقسام الصفحة', value: a.modules_order, wide: true,
            hint: 'أسماء الأقسام بترتيب ظهورها، مفصولة بفواصل.' },
        ], 'حفظ', (v) => save({ activity: v })).card);
        pane.push(linkCard('وحدات باقتك', 'الوحدات المفعلة والمقفلة وحدود الاستخدام.',
          '#/plan', 'الباقة والوحدات'));
      } else if (sec[0] === 'seo') {
        const e = st.seo || {};
        pane.push(formCard('SEO/AEO/GEO', [
          { key: 'title_ar', label: 'عنوان الصفحة (عربي)', value: e.title_ar, wide: true },
          { key: 'title_en', label: 'عنوان الصفحة (إنجليزي)', value: e.title_en, wide: true, ltr: true },
          { key: 'description_ar', label: 'وصف الصفحة (عربي)', type: 'textarea', value: e.description_ar, wide: true },
          { key: 'description_en', label: 'وصف الصفحة (إنجليزي)', type: 'textarea', value: e.description_en, wide: true, ltr: true },
          { key: 'keywords', label: 'الكلمات المفتاحية', value: e.keywords, wide: true },
          { key: 'og_image', label: 'صورة المشاركة (رابط)', value: e.og_image, wide: true, ltr: true },
        ], 'حفظ', (v) => save({ seo: v }),
        'تُستخدم في عنوان صفحتك ووصفها عند ظهورها في البحث والمشاركة.').card);
      } else if (sec[0] === 'payments') {
        const fr = st.finance_rules || {};
        pane.push(formCard('قواعد المالية', [
          { key: 'min_net_payment', label: 'أقل دفعة صافية لاحتساب الإحالة ناجحة', type: 'number', value: fr.min_net_payment },
          { key: 'default_currency', label: 'العملة الافتراضية', value: fr.default_currency || 'SAR', ltr: true },
          { key: 'four_eyes', label: 'فصل المسجّل عن المؤكّد (أربع عيون)', type: 'checkbox', value: fr.four_eyes },
        ], 'حفظ قواعد المالية', (v) => save({ finance_rules: v })).card);
        const legacySlot = h('div'); pane.push(legacySlot);
        settingsLegacyInto(legacySlot).catch((e) => legacySlot.appendChild(errBox(e)));
      } else if (sec[0] === 'commission-rules') {
        const r = st.commission_rules || {};
        pane.push(formCard('قواعد العمولة', [
          { key: 'type', label: 'نوع العمولة', type: 'select', value: r.type || 'percent',
            options: [['percent', 'نسبة من قيمة الطلب'], ['fixed', 'مبلغ ثابت']] },
          { key: 'rate', label: 'النسبة (%)', type: 'number', value: r.rate },
          { key: 'fixed_amount', label: 'المبلغ الثابت', type: 'number', value: r.fixed_amount },
          { key: 'scope', label: 'النطاق', value: r.scope || 'all',
            hint: 'all لكل المنتجات، أو اسم منتج/خدمة محددة.' },
          { key: 'first_payment_only', label: 'أول دفعة فقط', type: 'checkbox', value: r.first_payment_only },
          { key: 'min_payment', label: 'أقل قيمة طلب', type: 'number', value: r.min_payment },
          { key: 'holding_days', label: 'أيام الحجز قبل الاستحقاق', type: 'number', value: r.holding_days },
          { key: 'approval', label: 'الاعتماد', type: 'select', value: r.approval || 'manual',
            options: [['manual', 'يدوي من لوحتك'], ['auto', 'تلقائي بعد أيام الحجز']] },
          { key: 'public_note', label: 'ملاحظة ظاهرة للمسوقين', value: r.public_note, wide: true },
        ], 'حفظ قواعد العمولة', (v) => save({ commission_rules: v }),
        'العمولة تُحتسب فقط على طلب مدفوع ومؤكد، وتظهر في صفحة العمولات للاعتماد والصرف.').card);
      } else if (sec[0] === 'email') {
        const e = st.email || {};
        pane.push(formCard('البريد الإلكتروني', [
          { key: 'sender_name', label: 'اسم المرسل', value: e.sender_name, wide: true },
          { key: 'reply_to', label: 'بريد الرد', value: e.reply_to, ltr: true, wide: true },
        ], 'حفظ', (v) => save({ email: v }),
        'يُستخدم في مراسلاتك لعملائك وردودك على طلباتهم. إذا لم يُهيأ مزوّد الإرسال في المنصة تُسجَّل الرسالة «لم تُرسل» ولا ندّعي إرسالها.').card);
        pane.push(linkCard('المراسلات', 'حملاتك ورسائلك لعملائك وعملائك المحتملين.',
          '#/emails', 'فتح المراسلات'));
      } else if (sec[0] === 'notifications') {
        const n = st.notifications || {};
        pane.push(formCard('الإشعارات', [
          { key: 'new_order', label: 'طلب جديد', type: 'checkbox', value: n.new_order },
          { key: 'new_inquiry', label: 'استفسار جديد', type: 'checkbox', value: n.new_inquiry },
          { key: 'new_booking', label: 'حجز جديد', type: 'checkbox', value: n.new_booking },
          { key: 'daily_summary', label: 'ملخص يومي', type: 'checkbox', value: n.daily_summary },
          { key: 'notify_email', label: 'بريد التنبيهات', value: n.notify_email, ltr: true, wide: true },
        ], 'حفظ', (v) => save({ notifications: v }),
        'تنبيهات داخل اللوحة تظهر في قسم الإشعارات والجرس أعلى اللوحة.').card);
      } else if (sec[0] === 'leads') {
        const l = st.leads || {};
        pane.push(formCard('استقبال العملاء المحتملين', [
          { key: 'dedupe_days', label: 'نافذة منع التكرار (يوم)', type: 'number', value: l.dedupe_days },
          { key: 'auto_reply', label: 'رد تلقائي عند الاستفسار', type: 'checkbox', value: l.auto_reply },
        ], 'حفظ', (v) => save({ leads: v })).card);
      } else if (sec[0] === 'claude' || sec[0] === 'tokens') {
        pane.push(linkCard(sec[1],
          'اتصالات مساعدك الذكي ومفاتيح الوصول وصلاحياتها وحالة كل ربط في صفحة واحدة.',
          '#/mcp', 'فتح الذكاء الاصطناعي والربط'));
      } else if (sec[0] === 'knowledge') {
        const k = st.knowledge || {};
        pane.push(formCard('قاعدة المعرفة', [
          { key: 'facts', label: 'الحقائق المعتمدة عن منشأتك', type: 'textarea', value: k.facts, wide: true,
            hint: 'ما يقوله مساعدك وصفحتك عنك: الخدمات والأسعار والسياسات المعتمدة فقط.' },
          { key: 'faq', label: 'الأسئلة الشائعة وإجاباتها', type: 'textarea', value: k.faq, wide: true },
        ], 'حفظ قاعدة المعرفة', (v) => save({ knowledge: v })).card);
      } else if (sec[0] === 'tracking') {
        const tp = st.tracking_policy || {};
        pane.push(formCard('التتبع والإسناد', [
          { key: 'attribution_days', label: 'مدة الإسناد (يوم)', type: 'number',
            value: (st.tracking || {}).attribution_days || 90 },
        ], 'حفظ', (v) => save({ tracking: v }),
        'كم يومًا تُنسب زيارة العميل لمصدرها أو لرابط مسوقك.').card);
        pane.push(formCard('سياسة التتبع', [
          { key: 'session_minutes', label: 'مدة الجلسة (دقيقة)', type: 'number', value: tp.session_minutes },
          { key: 'suspicious_per_hour', label: 'حد النقرات المشبوهة بالساعة', type: 'number', value: tp.suspicious_per_hour },
          { key: 'cookie_days', label: 'أيام ملف تعريف الزائر', type: 'number', value: tp.cookie_days },
          { key: 'first_touch', label: 'الإسناد لأول لمسة', type: 'checkbox', value: tp.first_touch },
        ], 'حفظ السياسة', (v) => save({ tracking_policy: v })).card);
        pane.push(h('div', { class: 'row' },
          h('a', { class: 'btn', href: '#/links' }, 'روابط التتبع'),
          h('a', { class: 'btn', href: '#/integrations' }, 'البكسلات')));
      } else if (sec[0] === 'integrations') {
        pane.push(linkCard('التكاملات والبكسلات',
          'Webhooks وبكسلات إعلاناتك وربط Buffer وقنواته.',
          '#/integrations', 'فتح التكاملات والبكسلات'));
      } else if (sec[0] === 'users') {
        pane.push(linkCard('المستخدمون والأدوار',
          'دعوات فريقك وأدوارهم: مالك ومدير وفريق عمل.',
          '#/team', 'فتح الفريق والأدوار'));
      } else if (sec[0] === 'security') {
        const sc = st.security || {};
        pane.push(formCard('سياسة الأمان', [
          { key: 'session_hours', label: 'مهلة الجلسة (ساعة)', type: 'number', value: sc.session_hours },
          { key: 'lock_after', label: 'قفل الحساب بعد محاولات فاشلة', type: 'number', value: sc.lock_after },
        ], 'حفظ السياسة', (v) => save({ security: v })).card);
        pane.push(linkCard('حسابي والأمان',
          'جلساتك النشطة وإلغاؤها وتغيير كلمة المرور.',
          '#/account', 'فتح حسابي والأمان'));
      }
      sk.remove(); add(body, pane);
    } catch (e) { sk.remove(); body.appendChild(errBox(e)); }
  }
  async function settingsLegacyInto(main) {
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
  }
  async function viewAudit() {
    await section(null, 'سجل التدقيق', 'من فعل ماذا في لوحة منشأتك، مرتبًا بالأحدث وقابلًا للبحث.',
      null, async (main) => {
      let q = '';
      const wrap = h('div');
      const draw = async () => {
        clear(wrap);
        const d = await api('GET',
          `/api/app/audit/filtered${q ? `?q=${encodeURIComponent(q)}` : ''}`)
          .catch(() => api('GET', '/api/app/audit'));
        const rows = itemsOf(d);
        wrap.appendChild(rows.length
          ? dataTable(['الإجراء', 'المنفذ', 'التفاصيل', 'الوقت'],
            rows.map(r => h('tr', null,
              td('الإجراء', h('span', { class: 'mono small' }, r.action || r.event || '—')),
              td('المنفذ', r.actor_name || r.actor_email || r.actor || '—'),
              td('التفاصيل', r.detail ? JSON.stringify(r.detail).slice(0, 160) : '—'),
              td('الوقت', fmtDate(r.at || r.created_at)))))
          : emptyCard('history', 'لا نشاط مطابق', 'إجراءات فريقك المهمة في اللوحة تظهر هنا.'));
      };
      const search = h('input', { type: 'search', placeholder: 'ابحث بإجراء أو منفذ…',
        'aria-label': 'بحث في سجل التدقيق' });
      let timer;
      search.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => { q = search.value.trim(); draw(); }, 300);
      });
      main.appendChild(toolbar(search));
      main.appendChild(wrap);
      await draw();
      return null;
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
    '/services': () => catalogueView('services', 'الخدمات الرقمية',
      'خدماتك ومنتجاتك الرقمية المنشورة على صفحتك.', 'services'),
    '/products': () => catalogueView('physical', 'المنتجات',
      'منتجاتك الملموسة بمخزونها وشحنها.', 'physical'),
    '/plans': () => catalogueView('plans', 'الاشتراكات',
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
    '/commands': viewCommands, '/notifications': viewNotifications,
    '/emails': viewEmails, '/forms': viewForms,
    '/referrals': viewReferrals, '/affiliate-program': viewAffiliateProgram,
    '/invoices': viewInvoices, '/payments': viewPayments,
    '/commissions': viewCommissions, '/payouts': viewPayouts,
    '/integrations': viewIntegrations, '/account': viewAccount,
    '/health': viewHealth, '/landing-performance': viewLandingPerformance,
  };
  const PARAM_ROUTES = [
    [/^\/orders\/(\d+)$/, viewRequestDetail],
    [/^\/requests\/(\d+)$/, viewRequestDetail],
    [/^\/leads\/(\d+)$/, viewLeadDetail],
    [/^\/customers\/(\d+)$/, viewCustomerDetail],
    [/^\/affiliates\/(\d+)$/, viewAffiliateDetail],
    [/^\/links\/(\d+)$/, viewLinkDetail],
    [/^\/campaigns\/(\d+)$/, viewCampaignDetail],
    [/^\/invoices\/(\d+)$/, viewInvoiceDetail],
    [/^\/payments\/(\d+)$/, viewPaymentDetail],
    [/^\/commissions\/(\d+)$/, viewCommissionDetail],
    [/^\/forms\/(\d+)$/, viewFormSubmissions],
    [/^\/settings\/([a-z-]+)$/, viewSettings],
  ];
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
    window.scrollTo(0, 0);
    for (const [re, fn] of PARAM_ROUTES) {
      const m = re.exec(path);
      if (m) { await fn(m[1]); return; }
    }
    const view = ROUTES[path] || viewOverview;
    await view();
  }
  window.addEventListener('hashchange', route);
  route();
})();
