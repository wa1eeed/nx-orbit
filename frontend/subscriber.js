/* NX Orbit subscriber panel at /app (multi-tenant SaaS).
 * Vanilla JS, no build step. DOM built with createElement/textContent only:
 * no server or user data is ever parsed as HTML.
 * The panel mirrors the super-admin dashboard, scoped to the subscriber's
 * business: overview statistics, content (blog/calendar/social/media —
 * the admin pages copied verbatim, see the content parity block),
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
  const errText = (e) => (e && ERR_AR[e.code]) || (e && e.status === 409
    ? 'تعذّر إتمام الإجراء لأن حالة السجل تغيّرت أو لا تسمح به الآن. حدّث الصفحة وراجع الحالة ثم أعد المحاولة.'
    : (e && e.message) || 'حدث خطأ غير متوقع. حاول مرة أخرى.');
  function errBox(e) {
    const details = (e && e.details && (Array.isArray(e.details) ? e.details : e.details.critical_issues)) || [];
    const ar = e && (ERR_AR[e.code] || e.status === 409);
    return h('div', { class: 'msg err', role: 'alert' }, h('strong', null, errText(e)),
      ar && e.message && e.message !== errText(e) ? h('div', { class: 'small muted nx-err-detail', dir: 'ltr' }, e.message) : null,
      details.length ? h('ul', { class: 'issues' }, details.slice(0, 20).map(d => h('li', null, String(d)))) : null);
  }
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
    contacted: 'تم التواصل', qualified: 'مؤهل', proposal: 'عرض سعر', negotiation: 'تفاوض', unqualified: 'غير مؤهل', converted: 'تحوّل إلى عميل', waiting: 'بانتظار العميل', replied: 'تم الرد', done: 'مكتمل',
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
      desc: 'Webhooks وبكسلات إعلاناتك ومدة الإسناد.' },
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
  const fld = (label, el, hint, req) => h('label', { class: 'f' }, h('span', null, label, req ? h('b', { class: 'req', 'aria-hidden': 'true' }, ' *') : null), el,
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
    // Next-publishing tiles: the admin overview cdFlows, tenant data only.
    const nx = ['blog', 'social', 'content-calendar'].some(k => moduleEnabled(k) !== false)
      ? await cdNext().catch(() => null) : null;
    if (nx) main.appendChild(cdFlows(nx, ['blog', 'blog_social', 'social']));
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
  // ==================== requests parity: copied from the admin panel ====================
  // The orders/inquiries list and request detail below are the admin pages
  // themselves (same structure, classes, element/button/chip order and
  // workflow), copied because admin.js is not loaded here. Only the API
  // base (/api/app/requests...), hash routes (#/orders), shell() arity,
  // tenant wording and the tenant's own team/Tap/mail state differ.
  // Every tenant user works requests (admin leads.write); delete/trash stay
  // owner-admin via can('settings.manage'), exactly like admin.
  const rqWrite = () => true;
  const rqAssignees = async () => (await api('GET', '/api/app/requests/assignees')).items || [];
  const rqSourceHref = (path) => pageUrl().replace(/\/$/, '') + (path === '/' ? '' : path);
  const touchText = (t) => (t ? Object.entries(t).filter(([, x]) => x && typeof x !== 'object').map(([k, x]) => `${k}=${x}`).join(' · ') || '—' : '—');
  const arNorm = (v) => String(v == null ? '' : v).toLowerCase()
    .replace(/[ً-ٰٟ]/g, '').replace(/ـ/g, '')
    .replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).trim();
  // Generic opt-in sortable/filterable table (owner 6.127). Sorting/filtering
  // act on the rows already loaded, so server filters and pagination are
  // preserved exactly; a third click on a header restores the original order.
  function sortVal(cell) {
    const raw = cell && cell.dataset && cell.dataset.sortValue != null ? cell.dataset.sortValue : (cell ? cell.textContent : '');
    const t = arNorm(raw).replace(/,/g, '');
    if (/^-?\d+(\.\d+)?$/.test(t)) return { n: parseFloat(t), t };
    const numM = t.match(/-?\d+(\.\d+)?/);
    const date = Date.parse(String(raw).trim());
    if (!isNaN(date) && /\d{4}-\d{2}-\d{2}/.test(String(raw))) return { n: date, t };
    return { n: numM && /^[^a-z\u0600-\u06ff]*-?\d/.test(t) ? parseFloat(numM[0]) : null, t };
  }
  function sortableTable(table, { filter = false, label = 'الجدول' } = {}) {
    if (!table || table.dataset.nxSortable) return table;
    const thead = table.querySelector('thead'); const tbody = table.querySelector('tbody');
    if (!thead || !tbody) return table;
    table.dataset.nxSortable = '1';
    table.classList.add('nx-sortable');
    const rows = () => [...tbody.children].filter(tr => !tr.classList.contains('empty-row')
      && !tr.classList.contains('nx-no-match') && !(tr.children.length === 1 && tr.children[0].hasAttribute('colspan')));
    rows().forEach((tr, i) => { tr.dataset.nxIdx = i; });
    let cur = { col: -1, dir: 0 };
    const heads = [...thead.querySelectorAll('th')];
    heads.forEach((th, col) => {
      const text = th.textContent.trim();
      th.dataset.label = text;
      if (!text) return;
      const arrow = h('span', { class: 'nx-sort-ar', 'aria-hidden': 'true' }, '↕');
      const btn = h('button', { class: 'nx-sort-btn', type: 'button', title: `فرز حسب ${text}`,
        'aria-label': `فرز حسب ${text}`, onclick: () => {
          const dir = cur.col === col ? (cur.dir === 1 ? -1 : cur.dir === -1 ? 0 : 1) : 1;
          cur = { col: dir ? col : -1, dir };
          heads.forEach((x, i) => { x.removeAttribute('aria-sort');
            const a = x.querySelector('.nx-sort-ar'); if (a) a.textContent = i === cur.col ? (dir === 1 ? '↑' : '↓') : '↕';
            const b = x.querySelector('.nx-sort-btn'); if (b) b.classList.toggle('on', i === cur.col); });
          if (dir) th.setAttribute('aria-sort', dir === 1 ? 'ascending' : 'descending');
          const data = rows();
          data.sort((a, b) => {
            if (!dir) return Number(a.dataset.nxIdx) - Number(b.dataset.nxIdx);
            const va = sortVal(a.children[col]); const vb = sortVal(b.children[col]);
            let c = va.n != null && vb.n != null ? va.n - vb.n : va.t.localeCompare(vb.t, 'ar');
            if (!c) c = Number(a.dataset.nxIdx) - Number(b.dataset.nxIdx);
            return c * dir;
          });
          data.forEach(tr => tbody.appendChild(tr));
          const no = tbody.querySelector('.nx-no-match'); if (no) tbody.appendChild(no);
        } }, h('span', null, text), arrow);
      clear(th).appendChild(btn);
    });
    if (!filter) return table;
    const q = h('input', { type: 'search', class: 'nx-tbl-q', placeholder: `تصفية فورية في المعروض من ${label}…`,
      'aria-label': `تصفية ${label}` });
    const count = h('span', { class: 'small muted nx-tbl-count', 'aria-live': 'polite' });
    const apply = () => {
      const toks = arNorm(q.value).split(/\s+/).filter(Boolean);
      let shown = 0;
      rows().forEach(tr => {
        const hit = !toks.length || toks.every(t => arNorm(tr.textContent).includes(t));
        tr.hidden = !hit; if (hit) shown++;
      });
      let no = tbody.querySelector('.nx-no-match');
      if (!shown && rows().length) {
        if (!no) { no = h('tr', { class: 'nx-no-match' }, h('td', { colspan: heads.length, class: 'muted' }, 'لا صفوف مطابقة للتصفية.')); tbody.appendChild(no); }
        no.hidden = false;
      } else if (no) no.hidden = true;
      count.textContent = toks.length ? `عرض ${num(shown)} من ${num(rows().length)}` : '';
    };
    q.addEventListener('input', apply);
    const clearBtn = h('button', { class: 'btn sm', type: 'button', onclick: () => { q.value = ''; apply(); q.focus(); } }, icon('x'), 'مسح');
    return h('div', { class: 'nx-tbl' }, h('div', { class: 'nx-tbl-bar' }, icon('filter'), q, count, clearBtn), table);
  }
  const CUST_ST = { active: 'نشط', inactive: 'سابق، غير نشط', blocked: 'محظور' };
  const lcHow = (sections) => h('details', { class: 'adv ct-how' }, h('summary', null, icon('info-circle'), ' كيف يعمل هذا القسم؟'),
    sections.map(([title, lines]) => h('div', { class: 'ct-how-s' }, h('b', null, title), h('ul', null, lines.map(l => h('li', null, l))))));
  const LC_DEFS = [
    'الطلب: كل إرسال نموذج واحد، برقمه الخاص NX-R، وحالته ومسؤوله ومراسلاته. طلبات الشخص نفسه متعددة.',
    'العميل المحتمل: الشخص نفسه، برقمه NX-L. ينشأ تلقائياً مع أول طلب، وطلباته التالية تنضم إلى سجله نفسه عند تطابق الجوال أو البريد.',
    'العميل: لا يوجد إلا بعد تحويل عميل محتمل، وعندها تُنشأ له فرصة تجارية. لا يتحول أحد إلى عميل تلقائياً.'];
  const LC_DELETE = [
    'الحذف هنا حذف ناعم: يختفي السجل من القوائم والإحصاءات، ويبقى في «المحذوفات» 90 يومًا للاستعادة، وبعدها تُخفى بياناته الشخصية نهائيًا ولا يمكن استعادته.',
    'الحذف متاح لصاحب صلاحية الإعدادات فقط، ويتطلب سبباً، ويُسجل في سجل التدقيق.',
    'لا تُرسل أي نسخة إلى نظام خارجي، فالحذف والاستعادة داخل المنصة فقط.'];
  const followBadge = (x) => (x.next_follow_up_at
    ? h('div', null, h('span', { class: 'badge ' + (x.follow_up_overdue ? 'rq-stale' : 'open') }, icon('bell'), x.follow_up_overdue ? ' متابعة مستحقة ' : ' متابعة ', fmtDay(x.next_follow_up_at)))
    : null);
  const deletedBanner = (x, restoreUrl, backHash) => h('div', { class: 'rq-alert in' }, icon('trash'),
    h('b', null, `هذا السجل محذوف منذ ${fmtDate(x.deleted_at)}${x.deleted_by ? ' بواسطة ' + x.deleted_by : ''}.`),
    x.delete_reason ? ` السبب: ${x.delete_reason}.` : '', ' لا يظهر في القوائم ولا الإحصاءات. يبقى قابلًا للاستعادة 90 يومًا من حذفه، ثم تُخفى بياناته الشخصية نهائيًا.',
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn sm primary', type: 'button', onclick: async () => { if (await act(() => api('POST', restoreUrl), 'استُعيد السجل')) route(); } }, 'استعادة'),
    h('a', { class: 'btn sm', href: backHash }, 'المحذوفات'));
  function deleteCard(title, lines, url, backHash, opts = {}) {
    if (!can('settings.manage')) return null;
    const reason = h('input', { type: 'text', placeholder: 'سبب الحذف (إلزامي)', maxlength: 500 });
    const out = h('div');
    return h('div', { class: opts.bare ? 'ld-delete' : 'card' }, h(opts.bare ? 'h4' : 'h3', null, icon('trash'), ' ', title), out,
      h('ul', { class: 'small muted' }, lines.map(l => h('li', null, l))), reason,
      h('button', { class: 'btn danger w-100', type: 'button', onclick: () => {
        if (!reason.value.trim()) { toast('اكتب سبب الحذف أولاً', true); return; }
        dialog(title, [h('p', null, 'الحذف للسجل الخاطئ أو المزعج أو التجريبي، وهو لصاحب صلاحية الإعدادات فقط. إن كان السجل صحيحاً لكنه منتهٍ أو متوقف، فالأرشفة أنسب: قابلة للتراجع ويعود السجل بطلب جديد.'), h('p', null, 'سيختفي السجل من القوائم والإحصاءات، ويمكن استعادته من المحذوفات خلال 90 يومًا، وبعدها تُخفى بياناته الشخصية نهائيًا. السبب: ', h('b', null, reason.value.trim()))],
          async () => { const r = await api('POST', url, { reason: reason.value.trim() }); toast('حُذف السجل'); location.hash = backHash; return r; }, 'تأكيد الحذف');
      } }, 'حذف السجل'));
  }
  const trashChip = (base, qs) => {
    if (!can('settings.manage')) return null;
    const on = qs.get('deleted') === '1';
    const q = new URLSearchParams(); if (!on) q.set('deleted', '1');
    return h('a', { class: 'btn sm' + (on ? ' primary' : ''), href: base + (q.toString() ? '?' + q : '') }, icon('trash'), on ? ' الخروج من المحذوفات' : ' المحذوفات');
  };
  const followUpCard = (x, patchUrl, reload, out) => {
    const at = h('input', { type: 'date', value: x.next_follow_up_at ? new Date(new Date(x.next_follow_up_at).getTime() + 3 * 3600e3).toISOString().slice(0, 10) : '' });
    return h('div', { class: 'card' }, h('h3', null, icon('bell'), ' موعد المتابعة القادمة'),
      h('p', { class: 'small muted' }, x.next_follow_up_at ? (x.follow_up_overdue ? `الموعد الحالي ${fmtDay(x.next_follow_up_at)} وقد حان.` : `الموعد الحالي ${fmtDay(x.next_follow_up_at)}.`) : 'لا موعد محدد. عند حلول الموعد يصلك تذكير مرة في اليوم.'),
      at,
      h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: async () => { if (await act(() => api('PATCH', patchUrl, { next_follow_up_at: at.value ? at.value + 'T09:00:00+03:00' : null }), 'حُفظ موعد المتابعة', out)) reload(); } }, 'حفظ الموعد'),
        x.next_follow_up_at ? h('button', { class: 'btn', type: 'button', onclick: async () => { if (await act(() => api('PATCH', patchUrl, { next_follow_up_at: null }), 'أُلغي موعد المتابعة', out)) reload(); } }, 'إلغاء الموعد') : null));
  };
  const RQ = {
    service: { launch: 'تطوير المنصات والأنظمة', grow: 'تحديث الأنظمة القائمة', auto: 'أتمتة العمليات', connect: 'الربط الحكومي والامتثال', scale: 'الجاهزية للاستثمار والتوسع', unsure: 'غير متأكد' },
    sector: { fintech: 'تقنية مالية', proptech: 'عقارات', healthtech: 'صحة', insurtech: 'تأمين', ecommerce: 'تجارة إلكترونية', ondemand: 'حسب الطلب', logistics: 'لوجستيات', other: 'قطاع آخر' },
    stage: { pre: 'قبل الإطلاق', live: 'منصة قائمة', invest: 'تحضير لاستثمار' },
    time: { morning: 'صباحاً', noon: 'ظهراً', afternoon: 'عصراً', evening: 'مساءً', any: 'أي وقت' },
    code: { referral_review: ['إحالة قيد المراجعة', 'under_review'], matched_existing: ['يطابق رابط المسوق', 'approved'], other_affiliate: ['لمسوق آخر (الإحالة لصاحب أول زيارة)', 'pending'], invalid: ['كود غير صالح', 'rejected'], not_tracked: ['لم يُحتسب', 'closed'] },
  };
  const rqLabel = (k, v) => (v ? (RQ[k][v] || v) : '—');
  // ---------- requests inbox (owner 6.49): every form, its source, status, notes and the email conversation ----------
  const RS = { new: 'جديد', in_progress: 'قيد المتابعة', replied: 'تم الرد', waiting: 'بانتظار العميل', done: 'مكتمل', closed: 'مغلق', spam: 'مزعج' };
  const rsBadge = (s) => h('span', { class: 'badge rq-' + s }, RS[s] || s);
  const RQ_EV = { received: ['وصل الطلب', 'inbox'], note: ['ملاحظة داخلية', 'note'], status: ['تغيير الحالة', 'arrows-exchange'], assign: ['إسناد', 'user-check'],
    email_out: ['رسالة للعميل', 'send'], email_in: ['رد من العميل', 'mail-opened'], crm: ['نسخة خارجية سابقة', 'cloud-upload'], email_event: ['حالة البريد', 'checks'],
    reminder: ['تذكير بالمتابعة', 'bell'], follow_up: ['موعد المتابعة', 'bell'], delete: ['حُذف الطلب', 'trash'], restore: ['استُعيد الطلب', 'history'], order: ['طلب شراء', 'shopping-cart'], payment: ['الدفع', 'credit-card'] };
  const ago = (v) => { if (!v) return ''; const m = Math.round((Date.now() - new Date(v)) / 60000);
    return m < 1 ? 'الآن' : m < 60 ? `قبل ${m} دقيقة` : m < 1440 ? `قبل ${Math.round(m / 60)} ساعة` : `قبل ${Math.round(m / 1440)} يوم`; };
  const srcChip = (s) => h('span', { class: 'rq-src ' + s.kind }, icon(s.kind === 'landing' ? 'rocket' : 'world'), s.label);
  // Spam false-positive release (owner 6.126 backend, surfaced 6.127): normal
  // intake creates/links the lead; no retroactive attribution is claimed.
  function releaseSpamBtn(r, after) {
    if (r.status !== 'spam' || r.deleted_at || !rqWrite()) return null;
    return h('button', { class: 'btn sm', type: 'button', onclick: (e) => { e.stopPropagation();
      dialog('تحرير طلب من المزعج', [h('p', null, 'سيُعامل هذا الطلب كطلب حقيقي: ينشأ سجل عميل محتمل أو ينضم إلى سجل قائم بنفس البريد أو الجوال، ويظهر في قائمة الطلبات كطلب جديد.'),
        h('p', { class: 'small muted' }, 'لا يُنسب الطلب بأثر رجعي إلى أي مسوق؛ الإسناد يبدأ من التواصل التالي فقط.')],
      async () => { const x = await api('POST', `/api/app/requests/${r.ref_code}/release-spam`, {});
        toast('حُرّر الطلب من المزعج وأصبح طلبًا جديدًا'); if (after) after(); return x; }, 'تحرير الطلب'); } },
      icon('inbox'), 'ليس مزعجًا — تحرير');
  }
  // ---------- NX Orbit: catalogue + purchase module in the request ----------
  const ORB_FUL = { awaiting_payment: 'بانتظار الدفع', in_progress: 'قيد التنفيذ', waiting_customer: 'بانتظار العميل', shipped: 'تم الشحن', delivered: 'تم التسليم', cancelled: 'ملغي', refunded: 'مسترجع' };
  const ORB_FUL_PHYSICAL = { ...ORB_FUL, in_progress: 'قيد التجهيز' };
  const ORB_KIND = { service: 'خدمة', digital: 'منتج رقمي', physical: 'منتج ملموس', subscription: 'اشتراك شهري', booking: 'حجز موعد' };
  const orbSar = (n) => { const v = Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); const [i, d] = v.split('.'); return `${i}${d && !/^0+$/.test(d) ? '.' + d : ''} ر.س`; };
  function orbitOrderCard(r, reload, out) {
    const o = r.order;
    if (!o) {
      if (!rqWrite()) return null;
      const servicesLocked = moduleEnabled('services') === false;
      const card = h('div', { class: 'card orb-convert' }, h('h3', null, icon('shopping-cart'), ' تحويل الاستفسار إلى طلب شراء'),
        h('p', { class: 'small muted' }, 'يبقى هذا نفس السجل ونفس المحادثة، وتظهر وحدة الخدمة والدفع داخله، ويصلك رابط دفع ترسله للعميل.'),
        servicesLocked ? h('p', { class: 'small' }, icon('lock'), ' وحدة الخدمات غير مفعلة في باقتك. ', h('a', { href: '#/billing' }, 'رقِّ باقتك لتفعيل التحويل')) : null);
      const sel = h('select', null, h('option', { value: '' }, 'اختر الخدمة…'));
      const qty = h('input', { type: 'number', min: 1, max: 20, value: 1, 'aria-label': 'الكمية' });
      const linkBox = h('div');
      api('GET', '/api/app/products').then(d => {
        const items = (d.items || []).filter(p => p.status !== 'archived');
        if (!items.length) { card.appendChild(h('p', { class: 'small' }, 'لا توجد خدمات في الكتالوج بعد. ', h('a', { href: '#/services' }, 'أضف أول خدمة'))); return; }
        for (const p of items) sel.appendChild(h('option', { value: p.slug }, `${p.name_ar} — ${orbSar(p.price_amount)}${p.status === 'draft' ? ' (مسودة)' : ''}`));
      }).catch(() => {});
      card.append(h('div', { class: 'row' }, h('span', { class: 'spacer' }, sel), qty,
        h('button', { class: 'btn primary', type: 'button', disabled: servicesLocked, onclick: async () => {
          if (!sel.value) { toast('اختر الخدمة أولاً', true); return; }
          const x = await act(() => api('POST', `/api/app/requests/${r.id}/convert-to-order`, { product_slug: sel.value, qty: Number(qty.value) || 1 }), 'حُوّل إلى طلب شراء', out);
          if (x && x.pay_url) { clear(linkBox); linkBox.append(h('p', { class: 'small' }, 'رابط الدفع للعميل (انسخه وأرسله):'),
            h('input', { type: 'text', readonly: true, class: 'ltr', value: x.pay_url, onclick: (e) => e.target.select() }),
            x.payment_enabled ? null : h('p', { class: 'small muted' }, 'الدفع الإلكتروني (Tap) غير مهيأ في متجرك بعد: الرابط يعرض الطلب، لكن العميل لن يستطيع إتمام الدفع حتى تفعّل Tap من الإعدادات.'),
            h('button', { class: 'btn sm', type: 'button', onclick: reload }, 'عرض وحدة الطلب')); }
        } }, icon('shopping-cart'), 'تحويل وإنشاء رابط دفع')), linkBox);
      return card;
    }
    const fulLabels = o.item_kind === 'physical' ? ORB_FUL_PHYSICAL : ORB_FUL;
    const card = h('div', { class: 'card orb-order' },
      h('div', { class: 'row' }, h('h3', null, icon('shopping-cart'), ' ' + (o.kind === 'subscription' ? 'طلب اشتراك' : 'طلب شراء')),
        h('span', { class: 'badge' }, ORB_KIND[o.item_kind] || o.item_kind),
        h('span', { class: 'spacer' }),
        o.paid ? h('span', { class: 'badge orb-paid' }, icon('checks'), ' مدفوع') : h('span', { class: 'badge orb-await' }, icon('clock'), ' بانتظار الدفع'),
        h('span', { class: 'badge' }, fulLabels[o.fulfillment_status] || o.fulfillment_status),
        o.converted ? h('span', { class: 'badge' }, 'محوّل من استفسار') : null));
    card.appendChild(h('div', { class: 'table-wrap' }, h('table', { class: 'orb-items' },
      h('thead', null, h('tr', null, ['الخدمة / الإضافة', 'سعر الوحدة', 'الكمية', 'الإجمالي'].map(t => h('th', null, t)))),
      h('tbody', null, o.items.map(i => h('tr', null,
        h('td', null, i.name_ar, i.kind === 'addon' ? h('span', { class: 'badge' }, 'إضافة') : null),
        h('td', null, orbSar(i.unit_price)), h('td', null, num(i.qty)), h('td', null, orbSar(i.line_total))))))));
    card.appendChild(h('dl', { class: 'rq-kv orb-totals' },
      h('dt', null, 'المبلغ قبل الضريبة'), h('dd', null, orbSar(o.subtotal)),
      h('dt', null, `ضريبة القيمة المضافة (${num(o.vat_rate)}٪)`), h('dd', null, orbSar(o.vat_amount)),
      o.shipping_fee > 0 ? [h('dt', null, 'رسوم الشحن'), h('dd', null, orbSar(o.shipping_fee))] : null,
      h('dt', null, 'الإجمالي'), h('dd', null, h('b', null, orbSar(o.total))),
      o.delivery_address ? [h('dt', null, 'عنوان التوصيل'), h('dd', null,
        [o.delivery_address.city, o.delivery_address.district, o.delivery_address.street,
         'مبنى ' + (o.delivery_address.building || ''), o.delivery_address.postal_code,
         o.delivery_address.notes].filter(Boolean).join('، '))] : null,
      o.subscription ? [h('dt', null, 'حالة الاشتراك'), h('dd', null,
        ({ awaiting_payment: 'بانتظار الدفع', active: 'فعّال', cancelled: 'ملغي', expired: 'منتهي' }[o.subscription.status] || o.subscription.status) +
        (o.subscription.current_period_end ? ' — حتى ' + fmtDate(o.subscription.current_period_end) : ''))] : null,
      o.requirements ? [h('dt', null, 'متطلبات العميل'), h('dd', { class: 'pre' }, o.requirements)] : null,
      o.latest_charge ? [h('dt', null, 'عملية Tap'), h('dd', { class: 'mono ltr' }, `${o.latest_charge.charge_id} · ${o.latest_charge.status}${o.latest_charge.mode === 'test' ? ' · تجريبية' : ''}`)] : null,
      o.paid_at ? [h('dt', null, 'وقت الدفع'), h('dd', null, fmtDate(o.paid_at))] : null,
      o.invoice_ref ? [h('dt', null, 'الفاتورة'), h('dd', { class: 'mono' }, o.invoice_ref)] : null));
    if (!o.paid) card.appendChild(h('p', { class: 'small muted' }, r.payment_enabled ? 'غير مدفوع بعد: يبقى بهدوء بانتظار الدفع، ولا يبدأ التنفيذ حتى يؤكد Tap الدفع.' : 'غير مدفوع بعد، والدفع الإلكتروني (Tap) غير مهيأ في متجرك: فعّله من الإعدادات ليستطيع العميل الدفع برابط.'));
    if (rqWrite()) {
      const ful = h('select', { 'aria-label': 'حالة التنفيذ' }, Object.entries(fulLabels).map(([k, l]) => h('option', { value: k }, l)));
      ful.value = o.fulfillment_status;
      const dnote = h('textarea', { rows: 2, placeholder: 'ملاحظة التسليم (تظهر في سجل الطلب)', value: o.delivery_note || '' });
      const durl = h('input', { type: 'url', class: 'ltr', placeholder: 'رابط التسليم (اختياري)', value: o.delivery_url || '' });
      const linkBox = h('div');
      card.append(h('div', { class: 'orb-actions' }, ful, dnote, durl,
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', type: 'button', onclick: async () => {
            const allowUnpaid = !o.paid && o.fulfillment_status === 'awaiting_payment'
              && ['in_progress', 'shipped', 'delivered'].includes(ful.value);
            if (allowUnpaid && !confirm('هذا الطلب غير مدفوع بعد. متابعة التنفيذ قبل الدفع؟')) return;
            if (await act(() => api('PATCH', `/api/app/requests/${r.id}/order`, { fulfillment_status: ful.value, delivery_note: dnote.value, delivery_url: durl.value, allow_unpaid: allowUnpaid || undefined }), 'حُفظت حالة التنفيذ والتسليم', out)) reload();
          } }, 'حفظ التنفيذ والتسليم'),
          !o.paid ? h('button', { class: 'btn', type: 'button', disabled: !r.payment_enabled,
            title: r.payment_enabled ? null : 'فعّل Tap من الإعدادات أولاً', onclick: async () => {
            const x = await act(() => api('POST', `/api/app/requests/${r.id}/payment-link`, {}), 'أُنشئ رابط دفع جديد', out);
            if (x && x.pay_url) { clear(linkBox); linkBox.append(h('p', { class: 'small' }, 'رابط الدفع الجديد للعميل:'),
              h('input', { type: 'text', readonly: true, class: 'ltr', value: x.pay_url, onclick: (e) => e.target.select() })); }
          } }, icon('link'), 'رابط دفع جديد') : null)), linkBox);
    } else if (o.delivery_note || o.delivery_url) {
      card.appendChild(h('dl', { class: 'rq-kv' },
        o.delivery_note ? [h('dt', null, 'التسليم'), h('dd', { class: 'pre' }, o.delivery_note)] : null,
        o.delivery_url ? [h('dt', null, 'رابط التسليم'), h('dd', null, h('a', { href: o.delivery_url, target: '_blank', rel: 'noopener', class: 'ltr' }, o.delivery_url))] : null));
    }
    return card;
  }
  async function viewOrders() {
    dirtyCheck = null;
    const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    const [list, st] = await Promise.all([api('GET', '/api/app/requests?' + qs), api('GET', '/api/app/requests/stats?days=30')]);
    const main = shell('الطلبات', null, [h('a', { class: 'btn', href: '/api/app/requests/export.csv?' + qs, download: '' }, 'تصدير CSV')]);
    main.append(lcHow([
      ['الطلب والعميل المحتمل والعميل', LC_DEFS],
      ['من أين تأتي الطلبات؟', [
        'كل طلب يصل من صفحتك: طلبات الشراء والاشتراكات ونموذج الاستفسار ونماذجك المخصصة.',
        'طلب الشخص المعروف ينضم إلى سجل عميله المحتمل القائم عند تطابق الجوال أو البريد، ويبقى طلباً مستقلاً برقمه وحالته ومراسلاته.',
        'داخل الطلب تجد مصدره وحملته ورحلة زيارته، ورابطاً إلى ملف العميل المحتمل، وإلى العميل إن كان محولاً.',
        'الطلبات المزعجة الآلية لا تنشئ عميلاً محتملاً ولا تظهر إلا عند تصفية «مزعج».']],
      ['المتابعة والتنبيه', [
        'الطلب الجديد بلا رد يظهر متأخراً بعد يوم عمل، وموعد المتابعة الذي تحدده بنفسك يظهر مستحقاً عند حلوله.',
        'تنبيه الطلب الجديد يصلك داخل اللوحة، وبالبريد إن كان إرسال البريد مهيأً. المستلمون وحالة البريد ظاهرون أسفل هذا الشرح، وبريد التواصل من الإعدادات ثم البريد الإلكتروني.']],
      ['الحذف والاستعادة', [...LC_DELETE, 'حذف طلب لا يمس العميل المحتمل ولا العميل ولا طلباتهما الأخرى.']]]));
    const nt = st.notify || {};
    if (!nt.mail_configured || !nt.rule_active || !(nt.recipients || []).length) {
      main.append(h('div', { class: 'rq-alert in' }, icon('mail'), h('b', null, 'تنبيه الطلب الجديد بالبريد غير مكتمل: '),
        !nt.mail_configured ? 'إرسال البريد غير مضبوط، فالتنبيه داخل اللوحة فقط ولا يصلك بريد. '
          : !nt.rule_active ? 'قاعدة تنبيه الطلب الجديد بالبريد متوقفة. ' : 'لا يوجد مستلم للتنبيه. ',
        h('a', { href: '#/settings/email' }, 'اضبطه من الإعدادات ثم البريد الإلكتروني')));
    } else {
      main.append(h('p', { class: 'small muted' }, icon('mail'), ` تنبيه الطلب الجديد يصل بالبريد إلى: ${nt.recipients.join('، ')}. تغيير المستلمين من `, h('a', { href: '#/settings/email' }, 'الإعدادات ثم البريد الإلكتروني'), '.'));
    }
    main.append(h('div', { class: 'kpi-grid rq-kpis' }, [
      kpi({ title: 'طلبات آخر 30 يوماً', ic: 'inbox', value: num(st.total), rows: [['جديدة بانتظار أول رد', num(st.new)], ['متأخرة بلا رد (أكثر من يوم عمل)', num(st.stale || 0)], ['قيد المتابعة', num(st.working)], ['مكتملة', num(st.done)], ['مفتوحة الآن (كل الفترات)', num(st.open)]] }),
      kpi({ title: 'طلبات الشراء والاستفسارات (30 يوماً)', ic: 'route', value: num(st.from_landing), rows: [['من الموقع', num(st.total - st.from_landing)], ['من عملاء سابقين', num(st.known)]] }),
      kpi({ title: 'حسب النموذج (30 يوماً)', ic: 'forms', value: num((st.by_form || []).length), rows: (st.by_form || []).slice(0, 4).map(x => [x.name, num(x.n)]) }),
    ]));
    const chip = (v, l) => { const q = new URLSearchParams(qs); q.delete('offset'); q.delete('unread'); if (v) q.set('status', v); else q.delete('status');
      return h('a', { class: 'btn sm' + ((qs.get('status') || '') === v ? ' primary' : ''), href: '#/orders?' + q }, l); };
    const uq = new URLSearchParams(); uq.set('unread', '1');
    if (st.unread_replies) main.append(h('a', { class: 'rq-alert', href: '#/orders?' + uq }, icon('mail-opened'), h('b', null, st.unread_replies === 1 ? 'رد جديد من عميل لم يُقرأ بعد' : `${num(st.unread_replies)} ردود جديدة من العملاء لم تُقرأ بعد`), h('span', { class: 'spacer' }), 'عرضها ←'));
    if (st.stale && qs.get('age') !== 'stale') main.append(h('a', { class: 'rq-alert', href: '#/orders?age=stale' }, icon('bell'), h('b', null, st.stale === 1 ? 'طلب جديد واحد مر عليه أكثر من يوم عمل دون رد' : `${num(st.stale)} طلبات جديدة مر عليها أكثر من يوم عمل دون رد`), h('span', { class: 'spacer' }), 'عرضها ←'));
    if (st.followups_due && qs.get('followup') !== 'due') main.append(h('a', { class: 'rq-alert', href: '#/orders?followup=due' }, icon('bell'), h('b', null, st.followups_due === 1 ? 'موعد متابعة طلب واحد قد حان' : `مواعيد متابعة ${num(st.followups_due)} طلبات قد حانت`), h('span', { class: 'spacer' }), 'عرضها ←'));
    const kindChip = (v, l) => { const q = new URLSearchParams(qs); q.delete('offset'); if (v) q.set('kind', v); else q.delete('kind');
      return h('a', { class: 'btn sm' + ((qs.get('kind') || '') === v ? ' primary' : ''), href: '#/orders?' + q }, l); };
    main.append(h('div', { class: 'row rq-chips' }, kindChip('', 'الكل'), kindChip('purchase', 'طلبات شراء'), kindChip('subscription', 'اشتراكات'), kindChip('inquiry', 'استفسارات'),
      h('a', { class: 'btn sm' + (qs.get('unread') ? ' primary' : ''), href: '#/orders?' + uq }, icon('mail-opened'), ` ردود جديدة (${num(st.unread_replies || 0)})`),
      chip('open', 'المفتوحة'), Object.entries(RS).map(([k, l]) => chip(k, l)), trashChip('#/orders', qs)));
    const q = h('input', { type: 'search', placeholder: 'بحث بالاسم أو الشركة أو البريد أو الجوال أو رقم الطلب', value: qs.get('q') || '' });
    const form = h('select', null, h('option', { value: '' }, 'كل النماذج'), list.forms.map(f => h('option', { value: f.key }, `${f.name} (${f.n})`)));
    form.value = qs.get('form') || '';
    const src = h('select', null, h('option', { value: '' }, 'كل المصادر'), h('option', { value: 'landing' }, 'صفحات الهبوط'), h('option', { value: 'site' }, 'صفحتي'));
    src.value = qs.get('source') || '';
    const asg = h('select', null, h('option', { value: '' }, 'كل المسؤولين'), h('option', { value: 'me' }, 'المسندة لي'), h('option', { value: 'none' }, 'بدون مسؤول'));
    asg.value = qs.get('assigned') || '';
    const age = h('select', null, h('option', { value: '' }, 'كل الأعمار'), h('option', { value: 'today' }, 'وصلت اليوم'),
      h('option', { value: 'week' }, 'آخر 7 أيام'), h('option', { value: 'older' }, 'أقدم من 7 أيام'),
      h('option', { value: 'stale' }, 'متأخرة بلا رد (جديدة منذ أكثر من يوم عمل)'));
    age.value = qs.get('age') || '';
    main.append(h('form', { class: 'card row filters rq-filters', onsubmit: (e) => { e.preventDefault();
      const n = new URLSearchParams(Object.entries({ status: qs.get('status') || '', q: q.value, form: form.value, source: src.value, assigned: asg.value, age: age.value }).filter(([, v]) => v));
      location.hash = '#/orders?' + n; } }, h('span', { class: 'spacer' }, q), form, src, asg, age, h('button', { class: 'btn', type: 'submit' }, 'تصفية')));
    const picked = new Set();
    if (rqWrite() && qs.get('deleted') !== '1' && list.items.length) {
      const bulkOut = h('div');
      const bulkSt = h('select', null, h('option', { value: '' }, 'تغيير الحالة إلى'), Object.entries(RS).map(([k, l]) => h('option', { value: k }, l)));
      const people = await rqAssignees().catch(() => []);
      const bulkAsg = h('select', null, h('option', { value: '' }, 'إسناد إلى'), h('option', { value: 'none' }, 'بدون مسؤول'), people.map(u => h('option', { value: u.id }, u.name ? `${u.name} (${u.email})` : u.email)));
      main.append(bulkOut, h('div', { class: 'card row rq-bulk' }, h('b', null, 'إجراء جماعي على المحدد:'), bulkSt, bulkAsg,
        h('button', { class: 'btn', type: 'button', onclick: async () => {
          if (!picked.size) { toast('حدد طلباً واحداً على الأقل', true); return; }
          const body = { ids: [...picked] };
          if (bulkSt.value) body.status = bulkSt.value;
          if (bulkAsg.value) body.assigned_to = bulkAsg.value === 'none' ? null : Number(bulkAsg.value);
          if (!body.status && body.assigned_to === undefined) { toast('اختر حالة أو مسؤولاً', true); return; }
          if (await act(() => api('POST', '/api/app/requests/bulk', body), 'طُبق على الطلبات المحددة', bulkOut)) route();
        } }, 'تطبيق')));
    }
    main.append(h('div', { class: 'table-wrap rq-table-wrap' }, sortableTable(h('table', { class: 'rq-table cards' },
      h('thead', null, h('tr', null, ['', 'الطلب', 'العميل', 'نوع الطلب', 'من أين', 'الحالة والمتابعة', 'الوقت'].map(t => h('th', null, t)))),
      h('tbody', null, list.items.length ? list.items.map(r => h('tr', { class: r.reply_unread_at ? 'rq-replied-row' : r.status === 'new' ? 'rq-unread' : null, onclick: (e) => { if (r.status !== 'spam' && !e.target.closest('a') && !e.target.closest('input') && !e.target.closest('button')) location.hash = `#/orders/${r.id}`; } },
        h('td', { 'data-label': 'تحديد' }, rqWrite() && qs.get('deleted') !== '1' ? h('input', { type: 'checkbox', 'aria-label': 'تحديد الطلب ' + r.ref_code, onchange: (e) => { if (e.target.checked) picked.add(r.id); else picked.delete(r.id); } }) : null),
        h('td', { 'data-label': 'الطلب' }, h('a', { href: `#/orders/${r.id}`, class: 'mono nowrap' }, r.ref_code),
          r.deleted_at ? h('div', null, h('span', { class: 'badge spam' }, 'محذوف')) : null,
          r.reply_unread_at ? h('div', null, h('span', { class: 'rq-newreply' }, icon('mail-opened'), ' رد جديد'), h('div', { class: 'small muted' }, ago(r.reply_unread_at)))
            : r.replies_in ? h('div', { class: 'small rq-reply' }, icon('mail-opened'), ` ${r.replies_in} رد`) : null),
        h('td', { 'data-label': 'العميل' }, h('div', { class: 'rq-who' }, h('span', { class: 'rq-av' }, initials(r.customer.name)),
          h('div', null, h('b', null, r.customer.name || '—'), r.customer.company ? h('div', { class: 'small muted' }, r.customer.company) : null,
            r.known_customer ? h('div', null, h('span', { class: 'badge open' }, 'عميل سابق')) : null))),
        h('td', { 'data-label': 'نوع الطلب' }, h('div', null, r.type),
          (r.kind === 'purchase' || r.kind === 'subscription') && r.order ? h('div', { class: 'orb-list-badges' },
            h('span', { class: 'badge' }, r.kind === 'subscription' ? 'اشتراك' : ({ physical: 'منتج ملموس', digital: 'منتج رقمي', booking: 'حجز', service: 'خدمة' }[r.order.item_kind] || 'طلب شراء')),
            r.order.paid ? h('span', { class: 'badge orb-paid' }, 'مدفوع') : h('span', { class: 'badge orb-await' }, 'بانتظار الدفع'),
            h('span', { class: 'badge' }, ORB_FUL[r.order.fulfillment_status] || r.order.fulfillment_status),
            h('span', { class: 'small muted' }, orbSar(r.order.total))) : h('div', null, h('span', { class: 'badge' }, 'استفسار')),
          r.message ? h('div', { class: 'small muted rq-snip' }, r.message) : null),
        h('td', { 'data-label': 'من أين' }, srcChip(r.source), h('div', { class: 'small muted' }, r.source.title)),
        h('td', { 'data-label': 'الحالة والمتابعة' }, rsBadge(r.status), (() => { const b = releaseSpamBtn(r, () => route()); return b ? h('div', { class: 'nx-spam-rel' }, b) : null; })(), r.follow_up_due ? h('div', null, h('span', { class: 'badge rq-stale' }, icon('bell'), ' متأخر بلا رد')) : null, followBadge(r),
          r.assigned_email ? h('div', { class: 'small muted' }, r.assigned_email) : null),
        h('td', { class: 'small nowrap', 'data-label': 'الوقت', 'data-sort-value': r.created_at || '' }, fmtDate(r.created_at), h('div', { class: 'muted' }, ago(r.created_at)))))
        : h('tr', null, h('td', { colspan: 7, class: 'muted' }, qs.get('deleted') === '1' ? 'لا طلبات محذوفة.' : 'لا توجد طلبات بهذه التصفية.')))), { label: 'الطلبات' })));
    const off = Number(qs.get('offset') || 0);
    if (list.total > off + list.items.length) { const n = new URLSearchParams(qs); n.set('offset', off + 50); main.appendChild(h('a', { class: 'btn', href: '#/orders?' + n }, 'التالي')); }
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

  // ==================== content parity: copied from the admin panel ====================
  // The subscriber content pages below are the admin pages themselves (same
  // structure, classes, order, dialogs and workflow), copied because admin.js
  // is not loaded here and must not be edited from this side. Only the API
  // base (/api/app/...), the hash routes, shell() arity and tenant wording
  // differ; plan/role gates stay visible as locks with an upgrade prompt.
  const clone = (v) => JSON.parse(JSON.stringify(v));
  // Admin permission names mapped onto the tenant plan + role: content/media
  // writing follows the module, approval and settings follow the role.
  const can = (p) => {
    const role = (S.me && S.me.user && S.me.user.role) || 'staff';
    const mgr = role === 'owner' || role === 'admin';
    const anyContent = ['blog', 'social', 'content-calendar'].some(k => moduleEnabled(k) !== false);
    if (p === 'content.write') return anyContent;
    if (p === 'content.approve' || p === 'content.manage') return mgr && anyContent;
    if (p === 'media.write') return moduleEnabled('media') !== false || anyContent;
    if (p === 'settings.manage') return mgr;
    if (p.startsWith('leads.') || p.startsWith('customers.')) return moduleEnabled('customers') !== false;
    if (p === 'payments.record') return mgr && moduleEnabled('finance') !== false;
    return mgr;
  };
  // Plan gate for the copied views (they build their own shell like admin):
  // a locked module shows the same lock + upgrade hero as every other page.
  const ctGate = (key) => {
    if (moduleEnabled(key) === false) { lockedView(modByKey(key)); return true; }
    return false;
  };
  const badge = (s, label) => h('span', { class: 'badge ' + s }, label || STATUS_AR[s] || s);
  async function act(fn, okMsg, slot) {
    if (slot) clear(slot);
    try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) {
      if (e.status === 401) return null;
      if (slot) { slot.appendChild(errBox(e)); if (e.code === 'money_attached' || e.code === 'on_hold') toast(errText(e), true); }
      else toast(errText(e), true);
      return null;
    }
  }
  function dialog(title, body, onOk, okLabel) {
    const err = h('div');
    const dlg = h('dialog', null, h('form', { method: 'dialog', onsubmit: async (e) => {
      e.preventDefault();
      const r = await act(() => onOk(), null, err);
      if (r !== null && r !== undefined) dlg.close();
    } }, h('div', { class: 'dlg-head' }, h('h2', null, title), h('button', { class: 'dlg-x', type: 'button', 'aria-label': 'إغلاق', onclick: () => dlg.close() }, icon('x'))),
      h('div', { class: 'dlg-body' }, err, body), h('div', { class: 'row end dlg-foot' },
      ['إغلاق', 'تم'].includes(okLabel) ? null : h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'إلغاء'), h('button', { class: 'btn primary', type: 'submit' }, okLabel || 'حفظ'))));
    dlg.addEventListener('close', () => dlg.remove());
    document.body.appendChild(dlg); dlg.showModal();
    return dlg;
  }
  async function copy(text) { try { await navigator.clipboard.writeText(text); toast('نُسخ'); } catch (_) { toast(text); } }
  function copyRow(text) { return h('div', { class: 'copyrow' }, h('div', { class: 'mono' }, text), h('button', { class: 'btn sm', type: 'button', onclick: () => copy(text) }, icon('copy'), 'نسخ')); }
  function secretInput(meta, id, ph, revealFn) {
    const set = meta && meta.set;
    const inp = h('input', { type: 'password', class: 'ltr', autocomplete: 'off', spellcheck: 'false', placeholder: ph || '' });
    const shown = h('input', { type: 'text', class: 'ltr mono sec-shown', readonly: true, value: set ? `••••••••••••••••${meta.last4 || ''}` : '', 'aria-label': 'القيمة المحفوظة' });
    const wrap = h('div', { class: 'sec-field' + (set ? ' is-set' : ' is-new') });
    Object.defineProperty(wrap, 'value', { get: () => (wrap.classList.contains('is-new') ? inp.value.trim() : ''), configurable: true });
    let timer = null;
    const hide = () => { clearTimeout(timer); shown.value = `••••••••••••••••${meta.last4 || ''}`; eyeBtn.replaceChildren(icon('eye')); eyeBtn.title = 'إظهار'; shown.type = 'text'; wrap.classList.remove('revealed'); };
    const eyeBtn = h('button', { type: 'button', class: 'btn sm sec-btn', title: 'إظهار', 'aria-label': 'إظهار المفتاح', onclick: async (e) => {
      e.preventDefault();
      if (wrap.classList.contains('revealed')) return hide();
      const pw = await askPassword(); if (!pw) return;
      const r = await act(() => revealFn ? revealFn(pw) : api('POST', '/api/app/content/connections/secrets/reveal', { id, password: pw }));
      if (!r) return;
      shown.value = r.value; wrap.classList.add('revealed'); eyeBtn.replaceChildren(icon('eye-off')); eyeBtn.title = 'إخفاء';
      timer = setTimeout(hide, 60000);
    } }, icon('eye'));
    const copyBtn = h('button', { type: 'button', class: 'btn sm sec-btn sec-copy', title: 'نسخ', onclick: async (e) => { e.preventDefault(); try { await navigator.clipboard.writeText(shown.value); toast('نُسخ'); } catch (_) { shown.select(); } } }, icon('copy'));
    const typeEye = h('button', { type: 'button', class: 'btn sm sec-btn', title: 'إظهار ما تكتب', onclick: (e) => { e.preventDefault(); inp.type = inp.type === 'password' ? 'text' : 'password'; typeEye.replaceChildren(icon(inp.type === 'password' ? 'eye' : 'eye-off')); } }, icon('eye'));
    const changeBtn = h('button', { type: 'button', class: 'btn sm', onclick: (e) => { e.preventDefault(); hide(); wrap.classList.remove('is-set'); wrap.classList.add('is-new'); inp.focus(); } }, icon('pencil'), 'تغيير');
    const cancelBtn = h('button', { type: 'button', class: 'btn sm', onclick: (e) => { e.preventDefault(); inp.value = ''; wrap.classList.remove('is-new'); wrap.classList.add('is-set'); } }, 'إلغاء');
    wrap.append(
      set ? h('div', { class: 'sec-row sec-saved' }, h('span', { class: 'sec-badge' }, icon('lock'), ' محفوظ'), shown, eyeBtn, copyBtn, changeBtn) : '',
      h('div', { class: 'sec-row sec-edit' }, inp, typeEye, set ? cancelBtn : null));
    return wrap;
  }
  function askPassword() {
    return new Promise((resolve) => {
      const pw = h('input', { type: 'password', autocomplete: 'current-password', required: true });
      let done = false;
      const dlg = dialog('تأكيد كلمة المرور', [h('p', { class: 'small muted' }, 'لإظهار مفتاح محفوظ أكّد كلمة مرور حسابك. يُسجَّل الإظهار في سجل التدقيق، ويُخفى المفتاح تلقائياً بعد دقيقة.'), fld('كلمة المرور', pw)],
        async () => { done = true; resolve(pw.value); return true; }, 'إظهار');
      const end = () => { if (!done) resolve(null); };
      if (dlg && dlg.addEventListener) dlg.addEventListener('close', end); else setTimeout(() => {}, 0);
      setTimeout(() => pw.focus(), 50);
    });
  }
  const MCP_CLIENT_AR = { muse: 'Muse', claude: 'Claude', chatgpt: 'ChatGPT', custom: 'مساعد آخر', env: 'Claude' };
  const executorScope = () => h('div', { class: 'exec-scope' },
    h('p', { class: 'small exec-scope-line' }, h('b', null, 'نطاق المنفّذ: '), 'يحدد من ينفّذ العمل المجدول فقط، ولا يمنح تحكماً بالمنصة.'),
    h('div', { class: 'exec-scope-cols' },
      h('div', null, h('span', { class: 'exec-scope-h ok' }, 'يشمل'),
        h('div', { class: 'row exec-scope-chips' }, ['مقالات المدونة', 'مشاركة المقالات', 'منشورات السوشال', 'طلبات «إنشاء الآن» ومنها صفحات الهبوط'].map(x => h('span', { class: 'ct-tag ok' }, x)))),
      h('div', null, h('span', { class: 'exec-scope-h bad' }, 'لا يشمل'),
        h('div', { class: 'row exec-scope-chips' }, ['الإعدادات', 'المستخدمون والمفاتيح', 'المالية', 'تغيير البيانات خارج صلاحيات الاتصال'].map(x => h('span', { class: 'ct-tag bad' }, x))))),
    h('p', { class: 'small muted' }, 'صلاحيات كل مساعد هي حزمة صلاحيات اتصال MCP الخاصة به، والتثبيت يقرر فقط من يستلم العمل المجدول.'));

  async function viewMedia() {
    if (ctGate('media')) return null;
    dirtyCheck = null;
    const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    const kind = qs.get('kind') || '';
    const tab = qs.get('tab') === 'orphans' && can('settings.manage') ? 'orphans' : 'displayed'; const mediaHref = (t, k) => { const p = new URLSearchParams(); p.set('tab', t); if (k) p.set('kind', k); return `#/media?${p}`; };
    const fmtBytes = (b) => (b == null ? '' : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
    const main = shell('مكتبة الصور والمقاطع', null, can('media.write') ? [h('button', { class: 'btn primary', type: 'button', onclick: uploadDialog }, icon('upload'), 'رفع ملف'),
      h('button', { class: 'btn', type: 'button', onclick: mediaDialog }, icon('link'), 'تسجيل رابط')] : null);
    // Tabs (owner 6.100): displayed files first, orphans second with purpose.
    if (can('settings.manage')) main.appendChild(h('nav', { class: 'tabs', 'aria-label': 'أقسام مكتبة الوسائط' },
      h('a', { href: mediaHref('displayed', kind), class: tab === 'displayed' ? 'on' : '', 'aria-current': tab === 'displayed' ? 'page' : null }, 'الملفات المعروضة'),
      h('a', { href: mediaHref('orphans', kind), class: tab === 'orphans' ? 'on' : '', 'aria-current': tab === 'orphans' ? 'page' : null }, 'الملفات اليتيمة')));
    const USAGE_AR = { landing: 'صفحة هبوط', site: 'صفحة أساسية', article: 'مقال', social: 'سوشال ميديا', knowledge: 'معرفة معتمدة', offers: 'صفحة العروض', product: 'منتج', service: 'خدمة', booking: 'حجز', page: 'صفحة المنشأة', design: 'تصميم الصفحة' };
    const usageTags = (m) => (m.usages && m.usages.length)
      ? h('div', { class: 'media-tags' }, m.usages.map(u =>
          h('span', { class: 'media-tag media-tag-' + u.type, title: u.ref || '' }, `${USAGE_AR[u.type] || u.type}: ${u.label}`)))
      : h('div', { class: 'media-tags' }, h('span', { class: 'media-tag media-tag-none' }, 'غير معروض حاليًا'));
    if (tab === 'displayed') {
      const list = await api('GET', '/api/app/media?limit=200&tab=displayed' + (kind ? '&kind=' + kind : ''));
      main.appendChild(h('p', { class: 'small text-secondary' },
        'الملفات المعروضة أو المعتمدة في صفحات حية. الوسم على كل ملف يوضح أين يُعرض، والملفات غير المرتبطة بأي صفحة تنتقل إلى تبويب الملفات اليتيمة.'));
      main.appendChild(h('div', { class: 'nx-row chips' }, [['', 'الكل'], ['image', 'صور'], ['video', 'فيديو'], ['document', 'مستندات']].map(([k, l]) =>
        h('a', { class: 'btn sm' + (k === kind ? ' primary' : ''), href: mediaHref(tab, k) }, l))));
      if (!list.items.length) main.appendChild(h('div', { class: 'card' }, h('div', { class: 'empty' }, icon('photo'), h('span', null, 'لا توجد ملفات معروضة بعد. ارفع أول صورة لصفحات الهبوط.'))));
      main.appendChild(h('div', { class: 'media-grid' }, list.items.map(m => h('div', { class: 'card raw media-card' },
        h('div', { class: 'media-thumb' }, m.kind === 'image'
          ? h('img', { src: m.url, alt: m.alt_ar || m.alt_en || '', loading: 'lazy',
              onerror: (e) => { e.target.replaceWith(h('span', { class: 'small' }, 'الملف غير موجود في التخزين، راجع تبويب اليتيمة')); } })
          : m.kind === 'video' ? h('video', { src: m.url, preload: 'metadata', muted: true, playsinline: true })
          : icon('file-text')),
        h('div', { class: 'media-meta' }, h('div', { class: 'media-alt' }, m.alt_ar || m.alt_en || h('span', { class: 'text-secondary' }, 'بدون نص بديل')),
          usageTags(m),
          h('div', { class: 'small text-secondary' }, [m.width ? `${m.width}×${m.height}` : null, fmtBytes(m.bytes), fmtDate(m.created_at)].filter(Boolean).join(' · ')),
          h('div', { class: 'nx-row' }, h('button', { class: 'btn sm', type: 'button', onclick: () => copy(m.url) }, icon('copy'), 'نسخ الرابط'),
            h('a', { class: 'btn sm', href: m.url, target: '_blank', rel: 'noopener' }, icon('external-link'))))))));
    } else {
      // Orphans: why they exist + deletion policy, stated plainly.
      const box = h('div', { class: 'card' }, h('h2', null, 'الملفات اليتيمة في التخزين'),
        h('p', { class: 'small' },
          'لماذا توجد؟ أثناء تطوير صفحة تُرفع صور وفيديوهات تجريبية وتُعرض في المسودة لاعتمادك. إن استُبدلت أو حُذف قسمها أو نُشرت الصفحة دونها صارت يتيمة: لا ترتبط بأي صفحة أو محتوى حي. هذا التبويب يجمعها مع السجلات المحذوفة سابقًا والملفات المفقودة من التخزين، حتى يبقى التخزين نظيفًا ولا تتراكم تجارب غير معتمدة.'),
        h('p', { class: 'small' },
          'سياسة الحذف: لا تحتاج حذفها بنفسك. اليتيم يُحذف تلقائيًا بعد 30 يومًا من صيرورته يتيمًا، ويصلك تنبيه قبل الحذف بسبعة أيام. يمكنك حذف أي ملف فورًا من هنا، أو الاحتفاظ به فيُستثنى من الحذف التلقائي. الملف المعروض في أي صفحة حية لا يُحذف أبدًا، والحديث محمي بفترة سماح 24 ساعة، وكل حذف مسجل في التدقيق.'));
      const body = h('div', null, h('p', { class: 'small muted' }, 'جارٍ الفحص…'));
      box.appendChild(body); main.appendChild(box);
      api('GET', '/api/app/media/orphans').then(rep => {
        clear(body);
        if (!rep.storage_ready) body.appendChild(h('p', { class: 'small' }, 'التخزين غير مهيأ، فلا يمكن فحص ملفات التخزين غير المسجلة أو المفقودة.'));
        if (!rep.orphans.length) { body.appendChild(h('p', { class: 'small' }, 'لا ملفات يتيمة. التخزين نظيف.')); return; }
        const checks = rep.orphans.map(o => {
          const c = h('input', { type: 'checkbox', disabled: !o.deletable ? true : null });
          return { o, c };
        });
        const stateOf = (o) => o.deleted ? 'محذوف سابقًا، سجل فقط'
          : o.missing ? (o.referenced ? 'مفقود من التخزين لكنه مرتبط بصفحة، يحتاج إصلاحًا' : 'مفقود من التخزين')
          : o.retained_at ? 'محتفظ به، مستثنى من الحذف التلقائي'
          : o.auto_delete_at ? `حذف تلقائي بعد ${o.days_left} يوم`
          : o.registered ? 'مسجل' : 'غير مسجل';
        body.appendChild(h('p', { class: 'small' }, `${rep.orphans.length} ملفًا يتيمًا (${fmtBytes(rep.total_bytes)})، منها ${rep.deletable} قابلة للحذف الآن.`));
        body.appendChild(h('div', null, checks.map(({ o, c }) => h('label', { class: 'nx-row small media-orphan-row' }, c,
          h('span', { class: 'mono ltr' }, o.url.split('/').slice(-2).join('/')),
          h('span', { class: 'media-tag ' + (o.deleted || o.missing ? 'media-tag-missing' : 'media-tag-none') }, stateOf(o)),
          o.usages && o.usages.length ? usageTags(o) : null,
          h('span', { class: 'text-secondary' }, [fmtBytes(o.bytes), `${o.age_hours} ساعة`, o.deletable ? null : 'غير قابل للحذف الآن'].filter(Boolean).join(' · '))))));
        const selected = () => checks.filter(x => x.c.checked).map(x => x.o);
        body.appendChild(h('div', { class: 'nx-row' },
          h('button', { class: 'btn danger', type: 'button', onclick: async () => {
            const sel = selected();
            if (!sel.length) { toast('اختر ملفًا واحدًا على الأقل', true); return; }
            const reason = prompt('سبب الحذف (يُسجل في التدقيق):', 'تنظيف ملفات تجريبية غير معتمدة');
            if (!reason) return;
            if (!confirm(`حذف ${sel.length} ملفًا نهائيًا من التخزين؟ لا يمكن التراجع، والملفات المرتبطة بأي صفحة حية لن تُحذف.`)) return;
            const r = await act(() => api('POST', '/api/app/media/orphans/delete', { confirm: true, reason,
              ids: sel.filter(o => o.registered).map(o => o.id), keys: sel.filter(o => !o.registered).map(o => o.key) }), 'حُذفت الملفات اليتيمة');
            if (r) { toast(`حُذف ${r.deleted.length}، وتُخطي ${r.skipped.length}`); viewMedia(); }
          } }, icon('trash'), 'حذف المحدد الآن'),
          h('button', { class: 'btn', type: 'button', onclick: async () => {
            const sel = selected().filter(o => !o.deleted);
            if (!sel.length) { toast('اختر ملفًا يتيمًا واحدًا على الأقل للاحتفاظ به', true); return; }
            const r = await act(() => api('POST', '/api/app/media/orphans/keep', {
              ids: sel.filter(o => o.registered).map(o => o.id), keys: sel.filter(o => !o.registered).map(o => o.key) }), 'احتُفظ بالملفات المحددة');
            if (r) { toast(`احتُفظ بـ${r.kept.length} ملفًا، لن تُحذف تلقائيًا`); viewMedia(); }
          } }, icon('shield-check'), 'الاحتفاظ بالمحدد')));
      }).catch(e => { clear(body); body.appendChild(h('p', { class: 'small' }, 'تعذر فحص الملفات اليتيمة: ' + e.message)); });
    }
    function uploadDialog() {
      const file = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/avif,image/svg+xml,image/gif,video/mp4,video/webm,application/pdf', required: true });
      const altAr = h('input', { type: 'text', maxlength: 200, placeholder: 'وصف ما في الصورة لمن لا يراها' });
      const altEn = h('input', { type: 'text', class: 'ltr', maxlength: 200, placeholder: 'What the image shows' });
      const prev = h('div', { class: 'upload-prev' }, icon('photo'), h('span', null, 'اختر ملفاً (حتى 25 MB): JPG، PNG، WebP، AVIF، SVG، MP4، PDF'));
      const dims = {};
      file.addEventListener('change', () => {
        const f = file.files[0]; clear(prev); dims.width = dims.height = null;
        const info = h('div', { class: 'small text-secondary' });
        if (!f) return;
        if (f.type.startsWith('image/')) {
          const rd = new FileReader(); rd.onload = () => { const img = h('img', { src: rd.result, alt: '' }); img.onload = () => { dims.width = img.naturalWidth; dims.height = img.naturalHeight; info.textContent = `${f.name} · ${img.naturalWidth}×${img.naturalHeight} · ${Math.round(f.size / 1024)} KB`; }; prev.append(img, info); }; rd.readAsDataURL(f);
        } else prev.append(icon(f.type.startsWith('video') ? 'player-play' : 'file-text'), h('span', null, `${f.name} · ${Math.round(f.size / 1024)} KB`));
      });
      dialog('رفع ملف إلى التخزين', [prev, fld('الملف', file, null, true), h('div', { class: 'nx-grid2' }, fld('النص البديل (عربي)', altAr, 'إلزامي للصور: يقرؤه قارئ الشاشة ومحركات البحث'), fld('النص البديل (English)', altEn))],
        async () => {
          const f = file.files[0]; if (!f) throw new Error('اختر ملفاً');
          const q = new URLSearchParams({ filename: f.name, alt_ar: altAr.value, alt_en: altEn.value }); if (dims.width) { q.set('width', dims.width); q.set('height', dims.height); }
          const r = await fetch('/api/app/media/upload?' + q, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': f.type || 'application/octet-stream' }, body: f });
          const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
          if (!r.ok || j.ok === false) throw new ApiError(j, r.status);
          toast('رُفع الملف'); copy(j.url); viewMedia(); return j;
        }, 'رفع');
    }
    function mediaDialog() {
      const url = h('input', { type: 'url', class: 'ltr', dir: 'ltr', required: true, maxlength: 500, placeholder: 'https://…' });
      const kind = h('select', null, [['image', 'صورة'], ['video', 'فيديو'], ['document', 'مستند']].map(([k, l]) => h('option', { value: k }, l)));
      const altAr = h('input', { type: 'text', maxlength: 200 });
      const altEn = h('input', { type: 'text', class: 'ltr', maxlength: 200 });
      const width = h('input', { type: 'number', min: 1, step: 1 });
      const height = h('input', { type: 'number', min: 1, step: 1 });
      dialog('تسجيل ملف موجود على التخزين', [fld('رابط الملف', url, null, true), fld('النوع', kind, null, true),
        h('div', { class: 'nx-grid2' }, fld('النص البديل (عربي)', altAr), fld('النص البديل (English)', altEn)),
        h('div', { class: 'nx-grid2' }, fld('العرض', width), fld('الارتفاع', height))],
        async () => {
          let u; try { u = new URL(url.value.trim()); } catch (_) { throw new Error('أدخل رابط ملف صحيحاً يبدأ بـ https://'); }
          if (u.protocol !== 'https:') throw new Error('رابط الملف يجب أن يبدأ بـ https://');
          const st = { url: u.href, kind: kind.value };
          if (altAr.value.trim()) st.alt_ar = altAr.value.trim();
          if (altEn.value.trim()) st.alt_en = altEn.value.trim();
          if (width.value) st.width = Number(width.value);
          if (height.value) st.height = Number(height.value);
          const r = await api('POST', '/api/app/media', st); toast('سُجّل الملف'); viewMedia(); return r; });
    }
  }


  // ==================== content engine: blog and social (owner 6.74) ====================
  // Two pages, each with its own tabs (the owner asked for settings as a tab of the page they control).
  const CT_ST = { planned: ['في الخطة', ''], in_progress: ['قيد الكتابة', 'info'], changes: ['يُعاد تعديله', 'warn'], review: ['ينتظر اعتمادك', 'warn'], approved: ['جاهز في الطابور', 'info'], sending: ['يُرسل الآن', 'info'], scheduled: ['مجدول', 'ok'], published: ['منشور', 'done'], failed: ['فشل', 'bad'], cancelled: ['ملغى', ''] };
  const CT_RUN = { queued: ['بانتظار المنفّذ', 'info'], fired: ['بدأ المنفّذ', 'info'], claimed: ['يعمل الآن', 'info'], done: ['اكتمل', 'ok'], skipped: ['لا يوجد عمل', ''], failed: ['لم يُنجز', 'bad'], missed: ['لم يكتمل في وقته', 'bad'] };
  const CT_CH = { twitter: ['إكس', 'x'], instagram: ['إنستقرام', 'photo'], tiktok: ['تيك توك', 'player-play'], linkedin: ['لينكدإن', 'building'], facebook: ['فيسبوك', 'users'], threads: ['ثريدز', 'message-2'] };
  const CT_CAT = { 'digital-transformation': 'التحول الرقمي', fintech: 'التقنية المالية', 'government-integration': 'الربط الحكومي', compliance: 'الامتثال وحماية البيانات', ecommerce: 'التجارة الإلكترونية', automation: 'الأتمتة', 'customer-experience': 'تجربة العملاء', logistics: 'اللوجستيات والنقل', 'business-growth': 'نمو الأعمال', 'tech-news': 'أخبار التقنية' };
  const CT_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const ctTag = (m, s) => h('span', { class: 'ct-tag ' + ((m[s] || [])[1] || '') }, (m[s] || [s])[0]);
  const ctChan = (c) => h('span', { class: 'ct-chan ' + c }, icon((CT_CH[c] || [])[1] || 'world'), (CT_CH[c] || [c])[0]);
  const RY = (v, o) => new Date(v).toLocaleString('ar-SA-u-nu-latn-ca-gregory', { timeZone: 'Asia/Riyadh', ...o });
  const ctWhen = (v) => (v ? h('bdi', null, RY(v, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })) : '—');
  const ctTime = (v) => h('bdi', { class: 'ct-time' }, RY(v, { hour: 'numeric', minute: '2-digit' }));
  const ctDay = (v) => new Date(new Date(v).getTime() + 3 * 3600e3).toISOString().slice(0, 10);
  const ctDayName = (d) => { const t = ctDay(Date.now()); const n = Math.round((Date.parse(d) - Date.parse(t)) / 864e5); const full = RY(`${d}T12:00:00+03:00`, { weekday: 'long', day: 'numeric', month: 'long' }); return n === 0 ? `اليوم، ${full}` : n === 1 ? `غداً، ${full}` : n === -1 ? `أمس، ${full}` : full; };
  // Date and time are always typed and read as Riyadh time, wherever the browser is.
  const ctLocal = (v) => (v ? new Date(new Date(v).getTime() + 3 * 3600e3).toISOString().slice(0, 16) : '');
  const ctIso = (v) => (v ? `${v}:00+03:00` : null);
  const ctAct = async (fn, msg) => { const r = await act(fn, msg); if (r) route(); return r; };
  const ctBtn = (ic, label, onclick, cls) => h('button', { class: 'btn sm ' + (cls || ''), type: 'button', onclick }, icon(ic), label);

  function ctTabs(base, tabs, cur) { return h('nav', { class: 'tabs', 'aria-label': 'أقسام الصفحة' }, tabs.map(([k, l, n]) => h('a', { href: k ? `${base}?tab=${k}` : base, class: k === cur ? 'on' : '', 'aria-current': k === cur ? 'page' : null }, l, n ? h('span', { class: 'ct-n' }, num(n)) : null))); }

  // «كيف يعمل هذا القسم؟» collapsible explanation per content page (owner, 2026-12-18):
  // professional, collapsed by default so daily work stays uncluttered.
  const ctHow = (sections) => h('details', { class: 'adv ct-how' }, h('summary', null, icon('info-circle'), ' كيف يعمل هذا القسم؟'),
    sections.map(([title, lines]) => h('div', { class: 'ct-how-s' }, h('b', null, title), h('ul', null, lines.map(l => h('li', null, l))))));
  const ctHowBlog = () => ctHow([
    ['الجدولة والتنفيذ', [
      'تُنشأ تشغيلة المدونة يومياً 05:37 بتوقيت الرياض، ويستلمها المساعد المنفّذ عند مروره المجدول، ثم يكتب المقال ويسلّمه.',
      'المنفّذ هو المساعد المثبّت في «الذكاء الاصطناعي والربط» ← اتصالات MCP، ويمكن تغييره من هناك في أي وقت.']],
    ['من أين تأتي المواضيع؟', [
      'من خطة المواضيع المحفوظة في اللوحة، وتظهر في هذه الصفحة وفي تقويم المحتوى، ويأخذ المنفّذ أقدم موضوع مخطط أولاً.',
      'إذا انتهت الخطة، يختار المنفّذ موضوعاً يبحث عنه أصحاب الأعمال في السعودية، يتحقق منه ببحث الويب، ولا يكرر مقالاً موجوداً، ويذكر اختياره في تقرير التشغيلة.',
      'لإضافة موضوع أو تعديله: زر إضافة موضوع في هذه الصفحة أو من تقويم المحتوى.']],
    ['الكتابة والنشر', [
      'يكتب المنفّذ المقال بالعربية والإنجليزية وفق الدليل التحريري المحفوظ في تبويب التعليمات، ويحفظ المسودتين في تطبيق المدونة ثم يسلّمهما عبر اللوحة.',
      'النشر تلقائي 08:00 دون مراجعة حسب الإعداد الحالي، ويمكن تغيير الاعتماد والمواعيد من تبويب الإعدادات.',
      'زر «اكتب مقالاً الآن» يطلب تشغيلة فورية من المنفّذ المثبّت بعد رسالة تأكيد تسمّيه، مع إمكان اختيار مساعد آخر لهذه المرة.']],
    ['إذا توقف المنفّذ', [
      'تبقى التشغيلة منتظرة حتى تنتهي مهلة التنبيه فتُغلق فائتة ويصلك إشعار، والموضوع يبقى في الخطة ولا يضيع.',
      'الحل تغيير المنفّذ المثبّت إلى مساعد يعمل، أو تركه لأي اتصال مؤهل يستلم العمل أولاً. المقالات المجدولة فعلاً تُنشر في موعدها حتى دون منفّذ.']]]);
  const ctHowShare = () => ctHow([
    ['ماذا يفعل هذا القسم؟', [
      'يشارك مقالات المدونة المنشورة على إنستغرام وإكس وتيك توك عبر Buffer، مقالاً واحداً في كل تشغيلة بالترتيب.',
      'التشغيلتان يومياً 10:55 و18:55 بتوقيت الرياض، ويستلمهما المساعد المنفّذ عند مروره المجدول ويجهز نصوص المشاركة وتصاميمها وفق تعليمات هذا القسم المحفوظة في تبويب التعليمات.']],
    ['الجدولة والاستبعاد', [
      'تُجدول المنشورات في Buffer بفاصل لا يقل عن 30 دقيقة عن غيرها حتى لا تتزاحم مع منشورات السوشال ميديا.',
      'يمكن استبعاد مقال من المشاركة من قائمة المقالات أسفل هذه الصفحة، ويظهر المقال التالي في الدور أعلى القائمة.',
      'زر «شارك المقال التالي» يطلب تشغيلة فورية من المنفّذ المثبّت بعد رسالة تأكيد تسمّيه، مع إمكان اختيار مساعد آخر لهذه المرة.']],
    ['إذا توقف المنفّذ', [
      'لا تُجهز مشاركات جديدة حتى يعود منفّذ، وما جُدول في Buffer يخرج في موعده. تغيير المنفّذ المثبّت من «الذكاء الاصطناعي والربط» ← اتصالات MCP.']]]);
  const ctHowSocial = () => ctHow([
    ['من يختار المواضيع؟', [
      'من خطة مواضيع السوشال في هذه الصفحة أولاً: الموضوع المستحق في يومه أو قبله، أو الذي بلا موعد، يُنفَّذ قبل ابتكار موضوع جديد، مع الالتزام بقنواته وركيزته وزاويته. الموضوع بلا قنوات محددة يصلح لأي قناة، وبعد تنفيذه يخرج من الخطة.',
      'إذا لم تغطِّ الخطة كل الأوقات، يبتكر المساعد المنفّذ الباقي كل ليلة داخل إطار دليل المحتوى المحفوظ في تبويب التعليمات.',
      'لإضافة موضوع أو تعديله أو حذفه: قسم خطة مواضيع السوشال في هذه الصفحة، أو تقويم المحتوى حيث تظهر المواضيع المؤرخة في أيامها وغير المؤرخة تحت «مواضيع بلا موعد».',
      'الإطار يشمل ركائز المحتوى ونسبها الأسبوعية، وقاعدة 80% قيمة صافية مقابل 20% كحد أقصى لذكر نشاطك دون إعلانات، وتدوير خدماتك ومنتجاتك دون تكرار الحل نفسه خلال سبعة أيام.']],
    ['الجدولة والنشر', [
      'التشغيلة ليلية 23:10 بتوقيت الرياض، يستلمها المنفّذ عند مروره ويجهز منشورات الأيام الثلاثة التالية ويجدولها في Buffer، بحد أقصى عشرة منشورات مجدولة لكل قناة.',
      'ثلاثة منشورات يومياً لكل قناة: إكس 07:45 و13:15 و21:30 أيام العمل و13:30 و17:00 و21:30 في نهاية الأسبوع، إنستغرام 13:00 و17:00 و21:00، تيك توك 17:00 و20:30 و22:30 فيديوهات عمودية فقط.',
      'التصميم والصياغة وفق الهوية البصرية وقواعد كل منصة وبوابة الجودة في الدليل، والمنشورات المجدولة والمنشورة تظهر في هذه الصفحة وفي تقويم المحتوى.']],
    ['إذا توقف المنفّذ', [
      'لا تُجهز منشورات جديدة، وما جُدول في Buffer يخرج في موعده حتى تنفد الجدولة. تغيير المنفّذ المثبّت من «الذكاء الاصطناعي والربط» ← اتصالات MCP، وزر «جهّز محتوى الآن» يطلب تشغيلة فورية منه بعد تأكيد يسمّيه.']]]);
  const ctHowCalendar = () => ctHow([
    ['ماذا يعرض التقويم؟', [
      'صورة واحدة لكل أقسام المحتوى: مواضيع المدونة والسوشال المخططة، والمقالات المجدولة والمنشورة، ومنشورات السوشال ومشاركة المقالات بحالاتها، ومنها ما ينتظر اعتمادك.',
      'الموضوع المخطط ليس محتوى مجدولاً: هو فكرة في خطة المدونة أو السوشال تنتظر يومها وينفّذها المساعد المنفّذ أولاً، أما المجدول فمحتوى جاهز بموعد نشر محدد في المدونة أو Buffer. المواضيع بلا موعد أو التي فات موعدها تظهر تحت التقويم في «مواضيع بلا موعد».']],
    ['كيف يعمل التنفيذ؟', [
      'اللوحة تنشئ التشغيلات في مواعيدها ولا تكتب بنفسها؛ المساعد المنفّذ المثبّت يستلمها عند مروره المجدول وينفذها وفق التعليمات المحفوظة في تبويب التعليمات بكل قسم.',
      'المدونة يومياً 05:37 وتنشر 08:00، ومشاركة المقالات 10:55 و18:55، والسوشال 23:10 يجهز جدول ثلاثة أيام قادمة. كل المواعيد بتوقيت الرياض.']],
    ['إذا توقف المنفّذ', [
      'تبقى التشغيلة منتظرة ثم تُغلق فائتة مع إشعار، ومواضيع المدونة والسوشال تبقى في الخطة ولا تضيع. الحل تغيير المنفّذ المثبّت من «الذكاء الاصطناعي والربط» ← اتصالات MCP أو تركه لأي اتصال مؤهل.',
      'ما جُدول فعلاً في المدونة أو Buffer يُنشر في موعده حتى لو توقف كل المساعدين. إعدادات كل قسم وتعليماته في صفحته: المدونة والسوشال من القائمة الجانبية تحت «المحتوى».']]]);

  function ctStrip(s, o, slim) {
    const last = s.last_run; const ready = (s.counts.scheduled || 0) + (s.counts.approved || 0); const run = last && ['queued', 'fired', 'claimed'].includes(last.status);
    return h('div', { class: 'kpi-grid ct-kpi' + (slim ? ' slim' : '') },
      kpi({ title: 'التشغيل القادم', ic: 'clock', value: s.enabled ? (s.next_run_at ? RY(s.next_run_at, { hour: 'numeric', minute: '2-digit' }) : '—') : 'متوقف', small: !s.enabled, foot: s.enabled ? (s.next_run_at ? ctDayName(ctDay(s.next_run_at)) : 'لا توجد مواعيد') : 'شغّله من الإعدادات', tone: s.enabled ? '' : 'attn' }),
      kpi({ title: 'ينتظر اعتمادك', ic: 'checks', value: num(s.counts.review || 0), tone: s.counts.review ? 'attn' : '', foot: s.counts.review ? 'لن يُنشر قبل موافقتك' : 'لا شيء الآن' }),
      kpi({ title: 'جاهز ومجدول', ic: 'calendar', value: num(ready), foot: s.key === 'blog_social' ? `منشور: ${num(s.counts.published || 0)}` : `في الخطة: ${num((s.counts.planned || 0) + (s.counts.changes || 0))} موضوع` }),
      kpi({ title: run ? 'التشغيل الحالي' : 'آخر تشغيل', ic: 'history', value: last ? (CT_RUN[last.status] || [last.status])[0] : 'لم يعمل بعد', small: true, foot: last ? RY(last.created_at, { weekday: 'long', hour: 'numeric', minute: '2-digit' }) : '', tone: last && ['failed', 'missed'].includes(last.status) ? 'attn' : '' }));
  }

  // Executor chooser for run-now/create buttons (owner 6.81): the pinned executor is the
  // default and is named explicitly; another eligible connection can take this run only.
  function executorChooser(o) {
    const list = (o && o.executors) || [];
    const pinned = o && o.worker && o.worker.connection_id ? Number(o.worker.connection_id) : null;
    const sel = h('select', null, list.map(e => h('option', { value: String(e.connection_id) },
      `${e.name} (${MCP_CLIENT_AR[e.client_type] || e.client_type})${Number(e.connection_id) === pinned ? '، المنفّذ المثبّت' : ''}`)));
    if (pinned && list.some(e => Number(e.connection_id) === pinned)) sel.value = String(pinned);
    const pinnedName = pinned ? ((list.find(e => Number(e.connection_id) === pinned) || {}).name || (o.worker && o.worker.name)) : null;
    const methodEl = h('p', { class: 'small' });
    const paintMethod = () => { const e = list.find(x => Number(x.connection_id) === Number(sel.value));
      methodEl.textContent = e && e.method === 'instant'
        ? `سيبدأ «${e.name}» فوراً عبر رابط التشغيل المربوط به.`
        : `سينتظر التنفيذ مرور «${e ? e.name : 'المساعد المنفّذ'}» المجدول القادم${o && o.next_pass ? `: ${RY(o.next_pass, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}` : ''}، لأنه لا رابط تشغيل مربوطاً به.`; };
    sel.addEventListener('change', paintMethod); paintMethod();
    const node = h('div', null,
      h('p', { class: 'small' }, pinnedName
        ? `سيتم التواصل مع المنفّذ المثبّت «${pinnedName}» لتنفيذ هذا الطلب. يمكنك اختيار مساعد آخر لهذا الطلب فقط من القائمة.`
        : 'لا يوجد منفّذ مثبّت حالياً. اختر المساعد الذي سيتم التواصل معه لتنفيذ هذا الطلب.'),
      list.length ? fld('المساعد المنفّذ', sel) : h('p', { class: 'msg err' }, 'لا يوجد اتصال مساعد مؤهل لتنفيذ العمل. أنشئ اتصالاً بصلاحية كتابة المحتوى أولاً.'),
      methodEl,
      h('p', { class: 'small muted' }, 'لتغيير المنفّذ المثبّت دائماً: «الذكاء الاصطناعي والربط» ← اتصالات MCP ← بطاقة «المنفّذ والمرور»، وربط رابط التشغيل من بطاقة «البدء الفوري» في الصفحة نفسها.'));
    return { node, list, value: () => (sel.value ? Number(sel.value) : null),
      name: () => { const e = list.find(x => Number(x.connection_id) === Number(sel.value)); return e ? e.name : null; } };
  }
  function ctActions(s, label, o) {
    const busy = s.last_run && ['queued', 'fired', 'claimed'].includes(s.last_run.status);
    return [h('button', { class: 'btn', type: 'button', onclick: async () => { const r = await act(() => api('POST', '/api/app/content/sync')); if (r) { toast(r.ok ? 'تم التحديث من المدونة والسوشال ميديا' : r.error, !r.ok); route(); } } }, icon('refresh'), 'تحديث'),
      can('content.write') ? h('button', { class: 'btn primary', type: 'button', disabled: busy || s.setup.length > 0, title: s.setup.length ? 'أكمل الإعداد أولاً' : null, onclick: () => {
        const ch = executorChooser(o);
        dialog(label, [ch.node], async () => {
          if (!ch.list.length) return null;
          const r = await api('POST', `/api/app/content/streams/${s.key}/run`, { token_id: ch.value() });
          toast(r.starts === 'now' ? `بدأ «${(r.executor && r.executor.name) || 'المساعد المنفّذ'}» التنفيذ الآن` : `سُجِّل الطلب لدى «${(r.executor && r.executor.name) || ch.name() || 'المساعد المنفّذ'}» وينفّذه عند مروره المجدول القادم`);
          route(); return r;
        }, 'تأكيد التنفيذ');
      } }, icon('bolt'), busy ? (s.last_run.status === 'queued' ? 'بانتظار المنفّذ' : 'يعمل الآن') : label) : null];
  }
  const ctSyncNote = (o) => (o.sync_error ? h('div', { class: 'notice' }, `تعذر التحديث: ${o.sync_error}`) : null);

  // ==================== article editor (owner 6.77) ====================
  // The article is a list of blocks. Each block keeps its own Markdown, and only a block that was touched is written again,
  // so opening and saving never changes the rest. A block the visual editor cannot show exactly is edited as text.
  const AE_LI = /^([-*+]|\d+[.)])\s+/; let aeId = 0;
  function aeSplit(md) {
    const L = String(md || '').replace(/\r\n/g, '\n').split('\n'); const out = []; let buf = []; let fence = null; const push = () => { if (buf.length) out.push(buf.join('\n').replace(/\s+$/, '')); buf = []; };
    L.forEach((l, i) => {
      const f = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(l);
      if (fence) { buf.push(l); if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2].trim()) { fence = null; push(); } return; }
      if (f) { push(); fence = f[1]; buf.push(l); return; }
      if (!l.trim()) { const n = L.slice(i + 1).find(x => x.trim()); if (buf.length && AE_LI.test(buf[0]) && n !== undefined && (/^\s{2,}\S/.test(n) || AE_LI.test(n))) buf.push(l); else push(); return; }
      if (/^#{1,6}\s/.test(l)) { push(); out.push(l.trim()); return; } buf.push(l); });
    push(); return out;
  }
  const AE_IMG = /^!\[([^\]]*)\]\(\s*([^\s)"<>]+)(?:\s+"([^"]*)")?\s*\)$/; const AE_VID = /^https?:\/\/\S+\.(mp4|webm)(\?\S*)?(\s+https?:\/\/\S+)?$/i; const AE_YT = /^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\/\S+$/;
  function aeType(raw) {
    const L = raw.split('\n'); if (/^\s{0,3}(`{3,}|~{3,})/.test(raw)) return 'raw'; if (L.length === 1 && /^#{2,4}\s+\S|^#{2,4}\s*$/.test(raw)) return 'heading'; if (AE_IMG.test(raw)) return 'image'; if (AE_VID.test(raw) || AE_YT.test(raw)) return 'video'; if (/^(-{3,}|\*{3,}|_{3,})$/.test(raw)) return 'hr';
    if (L.length > 1 && L.every(l => /^\s*\|.*\|\s*$/.test(l)) && /^\s*\|[\s:|-]+\|\s*$/.test(L[1])) return 'table'; if (L.every(l => AE_LI.test(l)) && new Set(L.map(l => /^\d/.test(l))).size === 1) return 'list'; if (L.every(l => /^>\s?/.test(l))) return 'quote';
    return /^\s*<|^#|^\s{4}/.test(raw) || L.some(l => AE_LI.test(l) || /^>|^\s*\|/.test(l)) ? 'raw' : 'text';
  }
  function aeIn(text) { // inline Markdown → nodes
    const f = document.createDocumentFragment(); const re = /\\([*`])|\*\*(?=\S)([^*]+?)\*\*|\*(?=\S)([^*]+?)\*|`([^`]+)`|\[([^\[\]]*)\]\(([^()\s]+(?:\([^()\s]*\)[^()\s]*)*)(?:\s+"([^"]*)")?\)|&lt;/g; let at = 0; let m;
    while ((m = re.exec(text))) { if (m.index > at) f.append(text.slice(at, m.index)); at = re.lastIndex;
      if (m[1]) f.append(m[1]); else if (m[2]) f.append(h('strong', null, aeIn(m[2]))); else if (m[3]) f.append(h('em', null, aeIn(m[3]))); else if (m[4]) f.append(h('code', null, m[4])); else if (m[6]) f.append(h('a', { href: m[6], title: m[7] }, aeIn(m[5]))); else f.append('<'); }
    if (at < text.length) f.append(text.slice(at)); return f;
  }
  function aeOut(node) { // nodes → inline Markdown
    let o = ''; const wrap = (t, x) => { const a = /^(\s*)([\s\S]*?)(\s*)$/.exec(x); return a[2] ? `${a[1]}${t}${a[2]}${t}${a[3]}` : x; };
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { o += n.data.replace(/\u00a0/g, ' ').replace(/[*`]/g, '\\$&').replace(/<(?=[a-zA-Z/!?])/g, '&lt;'); continue; } if (n.nodeType !== 1) continue; const x = n.tagName === 'CODE' ? '' : aeOut(n);
      if (n.tagName === 'BR') o += '\n'; else if (['STRONG', 'B'].includes(n.tagName)) o += wrap('**', x); else if (['EM', 'I'].includes(n.tagName)) o += wrap('*', x); else if (n.tagName === 'CODE') o += `\`${n.textContent}\``; else if (n.tagName === 'A' && n.getAttribute('href')) o += x.trim() ? `[${x}](${n.getAttribute('href')}${n.title ? ` "${n.title}"` : ''})` : x; else o += (n.tagName === 'DIV' || n.tagName === 'P') && o ? `\n${x}` : x;
    } return o;
  }
  const aeExact = (t) => { const d = document.createElement('div'); d.append(aeIn(t)); return aeOut(d) === t; };
  const aeCells = (l) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(x => x.trim());
  const aeLine = (x) => x.replace(/\s*\n\s*/g, ' ').trim();
  const aeSafe = (x) => x.replace(/^(#{1,6}\s|[-+]\s|>|\|)/, '\\$1').replace(/^(\d+)([.)]\s)/, '$1\\$2');

  async function uploadMedia(f, alt) {
    const q = new URLSearchParams({ filename: f.name, alt_ar: alt || '', alt_en: alt || '' });
    if (f.type.startsWith('image/')) { const url = await new Promise((r) => { const x = new FileReader(); x.onload = () => r(x.result); x.readAsDataURL(f); }); await new Promise((r) => { const i = new Image(); i.onload = () => { q.set('width', i.naturalWidth); q.set('height', i.naturalHeight); r(); }; i.onerror = r; i.src = url; }); }
    const r = await fetch('/api/app/media/upload?' + q, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': f.type || 'application/octet-stream' }, body: f }); const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` })); if (!r.ok || j.ok === false) throw new ApiError(j, r.status); return j;
  }
  /** Pick a file from the library or upload one → done({ url, alt }). */
  function pickMedia(kind, done) {
    const grid = h('div', { class: 'ae-pick' }, h('p', { class: 'muted small' }, 'جارٍ التحميل…')); const alt = h('input', { type: 'text', maxlength: 200, placeholder: kind === 'image' ? 'وصف قصير لما في الصورة' : 'وصف قصير للفيديو' }); const file = h('input', { type: 'file', accept: kind === 'image' ? 'image/jpeg,image/png,image/webp' : 'video/mp4,video/webm' });
    const take = (x) => { dlg.close(); done(x); };
    const dlg = dialog(kind === 'image' ? 'اختر صورة' : 'اختر فيديو', [can('media.write') ? h('div', { class: 'ae-up' }, h('div', { class: 'nx-grid2' }, fld('رفع ملف جديد', file), fld('الوصف (النص البديل)', alt, 'يقرؤه قارئ الشاشة ومحركات البحث')), ctBtn('upload', 'رفع واستخدام', async () => { const f = file.files[0]; if (!f) { toast('اختر ملفاً أولاً', true); return; } if (kind === 'image' && !alt.value.trim()) { toast('اكتب وصف الصورة', true); alt.focus(); return; } const r = await act(() => uploadMedia(f, alt.value.trim()), 'رُفع الملف'); if (r) take({ url: r.url, alt: alt.value.trim() }); }, 'primary')) : null, grid], async () => true, 'إغلاق');
    api('GET', `/api/app/media?kind=${kind}&tab=displayed&limit=60`).then(r => grid.replaceChildren(...(r.items.length ? r.items.map(m => h('button', { type: 'button', class: 'ae-pk', title: m.alt_ar || '', onclick: () => take({ url: m.url, alt: m.alt_ar || m.alt_en || '' }) }, kind === 'image' ? h('img', { src: m.url, alt: m.alt_ar || '', loading: 'lazy' }) : h('span', null, icon('player-play'), m.alt_ar || m.url.split('/').pop()))) : [h('p', { class: 'muted small' }, 'المكتبة فارغة. ارفع أول ملف.')]))).catch(() => grid.replaceChildren(h('p', { class: 'muted small' }, 'المكتبة غير متاحة لحسابك.')));
  }
  function ctNewArticle() {
    const t = h('input', { type: 'text', required: true, maxlength: 200, placeholder: 'كيف تختار بوابة دفع لمتجرك؟' }); const s = h('input', { type: 'text', class: 'ltr', dir: 'ltr', required: true, maxlength: 80, pattern: '[a-z0-9]+(-[a-z0-9]+)*', placeholder: 'payment-gateway-guide' }); const c = h('select', { required: true }, h('option', { value: '' }, 'اختر'), Object.entries(CT_CAT).map(([k, v]) => h('option', { value: k }, v)));
    dialog('مقال جديد أكتبه بنفسي', [fld('العنوان', t, null, true), fld('الرابط بالإنجليزية', s, 'كلمات إنجليزية بينها شرطة. يظهر في عنوان الصفحة ولا يُفضّل تغييره بعد النشر.', true), fld('التصنيف', c, null, true)], async () => { const r = await api('POST', '/api/app/content/articles', { title: t.value, slug: s.value, category: c.value }); location.hash = `#/blog/article/${r.slug}`; return r; }, 'ابدأ الكتابة');
  }
  const AE_MISS = { description: 'الوصف في قوقل', summary: 'الملخص', cover: 'صورة الغلاف', text: 'نص المقال' };

  async function viewArticle(slug) {
    if (ctGate('blog')) return null;
    dirtyCheck = null; let st = await api('GET', `/api/app/content/articles/${slug}`); const qs = new URLSearchParams(location.hash.split('?')[1] || ''); let lang = qs.get('lang') === 'en' ? 'en' : st.langs.ar ? 'ar' : 'en';
    const main = shell('محرر المقال', null, [h('a', { class: 'btn', href: '#/blog' }, icon('arrow-right'), 'المدونة')]); main.classList.add('ct-page', 'ae'); const W = {}; // W[lang] = working copy
    const load = (l, src) => { const v = src || st.langs[l] || { fields: { title: '', category: (st.langs.ar || st.langs.en).fields.category, cover: (st.langs.ar || st.langs.en).fields.cover }, body: '' }; W[l] = { f: clone(v.fields), b: aeSplit(v.body).map(raw => ({ id: ++aeId, raw })) }; return W[l]; };
    const body = (w) => w.b.map(x => x.raw).filter(x => x.trim()).join('\n\n'); const snap = (w) => JSON.stringify([w.f, body(w)]); for (const l of ['ar', 'en']) { load(l); W[l].saved = snap(W[l]); }
    const dirty = (l) => snap(W[l]) !== W[l].saved; dirtyCheck = () => dirty('ar') || dirty('en'); const key = (l) => `nxart:${tenantOf().slug || ''}:${slug}:${l}`; const keep = (fn, d) => { try { return fn(); } catch (_) { return d; } };
    const ro = !st.can_write || st.busy || false; const hist = []; let focus = null; let timer = null;
    const root = h('div'); main.appendChild(root); const w = () => W[lang]; const cur = () => st.langs[lang]; const published = () => cur() && cur().status === 'published'; const locked = () => ro || (published() && !st.can_publish);

    // ---- what is still missing, counted while writing ----
    const checks = () => { const f = w().f; const t = body(w()); const r = st.rules; const links = [...t.matchAll(/\]\((https?:\/\/[^)\s]+|\/[^)\s]+)/g)].map(m => m[1]).filter(u => !u.startsWith(st.media_url)); const inside = links.filter(u => u.startsWith('/') || u.startsWith(pageUrl())); const imgs = [...t.matchAll(/!\[([^\]]*)\]\(/g)]; const words = t.replace(/[#>*_`|-]/g, ' ').split(/\s+/).filter(Boolean).length; const all = [f.title, f.description, f.summary, ...(f.takeaways || []), ...(f.faq || []).flatMap(x => [x.q, x.a]), t].join('\n'); const bad = (r.forbidden_words || []).find(x => x && all.toLowerCase().includes(x.toLowerCase())); const dl = (f.description || '').length;
      return [[f.title && f.title.length <= 70, `العنوان واضح وأقل من 70 حرفاً (${num((f.title || '').length)})`], [dl >= 110 && dl <= 170, `وصف قوقل بين 110 و170 حرفاً (${num(dl)})`], [!!f.summary, 'ملخص يجيب عن السؤال الرئيسي'], [f.cover && f.coverAlt, 'غلاف مع وصفه'], [words >= r.min_words, `${num(r.min_words)} كلمة على الأقل (${num(words)})`], [imgs.length >= 2 && imgs.every(m => m[1].trim()), `صورتان داخل المقال مع وصفهما (${num(imgs.length)})`], [new Set(links.filter(u => !inside.includes(u))).size >= r.min_sources, `مصادر خارجية: ${num(r.min_sources)} على الأقل`], [inside.length >= 2, `رابطان لصفحات الموقع (${num(inside.length)})`], [(f.takeaways || []).length >= 3, 'ثلاث نقاط رئيسية'], [(f.faq || []).length >= 3, 'ثلاثة أسئلة شائعة'], [!/[–—]/.test(all) && !bad, bad ? `احذف العبارة الممنوعة: ${bad}` : 'بدون شرطات طويلة']]; };
    const scoreBox = h('div'); const bar = h('div', { class: 'ae-bar' });
    const paintScore = () => { const c = checks(); const ok = c.filter(x => x[0]).length; const p = Math.round(ok / c.length * 100); const svg = cdRing({}, ok === c.length ? 'circle-check' : 'clipboard-list'); const ring = document.createElementNS(SVGNS, 'circle'); for (const [k, v] of Object.entries({ cx: 20, cy: 20, r: 17, fill: 'none', pathLength: 100, class: 'fg', 'stroke-dasharray': 100, 'stroke-dashoffset': 100 - p, transform: 'rotate(-90 20 20)' })) ring.setAttribute(k, String(v)); svg.firstChild.appendChild(ring);
      const left = c.filter(x => !x[0]); scoreBox.replaceChildren(h('div', { class: 'ae-score' }, svg, h('div', null, h('b', null, ok === c.length ? 'المقال جاهز' : `الجاهزية ${num(p)}%`), h('span', { class: 'small muted' }, left.length ? `بقي ${num(left.length)} من ${num(c.length)}` : 'كل الفحوصات مكتملة'))), ...(left.length ? [h('ul', { class: 'ae-checks' }, left.map(x => h('li', null, icon('point'), x[1])))] : [])); };
    const changed = () => { paintBar(); clearTimeout(timer); timer = setTimeout(() => { paintScore(); if (dirty(lang)) keep(() => localStorage.setItem(key(lang), JSON.stringify({ at: Date.now(), base: cur() ? cur().base : null, f: w().f, body: body(w()) }))); else keep(() => localStorage.removeItem(key(lang))); }, 500); };
    const mark = () => { const s = JSON.stringify([w().f, w().b.map(x => x.raw)]); if (hist[hist.length - 1] !== s) { hist.push(s); if (hist.length > 60) hist.shift(); } };
    const undo = () => { const now = JSON.stringify([w().f, w().b.map(x => x.raw)]); let s = hist.pop(); while (s === now) s = hist.pop(); if (!s) { toast('لا يوجد ما يُتراجع عنه'); return; } const [f, b] = JSON.parse(s); w().f = f; w().b = b.map(raw => ({ id: ++aeId, raw })); draw(); };

    // ---- blocks ----
    const doc = h('div', { class: 'ae-doc' });
    const edit = (tag, cls, md, save, o = {}) => { const el = h(tag, { class: `ae-e ${cls || ''}`, contenteditable: locked() ? null : 'true', role: 'textbox', 'data-ph': o.ph, 'aria-label': o.label || o.ph || 'نص' }); el.append(aeIn(md)); let first = true;
      el.addEventListener('focus', () => { first = true; }); el.addEventListener('beforeinput', () => { if (first) { mark(); first = false; } }); el.addEventListener('input', () => { if (!el.textContent.trim() && !el.querySelector('br')) clear(el); save(aeOut(el)); changed(); }); el.addEventListener('click', (e) => { if (e.target.closest('a')) e.preventDefault(); });
      el.addEventListener('paste', (e) => { e.preventDefault(); const t = e.clipboardData.getData('text/plain').replace(/\r\n/g, '\n'); const parts = t.split(/\n{2,}/).map(x => x.trim()).filter(Boolean); document.execCommand('insertText', false, o.split ? (parts[0] || '') : t.replace(/\s*\n\s*/g, ' ')); if (o.split && parts.length > 1) { mark(); const i = w().b.indexOf(o.block); w().b.splice(i + 1, 0, ...parts.slice(1).map(x => ({ id: ++aeId, raw: aeSafe(x.replace(/[*`]/g, '\\$&').replace(/<(?=[a-zA-Z/!?])/g, '&lt;')) }))); drawDoc(); changed(); } });
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && o.enter) { e.preventDefault(); o.enter(el); } else if (e.key === 'Enter' && e.shiftKey && o.split) { e.preventDefault(); document.execCommand('insertLineBreak'); } else if (e.key === 'Backspace' && o.split && !el.textContent) { e.preventDefault(); drop(o.block, true); } }); return el; };
    const tail = (el) => { const s = window.getSelection(); if (!s.rangeCount) return ''; const r = s.getRangeAt(0); r.deleteContents(); const e = document.createRange(); e.selectNodeContents(el); e.setStart(r.endContainer, r.endOffset); const d = document.createElement('div'); d.append(e.extractContents()); return aeOut(d).trim(); };
    const insert = (raws, after) => { mark(); const at = after ? w().b.indexOf(after) + 1 : focus && w().b.includes(focus) ? w().b.indexOf(focus) + 1 : w().b.length; const nb = raws.map(raw => ({ id: ++aeId, raw })); w().b.splice(at, 0, ...nb); drawDoc(nb[0]); changed(); };
    const drop = (b, back) => { mark(); const i = w().b.indexOf(b); w().b.splice(i, 1); drawDoc(back && i ? w().b[i - 1] : null, true); changed(); };
    const shift = (b, d) => { const i = w().b.indexOf(b); if (i + d < 0 || i + d >= w().b.length) return; mark(); w().b.splice(i, 1); w().b.splice(i + d, 0, b); drawDoc(b); changed(); };
    const rawBox = (b, why) => { const t = h('textarea', { class: 'ae-raw', rows: Math.min(18, b.raw.split('\n').length + 1), dir: 'auto', value: b.raw, readonly: locked(), onfocus: mark, oninput: () => { b.raw = t.value; changed(); } }); return h('div', null, h('p', { class: 'small muted' }, why || 'تنسيق خاص، يُعدَّل كنص.'), t); };
    const blockBody = (b) => { const t = b.kind || aeType(b.raw); const set = (v) => { b.raw = v; };
      if (t === 'heading') { const m = /^(#{2,4})\s*(.*)$/.exec(b.raw); let lv = m[1]; if (!aeExact(m[2])) return rawBox(b); const el = edit(`h${lv.length}`, '', m[2], (x) => set(`${lv} ${aeLine(x)}`), { ph: lv.length === 2 ? 'عنوان رئيسي' : 'عنوان فرعي', enter: () => insert([''], b) }); return el; }
      if (t === 'text') { if (!aeExact(b.raw)) return rawBox(b, 'فقرة فيها تنسيق خاص، تُعدَّل كنص.'); return edit('p', '', b.raw, (x) => set(aeSafe(x.trim())), { ph: 'اكتب هنا…', split: true, block: b, enter: (el) => { mark(); const rest = tail(el); set(aeSafe(aeOut(el).trim())); insert([rest ? aeSafe(rest) : ''], b); } }); }
      if (t === 'quote') { const x = b.raw.split('\n').map(l => l.replace(/^>\s?/, '')).join('\n'); if (!aeExact(x)) return rawBox(b); return edit('blockquote', '', x, (v) => set(v.trim().split('\n').map(l => `> ${l}`.trim()).join('\n')), { ph: 'اقتباس', enter: () => insert([''], b) }); }
      if (t === 'list') { const L = b.raw.split('\n'); const num1 = /^\d/.test(L[0]); const mk = num1 ? null : L[0][0]; const its = L.map(l => l.replace(AE_LI, '')); if (!its.every(aeExact)) return rawBox(b); const box = h(num1 ? 'ol' : 'ul', { class: 'ae-list' }); const write = () => { b.raw = [...box.children].map((li, i) => `${num1 ? `${i + 1}.` : mk} ${aeLine(aeOut(li.firstChild))}`).join('\n'); };
        const row = (md) => { const li = h('li'); const el = edit('div', '', md, write, { ph: 'نقطة', enter: (x) => { if (!x.textContent.trim()) { mark(); if (box.children.length > 1) { li.remove(); write(); } insert([''], b); return; } mark(); const n = row(tail(x)); li.after(n); write(); changed(); n.firstChild.focus(); } }); el.addEventListener('keydown', (e) => { if (e.key === 'Backspace' && !el.textContent && box.children.length > 1) { e.preventDefault(); mark(); const p = li.previousElementSibling || li.nextElementSibling; li.remove(); write(); changed(); p.firstChild.focus(); } }); li.append(el); return li; }; its.forEach(x => box.append(row(x))); return box; }
      if (t === 'table') { let R = b.raw.split('\n').map(aeCells); const n = R[0].length; if (!R.every(r => r.length === n) || !R.flat().every(aeExact)) return rawBox(b, 'جدول بتنسيق خاص، يُعدَّل كنص.'); let sep = R[1]; const line = b.raw.split('\n')[1]; R = [R[0], ...R.slice(2)]; const box = h('div', { class: 'ae-tbl' }); let at = [0, 0]; const write = () => { const row = (r) => `| ${r.join(' | ')} |`; b.raw = [row(R[0]), sep.join() === aeCells(line).join() ? line : row(sep), ...R.slice(1).map(row)].join('\n'); };
        const paint = () => box.replaceChildren(h('table', null, h('tbody', null, R.map((r, i) => h('tr', null, r.map((c, j) => { const el = edit(i ? 'td' : 'th', '', c, (x) => { R[i][j] = aeLine(x).replace(/(?<!\\)\|/g, '\\|'); write(); }, { ph: i ? '' : 'عنوان', label: `صف ${i + 1} عمود ${j + 1}` }); el.addEventListener('focus', () => { at = [i, j]; }); return el; }))))), ...(locked() ? [] : [h('div', { class: 'row ae-tools' }, [['plus', 'صف', () => R.splice(at[0] + 1, 0, sep.map(() => ''))], ['plus', 'عمود', () => { R.forEach(r => r.splice(at[1] + 1, 0, '')); sep.splice(at[1] + 1, 0, '---'); }], ['x', 'حذف الصف', () => { if (at[0] && R.length > 2) R.splice(at[0], 1); else toast('لا يمكن حذف هذا الصف', true); }], ['x', 'حذف العمود', () => { if (sep.length > 2) { R.forEach(r => r.splice(at[1], 1)); sep.splice(at[1], 1); at[1] = 0; } else toast('أقل عدد عمودان', true); }]].map(([ic, l, fn]) => ctBtn(ic, l, () => { mark(); fn(); write(); paint(); changed(); })))])); paint(); return box; }
      if (t === 'image') { let [, alt, url, cap] = AE_IMG.exec(b.raw); const clean = (x) => x.replace(/[\[\]"]/g, '').trim(); const write = () => { b.raw = `![${clean(alt)}](${url}${cap && clean(cap) ? ` "${clean(cap)}"` : ''})`; }; const img = h('img', { src: url, alt, loading: 'lazy' }); const i1 = h('input', { type: 'text', value: alt, placeholder: 'وصف الصورة لمن لا يراها', disabled: locked(), onfocus: mark, oninput: () => { alt = i1.value; write(); changed(); } }); const i2 = h('input', { type: 'text', value: cap || '', placeholder: 'تعليق يظهر تحت الصورة (اختياري)', disabled: locked(), onfocus: mark, oninput: () => { cap = i2.value; write(); changed(); } });
        return h('figure', { class: 'ae-fig' }, img, locked() ? null : ctBtn('photo', 'استبدال', () => pickMedia('image', (m) => { mark(); url = m.url; if (m.alt) { alt = m.alt; i1.value = alt; } img.src = url; write(); changed(); })), h('div', { class: 'nx-grid2' }, i1, i2)); }
      if (t === 'video') { const u = b.raw.split(/\s+/)[0]; return h('div', { class: 'ae-fig' }, AE_VID.test(b.raw) ? h('video', { src: u, controls: true, preload: 'metadata' }) : h('a', { class: 'ae-yt', href: u, target: '_blank', rel: 'noopener' }, icon('player-play'), 'فيديو يوتيوب: ', h('bdi', null, u))); }
      if (t === 'hr') return h('hr'); return rawBox(b);
    };
    const blockEl = (b) => h('div', { class: 'ae-b', 'data-id': b.id, onfocusin: () => { focus = b; } }, locked() ? null : h('div', { class: 'ae-ctl' }, [['chevron-up', 'تحريك لأعلى', () => shift(b, -1)], ['chevron-down', 'تحريك لأسفل', () => shift(b, 1)], ['trash', 'حذف', () => drop(b)]].map(([ic, l, fn]) => h('button', { type: 'button', title: l, 'aria-label': l, onclick: fn }, icon(ic)))), blockBody(b));
    const drawDoc = (to, end) => { if (!w().b.length) w().b.push({ id: ++aeId, raw: '' }); doc.replaceChildren(...w().b.map(blockEl)); if (to) { const el = doc.querySelector(`[data-id="${to.id}"] [contenteditable],[data-id="${to.id}"] textarea,[data-id="${to.id}"] input`); if (el) { el.focus(); if (end && el.isContentEditable) { const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); } } } };

    // ---- toolbar ----
    const inText = () => { const s = window.getSelection(); const n = s.rangeCount && s.anchorNode; const el = n && (n.nodeType === 1 ? n : n.parentElement); return el && el.closest('.ae-e') && doc.contains(el) ? el : null; };
    const cmd = (c) => { if (!inText()) { toast('حدد النص أولاً', true); return; } document.execCommand(c); };
    const linkIt = () => { const el = inText(); const s = window.getSelection(); const a = el && el.closest('a'); if (!el || (s.isCollapsed && !a)) { toast('حدد الكلمات التي تريد ربطها', true); return; } const r = s.getRangeAt(0).cloneRange(); if (a) r.selectNodeContents(a); const host = el.closest('.ae-e');
      const u = h('input', { type: 'text', class: 'ltr', dir: 'ltr', value: a ? a.getAttribute('href') : '', placeholder: `https://… أو /${lang}/services/` }); const back = () => { host.focus(); s.removeAllRanges(); s.addRange(r); };
      const d = dialog('رابط', [fld('العنوان', u, 'صفحة من موقعك تبدأ بـ / أو رابط كامل لمصدر خارجي. اتركه فارغاً لإزالة الرابط.')], async () => { const v = u.value.trim(); if (v && !/^(https?:\/\/[^\s"'<>]+|\/(?!\/)[^\s"'<>]*|#\S+|mailto:\S+)$/i.test(v)) throw new Error('اكتب رابطاً كاملاً يبدأ بـ https:// أو صفحة تبدأ بـ /'); d.addEventListener('close', () => { back(); mark(); if (v) document.execCommand('createLink', false, v); else document.execCommand('unlink'); host.dispatchEvent(new Event('input')); }, { once: true }); return true; }, 'حفظ الرابط'); u.focus(); };
    const tools = () => h('div', { class: 'ae-tb', role: 'toolbar', 'aria-label': 'أدوات التحرير' }, [['عريض', 'B', () => cmd('bold')], ['مائل', 'I', () => cmd('italic')]].map(([l, x, fn]) => h('button', { type: 'button', title: l, 'aria-label': l, class: 'ae-t' + x, onmousedown: (e) => e.preventDefault(), onclick: fn }, x)), h('button', { type: 'button', title: 'رابط', 'aria-label': 'رابط', onmousedown: (e) => e.preventDefault(), onclick: linkIt }, icon('link')), h('i', { class: 'ae-sep' }),
      [['plus', 'فقرة', () => insert([''])], ['tag', 'عنوان', () => insert(['## '])], ['photo', 'صورة', () => pickMedia('image', (m) => insert([`![${(m.alt || '').replace(/[\[\]"]/g, '')}](${m.url})`]))], ['list-details', 'قائمة', () => insert(['- '])], ['layout-grid', 'جدول', () => insert(['| البند | التفاصيل |\n| --- | --- |\n|  |  |\n|  |  |'])], ['message-2', 'اقتباس', () => insert(['> '])], ['player-play', 'فيديو', () => pickMedia('video', (m) => insert([m.url]))]].map(([ic, l, fn]) => h('button', { type: 'button', onclick: fn }, icon(ic), h('span', null, l))), h('span', { class: 'spacer' }), h('button', { type: 'button', onclick: undo }, icon('history'), h('span', null, 'تراجع')));

    // ---- save, preview, publish ----
    const reload = async (r) => { st = r; const other = lang === 'ar' ? 'en' : 'ar'; const held = dirty(other) ? W[other] : null; load(lang); W[lang].saved = snap(W[lang]); keep(() => localStorage.removeItem(key(lang))); if (!held) { load(other); W[other].saved = snap(W[other]); } draw(); };
    const save = async () => { const r = await act(() => api('PUT', `/api/app/content/articles/${slug}/${lang}`, { base: cur() ? cur().base : null, fields: w().f, body: body(w()) }), null); if (!r) return false; const live = cur() && cur().live; await reload(r); toast(live ? 'حُفظ وظهر في الموقع' : 'حُفظ'); return true; };
    const saveAsk = () => (cur() && cur().live && !confirm('المقال منشور، وسيظهر التعديل للزوار مباشرة. النسخة الحالية تبقى في النسخ السابقة. متابعة؟') ? false : save());
    const preview = async () => { const t = window.open('', '_blank'); const r = await act(() => api('POST', `/api/app/content/articles/${slug}/${lang}/preview`, { fields: w().f, body: body(w()) })); if (!r) { if (t) t.close(); return; } if (t) { t.opener = null; t.location = r.url; } else location.assign(r.url); };
    const publish = () => { const now = h('input', { type: 'radio', name: 'pw', checked: true }); const later = h('input', { type: 'radio', name: 'pw' }); const at = h('input', { type: 'datetime-local', value: ctLocal((st.item && st.item.publish_at && new Date(st.item.publish_at) > new Date() && st.item.publish_at) || `${ctDay(Date.now() + 864e5)}T${st.rules.publish_time}:00+03:00`), onfocus: () => { later.checked = true; } }); const left = checks().filter(x => !x[0]); const ls = ['ar', 'en'].filter(l => st.langs[l] || dirty(l));
      dialog('نشر المقال', [left.length ? h('div', { class: 'notice' }, h('b', null, `بقي ${num(left.length)} من فحوصات الجاهزية`), h('ul', { class: 'small' }, left.slice(0, 5).map(x => h('li', null, x[1])))) : null, h('p', { class: 'small muted' }, ls.length === 2 ? 'تُنشر النسختان العربية والإنجليزية معاً.' : `تُنشر النسخة ${ls[0] === 'ar' ? 'العربية' : 'الإنجليزية'} فقط، لأن الأخرى غير موجودة.`), h('label', { class: 'check' }, now, h('span', null, 'الآن')), h('label', { class: 'check' }, later, h('span', null, 'في موعد محدد (توقيت الرياض)')), at], async () => {
        for (const l of ['ar', 'en']) if (dirty(l)) { const keepLang = lang; lang = l; const okSave = await save(); lang = keepLang; if (!okSave) throw new Error('احفظ التعديلات أولاً'); }
        try { const r = await api('POST', `/api/app/content/articles/${slug}/publish`, later.checked ? { publish_at: ctIso(at.value) } : {}); toast(later.checked ? 'جُدول المقال' : 'نُشر المقال'); await reload(r); return r; } catch (e) { if (e.code === 'incomplete') throw new Error(`أكمل أولاً: ${(e.details || []).map(x => { const [l, k] = x.split('.'); return `${AE_MISS[k] || k} (${l === 'ar' ? 'العربي' : 'الإنجليزي'})`; }).join('، ')}`); throw e; } }, 'نشر'); };
    const useCopy = (l, x) => { mark(); lang = l; const keepF = W[l].f; const s = W[l].saved; load(l, { fields: { ...keepF, ...x.fields }, body: x.body }); W[l].saved = s; draw(); changed(); };
    const versions = async () => { const r = await act(() => api('GET', `/api/app/content/articles/${slug}/${lang}/versions`)); if (!r) return; const l = lang; const when = (v) => { const m = /^(\d{4})-?(\d\d)-?(\d\d)T(\d\d)-?(\d\d)/.exec(v.version); return m ? RY(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00Z`, { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) : v.version; };
      const d = dialog('النسخ السابقة', r.items.length ? h('div', { class: 'ct-list' }, r.items.map(v => { const box = h('div', { class: 'ct-run-b' }); return h('details', { class: 'ct-run', ontoggle: async (e) => { if (!e.target.open || box.firstChild) return; box.append('جارٍ التحميل…'); const x = await act(() => api('GET', `/api/app/content/articles/${slug}/${l}/versions/${v.version}`)); if (!x) return; box.replaceChildren(h('p', { class: 'small muted' }, 'الأخضر موجود في تلك النسخة، والأحمر موجود الآن.'), ctDiff(body(W[l]), x.body), ctBtn('repeat', 'استخدم هذه النسخة', () => { d.close(); useCopy(l, x); toast('صارت في المحرر. راجعها ثم احفظ'); }, 'primary')); } }, h('summary', null, h('b', null, h('bdi', null, when(v)))), box); })) : h('p', { class: 'muted' }, 'تظهر هنا نسخة من المقال قبل كل حفظ.'), async () => true, 'إغلاق'); };
    const ask = () => { const missing = !cur(); const t = h('textarea', { rows: 4, dir: 'rtl', value: missing ? `اكتب النسخة ${lang === 'en' ? 'الإنجليزية' : 'العربية'} من المقال بأسلوب أصلي، وليس ترجمة حرفية.` : '', placeholder: 'مثال: قصّر المقدمة، وأضف مثالاً لمتجر صغير.' }); if (dirty(lang)) { toast('احفظ تعديلاتك أولاً حتى يعمل المساعد المنفّذ عليها', true); return; }
      dialog('اطلب من المساعد المنفّذ تعديلاً', [h('p', { class: 'small muted' }, 'يرجع لك كاقتراح تقارنه بالحالي، ولا يتغير المقال إلا إذا قبلته وحفظته.'), fld('وش تبغى يتعدل؟', t, null, true)], async () => { await api('POST', '/api/app/commands', { kind: 'edit', slug, text: t.value, langs: [lang] }); toast('وصل طلبك'); await reload(await api('GET', `/api/app/content/articles/${slug}`)); return true; }, 'إرسال'); };
    const proposal = () => { const p = st.proposal; const d = dialog('اقتراح المساعد المنفّذ', [h('p', { class: 'small muted' }, `طلبك: ${p.asked}`), p.edits.map(e => h('section', { class: 'ae-prop' }, h('h3', null, e.lang === 'ar' ? 'النسخة العربية' : 'النسخة الإنجليزية'), e.summary ? h('p', null, e.summary) : null, st.langs[e.lang] && e.base !== st.langs[e.lang].base ? h('div', { class: 'notice' }, 'المقال تغيّر بعد هذا الاقتراح. قارن جيداً قبل القبول.') : null, Object.entries(e.fields).map(([k, v]) => h('p', { class: 'small' }, h('b', null, `${({ title: 'العنوان', description: 'وصف قوقل', summary: 'الملخص', takeaways: 'النقاط الرئيسية', faq: 'الأسئلة الشائعة', tags: 'الوسوم', category: 'التصنيف', coverAlt: 'وصف الغلاف', cta: 'الدعوة للتواصل' })[k] || k}: `), h('span', { dir: 'auto' }, typeof v === 'string' ? v : JSON.stringify(v)))), ctDiff(st.langs[e.lang] ? st.langs[e.lang].body : '', e.body))),
      h('div', { class: 'row' }, ctBtn('check', 'قبول في المحرر', async () => { if (p.edits.some(e => dirty(e.lang)) && !confirm('عندك تعديلات غير محفوظة ستُستبدل. متابعة؟')) return; if (!await act(() => api('POST', `/api/app/content/articles/${slug}/proposals/${p.run_id}/decide`, { accept: true }))) return; d.close(); st.proposal = null; p.edits.forEach(e => useCopy(e.lang, e)); toast('صار في المحرر. راجعه ثم احفظ'); }, 'primary'), ctBtn('x', 'رفض', async () => { if (await act(() => api('POST', `/api/app/content/articles/${slug}/proposals/${p.run_id}/decide`, { accept: false }), 'رُفض الاقتراح')) { d.close(); st.proposal = null; draw(); } }))], async () => true, 'إغلاق'); };

    // ---- page ----
    function paintBar() { const c = cur(); const sch = c && c.status === 'published' && !c.live; const d = dirty(lang);
      clear(bar); add(bar, [h('div', { class: 'ae-langs', role: 'tablist' }, [['ar', 'العربي'], ['en', 'English']].map(([l, t]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(l === lang), class: l === lang ? 'on' : '', onclick: () => { if (l !== lang) { lang = l; hist.length = 0; focus = null; draw(); } } }, t, st.langs[l] ? null : h('small', null, 'غير موجود'), dirty(l) ? h('i', { class: 'ae-dot', title: 'غير محفوظ' }) : null))),
        h('span', { class: 'ct-tag ' + (c && c.live ? 'ok' : sch ? 'info' : 'warn') }, !c ? 'لم تُكتب' : c.live ? 'منشور' : sch ? 'مجدول' : 'مسودة'), sch ? cdChip(c.date) : null, h('span', { class: 'small muted ae-state' }, d ? 'تعديلات غير محفوظة' : c ? 'محفوظ' : ''), h('span', { class: 'spacer' }),
        h('div', { class: 'ae-acts' }, c ? h('button', { class: 'btn', type: 'button', onclick: versions }, icon('history'), h('span', null, 'النسخ')) : null, st.can_write ? h('button', { class: 'btn', type: 'button', onclick: preview }, icon('eye'), h('span', null, 'معاينة')) : null, locked() ? null : h('button', { class: 'btn' + (c && c.live ? ' primary' : ''), type: 'button', disabled: !d, onclick: saveAsk }, icon('check'), c && c.live ? 'حفظ ونشر التعديل' : 'حفظ'), st.can_publish && !ro && (!c || !c.live) ? h('button', { class: 'btn primary', type: 'button', onclick: publish }, icon('send'), sch ? 'تغيير الموعد' : 'نشر') : null)]); }
    const side = () => { const f = w().f; const dis = locked(); const inp = (k, tag, o = {}) => { const el = h(tag, { ...(tag === 'input' ? { type: 'text' } : {}), dir: lang === 'ar' ? 'rtl' : 'ltr', disabled: dis, value: f[k] || '', ...o, onfocus: mark, oninput: () => { f[k] = el.value; changed(); if (o.then) o.then(); } }); return el; }; const card = (t, ...k) => h('section', { class: 'card ae-card' }, h('h2', null, t), k);
      const gT = h('b'); const gD = h('p'); const goog = () => { gT.textContent = f.title || 'العنوان'; gD.textContent = f.description || 'الوصف يظهر هنا.'; }; const cov = h('div', { class: 'ae-cover' }); const covP = () => cov.replaceChildren(f.cover ? h('img', { src: f.cover, alt: f.coverAlt || '' }) : h('span', { class: 'muted small' }, 'لا يوجد غلاف. المقاس المناسب 1200×630'), ...(dis ? [] : [ctBtn('photo', f.cover ? 'استبدال' : 'اختيار غلاف', () => pickMedia('image', (m) => { mark(); f.cover = m.url; if (m.alt) f.coverAlt = m.alt; changed(); drawSide(); }))]));
      const rows = (k, make, empty, label) => { const box = h('div', { class: 'ae-rows' }); const p = () => box.replaceChildren(...(f[k] || []).map((x, i) => h('div', { class: 'ae-row' }, make(x, i), dis ? null : h('button', { type: 'button', class: 'btn sm', 'aria-label': 'حذف', onclick: () => { mark(); f[k].splice(i, 1); p(); changed(); } }, icon('x')))), ...(dis ? [] : [ctBtn('plus', label, () => { mark(); f[k] = [...(f[k] || []), clone(empty)]; p(); changed(); const e = box.querySelectorAll('textarea,input'); if (e.length) e[e.length - 1].focus(); })])); p(); return box; }; const L1 = (get, set, o = {}) => { const el = h('textarea', { rows: o.rows || 2, dir: lang === 'ar' ? 'rtl' : 'ltr', disabled: dis, placeholder: o.ph, value: get(), onfocus: mark, oninput: () => { set(el.value); changed(); } }); return el; };
      const cat = h('select', { disabled: dis, onchange: () => { mark(); f.category = cat.value; changed(); } }, Object.entries(CT_CAT).map(([k, v]) => h('option', { value: k }, v))); cat.value = f.category; const tags = h('input', { type: 'text', dir: lang === 'ar' ? 'rtl' : 'ltr', disabled: dis, value: (f.tags || []).join('، '), oninput: () => { f.tags = tags.value.split(/[،,]/).map(x => x.trim()).filter(Boolean); changed(); } }); const ctaV = (k) => { const el = h('input', { type: 'text', disabled: dis, dir: k === 'href' ? 'ltr' : lang === 'ar' ? 'rtl' : 'ltr', value: (f.cta || {})[k] || '', oninput: () => { f.cta = { ...(f.cta || {}), [k]: el.value }; if (!Object.values(f.cta).some(Boolean)) f.cta = null; changed(); } }); return el; };
      covP(); goog(); const asking = st.asking ? h('p', { class: 'small muted' }, `طلبك رقم ${num(st.asking)} عند المساعد المنفّذ. `, h('a', { href: '#/commands' }, 'متابعته')) : null;
      return [h('section', { class: 'card ae-card' }, scoreBox), st.can_write && !st.busy ? h('section', { class: 'card ae-card ae-ai' }, h('h2', null, icon('sparkles'), 'مساعدة المساعد المنفّذ'), st.proposal ? [h('p', null, 'فيه اقتراح جاهز ينتظر مراجعتك.'), ctBtn('eye', 'راجع الاقتراح', proposal, 'primary')] : asking || [h('p', { class: 'small muted' }, 'اختيارية. ترجع لك كاقتراح، وأنت تقرر.'), ctBtn('sparkles', cur() ? 'اطلب تعديلاً' : 'اطلب كتابة هذه النسخة', ask)]) : null,
        card('الغلاف', cov, fld('وصف الغلاف', inp('coverAlt', 'input'))), card('الظهور في قوقل', h('div', { class: 'ae-goog', dir: lang === 'ar' ? 'rtl' : 'ltr' }, h('small', { dir: 'ltr' }, `${DOMAIN}/${tenantOf().slug || ''} › blog › ${slug}`), gT, gD), fld('الوصف', inp('description', 'textarea', { rows: 3, then: goog }), 'بين 110 و170 حرفاً.')),
        card('النقاط الرئيسية', rows('takeaways', (x, i) => L1(() => f.takeaways[i], (v) => { f.takeaways[i] = v; }), '', 'نقطة')), card('الأسئلة الشائعة', rows('faq', (x, i) => h('div', { class: 'ae-qa' }, L1(() => f.faq[i].q, (v) => { f.faq[i].q = v; }, { rows: 1, ph: 'السؤال' }), L1(() => f.faq[i].a, (v) => { f.faq[i].a = v; }, { rows: 3, ph: 'الجواب' })), { q: '', a: '' }, 'سؤال')), card('التصنيف والوسوم', fld('التصنيف', cat), fld('الوسوم', tags, 'افصل بينها بفاصلة.')),
        h('details', { class: 'card ae-card' }, h('summary', null, 'الدعوة للتواصل آخر المقال'), h('p', { class: 'small muted' }, 'اتركها فارغة لاستخدام النص المعتاد.'), fld('العنوان', ctaV('title')), fld('النص', ctaV('text')), fld('نص الزر', ctaV('label')), fld('رابط الزر', ctaV('href'))),
        st.can_publish && published() && !ro ? h('section', { class: 'card ae-card' }, h('h2', null, 'سحب المقال'), h('p', { class: 'small muted' }, 'يختفي من الموقع باللغتين ويرجع مسودة، ولا يُحذف شيء.'), ctBtn('eye-off', 'سحب من الموقع', async () => { if (!confirm('سحب المقال من الموقع؟ لن يراه الزوار حتى تنشره مرة أخرى.')) return; const r = await act(() => api('POST', `/api/app/content/articles/${slug}/withdraw`), 'سُحب المقال'); if (r) reload(r); }, 'danger')) : null]; };
    const sideBox = h('aside', { class: 'ae-side' }); const drawSide = () => { const s = h('div'); add(s, side()); sideBox.replaceChildren(...s.childNodes); paintScore(); };
    function draw() { const f = w().f; const d = lang === 'ar' ? 'rtl' : 'ltr'; const auto = (el) => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; }; const one = (k, cls, ph) => { const el = h('textarea', { class: cls, rows: 1, dir: d, placeholder: ph, 'aria-label': ph, disabled: locked(), value: f[k] || '', onfocus: mark, oninput: () => { f[k] = el.value.replace(/\n/g, ' '); auto(el); changed(); const g = sideBox.querySelector('.ae-goog b'); if (k === 'title' && g) g.textContent = f.title; } }); requestAnimationFrame(() => auto(el)); return el; };
      const back = keep(() => JSON.parse(localStorage.getItem(key(lang)) || 'null'), null); const same = back && JSON.stringify([back.f, back.body]) !== snap(w()) && !dirty(lang);
      drawDoc(); doc.dir = d; paintBar();
      root.replaceChildren(bar, ...[st.busy ? h('div', { class: 'notice' }, 'المساعد المنفّذ يكتب هذا المقال الآن، فالتعديل متوقف حتى ينتهي.') : published() && !st.can_publish ? h('div', { class: 'notice' }, 'المقال منشور. تعديله يحتاج صلاحية اعتماد المحتوى.') : null, st.item && st.item.note ? h('div', { class: 'notice' }, `ملاحظة المراجعة: ${st.item.note}`) : null,
        st.proposal ? h('div', { class: 'ae-note' }, icon('sparkles'), h('b', null, 'اقتراح المساعد المنفّذ جاهز'), h('span', { class: 'spacer' }), ctBtn('eye', 'راجعه', proposal, 'primary')) : null, same && !locked() ? h('div', { class: 'ae-note' }, icon('history'), h('span', null, 'عندك تعديلات لم تُحفظ من ', h('bdi', null, RY(back.at, { weekday: 'long', hour: 'numeric', minute: '2-digit' }))), h('span', { class: 'spacer' }), ctBtn('repeat', 'استرجاعها', () => useCopy(lang, { fields: back.f, body: back.body }), 'primary'), ctBtn('x', 'تجاهل', () => { keep(() => localStorage.removeItem(key(lang))); draw(); })) : null].filter(Boolean),
        h('div', { class: 'ae-grid' }, h('div', { class: 'ae-paper' }, locked() ? null : tools(), h('div', { class: 'ae-page', dir: d }, one('title', 'ae-title', 'عنوان المقال'), h('div', { class: 'ae-sum' }, h('small', null, lang === 'ar' ? 'باختصار' : 'In short'), one('summary', '', 'جملتان أو ثلاث تجيب عن سؤال المقال مباشرة')), doc, locked() ? null : h('button', { type: 'button', class: 'ae-more', onclick: () => insert([''], w().b[w().b.length - 1]) }, icon('plus'), 'أضف فقرة'))), sideBox)); drawSide(); }
    main.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (!locked() && dirty(lang)) saveAsk(); } }); draw();
  }

  // ==================== countdowns (owner 6.78) ====================
  // One clock for the whole panel, set by the server's time, updates every element that counts down.
  let cdSkew = 0; let cdAgain = 0;
  const cdParts = (ms) => { const t = Math.max(0, Math.floor(ms / 1000)); return [Math.floor(t / 86400), Math.floor(t / 3600) % 24, Math.floor(t / 60) % 60, t % 60]; };
  const cdShort = (ms) => { const [d, hr, m] = cdParts(ms); return d ? `${num(d)} ي ${num(hr)} س` : hr ? `${num(hr)} س ${num(m)} د` : `${num(Math.max(1, m))} د`; };
  const cdPaint = (el) => {
    const left = new Date(el.dataset.at) - (Date.now() + cdSkew);
    if (el.dataset.cd === 'chip') { el.lastChild.textContent = left > 0 ? cdShort(left) : 'الآن'; el.classList.toggle('soon', left < 36e5); return; }
    if (el.dataset.cd === 'ring') { const full = new Date(el.dataset.at) - new Date(el.dataset.from); const p = full > 0 ? Math.min(1, Math.max(0, 1 - left / full)) : 0; el.setAttribute('stroke-dashoffset', String(100 - Math.round(p * 1000) / 10)); return; }
    const v = cdParts(left); el.classList.toggle('now', left <= 0); el.querySelectorAll('b').forEach((b, i) => { const x = String(v[i]).padStart(2, '0'); if (b.textContent !== x) b.textContent = x; }); el.firstChild.hidden = !v[0];
    if (left < -9e4 && Date.now() > cdAgain && !document.hidden && !document.querySelector('dialog')) { cdAgain = Date.now() + 12e4; route(); } // it went out: show what is next
  };
  setInterval(() => document.querySelectorAll('[data-cd]').forEach(cdPaint), 1000);
  const cdMake = (el) => { cdPaint(el); return el; };
  const cdChip = (at) => (at && new Date(at) > Date.now() + cdSkew ? cdMake(h('span', { class: 'cd-chip', 'data-cd': 'chip', 'data-at': at, title: 'الوقت المتبقي للنشر' }, icon('hourglass'), h('bdi', null, ''))) : null);
  const cdClock = (at) => cdMake(h('div', { class: 'cd-clock', 'data-cd': 'clock', 'data-at': at, role: 'timer', 'aria-label': `النشر ${RY(at, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}` }, ['يوم', 'ساعة', 'دقيقة', 'ثانية'].map(l => h('span', { class: 'cd-u' }, h('b', null, '00'), h('small', null, l)))));
  function cdRing(f, ic) {
    const svg = document.createElementNS(SVGNS, 'svg'); svg.setAttribute('viewBox', '0 0 40 40'); svg.setAttribute('class', 'cd-ring'); svg.setAttribute('aria-hidden', 'true');
    const arc = (cls, a) => { const c = document.createElementNS(SVGNS, 'circle'); for (const [k, v] of Object.entries({ cx: 20, cy: 20, r: 17, fill: 'none', pathLength: 100, class: cls, ...a })) c.setAttribute(k, String(v)); svg.appendChild(c); return c; };
    arc('bg', {}); if (f.at) { const c = arc('fg', { 'stroke-dasharray': 100, 'stroke-dashoffset': 100, transform: 'rotate(-90 20 20)' }); c.dataset.cd = 'ring'; c.dataset.at = f.at; c.dataset.from = f.prev_at || new Date(Date.now() - 864e5).toISOString(); cdPaint(c); }
    return h('span', { class: 'cd-ringbox' }, svg, icon(ic));
  }
  const CD_FLOW = { blog: ['مقال الموقع', 'book', '#/blog'], blog_social: ['مشاركة المقالات', 'repeat', '#/blog?tab=share'], social: ['السوشال ميديا', 'device-mobile', '#/social'] };
  const cdOpen = (it, href) => { if (it && it.kind === 'post') api('GET', `/api/app/content/items?kind=post&limit=500&from=${ctDay(it.publish_at)}&to=${ctDay(it.publish_at)}`).then(r => { const p = r.items.find(x => x.id === it.id); if (p) ctPostDialog(p); }).catch(() => {}); else location.hash = href; };
  function cdTile(f, title, ic, href) {
    const it = f.item; const what = { off: 'متوقف في اللوحة', empty: 'لا يوجد شيء مجدول' }[f.state];
    return h('button', { type: 'button', class: `cd-tile cd-${f.state}`, onclick: () => cdOpen(it, href) }, cdRing(f, ic), h('span', { class: 'cd-tile-b' }, h('span', { class: 'cd-tile-t' }, title, f.state === 'expected' ? h('small', null, 'متوقع') : null), f.at ? h('span', { class: 'cd-mini' }, cdChip(f.at), h('bdi', null, RY(f.at, { weekday: 'long', hour: 'numeric', minute: '2-digit' }))) : h('span', { class: 'cd-mini' }, what), it ? h('span', { class: 'cd-tile-x', dir: 'auto' }, it.title || it.text) : null));
  }
  const cdTiles = (list) => h('div', { class: 'cd-tiles' }, list);
  const cdFlows = (n, keys) => cdTiles(keys.map(k => cdTile(n.flows[k], ...CD_FLOW[k])));
  const cdChannels = (n) => cdTiles(Object.entries(n.channels).map(([c, f]) => cdTile(f, (CT_CH[c] || [c])[0], (CT_CH[c] || [])[1] || 'world', '#/social')));
  async function cdNext() { const n = await api('GET', '/api/app/content/next'); cdSkew = new Date(n.now) - Date.now(); n.flows = n.flows || {}; n.channels = n.channels || {}; n.pulse = n.pulse || { days: [], streak: 0, week: 0 }; n.pulse.days = n.pulse.days || []; for (const k of ['blog','blog_social','social']) n.flows[k] = n.flows[k] || { state: 'empty' }; return n; }
  /** The publishing room: the very next thing with its clock, every section beside it, and how steady the last four weeks were. */
  function cdRoom(n) {
    const all = Object.entries(n.flows).filter(([, f]) => f.at).sort((a, b) => a[1].at.localeCompare(b[1].at)); const top = all[0]; const f = top && top[1]; const it = f && f.item; const m = it && it.media && it.media[0]; const img = it && (it.cover || (m && m.type === 'image' && m.url)); const max = Math.max(1, ...n.pulse.days.map(d => d.n));
    return h('section', { class: 'cd-room' }, h('div', { class: 'cd-hero' }, f ? [h('div', { class: 'cd-hero-b' }, h('span', { class: 'cd-live' }, h('i', { 'aria-hidden': 'true' }), f.state === 'expected' ? 'النشر القادم (متوقع)' : 'النشر القادم'), cdClock(f.at),
      h('button', { type: 'button', class: 'cd-hero-t', dir: 'auto', onclick: () => cdOpen(it, CD_FLOW[top[0]][2]) }, (it && (it.title || it.text)) || 'موضوع يختاره المنفّذ'), h('span', { class: 'cd-hero-m' }, icon(it && it.channel ? (CT_CH[it.channel] || [])[1] || 'world' : CD_FLOW[top[0]][1]), it && it.channel ? (CT_CH[it.channel] || [it.channel])[0] : CD_FLOW[top[0]][0], ' · ', ctWhen(f.at))), img ? h('img', { class: 'cd-hero-i', src: img, alt: '' }) : null]
      : h('div', { class: 'cd-hero-b' }, h('span', { class: 'cd-live off' }, h('i', { 'aria-hidden': 'true' }), 'لا يوجد نشر مجدول'), h('p', { class: 'cd-hero-m' }, 'أضف موضوعاً أو منشوراً ويبدأ العد التنازلي هنا.'))),
      cdFlows(n, ['blog', 'blog_social', 'social']),
      h('div', { class: 'cd-pulse' }, h('div', null, h('b', null, num(n.pulse.streak)), h('span', null, 'أيام نشر متتالية')), h('div', null, h('b', null, num(n.pulse.week)), h('span', null, 'منشور آخر 7 أيام')),
        h('div', { class: 'cd-heat', role: 'img', 'aria-label': 'عدد المنشور يومياً آخر 28 يوماً' }, h('span', null, 'آخر 28 يوماً'), n.pulse.days.map(d => h('i', { class: `l${d.n ? Math.max(1, Math.ceil(d.n / max * 4)) : 0}`, title: `${RY(`${d.day}T12:00:00+03:00`, { day: 'numeric', month: 'short' })}: ${d.n}` })))));
  }

  // ==================== content calendar (owner 6.77) ====================
  // Blog and social in one picture. Dragging moves the day and keeps the hour; a tap opens the item, so phones do the same from its dialog.
  async function viewCalendar() {
    if (ctGate('content-calendar')) return null;
    const qs = new URLSearchParams(location.hash.split('?')[1] || ''); const month = qs.get('view') === 'month'; const only = qs.get('only') || ''; const today = ctDay(Date.now());
    const add1 = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10); const sunday = (d) => add1(d, -new Date(`${d}T00:00:00Z`).getUTCDay());
    const base = /^\d{4}-\d{2}-\d{2}$/.test(qs.get('d') || '') ? qs.get('d') : today; const first = month ? `${base.slice(0, 8)}01` : sunday(base);
    const nextMonth = new Date(Date.UTC(Number(first.slice(0, 4)), Number(first.slice(5, 7)), 1)).toISOString().slice(0, 10); const from = month ? sunday(first) : first; const to = month ? add1(sunday(add1(nextMonth, -1)), 6) : add1(first, 6);
    const prev = month ? add1(first, -1) : add1(first, -7); const next = month ? nextMonth : add1(first, 7);
    const link = (o) => { const p = new URLSearchParams(); const v = { view: month ? 'month' : '', only, d: base, ...o }; for (const [k, x] of Object.entries(v)) if (x && !(k === 'd' && x === today)) p.set(k, x); return `#/calendar${String(p) ? `?${p}` : ''}`; };
    const [c0, o0, nx] = await Promise.all([api('GET', `/api/app/content/calendar?from=${from}&to=${to}`), api('GET', '/api/app/content/overview'), cdNext()]);
    const c = { items: [], free: [], loose: [], min_gap_minutes: 0, ...c0 }; const o = { channels: [], streams: [], ...o0 }; o.channels = o.channels || []; o.streams = o.streams || []; const write = can('content.write');
    const main = shell('تقويم المحتوى', null, [write ? h('button', { class: 'btn primary', type: 'button', onclick: () => addOn(null) }, icon('plus'), 'إضافة') : null]); main.classList.add('ct-page');
    const show = (x) => !only || (only === 'blog' ? x.kind === 'article' : x.channel === only || (((x.data || {}).channels || []).includes(only)) || (x.status === 'planned' && x.stream === 'social' && !(((x.data || {}).channels || []).length))); const when = (x) => x.publish_at || x.expected_at;
    const range = month ? RY(`${first}T12:00:00+03:00`, { month: 'long', year: 'numeric' }) : `${RY(`${from}T12:00:00+03:00`, { day: 'numeric', month: 'long' })} إلى ${RY(`${to}T12:00:00+03:00`, { day: 'numeric', month: 'long' })}`;
    add(main, [ctSyncNote(o), cdRoom(nx), ctHowCalendar(), h('div', { class: 'cal-bar' }, h('div', { class: 'cal-nav' }, h('a', { class: 'btn sm', href: link({ d: prev }), 'aria-label': 'السابق' }, icon('chevron-right')), h('a', { class: 'btn sm', href: link({ d: today }) }, 'اليوم'), h('a', { class: 'btn sm', href: link({ d: next }), 'aria-label': 'التالي' }, icon('chevron-left')), h('b', { class: 'cal-range' }, range)), h('span', { class: 'spacer' }),
      h('div', { class: 'an-seg' }, h('a', { href: link({ view: '' }), class: month ? '' : 'on' }, 'أسبوع'), h('a', { href: link({ view: 'month' }), class: month ? 'on' : '' }, 'شهر'))),
      h('div', { class: 'row ct-filter' }, h('div', { class: 'an-seg cal-only' }, [['', 'الكل'], ['blog', 'المدونة'], ...o.channels.map(x => [x.service, (CT_CH[x.service] || [x.service])[0]])].map(([k, l]) => h('a', { href: link({ only: k }), class: only === k ? 'on' : '' }, l))))]);
    const off = o.streams.filter(s => !s.enabled && (!only || (only === 'blog' ? s.key === 'blog' : s.key === 'social'))); if (off.length) main.appendChild(h('div', { class: 'notice' }, `التخطيط والجدولة يعملان هنا، لكن النشر التلقائي متوقف حالياً لـ: ${off.map(s => ({ blog: 'كتابة المقالات', blog_social: 'نشر المقالات في السوشال', social: 'محتوى السوشال ميديا' })[s.key]).join('، ')}. لن يُنشر شيء تلقائياً حتى تفعّل المنفّذ من إعدادات كل قسم.`));

    const open = (x) => (x.stream === 'social' && x.status === 'planned' ? (write ? ctSocialTopic(x, null, o.channels.map(c => c.service)) : null) : x.kind === 'post' ? ctPostDialog(x) : x.slug && x.status !== 'in_progress' ? (location.hash = `#/blog/article/${x.slug}`) : ['planned', 'changes'].includes(x.status) && write ? ctTopic(x) : (location.hash = '#/blog'));
    const movable = (x) => write && (x.kind === 'article' ? ['planned', 'changes', 'scheduled'] : ['planned', 'review', 'approved', 'scheduled']).includes(x.status);
    let held = null;
    const moveTo = async (x, d) => {
      if (!x || d === x.day) return; if (d < today) { toast('اختر يوماً قادماً', true); return; }
      const planOnly = !x.publish_at && (x.kind === 'article' || x.status === 'planned'); const iso = x.publish_at ? `${d}T${ctLocal(x.publish_at).slice(11)}:00+03:00` : null;
      if (iso && new Date(iso) < Date.now()) { toast('هذا الوقت فات اليوم. افتح المحتوى واختر وقتاً قادماً', true); return; }
      const near = x.kind === 'post' && c.items.find(y => y.kind === 'post' && y.id !== x.id && y.channel === x.channel && y.publish_at && Math.abs(new Date(y.publish_at) - new Date(iso)) < Math.max(1, c.min_gap_minutes) * 60e3);
      if (near && !confirm('فيه منشور قريب من هذا الوقت في نفس القناة. تنقله مع ذلك؟')) return;
      if (await act(() => api('PATCH', `/api/app/content/items/${x.id}`, planOnly ? { planned_for: d } : { publish_at: iso }), `نُقل إلى ${ctDayName(d)}`)) route();
    };
    const card = (x, small) => h('button', { type: 'button', class: `cal-c ${x.kind === 'article' ? 'art' : ''} st-${x.status}${movable(x) ? ' mv' : ''}`, draggable: movable(x) ? 'true' : null, title: x.title || x.text || '', onclick: () => open(x),
      ondragstart: (e) => { held = x; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(x.id)); main.classList.add('cal-drag'); }, ondragend: () => { held = null; main.classList.remove('cal-drag'); } },
      h('span', { class: 'cal-h' }, icon(x.kind === 'article' ? 'book' : x.status === 'planned' ? 'device-mobile' : (CT_CH[x.channel] || [])[1] || 'world'), when(x) ? h('bdi', null, RY(when(x), { hour: 'numeric', minute: '2-digit' })) : null, small ? null : ctTag(CT_ST, x.status)), !small && ['scheduled', 'approved'].includes(x.status) ? cdChip(x.publish_at) : null, !small && x.kind === 'post' && (ctMedia(x)[0] || {}).type === 'image' ? h('img', { class: 'cal-img', src: ctMedia(x)[0].url, alt: '', loading: 'lazy' }) : null, h('span', { class: 'cal-t', dir: 'auto' }, x.title || x.text || 'موضوع يختاره المنفّذ'), !small && x.stream === 'social' && x.status === 'planned' ? h('span', { class: 'small muted' }, ((x.data || {}).channels || []).length ? x.data.channels.map(c => (CT_CH[c] || [c])[0]).join('، ') : 'كل القنوات', (x.data || {}).pillar ? ` · ${x.data.pillar}` : '') : null);
    const freeBtn = (f) => h('a', { class: 'cal-free', href: `#/commands?kind=social&ch=${f.channel}&at=${encodeURIComponent(f.publish_at)}`, title: 'وقت فاضي. اطلب له منشوراً' }, icon('plus'), ctTime(f.publish_at), (CT_CH[f.channel] || [f.channel])[0]);
    const grid = h('div', { class: 'cal ' + (month ? 'month' : 'week') });
    if (month) CT_DAYS.forEach(n => grid.appendChild(h('div', { class: 'cal-dow' }, n)));
    for (let d = from; d <= to; d = add1(d, 1)) { const day = d;
      const its = c.items.filter(x => x.day === day && show(x)).sort((a, b) => String(when(a)).localeCompare(String(when(b)))); const free = month ? [] : c.free.filter(f => f.publish_at.startsWith(day) && (!only || f.channel === only)); const max = month ? 3 : 99;
      const cell = h('section', { class: 'cal-d' + (day === today ? ' today' : '') + (day < today ? ' past' : '') + (month && day.slice(0, 7) !== first.slice(0, 7) ? ' out' : ''), 'aria-label': ctDayName(day),
        ondragover: (e) => { if (held && day >= today) { e.preventDefault(); cell.classList.add('over'); } }, ondragleave: (e) => { if (!cell.contains(e.relatedTarget)) cell.classList.remove('over'); }, ondrop: (e) => { e.preventDefault(); cell.classList.remove('over'); moveTo(held, day); } },
        h('header', null, month ? h('b', null, num(Number(day.slice(8)))) : [h('b', null, CT_DAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]), h('span', { class: 'cal-num' }, num(Number(day.slice(8))))], h('span', { class: 'spacer' }), write && day >= today ? h('button', { type: 'button', class: 'cal-add', 'aria-label': `إضافة في ${ctDayName(day)}`, onclick: () => addOn(day) }, icon('plus')) : null),
        its.slice(0, max).map(x => card(x, month)), its.length > max ? h('a', { class: 'small', href: link({ view: '', d: day }) }, `+${num(its.length - max)}`) : null,
        free.length ? (its.length ? h('details', { class: 'cal-fr' }, h('summary', null, `أوقات فاضية: ${num(free.length)}`), free.map(freeBtn)) : free.map(freeBtn)) : null, !its.length && !free.length && !month ? h('p', { class: 'small muted cal-none' }, 'لا يوجد محتوى') : null);
      grid.appendChild(cell); }
    main.appendChild(grid);
    if (write) main.appendChild(h('p', { class: 'small muted cal-tip' }, 'اسحب أي محتوى إلى يوم آخر لنقله، ويبقى على نفس الساعة. أو افتحه لتعديله.'));
    const loose = c.loose.filter(show); if (loose.length) main.appendChild(h('section', { class: 'card' }, h('h2', null, 'مواضيع بلا موعد'), h('p', { class: 'small muted' }, 'مواضيع المدونة والسوشال التي بلا تاريخ أو فات تاريخها. ينفّذها المساعد المنفّذ بعد المواضيع المؤرخة. اسحبها إلى يوم في التقويم، أو افتحها وحدد التاريخ.'), h('div', { class: 'cal-loose' }, loose.map(x => card({ ...x, day: null }, false)))));

    function addOn(d) {
      const go = (fn) => () => { const dl = document.querySelector('dialog'); if (dl) dl.close(); fn(); }; const at = d ? `&at=${encodeURIComponent(`${d}T17:00:00+03:00`)}` : '';
      dialog(d ? `إضافة في ${ctDayName(d)}` : 'إضافة محتوى', h('div', { class: 'cal-menu' }, [['book', 'موضوع مقال', 'يُضاف للخطة ويكتبه المساعد المنفّذ في يومه', () => ctTopic(null, d)], ['pencil', 'مقال أكتبه بنفسي', 'يفتح المحرر مباشرة', ctNewArticle], ['device-mobile', 'موضوع سوشال في الخطة', 'يُنفَّذ في يومه قبل ابتكار موضوع جديد', () => ctSocialTopic(null, d, o.channels.map(c => c.service))], ['bolt', 'منشور أو فيديو الآن', 'تصف الفكرة ويجهزها المساعد المنفّذ لهذا الطلب', () => { location.hash = `#/commands?kind=social${at}`; }]].map(([ic, t, s, fn]) => h('button', { type: 'button', class: 'cmd-kind', onclick: go(fn) }, icon(ic), h('b', null, t), h('small', null, s)))), async () => true, 'إغلاق');
    }
    return null;
  }

  // ---------- page 1: the blog ----------
  async function viewContentBlog() {
    if (ctGate('blog')) return null;
    const tab0 = new URLSearchParams(location.hash.split('?')[1] || '').get('tab') || 'articles'; const tab = tab0 === 'share' ? 'social' : tab0 === 'articles' ? '' : tab0; const o = await api('GET', '/api/app/content/overview'); o.channels = o.channels || []; o.streams = o.streams || []; o.guides_waiting = o.guides_waiting || []; const S1 = Object.fromEntries(o.streams.map(s => [s.key, s])); const s = tab === 'social' ? S1.blog_social : S1.blog;
    const main = shell('المدونة', null, ctActions(s, tab === 'social' ? 'شارك المقال التالي' : 'اكتب مقالاً الآن', o)); main.classList.add('ct-page');
    const nx = ['', 'social'].includes(tab) ? await cdNext() : null;
    add(main, [ctSyncNote(o), nx ? cdFlows(nx, ['blog', 'blog_social']) : null, ctStrip(s, o, !!nx), tab === '' ? ctHowBlog() : tab === 'social' ? ctHowShare() : null, ctTabs('#/blog', [['articles', 'المقالات', S1.blog.counts.review], ['share', 'النشر في السوشال', S1.blog_social.counts.review], ['guides', 'التعليمات', o.guides_waiting.filter(k => k.startsWith('blog')).length], ['runs', 'السجل'], ['settings', 'الإعدادات']], tab === '' ? 'articles' : tab === 'social' ? 'share' : tab)]);
    if (tab === 'social') return ctShare(main, s, o);
    if (tab === 'guides') return ctGuides(main, ['blog-guide', 'blog-run', 'blog-social-run'], o);
    if (tab === 'runs') return ctRuns(main, 'blog,blog_social');
    if (tab === 'settings') { if (can('content.write')) { ctStream(main, S1.blog, o); } if (can('content.manage')) main.appendChild(h('section', { class: 'card' }, h('div', { class: 'nx-row' }, h('div', null, h('h2', null, 'الربط'), h('p', { class: 'small muted' }, 'اتصالات المساعدين والمدونة والسوشال ميديا تُدار من صفحة واحدة، ومعها حالة كل ربط.')), h('span', { class: 'spacer' }), h('a', { class: 'btn', href: '#/mcp' }, icon('plug'), 'فتح صفحة الربط')))); return null; }
    const it = (await api('GET', '/api/app/content/items?kind=article&limit=500')).items; const by = (...st) => it.filter(x => st.includes(x.status));
    for (const x of by('review')) main.appendChild(ctReviewArticle(x));
    const plan = [...by('in_progress'), ...by('scheduled'), ...by('changes', 'planned')];
    main.appendChild(h('section', { class: 'card' }, h('div', { class: 'nx-row' }, h('h2', null, 'الخطة والمجدول'), h('span', { class: 'spacer' }), can('content.write') ? [ctBtn('pencil', 'أكتب مقالاً بنفسي', ctNewArticle), ctBtn('plus', 'إضافة موضوع', () => ctTopic(), 'primary')] : null),
      plan.length ? h('div', { class: 'ct-list' }, plan.map(ctArticleRow)) : h('p', { class: 'muted' }, 'الخطة فارغة. أضف مواضيع، وإلا اختار المساعد المنفّذ موضوعاً مناسباً بنفسه.')));
    const pub = by('published').sort((a, b) => String(b.publish_at).localeCompare(String(a.publish_at)));
    main.appendChild(h('section', { class: 'card' }, h('h2', null, `المنشور (${num(pub.length)})`), pub.length ? h('div', { class: 'ct-list' }, pub.slice(0, 30).map(ctArticleRow)) : h('p', { class: 'muted' }, 'تظهر هنا مقالاتك بعد نشرها.')));
    return null;
  }
  function ctReviewArticle(x) {
    const p = (x.data || {}).preview || {}; const site = location.origin;
    const mine = (x.data || {}).manual; return h('section', { class: 'card ct-review' }, x.data.cover ? h('img', { src: x.data.cover, alt: '', loading: 'lazy' }) : null, h('div', null, mine ? h('span', { class: 'ct-tag' }, 'مسودة كتبتها بنفسك') : ctTag(CT_ST, 'review'), h('h2', null, x.title), h('p', { class: 'small muted' }, CT_CAT[x.data.category] || x.data.category || '', x.publish_at ? [' · موعد النشر: ', ctWhen(x.publish_at)] : null), x.error ? h('div', { class: 'msg err small' }, x.error) : null,
      h('div', { class: 'row' }, x.slug ? h('a', { class: 'btn sm', href: `#/blog/article/${x.slug}` }, icon('pencil'), 'تعديل') : null, ['ar', 'en'].map(l => (p[l] ? h('a', { class: 'btn sm', href: p[l].startsWith('http') ? p[l] : site + p[l], target: '_blank', rel: 'noopener' }, icon('eye'), l === 'ar' ? 'معاينة العربي' : 'معاينة الإنجليزي') : null)),
        can('content.approve') && !mine ? [ctBtn('check', 'اعتماد', () => { if (confirm('اعتماد المقال؟ يُنشر في موعده، أو الآن إذا فات موعده.')) ctAct(() => api('POST', `/api/app/content/items/${x.id}/approve`), 'اعتُمد المقال'); }, 'primary'), ctBtn('repeat', 'إعادة بملاحظة', () => ctReturn(x))] : null)));
  }
  function ctReturn(x) {
    const t = h('textarea', { rows: 4, required: true, placeholder: 'مثلاً: المقدمة طويلة، وأضف مثالاً لمتجر صغير.' });
    dialog(x.kind === 'article' ? 'إعادة المقال بملاحظة' : 'رفض المنشور', [h('p', { class: 'small muted' }, x.kind === 'article' ? 'يعدّله المساعد المنفّذ في التشغيل القادم حسب ملاحظتك.' : 'لن يُنشر، وتتفرغ خانته.'), fld('الملاحظة', t, null, true)], async () => { const r = await api('POST', `/api/app/content/items/${x.id}/return`, { note: t.value }); route(); return r; }, 'إرسال');
  }
  function ctArticleRow(x) {
    const d = x.data || {}; const canEdit = can('content.write') && ['planned', 'changes', 'scheduled'].includes(x.status);
    const date = x.publish_at ? RY(x.publish_at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : x.planned_for ? RY(`${x.planned_for}T12:00:00+03:00`, { day: 'numeric', month: 'short' }) : 'بلا تاريخ';
    return h('div', { class: 'ct-row' }, h('div', { class: 'ct-row-d' }, h('bdi', null, date)), h('div', { class: 'ct-row-m' }, h('b', null, x.title || 'موضوع يختاره المنفّذ'), h('div', { class: 'small muted' }, [CT_CAT[d.category] || d.category, d.keyword].filter(Boolean).join(' · ')), x.note ? h('div', { class: 'small ct-note' }, `ملاحظتك: ${x.note}`) : null, x.error ? h('div', { class: 'small ct-err' }, x.error) : null),
      x.status === 'scheduled' ? cdChip(x.publish_at) : null, ctTag(CT_ST, x.status), h('div', { class: 'row ct-row-a' }, x.status === 'published' && x.url ? h('a', { class: 'btn sm', href: x.url, target: '_blank', rel: 'noopener' }, icon('external-link'), 'فتح') : null,
        x.slug && ['scheduled', 'published', 'changes'].includes(x.status) ? h('a', { class: 'btn sm', href: `#/blog/article/${x.slug}`, title: 'تعديل المقال', 'aria-label': `تعديل المقال ${x.title}` }, icon('pencil')) : null,
        canEdit && !(x.slug && x.status === 'changes') ? h('button', { class: 'btn sm', type: 'button', title: x.status === 'scheduled' ? 'تغيير الموعد' : 'تعديل الموضوع', 'aria-label': `${x.status === 'scheduled' ? 'تغيير موعد' : 'تعديل'} ${x.title}`, onclick: () => ctTopic(x) }, icon(x.status === 'scheduled' ? 'clock' : 'pencil')) : null,
        canEdit ? h('button', { class: 'btn sm danger', type: 'button', title: 'حذف من الخطة', 'aria-label': `حذف ${x.title}`, onclick: () => { if (confirm(x.status === 'scheduled' ? 'إلغاء النشر؟ يرجع المقال مسودة في المدونة.' : 'حذف الموضوع من الخطة؟')) ctAct(() => api('POST', `/api/app/content/items/${x.id}/cancel`), 'أُلغي'); } }, icon('trash')) : null));
  }
  function ctTopic(x, onDay) {
    const d = (x && x.data) || {}; const sched = x && x.status === 'scheduled'; const i = (v, a) => h('input', { type: 'text', value: v || '', ...a }); const f = { title: i(x && x.title, { required: true }), title_en: i(d.title_en, { class: 'ltr', dir: 'ltr' }), keyword: i(d.keyword), internal_link: i(d.internal_link, { class: 'ltr', dir: 'ltr', placeholder: '/services/connect/' }) };
    const cat = h('select', null, h('option', { value: '' }, 'اختر'), Object.entries(CT_CAT).map(([k, v]) => h('option', { value: k }, v))); cat.value = CT_CAT[d.category] ? d.category : (Object.entries(CT_CAT).find(e => e[1] === d.category) || [''])[0];
    const angle = h('textarea', { rows: 3, value: d.angle || '' }); const day = h('input', { type: 'date', value: (x && x.planned_for) || onDay || '' }); const at = h('input', { type: 'datetime-local', value: ctLocal(x && x.publish_at) });
    const body = sched ? [h('p', { class: 'small muted' }, 'المقال جاهز ومجدول في المدونة. تغيير الوقت هنا يغيّره هناك مباشرة.'), fld('موعد النشر (توقيت الرياض)', at, null, true)]
      : [fld('العنوان', f.title, null, true), h('div', { class: 'grid2' }, fld('الكلمة المفتاحية', f.keyword), fld('التصنيف', cat)), fld('الزاوية ولماذا الآن', angle), h('div', { class: 'grid2' }, fld('تاريخ الكتابة', day, 'الأقرب تاريخاً يُكتب أولاً.'), fld('موعد نشر خاص (اختياري)', at, 'اتركه فارغاً ليُنشر في الموعد اليومي.')),
        h('div', { class: 'grid2' }, fld('العنوان بالإنجليزية', f.title_en), fld('صفحة داخلية يُربط بها', f.internal_link))];
    dialog(x ? (sched ? x.title : 'تعديل الموضوع') : 'موضوع جديد', body, async () => {
      const b = sched ? { publish_at: ctIso(at.value) } : { title: f.title.value, title_en: f.title_en.value, keyword: f.keyword.value, internal_link: f.internal_link.value, category: cat.value, angle: angle.value, planned_for: day.value || null, publish_at: ctIso(at.value) };
      const r = x ? await api('PATCH', `/api/app/content/items/${x.id}`, b) : await api('POST', '/api/app/content/topics', b); toast('حُفظ'); route(); return r; }, 'حفظ');
  }
  async function ctShare(main, s, o) {
    const [posts, arts] = await Promise.all([api('GET', '/api/app/content/items?stream=blog_social&kind=post&limit=500&order=desc'), api('GET', '/api/app/content/items?kind=article&status=published&limit=500&order=desc')]); const ex = new Set(s.settings.excluded_slugs);
    const wait = posts.items.filter(p => p.status === 'review'); if (wait.length) main.appendChild(h('section', { class: 'card' }, h('h2', null, 'تنتظر اعتمادك'), h('div', { class: 'ct-posts' }, wait.map(ctPost))));
    main.appendChild(h('section', { class: 'card' }, h('h2', null, 'المقالات وحالة مشاركتها'), h('p', { class: 'small muted' }, o.next_share ? `التالي في الدور: ${o.next_share.title}` : 'كل المقالات المتاحة تمت مشاركتها.'),
      h('div', { class: 'ct-list' }, arts.items.map(a => { const mine = posts.items.filter(p => p.slug === a.slug && p.status !== 'cancelled'); const off = ex.has(a.slug); const before = a.data.shared_before;
        return h('div', { class: 'ct-row' }, h('div', { class: 'ct-row-d' }, h('bdi', null, RY(a.publish_at, { day: 'numeric', month: 'short' }))), h('div', { class: 'ct-row-m' }, h('b', null, a.title), h('div', { class: 'row ct-chips' }, mine.map(p => h('button', { class: 'ct-chipbtn', type: 'button', onclick: () => ctPostDialog(p) }, ctChan(p.channel), ctTag(CT_ST, p.status))))),
          mine.length ? null : h('span', { class: 'ct-tag' }, off ? 'مستبعد' : before ? 'شُورك سابقاً' : 'في الانتظار'),
          !mine.length && can('content.write') ? h('div', { class: 'row ct-row-a' }, h('button', { class: 'btn sm', type: 'button', onclick: () => ctAct(() => api('PUT', '/api/app/content/streams/blog_social', { settings: { excluded_slugs: off ? [...ex].filter(y => y !== a.slug) : [...ex, a.slug] } }), off ? 'رجع للدور' : 'استُبعد') }, off ? 'إرجاع للدور' : 'استبعاد')) : null); }))));
    if (can('content.write')) ctStream(main, s, o);
  }

  // ---------- page 2: social media ----------
  async function viewContentSocial() {
    if (ctGate('social')) return null;
    const qs = new URLSearchParams(location.hash.split('?')[1] || ''); const tab0 = qs.get('tab') || 'schedule'; const tab = tab0 === 'schedule' ? '' : tab0; const o = await api('GET', '/api/app/content/overview'); o.channels = o.channels || []; o.streams = o.streams || []; o.guides_waiting = o.guides_waiting || []; const s = o.streams.find(x => x.key === 'social') || { enabled: false, counts: {} };
    const main = shell('السوشال ميديا', null, ctActions(s, 'جهّز محتوى الآن', o)); main.classList.add('ct-page');
    const nx = tab ? null : await cdNext();
    add(main, [ctSyncNote(o), !s.enabled ? h('div', { class: 'notice' }, 'النشر التلقائي للسوشال متوقف حالياً: تقدر تخطط المواضيع وتجدولها هنا، ولن يُنشر شيء تلقائياً حتى تربط حساباتك وتفعّل المنفّذ من تبويب الإعدادات.') : null, nx ? cdChannels(nx) : null, ctStrip(s, o, !!nx), tab === '' ? ctHowSocial() : null, ctTabs('#/social', [['schedule', 'الجدول', s.counts.review], ['guides', 'التعليمات', o.guides_waiting.filter(k => k.startsWith('social')).length], ['runs', 'السجل'], ['settings', 'الإعدادات']], tab || 'schedule')]);
    if (tab === 'guides') return ctGuides(main, ['social-playbook', 'social-run'], o);
    if (tab === 'runs') return ctRuns(main, 'social');
    if (tab === 'settings') { if (can('content.write')) ctStream(main, s, o); if (can('content.manage')) main.appendChild(h('section', { class: 'card' }, h('div', { class: 'nx-row' }, h('div', null, h('h2', null, 'الربط'), h('p', { class: 'small muted' }, 'اتصالات المساعدين والمدونة والسوشال ميديا تُدار من صفحة واحدة، ومعها حالة كل ربط.')), h('span', { class: 'spacer' }), h('a', { class: 'btn', href: '#/mcp' }, icon('plug'), 'فتح صفحة الربط')))); return null; }
    const past = qs.get('when') === 'past'; const ch = qs.get('ch') || ''; const today = ctDay(Date.now()); const link = (w, c) => { const p = new URLSearchParams(); p.set('tab', 'schedule'); if (w) p.set('when', 'past'); if (c) p.set('ch', c); return `#/social?${p}`; };
    const back = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10); const r = await api('GET', `/api/app/content/items?kind=post&limit=500${past ? `&order=desc&from=${back}&to=${today}` : `&from=${today}`}${ch ? `&channel=${ch}` : ''}`);
    if (!past) main.appendChild(ctSocialPlan((await api('GET', '/api/app/content/items?stream=social&kind=post&status=planned&limit=500')).items, o));
    const list = r.items.filter(p => p.status !== 'cancelled' && p.status !== 'planned' && (past ? new Date(p.publish_at) < Date.now() : p.status !== 'published' && (new Date(p.publish_at) >= Date.now() - 36e5 || p.status === 'failed')));
    main.appendChild(h('div', { class: 'row ct-filter' }, h('div', { class: 'an-seg' }, h('a', { href: link(false, ch), class: past ? '' : 'on' }, 'القادم'), h('a', { href: link(true, ch), class: past ? 'on' : '' }, 'آخر 14 يوماً')), h('div', { class: 'an-seg' }, h('a', { href: link(past, ''), class: ch ? '' : 'on' }, 'كل القنوات'), o.channels.map(c => h('a', { href: link(past, c.service), class: ch === c.service ? 'on' : '' }, (CT_CH[c.service] || [c.service])[0]))), h('span', { class: 'spacer' }), h('span', { class: 'small muted' }, o.synced_at ? ['آخر تحديث من Buffer: ', ctTime(o.synced_at)] : '')));
    if (!list.length) { main.appendChild(!o.channels.length
      ? h('section', { class: 'card' }, h('h2', null, 'اربط حسابات السوشال الخاصة بك'),
          h('p', { class: 'small muted' }, 'لا توجد حسابات مربوطة بعد. اربط حساباتك عبر Buffer من صفحة الربط، وفعّل القنوات التي تريد النشر عليها، وستظهر هنا منشوراتك المجدولة والمنشورة.'),
          h('div', { class: 'row' }, h('a', { class: 'btn primary', href: '#/mcp' }, icon('plug'), 'ربط الحسابات'), h('a', { class: 'btn', href: '#/social?tab=settings' }, icon('settings'), 'إعدادات السوشال')))
      : h('div', { class: 'card muted' }, past ? 'لا توجد منشورات في هذه الفترة.' : 'لا يوجد محتوى مجدول. يظهر هنا كل منشور مع وقت إرساله، بما فيها ما يُضاف في Buffer مباشرة.')); return null; }
    const days = [...new Set(list.map(p => ctDay(p.publish_at)))];
    for (const d of days) { const ps = list.filter(p => ctDay(p.publish_at) === d); main.appendChild(h('section', { class: 'ct-day' }, h('h2', null, ctDayName(d), h('span', { class: 'ct-n' }, num(ps.length))), h('div', { class: 'ct-posts' }, ps.map(ctPost)))); }
    return null;
  }
  const ctMedia = (p) => [...(p.media || []), ...((p.data || {}).thread || []).flatMap(t => t.media || [])];
  function ctThumb(p) { const m = ctMedia(p)[0]; const img = m && (m.type === 'image' ? m.url : m.thumbnail); return img ? h('img', { class: 'ct-thumb', src: img, alt: '', loading: 'lazy' }) : m ? h('span', { class: 'ct-thumb ct-vid' }, icon('player-play')) : h('span', { class: 'ct-thumb' }, icon('message-2')); }
  function ctPost(p) {
    return h('button', { class: 'ct-post', type: 'button', onclick: () => ctPostDialog(p) }, ctThumb(p), h('span', { class: 'ct-post-b' }, h('span', { class: 'row' }, ctTime(p.publish_at), ctChan(p.channel), ctTag(CT_ST, p.status), ['scheduled', 'approved'].includes(p.status) ? cdChip(p.publish_at) : null, p.slug ? h('span', { class: 'ct-tag' }, 'مقال') : null, p.origin === 'import' ? h('span', { class: 'ct-tag' }, 'من Buffer') : null), h('span', { class: 'ct-text', dir: 'auto' }, p.text || p.title), p.error ? h('span', { class: 'small ct-err' }, p.error) : null));
  }
  // Planned social topics: ideas the executor makes before inventing new ones.
  function ctSocialTopic(x, onDay, services) {
    const d = (x && x.data) || {}; const list = services && services.length ? services : Object.keys(CT_CH);
    const title = h('input', { type: 'text', required: true, maxlength: 300, value: (x && x.title) || '', placeholder: 'الفكرة باختصار، مثل: خطأ يكلف المتجر مبيعاته' });
    const day = h('input', { type: 'date', value: (x && x.planned_for) || onDay || '' });
    const pillar = h('input', { type: 'text', maxlength: 200, value: d.pillar || '', placeholder: 'ركيزة المحتوى كما في الدليل' });
    const angle = h('textarea', { rows: 3, value: d.angle || '', placeholder: 'الزاوية: ما النقطة التي يركز عليها المنشور؟' });
    const boxes = list.map(c => { const box = h('input', { type: 'checkbox', value: c, checked: (d.channels || []).includes(c) }); return { c, box, el: h('label', { class: 'check' }, box, h('span', null, (CT_CH[c] || [c])[0])) }; });
    const body = [fld('الموضوع أو الفكرة', title, null, true), h('div', { class: 'grid2' }, fld('التاريخ المخطط', day, 'اتركه فارغاً ليُنفَّذ بعد المواضيع المؤرخة.'), fld('الركيزة', pillar)),
      h('div', { class: 'f' }, h('span', null, 'القنوات'), h('div', { class: 'row ct-chips' }, boxes.map(b => b.el)), h('small', null, 'بدون اختيار يعني كل القنوات.')),
      fld('الزاوية', angle),
      x && can('content.write') ? h('div', { class: 'row' }, h('button', { class: 'btn sm danger', type: 'button', onclick: () => { if (confirm('حذف الموضوع من خطة السوشال؟')) ctAct(async () => { const r = await api('POST', `/api/app/content/items/${x.id}/cancel`); const dl = document.querySelector('dialog'); if (dl) dl.close(); return r; }, 'حُذف من الخطة'); } }, icon('trash'), 'حذف من الخطة')) : null];
    dialog(x ? 'تعديل موضوع السوشال' : 'موضوع سوشال جديد', body, async () => {
      const b = { title: title.value, planned_for: day.value || null, channels: boxes.filter(b2 => b2.box.checked).map(b2 => b2.c), pillar: pillar.value, angle: angle.value };
      const r = x ? await api('PATCH', `/api/app/content/items/${x.id}`, b) : await api('POST', '/api/app/content/social-topics', b); toast('حُفظ'); route(); return r; }, 'حفظ');
  }
  function ctSocialPlan(items, o) {
    const services = o.channels.map(c => c.service); const write = can('content.write');
    const row = (x) => { const d = x.data || {}; const chans = (d.channels || []).length ? d.channels.map(c => (CT_CH[c] || [c])[0]).join('، ') : 'كل القنوات';
      return h('div', { class: 'ct-row' }, h('div', { class: 'ct-row-d' }, h('bdi', null, x.planned_for ? RY(`${x.planned_for}T12:00:00+03:00`, { day: 'numeric', month: 'short' }) : 'بلا موعد')),
        h('div', { class: 'ct-row-m' }, h('b', null, x.title), h('div', { class: 'small muted' }, [chans, d.pillar].filter(Boolean).join(' · ')), d.angle ? h('div', { class: 'small muted' }, d.angle) : null),
        ctTag(CT_ST, x.status),
        write ? h('div', { class: 'row ct-row-a' },
          h('button', { class: 'btn sm', type: 'button', title: 'تعديل الموضوع', 'aria-label': `تعديل ${x.title}`, onclick: () => ctSocialTopic(x, null, services) }, icon('pencil')),
          h('button', { class: 'btn sm danger', type: 'button', title: 'حذف من الخطة', 'aria-label': `حذف ${x.title}`, onclick: () => { if (confirm('حذف الموضوع من خطة السوشال؟')) ctAct(() => api('POST', `/api/app/content/items/${x.id}/cancel`), 'حُذف من الخطة'); } }, icon('trash'))) : null); };
    return h('section', { class: 'card' }, h('div', { class: 'nx-row' }, h('div', null, h('h2', null, 'خطة مواضيع السوشال'),
      h('p', { class: 'small muted' }, 'ينفّذ المساعد المنفّذ هذه المواضيع أولاً في أيامها، قبل ابتكار مواضيع جديدة. تظهر أيضاً في تقويم المحتوى.')),
      h('span', { class: 'spacer' }), write ? ctBtn('plus', 'إضافة موضوع', () => ctSocialTopic(null, null, services), 'primary') : null),
      items.length ? h('div', { class: 'ct-list' }, items.map(row)) : h('p', { class: 'muted' }, 'الخطة فارغة. أضف مواضيع، وإلا ابتكر المساعد المنفّذ مواضيع كل ليلة وفق الدليل.'));
  }
  function ctPostDialog(p) {
    const d = p.data || {}; const media = ctMedia(p); const edit = can('content.write') && ['review', 'approved', 'scheduled'].includes(p.status); const thread = (d.thread || []).length > 0;
    const t = h('textarea', { rows: 8, dir: 'auto', value: p.text || '', readonly: !edit || thread }); const at = h('input', { type: 'datetime-local', value: ctLocal(p.publish_at), disabled: !edit });
    const go = (path, msg, body) => async () => { if (await act(() => api('POST', `/api/app/content/items/${p.id}/${path}`, body || {}), msg)) { const dl = document.querySelector('dialog'); if (dl) dl.close(); route(); } };
    const body = h('div', null, h('div', { class: 'row' }, ctChan(p.channel), ctTag(CT_ST, p.status), p.url ? h('a', { class: 'btn sm', href: p.url, target: '_blank', rel: 'noopener' }, icon('external-link'), 'فتح المنشور') : null), p.error ? h('div', { class: 'msg err small' }, p.error) : null,
      media.length ? h('div', { class: 'ct-media' }, media.map(m => (m.type === 'video' ? h('video', { src: m.url, poster: m.thumbnail || undefined, controls: true, preload: 'metadata' }) : h('a', { href: m.url, target: '_blank', rel: 'noopener' }, h('img', { src: m.url, alt: m.alt || '', loading: 'lazy' }))))) : null,
      thread ? h('ol', { class: 'ct-thread' }, d.thread.map(x => h('li', { dir: 'auto' }, x.text))) : fld('النص', t), fld('وقت الإرسال (توقيت الرياض)', at, p.status === 'scheduled' ? 'أي تعديل ينعكس في Buffer مباشرة.' : null), d.concept ? h('p', { class: 'small muted' }, `الفكرة: ${d.concept}${d.sound ? ` · الصوت: ${d.sound}` : ''}`) : null,
      h('div', { class: 'row' }, p.status === 'review' && can('content.approve') ? [h('button', { class: 'btn sm primary', type: 'button', onclick: go('approve', 'اعتُمد المنشور') }, icon('check'), 'اعتماد'), h('button', { class: 'btn sm', type: 'button', onclick: () => ctReturn(p) }, icon('x'), 'رفض')] : null,
        p.status === 'failed' && can('content.approve') ? h('button', { class: 'btn sm primary', type: 'button', onclick: () => { if (confirm('تأكدت من الحساب أن المنشور لم يُنشر؟ ستُرسل نسخة جديدة.')) go('retry', 'سيُرسل خلال دقائق')(); } }, icon('refresh'), 'إعادة الإرسال') : null,
        edit || p.status === 'failed' ? h('button', { class: 'btn sm danger', type: 'button', onclick: () => { if (confirm('إلغاء المنشور؟')) go('cancel', 'أُلغي المنشور')(); } }, icon('trash'), 'إلغاء المنشور') : null));
    dialog('المنشور', body, async () => { if (!edit) return true; const b = {}; if (!thread && t.value.trim() !== (p.text || '').trim()) b.text = t.value; if (ctLocal(p.publish_at) !== at.value) b.publish_at = ctIso(at.value); if (!Object.keys(b).length) return true; const r = await api('PATCH', `/api/app/content/items/${p.id}`, b); toast('حُفظ'); route(); return r; }, edit ? 'حفظ' : 'إغلاق');
  }

  // ---------- shared tabs: run log, instructions, settings ----------
  async function ctRuns(main, streams) {
    const r = await api('GET', `/api/app/content/runs?stream=${streams}`); const name = { blog: 'كتابة مقال', blog_social: 'مشاركة مقال', social: 'محتوى السوشال' }; const why = { schedule: 'تلقائي', manual: 'من اللوحة', chat: 'من الشات' };
    main.appendChild(h('section', { class: 'card' }, h('h2', null, 'سجل التشغيل'), r.items.length ? h('div', { class: 'ct-list' }, r.items.map(x => h('details', { class: 'ct-run' }, h('summary', null, h('span', { class: 'ct-row-d' }, h('bdi', null, RY(x.created_at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))), h('b', null, name[x.stream]), h('span', { class: 'small muted' }, why[x.origin]), h('span', { class: 'spacer' }), ctTag(CT_RUN, x.status)),
      h('div', { class: 'ct-run-b' }, x.fire_error ? h('div', { class: 'msg err small' }, `بدء التنفيذ الفوري: ${x.fire_error}`) : null, x.error && x.error !== x.report ? h('div', { class: 'msg err small' }, x.error === 'not finished in time' ? 'لم تصل نتيجة قبل وقت التنبيه.' : x.error) : null, x.report ? h('p', { class: 'ct-report', dir: 'auto' }, x.report) : null,
        h('div', { class: 'row' }, x.session_url ? h('a', { class: 'btn sm', href: x.session_url, target: '_blank', rel: 'noopener' }, icon('external-link'), 'جلسة التنفيذ') : null, ['queued', 'fired', 'claimed'].includes(x.status) && can('content.write') ? ctBtn('x', 'إيقاف', () => { if (confirm('إيقاف هذا التشغيل؟')) ctAct(() => api('POST', `/api/app/content/runs/${x.id}/stop`), 'أُوقف'); }, 'danger') : null))))) : h('p', { class: 'muted' }, 'لم يعمل بعد.')));
  }
  // Line diff (longest common subsequence) so a proposal shows exactly what changes.
  function ctDiff(a, b) {
    const A = String(a || '').split('\n'); const B = String(b || '').split('\n'); let s = 0; while (s < A.length && s < B.length && A[s] === B[s]) s++; let ea = A.length; let eb = B.length; while (ea > s && eb > s && A[ea - 1] === B[eb - 1]) { ea--; eb--; }
    const x = A.slice(s, ea); const y = B.slice(s, eb); const out = []; const same = (n) => { if (n) out.push(['', `${num(n)} سطر بدون تغيير`, 'gap']); }; same(s);
    if (x.length * y.length > 4e6) { x.forEach(l => out.push(['-', l])); y.forEach(l => out.push(['+', l])); } else {
      const w = y.length + 1; const T = new Uint16Array((x.length + 1) * w); for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) T[i * w + j] = x[i] === y[j] ? T[(i + 1) * w + j + 1] + 1 : Math.max(T[(i + 1) * w + j], T[i * w + j + 1]);
      let i = 0; let j = 0; while (i < x.length || j < y.length) { if (i < x.length && j < y.length && x[i] === y[j]) { out.push(['', x[i]]); i++; j++; } else if (j >= y.length || (i < x.length && T[(i + 1) * w + j] >= T[i * w + j + 1])) out.push(['-', x[i++]]); else out.push(['+', y[j++]]); } }
    same(A.length - ea); return h('div', { class: 'ct-diff', dir: 'auto' }, out.map(([k, l, g]) => h('div', { class: g || (k === '+' ? 'add' : k === '-' ? 'del' : '') }, l || ' ')));
  }
  // Plain explanations next to the settings they explain (owner 6.76).
  const ctNote = (title, ...lines) => h('div', { class: 'ct-help' }, h('span', { class: 'ct-help-i' }, icon('info-circle')), h('div', null, h('b', null, title), h('ul', null, lines.filter(Boolean).map(l => h('li', null, l)))));
  const ctHm = (t) => RY(`2026-01-01T${t}:00+03:00`, { hour: 'numeric', minute: '2-digit' });
  /** How the times of a section work together, with an example from its own saved settings. */
  function ctTimesNote(s, o) {
    const c = s.settings; const run = c.run_times[0]; const times = o.claude.pass_times; const nextDay = !o.claude.linked && !times.some(t => t >= run); const pass = o.claude.linked ? run : (times.find(t => t >= run) || times[0]);
    const go = `يبدأ التجهيز ${ctHm(pass)}${nextDay ? ' من اليوم التالي' : ''}`;
    const example = s.key === 'blog' ? (nextDay || pass >= c.publish_time ? `${go}، وهذا بعد وقت النشر ${ctHm(c.publish_time)}، فينزل المقال مباشرة بعد ما يكتمل.` : `${go}، وينزل المقال ${ctHm(c.publish_time)}.`) : s.key === 'social' ? `${go}، وتنزل المنشورات في أوقات كل قناة المكتوبة تحت.` : `${go}، وتنزل المنشورات بعده في أقرب وقت فاضي.`;
    return ctNote('كيف تعمل المواعيد؟', [h('b', null, 'وقت التجهيز: '), 'متى يبدأ المساعد المنفّذ العمل. ليس وقت النشر.'],
      [h('b', null, 'وقت النشر: '), s.key === 'blog_social' ? 'تختاره اللوحة: أقرب وقت فاضي لكل قناة بعد ما تجهز المنشورات.' : 'تحدده اللوحة وتلتزم به، حتى لو جهز المحتوى قبله بساعات.'], [h('b', null, 'مثال بإعداداتك المحفوظة: '), example],
      'أي تعديل هنا يُطبق من التشغيل القادم، ولا تحتاج تغيير شيء عند المساعد المنفّذ. المجدول من قبل لا يتغير وقته إلا إذا عدّلته من صفحته.',
      !o.claude.linked && can('content.manage') ? ['المساعد المنفّذ يمر على اللوحة الساعة ', times.map(ctHm).join('، '), '. هذه الأوقات وحدها محفوظة عند المنفّذ أيضاً، وتُعدَّل في المكانين. ', h('a', { href: '#/mcp?tab=mcp' }, 'التفاصيل')] : null);
  }
  async function ctGuides(main, keys, o) {
    const all = (await api('GET', '/api/app/content/guides')).items; const edit = can('content.manage');
    const names = { blog: 'كتابة المقالات', blog_social: 'نشر المقالات في السوشال', social: 'محتوى السوشال ميديا' }; const off = o.streams.filter(s => !s.enabled && (keys.includes('social-run') ? s.key === 'social' : s.key !== 'social')).map(s => names[s.key]);
    main.appendChild(ctNote('كيف تعمل التعليمات؟', 'مكانها هذه الصفحة فقط. يقرأ المساعد المنفّذ آخر نسخة معتمدة كاملة قبل كل عمل، فلا تحتاج تغيير شيء فيه.', 'التعديل يُطبق من التشغيل القادم. المكتوب قبله لا يتغير.', 'كل حفظ إصدار جديد، وتقدر ترجع لأي إصدار سابق.',
      off.length ? h('b', null, `متوقف الآن في اللوحة: ${off.join('، ')}. أي تعديل على تعليماته يُحفظ، ويُطبق في العمل التلقائي بعد تشغيل القسم من الإعدادات.`) : null));
    for (const k of keys) { const g = all.find(x => x.key === k);
      main.appendChild(h('section', { class: 'card' }, h('div', { class: 'nx-row' }, h('div', null, h('h2', null, g.title), h('p', { class: 'small muted' }, g.version ? [`الإصدار ${num(g.version)} · `, h('bdi', null, fmtDate(g.updated_at)), g.note ? ` · ${g.note}` : ''] : 'لم تُضف بعد', g.shared ? ' · مشترك مع قسم مشاركة المقالات' : '')), h('span', { class: 'spacer' }),
        g.version ? ctBtn('history', 'الإصدارات', () => ctVersions(g)) : null, edit ? ctBtn('pencil', g.version ? 'تعديل' : 'إضافة', () => ctGuideEdit(g), 'primary') : null),
        g.draft ? h('div', { class: 'ct-draft' }, h('b', null, 'تعديل مقترح من الشات'), h('p', { class: 'small muted' }, h('bdi', null, fmtDate(g.draft.at)), g.draft.note ? ` · ${g.draft.note}` : '', ` · ${num(g.draft.body.length)} حرف · بصمة النص `, h('bdi', { class: 'mono' }, g.draft.sha256.slice(0, 12))), g.version ? ctDiff(g.body, g.draft.body) : h('pre', { class: 'ct-body', dir: 'auto' }, g.draft.body),
          edit ? h('div', { class: 'row' }, ctBtn('check', 'اعتماد ونشر', () => { if (confirm('اعتماد هذا النص؟ يُطبق من التشغيل القادم.')) ctAct(() => api('POST', `/api/app/content/guides/${k}/decide`, { accept: true, expected_sha256: g.draft.sha256 }), 'اعتُمد الإصدار الجديد'); }, 'primary'), ctBtn('x', 'رفض', () => { if (confirm('رفض المقترح؟')) ctAct(() => api('POST', `/api/app/content/guides/${k}/decide`, { accept: false }), 'رُفض المقترح'); })) : null) : null,
        g.version ? h('details', null, h('summary', { class: 'small' }, 'عرض النص الحالي'), h('pre', { class: 'ct-body', dir: 'auto' }, g.body)) : null)); }
  }
  function ctGuideEdit(g) {
    const t = h('textarea', { rows: 22, dir: 'auto', class: 'ct-edit', value: g.body || '', required: true }); const n = h('input', { type: 'text', maxlength: 300, placeholder: 'مثلاً: منع اللون الذهبي في الأغلفة' });
    dialog(g.title, [t, fld('ماذا غيّرت؟', n)], async () => { const r = await api('PUT', `/api/app/content/guides/${g.key}`, { body: t.value, note: n.value, expected_version: g.version }); toast('حُفظ كإصدار جديد'); route(); return r; }, 'حفظ كإصدار جديد');
  }
  async function ctVersions(g) {
    const r = await api('GET', `/api/app/content/guides/${g.key}/versions`);
    dialog(`إصدارات «${g.title}»`, h('div', { class: 'ct-list' }, r.items.map((v, i) => h('details', { class: 'ct-run' }, h('summary', null, h('b', null, `الإصدار ${num(v.version)}`), h('span', { class: 'small muted' }, h('bdi', null, fmtDate(v.created_at)), v.note ? ` · ${v.note}` : ''), h('span', { class: 'spacer' }), v.version === g.version ? h('span', { class: 'ct-tag ok' }, 'الحالي') : null), r.items[i + 1] ? ctDiff(r.items[i + 1].body, v.body) : h('pre', { class: 'ct-body', dir: 'auto' }, v.body),
      v.version !== g.version && can('content.manage') ? ctBtn('refresh', 'استرجاع هذا الإصدار', async () => { if (confirm(`استرجاع الإصدار ${v.version}؟`) && await act(() => api('POST', `/api/app/content/guides/${g.key}/restore`, { version: v.version }), 'استُرجع')) { const d = document.querySelector('dialog'); if (d) d.close(); route(); } }) : null))), async () => true, 'إغلاق');
  }
  function ctTimes(list, label, hint) {
    const st = [...list]; const box = h('div', { class: 'ct-times' });
    const draw = () => { clear(box); st.forEach((t, i) => box.appendChild(h('span', { class: 'ct-timebox' }, h('input', { type: 'time', value: t, required: true, 'aria-label': label, onchange: (e) => { st[i] = e.target.value; } }), h('button', { type: 'button', class: 'btn sm', 'aria-label': 'حذف الوقت', onclick: () => { st.splice(i, 1); draw(); } }, icon('x'))))); box.appendChild(ctBtn('plus', 'وقت', () => { st.push('12:00'); draw(); })); }; draw();
    return { el: h('div', { class: 'f' }, h('span', null, label), box, hint ? h('small', null, hint) : null), value: () => st.filter(Boolean) };
  }
  // On/off, timing, approval and checks of one section.
  function ctStream(main, s, o) {
    const c = s.settings; const name = { blog: 'كتابة المقالات', blog_social: 'نشر المقالات في السوشال', social: 'محتوى السوشال ميديا' }[s.key]; const put = (b, m) => ctAct(() => api('PUT', `/api/app/content/streams/${s.key}`, b), m); const manage = can('content.manage');
    main.appendChild(h('section', { class: 'card ct-switch' + (s.enabled ? ' on' : '') }, h('div', { class: 'nx-row' }, h('div', null, h('h2', null, `${name}: ${s.enabled ? 'يعمل تلقائياً' : 'متوقف'}`), h('p', { class: 'small muted' }, s.enabled ? ['التشغيل القادم: ', ctWhen(s.next_run_at)] : 'لن يبدأ شيء تلقائياً، ولن تُرسل المنشورات الجاهزة لهذا القسم.')), h('span', { class: 'spacer' }),
      h('button', { class: 'btn ' + (s.enabled ? 'danger' : 'primary'), type: 'button', disabled: !s.enabled && s.setup.length > 0, onclick: () => { if (confirm(s.enabled ? 'إيقاف التشغيل الآلي؟' : 'تشغيل القسم آلياً؟ إذا كانت مهمة قديمة عند أي مساعد تنشر نفس المحتوى فأوقفها أولاً حتى لا يتكرر.')) put({ enabled: !s.enabled }, s.enabled ? 'أُوقف' : 'يعمل الآن'); } }, s.enabled ? 'إيقاف' : 'تشغيل')),
      s.setup.length ? h('div', { class: 'ct-setup' }, h('b', null, 'أكمل هذه الخطوات أولاً:'), h('ul', null, s.setup.map(x => h('li', null, x.text)))) : null));
    main.appendChild(ctTimesNote(s, o));
    const days = CT_DAYS.map((d, i) => h('label', { class: 'check' }, h('input', { type: 'checkbox', value: i, checked: c.days.includes(i) }), h('span', null, d))); const runs = ctTimes(c.run_times, s.key === 'blog' ? 'متى يبدأ المساعد المنفّذ الكتابة؟' : 'متى يبدأ المساعد المنفّذ التجهيز؟', o.claude.linked ? 'توقيت الرياض. يبدأ في الوقت المحدد بفارق دقيقة تقريباً.' : 'توقيت الرياض. ينفّذه المساعد المنفّذ في أول مرور بعد هذا الوقت. وقت النشر نفسه دقيق ولا يتأثر.');
    const n = (k, min, max) => h('input', { type: 'number', min, max, value: c[k], required: true }); const alert = n('alert_after_minutes', 15, 720); const pub = s.key === 'blog' ? h('input', { type: 'time', value: c.publish_time, required: true }) : null; const gap = s.key !== 'blog' ? n('min_gap_minutes', 0, 240) : null; const hor = s.key === 'social' ? n('horizon_days', 1, 14) : null;
    const slots = s.key === 'social' ? o.channels.map(ch => { const v = c.slots[ch.service] || { week: [], weekend: [] }; return { k: ch.service, w: ctTimes(v.week, 'الأحد إلى الخميس'), e: ctTimes(v.weekend, 'الجمعة والسبت') }; }) : [];
    main.appendChild(h('form', { class: 'card', onsubmit: (e) => { e.preventDefault(); const b = { days: days.map(l => l.querySelector('input')).filter(i => i.checked).map(i => Number(i.value)), run_times: runs.value(), alert_after_minutes: Number(alert.value) }; if (pub) b.publish_time = pub.value; if (gap) b.min_gap_minutes = Number(gap.value); if (hor) b.horizon_days = Number(hor.value);
      if (slots.length) b.slots = { ...c.slots, ...Object.fromEntries(slots.map(x => [x.k, { week: x.w.value(), weekend: x.e.value() }])) }; put({ settings: b }, 'حُفظت المواعيد'); } }, h('h2', null, 'المواعيد'), h('div', { class: 'f' }, h('span', null, 'الأيام'), h('div', { class: 'row ct-days' }, days)), runs.el,
      slots.length ? h('div', null, h('h3', null, 'أوقات النشر لكل قناة'), slots.map(x => h('fieldset', { class: 'ct-slot' }, h('legend', null, ctChan(x.k)), x.w.el, x.e.el))) : null,
      h('div', { class: 'grid2' }, pub ? fld('وقت نشر المقال', pub, 'إذا اكتمل بعد هذا الوقت يُنشر مباشرة.') : null, hor ? fld('كم يوماً يجهّز مقدماً؟', hor) : null, gap ? fld('أقل فاصل بين منشورين في القناة (دقيقة)', gap) : null, fld('نبّهني إذا لم يكتمل خلال (دقيقة)', alert, 'تنبيه في اللوحة وبالبريد.')), h('button', { class: 'btn primary', type: 'submit' }, 'حفظ المواعيد')));
    if (!manage) return;
    const mode = h('select', null, h('option', { value: 'auto' }, 'ينشر تلقائياً بعد اجتياز الفحص'), h('option', { value: 'review' }, 'ينتظر اعتمادي دائماً')); mode.value = c.review; const chat = h('input', { type: 'checkbox', checked: c.chat_approval }); const fw = h('textarea', { rows: 2, value: (c.forbidden_words || []).join('\n') });
    const cats = s.key === 'blog' ? Object.entries(CT_CAT).map(([k, l]) => h('label', { class: 'check' }, h('input', { type: 'checkbox', value: k, checked: c.review_categories.includes(k) }), h('span', null, l))) : []; const mw = s.key === 'blog' ? n('min_words', 100, 5000) : null; const ms = s.key === 'blog' ? n('min_sources', 0, 20) : null;
    const sz = c.sizes ? o.channels.flatMap(ch => ['image', 'video'].map(t => ({ ch: ch.service, t, i: h('input', { type: 'text', class: 'ltr', dir: 'ltr', pattern: '[0-9]{3,4}x[0-9]{3,4}', value: ((c.sizes[ch.service] || {})[t]) || '' }) }))) : [];
    main.appendChild(h('form', { class: 'card', onsubmit: (e) => { e.preventDefault(); const b = { review: mode.value, chat_approval: chat.checked, forbidden_words: fw.value.split('\n').map(x => x.trim()).filter(Boolean) }; if (mw) Object.assign(b, { min_words: Number(mw.value), min_sources: Number(ms.value), review_categories: cats.map(l => l.querySelector('input')).filter(i => i.checked).map(i => i.value) });
      if (sz.length) { b.sizes = clone(c.sizes); for (const x of sz) { b.sizes[x.ch] = b.sizes[x.ch] || {}; if (x.i.value) b.sizes[x.ch][x.t] = x.i.value; else delete b.sizes[x.ch][x.t]; } } put({ settings: b }, 'حُفظت القواعد'); } }, h('h2', null, 'الاعتماد والفحص'), fld('قبل النشر', mode),
      cats.length ? h('div', { class: 'f' }, h('span', null, 'تصنيفات تنتظر اعتمادي دائماً'), h('div', { class: 'row ct-days' }, cats), h('small', null, 'ننصح بها لمقالات الأنظمة والامتثال.')) : null, h('label', { class: 'check' }, chat, h('span', null, 'اسمح بالاعتماد من الشات عندما أطلبه')),
      sz.length ? h('div', null, h('h3', null, 'المقاسات الملزمة'), h('p', { class: 'small muted' }, 'تقيس اللوحة كل ملف بنفسها وترفض أي مقاس مختلف.'), h('div', { class: 'nx-grid' }, sz.map(x => fld(`${(CT_CH[x.ch] || [x.ch])[0]}: ${x.t === 'image' ? 'صورة' : 'فيديو'}`, x.i)))) : null,
      mw ? h('div', { class: 'grid2' }, fld('أقل عدد كلمات', mw), fld('أقل عدد مصادر خارجية', ms)) : null, fld('كلمات ممنوعة (كلمة في كل سطر)', fw, 'أي محتوى يحويها يُرفض آلياً. الشرطة الطويلة ممنوعة دائماً.'), h('button', { class: 'btn primary', type: 'submit' }, 'حفظ القواعد')));
  }
  async function ctConnections(main, which) {
    const c = await api('GET', '/api/app/content/connections'); const put = (b, m) => ctAct(() => api('PUT', '/api/app/content/connections', b), m); const state = (ok) => h('span', { class: 'ct-tag ' + (ok ? 'ok' : 'warn') }, ok ? 'مربوط' : 'غير مربوط');
    if (which.includes('blog') && which.includes('buffer')) {
      // Executor summary (owner 6.96): management stays with MCP connections
      // because the executor is an MCP connection governing commands and
      // landing requests too; this tab shows who runs blog/social work.
      const reg = c.pass_registry || [];
      const pinned = reg.find(e => e.mode === 'pinned');
      const pending = reg.filter(e => e.pending_order && !e.order_acknowledged_at).length;
      main.appendChild(h('section', { class: 'card' },
        h('div', { class: 'nx-row' }, h('h2', null, 'المنفّذ والمرور'), h('span', { class: 'spacer' }),
          h('span', { class: 'ct-tag ' + (pinned ? 'ok' : 'info') }, pinned ? 'منفّذ مثبّت' : 'أي اتصال مؤهل')),
        h('p', { class: 'small' }, pinned
          ? ['المساعد المنفّذ الحالي للمدونة والسوشال وكل العمل المجدول: ', h('b', null, pinned.name), ` (${MCP_CLIENT_AR[pinned.client_type] || pinned.client_type})، ومواعيد مروره: ${(pinned.pass_times || []).join('، ')} بتوقيت الرياض.`]
          : 'لا يوجد منفّذ مثبّت: أول اتصال MCP مؤهل يمر يستلم عمل المدونة والسوشال وكل العمل المجدول.'),
        executorScope(),
        pending ? h('p', { class: 'small' }, `أوامر منصة بانتظار تأكيد الاستلام: ${num(pending)}. تصل عند فحص المساعد القادم أو فوراً عبر رابط تشغيله.`) : null,
        h('p', { class: 'small muted' }, 'الإدارة في اتصالات MCP؛ هنا ملخص فقط.'),
        h('a', { class: 'btn', href: '#/mcp?tab=mcp' }, icon('plug'), 'إدارة المنفّذ والمرور في اتصالات MCP')));
    }
    const test = (w) => ctBtn('refresh', 'اختبار', async () => { const r = await act(() => api('POST', `/api/app/content/connections/${w}/test`)); if (r) toast(r.ok ? 'الاتصال يعمل' : r.error, !r.ok); });
    if (which.includes('buffer')) { const k = secretInput(c.buffer.api_key, 'content.buffer.api_key', ''); const lim = h('input', { type: 'number', min: 1, max: 2000, value: c.buffer.queue_limit }); const boxes = c.buffer.channels.map(x => h('label', { class: 'check' }, h('input', { type: 'checkbox', value: x.id, checked: x.enabled }), h('span', null, ctChan(x.service), ' ', h('bdi', null, x.name), x.disconnected ? h('span', { class: 'ct-err' }, ' (مفصول في Buffer)') : null)));
      main.appendChild(h('form', { class: 'card', onsubmit: (e) => { e.preventDefault(); const b = { queue_limit: Number(lim.value) }; if (k.value) b.api_key = k.value; else if (boxes.length) b.enabled = boxes.map(l => l.querySelector('input')).filter(i => i.checked).map(i => i.value); put({ buffer: b }, 'حُفظ ربط Buffer'); } }, h('div', { class: 'nx-row' }, h('h2', null, 'Buffer'), h('span', { class: 'spacer' }), state(c.buffer.api_key.set && boxes.length)), h('p', { class: 'small muted' }, 'أنشئ مفتاح API من إعدادات حسابك في Buffer والصقه هنا. منه تنشر اللوحة وتعرض المجدول.'), fld('مفتاح Buffer', k, 'يُحفظ مشفّراً'),
        boxes.length ? h('div', { class: 'f' }, h('span', null, `القنوات المفعّلة${c.buffer.organization ? ` (${c.buffer.organization})` : ''}`), h('div', { class: 'ct-chs' }, boxes)) : null, fld('حد المنشورات المجدولة لكل قناة في باقتك', lim, 'الباقي ينتظر في طابور اللوحة ويُرسل تلقائياً عند توفر مكان أو عند موعده.'), h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'submit' }, 'حفظ'), c.buffer.api_key.set ? [test('buffer'), ctBtn('refresh', 'تحديث القنوات', () => put({ buffer: { refresh: true } }, 'حُدّثت القنوات'))] : null))); }
    if (which.includes('blog')) {
      // Blog keys per assistant (owner 6.80): مساعدك's existing connector key
      // is the table's first row (untouched), assistant keys follow it.
      const card = h('section', { class: 'card' }); main.appendChild(card);
      const paintBlog = async () => {
        const bk = await api('GET', '/api/app/content/blog-keys').catch(() => ({ client_types: ['muse', 'claude', 'chatgpt', 'custom'], items: [] }));
        const out = h('div');
        const type = h('select', null, bk.client_types.map(t => h('option', { value: t }, MCP_CLIENT_AR[t] || t)));
        const nm = h('input', { type: 'text', maxlength: 80, placeholder: 'مثال: مساعد التسويق، ChatGPT العمل' });
        const expiry = h('select', null, [['', 'بدون انتهاء'], ['30', '30 يوماً'], ['90', '90 يوماً'], ['180', '180 يوماً'], ['365', 'سنة']].map(([v, l]) => h('option', { value: v }, l)));
        const addForm = h('div', { hidden: true },
          h('div', { class: 'grid2' }, fld('نوع المساعد', type), fld('اسم المفتاح', nm, 'اسم يميّزه في القائمة وسجل التدقيق')),
          fld('انتهاء المفتاح', expiry),
          h('p', { class: 'small muted' }, 'المفتاح الجديد مستقل تماماً: إلغاؤه أو انتهاؤه لا يمس مفتاح مساعدك ولا غيره.'),
          h('button', { class: 'btn primary', type: 'button', onclick: async () => {
            const r = await act(() => api('POST', '/api/app/content/blog-keys', { name: nm.value, client_type: type.value,
              expires_days: expiry.value ? Number(expiry.value) : null }), null, out); if (!r) return;
            dialog(`مفتاح مدونة ${MCP_CLIENT_AR[r.client_type] || r.name} جاهز`, [
              h('p', null, 'انسخ الآن. القيمة محفوظة مشفّرة أيضاً، وتقدر تظهرها لاحقاً من صف المفتاح بعد تأكيد كلمة المرور.'),
              h('p', { class: 'small' }, h('b', null, 'رابط موصل المدونة الكامل:')), copyRow(r.connector_url),
              h('p', { class: 'small' }, h('b', null, 'المفتاح وحده (لمن يطلب جزء المفتاح فقط):')), copyRow(r.token),
              h('p', { class: 'small muted' }, 'أو أرسله ترويسة Authorization: Bearer مع الرابط الأساسي رابط موصل مدونتك. الرابط فيه المفتاح، فعامله ككلمة مرور ولا تصوّره.')], async () => true, 'تم');
            paintBlog(); } }, icon('key'), 'إنشاء المفتاح'));
        const k = secretInput(c.blog.token, 'content.blog.token', 'رابط موصل المدونة أو مفتاحه');
        // مساعدك's existing key is the table's first row (owner, 2026-12-18):
        // same save/test/reveal behavior, reachable from the row, and never
        // revocable like an assistant key.
        const claudeEdit = h('tr', { hidden: true }, h('td', { colspan: 7 },
          h('p', { class: 'small muted' }, 'رابط موصل المدونة نفسه المستخدم في مساعدك، وهو مفتاح المدونة الأساسي. منه تفحص اللوحة المقالات وتنشرها، ولا يتأثر بإضافة مفاتيح المساعدين أو إلغائها.'),
          h('form', { onsubmit: (e) => { e.preventDefault(); if (k.value) put({ blog: { token: k.value } }, 'حُفظ ربط المدونة'); } },
            fld('رابط الموصل أو مفتاحه', k, 'يُحفظ مشفّراً'),
            h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'submit' }, 'حفظ')))));
        const claudeRow = h('tr', null,
          h('td', null, 'المفتاح الأساسي', h('div', { class: 'small muted' }, 'مفتاح مدونة منشأتك')),
          h('td', null, 'مدونة المنشأة'),
          h('td', null, badge(c.blog.token.set ? 'active' : 'suspended', c.blog.token.set ? 'مربوط' : 'غير مربوط')),
          h('td', { class: 'small' }, '—'),
          h('td', { class: 'small' }, c.blog.checked_at ? fmtDate(c.blog.checked_at) : '—'),
          h('td', { class: 'small' }, 'بدون انتهاء'),
          h('td', null, h('div', { class: 'row' },
            c.blog.token.set ? test('blog') : null,
            h('button', { class: 'btn sm', type: 'button', onclick: () => { claudeEdit.hidden = !claudeEdit.hidden; } }, 'تعديل'))));
        card.replaceChildren(
          h('div', { class: 'nx-row' }, h('h2', null, 'المدونة'), h('span', { class: 'spacer' }),
            h('button', { class: 'btn', type: 'button', onclick: () => { addForm.hidden = !addForm.hidden; } }, icon('plus'), 'إضافة مفتاح مساعد آخر'),
            state(c.blog.token.set)),
          addForm, out,
          h('h3', null, 'مفاتيح المساعدين'),
          h('div', { class: 'table-responsive' }, h('table', { class: 'table' },
            h('thead', null, h('tr', null, ['المفتاح', 'النوع', 'الحالة', 'أُنشئ', 'آخر استخدام', 'ينتهي', ''].map(x => h('th', null, x)))),
            h('tbody', null, claudeRow, claudeEdit, bk.items.flatMap(t => {
              // Same row treatment as مساعدك's key (owner, 2026-12-18):
              // اختبار + تعديل alongside إلغاء, and the key value itself
              // can be revealed (password-confirmed) and replaced.
              const nmE = h('input', { type: 'text', maxlength: 80, value: t.name });
              const expE = h('select', null, [['keep', t.expires_at ? `إبقاء الانتهاء الحالي (${fmtDate(t.expires_at)})` : 'بدون انتهاء (كما هو)'],
                ['', 'بدون انتهاء'], ['30', '30 يوماً من الآن'], ['90', '90 يوماً من الآن'], ['180', '180 يوماً من الآن'], ['365', 'سنة من الآن']]
                .map(([v, l]) => h('option', { value: v }, l)));
              const valE = secretInput(t.value, null, 'رابط موصل المدونة أو مفتاحه',
                (pw) => api('POST', `/api/app/content/blog-keys/${t.id}/reveal`, { password: pw }));
              const edit = h('tr', { hidden: true }, h('td', { colspan: 7 },
                h('p', { class: 'small muted' }, t.value && t.value.set
                  ? 'المفتاح محفوظ مشفّراً: العين تظهره بعد تأكيد كلمة المرور، و«تغيير» يستبدل قيمته فيعمل الجديد ويتوقف القديم.'
                  : 'هذا المفتاح أُنشئ قبل حفظ القيم مشفّرة، فلا قيمة محفوظة لإظهارها. ألصق قيمة المفتاح الحالية مرة واحدة لحفظها مشفرة وإظهارها لاحقًا، أو الصق قيمة جديدة لاستبداله.'),
                fld('رابط الموصل أو مفتاحه', valE, 'يُحفظ مشفّراً'),
                h('div', { class: 'grid2' }, fld('اسم المفتاح', nmE), fld('انتهاء المفتاح', expE)),
                h('div', { class: 'row' }, h('button', { class: 'btn primary sm', type: 'button', onclick: async () => {
                  const b = { name: nmE.value }; if (expE.value !== 'keep') b.expires_days = expE.value ? Number(expE.value) : null;
                  if (valE.value) b.token = valE.value;
                  if (await act(() => api('POST', `/api/app/content/blog-keys/${t.id}`, b), 'حُفظ تعديل المفتاح', out)) paintBlog(); } }, 'حفظ'))));
              const row = h('tr', null,
                h('td', null, t.name),
                h('td', null, MCP_CLIENT_AR[t.client_type] || t.client_type),
                h('td', null, badge(t.active ? 'active' : 'suspended', t.active ? 'فعّال' : (t.revoked_at ? 'ملغى' : 'منتهي'))),
                h('td', { class: 'small' }, fmtDate(t.created_at)),
                h('td', { class: 'small' }, t.last_used_at ? fmtDate(t.last_used_at) : 'لم يُستخدم'),
                h('td', { class: 'small' }, t.expires_at ? fmtDate(t.expires_at) : 'بدون انتهاء'),
                h('td', null, h('div', { class: 'row' },
                  h('button', { class: 'btn sm', type: 'button', onclick: async () => { const r = await act(() => api('POST', `/api/app/content/blog-keys/${t.id}/test`), null, out);
                    if (r) toast(r.ok ? 'المفتاح فعّال ويعمل' : (r.status === 'revoked' ? 'المفتاح ملغى' : 'المفتاح منتهي'), !r.ok); } }, icon('refresh'), 'اختبار'),
                  h('button', { class: 'btn sm', type: 'button', onclick: () => { edit.hidden = !edit.hidden; } }, 'تعديل'),
                  t.active ? h('button', { class: 'btn sm danger', type: 'button', onclick: async () => { if (confirm(`إلغاء مفتاح مدونة «${t.name}»؟ سيتوقف وحده دون غيره.`) && await act(() => api('POST', `/api/app/content/blog-keys/${t.id}/revoke`), 'أُلغي المفتاح', out)) paintBlog(); } }, 'إلغاء') : null)));
              return [row, edit];
            })))),
          ...(bk.items.length ? [] : [h('p', { class: 'muted' }, 'لا مفاتيح مساعدين آخرين بعد. أضف مفتاحاً من الزر أعلاه.')]));
      };
      await paintBlog();
    }
    if (which.includes('claude')) {
      const pass = ctTimes(c.worker.poll_times || c.claude.poll_times, 'مواعيد مرور المساعد المنفّذ', 'توقيت الرياض. هي نفس مواعيد بطاقة المنفّذ في الأعلى، ونسختها هنا للتنبيه فقط.');
      const card = h('section', { class: 'card' });
      const paintInstant = () => {
        const rows = (c.instant_starts || []).flatMap(t => {
          const u = h('input', { type: 'url', class: 'ltr', dir: 'ltr', value: t.url || '', placeholder: 'https://provider.example/trigger/...' });
          const k = secretInput(t.secret, null, 'رمز التشغيل عند المزود');
          const noTrigger = ['muse', 'chatgpt'].includes(t.client_type);
          const edit = h('tr', { hidden: true }, h('td', { colspan: 4 },
            noTrigger ? h('p', { class: 'small muted' }, 'هذا المزود لا يوفر اليوم نداءً خارجياً لبدء جلسة، فطريقته المرور المجدول. الحقلان متاحان هنا، فإذا فتح المزود النداء مستقبلاً أدخل رابطه ورمزه فيعمل البدء الفوري دون تعديل جديد.') : null,
            fld('رابط التشغيل', u, 'عنوان بدء الجلسة عند مزود المساعد، ويجب أن يبدأ بـ https'),
            fld('الرمز', k, 'سر التحقق أن النداء صادر من هذه اللوحة، ويُحفظ مشفّراً ولا يظهر بعد الحفظ'),
            h('div', { class: 'row' }, h('button', { class: 'btn primary sm', type: 'button', onclick: async () => {
              const b = { url: u.value }; if (k.value) b.secret = k.value;
              const r = await act(() => api('POST', `/api/app/content/instant-starts/${t.connection_id}`, b), 'حُفظ ربط البدء الفوري');
              if (r) { Object.assign(t, r); paintInstant(); } } }, 'حفظ'))));
          const row = h('tr', null,
            h('td', null, t.name),
            h('td', null, MCP_CLIENT_AR[t.client_type] || t.client_type),
            h('td', null, badge(t.linked ? 'active' : 'info', t.linked ? 'رابط تشغيل مربوط' : 'المرور المجدول')),
            h('td', null, h('div', { class: 'row' },
              t.linked ? h('button', { class: 'btn sm', type: 'button', onclick: async () => { const r = await act(() => api('POST', `/api/app/content/instant-starts/${t.connection_id}/test`));
                if (r) toast(r.ok ? 'وصل النداء إلى المزود وبدأت جلسة اختبار' : `تعذر النداء: ${r.error}`, !r.ok); } }, icon('refresh'), 'اختبار') : null,
              h('button', { class: 'btn sm', type: 'button', onclick: () => { edit.hidden = !edit.hidden; } }, 'تعديل'),
              t.linked ? h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
                if (confirm(`إزالة ربط البدء الفوري عن «${t.name}»؟ سيعود إلى المرور المجدول وحده.`) && await act(() => api('POST', `/api/app/content/instant-starts/${t.connection_id}/remove`), 'أُزيل الربط')) { t.linked = false; t.url = ''; t.secret = { set: false }; paintInstant(); } } }, 'إزالة الربط') : null)));
          return [row, edit];
        });
        card.replaceChildren(
          h('div', { class: 'nx-row' }, h('h2', null, 'البدء الفوري (اختياري)'), h('span', { class: 'spacer' }),
            h('span', { class: 'ct-tag ' + ((c.instant_starts || []).some(t => t.linked) || c.claude.linked ? 'ok' : 'info') },
              (c.instant_starts || []).some(t => t.linked) || c.claude.linked ? 'بدء فوري مربوط' : 'مرور مجدول')),
          ctNote('اتجاه معاكس للموصلات أعلى الصفحة',
            'الموصلات في البطاقات الأعلى تعني أن المساعد يتصل باللوحة بمفتاحه ليقرأ وينفذ. هذه البطاقة عكسها تماماً: اللوحة هي التي تنادي مزود المساعد عبر رابط التشغيل والرمز ليبدأ فوراً.',
            'متى تحتاجه؟ فقط إذا أردت بدءاً في اللحظة نفسها عند ضغط زر إنشاء الآن أو حلول تشغيلة مجدولة، بدل انتظار مرور المنفّذ المجدول. يعمل مع أي مزود يقبل نداءً خارجياً لبدء جلسة، مثل مساعدك، ومن لا يوفر النداء اليوم يبقى على مروره المجدول.',
            'تركه فارغاً لا يعطّل شيئاً: تبقى التشغيلات منتظرة مرور المنفّذ المثبّت في موعده. والمنفّذ واحد مثبّت للعمل المجدول، ويمكن اختيار مساعد آخر لطلب واحد من رسالة التأكيد، ويتبع البدء الفوري المساعد المختار.',
            'رابط التشغيل عنوان بدء الجلسة عند المزود، والرمز سر التحقق أن النداء صادر من هذه اللوحة. في مساعدك تأتي بهما من مهمة ذات مشغّل API، وفي غيره من إعدادات النداء الخارجي عند مزوده.'),
          ctNote('مواعيد المرور موجودة في مكانين',
            'المكان الأول مهمة مجدولة داخل حساب المساعد المنفّذ نفسه، واسمها عندك أنت، مثل مهمة NX content worker في مساعدك أو مهمة المرور في Muse. هذه المهمة هي الأصل، ولا تتغير من اللوحة.',
            'المكان الثاني النسخة المحفوظة هنا، وتعرف بها اللوحة متى تنبهك إذا لم يحضر المساعد المنفّذ في موعده.',
            'لتغيير المواعيد: عدّل أولاً مهمة المساعد المجدولة في حسابه، ثم عدّل المواعيد هنا لتطابقها تماماً.',
            'مهمة مرور كل مساعد تسجّل مرورها بأداة register_executor_pass وتبدأ بأداة get_executor_status: أمر الإيقاف يعني إيقاف مهمة المرور في حساب المساعد فوراً وعدم تكرار المرور حتى أمر التفعيل، وأمر التفعيل يعني إعادة تشغيل المواعيد المعتادة المخزنة. اللوحة لا تستطيع إيقاف مهمة داخل حساب مساعد آخر، فالأمر يصله عند فحصه القادم أو فوراً عبر رابط تشغيله وهو من ينفّذه.',
            'في الغالب لا تحتاج إلى تغييرها. المرور وقت تجهيز واستلام للعمل، أما النشر فيتبع مواعيد كل قسم.'),
          h('form', { onsubmit: (e) => { e.preventDefault(); put({ worker: { poll_times: pass.value() } }, 'حُفظت مواعيد المرور'); } }, pass.el, h('button', { class: 'btn', type: 'submit' }, 'حفظ المواعيد')),
          h('h3', null, 'روابط تشغيل المساعدين'),
          h('p', { class: 'small muted' }, 'لكل اتصال مساعد طريقته: رابط تشغيل مربوط فيبدأ فوراً، أو المرور المجدول فيبدأ عند مروره القادم. الربط القديم الخاص بـ مساعدك ما زال يعمل احتياطاً ما لم يربط رابطاً في صفه هنا.'),
          h('div', { class: 'table-wrap' }, h('table', { class: 'tbl' },
            h('thead', null, h('tr', null, ['المساعد', 'النوع', 'الطريقة', ''].map(x => h('th', null, x)))),
            h('tbody', null, rows))));
      };
      paintInstant(); main.appendChild(card);
    }
  }

  const CMD_KIND = { article: ['مقال للمدونة', 'book', 'يكتبه بالعربي والإنجليزي ثم ينشره'], social: ['منشور أو فيديو', 'device-mobile', 'لقناة واحدة أو أكثر'], share: ['مشاركة مقال', 'repeat', 'يحوّل مقالاً منشوراً إلى منشورات'], edit: ['تعديل مقال', 'pencil', ''], free: ['طلب حر', 'messages', 'أي شيء من صلاحيات المساعد المنفّذ في اللوحة'] };
  const CMD_IDEAS = [['مواضيع مقالات جديدة', 'اقترح 10 مواضيع مقالات يبحث عنها أصحاب الأعمال في السعودية، غير المكتوب والمخطط له، مع الكلمة المفتاحية لكل موضوع.'], ['ملخص أداء صفحتي', 'لخّص أداء صفحتي آخر 7 أيام مقارنة بما قبلها، وأعطني أهم ثلاث ملاحظات.'], ['مقالات تحتاج تحديثاً', 'راجع مقالات المدونة المنشورة واقترح المقالات التي تحتاج تحديثاً ولماذا.'], ['مسودة صفحة خدمة', 'اكتب مسودة صفحة لخدمة أحددها هنا: ']];
  let cmdPoll = null;
  async function viewCommands() {
    if (ctGate('commands')) return null;
    clearInterval(cmdPoll); let d = await api('GET', '/api/app/commands'); const main = shell('الأوامر', null, null); main.classList.add('ct-page');
    const kinds = Object.keys(CMD_KIND).filter(k => k !== 'edit' && (k !== 'free' || d.can_free)); const pre = new URLSearchParams(location.hash.split('?')[1] || ''); let kind = kinds.includes(pre.get('kind')) ? pre.get('kind') : kinds[0]; const box = h('div'); const pick = h('div', { class: 'cmd-kinds', role: 'radiogroup', 'aria-label': 'نوع الطلب' }); const list = h('section', { class: 'card' });
    const exName = (d.executor && d.executor.name) || 'المساعد المنفّذ';
    const start = () => (d.starts_now ? `يبدأ «${exName}» مباشرة بعد الإرسال.` : `يبدأ عند مرور «${exName}» القادم: ${RY(d.next_pass, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}. ويمكنك بدءه فوراً من زر «ابدأه الآن» بعد الإرسال.`);
    const draw = () => {
      pick.replaceChildren(...kinds.map(k => h('button', { type: 'button', role: 'radio', 'aria-checked': String(k === kind), class: 'cmd-kind' + (k === kind ? ' on' : ''), onclick: () => { kind = k; draw(); } }, icon(CMD_KIND[k][1]), h('b', null, CMD_KIND[k][0]), h('small', null, CMD_KIND[k][2]))));
      const gaps = d.setup[kind] || []; if (gaps.length) { box.replaceChildren(h('div', { class: 'ct-setup' }, h('b', null, 'أكمل هذه الخطوات أولاً:'), h('ul', null, gaps.map(g => h('li', null, g.text))), h('a', { class: 'btn sm', href: '#/mcp' }, icon('plug'), 'فتح صفحة الربط'))); return; }
      const out = h('div'); const hint = { article: 'مثال: كيف تختار بوابة دفع لمتجرك؟ ركّز على الرسوم ووقت التسوية.', social: 'مثال: فيديو قصير عن أهمية تجديد السجل التجاري قبل انتهائه.', share: 'اختياري. مثال: ركّز على قسم الأسئلة الشائعة.', free: 'اكتب المطلوب بوضوح، وسيصلك الرد هنا.' }[kind];
      const text = h('textarea', { rows: kind === 'free' ? 5 : 4, dir: 'rtl', maxlength: 4000, required: kind !== 'share', placeholder: hint }); const when = h('input', { type: 'datetime-local', value: ctLocal(pre.get('at')) });
      const chs = d.channels.map(c => h('label', { class: 'check' }, h('input', { type: 'checkbox', value: c.service, checked: !pre.get('ch') || pre.get('ch') === c.service }), h('span', null, ctChan(c.service)))); const media = h('select', null, h('option', { value: 'auto' }, 'يختار الأنسب للفكرة'), h('option', { value: 'image' }, 'صورة'), h('option', { value: 'video' }, 'فيديو'));
      const art = h('select', null, d.articles.map(a => h('option', { value: a.slug }, a.title)));
      box.replaceChildren(h('form', { onsubmit: async (e) => { e.preventDefault(); const b = { kind, text: text.value };
        if (['article', 'social'].includes(kind) && when.value) b.publish_at = ctIso(when.value); if (kind === 'share') b.slug = art.value;
        if (kind === 'social') { b.channels = chs.map(l => l.querySelector('input')).filter(i => i.checked).map(i => i.value); b.media = media.value; if (!b.channels.length) { toast('اختر قناة واحدة على الأقل', true); return; } }
        if (await act(() => api('POST', '/api/app/commands', b), 'وصل طلبك', out)) { text.value = ''; when.value = ''; await load(); list.scrollIntoView({ behavior: 'smooth', block: 'start' }); } } },
        out, kind === 'share' ? fld('المقال', art) : null, kind === 'free' ? h('div', { class: 'cmd-ideas' }, CMD_IDEAS.map(([l, i]) => h('button', { type: 'button', class: 'btn sm', onclick: () => { text.value = i; text.focus(); } }, l))) : null,
        fld({ article: 'موضوع المقال وما تريد التركيز عليه', social: 'فكرة المنشور', share: 'ملاحظة على المشاركة', free: 'ما الذي تريده من المساعد المنفّذ؟' }[kind], text), kind === 'social' ? h('div', { class: 'f' }, h('span', null, 'القنوات'), h('div', { class: 'row ct-days' }, chs)) : null,
        ['article', 'social'].includes(kind) ? h('div', { class: 'grid2' }, kind === 'social' ? fld('نوع المحتوى', media) : null, fld('وقت النشر (توقيت الرياض)', when, 'اتركه فارغاً لينشر فور جهوزه.')) : null,
        h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'submit' }, icon('send'), 'إرسال الطلب'), h('span', { class: 'small muted' }, start()))));
    };
    if (d.can_send) { main.appendChild(h('section', { class: 'card' }, h('h2', null, 'طلب جديد'), h('p', { class: 'small muted' }, 'ينفّذه المساعد المنفّذ بالتعليمات المعتمدة نفسها وفحص اللوحة، وتصلك النتيجة في هذه الصفحة.'), pick, box)); draw(); }
    const open = ['queued', 'fired', 'claimed'];
    const item = (x) => { const q = x.request; const live = open.includes(x.status); const go = `نفّذ الآن الطلب رقم ${x.id} من لوحة NX Orbit (claim_content_run) واتبع خطواته.`;
      return h('details', { class: 'ct-run', open: live || x === d.items[0], 'data-id': x.id }, h('summary', null, h('span', { class: 'ct-row-d' }, h('bdi', null, RY(x.created_at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))), h('b', { class: 'cmd-t', dir: 'auto' }, (q.title || q.text).split('\n')[0].slice(0, 110)), h('span', { class: 'small muted' }, CMD_KIND[q.kind][0]), h('span', { class: 'spacer' }), ctTag(x.status === 'cancelled' ? { cancelled: ['ملغى', ''] } : CT_RUN, x.status)),
        h('div', { class: 'ct-run-b' }, q.text && q.text !== q.title && q.text.includes('\n') ? h('p', { class: 'ct-report small muted', dir: 'auto' }, q.text) : null, x.status === 'queued' ? h('p', { class: 'small' }, start()) : null, x.fire_error && live ? h('div', { class: 'msg err small' }, `تعذر البدء الفوري: ${x.fire_error}`) : null,
          x.status === 'missed' ? h('div', { class: 'msg err small' }, 'لم تصل نتيجة قبل وقت التنبيه. تأكد من حالة الربط ثم أعد الطلب.') : x.status === 'failed' && x.error && x.error !== x.report ? h('div', { class: 'msg err small', dir: 'auto' }, x.error) : null,
          x.results.length ? h('div', { class: 'ct-list' }, x.results.map(m => h('div', { class: 'ct-row' }, h('div', { class: 'ct-row-m' }, h('b', { dir: 'auto' }, m.title), h('span', { class: 'row' }, m.channel ? ctChan(m.channel) : null, ctTag(CT_ST, m.status), m.publish_at && ['approved', 'scheduled', 'published'].includes(m.status) ? h('span', { class: 'small muted' }, ctWhen(m.publish_at)) : null)), h('div', { class: 'row ct-row-a' }, m.status === 'review' ? h('a', { class: 'btn sm primary', href: m.kind === 'article' ? '#/blog' : '#/social' }, 'راجعه') : null, m.url && ['published'].includes(m.status) ? h('a', { class: 'btn sm', href: m.url, target: '_blank', rel: 'noopener' }, icon('external-link'), 'فتح') : null)))) : null,
          x.report ? h('p', { class: 'ct-report', dir: 'auto' }, x.report) : null,
          h('div', { class: 'row' }, q.kind === 'edit' ? h('a', { class: 'btn sm' + (x.status === 'done' ? ' primary' : ''), href: `#/blog/article/${q.slug}` }, icon('pencil'), x.status === 'done' ? 'راجع الاقتراح' : 'فتح المقال') : null, x.session_url ? h('a', { class: 'btn sm', href: x.session_url, target: '_blank', rel: 'noopener' }, icon('external-link'), 'جلسة التنفيذ') : null, x.status === 'queued' && d.can_send ? ctBtn('player-play', 'ابدأه الآن', () => dialog('ابدأ الطلب الآن', [h('p', null, 'انسخ هذا السطر والصقه في أي محادثة مساعد مربوطة باللوحة، ويبدأ فوراً. ولن يتكرر عند المرور القادم.'), h('div', { class: 'cmd-go' }, copyRow(go))], async () => true, 'تم')) : null,
            live && d.can_send ? ctBtn('x', 'إلغاء', async () => { if (confirm('إلغاء هذا الطلب؟') && await act(() => api('POST', `/api/app/commands/${x.id}/cancel`), 'أُلغي الطلب')) load(); }, 'danger') : null,
            !live && d.can_send && (q.kind !== 'free' || d.can_free) ? ctBtn('repeat', 'أعد الطلب', async () => { if (!confirm('إرسال الطلب نفسه مرة أخرى؟')) return; const { by, publish_at, ...b } = q; if (await act(() => api('POST', '/api/app/commands', b), 'وصل طلبك')) load(); }) : null))); };
    const paint = () => { const was = new Set([...list.querySelectorAll('details[open]')].map(x => x.dataset.id)); const first = !list.firstChild; list.replaceChildren(h('div', { class: 'nx-row' }, h('h2', null, 'طلباتك من المساعد المنفّذ'), h('span', { class: 'spacer' }), ctBtn('refresh', 'تحديث', () => load())), d.items.length ? h('div', { class: 'ct-list' }, d.items.map(item)) : h('p', { class: 'muted' }, 'لا توجد طلبات بعد. أرسل أول طلب من الأعلى.'));
      if (!first) list.querySelectorAll('details').forEach(x => { if (was.has(x.dataset.id)) x.open = true; }); };
    const load = async () => { d = await api('GET', '/api/app/commands'); paint(); }; main.appendChild(list); paint();
    cmdPoll = setInterval(() => { if (!list.isConnected) { clearInterval(cmdPoll); return; } if (!document.hidden && d.items.some(x => open.includes(x.status))) load().catch(() => {}); }, 20000);
  }


  // ---------- customers list (admin parity copy) ----------
  // Near-verbatim copy of the super-admin viewCustomers (same how-it-
  // works, status chips with counts, trash chip, search form, note and
  // table columns/order); only the API base (/api/app), shell arity and
  // tenant wording differ. Named adaptation: admin has no manual
  // create (conversion only); the tenant «عميل يدوي» header button and
  // its form stay where they were (top of the page) because manual
  // invoices need manual customers, and the note/how-it-works say so.
  // The old accounts/buyers/manual sections are gone: one admin table.
  const CUST_T = { interested_lead: 'عميل مهتم', under_review: 'قيد المراجعة',
    in_progress: 'قيد التنفيذ', awaiting_payment: 'بانتظار الدفع',
    successful: 'ناجحة', cancelled: 'ملغاة', reversed: 'معكوسة',
    pending: 'معلّقة', processing: 'قيد التحويل', confirmed: 'مؤكدة',
    failed: 'فاشلة', partially_refunded: 'مستردة جزئيا', refunded: 'مستردة',
    payable: 'مستحقة الصرف', paid: 'مدفوعة' };
  const CUST_SRC = { form: 'نموذج', whatsapp: 'واتساب', phone: 'اتصال',
    email: 'بريد', manual: 'يدوي', referral: 'إحالة', event: 'فعالية',
    mcp: 'وكيل ذكاء اصطناعي', storefront: 'المتجر',
    inquiry: 'نموذج الاستفسار', subscribe: 'النشرة البريدية',
    booking: 'حجز موعد', website_form: 'نموذج الموقع',
    walk_in: 'زيارة مباشرة', other: 'أخرى' };
  async function viewCustomers() {
    if (ctGate('customers')) return;
    dirtyCheck = null;
    const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    const list = await api('GET', '/api/app/customers?' + qs);
    const formWrap = h('div');
    const manualForm = () => {
      const { card } = formCard('عميل يدوي جديد', [
        { key: 'name', label: 'الاسم', wide: true },
        { key: 'email', label: 'البريد الإلكتروني', ltr: true },
        { key: 'phone', label: 'الجوال', ltr: true },
        { key: 'company_name', label: 'المنشأة' },
        { key: 'kind', label: 'النوع', type: 'select', value: 'person',
          options: [['person', 'شخص'], ['company', 'منشأة']] },
      ], 'حفظ العميل', async (v) => {
        if (!v.name) throw new Error('أدخل اسم العميل.');
        await api('POST', '/api/app/customers', v);
        toast('حُفظ العميل.'); route();
      }, 'العميل اليدوي يصلح لإصدار فواتير يدوية له من قسم المالية.');
      clear(formWrap).appendChild(card); card.scrollIntoView({ behavior: 'smooth' });
    };
    const main = shell('العملاء', null, [
      can('customers.write') ? h('button', { class: 'btn primary', type: 'button', onclick: () => manualForm() }, icon('plus'), 'عميل يدوي') : null]);
    main.appendChild(formWrap);
    main.append(lcHow([
      ['الطلب والعميل المحتمل والعميل', LC_DEFS],
      ['كيف يصل العميل إلى هنا؟', [
        'من ملف العميل المحتمل بزر «تحويل إلى عميل»، فيُنشأ سجل العميل وفرصة تجارية مفتوحة معاً.',
        'أو يدويًا بزر «عميل يدوي» أعلى الصفحة، وهو يصلح لإصدار فواتير يدوية له من قسم المالية.',
        'طلب جديد من عميل قائم ينضم إلى سجل عميله المحتمل، ويظهر في سجل طلبات العميل هنا، ولا ينشئ عميلاً جديداً.',
        'حالة العميل: نشط، أو سابق غير نشط، أو محظور. تعديل بيانات التواصل والملاحظات من صفحة العميل.']],
      ['الحذف والاستعادة', [...LC_DELETE, 'حذف عميل لا يحذف عملاءه المحتملين ولا طلباتهم، ويُمنع إن كانت له فرصة مفتوحة أو دفعة قائمة.']]]));
    const chip = (v, l) => { const q2 = new URLSearchParams(qs); if (v) q2.set('status', v); else q2.delete('status');
      const n = v && list.counts && list.counts[v] != null ? ` (${list.counts[v]})` : '';
      return h('a', { class: 'btn sm' + ((qs.get('status') || '') === v ? ' primary' : ''), href: '#/customers?' + q2 }, l + n); };
    main.append(h('div', { class: 'row' }, chip('', 'كل العملاء'), Object.entries(CUST_ST).map(([k, v]) => chip(k, v)), trashChip('#/customers', qs)));
    const q = h('input', { type: 'search', placeholder: 'اسم، شركة، بريد أو جوال', value: qs.get('q') || '' });
    main.append(h('form', { class: 'card row', onsubmit: (e) => { e.preventDefault();
        const n = new URLSearchParams(Object.entries({ q: q.value, status: qs.get('status') || '', deleted: qs.get('deleted') || '' }).filter(([, v]) => v));
        location.hash = '#/customers' + (n.toString() ? '?' + n : ''); } }, q, h('button', { class: 'btn', type: 'submit' }, 'بحث')),
      h('p', { class: 'small muted' }, qs.get('deleted') === '1' ? 'العملاء المحذوفون. افتح العميل لاستعادته.' : 'العملاء يُنشأون بتحويل عميل محتمل من قسم العملاء المحتملين، أو يدويًا بزر «عميل يدوي».'),
      // 'cards' + data-labels: admin labelTables() turns every table into
      // labelled cards on phones; raw tenant tables carry it themselves.
      sortableTable(h('table', { class: 'cards' }, h('thead', null, h('tr', null, ['العميل', 'الحالة', 'التواصل', 'الفرص والطلبات', 'المسوق', 'أُضيف'].map(t => h('th', null, t)))),
        h('tbody', null, list.items.length ? list.items.map(c => h('tr', null, h('td', { 'data-label': 'العميل' }, h('a', { href: `#/customers/${c.id}` }, c.name), c.company_name ? h('div', { class: 'small muted' }, c.company_name) : null,
            c.deleted_at ? h('div', null, h('span', { class: 'badge spam' }, 'محذوف')) : null),
          h('td', { 'data-label': 'الحالة' }, badge(c.status, CUST_ST[c.status] || c.status)),
          h('td', { class: 'small ltr', 'data-label': 'التواصل' }, c.email || '', c.phone ? h('div', null, c.phone) : null),
          h('td', { 'data-label': 'الفرص والطلبات' }, `${c.open_opportunities} فرصة مفتوحة / ${c.opportunities}`, h('div', { class: 'small muted' }, `${num(c.requests || 0)} طلب`)),
          h('td', { 'data-label': 'المسوق' }, c.affiliate_name || '—'), h('td', { class: 'small', 'data-label': 'أُضيف', 'data-sort-value': c.created_at || '' }, fmtDate(c.created_at)))) : h('tr', null, h('td', { colspan: 6, class: 'muted', 'data-label': 'العميل' }, 'لا يوجد عملاء بهذه التصفية.')))), { filter: true, label: 'العملاء' }));
  }
  // ---------- leads pipeline + linked customer (admin parity copy) ----------
  // Near-verbatim copy of the super-admin leads board/list/detail and the
  // linked customer detail (same components, classes and order); only the
  // API base (/api/app), the shell arity and tenant wording differ. Named
  // adaptations: the lead «مراسلة بالبريد» button opens the tenant mailbox
  // (#/emails/new?lead=:id), the customer «إصدار فاتورة» button
  // opens the tenant invoices page (#/invoices), and request links use the
  // tenant's canonical #/orders/:id. Platform-only surfaces (affiliate
  // referral lock, typed codes, landing/campaign attribution, lead intake
  // settings) are super-admin and stay out; their fields arrive null and
  // the copied rows hide themselves.
  const CRM_T = {
    status: { new: 'جديد، لم يتواصل بعد', contacted: 'تم التواصل معه', qualified: 'مؤهل للشراء', unqualified: 'غير مناسب', proposal: 'أُرسل عرض السعر', negotiation: 'قيد التفاوض', converted: 'تحوّل إلى عميل', lost: 'خسارة، لم يتم', spam: 'مزعج، غير حقيقي', open: 'مفتوحة', won: 'رابحة', active: 'نشط', inactive: 'غير نشط', blocked: 'محظور', interested_lead: 'عميل محتمل مهتم', under_review: 'قيد المراجعة', approved: 'معتمد', rejected: 'مرفوض', pending: 'قيد الانتظار', closed: 'مغلقة' },
    source: { website_form: 'نموذج الموقع', landing_page: 'صفحة هبوط', affiliate: 'مسوق بالعمولة', whatsapp: 'واتساب', manual: 'إدخال يدوي', phone: 'مكالمة هاتفية', walk_in: 'زيارة مباشرة', other: 'أخرى', storefront: 'المتجر', inquiry: 'نموذج الاستفسار', subscribe: 'النشرة البريدية', booking: 'حجز موعد' },
  };
  const leadBadge = (s, label) => h('span', { class: 'badge ' + s }, label || CRM_T.status[s] || s);
  const PRIO = { high: 'عالية', normal: 'عادية', low: 'منخفضة' };
  const archivedChip = (qs, count) => {
    const on = qs.get('archived') === '1';
    return h('a', { class: 'btn sm' + (on ? ' primary' : ''), href: on ? '#/leads' : '#/leads?archived=1&view=list' },
      icon('history'), on ? ' الخروج من المؤرشفة' : ` المؤرشفة${count != null ? ` (${num(count)})` : ''}`);
  };
  const LC_ARCHIVE = [
    'الأرشفة هي الخيار المعتاد للسجل المنتهي أو المتوقف أو المكرر الذي عولج: يخرج من اللوحة وقوائم العمل والمؤشرات والتذكيرات، ويبقى تاريخه كاملاً في «المؤرشفة».',
    'الأرشفة قابلة للتراجع في أي وقت من ملف السجل، وتتطلب سبباً يُسجل في الخط الزمني وسجل التدقيق، ومتاحة لمن له صلاحية العمل على العملاء المحتملين.',
    'إن أرسل العميل المؤرشف طلباً جديداً عاد سجله تلقائياً إلى المتابعة بملاحظة «أُعيد تفعيله بطلب جديد»، فلا يضيع تاريخه ولا ينشأ سجل مكرر بجانبه.',
    'الحذف مختلف: لصاحب صلاحية الإعدادات فقط، وللسجل الخاطئ أو المزعج أو التجريبي، ويبقى في «المحذوفات» 90 يومًا للاستعادة ثم تُخفى بياناته الشخصية نهائيًا.'];
  // ---------- CRM pipeline (إدارة العملاء المحتملين) ----------
  // Seven stages in order; the hint under each column is the exit criterion:
  // what must be true before the record moves to the next stage.
  const CRM_STAGES = [
    { key: 'new', label: 'جديد', icon: 'inbox', hint: 'يخرج عند أول تواصل موثق معه' },
    { key: 'contacted', label: 'تم التواصل', icon: 'phone', hint: 'يخرج عند التأكد من الحاجة والجدية' },
    { key: 'qualified', label: 'مؤهل', icon: 'user-check', hint: 'يخرج عند إرسال عرض السعر' },
    { key: 'proposal', label: 'عرض سعر', icon: 'receipt', hint: 'يخرج عند مناقشة السعر أو الشروط' },
    { key: 'negotiation', label: 'تفاوض', icon: 'arrows-exchange', hint: 'يخرج عند الاتفاق أو الرفض الصريح' },
    { key: 'converted', label: 'تحوّل إلى عميل', icon: 'circle-check', hint: 'اتفاق منجز وفرصة تجارية مفتوحة' },
    { key: 'lost', label: 'خسارة', icon: 'circle-x', hint: 'سبب الخسارة مسجل للمراجعة' },
  ];
  const CRM_STAGE = Object.fromEntries(CRM_STAGES.map(s => [s.key, s]));
  const CRM_CHANNEL = { call: ['اتصال', 'phone'], meeting: ['اجتماع', 'users'], whatsapp: ['واتساب', 'brand-whatsapp'], email: ['بريد', 'mail'] };
  const crmStageLabel = (s) => (CRM_STAGE[s] ? CRM_STAGE[s].label : CRM_T.status[s] || s);
  const crmDays = (v) => (v ? Math.max(0, Math.floor((Date.now() - new Date(v).getTime()) / 86400e3)) : null);
  const crmDaysText = (d) => (d == null ? '' : d === 0 ? 'اليوم' : d === 1 ? 'منذ يوم' : d === 2 ? 'منذ يومين' : d <= 10 ? `منذ ${d} أيام` : `منذ ${d} يوماً`);
  const crmInitials = (l) => initials(l.assigned_name || String(l.assigned_email || '').split('@')[0].replace(/[._-]+/g, ' '));
  const crmSugDiff = (l) => !!(l.priority_suggestion && l.priority_suggestion.suggested && l.priority_suggestion.suggested !== (l.priority || 'normal'));
  const crmPrioBadge = (l) => h('span', { class: 'crm-prio ' + (l.priority || 'normal'), title: crmSugDiff(l) ? `الأولوية المقترحة: ${PRIO[l.priority_suggestion.suggested] || l.priority_suggestion.suggested}` : null },
    icon('flag-3'), 'أولوية ' + (PRIO[l.priority] || PRIO.normal),
    crmSugDiff(l) ? h('span', { class: 'crm-sug-dot', 'aria-label': 'توجد أولوية مقترحة مختلفة' }) : null);
  const crmDueBadge = (l) => {
    const at = l.next_reminder_at || l.next_follow_up_at;
    if (!at) return null;
    const over = new Date(at) <= new Date();
    return h('span', { class: 'crm-due' + (over ? ' over' : '') }, icon('bell'), over ? 'متابعة مستحقة ' : 'متابعة ', fmtDay(at));
  };

  // Moving a record between stages. Converted and lost are not plain status
  // changes: conversion creates the customer and opportunity (with a value),
  // and a loss must carry its reason.
  function crmConvertDialog(lead, onDone, onCancel) {
    if (!can('customers.write')) { toast('التحويل إلى عميل يحتاج صلاحية العملاء', true); if (onCancel) onCancel(); return; }
    const title = h('input', { type: 'text', maxlength: 200, placeholder: 'عنوان الفرصة التجارية (اختياري)', value: lead.interest || '' });
    const value = h('input', { type: 'number', min: 0, step: 'any', inputmode: 'decimal', placeholder: 'قيمة الفرصة المتوقعة', value: lead.expected_value == null ? '' : lead.expected_value });
    let done = false;
    const dlg = dialog('تحويل إلى عميل', [
      h('p', null, 'سيُنشأ سجل عميل وفرصة تجارية مفتوحة لـ', h('b', null, lead.name || lead.company || lead.ref_code), '، ويخرج من مراحل المتابعة. تأكد أن الاتفاق تم فعلاً.'),
      h('label', { class: 'f' }, h('span', null, 'عنوان الفرصة التجارية'), title),
      h('label', { class: 'f' }, h('span', null, 'قيمة الفرصة'), value, h('small', null, 'بالريال. اتركها فارغة إن لم تُحدد القيمة بعد.')),
    ], async () => {
      const r = await api('POST', `/api/app/leads/${lead.id}/convert`, { title: title.value.trim() || undefined, value: value.value === '' ? undefined : Number(value.value) });
      done = true; toast('تم التحويل إلى عميل'); if (onDone) onDone(); return r;
    }, 'تحويل وإنشاء فرصة');
    dlg.addEventListener('close', () => { if (!done && onCancel) onCancel(); });
  }
  function crmLostDialog(lead, onDone, onCancel) {
    const reason = h('textarea', { rows: 3, maxlength: 500, placeholder: 'مثال: اختار منافساً، أو السعر أعلى من ميزانيته، أو تأجل المشروع' });
    let done = false;
    const dlg = dialog('إغلاق كخسارة', [
      h('p', null, 'سيُغلق سجل ', h('b', null, lead.name || lead.company || lead.ref_code), ' كخسارة. سبب الخسارة إلزامي، وهو ما تراجعه لاحقاً لتعرف أين تتعثر الصفقات.'),
      h('label', { class: 'f' }, h('span', null, 'سبب الخسارة *'), reason),
    ], async () => {
      if (!reason.value.trim()) throw new Error('اكتب سبب الخسارة أولاً');
      const r = await api('PATCH', `/api/app/leads/${lead.id}`, { status: 'lost', reason: reason.value.trim() });
      done = true; toast('أُغلق السجل كخسارة'); if (onDone) onDone(); return r;
    }, 'إغلاق كخسارة');
    dlg.addEventListener('close', () => { if (!done && onCancel) onCancel(); });
    reason.focus();
  }
  async function crmMove(lead, stage, onDone, onCancel) {
    if (!stage || stage === lead.status) { if (onCancel) onCancel(); return; }
    if (stage === 'converted') return crmConvertDialog(lead, onDone, onCancel);
    if (stage === 'lost') return crmLostDialog(lead, onDone, onCancel);
    const r = await act(() => api('PATCH', `/api/app/leads/${lead.id}`, { status: stage }), `نُقل إلى مرحلة «${crmStageLabel(stage)}»`);
    if (r) { if (onDone) onDone(); } else if (onCancel) onCancel();
  }

  let crmDrag = null;
  function crmCard(l, onDone) {
    const writable = can('leads.write') && l.status !== 'converted' && !l.deleted_at && !l.merged_into_id;
    const sel = h('select', { class: 'crm-card-stage', 'aria-label': `نقل ${l.name || l.ref_code} إلى مرحلة أخرى`,
      onchange: () => crmMove(l, sel.value, onDone, () => { sel.value = l.status; }) },
      CRM_STAGE[l.status] ? null : h('option', { value: l.status }, crmStageLabel(l.status)),
      CRM_STAGES.map(s => h('option', { value: s.key }, s.label)));
    sel.value = l.status;
    const age = crmDays(l.stage_changed_at || l.updated_at || l.created_at);
    const card = h('article', { class: 'crm-card' + (l.is_stale ? ' stale' : ''), tabindex: 0, role: 'link',
      'aria-label': `فتح ملف ${l.name || l.company || l.ref_code}`,
      onclick: (e) => { if (!e.target.closest('a,select,button,input')) location.hash = `#/leads/${l.id}`; },
      onkeydown: (e) => { if (e.key === 'Enter' && e.target === card) location.hash = `#/leads/${l.id}`; } },
      h('div', { class: 'crm-card-top' },
        h('a', { class: 'crm-card-name', href: `#/leads/${l.id}` }, l.name || l.company || l.email || l.phone || 'بدون اسم'),
        l.assigned_email || l.assigned_name ? h('span', { class: 'crm-av', title: 'المسؤول: ' + (l.assigned_name || l.assigned_email) }, crmInitials(l)) : null),
      l.name && l.company ? h('div', { class: 'crm-card-co' }, icon('building'), l.company) : null,
      l.interest ? h('div', { class: 'crm-card-interest' }, l.interest) : null,
      l.next_step ? h('div', { class: 'crm-card-next' }, icon('target'), h('span', null, l.next_step)) : null,
      h('div', { class: 'crm-card-chips' },
        h('span', { class: 'crm-src ' + (l.source || '') }, CRM_T.source[l.source] || l.source || 'مصدر غير معروف'),
        crmPrioBadge(l),
        l.is_fresh ? h('span', { class: 'crm-fresh' }, 'وصل حديثاً') : null,
        crmDueBadge(l),
        l.is_stale && !l.follow_up_overdue ? h('span', { class: 'crm-stale-badge' }, icon('hourglass'), 'راكد بلا حركة') : null),
      h('div', { class: 'crm-card-foot' },
        l.expected_value != null && l.expected_value !== '' ? h('span', { class: 'crm-card-value' }, moneyEl(l.expected_value)) : h('span', { class: 'crm-card-value none' }, 'بلا قيمة متوقعة'),
        h('span', { class: 'crm-card-age', title: 'المدة في هذه المرحلة' }, icon('clock'), crmDaysText(age))),
      writable ? h('label', { class: 'crm-card-move' }, h('span', null, 'نقل إلى'), sel) : null);
    if (writable) {
      card.draggable = true;
      card.addEventListener('dragstart', (e) => {
        crmDrag = l; card.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', String(l.id)); } catch (_) { /* بعض المتصفحات ترفض خارج السحب */ }
      });
      card.addEventListener('dragend', () => { crmDrag = null; card.classList.remove('dragging'); document.querySelectorAll('.crm-col.over').forEach(c => c.classList.remove('over')); });
    }
    return card;
  }
  function crmBoard(data, onDone) {
    const byKey = Object.fromEntries(((data && data.stages) || []).map(s => [s.stage, s]));
    const board = h('div', { class: 'crm-board', role: 'region', 'aria-label': 'لوحة مراحل العملاء المحتملين' });
    for (const st of CRM_STAGES) {
      const col = byKey[st.key] || { count: 0, value: 0, items: [] };
      const items = col.items || [];
      const value = col.value != null ? col.value : items.reduce((a, l) => a + (Number(l.expected_value) || 0), 0);
      const cards = h('div', { class: 'crm-col-cards' },
        items.length ? items.map(l => crmCard(l, onDone)) : h('div', { class: 'crm-col-empty' }, 'لا سجلات في هذه المرحلة'));
      const column = h('section', { class: 'crm-col crm-col-' + st.key, 'aria-label': `مرحلة ${st.label}` },
        h('header', { class: 'crm-col-head' },
          h('div', { class: 'crm-col-title' }, h('span', { class: 'crm-col-dot' }), icon(st.icon), h('b', null, st.label),
            h('span', { class: 'crm-col-count' }, num(col.count != null ? col.count : items.length))),
          h('div', { class: 'crm-col-value' }, value ? moneyEl(value) : 'بلا قيمة متوقعة'),
          h('p', { class: 'crm-col-hint' }, st.hint)),
        cards);
      if (can('leads.write')) {
        column.addEventListener('dragover', (e) => { if (!crmDrag) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; column.classList.add('over'); });
        column.addEventListener('dragleave', (e) => { if (!column.contains(e.relatedTarget)) column.classList.remove('over'); });
        column.addEventListener('drop', (e) => {
          e.preventDefault(); column.classList.remove('over');
          const lead = crmDrag; crmDrag = null;
          if (lead) crmMove(lead, st.key, onDone);
        });
      }
      board.appendChild(column);
    }
    return h('div', { class: 'crm-board-wrap' }, board,
      h('p', { class: 'small muted crm-board-note' }, 'اسحب البطاقة بين الأعمدة لنقلها، أو استخدم قائمة «نقل إلى» داخل البطاقة. النقل إلى «تحوّل إلى عميل» يفتح التحويل مع قيمة الفرصة، والنقل إلى «خسارة» يطلب سببها.'));
  }

  const crmHours = (v) => {
    if (v == null || isNaN(Number(v))) return 'لا بيانات بعد';
    const n = Number(v);
    return n < 1 ? `${Math.max(1, Math.round(n * 60))} دقيقة` : n < 48 ? `${Math.round(n * 10) / 10} ساعة` : `${Math.round(n / 24 * 10) / 10} يوم`;
  };
  const crmPct = (v) => (v == null || isNaN(Number(v)) ? '' : `${Math.round((Number(v) <= 1 ? Number(v) * 100 : Number(v)) * 10) / 10}%`);
  function crmMetrics(m) {
    if (!m) return null;
    const funnel = (Array.isArray(m.funnel) ? m.funnel : []).filter(f => CRM_STAGE[f.stage]);
    const max = Math.max(1, ...funnel.map(f => Number(f.reached) || 0));
    const fr = m.first_response || {};
    const won = (m.won_by_source || []).map(w => ({ source: w.source, n: w.n != null ? w.n : w.count })).sort((a, b) => (b.n || 0) - (a.n || 0)).slice(0, 4);
    const pipeValue = m.open_pipeline_value != null ? m.open_pipeline_value : m.pipeline_value;
    const frN = fr.count != null ? fr.count : fr.n;
    const anyData = funnel.some(f => f.reached) || frN || won.length || pipeValue || m.stale_count;
    const tile = (ic, label, value, sub) => h('div', { class: 'crm-metric' },
      h('span', { class: 'crm-metric-ic' }, icon(ic)),
      h('div', null, h('small', null, label), h('b', null, value), sub ? h('span', { class: 'crm-metric-sub' }, sub) : null));
    return h('section', { class: 'card crm-metrics', 'aria-label': 'مؤشرات العملاء المحتملين' },
      h('div', { class: 'crm-metrics-head' }, h('h3', null, icon('chart-bar'), ' مؤشرات المتابعة'),
        h('span', { class: 'small muted' }, `آخر ${num(m.days || 90)} يوماً`)),
      anyData ? h('div', { class: 'crm-metrics-grid' },
        h('div', { class: 'crm-funnel' }, h('small', { class: 'crm-metric-label' }, 'القمع: كم سجلاً بلغ كل مرحلة'),
          funnel.length ? funnel.map(f => h('div', { class: 'crm-funnel-row' },
            h('span', { class: 'crm-funnel-stage' }, crmStageLabel(f.stage)),
            h('span', { class: 'crm-funnel-bar' }, h('i', { style: `width:${Math.max(2, Math.round((Number(f.reached) || 0) / max * 100))}%` })),
            h('b', null, num(f.reached || 0)),
            (f.conversion_from_prev != null || f.conversion_from_previous != null) ? h('span', { class: 'crm-funnel-conv', title: 'نسبة الانتقال من المرحلة السابقة' }, crmPct(f.conversion_from_prev != null ? f.conversion_from_prev : f.conversion_from_previous)) : h('span', { class: 'crm-funnel-conv' }, '')))
            : h('p', { class: 'small muted' }, 'لا بيانات قمع بعد.')),
        h('div', { class: 'crm-metrics-tiles' },
          tile('clock', 'أول رد على العميل', frN ? crmHours(fr.avg_hours) : 'لا بيانات بعد',
            frN ? `الوسيط ${crmHours(fr.median_hours)} من ${num(frN)} سجلاً` : 'يُحتسب من أول تواصل موثق'),
          tile('wallet', 'قيمة خط الأنابيب المفتوح', pipeValue ? moneyEl(pipeValue) : 'بلا قيمة متوقعة', 'مجموع القيم المتوقعة للسجلات قيد المتابعة'),
          tile('hourglass', 'سجلات راكدة تحتاج حركة', num(m.stale_count || 0), m.stale_count ? 'صفّها من «راكد يحتاج متابعة» في المرشحات' : 'لا سجلات راكدة الآن'),
          h('div', { class: 'crm-metric' }, h('span', { class: 'crm-metric-ic' }, icon('target')),
            h('div', null, h('small', null, 'أنجح المصادر في التحويل'),
              won.length ? h('div', { class: 'crm-won' }, won.map(w => h('span', { class: 'crm-src ' + (w.source || '') }, `${CRM_T.source[w.source] || w.source} · ${num(w.n)}`)))
                : h('b', null, 'لا تحويلات بعد')))))
        : h('p', { class: 'small muted crm-metrics-empty' }, 'لا بيانات كافية بعد لعرض المؤشرات. تظهر هنا تلقائياً مع أول السجلات والتواصل الموثق والتحويلات.'));
  }

  // ----- lead profile cards -----
  function crmStepper(l, reload) {
    const cur = CRM_STAGES.findIndex(s => s.key === l.status);
    const writable = can('leads.write') && l.status !== 'converted' && !l.deleted_at && !l.merged_into_id;
    const age = crmDays(l.stage_changed_at || l.updated_at || l.created_at);
    return h('section', { class: 'card crm-stepper-card', 'aria-label': 'مرحلة المتابعة' },
      h('div', { class: 'crm-stepper-head' }, h('h3', null, icon('route'), ' مرحلة المتابعة'),
        h('span', { class: 'small muted' }, cur >= 0 ? `في مرحلة «${CRM_STAGES[cur].label}» ${crmDaysText(age)}` : `الحالة الحالية: ${crmStageLabel(l.status)}`)),
      h('ol', { class: 'crm-stepper' }, CRM_STAGES.map((s, i) => {
        const state = i === cur ? 'current' : (cur >= 0 && l.status !== 'lost' && i < cur ? 'done' : '');
        const inner = [h('span', { class: 'crm-step-dot' }, icon(state === 'done' ? 'check' : s.icon)), h('span', { class: 'crm-step-label' }, s.label)];
        return h('li', { class: 'crm-step ' + state + ' crm-step-' + s.key },
          writable && i !== cur
            ? h('button', { type: 'button', class: 'crm-step-btn', title: `نقل إلى مرحلة ${s.label}`, onclick: () => crmMove(l, s.key, reload) }, inner)
            : h('span', { class: 'crm-step-btn static', 'aria-current': i === cur ? 'step' : null }, inner));
      })),
      cur >= 0 ? h('p', { class: 'small muted crm-stepper-hint' }, CRM_STAGES[cur].hint, writable ? '. اضغط أي مرحلة لنقل السجل إليها.' : '.') : null,
      l.status === 'lost' && l.lost_reason ? h('div', { class: 'crm-lost-reason' }, icon('info-circle'), h('span', null, h('b', null, 'سبب الخسارة: '), l.lost_reason)) : null);
  }
  function crmNextStepCard(l, reload, out) {
    const step = h('textarea', { rows: 2, maxlength: 500, placeholder: 'مثال: إرسال عرض سعر الموقع الذكي مع باقة الحضور، ومتابعته إن لم يرد خلال يومين' });
    step.value = l.next_step || '';
    const at = h('input', { type: 'date', value: l.next_follow_up_at ? new Date(new Date(l.next_follow_up_at).getTime() + 3 * 3600e3).toISOString().slice(0, 10) : '' });
    const overdue = l.next_follow_up_at && new Date(l.next_follow_up_at) <= new Date();
    return h('section', { class: 'card crm-next-card' + (overdue ? ' is-overdue' : ''), 'aria-label': 'الخطوة التالية، التزام تجاه العميل' },
      h('div', { class: 'crm-card-head' }, h('span', { class: 'crm-card-ic next' }, icon('target')),
        h('div', null, h('h3', null, 'الخطوة التالية'), h('p', { class: 'crm-card-sub' }, 'التزام واحد تجاه العميل: ماذا ستفعل له، ومتى؟')),
        h('span', { class: 'crm-card-tag next' }, overdue ? 'حان موعدها' : 'خطة المتابعة')),
      l.next_step ? h('p', { class: 'crm-next-now' }, l.next_step, l.next_follow_up_at ? h('small', null, `${overdue ? 'كان موعدها' : 'موعدها'} ${fmtDate(l.next_follow_up_at)}`) : null)
        : h('p', { class: 'crm-next-empty' }, icon('alert-triangle'), ' لا خطوة محددة بعد. حدد إجراءً واحداً وموعداً حتى لا يركد السجل، وسيُنبهك النظام إن تأخر.'),
      h('label', { class: 'f' }, h('span', null, 'الإجراء الذي التزمت به للعميل'), step),
      h('label', { class: 'f' }, h('span', null, 'موعد تنفيذ الالتزام'), at),
      h('button', { class: 'btn primary w-100', type: 'button', onclick: async () => {
        if (await act(() => api('PATCH', `/api/app/leads/${l.id}`, { next_step: step.value.trim() || null, next_follow_up_at: at.value ? at.value + 'T09:00:00+03:00' : null }), 'حُفظت الخطوة التالية', out)) reload();
      } }, 'حفظ الخطوة والموعد'));
  }
  function crmRemindersCard(l, reload, out) {
    const reminders = (l.reminders || []).slice().sort((a, b) => (a.done_at ? 1 : 0) - (b.done_at ? 1 : 0) || new Date(a.due_at) - new Date(b.due_at));
    const body = h('input', { type: 'text', maxlength: 300, placeholder: 'مثال: ذكرني بمراجعة عقده نهاية الشهر' });
    const due = h('input', { type: 'datetime-local' });
    const patch = async (r, payload, msg) => { if (await act(() => api('PATCH', `/api/app/leads/${l.id}/reminders/${r.id}`, payload), msg, out)) reload(); };
    return h('section', { class: 'card crm-reminders-card', 'aria-label': 'التذكيرات، منبهات شخصية لك' },
      h('div', { class: 'crm-card-head' }, h('span', { class: 'crm-card-ic remind' }, icon('bell')),
        h('div', null, h('h3', null, 'تذكيراتي'), h('p', { class: 'crm-card-sub' }, 'منبهات شخصية لك أنت، ويمكن أن تكون عدة. لا تغير خطة العميل ولا مرحلته.')),
        h('span', { class: 'crm-card-tag remind' }, 'منبه لك')),
      reminders.length ? h('ul', { class: 'crm-reminders' }, reminders.map(r => {
        const over = !r.done_at && new Date(r.due_at) <= new Date();
        return h('li', { class: 'crm-reminder' + (r.done_at ? ' done' : over ? ' over' : '') },
          h('span', { class: 'crm-reminder-ic' }, icon(r.done_at ? 'circle-check' : 'bell')),
          h('div', { class: 'crm-reminder-b' }, h('b', null, r.body || 'تذكير بالمتابعة'),
            h('small', null, r.done_at ? `أُنجز ${fmtDate(r.done_at)}` : `${over ? 'مستحق منذ' : 'يستحق'} ${fmtDate(r.due_at)}${r.created_by ? ' · أنشأه ' + r.created_by : ''}`)),
          !r.done_at && can('leads.write') ? h('span', { class: 'crm-reminder-a' },
            h('button', { class: 'btn sm', type: 'button', title: 'تأجيل يوماً واحداً', onclick: () => patch(r, { snooze_days: 1 }, 'أُجّل التذكير يوماً') }, 'تأجيل يوم'),
            h('button', { class: 'btn sm primary', type: 'button', onclick: () => patch(r, { done: true }, 'أُنجز التذكير') }, icon('check'), 'تم')) : null);
      })) : h('p', { class: 'small muted' }, 'لا منبهات بعد. أضف منبهاً لنفسك، مثل: ذكرني قبل اجتماعه بيوم.'),
      can('leads.write') ? h('div', { class: 'crm-reminder-add' },
        h('label', { class: 'f' }, h('span', null, 'منبه جديد لنفسي'), body),
        h('label', { class: 'f' }, h('span', null, 'موعد المنبه'), due),
        h('button', { class: 'btn w-100', type: 'button', onclick: async () => {
          if (!due.value) { toast('حدد موعد التذكير أولاً', true); return; }
          if (await act(() => api('POST', `/api/app/leads/${l.id}/reminders`, { due_at: new Date(due.value).toISOString(), body: body.value.trim() || undefined }), 'أُضيف التذكير', out)) reload();
        } }, icon('plus'), 'إضافة تذكير')) : null);
  }
  function crmEventCard(l, reload, out) {
    const channel = h('select', null, Object.entries(CRM_CHANNEL).map(([k, [label]]) => h('option', { value: k }, label)));
    const outcome = h('input', { type: 'text', maxlength: 200, placeholder: 'النتيجة، مثال: طلب عرض سعر مفصلاً' });
    const body = h('textarea', { rows: 3, maxlength: 2000, placeholder: 'تفاصيل التواصل وما اتُّفق عليه' });
    return h('div', { class: 'card crm-event-card' }, h('h3', null, icon('messages'), ' تسجيل تواصل'),
      h('p', { class: 'small muted' }, 'وثّق كل مكالمة واجتماع ورسالة هنا. التوثيق هو ما يبني الخط الزمني ويُحتسب في سرعة أول رد.'),
      h('label', { class: 'f' }, h('span', null, 'القناة'), channel),
      h('label', { class: 'f' }, h('span', null, 'النتيجة'), outcome),
      h('label', { class: 'f' }, h('span', null, 'التفاصيل'), body),
      h('button', { class: 'btn primary w-100', type: 'button', onclick: async () => {
        if (!outcome.value.trim() && !body.value.trim()) { toast('اكتب نتيجة التواصل أو تفاصيله أولاً', true); return; }
        if (await act(() => api('POST', `/api/app/leads/${l.id}/events`, { channel: channel.value, outcome: outcome.value.trim() || undefined, body: body.value.trim() || undefined }), 'سُجّل التواصل', out)) reload();
      } }, 'تسجيل التواصل'));
  }
  function crmSuggestionBox(l, reload, out) {
    const sug = l.priority_suggestion;
    if (!sug || !sug.suggested) return null;
    const differs = sug.suggested !== (l.priority || 'normal');
    return h('div', { class: 'crm-suggestion' },
      h('div', { class: 'crm-suggestion-h' }, icon('sparkles'), h('b', null, `الأولوية المقترحة: ${PRIO[sug.suggested] || sug.suggested}`)),
      (sug.reasons || []).length ? h('ul', null, sug.reasons.map(r => h('li', null, r))) : null,
      differs ? h('button', { class: 'btn sm primary', type: 'button', onclick: async () => {
        if (await act(() => api('PATCH', `/api/app/leads/${l.id}`, { priority: sug.suggested }), 'طُبّقت الأولوية المقترحة', out)) reload();
      } }, 'تطبيق المقترح') : h('p', { class: 'small muted' }, 'الأولوية الحالية مطابقة للمقترح.'));
  }
  function crmEditCard(l, reload, out) {
    const f = {
      name: h('input', { type: 'text', maxlength: 160, value: l.name || '' }),
      company: h('input', { type: 'text', maxlength: 160, value: l.company || '' }),
      email: h('input', { type: 'email', maxlength: 160, class: 'ltr', value: l.email || '' }),
      phone: h('input', { type: 'tel', maxlength: 20, class: 'ltr', value: l.phone || '' }),
      interest: h('input', { type: 'text', maxlength: 160, value: l.interest || '' }),
      expected_value: h('input', { type: 'number', min: 0, step: 'any', inputmode: 'decimal', value: l.expected_value == null ? '' : l.expected_value }),
    };
    const row = (label, el) => h('label', { class: 'f' }, h('span', null, label), el);
    return h('div', { class: 'card' }, h('h3', null, icon('pencil'), ' بيانات التواصل والقيمة'),
      row('الاسم', f.name), row('الشركة', f.company), row('البريد الإلكتروني', f.email), row('الجوال', f.phone),
      row('الاهتمام أو الخدمة المطلوبة', f.interest), row('القيمة المتوقعة بالريال', f.expected_value),
      h('button', { class: 'btn w-100', type: 'button', onclick: async () => {
        const payload = { name: f.name.value.trim() || null, company: f.company.value.trim() || null, email: f.email.value.trim() || null,
          phone: f.phone.value.trim() || null, interest: f.interest.value.trim() || null,
          expected_value: f.expected_value.value === '' ? null : Number(f.expected_value.value) };
        if (await act(() => api('PATCH', `/api/app/leads/${l.id}`, payload), 'حُفظت البيانات', out)) reload();
      } }, 'حفظ البيانات'));
  }
  const crmCopy = async (text) => {
    try { await navigator.clipboard.writeText(text); toast('نُسخت المسودة، راجعها قبل الإرسال'); return; } catch (_) { /* بديل للمتصفحات القديمة */ }
    const ta = h('textarea', { class: 'crm-copy-fallback' }); ta.value = text; document.body.appendChild(ta);
    ta.select(); try { document.execCommand('copy'); toast('نُسخت المسودة، راجعها قبل الإرسال'); } catch (_) { toast('تعذر النسخ التلقائي، انسخ النص يدوياً', true); }
    ta.remove();
  };
  function crmDraftsCard(l) {
    const box = h('div', { class: 'crm-drafts' }, h('p', { class: 'small muted' }, 'جار تحميل المسودات...'));
    api('GET', `/api/app/leads/${l.id}/drafts`).then(r => {
      clear(box);
      const drafts = (r && r.drafts) || [];
      if (!drafts.length) { box.appendChild(h('p', { class: 'small muted' }, 'لا مسودات مقترحة لهذا السجل حالياً.')); return; }
      for (const d of drafts) {
        box.appendChild(h('div', { class: 'crm-draft' },
          h('div', { class: 'crm-draft-h' }, h('b', null, d.title || 'مسودة'),
            h('button', { class: 'btn sm', type: 'button', onclick: () => crmCopy(d.body || '') }, icon('copy'), 'نسخ')),
          h('p', { class: 'pre' }, d.body || '')));
      }
    }).catch(() => { clear(box); box.appendChild(h('p', { class: 'small muted' }, 'تعذر تحميل المسودات الآن.')); });
    return h('div', { class: 'card' }, h('h3', null, icon('note'), ' مسودات رسائل مقترحة'),
      h('p', { class: 'small muted' }, 'مسودات للمراجعة والنسخ فقط، ولا يُرسل أي شيء تلقائياً. عدّل النص بما يناسب العميل ثم أرسله بنفسك من القناة المناسبة.'),
      box);
  }
  function crmTimeline(l, p) {
    const items = [];
    for (const a of l.activities || []) {
      if (a.kind === 'reminder' && (l.reminders || []).length) continue; // التذكيرات تظهر من قائمتها أدناه
      const ch = a.data && CRM_CHANNEL[a.data.channel];
      const emEv = a.data && a.data.email_event;
      items.push({ at: a.at, kind: a.kind, icon: emEv ? ({ 'email.delivered': 'checks', 'email.opened': 'mail-opened', 'email.clicked': 'hand-click' }[emEv] || 'mail') : ch ? ch[1] : a.kind === 'note' ? 'note' : a.kind === 'status' ? 'arrows-exchange'
          : a.kind === 'assign' ? 'user-check' : a.kind === 'event' ? 'messages' : a.kind === 'reminder' ? 'bell'
          : a.kind === 'customer' || a.kind === 'opportunity' ? 'circle-check' : a.kind === 'duplicate' ? 'copy'
          : a.kind === 'referral' ? 'arrows-split-2' : a.kind === 'whatsapp' ? 'brand-whatsapp' : a.kind === 'created' ? 'inbox' : 'point',
        title: emEv ? 'حالة البريد' : a.kind === 'event' && ch ? `تواصل عبر ${ch[0]}` : KIND[a.kind] || a.kind,
        meta: a.actor || 'النظام',
        body: [a.kind === 'status' && a.data ? `${crmStageLabel(a.data.from)} ← ${crmStageLabel(a.data.to)}` : null,
          a.data && a.data.outcome ? `النتيجة: ${a.data.outcome}` : null, a.body].filter(Boolean).join('\n') });
    }
    for (const r of p.requests || []) items.push({ at: r.created_at, kind: 'request', icon: 'inbox',
      title: `طلب جديد: ${r.type || 'طلب من الموقع'}`, meta: r.ref_code, body: r.message || '', href: `#/orders/${r.id}` });
    for (const r of l.reminders || []) items.push({ at: r.due_at, kind: 'reminder', icon: r.done_at ? 'circle-check' : 'bell',
      title: r.done_at ? 'تذكير أُنجز' : 'تذكير بالمتابعة', meta: r.done_at ? `أُنجز ${fmtDate(r.done_at)}` : (new Date(r.due_at) <= new Date() ? 'مستحق الآن' : 'قادم'),
      body: r.body || '' });
    items.sort((a, b) => new Date(b.at) - new Date(a.at));
    if (!items.length) return h('div', { class: 'card small muted' }, 'لا نشاط مسجل بعد. سجّل أول تواصل من بطاقة «تسجيل تواصل» ليبدأ الخط الزمني.');
    return h('div', { class: 'card' }, h('ol', { class: 'rq-tl rq-scroll crm-timeline' }, items.map(it =>
      h('li', { class: 'rq-ev crm-ev-' + it.kind }, h('span', { class: 'rq-ev-ic' }, icon(it.icon)),
        h('div', null, h('div', null, it.href ? h('a', { href: it.href }, h('b', null, it.title)) : h('b', null, it.title),
            ' ', h('span', { class: 'small muted' }, `${fmtDate(it.at)}${it.meta ? ' · ' + it.meta : ''}`)),
          it.body ? h('div', { class: 'pre' + (it.kind === 'note' ? ' rq-note' : '') }, it.body) : null)))));
  }

  // ---------- leads list and board ----------
  function leadsTable(items, { enhance = false } = {}) {
    const tbl = h('table', null, h('thead', null, h('tr', null, ['المرجع', 'الاسم', 'المصدر', 'مرحلة المتابعة', 'المسوق', 'المسؤول', 'التاريخ'].map(t => h('th', null, t)))),
      h('tbody', null, items.length ? items.map(l => h('tr', null,
        h('td', null, h('a', { href: `#/leads/${l.id}`, class: 'mono' }, l.ref_code),
          l.deleted_at ? h('div', null, h('span', { class: 'badge spam' }, 'محذوف')) : null,
          l.archived_at ? h('div', null, h('span', { class: 'badge ld-archived-badge' }, icon('history'), ' مؤرشف')) : null),
        h('td', null, l.name || 'غير محدد', l.company ? h('div', { class: 'small muted' }, l.company) : null,
          l.next_step ? h('div', { class: 'small crm-table-next' }, icon('target'), ' ', l.next_step) : null,
          l.is_fresh ? h('div', null, h('span', { class: 'badge rq-new' }, 'وصل حديثاً')) : null),
        h('td', null, CRM_T.source[l.source] || l.source, l.page_slug ? h('div', { class: 'small muted mono' }, `/landing/${l.page_slug}/`) : null),
        h('td', null, leadBadge(l.status), crmSugDiff(l) || (l.priority && l.priority !== 'normal') ? h('div', null, crmPrioBadge(l)) : null, followBadge(l),
          l.expected_value != null && l.expected_value !== '' ? h('div', { class: 'small' }, moneyEl(l.expected_value)) : null,
          l.is_stale && !l.follow_up_overdue ? h('div', null, h('span', { class: 'badge rq-stale' }, icon('bell'), ' راكد بلا حركة')) : null),
        h('td', { class: 'small' }, l.affiliate_name ? [l.affiliate_name, h('div', null, leadBadge(l.referral_status))] : 'بدون مسوق'),
        h('td', { class: 'small' }, l.assigned_name || l.assigned_email || 'بدون مسؤول'),
        h('td', { class: 'small', 'data-sort-value': l.created_at || '' }, fmtDate(l.created_at)))) : h('tr', null, h('td', { colspan: 7, class: 'muted' }, 'لا يوجد عملاء محتملون بهذه التصفية.'))));
    return enhance ? sortableTable(tbl, { filter: true, label: 'العملاء المحتملين' }) : tbl;
  }
  async function viewLeads() {
    if (ctGate('customers')) return;
    dirtyCheck = null;
    const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    const deleted = qs.get('deleted') === '1';
    const archived = !deleted && qs.get('archived') === '1';
    const view = deleted || archived || qs.get('view') === 'list' ? 'list' : 'board';
    const [people, metrics] = await Promise.all([
      api('GET', '/api/app/leads/assignees').then(r => r.items || []).catch(() => []),
      deleted || archived ? Promise.resolve(null) : api('GET', '/api/app/leads/metrics?days=90').catch(() => null),
    ]);
    let list = null; let board = null;
    if (view === 'board') {
      const bq = new URLSearchParams();
      for (const k of ['q', 'source', 'priority', 'assigned', 'followup']) if (qs.get(k)) bq.set(k, qs.get(k));
      board = await api('GET', '/api/app/leads/board' + (bq.toString() ? '?' + bq : ''));
    } else {
      list = await api('GET', '/api/app/leads?' + qs);
    }
    const main = shell('إدارة العملاء المحتملين', null, [
      can('leads.write') ? h('button', { class: 'btn primary', type: 'button', onclick: () => manualLeadDialog() }, icon('plus'), 'تسجيل عميل محتمل') : null,
      h('a', { class: 'btn', href: '/api/app/leads/export.csv?' + qs, download: '' }, 'تصدير CSV')]);
    main.append(lcHow([
      ['الطلب والعميل المحتمل والعميل', LC_DEFS],
      ['مراحل المتابعة السبع', [
        'اللوحة هي العرض الافتراضي: كل عمود مرحلة، وكل بطاقة سجل. اسحب البطاقة بين الأعمدة أو استخدم قائمة «نقل إلى» داخلها.',
        'المراحل: جديد، ثم تم التواصل، ثم مؤهل، ثم عرض سعر، ثم تفاوض، وبعدها التحويل إلى عميل أو الإغلاق خسارة بسبب مسجل.',
        'تحت عنوان كل عمود معيار الخروج منه: ما يجب أن يتحقق قبل نقل السجل إلى المرحلة التالية، ومجموع القيم المتوقعة في العمود.',
        'لكل سجل خطوة تالية وموعدها، وتذكيرات، وسجل تواصل موثق. السجل بلا خطوة تالية أو بلا حركة يظهر راكداً في اللوحة والمؤشرات.',
        'الأولوية يدوية، وقد يقترح النظام أولوية مختلفة تظهر كنقطة على البطاقة مع أسبابها في ملف السجل، وتطبيقها قرارك.',
        'طلب جديد من شخص معروف ينضم إلى سجله القائم ولا ينشئ سجلاً مكرراً، والتسجيل اليدوي ينبهك عند وجود سجل مطابق قبل الإنشاء.',
        'إن وجد سجلان للشخص نفسه، ادمجهما من ملف أحدهما: تنتقل الطلبات إلى السجل الباقي ويختفي المكرر من القوائم.',
        'نقرة واتساب ليست عميلاً محتملاً: سجل المحادثة يدوياً برقم المرجع الظاهر في رسالة العميل.']],
      ['الأرشفة والحذف', LC_ARCHIVE.concat(LC_DELETE)]]));
    const metricsEl = crmMetrics(metrics);
    if (metricsEl) main.appendChild(metricsEl);
    const toggleHref = (v) => { const q = new URLSearchParams(qs); q.delete('offset'); if (v === 'board') q.delete('archived'); q.set('view', v); return '#/leads?' + q; };
    const archivedCount = list ? list.archived_count : board ? board.archived_count : null;
    const toggle = h('div', { class: 'crm-toggle', role: 'group', 'aria-label': 'طريقة العرض' },
      h('a', { class: 'crm-toggle-a' + (view === 'board' ? ' on' : ''), href: toggleHref('board'), 'aria-current': view === 'board' ? 'page' : null }, icon('layout-grid'), 'اللوحة'),
      h('a', { class: 'crm-toggle-a' + (view === 'list' ? ' on' : ''), href: toggleHref('list'), 'aria-current': view === 'list' ? 'page' : null }, icon('list-details'), 'القائمة'));
    const chips = view === 'list' ? h('div', { class: 'row' }, [['', 'الكل عدا المزعج'], ['open', 'قيد المتابعة'], ['new', 'جديد'], ['contacted', 'تم التواصل'], ['qualified', 'مؤهل'], ['proposal', 'عرض سعر'], ['negotiation', 'تفاوض'], ['converted', 'تحوّل إلى عميل'], ['lost', 'خسارة'], ['unqualified', 'غير مناسب'], ['spam', 'مزعج، غير حقيقي']]
      .map(([v, l]) => { const q = new URLSearchParams(qs); q.delete('offset'); q.set('view', 'list'); if (v) q.set('status', v); else q.delete('status');
        const n = v && list.counts[v] != null ? ` (${list.counts[v]})` : '';
        return h('a', { class: 'btn sm' + ((qs.get('status') || '') === v ? ' primary' : ''), href: '#/leads?' + q }, l + n); })
      .concat([archivedChip(qs, archivedCount), trashChip('#/leads', qs)])) : h('div', { class: 'row' }, archivedChip(qs, archivedCount), trashChip('#/leads', qs));
    const q = h('input', { type: 'search', placeholder: 'بحث بالاسم أو البريد أو الجوال أو المرجع', value: qs.get('q') || '' });
    const src = h('select', null, h('option', { value: '' }, 'كل المصادر'), Object.entries(CRM_T.source).map(([k, v]) => h('option', { value: k }, v)));
    src.value = qs.get('source') || '';
    const asg = h('select', null, h('option', { value: '' }, 'كل المسؤولين'), h('option', { value: 'me' }, 'المسندة لي'), h('option', { value: 'none' }, 'بدون مسؤول'),
      (people || []).map(u => h('option', { value: u.id }, u.name || u.email)));
    asg.value = qs.get('assigned') || '';
    const aff = h('select', null, h('option', { value: '' }, 'الكل'), h('option', { value: 'yes' }, 'عن طريق مسوق'));
    aff.value = qs.get('affiliate') || '';
    const prio = h('select', null, h('option', { value: '' }, 'كل الأولويات'), Object.entries(PRIO).map(([k, v]) => h('option', { value: k }, 'أولوية ' + v)));
    prio.value = qs.get('priority') || '';
    const fol = h('select', null, h('option', { value: '' }, 'كل المتابعات'), h('option', { value: 'due' }, 'متابعة مستحقة'), h('option', { value: 'stale' }, 'راكد يحتاج متابعة'));
    fol.value = qs.get('followup') || '';
    const srt = h('select', null, h('option', { value: '' }, 'الأحدث أولاً'), h('option', { value: 'priority' }, 'الأولوية أولاً'));
    srt.value = qs.get('sort') || '';
    const from = h('input', { type: 'date', value: qs.get('from') || '' }); const to = h('input', { type: 'date', value: qs.get('to') || '' });
    main.append(h('div', { class: 'crm-viewbar' }, toggle, chips));
    main.append(h('form', { class: 'card row filters', onsubmit: (e) => { e.preventDefault();
      const n = new URLSearchParams(Object.entries({ view, status: qs.get('status') || '', deleted: qs.get('deleted') || '', archived: qs.get('archived') || '', q: q.value, source: src.value, assigned: asg.value, affiliate: aff.value, priority: prio.value, followup: fol.value, sort: srt.value, from: from.value, to: to.value }).filter(([, v]) => v));
      location.hash = '#/leads?' + n; } },
      h('span', { class: 'spacer' }, q), src, asg, view === 'list' ? aff : null, prio, fol,
      view === 'list' ? [srt, from, to] : null, h('button', { class: 'btn', type: 'submit' }, 'تصفية')));
    if (view === 'board') {
      const total = (board.stages || []).reduce((a, s) => a + (Number(s.count) || 0), 0);
      main.append(h('p', { class: 'small muted' }, `${num(total)} سجل في اللوحة بمراحلها السبع.`), crmBoard(board, () => viewLeads()));
    } else {
      main.append(h('p', { class: 'small muted' }, deleted ? `${list.total} سجل محذوف. افتح السجل لاستعادته.` : archived ? `${list.total} سجل مؤرشف. افتح السجل لإخراجه من الأرشيف، أو اتركه: يعود تلقائياً إن تواصل العميل من جديد.` : `${list.total} نتيجة.`), leadsTable(list.items, { enhance: true }));
      const off = Number(qs.get('offset') || 0);
      if (list.total > off + list.items.length) { const n = new URLSearchParams(qs); n.set('offset', off + 50); main.appendChild(h('a', { class: 'btn', href: '#/leads?' + n }, 'التالي')); }
    }
  }
  function manualLeadDialog() {
    const info = h('div', { class: 'small' });
    const ref = h('input', { type: 'text', class: 'ltr', placeholder: 'ORB-WA-XXXXXX' });
    const check = h('button', { class: 'btn sm', type: 'button', onclick: async () => {
      clear(info);
      const r = await act(() => api('GET', '/api/app/interaction-refs/' + encodeURIComponent(ref.value.trim())), null, info);
      if (!r) return;
      info.append(h('div', { class: 'msg ' + (r.lead_id ? 'err' : 'ok') }, `نقرة بتاريخ ${fmtDate(r.clicked_at)}`, r.page_slug ? ` من /landing/${r.page_slug}/` : '',
        r.affiliate ? ` · المسوق: ${r.affiliate.name} (${r.affiliate.within_window ? 'داخل مدة الإسناد' : 'خارج مدة الإسناد'})` : ' · بدون مسوق',
        r.lead_id ? ` · مرتبط مسبقاً بعميل #${r.lead_id}` : ''));
    } }, 'تحقق من المرجع');
    const f = {
      source: h('select', null, [['whatsapp', 'واتساب'], ['phone', 'اتصال'], ['email', 'بريد'], ['referral', 'إحالة'], ['event', 'فعالية'], ['manual', 'يدوي']]
        .map(([k, v]) => h('option', { value: k }, v))),
      priority: h('select', null, Object.entries(PRIO).map(([k, v]) => h('option', { value: k }, 'أولوية ' + v))),
      name: h('input', { type: 'text', maxlength: 160 }),
      company: h('input', { type: 'text', maxlength: 160 }),
      phone: h('input', { type: 'tel', maxlength: 20, class: 'ltr' }),
      email: h('input', { type: 'email', maxlength: 160, class: 'ltr' }),
      interest: h('input', { type: 'text', maxlength: 160, placeholder: 'الخدمة أو المنتج المطلوب' }),
      expected_value: h('input', { type: 'number', min: 0, step: 'any', inputmode: 'decimal', placeholder: 'بالريال' }),
      next_step: h('input', { type: 'text', maxlength: 500, placeholder: 'مثال: إرسال عرض السعر غداً' }),
      message: h('textarea', { rows: 3, maxlength: 2000, placeholder: 'ما طلبه العميل بكلماته' }),
      notes: h('textarea', { rows: 2, maxlength: 2000, placeholder: 'ملاحظة داخلية لا يراها العميل' }),
    };
    f.priority.value = 'normal';
    const row = (label, el, hint) => h('label', { class: 'f' }, h('span', null, label), el, hint ? h('small', null, hint) : null);
    const collect = () => {
      const v = { source: f.source.value, priority: f.priority.value };
      for (const k of ['name', 'company', 'phone', 'email', 'interest', 'next_step', 'message', 'notes']) if (f[k].value.trim()) v[k] = f[k].value.trim();
      if (f.expected_value.value !== '') v.expected_value = Number(f.expected_value.value);
      if (ref.value.trim()) v.ref_code = ref.value.trim();
      return v;
    };
    const create = async (v) => {
      const r = await api('POST', '/api/app/leads', v);
      toast(r.duplicate ? 'أُضيف للسجل القائم لأن البيانات مطابقة' : 'سُجّل العميل المحتمل');
      location.hash = `#/leads/${r.id}`;
      return r;
    };
    const dlg = dialog('تسجيل عميل محتمل يدوياً', [
      h('label', { class: 'f' }, h('span', null, 'رقم المرجع من رسالة العميل (اختياري)'), h('div', { class: 'row' }, h('span', { class: 'spacer' }, ref), check), h('small', null, 'يربط المحادثة بالصفحة والمسوق إن كانت النقرة داخل مدة الإسناد.')), info,
      h('div', { class: 'grid2' }, row('المصدر', f.source), row('الأولوية', f.priority), row('الاسم', f.name), row('الشركة', f.company),
        row('الجوال', f.phone), row('البريد الإلكتروني', f.email), row('الاهتمام', f.interest), row('القيمة المتوقعة', f.expected_value)),
      row('الخطوة التالية', f.next_step), row('رسالة العميل أو تفاصيل الطلب', f.message), row('ملاحظات داخلية', f.notes),
    ], async () => {
      const v = collect();
      if (v.email || v.phone) {
        const dup = await api('POST', '/api/app/leads/check-duplicate', { email: v.email, phone: v.phone }).catch(() => null);
        const matches = (dup && dup.matches) || [];
        if (matches.length) {
          // Keep this dialog open underneath: cancelling the warning returns to the form as filled.
          const dupDlg = dialog('يوجد سجل مطابق', [
            h('p', null, 'وجدنا سجلات بنفس البريد أو الجوال. الأفضل فتح السجل القائم ومتابعته بدل إنشاء سجل مكرر ينقسم معه تاريخ التواصل.'),
            h('div', { class: 'crm-dup-list' }, matches.map(m => h('div', { class: 'crm-dup' },
              h('div', null, h('b', null, m.name || 'بدون اسم'), ' ', h('span', { class: 'mono small' }, m.ref_code), ' ', leadBadge(m.status),
                h('div', { class: 'small muted' }, `${m.match === 'email' ? 'نفس البريد' : m.match === 'phone' ? 'نفس الجوال' : 'بريد وجوال مطابقان'} · سُجّل ${fmtDate(m.created_at)}`)),
              h('a', { class: 'btn sm primary', href: `#/leads/${m.id}`, onclick: () => { dupDlg.close(); dlg.close(); } }, 'فتح السجل القائم')))),
          ], async () => { const r = await create({ ...v, force_new: true }); dlg.close(); return r; }, 'إنشاء سجل جديد رغم التكرار');
          return undefined;
        }
      }
      return create(v);
    }, 'تسجيل');
  }
  const KIND = { created: 'تسجيل', note: 'ملاحظة', status: 'تغيير الحالة', assign: 'إسناد', duplicate: 'تكرار', customer: 'عميل', opportunity: 'فرصة تجارية', referral: 'إحالة', whatsapp: 'واتساب', event: 'تواصل', reminder: 'تذكير', follow_up: 'موعد المتابعة', priority: 'الأولوية', convert: 'تحويل إلى عميل', lost: 'خسارة', next_step: 'الخطوة التالية' };
  // Lead detail (owner 6.53 profile; redesigned owner 6.93): header with the
  // primary actions, work in the main column (stage stepper, next step, contact
  // log and reminders, tabs, drafts), information in the side column (record
  // facts, edit, management, duplicates, note, archive and delete last).
  async function viewLead(id) {
    if (ctGate('customers')) return;
    dirtyCheck = null;
    const [l, p] = await Promise.all([api('GET', `/api/app/leads/${id}`), api('GET', `/api/app/leads/${id}/profile`)]);
    const out = h('div');
    const reload = () => viewLead(id);
    const writable = can('leads.write') && !l.deleted_at && !l.merged_into_id;
    const archived = !!l.archived_at && !l.deleted_at;
    const canConvert = writable && !archived && can('customers.write') && l.status !== 'converted' && l.status !== 'spam';
    let eventCard = null;
    const goLogContact = () => {
      if (!eventCard) return;
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      eventCard.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
      const field = eventCard.querySelector('select, input, textarea');
      if (field) field.focus({ preventScroll: true });
    };
    const unarchive = async () => { if (await act(() => api('POST', `/api/app/leads/${id}/unarchive`), 'أُخرج السجل من الأرشيف', out)) reload(); };
    const main = shell(`ملف العميل ${l.ref_code}`, null, [
      archived && can('leads.write') ? h('button', { class: 'btn primary', type: 'button', onclick: unarchive }, icon('repeat'), 'إخراج من الأرشيف') : null,
      writable && !archived ? h('button', { class: 'btn primary', type: 'button', onclick: goLogContact }, icon('messages'), 'تسجيل تواصل') : null,
      canConvert ? h('button', { class: 'btn primary ld-convert', type: 'button', onclick: () => crmConvertDialog(l, reload) }, icon('circle-check'), 'تحويل إلى عميل') : null,
      can('leads.write') && l.email ? h('a', { class: 'btn', href: `#/emails/new?lead=${l.id}` }, icon('send'), 'مراسلة بالبريد') : null,
      h('a', { class: 'btn', href: archived ? '#/leads?archived=1&view=list' : '#/leads' }, icon('arrow-right'), archived ? 'المؤرشفة' : 'إدارة العملاء المحتملين')]);
    main.appendChild(out);
    if (l.deleted_at) main.appendChild(deletedBanner(l, `/api/app/leads/${id}/restore`, '#/leads?deleted=1'));
    if (archived) main.appendChild(h('div', { class: 'rq-alert in ld-archived-banner' }, icon('history'),
      h('b', null, `هذا السجل مؤرشف منذ ${fmtDate(l.archived_at)}${l.archived_by ? ' بواسطة ' + l.archived_by : ''}.`),
      l.archive_reason ? ` السبب: ${l.archive_reason}.` : '',
      ' لا يظهر في اللوحة ولا القوائم ولا المؤشرات، ويعود تلقائياً إلى المتابعة إن تواصل العميل من جديد.',
      h('span', { class: 'spacer' }),
      can('leads.write') ? h('button', { class: 'btn sm primary', type: 'button', onclick: unarchive }, 'إخراج من الأرشيف') : null,
      h('a', { class: 'btn sm', href: '#/leads?archived=1&view=list' }, 'المؤرشفة')));
    if (l.merged_into_id) main.appendChild(h('div', { class: 'rq-alert in' }, icon('info-circle'),
      h('b', null, 'هذا السجل مدمج في سجل آخر، فلا يظهر في القوائم. '),
      h('a', { href: `#/leads/${l.merged_into_id}` }, 'فتح السجل الباقي')));
    const last = p.requests[0]; const dev = last && last.visit ? last.visit.device || {} : {};
    const lastAt = [l.updated_at, ...(p.messages.map(m => m.at)), ...(p.visits.map(v => v.last_activity_at))].filter(Boolean).sort().pop();
    const ownerName = l.assigned_name || l.assigned_email || 'بدون مسؤول';
    const nextDue = l.next_follow_up_at ? fmtDay(l.next_follow_up_at) : null;
    const sumItem = (label, value, sub) => h('div', { class: 'ld-sum-item' }, h('small', null, label), h('span', null, value), sub ? h('em', null, sub) : null);
    main.appendChild(h('section', { class: 'rq-hero cp-hero ld-hero' },
      h('div', { class: 'rq-hero-top' },
        h('span', { class: 'rq-av lg' }, initials(l.name)),
        h('div', { class: 'rq-hero-id' }, h('div', { class: 'rq-hero-ref mono' }, l.ref_code),
          h('h2', null, l.name || l.email || l.phone || 'عميل بدون اسم'),
          l.company ? h('div', { class: 'rq-hero-co' }, icon('building'), ' ', l.company) : null),
        h('span', { class: 'spacer' }),
        h('div', { class: 'ld-hero-badges' }, leadBadge(l.status),
          archived ? h('span', { class: 'badge ld-archived-badge' }, icon('history'), ' مؤرشف') : null,
          crmPrioBadge(l))),
      l.interest ? h('div', { class: 'rq-hero-type' }, h('small', null, 'مهتم بـ'), h('b', null, l.interest)) : null,
      h('div', { class: 'ld-summary' },
        sumItem('المسؤول', ownerName, null),
        sumItem('الخطوة التالية', l.next_step || 'غير محددة', nextDue ? (l.follow_up_overdue ? `موعدها ${nextDue} وقد حان` : `موعدها ${nextDue}`) : 'لا موعد محدد'),
        sumItem('القيمة المتوقعة', l.expected_value != null && l.expected_value !== '' ? moneyEl(l.expected_value) : 'غير محددة', null),
        sumItem('الطلبات والمراسلات', `${num(p.requests.length)} طلب · ${num(p.messages.length)} رسالة`, last ? `آخر طلب ${ago(last.created_at)}` : null),
        sumItem('أول تواصل', fmtDate(l.created_at).split('،')[0], CRM_T.source[l.source] || l.source),
        sumItem('آخر نشاط', lastAt ? ago(lastAt) : '—', p.visits[0] ? `آخر زيارة ${ago(p.visits[0].started_at)}` : null)),
      h('div', { class: 'rq-hero-contact' },
        l.phone ? h('a', { class: 'rq-pill', href: 'tel:' + l.phone }, icon('phone'), h('span', { class: 'ltr mono' }, l.phone)) : null,
        l.phone ? h('a', { class: 'rq-pill wa', href: 'https://wa.me/' + l.phone.replace(/[^\d]/g, ''), target: '_blank', rel: 'noopener' }, icon('brand-whatsapp'), 'واتساب') : null,
        l.email ? h('a', { class: 'rq-pill', href: 'mailto:' + l.email }, icon('mail'), h('span', { class: 'mono' }, l.email)) : null,
        dev.type ? h('span', { class: 'rq-pill' }, icon((RDEV[dev.type] || [])[1] || 'device-desktop'), (RDEV[dev.type] || ['جهاز'])[0], dev.os ? ` · ${dev.os}` : '') : null,
        followBadge(l),
        l.is_fresh ? h('span', { class: 'badge rq-new' }, 'وصل حديثاً') : null,
        l.customer_id && !l.customer_deleted ? h('a', { class: 'rq-pill', href: `#/customers/${l.customer_id}` }, icon('user-check'), 'العميل: ', l.customer_name || ('#' + l.customer_id), l.customer_status ? ' · ' + (CUST_ST[l.customer_status] || l.customer_status) : '')
          : l.customer_id ? h('span', { class: 'rq-pill' }, icon('user-check'), 'عميل محذوف') : null)));
    const left = h('div', { class: 'rq-main ld-main' }); const right = h('aside', { class: 'rq-side ld-side', 'aria-label': 'معلومات السجل' });
    main.appendChild(h('div', { class: 'rq-layout ld-layout' }, left, right));
    // ----- main column: stage, next step, contact log and reminders, tabs, drafts -----
    left.appendChild(crmStepper(l, reload));
    if (writable) {
      eventCard = crmEventCard(l, reload, out);
      left.append(crmNextStepCard(l, reload, out),
        h('div', { class: 'ld-work' }, eventCard, crmRemindersCard(l, reload, out)));
    }
    const panes = {}; const bar = h('div', { class: 'tabs cp-tabs', role: 'tablist' }); const box = h('div');
    const tab = (key, label, n, build) => { panes[key] = build;
      bar.appendChild(h('button', { type: 'button', role: 'tab', 'data-k': key, onclick: () => show(key) }, label, n != null ? h('span', { class: 'cp-n' }, num(n)) : null)); };
    const show = (key) => { [...bar.children].forEach(b => b.classList.toggle('on', b.dataset.k === key)); clear(box); box.appendChild(panes[key]()); };
    tab('timeline', 'الخط الزمني', null, () => crmTimeline(l, p));
    tab('requests', 'الطلبات', p.requests.length, () => {
      if (!p.requests.length) return h('div', { class: 'card small muted' }, 'لا توجد طلبات من نماذج الموقع لهذا العميل. سُجّل من ', CRM_T.source[l.source] || l.source, '.');
      return h('div', null, p.requests.map((r, i) => {
        const d = (r.visit || {}).device || {};
        const ans = r.answers.filter(a => !['name', 'email', 'phone', 'company', 'message'].includes(a.key));
        return h('details', { class: 'card cp-req', open: i === 0 ? '' : null },
          h('summary', null, h('span', { class: 'mono cp-ref' }, r.ref_code), h('b', null, r.type), rsBadge(r.status),
            r.reply_unread_at ? h('span', { class: 'badge rq-new' }, 'رد جديد') : null, h('span', { class: 'spacer' }),
            h('span', { class: 'small muted' }, [r.visit && r.visit.channel ? r.visit.channel.label : null, RDEV[d.type] ? RDEV[d.type][0] : null, fmtDate(r.created_at)].filter(Boolean).join(' · '))),
          h('div', { class: 'cp-req-body' },
            h('div', { class: 'row' }, h('span', { class: 'small muted' }, 'النموذج: ', r.form.name, ' · من: ', r.source.title), h('span', { class: 'spacer' }),
              h('a', { class: 'btn sm', href: `#/orders/${r.id}` }, 'فتح صفحة الطلب', icon('arrow-left'))),
            r.message ? h('div', { class: 'rq-msg' }, h('h3', null, icon('message-2'), ' رسالة العميل'), h('blockquote', { class: 'pre' }, r.message)) : null,
            ans.length ? h('div', null, h('h3', null, icon('list-details'), ' تفاصيل الطلب'), h('dl', { class: 'rq-ans' }, ans.map(a => [h('dt', null, a.label), h('dd', { class: 'pre' }, a.value)]))) : null,
            visitCard(r),
            r.messages.length ? h('div', { class: 'small muted' }, icon('mail'), ` ${num(r.messages.length)} رسالة في هذا الطلب، تجدها في تبويب المراسلات.`) : null));
      }));
    });
    tab('messages', 'المراسلات', p.messages.length, () => {
      const c = h('div', { class: 'card rq-conv' });
      if (!p.messages.length) { c.appendChild(h('p', { class: 'small muted' }, 'لا توجد مراسلات بالبريد بعد. راسل العميل من صفحة أي طلب، ورده يظهر هنا وفي الطلب.')); return c; }
      const th = h('div', { class: 'rq-scroll rq-thread' }); c.appendChild(th);
      p.messages.slice().reverse().forEach(m => th.appendChild(h('div', { class: 'rq-bubble ' + m.direction + (m.status === 'failed' ? ' failed' : '') },
        h('div', { class: 'rq-bub-h' }, h('b', null, m.direction === 'in' ? (l.name || m.from) : (m.by || 'NX')), h('span', { class: 'muted small' }, fmtDate(m.at)),
          m.request ? h('a', { class: 'badge cp-refb mono', href: `#/orders/${m.request.id}` }, m.request.ref_code) : h('span', { class: 'badge cp-refb' }, 'مركز المراسلات'),
          m.key ? h('a', { class: 'small', href: `#/emails/${m.key}` }, 'تتبع الرسالة') : null, m.status === 'failed' ? h('span', { class: 'badge failed' }, 'لم تُرسل') : null),
        m.subject ? h('div', { class: 'small muted' }, m.subject) : null, h('div', { class: 'pre' }, m.body || ''),
        m.direction === 'out' ? deliveryChips(m) : null)));
      requestAnimationFrame(() => { th.scrollTop = th.scrollHeight; });
      return c;
    });
    tab('visits', 'الزيارات', p.visits.length, () => {
      if (!p.visits.length) return h('div', { class: 'card small muted' }, 'لا توجد زيارات مسجلة (الزائر رفض التتبع أو سُجّل يدوياً).');
      return h('div', { class: 'card' }, h('div', { class: 'rq-scroll' }, h('ol', { class: 'cp-visits' }, p.visits.map(v => { const dv = RDEV[v.device.type] || ['جهاز', 'device-desktop'];
        return h('li', null, h('span', { class: 'rq-ev-ic' }, icon(dv[1])),
          h('div', null, h('div', null, h('b', null, fmtDate(v.started_at)), ' ', h('span', { class: 'rq-channel ' + v.channel.kind }, v.channel.label)),
            h('div', { class: 'small muted' }, [v.landing_path ? h('span', { class: 'ltr' }, v.landing_path) : null, ` · ${num(v.views || 0)} صفحة · ${dur(v.secs)} · ${dv[0]}${v.device.os ? ' ' + v.device.os : ''}`]))); }))));
    });
    tab('log', 'السجل', null, () => h('div', { class: 'card' }, h('ol', { class: 'rq-tl rq-scroll' }, l.activities.slice().reverse().map(a =>
      h('li', { class: 'rq-ev' }, h('span', { class: 'rq-ev-ic' }, icon(a.kind === 'note' ? 'note' : a.kind === 'status' ? 'arrows-exchange' : a.kind === 'event' ? 'messages' : a.kind === 'reminder' ? 'bell' : 'point')),
        h('div', null, h('div', null, h('b', null, KIND[a.kind] || a.kind), ' ', h('span', { class: 'small muted' }, `${fmtDate(a.at)} · ${a.actor || 'system'}`)),
          a.kind === 'status' && a.data ? h('div', { class: 'small' }, `${crmStageLabel(a.data.from)} ← ${crmStageLabel(a.data.to)}`) : null,
          a.body ? h('div', { class: 'pre' + (a.kind === 'note' ? ' rq-note' : '') }, a.body) : null))))));
    if (l.opportunities.length) tab('opps', 'الفرص التجارية', l.opportunities.length, () => h('div', { class: 'card' }, h('table', null, h('tbody', null, l.opportunities.map(o =>
      h('tr', null, h('td', { class: 'mono' }, `#${o.id}`), h('td', null, o.title), h('td', null, leadBadge(o.status)),
        h('td', null, o.value != null ? moneyEl(o.value) : '—'), h('td', { class: 'small' }, fmtDate(o.created_at))))))));
    left.append(bar, box); show('timeline');
    if (!l.deleted_at && !l.merged_into_id) left.appendChild(crmDraftsCard(l));
    // ----- side column: information first, then management, archive last -----
    const kv = (label, value) => (value == null || value === '' ? null
      : h('div', { class: 'ld-kv' }, h('dt', null, label), h('dd', null, value)));
    right.appendChild(h('div', { class: 'card ld-info' }, h('h3', null, icon('id-badge-2'), ' معلومات السجل'),
      h('dl', { class: 'ld-kvs' },
        kv('الاسم', l.name), kv('الشركة', l.company),
        kv('الجوال', l.phone ? h('a', { href: 'tel:' + l.phone, class: 'ltr mono' }, l.phone) : null),
        kv('البريد الإلكتروني', l.email ? h('a', { href: 'mailto:' + l.email, class: 'mono ld-break' }, l.email) : null),
        kv('الاهتمام أو الخدمة', l.interest),
        kv('المصدر', CRM_T.source[l.source] || l.source),
        kv('صفحة الهبوط', l.page_slug ? h('a', { class: 'ltr', href: `/landing/${l.page_slug}/`, target: '_blank', rel: 'noopener' }, `/landing/${l.page_slug}/`) : null),
        kv('المسوق والإحالة', l.referral
          ? h('span', null, l.referral.affiliate_name, ' ', leadBadge(l.referral.status),
              h('span', { class: 'small muted ld-block' }, `مثبتة منذ ${fmtDate(l.referral.locked_at)} · سياسة الإسناد v${l.referral.policy_version}`))
          : 'بدون مسوق'),
        kv('كود أدخله العميل', l.entered_code
          ? h('span', null, h('span', { class: 'mono' }, l.entered_code), ' ',
              RQ.code[l.entered_code_result] ? leadBadge(RQ.code[l.entered_code_result][1], RQ.code[l.entered_code_result][0]) : null) : null),
        kv('أول مصدر', h('span', { class: 'mono small ld-break' }, touchText(l.first_touch))),
        kv('آخر مصدر', h('span', { class: 'mono small ld-break' }, touchText(l.last_touch))),
        kv('مرجع واتساب', l.interaction_refs.length ? l.interaction_refs.map(r => h('span', { class: 'mono' }, r.code + ' ')) : null),
        kv('العميل المرتبط', l.customer_id && !l.customer_deleted
          ? h('a', { href: `#/customers/${l.customer_id}` }, (l.customer_name || ('#' + l.customer_id)) + (l.customer_status ? ' · ' + (CUST_ST[l.customer_status] || l.customer_status) : ''))
          : l.customer_id ? 'عميل محذوف' : 'لا يوجد بعد، ينشأ عند التحويل'),
        kv('الطلبات', p.requests.length
          ? h('button', { class: 'ld-linkbtn', type: 'button', onclick: () => { show('requests'); bar.scrollIntoView({ block: 'center' }); } }, `${num(p.requests.length)} طلب، آخرها ${ago(p.requests[0].created_at)}`)
          : 'لا طلبات من نماذج الموقع'),
        kv('الفرص التجارية', l.opportunities.length
          ? l.opportunities.map(o => h('span', { class: 'ld-block' }, `#${o.id} ${o.title} `, leadBadge(o.status), o.value != null ? h('span', null, ' ', moneyEl(o.value)) : null))
          : 'لا فرص بعد'),
        kv('سُجّل', `${fmtDate(l.created_at)}${l.created_by ? ' · ' + l.created_by : ''}`),
        kv('الأرشفة', archived ? `${fmtDate(l.archived_at)}${l.archived_by ? ' · ' + l.archived_by : ''}${l.archive_reason ? ' · ' + l.archive_reason : ''}` : null))));
    if (writable) right.appendChild(crmEditCard(l, reload, out));
    if (can('leads.write') && !l.deleted_at && !l.merged_into_id) {
      const people = (await api('GET', '/api/app/leads/assignees')).items || [];
      const asg = h('select', null, h('option', { value: '' }, 'بدون مسؤول'), people.map(u => h('option', { value: u.id }, u.name ? `${u.name} (${u.email})` : u.email)));
      asg.value = l.assigned_to || '';
      const prio = h('select', null, Object.entries(PRIO).map(([k, v]) => h('option', { value: k }, 'أولوية ' + v)));
      prio.value = l.priority || 'normal';
      const closeBtn = (status, label, explain) => (l.status === status || l.status === 'converted' || l.deleted_at || l.merged_into_id ? null
        : h('button', { class: 'btn sm', type: 'button', onclick: () => {
            if (status === 'lost') return crmLostDialog(l, reload);
            return dialog(label, [h('p', null, explain)], async () => {
              const r = await api('PATCH', `/api/app/leads/${id}`, { status }); toast('أُغلق السجل'); reload(); return r;
            }, label);
          } }, label));
      right.appendChild(h('div', { class: 'card ld-manage' }, h('h3', null, icon('adjustments'), ' الإدارة'),
        h('label', { class: 'f' }, h('span', null, 'المسؤول'), asg),
        crmSuggestionBox(l, reload, out),
        h('label', { class: 'f' }, h('span', null, 'الأولوية'), prio),
        h('button', { class: 'btn w-100', type: 'button', onclick: async () => {
          if (await act(() => api('PATCH', `/api/app/leads/${id}`, { assigned_to: asg.value ? Number(asg.value) : null, priority: prio.value }), 'حُفظت الإدارة', out)) reload();
        } }, 'حفظ المسؤول والأولوية'),
        l.status !== 'converted' && !l.deleted_at && !l.merged_into_id ? h('div', { class: 'ld-close' },
          h('h4', null, 'إغلاق السجل'),
          h('p', { class: 'small muted' }, 'المراحل المفتوحة من شريط المراحل في الأعلى. الإغلاق هنا لما لا يظهر فيه:'),
          h('div', { class: 'ld-close-btns' },
            closeBtn('lost', 'إغلاق كخسارة'),
            closeBtn('unqualified', 'غير مناسب', 'سيُغلق السجل كغير مناسب لخدماتنا، وتُرفض إحالته إن وجدت. يمكنك إعادته لاحقاً من شريط المراحل، أو أرشفته لإخراجه من قوائم العمل.'),
            closeBtn('spam', 'مزعج، غير حقيقي', 'سيُغلق السجل كمزعج غير حقيقي ويختفي من القوائم الافتراضية، وتُرفض إحالته إن وجدت. إن كان سجلاً خاطئاً تماماً فالحذف في بطاقة «الأرشفة والحذف» أنسب.')))
          : null));
    }
    if (writable && (l.duplicate_candidates || []).length) {
      right.appendChild(h('div', { class: 'card' }, h('h3', null, icon('info-circle'), ' سجلات مكررة محتملة'),
        h('p', { class: 'small muted' }, 'سجلات بنفس البريد أو الجوال. إن كانت للشخص نفسه، ادمجها في هذا السجل: تنتقل طلباتها إليه ويختفي المكرر من القوائم، وتبقى ملاحظة الدمج في السجلين.'),
        l.duplicate_candidates.map(d => h('div', { class: 'row' },
          h('a', { class: 'mono', href: `#/leads/${d.id}` }, d.ref_code), leadBadge(d.status),
          h('small', { class: 'muted' }, (d.match === 'email' ? 'نفس البريد' : 'نفس الجوال') + ' · ' + fmtDate(d.created_at)),
          h('span', { class: 'spacer' }),
          h('button', { class: 'btn sm', type: 'button', onclick: () => dialog('دمج السجل المكرر', [h('p', null, `سيُدمج ${d.ref_code} في هذا السجل ${l.ref_code}، وتنتقل طلباته إليه. لا يمكن التراجع من الواجهة.`)],
            async () => { const r = await api('POST', `/api/app/leads/${d.id}/merge`, { into: l.id }); toast('دُمج السجل المكرر'); reload(); return r; }, 'دمج') }, 'دمج في هذا السجل')))));
    }
    if (l.related.length) right.appendChild(h('div', { class: 'card' }, h('h3', null, icon('link'), ' سجلات مرتبطة'),
      h('div', { class: 'rq-scroll sm' }, l.related.map(r => h('a', { class: 'rq-other', href: `#/leads/${r.id}` }, h('span', { class: 'mono' }, r.ref_code), leadBadge(r.status), h('small', { class: 'muted' }, fmtDate(r.created_at)))))));
    if (can('leads.write')) {
      const note = h('textarea', { rows: 3, placeholder: 'ملاحظة داخلية لا يراها العميل' });
      right.appendChild(h('div', { class: 'card rq-notecard' }, h('h3', null, icon('lock'), ' ملاحظة داخلية'), note,
        h('button', { class: 'btn w-100', type: 'button', onclick: async () => { if (!note.value.trim()) return; if (await act(() => api('POST', `/api/app/leads/${id}/notes`, { body: note.value }), 'أُضيفت الملاحظة', out)) reload(); } }, 'إضافة ملاحظة')));
    }
    // archive and delete, last: archive is the reversible default, delete is owner-only
    const archReason = h('input', { type: 'text', placeholder: 'سبب الأرشفة (إلزامي)، مثال: توقف المشروع', maxlength: 500 });
    const archCard = h('div', { class: 'card ld-archive' }, h('h3', null, icon('history'), ' الأرشفة والحذف'),
      h('p', { class: 'small muted' }, 'الأرشفة هي الخيار المعتاد للسجل المنتهي أو المتوقف: يخرج من اللوحة والقوائم والمؤشرات والتذكيرات، ويبقى تاريخه كاملاً، ويعود تلقائياً إن تواصل العميل من جديد. الحذف لصاحب صلاحية الإعدادات فقط، للسجل الخاطئ أو المزعج أو التجريبي.'),
      archived
        ? h('button', { class: 'btn primary w-100', type: 'button', onclick: unarchive }, icon('repeat'), 'إخراج من الأرشيف')
        : can('leads.write') && !l.deleted_at && !l.merged_into_id ? h('div', null, archReason,
            h('button', { class: 'btn w-100', type: 'button', onclick: () => {
              if (!archReason.value.trim()) { toast('اكتب سبب الأرشفة أولاً', true); return; }
              dialog('أرشفة هذا السجل', [
                h('p', null, 'سيخرج السجل من اللوحة وقوائم العمل والمؤشرات والتذكيرات، ويبقى في «المؤرشفة» بتاريخه كاملاً. الأرشفة قابلة للتراجع في أي وقت، ويعود السجل تلقائياً إلى المتابعة إن أرسل العميل طلباً جديداً.'),
                h('p', null, 'السبب: ', h('b', null, archReason.value.trim()))],
                async () => { const r = await api('POST', `/api/app/leads/${id}/archive`, { reason: archReason.value.trim() }); toast('أُرشف السجل'); reload(); return r; }, 'أرشفة');
            } }, icon('history'), 'أرشفة السجل')) : null);
    if (!l.deleted_at) {
      const dc = deleteCard('حذف هذا العميل المحتمل', ['يختفي من قوائم العملاء المحتملين وإحصاءاتهم ويمكن استعادته من المحذوفات.', 'إن كان المقصود إخراجه من العمل اليومي فقط فالأرشفة أنسب: قابلة للتراجع ويعود بطلب جديد.', 'طلباته تبقى في قسم الطلبات كما هي.', 'إن كان محولاً إلى عميل، فالعميل لا يُحذف معه.', 'الحذف داخل المنصة فقط، ولا توجد نسخة خارجية تُحذف أو تُزامن.'], `/api/app/leads/${id}/delete`, '#/leads?deleted=1', { bare: true });
      if (dc) archCard.appendChild(dc);
    }
    right.appendChild(archCard);
  }

  async function viewCustomer(id) {
    if (ctGate('customers')) return;
    dirtyCheck = null;
    const c = await api('GET', `/api/app/customers/${id}`);
    const liveLead = c.leads.find(l => !l.deleted && !l.merged);
    const main = shell(`العميل: ${c.name}`, null, [h('a', { class: 'btn', href: '#/customers' }, icon('arrow-right'), 'كل العملاء'),
      can('payments.record') && !c.deleted_at ? h('a', { class: 'btn', href: '#/invoices' }, icon('receipt'), 'إصدار فاتورة') : null,
      liveLead ? h('a', { class: 'btn primary', href: `#/leads/${liveLead.id}` }, icon('user-search'), 'الملف الكامل: الطلبات والمراسلات والزيارات') : null]);
    const out = h('div');
    main.appendChild(out);
    if (c.deleted_at) main.appendChild(deletedBanner(c, `/api/app/customers/${id}/restore`, '#/customers?deleted=1'));
    main.appendChild(h('div', { class: 'card' },
      h('div', { class: 'row' }, badge(c.status, CUST_ST[c.status] || c.status), h('span', { class: 'small muted' }, c.kind === 'company' ? 'منشأة' : 'شخص')),
      c.company_name ? h('div', null, `الشركة: ${c.company_name}`) : null,
      h('div', { class: 'ltr' }, c.email || '', c.phone ? ` · ${c.phone}` : ''),
      h('div', { class: 'small muted' }, `أُضيف ${fmtDate(c.created_at)}`),
      c.notes ? h('div', { class: 'pre rq-note' }, c.notes) : null));
    if (can('customers.write') && !c.deleted_at) {
      const nm = h('input', { type: 'text', value: c.name || '', maxlength: 160 });
      const co = h('input', { type: 'text', value: c.company_name || '', maxlength: 160 });
      const em = h('input', { type: 'email', class: 'ltr', value: c.email || '' });
      const ph = h('input', { type: 'tel', class: 'ltr', value: c.phone || '', placeholder: '05XXXXXXXX' });
      const kd = h('select', null, h('option', { value: 'person' }, 'شخص'), h('option', { value: 'company' }, 'منشأة')); kd.value = c.kind;
      const stt = h('select', null, Object.entries(CUST_ST).map(([k, v]) => h('option', { value: k }, v))); stt.value = c.status;
      const nt = h('textarea', { rows: 3, placeholder: 'ملاحظات داخلية عن العميل', value: c.notes || '' });
      const fld2 = (label, el) => h('label', { class: 'f' }, h('span', null, label), el);
      main.appendChild(h('div', { class: 'card' }, h('h3', null, 'تعديل بيانات العميل وحالته'),
        h('div', { class: 'nx-grid2' }, fld2('الاسم', nm), fld2('الشركة', co), fld2('البريد الإلكتروني', em), fld2('الجوال', ph), fld2('النوع', kd), fld2('الحالة', stt)),
        fld2('ملاحظات', nt),
        h('button', { class: 'btn primary', type: 'button', onclick: async () => {
          if (await act(() => api('PATCH', `/api/app/customers/${id}`, { name: nm.value, company_name: co.value, email: em.value, phone: ph.value, kind: kd.value, status: stt.value, notes: nt.value }), 'حُفظت بيانات العميل', out)) route();
        } }, 'حفظ التعديلات')));
    }
    main.append(h('h2', null, 'الفرص التجارية'),
      h('table', { class: 'cards' }, h('thead', null, h('tr', null, ['الفرصة', 'الحالة', 'العميل المحتمل', 'الإحالة'].map(t => h('th', null, t)))),
        h('tbody', null, c.opportunities.length ? c.opportunities.map(o => {
          const st = h('select', { disabled: !can('customers.write') }, ['open', 'won', 'lost'].map(x => h('option', { value: x, selected: o.status === x }, CRM_T.status[x])));
          st.addEventListener('change', () => act(() => api('POST', `/api/app/opportunities/${o.id}/status`, { status: st.value }), 'حُدّثت الحالة', out));
          return h('tr', null, h('td', { 'data-label': 'الفرصة' }, o.title || `#${o.id}`, o.interest ? h('div', { class: 'small muted' }, o.interest) : null), h('td', { 'data-label': 'الحالة' }, st),
            h('td', { 'data-label': 'العميل المحتمل' }, o.lead_id ? h('a', { class: 'mono', href: `#/leads/${o.lead_id}` }, o.lead_ref) : '—'),
            h('td', { 'data-label': 'الإحالة' }, o.referral_id ? [badge(o.referral_status, CUST_T[o.referral_status] || CRM_T.status[o.referral_status] || o.referral_status), ' ', o.affiliate_id ? h('a', { href: `#/affiliates/${o.affiliate_id}` }, o.affiliate_name) : null] : '—'));
        }) : h('tr', null, h('td', { colspan: 4, class: 'muted', 'data-label': 'الفرصة' }, 'لا فرص.')))),
      h('p', { class: 'small muted' }, 'ربح الفرصة أو خسارتها نتيجة مبيعات فقط. الإحالة تصبح ناجحة بتأكيد الدفعة، لا بتغيير حالة الفرصة.'),
      ...(c.payments ? [h('h2', null, 'المدفوعات'), h('table', { class: 'plain' }, h('tbody', null, c.payments.length ? c.payments.map(pay => h('tr', null, h('td', null, h('a', { class: 'mono', href: `#/payments/${pay.id}` }, pay.ref)),
        h('td', null, moneyEl(pay.amount, pay.currency)), h('td', null, badge(pay.status, CUST_T[pay.status] || pay.status)), h('td', { class: 'small' }, String(pay.paid_at || '').slice(0, 10)))) : h('tr', null, h('td', { class: 'muted' }, 'لا دفعات.'))))] : []),
      h('h2', null, 'سجل الطلبات'),
      h('p', { class: 'small muted' }, 'كل طلبات هذا العميل عبر سجلاته كعميل محتمل، بما فيها طلبات سجل محذوف. الطلب المحذوف وحده لا يظهر.'),
      h('table', { class: 'cards' }, h('thead', null, h('tr', null, ['الطلب', 'النموذج', 'الحالة', 'العميل المحتمل', 'التاريخ'].map(t => h('th', null, t)))),
        h('tbody', null, (c.requests || []).length ? c.requests.map(r => h('tr', null,
          h('td', { 'data-label': 'الطلب' }, h('a', { class: 'mono', href: `#/orders/${r.id}` }, r.ref_code)),
          h('td', { 'data-label': 'النموذج' }, r.form_name), h('td', { 'data-label': 'الحالة' }, rsBadge(r.status)),
          h('td', { 'data-label': 'العميل المحتمل' }, r.lead_deleted ? h('span', { class: 'mono small' }, r.lead_ref + ' (محذوف)') : h('a', { class: 'mono', href: `#/leads/${r.lead_id}` }, r.lead_ref)),
          h('td', { class: 'small', 'data-label': 'التاريخ' }, fmtDate(r.created_at)))) : h('tr', null, h('td', { colspan: 5, class: 'muted', 'data-label': 'الطلب' }, 'لا طلبات مسجلة لهذا العميل.')))),
      h('h2', null, 'المراسلات بالبريد'),
      h('div', { class: 'card rq-conv', id: 'cust-mail' }, h('p', { class: 'small muted' }, liveLead ? 'جار تحميل مراسلات العميل وردوده وحالة كل رسالة...' : 'لا ملف عميل محتمل حي مرتبط، فلا مراسلات لعرضها هنا.')),
      h('h2', null, 'العملاء المحتملون المرتبطون'),
      h('ul', null, c.leads.map(l => h('li', null,
        l.deleted || l.merged ? h('span', { class: 'mono' }, l.ref_code) : h('a', { class: 'mono', href: `#/leads/${l.id}` }, l.ref_code),
        ' ', badge(l.status, CRM_T.status[l.status] || l.status), l.deleted ? h('span', { class: 'badge spam' }, 'محذوف') : null, l.merged ? h('span', { class: 'badge closed' }, 'مدمج') : null,
        ' ', CUST_SRC[l.source] || CRM_T.source[l.source] || l.source, ' · ', fmtDate(l.created_at)))));
    if (liveLead) api('GET', `/api/app/leads/${liveLead.id}/profile`).then(p => {
      const box = document.getElementById('cust-mail'); if (!box) return; clear(box);
      if (!p.messages.length) { box.appendChild(h('p', { class: 'small muted' }, 'لا مراسلات بالبريد بعد. الرسائل المرسلة للعميل وردوده تظهر هنا وفي ملفه.')); return; }
      const th = h('div', { class: 'rq-scroll rq-thread' }); box.appendChild(th);
      p.messages.slice().reverse().forEach(m => th.appendChild(h('div', { class: 'rq-bubble ' + m.direction + (m.status === 'failed' ? ' failed' : '') },
        h('div', { class: 'rq-bub-h' }, h('b', null, m.direction === 'in' ? (c.name || m.from) : (m.by || tenantOf().name || 'NX')), h('span', { class: 'muted small' }, fmtDate(m.at)),
          m.request ? h('a', { class: 'badge cp-refb mono', href: `#/orders/${m.request.id}` }, m.request.ref_code) : h('span', { class: 'badge cp-refb' }, 'مركز المراسلات'),
          m.key ? h('a', { class: 'small', href: `#/emails/${m.key}` }, 'تتبع الرسالة') : null, m.status === 'failed' ? h('span', { class: 'badge failed' }, 'لم تُرسل') : null),
        m.subject ? h('div', { class: 'small muted' }, m.subject) : null, h('div', { class: 'pre' }, m.body || ''),
        m.direction === 'out' ? deliveryChips(m) : null)));
      th.scrollTop = th.scrollHeight;
    }).catch(() => { const box = document.getElementById('cust-mail'); if (box) { clear(box); box.appendChild(h('p', { class: 'small muted' }, 'تعذر تحميل المراسلات الآن. افتح الملف الكامل لعرضها.')); } });
    if (!c.deleted_at) { const dc = deleteCard('حذف هذا العميل', ['يختفي من قائمة العملاء ويمكن استعادته من المحذوفات.', 'لا يحذف عملاءه المحتملين ولا طلباتهم، وتبقى سجلاتهم كما هي.', 'يُمنع الحذف إن كانت له فرصة مفتوحة أو دفعة قائمة.', 'الحذف داخل المنصة فقط، ولا توجد نسخة خارجية تُحذف أو تُزامن.'], `/api/app/customers/${id}/delete`, '#/customers?deleted=1');
      if (dc) main.appendChild(dc); }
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

  // ---------- email center (admin parity copy) ----------
  // Near-verbatim copy of the super-admin email center (viewEmails /
  // viewEmailCampaign / viewEmail / viewEmailNew: same hero KPIs, tabs
  // with counters, delivery-state chips, campaign cards, tracking tiles,
  // event timeline, compose audience picker, live preview frame and the
  // draft-review dialog). Only the API base (/api/app/emails*), the shell
  // arity, the plan gate (emails module), the write role (owner/admin),
  // tenant lead labels and the request deep link (#/orders/:id) differ.
  // Named adaptations: an honest unconfigured-mail note when the platform
  // mailer is off, 'skipped' wording for that state, and the send error
  // beside the dialog's send button instead of the top of the page.
  // Super-admin exclusions: platform mail settings and the platform-wide
  // Resend event log; tracking here is this tenant's messages only.
  const emCanWrite = () => ['owner', 'admin'].includes((S.me && S.me.user && S.me.user.role) || '');
  const emErrText = (e) => (e && e.code === 'mail_not_configured'
    ? 'إرسال البريد غير مهيأ من إدارة المنصة بعد؛ حُفظت الرسالة بحالة «تخطّي» ولم تصل للعميل.'
    : e && e.code === 'mail_failed'
      ? `لم يقبل مزود البريد الرسالة؛ حُفظت بحالة «فشل». السبب: ${e.message || ''}`
      : e && e.code === 'forbidden_role'
        ? 'الإرسال لمالك المنشأة والمديرين فقط.'
        : errText(e));
  const EMK = [['sent', 'المرسلة', 'send'], ['delivered', 'وصلت', 'checks'], ['opened', 'فُتحت', 'mail-opened'], ['clicked', 'ضغطوا رابطاً', 'hand-click'],
    ['replies', 'ردود العملاء', 'message-2'], ['delayed', 'تأخر تسليمها', 'clock'], ['bounced', 'ارتدّت', 'mail-x'], ['complained', 'شكاوى', 'alert-triangle'],
    ['suppressed', 'محظورة لدى Resend', 'circle-x'], ['scheduled', 'جُدولت', 'calendar'], ['failed', 'فشل إرسالها', 'mail-x'], ['unsubscribed', 'ألغوا الاشتراك', 'circle-x']];
  const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
  const EM_KIND = { single: 'عميل محدد', segment: 'فئة', all: 'كل العملاء' };
  function emailRow(m) {
    return h('a', { class: 'em-row', href: `#/emails/${m.key}` },
      h('span', { class: 'rq-av' }, initials(m.name || m.to)),
      h('div', { class: 'em-row-main' },
        h('div', { class: 'em-row-top' }, h('b', null, m.name || m.to), h('span', { class: 'small muted mono' }, m.to), h('span', { class: 'spacer' }), h('span', { class: 'small muted' }, fmtDate(m.at))),
        h('div', { class: 'em-row-subj' }, m.subject,
          m.request ? h('span', { class: 'em-src req' }, icon('inbox'), ' ', m.request.ref_code) : m.campaign && m.campaign.kind !== 'single' ? h('span', { class: 'em-src camp' }, icon('speakerphone'), ' ', m.campaign.name) : h('span', { class: 'em-src' }, icon('mail'), ' رسالة مباشرة')),
        m.status === 'failed' && !(m.delivery || {}).bounced ? h('div', { class: 'rq-dl' }, h('span', { class: 'dl bad', title: m.error || '' }, icon('mail-x'), ' لم تُرسل')) : m.status === 'skipped' ? h('div', { class: 'rq-dl' }, h('span', { class: 'dl warn' }, icon('circle-x'), m.error === 'unsubscribed' ? ' لم تُرسل: ألغى الاشتراك' : ' لم تُرسل: البريد غير مهيأ')) : m.status === 'queued' ? h('div', { class: 'rq-dl' }, h('span', { class: 'dl' }, icon('clock'), ' في الطابور')) : deliveryChips(m)));
  }
  async function viewEmails() {
    if (ctGate('emails')) return;
    dirtyCheck = null;
    const qs = new URLSearchParams(location.hash.split('?')[1] || '');
    const days = qs.get('days') || '30'; const state = qs.get('state') || ''; const tab = qs.get('tab') || 'messages';
    const go = (k, v) => { const q = new URLSearchParams(location.hash.split('?')[1] || ''); if (v) q.set(k, v); else q.delete(k); location.hash = '#/emails?' + q.toString(); };
    const [o, list, camps] = await Promise.all([api('GET', `/api/app/emails/overview?days=${days}`), api('GET', `/api/app/emails?limit=100${state ? '&state=' + state : ''}`), api('GET', '/api/app/emails/campaigns')]);
    const main = shell('المراسلات بالبريد', null, [emCanWrite() ? h('a', { class: 'btn primary', href: '#/emails/new' }, icon('send'), 'رسالة جديدة') : null]);
    const per = h('select', { class: 'em-per', onchange: (e) => go('days', e.target.value) }, [['7', 'آخر 7 أيام'], ['30', 'آخر 30 يوماً'], ['90', 'آخر 90 يوماً'], ['365', 'آخر سنة']].map(([v, l]) => h('option', { value: v, selected: v === days }, l)));
    const T0 = o.totals;
    const sub = { sent: 'رسائل الحملات والطلبات', delivered: pct(T0.delivered, T0.sent) + ' من المرسلة', opened: pct(T0.opened, T0.delivered || T0.sent) + ` · ${num(T0.opens)} مرة فتح`,
      clicked: pct(T0.clicked, T0.opened) + ' ممن فتحوا', replies: 'ردود على الطلبات ومركز المراسلات', delayed: 'تأخرت ولو وصلت بعدها', bounced: pct(T0.bounced, T0.sent) + ' من المرسلة',
      complained: 'علّموا الرسالة كمزعجة', suppressed: 'العنوان في قائمة حظر Resend', scheduled: 'جُدولت لدى Resend قبل إرسالها', failed: 'لم يقبلها Resend أو فشل تسليمها', unsubscribed: 'من رابط الإلغاء أو الشكوى' };
    if (o.sender && !o.sender.configured) main.appendChild(h('div', { class: 'alert warn' }, 'إرسال البريد غير مهيأ من إدارة المنصة حاليًا؛ رسائلك تُحفظ هنا بحالة «تخطّي» ولا تصل عملاءك حتى يُفعَّل الإرسال.'));
    main.appendChild(h('section', { class: 'em-hero' },
      h('div', { class: 'em-hero-h' }, h('div', null, h('small', null, 'أداء البريد'), h('h2', null, `${num(T0.sent)} رسالة · فتح ${pct(T0.opened, T0.delivered || T0.sent)}`)), h('span', { class: 'spacer' }), per),
      h('div', { class: 'em-kpis' }, EMK.map(([k, l, ic]) => h('div', { class: 'em-kpi' + (['bounced', 'complained', 'suppressed', 'failed'].includes(k) && T0[k] ? ' bad' : k === 'delayed' && T0[k] ? ' warn' : '') },
        h('span', { class: 'em-kpi-ic' }, icon(ic)), h('small', null, l), h('b', null, num(T0[k] || 0)), h('em', null, sub[k])))),
      o.daily.length ? h('div', { class: 'em-chart' }, h('small', null, 'آخر 14 يوماً: المرسلة والمفتوحة'), h('div', { class: 'em-bars' }, (() => { const mx = Math.max(1, ...o.daily.map(d => d.sent));
        return o.daily.map(d => h('div', { class: 'em-bar', title: `${d.day}: ${d.sent} مرسلة · ${d.opened} مفتوحة` }, h('progress', { class: 'em-b-s', max: mx, value: d.sent }), h('progress', { class: 'em-b-o', max: mx, value: d.opened }), h('span', null, d.day.slice(8)))); })())) : null));
    const tabs = h('div', { class: 'tabs cp-tabs' }, [['messages', 'الرسائل', list.total], ['campaigns', 'الحملات الجماعية', camps.items.length]].map(([k, l, n]) =>
      h('button', { type: 'button', class: tab === k ? 'on' : null, onclick: () => go('tab', k === 'messages' ? '' : k) }, l, h('span', { class: 'cp-n' }, num(n)))));
    main.appendChild(tabs);
    if (tab === 'campaigns') {
      main.appendChild(camps.items.length ? h('div', { class: 'em-camps' }, camps.items.map(c => h('a', { class: 'card em-camp', href: `#/emails/campaigns/${c.id}` },
        h('div', { class: 'row' }, h('b', null, c.name), h('span', { class: 'spacer' }), h('span', { class: 'badge' }, EM_KIND[c.kind])),
        h('div', { class: 'small muted' }, `${fmtDate(c.created_at)} · ${c.created_by} · ${num(c.recipients)} مستلم`),
        h('div', { class: 'em-camp-k' }, [['أُرسلت', c.stats.sent], ['وصلت', pct(c.stats.delivered, c.stats.sent)], ['فُتحت', pct(c.stats.opened, c.stats.delivered || c.stats.sent)], ['ضغطوا', pct(c.stats.clicked, c.stats.opened)],
          ['ارتدّت', c.stats.bounced], ['تأخرت', c.stats.delayed], ['محظورة', c.stats.suppressed], ['جُدولت', c.stats.scheduled]]
          .map(([k, v]) => h('div', null, h('small', null, k), h('b', null, typeof v === 'number' ? num(v) : v))))))) : h('div', { class: 'card' }, emptyState('speakerphone', 'لا توجد حملات جماعية بعد', 'ابدأ من «رسالة جديدة» واختر فئة أو كل العملاء، وستمر بمراجعة المسودة قبل الإرسال.', emCanWrite() ? h('a', { class: 'btn primary sm', href: '#/emails/new' }, icon('send'), 'رسالة جديدة') : null)));
      return;
    }
    main.appendChild(filterChips([['', 'الكل'], ['delivered', 'وصلت'], ['opened', 'فُتحت'], ['unopened', 'لم تُفتح'], ['clicked', 'ضغطوا رابطاً'], ['delayed', 'تأخر تسليمها'],
      ['bounced', 'ارتدّت أو فشلت'], ['complained', 'شكاوى'], ['suppressed', 'محظورة لدى Resend'], ['scheduled', 'جُدولت']]
      .map(([k, l]) => ({ label: l, active: state === k, onClick: () => go('state', k) })), 'تصفية الرسائل حسب حالة التسليم'));
    main.appendChild(list.items.length ? h('div', { class: 'card em-list' }, list.items.map(emailRow))
      : h('div', { class: 'card' }, emptyState('mail', 'لا توجد رسائل هنا', state ? 'لا رسائل بهذه الحالة في الفترة المعروضة. جرّب تصفية أخرى.' : 'عندما ترسل رسالة من مركز المراسلات تظهر هنا مع حالة تسليمها وفتحها.')));
  }
  async function viewEmailCampaign(id) {
    if (ctGate('emails')) return;
    dirtyCheck = null;
    const [c, list] = await Promise.all([api('GET', `/api/app/emails/campaigns/${id}`), api('GET', `/api/app/emails?campaign=${id}&limit=200`)]);
    const main = shell(c.name, null, [h('a', { class: 'btn', href: '#/emails?tab=campaigns' }, icon('arrow-right'), 'كل الحملات')]);
    const s = c.stats;
    main.appendChild(h('section', { class: 'em-hero' },
      h('div', { class: 'em-hero-h' }, h('div', null, h('small', null, `${EM_KIND[c.kind]} · ${fmtDate(c.created_at)} · ${c.created_by}`), h('h2', null, c.subject)), h('span', { class: 'spacer' }),
        h('span', { class: 'badge' }, c.status === 'sending' ? `قيد الإرسال · بقي ${num(s.queued)}` : c.status === 'sent' ? 'اكتمل الإرسال' : c.status === 'skipped' ? 'لم يُرسل: البريد غير مهيأ' : 'فشل الإرسال')),
      h('div', { class: 'em-kpis' }, [['المستلمون', c.recipients, 'users'], ['أُرسلت', s.sent, 'send'], ['وصلت', s.delivered, 'checks', pct(s.delivered, s.sent)], ['فُتحت', s.opened, 'mail-opened', pct(s.opened, s.delivered || s.sent)],
        ['ضغطوا', s.clicked, 'hand-click', pct(s.clicked, s.opened)], ['تأخر تسليمها', s.delayed, 'clock'], ['ارتدّت', s.bounced, 'mail-x'], ['شكاوى', s.complained, 'alert-triangle'],
        ['محظورة لدى Resend', s.suppressed, 'circle-x'], ['جُدولت', s.scheduled, 'calendar'], ['فشل إرسالها', s.failed, 'mail-x'], ['تُخطّوا (ألغوا الاشتراك)', s.skipped, 'circle-x']]
        .map(([l, v, ic, sub]) => h('div', { class: 'em-kpi' }, h('span', { class: 'em-kpi-ic' }, icon(ic)), h('small', null, l), h('b', null, num(v || 0)), sub ? h('em', null, sub) : null)))));
    main.appendChild(h('div', { class: 'card' }, h('h3', null, icon('mail'), ' نص الرسالة'), h('div', { class: 'pre em-body' }, c.body), c.cta ? h('div', { class: 'small muted' }, 'زر: ', c.cta.label, ' · ', h('span', { class: 'ltr' }, c.cta.url)) : null));
    main.appendChild(h('h3', null, 'المستلمون'), h('div', { class: 'card em-list rq-scroll' }, list.items.map(emailRow)));
  }
  async function viewEmail(key) {
    if (ctGate('emails')) return;
    dirtyCheck = null;
    const m = await api('GET', `/api/app/emails/${key}`);
    const L = m.lead; const d = m.delivery || {};
    const main = shell('تفاصيل الرسالة', null, [h('a', { class: 'btn', href: '#/emails' }, icon('arrow-right'), 'كل الرسائل')]);
    const state = m.status === 'skipped' ? ['bad', m.error === 'unsubscribed' ? 'لم تُرسل: ألغى الاشتراك' : 'لم تُرسل: البريد غير مهيأ'] : d.suppressed_at ? ['bad', 'محظورة لدى Resend'] : d.bounced || m.status === 'failed' ? ['bad', 'لم تصل'] : d.complained_at ? ['bad', 'علّمها كمزعجة'] : d.clicked_at ? ['ok', 'ضغط رابطاً'] : d.opened_at ? ['ok', 'فتحها العميل'] : d.delivered_at ? ['ok', 'وصلت'] : d.delayed_at ? ['', 'تأخر التسليم'] : d.scheduled_at && !d.sent_at ? ['', 'مجدولة لدى Resend'] : m.status === 'queued' ? ['', 'في الطابور'] : ['', 'أُرسلت'];
    main.appendChild(h('section', { class: 'rq-hero em-mhero' },
      h('div', { class: 'rq-hero-top' }, h('span', { class: 'rq-av lg' }, icon('mail')),
        h('div', { class: 'rq-hero-id' }, h('div', { class: 'rq-hero-ref' }, m.request ? `رد على الطلب ${m.request.ref_code}` : m.campaign && m.campaign.kind !== 'single' ? `حملة: ${m.campaign.name}` : 'رسالة مباشرة من مركز المراسلات'), h('h2', null, m.subject)),
        h('span', { class: 'spacer' }), h('span', { class: 'badge em-state ' + state[0] }, state[1])),
      h('div', { class: 'rq-hero-meta' },
        h('div', null, h('small', null, 'إلى'), h('span', { class: 'ltr mono' }, m.to)), h('div', null, h('small', null, 'أرسلها'), h('span', null, m.by || '—')),
        h('div', null, h('small', null, 'وقت الإرسال'), h('span', null, fmtDate(m.at))), h('div', null, h('small', null, 'ردود بعدها'), h('span', null, m.request ? num(m.replies) : '—')))));
    const left = h('div', { class: 'rq-main' }); const right = h('aside', { class: 'rq-side' });
    main.appendChild(h('div', { class: 'rq-layout' }, left, right));
    // tracking tiles
    const tm = (v) => (v ? fmtDate(v) : '—');
    left.appendChild(h('div', { class: 'card' }, h('h3', null, icon('route-2'), ' تتبع الرسالة'),
      h('div', { class: 'rq-tiles em-track' },
        h('div', { class: 'rq-tile' }, h('span', { class: 'rq-tile-ic' }, icon('checks')), h('div', null, h('small', null, 'الوصول'), h('b', null, d.delivered_at ? 'وصلت' : d.bounced ? 'ارتدّت' : '—'), h('em', null, tm(d.delivered_at || (d.bounced && d.bounced.at))))),
        h('div', { class: 'rq-tile' }, h('span', { class: 'rq-tile-ic' }, icon('mail-opened')), h('div', null, h('small', null, 'مرات الفتح'), h('b', null, num(d.opens || 0)), h('em', null, d.opened_at ? 'أول فتح ' + tm(d.opened_at) : 'لم تُفتح بعد'))),
        h('div', { class: 'rq-tile' }, h('span', { class: 'rq-tile-ic' }, icon('hand-click')), h('div', null, h('small', null, 'روابط ضغطها'), h('b', null, num((d.clicks || []).length)), h('em', null, d.clicked_at ? 'أول ضغطة ' + tm(d.clicked_at) : '—'))),
        h('div', { class: 'rq-tile' }, h('span', { class: 'rq-tile-ic' }, icon('alert-triangle')), h('div', null, h('small', null, 'مشاكل'), h('b', null, d.suppressed_at ? 'محظورة لدى Resend' : d.bounced ? 'ارتداد' : d.complained_at ? 'شكوى' : d.failed ? 'فشل' : d.delayed_at ? 'تأخير' + (d.delivered_at ? ' ثم وصلت' : '') : d.scheduled_at && !d.sent_at ? 'مجدولة' : 'لا يوجد'),
          h('em', null, (d.bounced && d.bounced.message) || (d.failed && d.failed.reason) || m.error || '')))),
      (d.clicks || []).length ? h('div', { class: 'em-links' }, h('small', null, 'الروابط التي ضغطها'), d.clicks.map(c => h('div', { class: 'em-link' }, icon('external-link'), h('a', { class: 'ltr', href: c.link, target: '_blank', rel: 'noopener' }, c.link), h('span', { class: 'small muted' }, tm(c.at))))) : null));
    const EV = { 'email.sent': ['أُرسلت من Resend', 'send'], 'email.delivered': ['وصلت إلى بريد العميل', 'checks'], 'email.opened': ['فتح الرسالة', 'mail-opened'], 'email.clicked': ['ضغط رابطاً', 'hand-click'],
      'email.bounced': ['ارتدّت', 'mail-x'], 'email.complained': ['علّمها كمزعجة', 'alert-triangle'], 'email.delivery_delayed': ['تأخر التسليم', 'clock'], 'email.failed': ['فشل الإرسال', 'mail-x'], 'email.suppressed': ['محظور لدى Resend', 'circle-x'], 'email.scheduled': ['جُدولت', 'calendar'] };
    left.appendChild(h('div', { class: 'card' }, h('h3', null, icon('history'), ' كل الأحداث'),
      m.events.length ? h('ol', { class: 'rq-tl rq-scroll' }, m.events.slice().reverse().map(e => { const k = EV[e.type] || [e.type, 'point'];
        return h('li', { class: 'rq-ev em-ev-' + e.type.split('.')[1] }, h('span', { class: 'rq-ev-ic' }, icon(k[1])),
          h('div', null, h('div', null, h('b', null, k[0]), ' ', h('span', { class: 'small muted' }, fmtDate(e.at))),
            e.link ? h('div', { class: 'small ltr' }, e.link) : null, e.reason ? h('div', { class: 'small text-danger' }, e.reason) : null, e.ua ? h('div', { class: 'small muted ltr' }, e.ua) : null)); }))
        : h('p', { class: 'small muted' }, m.provider_id ? 'لم تصل أحداث تتبع لهذه الرسالة بعد.' : m.status === 'skipped' ? 'هذه الرسالة لم تُرسل لأن إرسال البريد غير مهيأ بعد.' : 'هذه الرسالة لم تُسلّم إلى مزود البريد.')));
    left.appendChild(h('div', { class: 'card' }, h('h3', null, icon('eye'), ' الرسالة كما وصلت للعميل'), h('iframe', { class: 'em-frame', src: `/api/app/emails/${key}/html`, title: 'معاينة الرسالة', sandbox: 'allow-same-origin' })));
    // customer card
    if (L) right.appendChild(h('div', { class: 'card em-cust' },
      h('div', { class: 'em-cust-h' }, h('span', { class: 'rq-av lg' }, initials(L.name)), h('div', null, h('b', null, L.name || L.email), L.company ? h('div', { class: 'small muted' }, L.company) : null)),
      h('dl', { class: 'rq-kv' }, [['الملف', h('a', { class: 'mono', href: `#/leads/${L.id}` }, L.ref_code)], ['الحالة', leadBadge(L.status)], ['البريد', h('span', { class: 'ltr mono' }, L.email || '—')], ['الجوال', L.phone ? h('a', { class: 'ltr mono', href: 'tel:' + L.phone }, L.phone) : '—'],
        ['الطلبات', num(L.requests)], ['أول تواصل', fmtDate(L.created_at).split('،')[0]]].flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)])),
      L.unsubscribed_at ? h('div', { class: 'msg err small' }, `ألغى الاشتراك ${ago(L.unsubscribed_at)}: لا تصله الحملات الجماعية.`) : null,
      h('div', { class: 'em-cust-a' }, h('a', { class: 'btn w-100', href: `#/leads/${L.id}` }, icon('user-search'), 'ملف العميل'),
        emCanWrite() && L.email ? h('a', { class: 'btn primary w-100', href: `#/emails/new?lead=${L.id}` }, icon('send'), 'رسالة جديدة له') : null)));
    right.appendChild(h('div', { class: 'card' }, h('h3', null, 'تفاصيل الإرسال'),
      h('dl', { class: 'rq-kv' }, [['المصدر', m.request ? h('a', { href: `#/orders/${m.request.id}` }, `طلب ${m.request.ref_code}`) : m.campaign && m.campaign.kind !== 'single' ? h('a', { href: `#/emails/campaigns/${m.campaign.id}` }, m.campaign.name) : 'رسالة مباشرة'],
        ['آخر حدث', m.last_event ? (EV[m.last_event] || [m.last_event])[0] : '—'], ['معرّف مزود البريد', m.provider_id ? h('span', { class: 'mono small ltr' }, m.provider_id) : '—']].flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]))));
  }
  async function viewEmailNew() {
    if (ctGate('emails')) return;
    const qs = new URLSearchParams(location.hash.split('?')[1] || '');
    const main = shell('رسالة جديدة', null, [h('a', { class: 'btn', href: '#/emails' }, icon('arrow-right'), 'المراسلات')]);
    const v = { kind: qs.get('lead') ? 'single' : 'segment', lead_id: qs.get('lead') ? Number(qs.get('lead')) : null, statuses: [], lang: 'ar' };
    const count = h('div', { class: 'em-count' }); const frame = h('iframe', { class: 'em-frame', title: 'معاينة', sandbox: 'allow-same-origin' });
    const subj = h('input', { type: 'text', maxlength: 180, placeholder: 'عنوان الرسالة' });
    const body = h('textarea', { rows: 10, placeholder: 'مرحباً {{name}}،\n\nاكتب رسالتك هنا. كل سطر فارغ يبدأ فقرة جديدة.' });
    const ctaL = h('input', { type: 'text', maxlength: 60, placeholder: 'نص الزر (اختياري)' }); const ctaU = h('input', { type: 'url', class: 'ltr', placeholder: 'https://orbit.nx.sa/...' });
    const lang = h('select', null, h('option', { value: 'ar' }, 'عربي'), h('option', { value: 'en' }, 'English'));
    let tm = null;
    const refresh = () => { clearTimeout(tm); tm = setTimeout(async () => {
      const q = new URLSearchParams({ subject: subj.value, body: body.value, lang: lang.value, kind: v.kind, cta_label: ctaL.value, cta_url: ctaU.value });
      frame.src = '/api/app/emails/preview?' + q.toString();
      const a = new URLSearchParams({ kind: v.kind }); if (v.kind === 'single') a.set('lead_id', v.lead_id || 0);
      if (v.kind === 'segment') { if (v.statuses.length) a.set('statuses', v.statuses.join(',')); ['source', 'converted', 'from', 'to'].forEach(k => { if (v[k]) a.set(k, v[k]); }); }
      clear(count);
      if (v.kind === 'single' && !v.lead_id) { count.append('اختر العميل أولاً.'); return; }
      try { const r = await api('GET', '/api/app/emails/audience?' + a.toString()); v.count = r.count;
        count.append(...[h('b', null, num(r.count)), ' مستلم', r.sample.length && v.kind !== 'single' ? h('div', { class: 'small muted' }, 'منهم: ', r.sample.map(x => x.name || x.email).join('، ')) : null,
          v.kind !== 'single' && r.opted_out ? h('div', { class: 'small muted' }, `لا يشمل ${num(r.opted_out)} ألغوا الاشتراك.`) : null].filter(Boolean));
      } catch (e) { v.count = 0; count.append(h('span', { class: 'text-danger' }, e.message)); }
    }, 350); };
    [subj, body, ctaL, ctaU].forEach(x => x.addEventListener('input', refresh)); lang.addEventListener('change', refresh);
    // audience
    const audBox = h('div');
    const seg = h('div', { class: 'em-seg' }, [['single', 'عميل محدد', 'user-search'], ['segment', 'فئة من العملاء', 'filter'], ['all', 'كل العملاء', 'users']].map(([k, l, ic]) =>
      h('button', { type: 'button', class: v.kind === k ? 'on' : null, 'data-k': k, onclick: () => { v.kind = k; [...seg.children].forEach(b => b.classList.toggle('on', b.dataset.k === k)); drawAud(); refresh(); } }, icon(ic), l)));
    const drawAud = async () => {
      clear(audBox);
      if (v.kind === 'single') {
        const pick = h('div', { class: 'em-pick' }); const q = h('input', { type: 'search', placeholder: 'ابحث بالاسم أو البريد أو الجوال' });
        const showChosen = async () => { clear(pick); if (!v.lead_id) return; try { const l = await api('GET', `/api/app/leads/${v.lead_id}`); pick.append(h('div', { class: 'em-chosen' }, h('span', { class: 'rq-av' }, initials(l.name)), h('div', null, h('b', null, l.name || '—'), h('div', { class: 'small mono' }, l.email || 'بدون بريد')))); } catch (_) {} };
        let t2 = null; q.addEventListener('input', () => { clearTimeout(t2); t2 = setTimeout(async () => { if (q.value.trim().length < 2) return; const r = await api('GET', `/api/app/leads?q=${encodeURIComponent(q.value.trim())}&limit=8`); clear(pick);
          r.items.filter(x => x.email).forEach(x => pick.append(h('button', { type: 'button', class: 'em-opt', onclick: () => { v.lead_id = x.id; q.value = ''; showChosen(); refresh(); } }, h('b', null, x.name || x.email), ' ', h('span', { class: 'small mono muted' }, x.email)))); }, 300); });
        audBox.append(q, pick); showChosen();
      } else if (v.kind === 'segment') {
        const ST = ['new', 'contacted', 'qualified', 'unqualified', 'converted', 'lost'];
        audBox.append(h('div', { class: 'small muted' }, 'حالة العميل'), h('div', { class: 'em-chips' }, ST.map(s => h('button', { type: 'button', class: 'chip' + (v.statuses.includes(s) ? ' on' : ''), onclick: (e) => { v.statuses = v.statuses.includes(s) ? v.statuses.filter(x => x !== s) : [...v.statuses, s]; e.target.classList.toggle('on'); refresh(); } }, CRM_T.status[s] || s))),
          h('div', { class: 'grid2' },
            h('label', { class: 'f' }, h('span', null, 'المصدر'), h('select', { onchange: (e) => { v.source = e.target.value; refresh(); } }, h('option', { value: '' }, 'الكل'), Object.entries(CRM_T.source).map(([k, l]) => h('option', { value: k }, l)))),
            h('label', { class: 'f' }, h('span', null, 'تحول لعميل'), h('select', { onchange: (e) => { v.converted = e.target.value; refresh(); } }, h('option', { value: '' }, 'الكل'), h('option', { value: 'yes' }, 'نعم'), h('option', { value: 'no' }, 'لا'))),
            h('label', { class: 'f' }, h('span', null, 'سجّل من تاريخ'), h('input', { type: 'date', onchange: (e) => { v.from = e.target.value; refresh(); } })),
            h('label', { class: 'f' }, h('span', null, 'إلى تاريخ'), h('input', { type: 'date', onchange: (e) => { v.to = e.target.value; refresh(); } }))));
      } else audBox.append(h('p', { class: 'small muted' }, 'كل من ترك بريداً، عدا من ألغى الاشتراك أو صُنّف مزعجاً. الرسائل الجماعية فيها رابط إلغاء اشتراك تلقائياً.'));
    };
    // Email draft review (owner 6.128): sending always passes through a
    // review step — recipient summary, editable subject/body synced back to
    // the compose form, and a live preview panel — then the existing
    // POST /emails send. Nothing is sent from the compose form directly.
    const sendBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => {
      if (!subj.value.trim() || !body.value.trim()) { toast('اكتب العنوان ونص الرسالة', true); return; }
      if (!v.count) { toast('لا يوجد مستلمون لهذا الاختيار', true); return; }
      const dSubj = h('input', { type: 'text', maxlength: 180, value: subj.value, 'aria-label': 'عنوان المسودة' });
      const dBody = h('textarea', { rows: 9, value: body.value, 'aria-label': 'نص المسودة' });
      const dFrame = h('iframe', { class: 'em-frame nx-draft-frame', title: 'معاينة المسودة', sandbox: 'allow-same-origin' });
      let dtm = null;
      const paintDraft = () => { clearTimeout(dtm); dtm = setTimeout(() => {
        const q = new URLSearchParams({ subject: dSubj.value, body: dBody.value, lang: lang.value, kind: v.kind, cta_label: ctaL.value, cta_url: ctaU.value });
        dFrame.src = '/api/app/emails/preview?' + q.toString();
      }, 250); };
      const sync = () => { subj.value = dSubj.value; body.value = dBody.value; refresh(); paintDraft(); };
      dSubj.addEventListener('input', sync); dBody.addEventListener('input', sync); paintDraft();
      const who = v.kind === 'single' ? 'عميل واحد محدد' : v.kind === 'segment' ? 'فئة من العملاء' : 'كل العملاء';
      const dlg = dialog('مراجعة المسودة قبل الإرسال', [
        h('div', { class: 'nx-draft-meta' }, icon('users'),
          h('span', null, h('b', null, `${num(v.count)} مستلم`), ` · ${who} · ${lang.value === 'ar' ? 'العربية' : 'English'}`),
          v.kind !== 'single' ? h('span', { class: 'small muted' }, 'لا يمكن التراجع بعد الإرسال، ومن ألغوا الاشتراك مستبعدون تلقائياً.') : null),
        h('div', { class: 'nx-draft-grid' },
          h('div', { class: 'nx-draft-edit' },
            h('label', { class: 'f' }, h('span', null, 'العنوان'), dSubj),
            h('label', { class: 'f' }, h('span', null, 'النص'), dBody,
              h('small', null, 'أي تعديل هنا ينعكس في نموذج الرسالة والمعاينة فوراً، ولا يُرسل شيء حتى تضغط «إرسال الآن».'))),
          h('div', { class: 'nx-draft-prev' }, h('h3', null, icon('eye'), ' معاينة كما تصل للعميل'), dFrame)),
      ], async () => {
        if (!dSubj.value.trim() || !dBody.value.trim()) { toast('اكتب العنوان ونص الرسالة', true); return null; }
        sendBtn.disabled = true;
        const payload = { kind: v.kind, lead_id: v.lead_id, subject: dSubj.value, body: dBody.value, lang: lang.value, statuses: v.statuses, source: v.source, converted: v.converted, from: v.from, to: v.to,
          cta: ctaU.value ? { url: ctaU.value, label: ctaL.value } : undefined };
        const foot = dlg.querySelector('.dlg-foot');
        const okBtn = foot && foot.querySelector('.btn.primary');
        let slot = foot && foot.querySelector('.em-send-err');
        if (slot) slot.textContent = '';
        if (okBtn) okBtn.disabled = true;
        let r = null;
        try {
          r = await api('POST', '/api/app/emails', payload);
          toast(v.kind === 'single' ? 'أُرسلت الرسالة' : 'بدأ الإرسال');
        } catch (e) {
          sendBtn.disabled = false;
          if (okBtn) okBtn.disabled = false;
          if (foot && !slot) {
            slot = h('span', { class: 'em-send-err small text-danger', role: 'alert' });
            foot.insertBefore(slot, okBtn);
          }
          if (slot) slot.textContent = emErrText(e);
          return null;
        }
        location.hash = r.single ? `#/emails/e${r.single}` : `#/emails/campaigns/${r.id}`;
        return r;
      }, 'إرسال الآن');
      dlg.classList.add('wide');
    } }, icon('send'), 'مراجعة وإرسال');
    main.appendChild(h('div', { class: 'em-compose' },
      h('div', { class: 'em-form' },
        h('div', { class: 'card' }, h('h3', null, icon('users'), ' إلى من؟'), seg, audBox, count),
        h('div', { class: 'card' }, h('h3', null, icon('mail'), ' الرسالة'),
          h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', null, 'العنوان'), subj), h('label', { class: 'f' }, h('span', null, 'اللغة'), lang)),
          h('label', { class: 'f' }, h('span', null, 'النص'), body, h('small', null, 'اكتب {{name}} ليظهر اسم كل عميل. الرد على الرسالة يصل لبريد الاستقبال في الإعدادات.')),
          h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', null, 'زر في الرسالة (اختياري)'), ctaL), h('label', { class: 'f' }, h('span', null, 'رابط الزر'), ctaU)),
          h('div', { class: 'row' }, h('span', { class: 'spacer' }), sendBtn))),
      h('div', { class: 'em-preview card' }, h('h3', null, icon('eye'), ' معاينة كما تصل للعميل'), frame)));
    drawAud(); refresh();
  }

  // ==================== forms parity: copied from the admin panel ====================
  // viewForms/viewForm below are the admin pages themselves (same table,
  // create dialog, schema field editor, button places and workflow), copied
  // because admin.js is not loaded here. Only the API base (/api/app/forms*),
  // shell() arity and tenant wording differ. Named tenant additions after
  // the admin editor, in order: preview + public page link, replies list,
  // and an activate button beside archive (admin reactivates by saving).
  // Super-admin exclusions: landing-page form standard and lead_form
  // binding are platform machinery; a tenant form binds by its page link.
  const FORM_LABELS = {
    label: 'النص الظاهر', value: 'القيمة', key: 'المفتاح', type: 'النوع',
    required: 'إلزامي', placeholder: 'نص توضيحي داخل الحقل', help: 'مساعدة',
    options: 'الخيارات', min: 'الحد الأدنى', max: 'الحد الأعلى',
    max_length: 'أقصى طول', width: 'العرض', show_if: 'إظهار بشرط',
    field: 'الحقل', equals: 'يساوي', consent_text: 'نص الموافقة',
    submit_label: 'نص زر الإرسال', success_message: 'رسالة النجاح',
    success_title: 'عنوان رسالة النجاح', thank_you_path: 'صفحة الشكر',
    notify_emails: 'بريد إضافي للتنبيه', interest: 'المنتج / الخدمة المطلوبة',
  };
  const formLabelOf = (k) => (FORM_LABELS[k] ? `${FORM_LABELS[k]} (${k})` : k);
  // Admin schema-driven field editor (admin.js field()), same markup/order:
  // enum select, boolean check, number, string/textarea by maxLength,
  // object fieldset, array with move up/down/delete/add.
  function formSchemaField(schema, key, get, set, required) {
    schema = schema || {};
    const type = Array.isArray(schema.type)
      ? (schema.type.includes('string') ? 'string' : schema.type[0]) : schema.type;
    const hint = schema.description ? h('small', null, schema.description) : null;
    const title = formLabelOf(key) + (required ? ' *' : '');
    if (schema.enum) {
      const sel = h('select', { onchange: () => set(sel.value === '' ? undefined : sel.value) },
        h('option', { value: '' }, '—'), schema.enum.map(v => h('option', { value: v }, String(v))));
      sel.value = get() == null ? '' : String(get());
      return h('label', { class: 'f' }, h('span', null, title), sel, hint);
    }
    if (type === 'boolean') {
      const cb = h('input', { type: 'checkbox', checked: !!get(), onchange: () => set(cb.checked) });
      return h('label', { class: 'check' }, cb, h('span', null, title));
    }
    if (type === 'integer' || type === 'number') {
      const inp = h('input', { type: 'number', value: get() == null ? '' : get(),
        min: schema.minimum, max: schema.maximum,
        oninput: () => set(inp.value === '' ? undefined
          : (type === 'integer' ? parseInt(inp.value, 10) : Number(inp.value))) });
      return h('label', { class: 'f' }, h('span', null, title), inp, hint);
    }
    if (type === 'string' || (!type && !schema.properties && !schema.items)) {
      const ltr = ['link', 'https', 'media', 'email', 'phone', 'slug', 'date_time'].includes(schema.format);
      const long = (schema.maxLength || 0) > 160;
      const inp = long
        ? h('textarea', { maxlength: schema.maxLength,
            oninput: () => set(inp.value === '' ? undefined : inp.value) })
        : h('input', { type: 'text', class: ltr ? 'ltr' : null, maxlength: schema.maxLength,
            oninput: () => set(inp.value === '' ? undefined : inp.value) });
      inp.value = get() == null ? '' : String(get());
      return h('label', { class: 'f' }, h('span', null, title), inp,
        schema.maxLength
          ? h('small', null, `${schema.description ? schema.description + ' · ' : ''}حتى ${schema.maxLength} حرف`)
          : hint);
    }
    if (type === 'object' && schema.properties) {
      const req = new Set(schema.required || []);
      const obj = () => { const v = get(); return v && typeof v === 'object' ? v : {}; };
      const fs = h('fieldset', null, h('legend', null, title));
      if (schema.description) fs.appendChild(h('small', { class: 'muted' }, schema.description));
      for (const [k, sub] of Object.entries(schema.properties)) {
        fs.appendChild(formSchemaField(sub, k, () => obj()[k], (v) => {
          const o = { ...obj() };
          if (v === undefined || (typeof v === 'object' && v && !Array.isArray(v) && !Object.keys(v).length)) delete o[k];
          else o[k] = v;
          set(Object.keys(o).length ? o : undefined);
        }, req.has(k)));
      }
      return fs;
    }
    if (type === 'array') {
      const box = h('fieldset', null,
        h('legend', null, title + (schema.maxItems ? ` (حتى ${schema.maxItems})` : '')));
      const list = h('div');
      const arr = () => (Array.isArray(get()) ? get() : []);
      const move = (i, d) => { const a = arr().slice(); const j = i + d;
        if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; set(a); draw(); };
      const draw = () => {
        clear(list);
        arr().forEach((_, i) => {
          const tools = h('div', { class: 'row' }, h('strong', { class: 'small' }, `#${i + 1}`),
            h('span', { class: 'spacer' }),
            h('button', { type: 'button', class: 'btn sm', 'aria-label': 'تحريك لأعلى',
              onclick: () => move(i, -1) }, '↑'),
            h('button', { type: 'button', class: 'btn sm', 'aria-label': 'تحريك لأسفل',
              onclick: () => move(i, 1) }, '↓'),
            h('button', { type: 'button', class: 'btn sm danger',
              onclick: () => { const a = arr().slice(); a.splice(i, 1);
                set(a.length ? a : undefined); draw(); } }, 'حذف'));
          list.appendChild(h('div', { class: 'arr-item' }, tools,
            formSchemaField(schema.items, `${key}[${i + 1}]`, () => arr()[i],
              (v) => { const a = arr().slice(); a[i] = v; set(a); })));
        });
      };
      const itemType = schema.items
        && (Array.isArray(schema.items.type) ? schema.items.type[0] : schema.items.type);
      box.append(list, h('button', { type: 'button', class: 'btn sm', onclick: () => {
        if (schema.maxItems && arr().length >= schema.maxItems) return toast('وصلت للحد الأعلى', true);
        set([...arr(), itemType === 'object' ? {} : itemType === 'integer' || itemType === 'number' ? 0 : '']);
        draw();
      } }, icon('plus'), 'إضافة عنصر'));
      draw();
      return box;
    }
    const ta = h('textarea', { class: 'code' });
    ta.value = get() === undefined ? '' : JSON.stringify(get(), null, 2);
    const err = h('small', { class: 'muted' });
    ta.addEventListener('input', () => {
      if (!ta.value.trim()) { set(undefined); err.textContent = ''; return; }
      try { set(JSON.parse(ta.value)); err.textContent = ''; }
      catch (_) { err.textContent = 'JSON غير صالح'; }
    });
    return h('label', { class: 'f' }, h('span', null, title), ta, err, hint);
  }
  const FORM_LANG = { ar: 'العربية', en: 'English' };
  async function viewForms() {
    if (ctGate('forms')) return;
    dirtyCheck = null;
    const list = await api('GET', '/api/app/forms');
    const main = shell('النماذج', null, can('forms.write') ? [h('button',
      { class: 'btn primary', type: 'button', onclick: () => {
        const key = h('input', { type: 'text', class: 'ltr', required: true,
          pattern: '[a-z0-9]+(-[a-z0-9]+)*', placeholder: 'demo-request' });
        const name = h('input', { type: 'text', required: true });
        const lang = h('select', null, h('option', { value: 'ar' }, 'عربي'),
          h('option', { value: 'en' }, 'English'));
        dialog('نموذج جديد', [h('label', { class: 'f' }, h('span', null, 'المفتاح'), key,
            h('small', null, 'يظهر في رابط النموذج على صفحتك.')),
          h('label', { class: 'f' }, h('span', null, 'الاسم'), name),
          h('label', { class: 'f' }, h('span', null, 'اللغة'), lang)],
          async () => {
            const ar = lang.value === 'ar';
            const biz = tenantOf().name || '';
            const r = await api('POST', '/api/app/forms', { key: key.value,
              name: name.value, lang: lang.value, fields: [
                { key: 'name', type: 'text', label: ar ? 'الاسم' : 'Name', required: true, width: 'half' },
                { key: 'phone', type: 'phone', label: ar ? 'رقم الجوال' : 'Mobile number',
                  required: true, width: 'half', placeholder: '05XXXXXXXX' },
                { key: 'email', type: 'email', label: ar ? 'البريد الإلكتروني' : 'Email',
                  required: true, width: 'full' },
                { key: 'company', type: 'text', label: ar ? 'اسم المنشأة' : 'Business name', width: 'half' }],
              settings: { submit_label: ar ? 'أرسل الطلب' : 'Send the request',
                success_message: ar
                  ? `وصلنا طلبك. سيتواصل معك مختص من ${biz} خلال يوم عمل.`
                  : `We have your request. A specialist from ${biz} will contact you within one business day.`,
                interest: name.value } });
            location.hash = `#/forms/${r.key}`; return r;
          }, 'إنشاء');
      } }, icon('plus'), 'نموذج جديد')] : null);
    main.appendChild(h('p', { class: 'small muted' },
      'النموذج له صفحة على رابط منشأتك تشاركها مع عملائك. كل إرسال يُحفظ أولاً ثم يصلك طلباً وعميلاً محتملاً داخل منشأتك فقط.'));
    main.appendChild(h('table', { class: 'cards' },
      h('thead', null, h('tr', null,
        ['النموذج', 'المفتاح', 'اللغة', 'الحقول', 'الإرسالات', 'الحالة', 'آخر تعديل']
          .map(t => h('th', null, t)))),
      h('tbody', null, list.items.length ? list.items.map(f => h('tr', null,
        h('td', { 'data-label': 'النموذج' }, h('a', { href: `#/forms/${f.key}` }, f.name)),
        h('td', { class: 'mono', 'data-label': 'المفتاح' }, f.key),
        h('td', { 'data-label': 'اللغة' }, FORM_LANG[f.lang]),
        h('td', { 'data-label': 'الحقول' }, f.fields.length),
        h('td', { 'data-label': 'الإرسالات' }, f.submissions),
        h('td', { 'data-label': 'الحالة' }, badge(f.status)),
        h('td', { class: 'small', 'data-label': 'آخر تعديل' }, fmtDate(f.updated_at))))
        : h('tr', null, h('td', { colspan: 7, class: 'muted', 'data-label': 'النموذج' }, 'لا توجد نماذج بعد.')))));
  }
  // Visitor preview of the current editor state: same field types, options
  // order, width, help, conditional show_if and consent as the public page.
  function formPreview(state) {
    const box = h('div', { class: 'grid2' });
    const inputs = {};
    const valueOf = (f) => {
      const n = inputs[f.key];
      if (!n) return '';
      if (f.type === 'multi_select') return n.filter(x => x.checked).map(x => x.value);
      if (f.type === 'radio') { const on = n.find(x => x.checked); return on ? on.value : ''; }
      if (f.type === 'checkbox' || f.type === 'consent') return !!n.checked;
      return n.value;
    };
    const wraps = {};
    for (const f of state.fields || []) {
      const req = f.required ? h('b', { class: 'req', 'aria-hidden': 'true' }, ' *') : null;
      let control;
      if (f.type === 'textarea') {
        control = h('textarea', { placeholder: f.placeholder || null,
          maxlength: f.max_length || null });
        inputs[f.key] = control;
      } else if (f.type === 'select') {
        control = h('select', null, h('option', { value: '' }, '—'),
          (f.options || []).map(o => h('option', { value: o.value }, o.label)));
        inputs[f.key] = control;
      } else if (f.type === 'radio' || f.type === 'multi_select') {
        inputs[f.key] = (f.options || []).map(o =>
          h('input', { type: f.type === 'radio' ? 'radio' : 'checkbox',
            name: `preview-${f.key}`, value: o.value }));
        control = h('div', null, inputs[f.key].map((n, i) =>
          h('label', { class: 'check' }, n, h('span', null, f.options[i].label))));
      } else if (f.type === 'checkbox' || f.type === 'consent') {
        inputs[f.key] = h('input', { type: 'checkbox' });
        control = h('label', { class: 'check' }, inputs[f.key],
          h('span', null, f.type === 'consent' ? (f.consent_text || f.label) : f.label, req));
      } else {
        const type = { email: 'email', phone: 'tel', number: 'number' }[f.type] || 'text';
        control = h('input', { type, placeholder: f.placeholder || null,
          class: type === 'text' ? null : 'ltr',
          min: f.type === 'number' ? f.min : null,
          max: f.type === 'number' ? f.max : null,
          maxlength: f.max_length || null });
        inputs[f.key] = control;
      }
      const node = (f.type === 'checkbox' || f.type === 'consent')
        ? h('div', null, control, f.help ? h('small', { class: 'muted' }, f.help) : null)
        : h('label', { class: 'f' }, h('span', null, f.label, req), control,
            f.help ? h('small', null, f.help) : null);
      if (f.width !== 'half') node.style.gridColumn = '1 / -1';
      wraps[f.key] = node;
      box.appendChild(node);
    }
    const applyShowIf = () => {
      for (const f of state.fields || []) {
        if (!f.show_if || !wraps[f.key]) continue;
        const dep = (state.fields || []).find(x => x.key === f.show_if.field);
        wraps[f.key].style.display = dep
          && String(valueOf(dep) ?? '') === String(f.show_if.equals) ? '' : 'none';
      }
    };
    box.addEventListener('change', applyShowIf);
    box.addEventListener('input', applyShowIf);
    applyShowIf();
    return h('div', null, box,
      h('button', { class: 'btn primary', type: 'button',
        onclick: () => toast('هذه معاينة فقط؛ الإرسال الفعلي من رابط النموذج على صفحتك.') },
        (state.settings || {}).submit_label || 'إرسال'));
  }
  async function viewForm(key) {
    if (ctGate('forms')) return;
    const [f, meta] = await Promise.all([
      api('GET', `/api/app/forms/${encodeURIComponent(key)}`),
      api('GET', '/api/app/forms')]);
    const out = h('div');
    const state = { name: f.name, lang: f.lang, fields: clone(f.fields),
      settings: clone(f.settings || {}) };
    const initial = JSON.stringify(state);
    dirtyCheck = () => JSON.stringify(state) !== initial;
    const previewSlot = h('div');
    const drawPreview = () => clear(previewSlot).appendChild(formPreview(state));
    const save = async () => {
      clear(out);
      try {
        await api('PUT', `/api/app/forms/${encodeURIComponent(key)}`,
          { ...state, expected_version: f.version });
        toast('حُفظ النموذج (إصدار جديد)');
        dirtyCheck = null; viewForm(key);
      } catch (e) {
        if (e.code === 'version_conflict') {
          out.appendChild(h('div', { class: 'msg err', role: 'alert' },
            h('strong', null, 'تغيّر النموذج منذ فتحته (إصدار أحدث محفوظ).'),
            h('div', { class: 'small' },
              'لم يُحفظ تعديلك حتى لا يضيع عمل غيرك. حدّث الصفحة وراجع أحدث إصدار ثم أعد التعديل.'),
            h('button', { class: 'btn sm', type: 'button',
              onclick: () => { dirtyCheck = null; viewForm(key); } }, 'تحديث الصفحة')));
        } else out.appendChild(errBox(e));
      }
    };
    const main = shell(`النموذج: ${f.name}`, null, can('forms.write') ? [
      h('button', { class: 'btn primary', type: 'button', onclick: save }, 'حفظ'),
      f.status === 'active'
        ? h('button', { class: 'btn danger', type: 'button', onclick: async () => {
            if (confirm('أرشفة النموذج؟ سيختفي من صفحتك ولن يستقبل ردودًا جديدة.')
              && await act(() => api('POST',
                `/api/app/forms/${encodeURIComponent(key)}/archive`, {}), 'أُرشف', out)) {
              dirtyCheck = null; viewForm(key);
            } } }, 'أرشفة')
        : h('button', { class: 'btn', type: 'button', onclick: async () => {
            if (await act(() => api('POST',
              `/api/app/forms/${encodeURIComponent(key)}/activate`, {}), 'فُعّل النموذج', out)) {
              dirtyCheck = null; viewForm(key);
            } } }, 'تفعيل'),
      h('button', { class: 'btn', type: 'button', onclick: () => {
        drawPreview();
        previewSlot.scrollIntoView({ behavior: 'smooth' });
      } }, icon('eye'), 'معاينة')] : null);
    main.append(out, h('p', { class: 'small muted' },
      `المفتاح ${f.key} · الإصدار ${f.version} · `, badge(f.status),
      ' · حقول name و email و phone و company و message و interest تملأ بيانات العميل المحتمل مباشرة، وأي حقل آخر يُحفظ مع الإرسال.'));
    const name = h('input', { type: 'text', value: state.name,
      oninput: () => { state.name = name.value; } });
    const lang = h('select', { onchange: () => { state.lang = lang.value; } },
      h('option', { value: 'ar' }, 'عربي'), h('option', { value: 'en' }, 'English'));
    lang.value = state.lang;
    main.appendChild(h('div', { class: 'card' },
      h('label', { class: 'f' }, h('span', null, 'الاسم'), name),
      h('label', { class: 'f' }, h('span', null, 'اللغة'), lang)));
    main.appendChild(h('div', { class: 'card' }, h('h2', null, 'الحقول'),
      formSchemaField({ type: 'array', maxItems: 30, items: meta.field_schema },
        'fields', () => state.fields, (v) => { state.fields = v || []; })));
    main.appendChild(h('div', { class: 'card' }, h('h2', null, 'بعد الإرسال'),
      formSchemaField(meta.settings_schema, 'settings',
        () => state.settings, (v) => { state.settings = v || {}; })));
    // Tenant additions after the admin editor: preview + page link, replies.
    drawPreview();
    main.appendChild(h('div', { class: 'card' }, h('h2', null, 'المعاينة ورابط النموذج'),
      h('p', { class: 'small muted' },
        f.status === 'active'
          ? 'هكذا يرى الزائر نموذجك على صفحتك. شارك الرابط ليصلك كل رد طلبًا وعميلًا محتملاً عندك.'
          : 'النموذج مؤرشف: رابطه لا يستقبل ردودًا حتى تفعّله. المعاينة تحت لمراجعة شكله.'),
      copyRow(f.public_url),
      h('div', { class: 'row' },
        h('a', { class: 'btn sm', href: f.public_url, target: '_blank', rel: 'noopener' },
          icon('external-link'), 'فتح صفحة النموذج'),
        h('button', { class: 'btn sm', type: 'button', onclick: drawPreview },
          icon('refresh'), 'تحديث المعاينة من تعديلاتك')),
      previewSlot));
    const subsSlot = h('div', null, h('p', { class: 'small muted' }, 'جارٍ تحميل الردود…'));
    main.appendChild(h('div', { class: 'card' }, h('h2', null, 'الردود'), subsSlot));
    api('GET', `/api/app/forms/${encodeURIComponent(key)}/submissions`).then((d) => {
      const labelOfValue = (k, v) => {
        const fld = (f.fields || []).find(x => x.key === k);
        const one = (x) => {
          const o = fld && (fld.options || []).find(o2 => o2.value === x);
          return o ? o.label : x;
        };
        return Array.isArray(v) ? v.map(one).join('، ') : one(v);
      };
      clear(subsSlot).appendChild(d.items.length
        ? dataTable(['المرجع', 'البيانات', 'الحالة', 'الوقت', 'فتح'],
            d.items.map(s => h('tr', null,
              td('المرجع', h('span', { class: 'mono' }, s.ref_code || s.id),
                h('div', { class: 'small muted' }, `إصدار النموذج ${s.form_version}`)),
              td('البيانات', Object.entries(s.data || {}).map(([k, v]) => {
                const fld = (f.fields || []).find(x => x.key === k);
                return `${fld ? fld.label : k}: ${labelOfValue(k, v)}`;
              }).join(' · ').slice(0, 300) || '—'),
              td('الحالة', statusBadge(s.is_spam ? 'spam' : s.status)),
              td('الوقت', fmtDate(s.created_at)),
              td('فتح', h('div', { class: 'row' },
                h('a', { class: 'btn sm', href: `#/orders/${s.id}` }, 'الطلب'),
                s.lead_id ? h('a', { class: 'btn sm', href: `#/leads/${s.lead_id}` },
                  'العميل المحتمل') : null)))))
        : emptyCard('forms', 'لا ردود بعد',
            'ردود هذا النموذج تظهر هنا فور وصولها، وتصلك أيضًا في الطلبات والعملاء المحتملين.'));
      if (d.total > d.items.length) {
        subsSlot.appendChild(h('p', { class: 'small muted' },
          `يعرض أحدث ${num(d.items.length)} من ${num(d.total)} ردًا؛ الباقي في قسم الطلبات.`));
      }
    }).catch((e) => { clear(subsSlot).appendChild(errBox(e)); });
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
      'Webhooks لأنظمتك، وبكسلات إعلاناتك، ومدة الإسناد. ربط Buffer وقنواته من صفحة الذكاء الاصطناعي والربط.',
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
  // ---------- visit card on the request page (owner 6.50) ----------
  const dur = (s) => { if (s == null) return '—'; s = Math.round(s); if (s < 60) return `${s} ث`; const m = Math.floor(s / 60);
    if (m < 60) return `${m} د${s % 60 ? ` ${s % 60} ث` : ''}`; const hh = Math.floor(m / 60); return hh < 48 ? `${hh} س ${m % 60} د` : `${Math.floor(hh / 24)} يوم`; };
  const RDEV = { mobile: ['جوال', 'device-mobile'], tablet: ['جهاز لوحي', 'device-tablet'], desktop: ['كمبيوتر', 'device-desktop'] };
  const EVL = { page_view: 'فتح الصفحة', cta_click: 'ضغط زر', whatsapp_click: 'ضغط واتساب', scroll_depth: 'قرأ حتى', form_start: 'بدأ تعبئة النموذج', form_submit: 'أرسل النموذج' };
  function visitCard(r) {
    const v = r.visit || {}; const s = v.session || {}; const d = v.device || {};
    const hasCtx = (v.pages || []).length || v.visit || v.visitor;
    const card = h('div', { class: 'card rq-visit' }, h('h3', null, icon('route-2'), ' زيارة العميل ورحلته في الموقع'));
    const before = s.secs_before_submit != null ? s.secs_before_submit : v.visit ? v.visit.secs_before_submit : null;
    const pagesN = (v.pages || []).length || (v.events || []).filter(e => e.type === 'page_view').length;
    const tile = (ic, label, value, sub) => h('div', { class: 'rq-tile' }, h('span', { class: 'rq-tile-ic' }, icon(ic)), h('div', null, h('small', null, label), h('b', null, value), sub ? h('em', null, sub) : null));
    card.appendChild(h('div', { class: 'rq-tiles' },
      tile('hourglass', 'في الموقع قبل الإرسال', dur(before), s.active_secs ? `منها ${dur(s.active_secs)} قراءة فعلية` : null),
      tile('file-text', 'صفحات تصفحها', pagesN ? num(pagesN) : '—', 'في هذه الجلسة'),
      tile('repeat', 'عدد زياراته', v.visitor ? num(v.visitor.visits) : '—', v.visitor && v.visitor.visits > 1 ? 'زار الموقع من قبل' : v.visitor ? 'أول زيارة' : null),
      tile('calendar-event', 'أول زيارة', v.visitor ? fmtDate(v.visitor.first_seen_at).split('،')[0] : '—', v.visitor ? (v.visitor.days_since_first ? `قبل الطلب بـ ${v.visitor.days_since_first} يوم` : 'في نفس اليوم') : null)));
    const vi = v.visit || {}; const utm = vi.utm || {};
    const row = (k, val) => (val ? [h('dt', null, k), h('dd', null, val)] : null);
    const dv = RDEV[d.type] || ['غير معروف', 'device-desktop'];
    card.appendChild(h('div', { class: 'rq-visit-cols' },
      h('div', { class: 'rq-visit-box' }, h('h4', null, icon('flag-3'), ' من أين جاء'),
        h('div', { class: 'rq-channel ' + ((v.channel || {}).kind || 'direct') }, (v.channel || {}).label || 'غير معروف'),
        h('dl', { class: 'rq-kv' },
          row('صفحة الدخول', s.landing || vi.landing_path),
          row('أرسل الطلب من', v.submitted_on),
          row('الموقع المُحيل', s.referrer_host || vi.referrer_host),
          row('المصدر (utm_source)', utm.utm_source), row('الوسيلة (utm_medium)', utm.utm_medium), row('الحملة (utm_campaign)', utm.utm_campaign), row('المحتوى (utm_content)', utm.utm_content), row('الكلمة (utm_term)', utm.utm_term),
          row('رابط التتبع', vi.link ? `${vi.link.name} (${vi.link.code})` : null),
          row('معرّف إعلان', (vi.click_ids || []).join('، ')),
          row('بداية الجلسة', s.started_at ? fmtDate(s.started_at) : vi.started_at ? fmtDate(vi.started_at) : null))),
      h('div', { class: 'rq-visit-box' }, h('h4', null, icon(dv[1]), ' الجهاز'),
        h('div', { class: 'rq-dev' }, h('span', { class: 'rq-dev-ic' }, icon(dv[1])), h('div', null, h('b', null, dv[0]), h('div', { class: 'small' }, [d.os, d.browser].filter(Boolean).join(' · ') || '—'))),
        h('dl', { class: 'rq-kv' },
          row('داخل تطبيق', d.in_app),
          row('مقاس الشاشة', d.screen ? h('span', { class: 'ltr mono' }, d.screen) : null),
          row('نافذة المتصفح', d.viewport ? h('span', { class: 'ltr mono' }, d.viewport) : null),
          row('لغة المتصفح', v.lang ? h('span', { class: 'ltr' }, v.lang) : null),
          row('المنطقة الزمنية', v.tz ? h('span', { class: 'ltr' }, v.tz) : null)))));
    // the trail: session pages (time on each) or, for older requests, the tracked events
    const trail = h('ol', { class: 'rq-trail' });
    const max = Math.max(1, ...(v.pages || []).map(p => p.secs || 0));
    // newest first (owner 6.53): the page the request was sent from leads the list
    if ((v.pages || []).length) v.pages.map((p, i) => [p, i]).reverse().forEach(([p, i]) => { const last = i === v.pages.length - 1;
      trail.appendChild(h('li', { class: last ? 'on' : null },
        h('div', { class: 'rq-trail-h' }, h('b', null, p.title || p.path), last ? h('span', { class: 'badge rq-new' }, 'أرسل الطلب من هنا') : null, h('span', { class: 'spacer' }), h('span', { class: 'small muted' }, dur(p.secs))),
        h('div', { class: 'small muted ltr' }, p.path),
        h('progress', { class: 'rq-bar', max, value: p.secs || 0 }))); });
    else (v.events || []).slice().reverse().forEach(e => trail.appendChild(h('li', { class: e.type === 'form_submit' ? 'on' : null },
      h('div', { class: 'rq-trail-h' }, h('b', null, EVL[e.type] || e.type, e.type === 'scroll_depth' && e.depth ? ` ${e.depth}%` : '', e.label && e.type !== 'scroll_depth' ? `: ${e.label}` : ''), h('span', { class: 'spacer' }), h('span', { class: 'small muted' }, fmtDate(e.at))),
      e.path ? h('div', { class: 'small muted ltr' }, e.path) : null)));
    if (trail.childNodes.length) card.append(h('h4', { class: 'rq-trail-t' }, icon('hand-click'), ' الصفحات التي تصفحها (الأحدث أولاً)'), h('div', { class: 'rq-scroll' }, trail));
    if (!hasCtx) card.appendChild(h('p', { class: 'small muted' }, 'لا تتوفر بيانات تصفح لهذا الطلب: إما أنه وصل قبل تفعيل هذه الميزة، أو أن العميل رفض التتبع في المتصفح. بيانات الجهاز تظهر للطلبات الجديدة.'));
    return card;
  }
  // delivery story of an email we sent (owner 6.52), from Resend webhook events
  function deliveryChips(m) {
    const d = m.delivery || {}; const t = (v) => new Date(v).toLocaleString('ar-SA-u-nu-latn', { dateStyle: 'short', timeStyle: 'short' });
    const chips = [];
    if (d.bounced) chips.push(h('span', { class: 'dl bad', title: d.bounced.message || '' }, icon('mail-x'), ' ارتدّت', d.bounced.type ? ` (${d.bounced.type})` : ''));
    if (d.failed) chips.push(h('span', { class: 'dl bad', title: d.failed.reason || '' }, icon('mail-x'), ' فشل الإرسال'));
    if (d.suppressed_at) chips.push(h('span', { class: 'dl bad' }, icon('mail-x'), ' محظور لدى Resend'));
    if (d.complained_at) chips.push(h('span', { class: 'dl bad' }, icon('alert-triangle'), ' علّمها كمزعجة'));
    if (d.delayed_at && !d.delivered_at) chips.push(h('span', { class: 'dl warn' }, icon('clock'), ' تأخر التسليم'));
    if (d.scheduled_at && !d.sent_at && !d.delivered_at) chips.push(h('span', { class: 'dl' }, icon('calendar'), ' مجدولة لدى Resend'));
    if (!chips.length || d.delivered_at) {
      if (d.delivered_at) chips.push(h('span', { class: 'dl ok', title: t(d.delivered_at) }, icon('checks'), ' وصلت ', h('em', null, t(d.delivered_at))));
      else if (d.sent_at || m.status === 'sent') chips.push(h('span', { class: 'dl' }, icon('check'), ' أُرسلت'));
      if (d.opened_at) chips.push(h('span', { class: 'dl seen', title: t(d.opened_at) }, icon('eye'), ' فتحها ', h('em', null, t(d.opened_at)), d.opens > 1 ? ` · ${d.opens} مرات` : ''));
      (d.clicks || []).forEach(c => chips.push(h('span', { class: 'dl seen', title: c.link }, icon('external-link'), ' ضغط: ', h('bdi', { class: 'ltr' }, String(c.link || '').replace(/^https?:\/\//, '').slice(0, 40)))));
    }
    return h('div', { class: 'rq-dl' }, chips);
  }
  async function viewRequestDetail(id) {
    dirtyCheck = null;
    const r = await api('GET', `/api/app/requests/${id}`);
    const reload = () => viewRequestDetail(id);
    if (r.reply_unread_at) api('POST', `/api/app/requests/${id}/seen`).catch(() => {});
    const out = h('div');
    const c = r.customer;
    const main = shell(`طلب ${r.ref_code}`, null, [h('a', { class: 'btn', href: '#/orders' }, icon('arrow-right'), 'كل الطلبات')]);
    main.appendChild(out);
    if (r.deleted_at) main.appendChild(deletedBanner(r, `/api/app/requests/${id}/restore`, '#/orders?deleted=1'));
    // hero card: who, what, where from, when, status
    const hero = h('section', { class: 'rq-hero' },
      h('div', { class: 'rq-hero-top' },
        h('span', { class: 'rq-av lg' }, initials(c.name)),
        h('div', { class: 'rq-hero-id' }, h('div', { class: 'rq-hero-ref mono' }, r.ref_code), h('h2', null, c.name || 'عميل بدون اسم'),
          c.company ? h('div', { class: 'rq-hero-co' }, icon('building'), ' ', c.company) : null),
        h('span', { class: 'spacer' }), rsBadge(r.status)),
      h('div', { class: 'rq-hero-type' }, h('small', null, 'نوع الطلب'), h('b', null, r.type)),
      h('div', { class: 'rq-hero-meta' },
        h('div', null, h('small', null, 'من أين'), h('span', null, srcChip(r.source), ' ', r.source.path ? h('a', { href: rqSourceHref(r.source.path), target: '_blank', rel: 'noopener' }, r.source.title) : r.source.title),
          r.visit && r.visit.channel ? h('em', { class: 'rq-hero-ch' }, r.visit.channel.label) : null),
        h('div', null, h('small', null, 'النموذج'), h('span', null, r.form.name)),
        h('div', null, h('small', null, 'وقت الإرسال'), h('span', null, fmtDate(r.created_at), h('em', null, ' · ', ago(r.created_at)))),
        h('div', null, h('small', null, 'المسؤول'), h('span', null, r.assigned_email || 'بدون مسؤول'))),
      h('div', { class: 'rq-hero-contact' },
        c.phone ? h('a', { class: 'rq-pill', href: 'tel:' + c.phone }, icon('phone'), h('span', { class: 'ltr mono' }, c.phone)) : null,
        c.phone ? h('a', { class: 'rq-pill wa', href: 'https://wa.me/' + c.phone.replace(/[^\d]/g, ''), target: '_blank', rel: 'noopener' }, icon('brand-whatsapp'), 'واتساب') : null,
        c.email ? h('a', { class: 'rq-pill', href: 'mailto:' + c.email }, icon('mail'), h('span', { class: 'mono' }, c.email)) : null,
        r.lead && !r.lead.deleted ? h('a', { class: 'rq-pill', href: `#/leads/${r.lead.id}` }, icon('user-search'), 'العميل المحتمل ', h('span', { class: 'mono' }, r.lead.ref_code), ' · ', STATUS_AR[r.lead.status] || r.lead.status)
          : r.lead ? h('span', { class: 'rq-pill' }, icon('user-search'), 'العميل المحتمل ', h('span', { class: 'mono' }, r.lead.ref_code), ' (محذوف)') : null,
        r.linked_customer && !r.linked_customer.deleted ? h('a', { class: 'rq-pill', href: `#/customers/${r.linked_customer.id}` }, icon('user-check'), 'العميل: ', r.linked_customer.name || ('#' + r.linked_customer.id), ' · ', CUST_ST[r.linked_customer.status] || r.linked_customer.status)
          : r.linked_customer ? h('span', { class: 'rq-pill' }, icon('user-check'), 'عميل محذوف') : null),
      r.known_customer ? h('div', { class: 'rq-hero-note' }, icon('info-circle'), ' هذا الشخص تواصل معنا من قبل، فأضيف الطلب إلى سجل عميله المحتمل القائم ولم ينشأ سجل مكرر.') : null,
      followBadge(r) ? h('div', { class: 'rq-hero-note' }, followBadge(r)) : null);
    main.appendChild(hero);
    if (r.reply_unread_at) main.appendChild(h('div', { class: 'rq-alert in' }, icon('mail-opened'), h('b', null, `رد جديد من العميل ${ago(r.reply_unread_at)}.`), ' تجده في المراسلات أدناه، واكتب ردك من نفس المكان.'));
    const left = h('div', { class: 'rq-main' }); const right = h('aside', { class: 'rq-side' });
    main.appendChild(h('div', { class: 'rq-layout' }, left, right));
    const orbCard = orbitOrderCard(r, reload, out); if (orbCard) left.appendChild(orbCard);
    // the customer's message and answers
    if (r.message) left.appendChild(h('div', { class: 'card rq-msg' }, h('h3', null, icon('message-2'), ' رسالة العميل'), h('blockquote', { class: 'pre' }, r.message)));
    const ans = r.answers.filter(a => !['name', 'email', 'phone', 'company', 'message'].includes(a.key));
    if (ans.length) left.appendChild(h('div', { class: 'card' }, h('h3', null, icon('list-details'), ' تفاصيل الطلب'),
      h('dl', { class: 'rq-ans' }, ans.map(a => [h('dt', null, a.label), h('dd', { class: 'pre' }, a.value)]))));
    left.appendChild(visitCard(r));
    // the email conversation
    const conv = h('div', { class: 'card rq-conv' }, h('h3', null, icon('mail'), ' المراسلات مع العميل'));
    if (!r.messages.length) conv.appendChild(h('p', { class: 'small muted' }, 'لا توجد رسائل بعد. أي رسالة ترسلها من هنا تصل للعميل بالبريد وردّه يصلك على بريد تواصلك ويظهر هنا.'));
    const lastIn = r.messages.filter(m => m.direction === 'in').pop();
    const thread = h('div', { class: 'rq-scroll rq-thread' }); if (r.messages.length) conv.appendChild(thread);
    for (const m of r.messages) thread.appendChild(h('div', { class: 'rq-bubble ' + m.direction + (m.status === 'failed' ? ' failed' : '') + (r.reply_unread_at && m === lastIn ? ' fresh' : '') },
      h('div', { class: 'rq-bub-h' }, h('b', null, m.direction === 'in' ? (c.name || m.from) : (m.by || 'NX')), h('span', { class: 'muted small' }, fmtDate(m.at)),
        m.status === 'failed' ? h('span', { class: 'badge failed' }, 'لم تُرسل') : m.status === 'skipped' ? h('span', { class: 'badge failed' }, 'لم تُرسل: البريد غير مهيأ') : null),
      m.subject ? h('div', { class: 'small muted' }, m.subject) : null,
      h('div', { class: 'pre' }, m.body || ''), m.error ? h('div', { class: 'small text-danger' }, m.error) : null,
      m.direction === 'out' ? deliveryChips(m) : null));
    if (rqWrite()) {
      if (c.email) {
        const subj = h('input', { type: 'text', placeholder: 'الموضوع (اختياري)', value: '' });
        const body = h('textarea', { rows: 5, placeholder: `اكتب ردك على ${c.name || 'العميل'}...` });
        conv.appendChild(h('div', { class: 'rq-compose' }, h('div', { class: 'small muted' }, 'إلى: ', h('span', { class: 'mono' }, c.email), ' · رقم الطلب يضاف للموضوع تلقائياً'), r.mail_configured ? null : h('div', { class: 'msg info small' }, 'إرسال البريد غير مهيأ من إدارة المنصة بعد: ردك يُحفظ في المحادثة بحالة «متخطى» ولا يصل للعميل حتى يُهيأ الإرسال.'), subj, body,
          h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { class: 'btn primary', type: 'button', onclick: async (e) => {
            if (!body.value.trim()) { toast('اكتب نص الرسالة', true); return; }
            e.target.disabled = true;
            if (await act(() => api('POST', `/api/app/requests/${id}/email`, { subject: subj.value || undefined, body: body.value }), 'أُرسلت الرسالة', out)) reload(); else e.target.disabled = false;
          } }, icon('send'), 'إرسال للعميل'))));
      } else conv.appendChild(h('div', { class: 'msg info small' }, 'العميل لم يترك بريداً إلكترونياً. تواصل معه بالجوال أو واتساب.'));
    }
    left.appendChild(conv);
    requestAnimationFrame(() => { thread.scrollTop = thread.scrollHeight; });
    // timeline
    left.appendChild(h('div', { class: 'card' }, h('h3', null, icon('history'), ' سجل الطلب'),
      h('ol', { class: 'rq-tl rq-scroll' }, r.events.slice().reverse().map(ev => { const k = RQ_EV[ev.kind] || [ev.kind, 'point'];
        return h('li', { class: 'rq-ev rq-ev-' + ev.kind }, h('span', { class: 'rq-ev-ic' }, icon(k[1])),
          h('div', null, h('div', null, h('b', null, k[0]), ' ', h('span', { class: 'small muted' }, `${fmtDate(ev.at)} · ${ev.actor || 'system'}`)),
            ev.kind === 'status' && ev.data ? h('div', { class: 'small' }, `${RS[ev.data.from] || ev.data.from} ← ${RS[ev.data.to] || ev.data.to}`) : null,
            ev.kind === 'assign' ? h('div', { class: 'small' }, ev.data && ev.data.to ? 'أُسند لمستخدم' : 'أُزيل المسؤول') : null,
            ev.body ? h('div', { class: 'pre' + (ev.kind === 'note' ? ' rq-note' : '') }, ev.body) : null)); }))));
    // side: status, assignee, internal note, attribution, other requests
    if (rqWrite()) {
      const st = h('select', null, Object.entries(RS).map(([k, l]) => h('option', { value: k }, l))); st.value = r.status;
      const why = h('input', { type: 'text', placeholder: 'سبب التغيير (اختياري)' });
      right.appendChild(h('div', { class: 'card' }, h('h3', null, 'حالة الطلب'), st, why,
        h('button', { class: 'btn primary w-100', type: 'button', onclick: async () => { if (await act(() => api('PATCH', `/api/app/requests/${id}`, { status: st.value, note: why.value || undefined }), 'حُدّثت الحالة', out)) reload(); } }, 'حفظ الحالة')));
      const people = await rqAssignees();
      const asg = h('select', null, h('option', { value: '' }, 'بدون مسؤول'), people.map(u => h('option', { value: u.id }, u.name ? `${u.name} (${u.email})` : u.email)));
      asg.value = r.assigned_to || '';
      right.appendChild(h('div', { class: 'card' }, h('h3', null, 'المسؤول'), asg,
        h('button', { class: 'btn w-100', type: 'button', onclick: async () => { if (await act(() => api('PATCH', `/api/app/requests/${id}`, { assigned_to: asg.value ? Number(asg.value) : null }), 'حُدّث المسؤول', out)) reload(); } }, 'إسناد')));
      const note = h('textarea', { rows: 3, placeholder: 'ملاحظة داخلية لا يراها العميل' });
      right.appendChild(h('div', { class: 'card rq-notecard' }, h('h3', null, icon('lock'), ' ملاحظة داخلية'), note,
        h('button', { class: 'btn w-100', type: 'button', onclick: async () => { if (!note.value.trim()) return; if (await act(() => api('POST', `/api/app/requests/${id}/notes`, { body: note.value }), 'أُضيفت الملاحظة', out)) reload(); } }, 'إضافة ملاحظة')));
    }
    if (rqWrite() && !r.deleted_at) right.appendChild(followUpCard(r, `/api/app/requests/${id}`, reload, out));
    const utmRows = Object.entries(r.utm || {});
    right.appendChild(h('div', { class: 'card' }, h('h3', null, 'المصدر والحملة'),
      h('div', { class: 'small' }, srcChip(r.source), ' ', r.source.path ? h('a', { href: rqSourceHref(r.source.path), target: '_blank', rel: 'noopener' }, r.source.title) : r.source.title),
      r.source.path ? h('div', { class: 'small muted ltr' }, r.source.path) : null,
      utmRows.length ? h('dl', { class: 'rq-kv' }, utmRows.flatMap(([k, v]) => [h('dt', null, k), h('dd', { class: 'ltr' }, v)]))
        : h('div', { class: 'small muted' }, 'لا بيانات حملة (UTM) مع هذا الطلب.'),
      r.referrer_host ? h('div', { class: 'small muted' }, 'الموقع المحيل: ', h('span', { class: 'ltr' }, r.referrer_host)) : null));
    const at = r.attribution || {};
    right.appendChild(h('div', { class: 'card' }, h('h3', null, 'الإحالة والتتبع'),
      h('div', { class: 'small' }, 'المسوق: ', r.affiliate_name || 'بدون مسوق'),
      at.entered_code ? h('div', { class: 'small' }, 'كود أدخله العميل: ', h('span', { class: 'mono' }, at.entered_code), ' ', RQ.code[at.entered_code_result] ? badge(RQ.code[at.entered_code_result][1], RQ.code[at.entered_code_result][0]) : null) : null,
      h('div', { class: 'small muted' }, 'أول مصدر: ', h('span', { class: 'mono' }, touchText(at.first_touch))),
      h('div', { class: 'small muted' }, 'آخر مصدر: ', h('span', { class: 'mono' }, touchText(at.last_touch)))));
    if (r.other_requests.length || (r.person_requests || []).length) right.appendChild(h('div', { class: 'card' },
      h('h3', null, icon('info-circle'), ' طلبات أخرى لنفس الشخص'),
      h('p', { class: 'small muted' }, r.other_requests.length ? 'هذا الطلب ضمن سجل عميل محتمل له طلبات أخرى. راجعها قبل الرد حتى لا يتكرر التواصل.' : 'وجدنا طلبات بنفس البريد أو الجوال في سجلات أخرى. راجعها، وادمج السجلات من ملف العميل المحتمل إن كانت لشخص واحد.'),
      h('div', { class: 'rq-scroll sm' },
        r.other_requests.map(o => h('a', { class: 'rq-other', href: `#/orders/${o.id}` }, h('span', { class: 'mono' }, o.ref_code), rsBadge(o.status), h('small', { class: 'muted' }, `${o.form_name} · ${fmtDate(o.created_at)}`))),
        (r.person_requests || []).map(o => h('a', { class: 'rq-other', href: `#/orders/${o.id}` }, h('span', { class: 'mono' }, o.ref_code), rsBadge(o.status), h('small', { class: 'muted' }, `${o.form_name} · سجل ${o.lead_ref || ''} · ${fmtDate(o.created_at)}`))))));
    if (!r.deleted_at) { const dc = deleteCard('حذف هذا الطلب', ['يختفي الطلب من القوائم والإحصاءات ويمكن استعادته من المحذوفات.', 'إن كان هذا آخر طلب حي للعميل المحتمل أُرشف تلقائيًا واختفى من قائمة العملاء المحتملين وقمعهم، واستعادة الطلب تعيده. العميل المرتبط وذو المال أو الإحالة الحية لا يُخفى.', 'الحذف داخل المنصة فقط، ولا توجد نسخة خارجية تُحذف أو تُزامن.'], `/api/app/requests/${id}/delete`, '#/orders?deleted=1');
      if (dc) right.appendChild(dc); }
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
      api('GET', '/api/app/media?kind=image&tab=displayed&limit=200').then((md) => {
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

  // AI page in the admin order: الحالة | اتصالات MCP | المدونة والسوشال ميديا.
  // The super-admin-only tabs (مساعدك التقني، Claude API) and status rows
  // (storage, Claude API) are excluded; Buffer and the assistant live here.
  async function viewMcp() {
    await section('mcp', 'الذكاء الاصطناعي والربط', null, null, async (main) => {
      main.classList.add('ct-page');
      const tab = new URLSearchParams(location.hash.split('?')[1] || '').get('tab') || '';
      main.appendChild(ctTabs('#/mcp', [['', 'الحالة'], ['mcp', 'اتصالات MCP'], ['platforms', 'المدونة والسوشال ميديا']], tab));
      if (tab === 'platforms') {
        main.appendChild(h('p', { class: 'small muted' }, 'هذا تبويب المدونة والسوشال ميديا: اللوحة هي التي تنشر المقالات والمنشورات، لذلك تحتاج إلى مفتاح المدونة ومفتاح Buffer، وBuffer هنا أداة النشر في قنوات السوشال لا قسم مستقل. لكل مساعد مفتاح مدونة مستقل يظهر في الجدول، ومفتاح Buffer واحد للنشر. الصق المفتاح واحفظ ثم اضغط «اختبار».'));
        return ctConnections(main, ['blog', 'buffer']);
      }
      if (tab === 'mcp') {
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
        try { await ctConnections(main, ['claude']); }
        catch (e) { main.appendChild(errBox(e)); }
        return null;
      }
      // Status: one sentence that says if anything needs the person, then
      // every link with its own fix (admin viewAi, tenant data only).
      const [o, c, d, guides] = await Promise.all([
        api('GET', '/api/app/content/overview').catch(() => ({ streams: [], guides_waiting: [], channels: [] })),
        api('GET', '/api/app/content/connections').catch(() => ({})),
        api('GET', '/api/app/mcp').catch(() => ({ items: [] })),
        api('GET', '/api/app/content/guides').catch(() => ({ items: [] }))]);
      o.streams = o.streams || []; o.guides_waiting = o.guides_waiting || [];
      const tag = { ok: ['يعمل', 'ok'], warn: ['يحتاج انتباهك', 'warn'], todo: ['لم يُربط بعد', 'bad'], wait: ['بانتظار أول مرور', 'info'], off: ['اختياري', ''] };
      const tokens = (d.items || []).filter(t => !t.revoked_at);
      const reg = c.pass_registry || [];
      const pinned = reg.find(e => e.mode === 'pinned') || (o.worker && o.worker.connection_id
        ? { name: o.worker.name, client_type: o.worker.client_type, pass_times: o.worker.pass_times } : null);
      const lastUsed = tokens.map(t => t.last_used_at).filter(Boolean).sort().pop();
      const blogOk = !!(c.blog && c.blog.token && c.blog.token.set);
      const bufCh = (c.buffer && c.buffer.channels) || o.channels || [];
      const bufOk = !!(c.buffer && c.buffer.api_key && c.buffer.api_key.set && bufCh.length);
      const gItems = guides.items || [];
      const gLive = gItems.filter(g => g.version).length;
      const gWait = gItems.filter(g => g.draft).length || o.guides_waiting.length;
      const rows = [
        ['key', 'key', 'اتصالات MCP', tokens.length ? (lastUsed ? [`${num(tokens.length)} اتصال فعّال، آخر استخدام: `, ctWhen(lastUsed)] : 'أُنشئ اتصال ولم يُستخدم بعد. أضف رابطه في المساعد.') : 'بدون اتصال لا يصل أي مساعد إلى اللوحة.', 'mcp', 'إدارة الاتصالات', null, tokens.length ? 'ok' : 'todo'],
        ['worker', 'clock', 'مرور منفّذ العمل المجدول', pinned ? [`المنفّذ المثبّت: ${pinned.name}${pinned.pass_times && pinned.pass_times.length ? `، مواعيد مروره: ${pinned.pass_times.join('، ')} بتوقيت الرياض` : ''}.`] : (o.executors && o.executors.length ? 'لا يوجد منفّذ مثبّت: أول اتصال مؤهل يمر يستلم العمل المجدول.' : 'لا يوجد مساعد مؤهل لتنفيذ العمل المجدول بعد. أنشئ اتصالاً بصلاحية كتابة المحتوى من اتصالات MCP.'), 'mcp', 'المنفّذ والمرور', null, pinned ? 'ok' : (o.executors && o.executors.length ? 'wait' : 'todo')],
        ['blog', 'book', 'المدونة', blogOk ? 'تفحص اللوحة المقالات وتنشرها.' : 'أضف مفتاح المدونة الأساسي أو مفاتيح المساعدين.', 'platforms', 'الإعداد', 'blog', blogOk ? 'ok' : 'todo'],
        ['buffer', 'device-mobile', 'Buffer وقنوات السوشال', bufCh.length ? bufCh.map(ch => h('span', { class: 'ai-ch' }, ctChan(ch.service), ch.disconnected ? h('span', { class: 'ct-err' }, ' مفصولة في Buffer') : null)) : 'أضف مفتاح Buffer واختر القنوات.', 'platforms', 'الإعداد', 'buffer', bufOk ? 'ok' : 'todo'],
        ['guides', 'clipboard-list', 'التعليمات المعتمدة', gItems.length ? `${num(gLive)} من ${num(gItems.length)} معتمدة${gWait ? `، وتعديلات تنتظر اعتمادك: ${num(gWait)}` : ''}` : 'تُضاف التعليمات من تبويب التعليمات في المدونة والسوشال.', '#/blog?tab=guides', 'فتح التعليمات', null, gWait ? 'warn' : 'ok']];
      const need = rows.filter(r => ['todo', 'warn'].includes(r[7])).length;
      const wait = rows.some(r => r[7] === 'wait'); const bad = need || o.sync_error;
      const test = (x) => ctBtn('refresh', 'اختبار', async () => { const r = await act(() => api('POST', `/api/app/content/connections/${x}/test`)); if (r) toast(r.ok ? 'الاتصال يعمل' : r.error, !r.ok); });
      main.appendChild(h('section', { class: 'card ct-switch' + (bad ? '' : ' on') }, h('div', { class: 'ai-sum' }, h('span', { class: 'ai-sum-i ' + (bad ? 'warn' : 'ok') }, icon(bad ? 'alert-triangle' : 'circle-check')), h('div', null, h('h2', null, need ? `عناصر تحتاج انتباهك: ${num(need)}` : o.sync_error ? 'تعذر التحديث من إحدى المنصات' : 'كل شيء مضبوط'), h('p', { class: 'small muted' }, o.sync_error || (bad ? 'ابدأ من أول عنصر عليه تنبيه، وبجانبه زر الحل.' : wait ? 'بقي أن يُسجَّل أول مرور لمنفّذ العمل المجدول، ويظهر تلقائياً.' : 'لا يوجد شيء مطلوب منك الآن.'))))));
      main.appendChild(h('section', { class: 'card' }, h('div', { class: 'ct-list' }, rows.map(([k, ic, t, desc, to, label, tst, state]) => h('div', { class: 'ct-row ai-row' }, h('span', { class: 'ai-ic' }, icon(ic)), h('div', { class: 'ct-row-m' }, h('b', null, t), h('span', { class: 'small muted' }, desc)), ctTag(tag, state), h('div', { class: 'row ct-row-a' }, tst && state !== 'todo' ? test(tst) : null, to ? h('a', { class: 'btn sm' + (state === 'todo' ? ' primary' : ''), href: to.startsWith('#') ? to : `#/mcp?tab=${to}` }, label) : null))))));
      const name = { blog: ['كتابة المقالات', '#/blog?tab=settings'], blog_social: ['نشر المقالات في السوشال', '#/blog?tab=settings'], social: ['محتوى السوشال ميديا', '#/social?tab=settings'] };
      main.appendChild(h('section', { class: 'card' }, h('h2', null, 'الأقسام الآلية'), h('p', { class: 'small muted' }, 'تشغيلها ومواعيدها من إعدادات كل قسم. أي تعديل يُطبق من التشغيل القادم، ولا تحتاج تغيير شيء عند المساعد المنفّذ.'), h('div', { class: 'ct-list' }, o.streams.map(x => h('div', { class: 'ct-row' }, h('div', { class: 'ct-row-m' }, h('b', null, (name[x.key] || [x.key])[0])), h('span', { class: 'ct-tag ' + (x.enabled ? 'ok' : '') }, x.enabled ? 'يعمل' : 'متوقف'), h('div', { class: 'row ct-row-a' }, h('a', { class: 'btn sm', href: x.key === 'blog_social' ? '#/blog?tab=share' : (name[x.key] || [])[1] }, 'فتح')))))));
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
    ['الربط MCP', [['claude', 'الذكاء الاصطناعي والربط', 'sparkles', 'اتصالات MCP لأي مساعد، والمدونة والسوشال ميديا، وحالة كل ربط'],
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
    '/blog': viewContentBlog, '/content': viewContentBlog,
    '/calendar': viewCalendar, '/social': viewContentSocial, '/media': viewMedia,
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
    [/^\/leads\/(\d+)$/, viewLead],
    [/^\/emails\/new$/, viewEmailNew],
    [/^\/emails\/campaigns\/(\d+)$/, viewEmailCampaign],
    [/^\/emails\/([er]\d+)$/, viewEmail],
    [/^\/customers\/(\d+)$/, viewCustomer],
    [/^\/affiliates\/(\d+)$/, viewAffiliateDetail],
    [/^\/links\/(\d+)$/, viewLinkDetail],
    [/^\/campaigns\/(\d+)$/, viewCampaignDetail],
    [/^\/invoices\/(\d+)$/, viewInvoiceDetail],
    [/^\/payments\/(\d+)$/, viewPaymentDetail],
    [/^\/commissions\/(\d+)$/, viewCommissionDetail],
    [/^\/forms\/([a-z0-9-]+)$/, viewForm],
    [/^\/blog\/article\/([a-z0-9-]+)$/, viewArticle],
    [/^\/settings\/([a-z-]+)$/, viewSettings],
  ];
  let dirtyCheck = null; let lastHash = location.hash || '#/'; let lastPath = null;
  function confirmLeave() { return !dirtyCheck || !dirtyCheck() || window.confirm('لديك تعديلات غير محفوظة. المتابعة بدون حفظ؟'); }
  window.addEventListener('beforeunload', (e) => { if (dirtyCheck && dirtyCheck()) { e.preventDefault(); e.returnValue = ''; } });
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
    if (path !== lastPath) window.scrollTo(0, 0);
    lastPath = path; lastHash = location.hash || '#/';
    dirtyCheck = null;
    try {
      for (const [re, fn] of PARAM_ROUTES) {
        const m = re.exec(path);
        if (m) { await fn(m[1]); return; }
      }
      const view = ROUTES[path] || viewOverview;
      await view();
    } catch (e) {
      if (e.status === 401) { S.me = null; renderAuth('login'); return; }
      if (e.code === 'upgrade_required') {
        const m = modByKey(e.module);
        if (m) { lockedView(m); return; }
      }
      if (e.code === 'tenant_suspended' && !location.hash.startsWith('#/billing')) {
        location.hash = '#/billing'; return;
      }
      const main = shell('خطأ', null, null);
      main.appendChild(errBox(e));
      main.appendChild(h('button', { class: 'btn', type: 'button', onclick: () => route() },
        icon('refresh'), 'حاول مرة أخرى'));
    }
  }
  window.addEventListener('hashchange', () => {
    if (!confirmLeave()) { history.replaceState(null, '', lastHash); return; }
    route();
  });
  route();
})();
