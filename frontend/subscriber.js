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
    accepted: 'قُبلت', revoked: 'أُلغيت', owner: 'مالك', admin: 'مدير', staff: 'موظف',
    partially_refunded: 'مستردة جزئيًا', reversed: 'معكوسة', under_review: 'تحتاج مراجعة',
    payable: 'مستحقة الصرف', ready: 'جاهز', test: 'تجريبية', live: 'حقيقية',
    unverified: 'غير موثّقة', on_hold: 'موقوفة مؤقتًا' };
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
    { key: 'reputation', label: 'سمعة قوقل', icon: 'award', href: '#/reputation',
      desc: 'تقييمات قوقل وردود باعتمادك ومنشورات وملف منشأتك وتنبيهات وتقارير في مكان واحد.' },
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
      { href: '#/reputation', label: 'سمعة قوقل', icon: 'award', module: 'reputation' },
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
      { href: '#/landing-performance', label: 'أداء الصفحات', icon: 'chart-bar', group: 'التسويق', module: 'analytics' },
      ...settingsAllowed().map(([k, label, ic]) => ({ href: `#/settings/${k}`, label, icon: ic, group: 'الإعدادات' }))];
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
    [/^#\/(links|campaigns|analytics|landing-performance|verification|reputation)(\/|$)/, 'marketing', 'التسويق والعروض'],
    [/^#\/(affiliates|referrals|affiliate-program)(\/|$)/, 'partners', 'شركاء التسويق'],
    [/^#\/(invoices|payments|commissions|payouts|finance|billing|plan)(\/|$)/, 'finance', 'المالية'],
    [/^#\/(mcp|health|settings|audit|account|commands|design|domain|integrations|team)(\/|$)/, 'system', 'النظام والربط'],
    [/^#\/media(\/|$)/, 'media', 'مكتبة الصور والمقاطع'],
  ];
  const boldSection = (hash) => { for (const [re, key, label] of BOLD_SECTIONS) if (re.test(hash)) return { key, label }; return null; };
  const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  let sideScroll = 0;
  function baseShell(title, lead, actions, ...content) {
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
  // shell(): a normal page, or, while a settings section is open, that
  // section inside the settings frame (admin S.frame mechanism copied:
  // set-wrap/set-nav/set-body/set-head, header actions in set-head).
  let settingsFrameKey = null;
  function shell(title, lead, actions, ...content) {
    if (settingsFrameKey) {
      const items = settingsAllowed();
      const sec = items.find(x => x[0] === settingsFrameKey) || items[0];
      const main = baseShell('الإعدادات', null, null);
      const side = h('nav', { class: 'set-nav', 'aria-label': 'أقسام الإعدادات' });
      for (const [g, list] of SETTINGS) {
        const its = list.filter(x => items.includes(x)); if (!its.length) continue;
        side.appendChild(h('div', { class: 'set-h' }, g));
        for (const [k, l, ic, , d] of its) side.appendChild(h('a', { href: `#/settings/${k}`, class: 'set-a' + (k === sec[0] ? ' on' : ''), 'aria-current': k === sec[0] ? 'page' : null },
          h('span', { class: 'set-ic' }, icon(ic)), h('span', null, h('b', null, l), h('small', null, d))));
      }
      const acts = actions ? [].concat(actions).filter(Boolean) : [];
      const body = h('div', { class: 'set-body' }, h('div', { class: 'set-head' }, h('div', null, h('h2', null, sec[1]), h('p', null, sec[4])), acts.length ? h('div', { class: 'nx-row actions' }, acts) : null), content);
      main.appendChild(h('div', { class: 'set-wrap' }, side, body));
      document.title = `${sec[1]} · الإعدادات · NX Orbit`;
      return body;
    }
    return baseShell(title, lead, actions, ...content);
  }
  // Tables become cards on phones: each cell is labelled with its column
  // header (verbatim admin labelTables; without it tenant tables overflow
  // the 390px viewport instead of stacking like admin).
  function labelTables(root) {
    root.querySelectorAll('table').forEach(t => {
      const heads = [...t.querySelectorAll('thead th')].map(th => th.dataset.label || th.textContent.trim());
      if (!heads.length) { t.classList.add('plain'); return; }
      t.classList.add('cards');
      const tb = t.querySelector('tbody');
      if (tb && !tb.children.length && !t.dataset.empty) { t.dataset.empty = '1'; tb.appendChild(h('tr', { class: 'empty-row' }, h('td', { colspan: heads.length }, h('div', { class: 'empty' }, icon('database'), h('span', null, 'لا توجد بيانات بعد'))))); }
      t.querySelectorAll('tbody tr').forEach(tr => [...tr.children].forEach((td, i) => { if (heads[i] && !td.hasAttribute('data-label')) td.setAttribute('data-label', heads[i]); }));
    });
  }
  let labelTimer;
  new MutationObserver(() => { clearTimeout(labelTimer); labelTimer = setTimeout(() => labelTables($app), 30); }).observe($app, { childList: true, subtree: true });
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
  // Change summary + Decision Inbox: admin copies (changeSummary /
  // decisionInbox) on tenant endpoints. Groups are module-gated (locked
  // modules stay out, their pages show the upgrade lock), quick actions
  // are manager-only like the backend, a failed source is named.
  function changeSummary(o) {
    if (S.changeDismissed) return null;
    if (!S.changeSummary) {
      const email = (S.me && S.me.user && S.me.user.email) || '';
      const key = `nx-tenant-last-visit:${email}`;
      let prev = null;
      try { prev = Number(localStorage.getItem(key)) || null; } catch (_) { prev = null; }
      try { localStorage.setItem(key, String(Date.now())); } catch (_) { /* private mode */ }
      if (!prev || prev > Date.now()) { S.changeSummary = { none: true }; return null; }
      const activity = (o.recent_activity || []).filter(a => new Date(a.at).getTime() > prev);
      const pending = (o.leads ? o.leads.new || 0 : 0) + (o.affiliates ? o.affiliates.pending || 0 : 0)
        + (o.knowledge_pending || 0) + (o.finance && o.finance.payments ? o.finance.payments.pending || 0 : 0);
      S.changeSummary = { prev, activity: activity.length,
        assistant: activity.filter(a => a.channel === 'mcp' || a.channel === 'tenant-mcp').length, pending };
    }
    const s = S.changeSummary;
    if (s.none || (!s.activity && !s.pending)) return null;
    const parts = [];
    if (s.activity) parts.push(`${num(s.activity)}${s.activity >= 10 ? '+' : ''} نشاطًا مسجلاً${s.assistant ? `، منها ${num(s.assistant)} إجراء مساعد` : ''}`);
    if (s.pending) parts.push(`${num(s.pending)} عنصرًا ينتظر قرارك الآن`);
    const mgr = ['owner', 'admin'].includes((S.me && S.me.user && S.me.user.role) || '');
    const box = h('section', { class: 'nx-change', role: 'status' }, icon('history'),
      h('div', { class: 'nx-change-t' }, h('b', null, 'منذ آخر زيارة'), h('span', null,
        ` (${fmtDate(new Date(s.prev).toISOString())}): ${parts.join(' · ')}.`)),
      h('span', { class: 'spacer' }),
      mgr ? h('a', { class: 'btn sm', href: '#/audit' }, 'سجل التدقيق') : null,
      h('button', { class: 'nx-change-x', type: 'button', 'aria-label': 'إخفاء ملخص التغييرات', onclick: () => {
        S.changeDismissed = true;
        try { localStorage.setItem(`nx-tenant-last-visit:${(S.me && S.me.user && S.me.user.email) || ''}`, String(Date.now())); } catch (_) { /* ignore */ }
        box.remove();
      } }, icon('x')));
    return box;
  }
  async function decisionInbox() {
    const mgr = ['owner', 'admin'].includes((S.me && S.me.user && S.me.user.role) || '');
    const groups = [];
    const load = async (key, label, ic, href, on, fn) => {
      if (!on) return;
      try { groups.push({ key, label, ic, href, items: await fn() }); }
      catch (e) { groups.push({ key, label, ic, href, items: [], err: e }); }
    };
    const contentOn = ['blog', 'social', 'content-calendar'].some(k => moduleEnabled(k) !== false);
    const affiliateOn = moduleEnabled('affiliate') !== false;
    await Promise.all([
      load('guides', 'مقترحات التعليمات', 'clipboard-list', '#/blog?tab=guides', contentOn, async () =>
        ((await api('GET', '/api/app/content/guides')).items || []).filter(g => g.draft).map(g => ({
          title: g.title, sub: `مقترح من ${g.draft.by || 'المساعد'} · ${fmtDate(g.draft.at)}${g.draft.note ? ' · ' + g.draft.note : ''}`,
          href: String(g.key).startsWith('social') ? '#/social?tab=guides' : '#/blog?tab=guides',
          actions: mgr ? [
            { label: 'اعتماد ونشر', primary: true, run: () => confirm('اعتماد هذا النص؟ يُطبق من التشغيل القادم.')
              && act(() => api('POST', `/api/app/content/guides/${g.key}/decide`, { accept: true, expected_sha256: g.draft.sha256 }), 'اعتُمد الإصدار الجديد') },
            { label: 'رفض', danger: true, run: () => confirm('رفض المقترح؟')
              && act(() => api('POST', `/api/app/content/guides/${g.key}/decide`, { accept: false }), 'رُفض المقترح') },
          ] : [],
        }))),
      load('marketers', 'مسوقون بانتظار القرار', 'users-group', '#/affiliates?status=pending_approval', affiliateOn, async () => {
        const [a, b] = await Promise.all([api('GET', '/api/app/affiliates?status=pending_approval'),
          api('GET', '/api/app/affiliates?status=pending_verification')]);
        return [...(a.items || []), ...(b.items || [])].map(m => ({
          title: m.display_name, sub: `${STATUS_AR[m.status] || m.status} · ${m.email || ''} · سجّل ${fmtDate(m.created_at)}`,
          href: `#/affiliates/${m.id}`,
          actions: mgr ? [
            m.status === 'pending_verification'
              ? { label: 'اعتبار البريد مؤكدًا', primary: true, run: () => confirm(`اعتبار بريد «${m.display_name}» مؤكدًا؟ ينتقل لانتظار الموافقة.`)
                  && act(() => api('POST', `/api/app/affiliates/${m.id}/status`, { status: 'pending_approval' }), 'صار بانتظار الموافقة') }
              : { label: 'موافقة وتفعيل', primary: true, run: () => confirm(`موافقة وتفعيل «${m.display_name}»؟ يُنشأ كوده ويصله بريد التفعيل.`)
                  && act(() => api('POST', `/api/app/affiliates/${m.id}/status`, { status: 'active' }), 'فُعّل المسوق') },
            { label: 'رفض', danger: true, run: () => { const reason = prompt('سبب الرفض (يُسجّل ويُرسل للمسوق):');
                return reason && act(() => api('POST', `/api/app/affiliates/${m.id}/status`, { status: 'rejected', reason }), 'رُفض الطلب'); } },
          ] : [],
        }));
      }),
      load('withdrawals', 'طلبات سحب بانتظار المراجعة', 'cash', '#/payouts?status=pending', affiliateOn, async () =>
        ((await api('GET', '/api/app/finance/withdrawals?status=pending')).items || []).map(w => ({
          title: `${w.affiliate_name || 'مسوق'} · ${w.ref || '#' + w.id}`,
          sub: `${fmtDate(w.created_at || w.requested_at)} · ${num(w.commissions_count || 0)} عمولة`,
          amount: moneyEl(w.amount, w.currency), href: '#/payouts?status=pending',
          actions: mgr ? [
            { label: 'اعتماد', primary: true, run: () => confirm('اعتماد طلب السحب؟ التحويل البنكي خطوة منفصلة بعد الاعتماد.')
              && act(() => api('POST', `/api/app/finance/withdrawals/${w.id}/approve`, {}), 'اعتُمد طلب السحب') },
            { label: 'رفض', danger: true, run: () => { const reason = prompt('سبب الرفض (يصل إلى المسوق):');
                return reason && act(() => api('POST', `/api/app/finance/withdrawals/${w.id}/reject`, { reason }), 'رُفض طلب السحب'); } },
          ] : [],
        }))),
      load('referrals', 'إحالات قيد المراجعة', 'arrows-split-2', '#/referrals?status=under_review', affiliateOn, async () =>
        ((await api('GET', '/api/app/referrals?status=under_review')).items || []).map(r => ({
          title: `R-${String(r.id).padStart(5, '0')} · ${r.affiliate_name}`,
          sub: `${r.lead_ref || ''}${r.interest ? ' · ' + r.interest : ''} · ${fmtDate(r.created_at)}`,
          href: '#/referrals?status=under_review',
          actions: mgr ? [{ label: 'مراجعة', primary: true, run: () => { reviewDialog(r); return null; } }] : [],
        }))),
    ]);
    if (!groups.length) return null;
    const order = ['guides', 'marketers', 'withdrawals', 'referrals'];
    groups.sort((x, y) => order.indexOf(x.key) - order.indexOf(y.key));
    const total = groups.reduce((n, g) => n + g.items.length, 0);
    const sectionEl = h('section', { class: 'card raw nx-inbox', id: 'nx-decision-inbox' });
    let filter = '';
    const paint = () => {
      const shown = groups.filter(g => !filter || g.key === filter);
      sectionEl.replaceChildren(
        h('div', { class: 'card-header' }, icon('inbox'), h('h3', { class: 'card-title' }, 'صندوق القرارات'),
          total ? h('span', { class: 'nx-inbox-n' }, num(total)) : null,
          h('span', { class: 'spacer' }), h('span', { class: 'small text-secondary' }, 'كل ما ينتظر قرارك في مكان واحد')),
        h('div', { class: 'card-body' },
          filterChips([{ label: 'الكل', active: !filter, count: total, onClick: () => { filter = ''; paint(); } },
            ...groups.map(g => ({ label: g.label, icon: g.ic, active: filter === g.key, count: g.items.length,
              onClick: () => { filter = filter === g.key ? '' : g.key; paint(); } }))], 'تصفية صندوق القرارات'),
          !total && !groups.some(g => g.err)
            ? emptyState('circle-check', 'لا قرارات تنتظر', 'مقترحات التعليمات والمسوقون وطلبات السحب والإحالات قيد المراجعة ستظهر هنا متى وُجدت.')
            : shown.map(g => h('div', { class: 'nx-inbox-g' },
                h('div', { class: 'nx-inbox-gh' }, icon(g.ic), h('b', null, g.label),
                  h('span', { class: 'small muted' }, num(g.items.length)), h('span', { class: 'spacer' }),
                  h('a', { class: 'btn sm', href: g.href }, 'فتح الصفحة', icon('chevron-left'))),
                g.err ? h('p', { class: 'small muted' }, `تعذر تحميل هذه المجموعة الآن (${g.err.message}). افتح صفحتها للمراجعة.`)
                  : !g.items.length ? h('p', { class: 'small muted nx-inbox-none' }, 'لا شيء هنا الآن.')
                  : g.items.slice(0, 5).map(it => h('div', { class: 'nx-inbox-r' },
                      h('div', { class: 'nx-inbox-m' }, h('a', { href: it.href }, h('b', null, it.title)),
                        h('div', { class: 'small muted' }, it.sub)),
                      it.amount ? h('b', { class: 'nx-inbox-amt' }, it.amount) : null,
                      h('div', { class: 'row nx-inbox-a' }, it.actions.map(a =>
                        h('button', { class: 'btn sm' + (a.primary ? ' primary' : a.danger ? ' danger' : ''), type: 'button',
                          onclick: async () => { const r = await a.run(); if (r) { const fresh = await decisionInbox(); if (fresh) sectionEl.replaceWith(fresh); } } }, a.label))))),
                g.items.length > 5 ? h('a', { class: 'small', href: g.href }, `و${num(g.items.length - 5)} أخرى في صفحتها…`) : null))));
    };
    paint();
    return sectionEl;
  }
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
    if (o.knowledge_pending) main.appendChild(h('a', { class: 'attn-bar', href: '#/settings/knowledge?status=needs_confirmation' }, icon('alert-triangle'), h('span', null, h('b', null, `${num(o.knowledge_pending)} عنصر في قاعدة المعرفة بانتظار الاعتماد. `),
      'الأرقام والشهادات والأسعار لا تظهر في أي صفحة قبل اعتمادها.'), h('span', { class: 'spacer' }), h('span', { class: 'btn sm' }, 'راجعها')));
    // Next-publishing tiles: the admin overview cdFlows, tenant data only.
    const nx = ['blog', 'social', 'content-calendar'].some(k => moduleEnabled(k) !== false)
      ? await cdNext().catch(() => null) : null;
    if (nx) main.appendChild(cdFlows(nx, ['blog', 'blog_social', 'social']));
    const change = changeSummary(o); if (change) main.appendChild(change);
    const allZero = (!o.traffic || !o.traffic.visits) && (!o.leads || !o.leads.month) &&
      (!o.orbit || (!o.orbit.orders_30d && !o.orbit.inquiries_30d && !o.orbit.bookings_upcoming));
    if (allZero) main.appendChild(h('div', { class: 'attn-bar' }, icon('info-circle'),
      h('span', null, h('b', null, 'لا بيانات بعد. '),
        'هذه الأرقام حقيقية وتُحسب من زيارات صفحتك وطلباتها واستفساراتها وحجوزاتها. ستظهر الأرقام مع أول زوار وطلبات فعليين — المحتوى التجريبي لا يُحتسب مبيعات.')));
    main.appendChild(h('div', { class: 'kpi-grid' }, cards));
    const inboxSlot = h('div'); main.appendChild(inboxSlot);
    decisionInbox().then(x => { if (x && inboxSlot.parentNode) inboxSlot.replaceWith(x); }).catch(() => {});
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
          h('small', null, STATUS_AR[l.source] || l.source || '', ' · ', fmtDate(l.created_at))),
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
    if (o.recent_activity) {
      const mgr = ['owner', 'admin'].includes((S.me && S.me.user && S.me.user.role) || '');
      main.appendChild(h('div', { class: 'hide-m' }, h('div', { class: 'card raw' },
        h('div', { class: 'card-header' }, h('h3', { class: 'card-title' }, 'آخر النشاطات'),
          h('span', { class: 'spacer' }), mgr ? h('a', { class: 'btn sm', href: '#/audit' }, 'عرض الكل', icon('chevron-left')) : null),
        auditTable(o.recent_activity.slice(0, 8)))));
    }
  }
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
      o.invoice_ref ? [h('dt', null, 'الفاتورة'), h('dd', null, h('a', { class: 'mono', href: `#/invoices/o${r.id}` }, o.invoice_ref))] : null));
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
    // Admin orders CSV exports every lead, unfiltered (its button points at
    // leads/export.csv with no query); the tenant button matches exactly.
    const main = shell('الطلبات', null, [h('a', { class: 'btn', href: '/api/app/leads/export.csv', download: '' }, 'تصدير CSV')]);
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
  // Catalogue + bookings: near-verbatim copies of the admin pages
  // (viewOrbitProducts / viewOrbitPhysical / viewOrbitPlans /
  // viewOrbitBooking — same inline form, field order, table columns,
  // chips and workflow). Only the API base (/api/app/...), the shell
  // arity, the plan gate (locked module + upgrade) and storefront links
  // (the tenant's own page instead of the platform store) differ.
  // Booking completion (097): branches, card hold, deposit, policy
  // auto-refund and WhatsApp reminders — same tabs/buttons as admin.
  const storeHref = (path) => pageUrl().replace(/\/$/, '') + (path || '');
  async function viewOrbitProducts() {
    if (ctGate('services')) return;
    const d = await api('GET', '/api/app/products');
    const main = shell('الخدمات الرقمية', null, [h('a', { class: 'btn', href: storeHref('/'), target: '_blank', rel: 'noopener' }, icon('external-link'), 'عرض المتجر')]);
    const out = h('div'); main.appendChild(out);
    main.appendChild(h('p', { class: 'small muted' }, 'كتالوج متجرك. الخدمة المنشورة بسعر تظهر في واجهة صفحتك للطلب والدفع، والمسودة لا تظهر للزوار. تعديل السعر لا يغير طلبات سابقة: كل طلب يحفظ لقطة اسمه وسعره وقت الشراء.'));
    const f = {
      slug: h('input', { type: 'text', class: 'ltr', placeholder: 'service-slug' }),
      name_ar: h('input', { type: 'text', placeholder: 'اسم الخدمة بالعربية' }),
      name_en: h('input', { type: 'text', class: 'ltr', placeholder: 'Service name (English)' }),
      summary_ar: h('input', { type: 'text', placeholder: 'وصف مختصر يظهر في بطاقة الخدمة' }),
      summary_en: h('input', { type: 'text', class: 'ltr', placeholder: 'Short summary (English)' }),
      description_ar: h('textarea', { rows: 4, placeholder: 'وصف كامل: ماذا يشمل، ماذا يستلم العميل' }),
      description_en: h('textarea', { rows: 3, class: 'ltr', placeholder: 'Full description (English)' }),
      requirements_ar: h('input', { type: 'text', placeholder: 'ما تطلبه من العميل عند الطلب (اختياري)' }),
      price: h('input', { type: 'number', min: 0, step: '0.01', placeholder: 'السعر بالريال' }),
      vat: h('select', null, h('option', { value: '1' }, 'السعر شامل الضريبة'), h('option', { value: '0' }, 'السعر قبل الضريبة')),
      delivery: h('input', { type: 'number', min: 1, placeholder: 'مدة التسليم بالأيام (اختياري)' }),
      status: h('select', null, [['draft', 'مسودة — لا تظهر للزوار'], ['published', 'منشورة — تظهر للطلب والدفع'], ['archived', 'مؤرشفة']].map(([k, l]) => h('option', { value: k }, l))),
      kind: h('select', null, [['service', 'خدمة'], ['digital', 'منتج رقمي']].map(([k, l]) => h('option', { value: k }, l))),
      addons: h('textarea', { rows: 3, placeholder: 'إضافات اختيارية، كل سطر: الاسم | السعر' }),
    };
    const fld2 = (label, el) => h('label', { class: 'f' }, h('span', null, label), el);
    const form = h('div', { class: 'card' }, h('h3', null, icon('shopping-cart'), ' إضافة خدمة أو تعديلها'),
      h('div', { class: 'grid2' }, fld2('الرابط (slug)', f.slug), fld2('الحالة', f.status), fld2('النوع', f.kind),
        fld2('الاسم بالعربية', f.name_ar), fld2('الاسم بالإنجليزية', f.name_en),
        fld2('السعر بالريال', f.price), fld2('الضريبة', f.vat),
        fld2('وصف مختصر عربي', f.summary_ar), fld2('وصف مختصر إنجليزي', f.summary_en),
        fld2('مدة التسليم بالأيام', f.delivery), fld2('متطلبات من العميل', f.requirements_ar)),
      fld2('الوصف الكامل عربي', f.description_ar), fld2('الوصف الكامل إنجليزي', f.description_en),
      fld2('الإضافات الاختيارية', f.addons),
      h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        const addons = f.addons.value.split('\n').map(x => x.trim()).filter(Boolean).map(line => {
          const [name, price] = line.split('|').map(x => (x || '').trim());
          return { name_ar: name, price_amount: Number(price) || 0 };
        });
        const body = { slug: f.slug.value.trim(), name_ar: f.name_ar.value.trim(), name_en: f.name_en.value.trim(),
          summary_ar: f.summary_ar.value.trim(), summary_en: f.summary_en.value.trim(),
          description_ar: f.description_ar.value.trim(), description_en: f.description_en.value.trim(),
          requirements_ar: f.requirements_ar.value.trim(), price_amount: Number(f.price.value) || 0,
          vat_included: f.vat.value === '1', delivery_days: f.delivery.value ? Number(f.delivery.value) : null,
          status: f.status.value, kind: f.kind.value, addons };
        if (await act(() => api('PUT', '/api/app/products', body), 'حُفظت الخدمة', out)) route();
      } }, 'حفظ الخدمة'));
    main.appendChild(form);
    const fill = (p) => { f.slug.value = p.slug; f.name_ar.value = p.name_ar || ''; f.name_en.value = p.name_en || '';
      f.summary_ar.value = p.summary_ar || ''; f.summary_en.value = p.summary_en || '';
      f.description_ar.value = p.description_ar || ''; f.description_en.value = p.description_en || '';
      f.requirements_ar.value = p.requirements_ar || ''; f.price.value = p.price_amount;
      f.vat.value = p.vat_included ? '1' : '0'; f.delivery.value = p.delivery_days || ''; f.status.value = p.status;
      f.kind.value = p.kind === 'digital' ? 'digital' : 'service';
      f.addons.value = (p.addons || []).map(a => `${a.name_ar} | ${a.price_amount}`).join('\n');
      form.scrollIntoView({ behavior: 'smooth' }); };
    const digitalItems = (d.items || []).filter(p => p.kind !== 'physical');
    if (!digitalItems.length) main.appendChild(h('div', { class: 'card' },
      emptyState('shopping-cart', 'الكتالوج فارغ', 'أضف أول خدمة رقمية من النموذج أعلاه. حتى تنشر خدمة بسعر، تعرض صفحتك حالة فراغ أنيقة ونموذج استفسار فقط.')));
    else main.appendChild(h('div', { class: 'table-wrap' }, h('table', { class: 'cards' },
      h('thead', null, h('tr', null, ['الخدمة', 'السعر', 'الحالة', 'الإضافات', ''].map(t => h('th', null, t)))),
      h('tbody', null, digitalItems.map(p => h('tr', null,
        h('td', { 'data-label': 'الخدمة' }, h('b', null, p.name_ar),
          h('span', { class: 'badge' }, p.kind === 'digital' ? 'منتج رقمي' : 'خدمة'),
          h('div', { class: 'small muted mono ltr' }, p.slug)),
        h('td', { 'data-label': 'السعر' }, orbSar(p.price_amount), h('div', { class: 'small muted' }, p.vat_included ? 'شامل الضريبة' : 'قبل الضريبة')),
        h('td', { 'data-label': 'الحالة' }, h('span', { class: 'badge' }, { draft: 'مسودة', published: 'منشورة', archived: 'مؤرشفة' }[p.status] || p.status)),
        h('td', { 'data-label': 'الإضافات' }, num((p.addons || []).length)),
        h('td', null, h('button', { class: 'btn sm', type: 'button', onclick: () => fill(p) }, 'تعديل'),
          p.status === 'published' ? h('a', { class: 'btn sm', href: storeHref(`/services/${p.slug}`), target: '_blank', rel: 'noopener' }, 'عرض') : null)))))));
  }
  async function viewOrbitPhysical() {
    if (ctGate('physical')) return;
    const [d, store] = await Promise.all([api('GET', '/api/app/products'),
      api('GET', '/api/app/settings/storefront').then(r => (r && (r.store || r.settings)) || {}).catch(() => ({ shipping_flat: 0 }))]);
    const main = shell('المنتجات', null, [h('a', { class: 'btn', href: storeHref('/products'), target: '_blank', rel: 'noopener' }, icon('external-link'), 'عرض المنتجات')]);
    const out = h('div'); main.appendChild(out);
    main.appendChild(h('p', { class: 'small muted' },
      `منتجات ملموسة تُشحن لعنوان العميل. رسوم الشحن: لكل منتج رسمه الخاص، وإن تركته فارغًا تُستخدم رسوم متجرك الموحدة (${orbSar(store.shipping_flat || 0)} — من إعدادات الواجهة). المخزون يُخصم عند تأكيد الدفع أو بدء التجهيز، لا عند طلب غير مدفوع.`));
    const f = {
      slug: h('input', { type: 'text', class: 'ltr', placeholder: 'product-slug' }),
      name_ar: h('input', { type: 'text', placeholder: 'اسم المنتج بالعربية' }),
      name_en: h('input', { type: 'text', class: 'ltr', placeholder: 'Product name (English)' }),
      summary_ar: h('input', { type: 'text', placeholder: 'وصف مختصر لبطاقة المنتج' }),
      summary_en: h('input', { type: 'text', class: 'ltr', placeholder: 'Short summary (English)' }),
      description_ar: h('textarea', { rows: 4, placeholder: 'وصف كامل للمنتج' }),
      description_en: h('textarea', { rows: 3, class: 'ltr', placeholder: 'Full description (English)' }),
      price: h('input', { type: 'number', min: 0, step: '0.01', placeholder: 'السعر بالريال' }),
      vat: h('select', null, h('option', { value: '1' }, 'السعر شامل الضريبة'), h('option', { value: '0' }, 'السعر قبل الضريبة')),
      stock: h('input', { type: 'number', min: 0, step: 1, placeholder: 'الكمية المتوفرة' }),
      weight: h('input', { type: 'number', min: 0, step: 1, placeholder: 'الوزن بالجرام (اختياري)' }),
      shipping: h('input', { type: 'number', min: 0, step: '0.01', placeholder: 'رسوم شحن هذا المنتج (فارغ = الموحدة)' }),
      status: h('select', null, [['draft', 'مسودة — لا تظهر للزوار'], ['published', 'منشور — يظهر للطلب والدفع'], ['archived', 'مؤرشف']].map(([k, l]) => h('option', { value: k }, l))),
      addons: h('textarea', { rows: 2, placeholder: 'إضافات اختيارية، كل سطر: الاسم | السعر' }),
    };
    const fld2 = (label, el) => h('label', { class: 'f' }, h('span', null, label), el);
    const form = h('div', { class: 'card' }, h('h3', null, icon('package'), ' إضافة منتج أو تعديله'),
      h('div', { class: 'grid2' }, fld2('الرابط (slug)', f.slug), fld2('الحالة', f.status),
        fld2('الاسم بالعربية', f.name_ar), fld2('الاسم بالإنجليزية', f.name_en),
        fld2('السعر بالريال', f.price), fld2('الضريبة', f.vat),
        fld2('المخزون', f.stock), fld2('الوزن بالجرام', f.weight),
        fld2('رسوم الشحن', f.shipping), fld2('وصف مختصر عربي', f.summary_ar),
        fld2('وصف مختصر إنجليزي', f.summary_en)),
      fld2('الوصف الكامل عربي', f.description_ar), fld2('الوصف الكامل إنجليزي', f.description_en),
      fld2('الإضافات الاختيارية', f.addons),
      h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        const addons = f.addons.value.split('\n').map(x => x.trim()).filter(Boolean).map(line => {
          const [name, price] = line.split('|').map(x => (x || '').trim());
          return { name_ar: name, price_amount: Number(price) || 0 };
        });
        const body = { slug: f.slug.value.trim(), name_ar: f.name_ar.value.trim(), name_en: f.name_en.value.trim(),
          summary_ar: f.summary_ar.value.trim(), summary_en: f.summary_en.value.trim(),
          description_ar: f.description_ar.value.trim(), description_en: f.description_en.value.trim(),
          price_amount: Number(f.price.value) || 0, vat_included: f.vat.value === '1',
          kind: 'physical', stock_qty: Number(f.stock.value) || 0,
          weight_grams: f.weight.value ? Number(f.weight.value) : null,
          shipping_fee: f.shipping.value === '' ? null : Number(f.shipping.value),
          status: f.status.value, addons };
        if (await act(() => api('PUT', '/api/app/products', body), 'حُفظ المنتج', out)) route();
      } }, 'حفظ المنتج'));
    main.appendChild(form);
    const fill = (pr) => { f.slug.value = pr.slug; f.name_ar.value = pr.name_ar || ''; f.name_en.value = pr.name_en || '';
      f.summary_ar.value = pr.summary_ar || ''; f.summary_en.value = pr.summary_en || '';
      f.description_ar.value = pr.description_ar || ''; f.description_en.value = pr.description_en || '';
      f.price.value = pr.price_amount; f.vat.value = pr.vat_included ? '1' : '0';
      f.stock.value = pr.stock_qty ?? ''; f.weight.value = pr.weight_grams ?? '';
      f.shipping.value = pr.shipping_fee ?? ''; f.status.value = pr.status;
      f.addons.value = (pr.addons || []).map(a => `${a.name_ar} | ${a.price_amount}`).join('\n');
      form.scrollIntoView({ behavior: 'smooth' }); };
    const items = (d.items || []).filter(x => x.kind === 'physical');
    if (!items.length) main.appendChild(h('div', { class: 'card' },
      emptyState('package', 'لا منتجات ملموسة بعد', 'أضف أول منتج من النموذج أعلاه؛ يظهر في صفحة المنتجات مع مخزونه ورسوم شحنه.')));
    else main.appendChild(h('div', { class: 'table-wrap' }, h('table', { class: 'cards' },
      h('thead', null, h('tr', null, ['المنتج', 'السعر', 'المخزون', 'الشحن', 'الحالة', ''].map(t => h('th', null, t)))),
      h('tbody', null, items.map(pr => h('tr', null,
        h('td', { 'data-label': 'المنتج' }, h('b', null, pr.name_ar), h('div', { class: 'small muted mono ltr' }, pr.slug)),
        h('td', { 'data-label': 'السعر' }, orbSar(pr.price_amount)),
        h('td', { 'data-label': 'المخزون' }, num(pr.stock_qty || 0)),
        h('td', { 'data-label': 'الشحن' }, pr.shipping_fee == null ? 'الموحدة' : orbSar(pr.shipping_fee)),
        h('td', { 'data-label': 'الحالة' }, h('span', { class: 'badge' }, { draft: 'مسودة', published: 'منشور', archived: 'مؤرشف' }[pr.status] || pr.status)),
        h('td', null, h('button', { class: 'btn sm', type: 'button', onclick: () => fill(pr) }, 'تعديل'),
          pr.status === 'published' ? h('a', { class: 'btn sm', href: storeHref(`/services/${pr.slug}`), target: '_blank', rel: 'noopener' }, 'عرض') : null)))))));
  }
  async function viewOrbitPlans() {
    if (ctGate('subscriptions')) return;
    const d = await api('GET', '/api/app/plans');
    const main = shell('الاشتراكات', null, [h('a', { class: 'btn', href: storeHref('/subscriptions'), target: '_blank', rel: 'noopener' }, icon('external-link'), 'عرض الباقات')]);
    const out = h('div'); main.appendChild(out);
    main.appendChild(h('p', { class: 'small muted' },
      'باقات اشتراك شهرية. الاشتراك يدخل صندوق الطلبات كنوع «اشتراك» بلقطة سعره، ولا يصبح فعّالًا إلا بعد تأكيد الدفع. التجديد الشهري باتفاقك مع العميل حاليًا — لا خصم تلقائي.'));
    const f = {
      slug: h('input', { type: 'text', class: 'ltr', placeholder: 'plan-slug' }),
      name_ar: h('input', { type: 'text', placeholder: 'اسم الباقة بالعربية' }),
      name_en: h('input', { type: 'text', class: 'ltr', placeholder: 'Plan name (English)' }),
      description_ar: h('textarea', { rows: 2, placeholder: 'وصف الباقة' }),
      description_en: h('textarea', { rows: 2, class: 'ltr', placeholder: 'Plan description (English)' }),
      features_ar: h('textarea', { rows: 4, placeholder: 'المزايا، كل ميزة في سطر' }),
      features_en: h('textarea', { rows: 4, class: 'ltr', placeholder: 'Features, one per line' }),
      price: h('input', { type: 'number', min: 0, step: '0.01', placeholder: 'السعر الشهري بالريال' }),
      vat: h('select', null, h('option', { value: '1' }, 'السعر شامل الضريبة'), h('option', { value: '0' }, 'السعر قبل الضريبة')),
      status: h('select', null, [['draft', 'مسودة — لا تظهر للزوار'], ['published', 'منشورة — تظهر للاشتراك'], ['archived', 'مؤرشفة']].map(([k, l]) => h('option', { value: k }, l))),
    };
    const fld2 = (label, el) => h('label', { class: 'f' }, h('span', null, label), el);
    const form = h('div', { class: 'card' }, h('h3', null, icon('repeat'), ' إضافة باقة أو تعديلها'),
      h('div', { class: 'grid2' }, fld2('الرابط (slug)', f.slug), fld2('الحالة', f.status),
        fld2('الاسم بالعربية', f.name_ar), fld2('الاسم بالإنجليزية', f.name_en),
        fld2('السعر الشهري بالريال', f.price), fld2('الضريبة', f.vat)),
      fld2('وصف الباقة عربي', f.description_ar), fld2('وصف الباقة إنجليزي', f.description_en),
      h('div', { class: 'grid2' }, fld2('المزايا عربي (سطر لكل ميزة)', f.features_ar),
        fld2('المزايا إنجليزي', f.features_en)),
      h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        const body = { slug: f.slug.value.trim(), name_ar: f.name_ar.value.trim(), name_en: f.name_en.value.trim(),
          description_ar: f.description_ar.value.trim(), description_en: f.description_en.value.trim(),
          features_ar: f.features_ar.value.trim(), features_en: f.features_en.value.trim(),
          price_monthly: Number(f.price.value) || 0, vat_included: f.vat.value === '1', status: f.status.value };
        if (await act(() => api('PUT', '/api/app/plans', body), 'حُفظت الباقة', out)) route();
      } }, 'حفظ الباقة'));
    main.appendChild(form);
    const fill = (pl) => { f.slug.value = pl.slug; f.name_ar.value = pl.name_ar || ''; f.name_en.value = pl.name_en || '';
      f.description_ar.value = pl.description_ar || ''; f.description_en.value = pl.description_en || '';
      f.features_ar.value = pl.features_ar || ''; f.features_en.value = pl.features_en || '';
      f.price.value = pl.price_monthly; f.vat.value = pl.vat_included ? '1' : '0'; f.status.value = pl.status;
      form.scrollIntoView({ behavior: 'smooth' }); };
    if (!(d.items || []).length) main.appendChild(h('div', { class: 'card' },
      emptyState('repeat', 'لا باقات بعد', 'أضف أول باقة اشتراك شهرية من النموذج أعلاه.')));
    else main.appendChild(h('div', { class: 'table-wrap' }, h('table', { class: 'cards' },
      h('thead', null, h('tr', null, ['الباقة', 'السعر الشهري', 'الحالة', ''].map(t => h('th', null, t)))),
      h('tbody', null, d.items.map(pl => h('tr', null,
        h('td', { 'data-label': 'الباقة' }, h('b', null, pl.name_ar), h('div', { class: 'small muted mono ltr' }, pl.slug)),
        h('td', { 'data-label': 'السعر الشهري' }, orbSar(pl.price_monthly) + ' / شهريًا'),
        h('td', { 'data-label': 'الحالة' }, h('span', { class: 'badge' }, { draft: 'مسودة', published: 'منشورة', archived: 'مؤرشفة' }[pl.status] || pl.status)),
        h('td', null, h('button', { class: 'btn sm', type: 'button', onclick: () => fill(pl) }, 'تعديل'))))))));
  }
  async function viewBookings() {
    if (ctGate('bookings')) return;
    dirtyCheck = null;
    const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    const tab = ['bookings', 'services', 'branches', 'policy'].includes(qs.get('tab'))
      ? qs.get('tab') : 'bookings';
    const pageQs = new URLSearchParams();
    if (qs.get('status')) pageQs.set('status', qs.get('status'));
    if (qs.get('branch_id')) pageQs.set('branch_id', qs.get('branch_id'));
    const page = await api('GET', '/api/app/booking-page' + (pageQs.toString() ? '?' + pageQs : ''));
    const svcs = { items: page.services || [] };
    const branches = page.branches || [];
    const bookings = { items: page.bookings || [] };
    const settings = page.settings || {};
    const integration = page.integration || settings.integration || {};
    const tapReady = !!(integration.tap && integration.tap.configured);
    const waReady = !!(integration.whatsapp && integration.whatsapp.configured);
    const main = shell('الحجوزات', null, [h('a', { class: 'btn', href: storeHref('/booking'), target: '_blank', rel: 'noopener' }, icon('external-link'), 'عرض صفحة الحجز')]);
    const out = h('div'); main.appendChild(out);
    main.appendChild(h('p', { class: 'small muted' },
      'خدمات وموارد قابلة للحجز بالوقت (عيادات، صالونات، ملاعب…) بفروع متعددة لكل فرع مواعيده وخدماته وحجوزاته. العربون وحجز البطاقة والاسترداد عبر مفاتيح Tap الخاصة بالمنشأة فقط، وتذكير واتساب عبر تكامل واتساب المنشأة فقط. إلغاء الحجز يحرّر سعة موعده ويطبّق سياسة الاسترداد تلقائيًا.'));
    if (!tapReady) main.appendChild(h('div', { class: 'card' },
      h('b', null, 'الدفع والعربون وحجز البطاقة والاسترداد معطلة: '),
      (integration.tap && integration.tap.explanation_ar) ||
        'مفاتيح Tap الخاصة بالمنشأة غير مهيأة. أضف مفاتيحك من الإعدادات ثم الدفع.'));
    if (!waReady) main.appendChild(h('div', { class: 'card' },
      h('b', null, 'تذكير واتساب معطل: '),
      (integration.whatsapp && integration.whatsapp.explanation_ar) ||
        'تكامل واتساب المنشأة غير مهيأ. البديل: البريد إن كان مهيأ وتنبيه داخل اللوحة.'));
    const tabChip = (v, l) => {
      const q = new URLSearchParams(qs); q.set('tab', v);
      return h('a', { class: 'btn sm' + (tab === v ? ' primary' : ''), href: '#/bookings?' + q }, l);
    };
    main.appendChild(h('div', { class: 'row rq-chips' },
      tabChip('bookings', 'الحجوزات'), tabChip('services', 'خدمات الحجز'),
      tabChip('branches', 'الفروع'), tabChip('policy', 'السياسة والتذكير')));
    const DAY_AR = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    const fld = (label, el) => h('label', { class: 'f' }, h('span', null, label), el);
    const dayBoxesOf = (checked) => DAY_AR.map((label, i) => {
      const box = h('input', { type: 'checkbox', checked: (checked || [0, 1, 2, 3, 4]).includes(i) ? 'checked' : null, 'aria-label': label });
      return { i, box, el: h('label', { class: 'orb-day' }, box, ' ' + label) };
    });
    const moneyBtn = (label, path, okMsg) => h('button',
      { class: 'btn sm', type: 'button', disabled: tapReady ? null : 'disabled',
        title: tapReady ? null : 'معطل: مفاتيح Tap الخاصة بالمنشأة غير مهيأة',
        onclick: async () => {
          const r = await act(() => api('POST', path, {}), null, out);
          if (r) { if (r.message_ar) out.appendChild(h('div', { class: 'card' }, r.message_ar)); route(); }
        } }, label);

    if (tab === 'services') {
      const f = {
        id: h('input', { type: 'hidden' }),
        slug: h('input', { type: 'text', class: 'ltr', placeholder: 'booking-slug' }),
        name_ar: h('input', { type: 'text', placeholder: 'اسم خدمة الحجز بالعربية' }),
        name_en: h('input', { type: 'text', class: 'ltr', placeholder: 'Booking service (English)' }),
        description_ar: h('textarea', { rows: 2, placeholder: 'وصف خدمة الحجز' }),
        description_en: h('textarea', { rows: 2, class: 'ltr', placeholder: 'Description (English)' }),
        duration: h('input', { type: 'number', min: 5, step: 5, value: 30 }),
        interval: h('input', { type: 'number', min: 5, step: 5, value: 30 }),
        buffer: h('input', { type: 'number', min: 0, step: 5, value: 0 }),
        capacity: h('input', { type: 'number', min: 1, step: 1, value: 1 }),
        start: h('input', { type: 'time', value: '09:00', class: 'ltr' }),
        end: h('input', { type: 'time', value: '17:00', class: 'ltr' }),
        price: h('input', { type: 'number', min: 0, step: '0.01', value: 0 }),
        vat: h('select', null, h('option', { value: '1' }, 'السعر شامل الضريبة'), h('option', { value: '0' }, 'السعر قبل الضريبة')),
        cancel: h('input', { type: 'number', min: 0, step: 1, value: 24 }),
        payment_mode: h('select', null,
          [['none', 'بدون دفع إلكتروني (يدفع عند الحضور)'], ['full', 'دفع كامل عند الحجز'],
           ['deposit', 'عربون عند الحجز'], ['card_hold', 'حجز بطاقة (تفويض فقط)']]
            .map(([k, l]) => h('option', { value: k }, l))),
        deposit_percent: h('input', { type: 'number', min: 1, max: 100, step: 1, value: 30 }),
        deposit_amount: h('input', { type: 'number', min: 0, step: '0.01', placeholder: 'فارغ = النسبة' }),
        hold_amount: h('input', { type: 'number', min: 0, step: '0.01', placeholder: 'فارغ = كامل السعر' }),
        blackout: h('textarea', { rows: 2, class: 'ltr', placeholder: '2026-12-31\n2027-01-01' }),
        status: h('select', null, [['draft', 'مسودة — لا تظهر للزوار'], ['published', 'منشورة — تظهر للحجز'], ['archived', 'مؤرشفة']].map(([k, l]) => h('option', { value: k }, l))),
      };
      f.payment_mode.value = 'full';
      const dayBoxes = dayBoxesOf(null);
      const branchBoxes = branches.map(br => {
        const box = h('input', { type: 'checkbox', 'aria-label': br.name_ar });
        return { id: br.id, box, el: h('label', { class: 'orb-day' }, box, ' ' + br.name_ar) };
      });
      const form = h('div', { class: 'card' }, h('h3', null, icon('calendar'), ' إضافة خدمة حجز أو تعديلها'),
        h('div', { class: 'grid2' }, fld('الرابط (slug)', f.slug), fld('الحالة', f.status),
          fld('الاسم بالعربية', f.name_ar), fld('الاسم بالإنجليزية', f.name_en),
          fld('المدة بالدقائق', f.duration), fld('فاصل المواعيد بالدقائق', f.interval),
          fld('استراحة بعد الموعد بالدقائق', f.buffer), fld('السعة لكل موعد', f.capacity),
          fld('بداية الدوام', f.start), fld('نهاية الدوام', f.end),
          fld('السعر (٠ = حجز مجاني)', f.price), fld('الضريبة', f.vat),
          fld('طريقة الدفع عند الحجز', f.payment_mode),
          fld('الإلغاء المجاني قبل (ساعة)', f.cancel),
          fld('نسبة العربون ٪', f.deposit_percent), fld('مبلغ العربون الثابت (ر.س)', f.deposit_amount),
          fld('مبلغ حجز البطاقة (ر.س)', f.hold_amount)),
        h('p', { class: 'small muted' },
          'العربون وحجز البطاقة والدفع الكامل يعمل بمفاتيح Tap الخاصة بالمنشأة فقط؛ إن لم تكن مهيأة يظهر الخيار معطلًا للزائر ويرفض الخادم الحجز المدفوع. حجز البطاقة تفويض فقط لا خصم، ويُحصّل أو يُلغى من قائمة الحجوزات.'),
        h('div', { class: 'f' }, h('span', null, 'أيام العمل'), h('div', { class: 'row' }, dayBoxes.map(d => d.el))),
        branches.length
          ? h('div', { class: 'f' }, h('span', null, 'الفروع التي تقدم هذه الخدمة (بدون اختيار = كل الفروع)'),
              h('div', { class: 'row' }, branchBoxes.map(d => d.el)))
          : h('p', { class: 'small muted' }, 'لا فروع بعد؛ أضف فرعًا من تبويب الفروع حتى يختار الزائر الفرع في صفحة الحجز.'),
        fld('وصف عربي', f.description_ar), fld('وصف إنجليزي', f.description_en),
        fld('أيام مغلقة (تاريخ في كل سطر)', f.blackout),
        h('button', { class: 'btn primary', type: 'button', onclick: async () => {
          const body = { id: f.id.value ? Number(f.id.value) : undefined,
            slug: f.slug.value.trim(), name_ar: f.name_ar.value.trim(), name_en: f.name_en.value.trim(),
            description_ar: f.description_ar.value.trim(), description_en: f.description_en.value.trim(),
            duration_min: Number(f.duration.value) || 30, slot_interval_min: Number(f.interval.value) || 30,
            buffer_min: Number(f.buffer.value) || 0, capacity: Number(f.capacity.value) || 1,
            working_days: dayBoxes.filter(d => d.box.checked).map(d => d.i),
            start_time: f.start.value, end_time: f.end.value,
            blackout_dates: f.blackout.value.split('\n').map(x => x.trim()).filter(Boolean),
            price_amount: Number(f.price.value) || 0, vat_included: f.vat.value === '1',
            cancel_free_hours: Number(f.cancel.value) || 0, status: f.status.value,
            payment_mode: f.payment_mode.value,
            deposit_percent: Number(f.deposit_percent.value) || 30,
            deposit_amount: f.deposit_amount.value === '' ? null : Number(f.deposit_amount.value),
            hold_amount: f.hold_amount.value === '' ? null : Number(f.hold_amount.value),
            branch_ids: branchBoxes.filter(d => d.box.checked).map(d => d.id) };
          if (await act(() => api('PUT', '/api/app/booking-services', body), 'حُفظت خدمة الحجز', out)) route();
        } }, 'حفظ خدمة الحجز'));
      main.appendChild(form);
      const fill = (b) => { f.id.value = b.id; f.slug.value = b.slug; f.name_ar.value = b.name_ar || ''; f.name_en.value = b.name_en || '';
        f.description_ar.value = b.description_ar || ''; f.description_en.value = b.description_en || '';
        f.duration.value = b.duration_min; f.interval.value = b.slot_interval_min; f.buffer.value = b.buffer_min;
        f.capacity.value = b.capacity; f.start.value = String(b.start_time || '').slice(0, 5); f.end.value = String(b.end_time || '').slice(0, 5);
        f.price.value = b.price_amount; f.vat.value = b.vat_included ? '1' : '0';
        f.cancel.value = b.cancel_free_hours; f.status.value = b.status;
        f.payment_mode.value = b.payment_mode || 'full';
        f.deposit_percent.value = b.deposit_percent ?? 30;
        f.deposit_amount.value = b.deposit_amount ?? ''; f.hold_amount.value = b.hold_amount ?? '';
        f.blackout.value = (b.blackout_dates || []).join('\n');
        dayBoxes.forEach(d => { d.box.checked = (b.working_days || []).includes(d.i); });
        branchBoxes.forEach(d => { d.box.checked = (b.branch_ids || []).includes(d.id); });
        form.scrollIntoView({ behavior: 'smooth' }); };
      if (svcs.items.length) main.appendChild(h('div', { class: 'table-wrap' }, h('table', { class: 'cards' },
        h('thead', null, h('tr', null, ['خدمة الحجز', 'الدوام', 'السعة', 'السعر والدفع', 'الفروع', 'الحالة', ''].map(t => h('th', null, t)))),
        h('tbody', null, svcs.items.map(b => h('tr', null,
          h('td', { 'data-label': 'خدمة الحجز' }, h('b', null, b.name_ar), h('div', { class: 'small muted mono ltr' }, b.slug)),
          h('td', { 'data-label': 'الدوام' }, (b.working_days || []).map(i => DAY_AR[i]).join('، ') + ` · ${String(b.start_time || '').slice(0, 5)}–${String(b.end_time || '').slice(0, 5)}`),
          h('td', { 'data-label': 'السعة' }, num(b.capacity) + ' / ' + num(b.duration_min) + ' دقيقة'),
          h('td', { 'data-label': 'السعر والدفع' }, Number(b.price_amount) > 0 ? orbSar(b.price_amount) : 'مجاني',
            h('div', { class: 'small muted' }, b.payment_mode_label || b.payment_mode)),
          h('td', { 'data-label': 'الفروع' }, (b.branch_ids || []).length
            ? branches.filter(br => b.branch_ids.includes(br.id)).map(br => br.name_ar).join('، ')
            : 'كل الفروع'),
          h('td', { 'data-label': 'الحالة' }, h('span', { class: 'badge' }, { draft: 'مسودة', published: 'منشورة', archived: 'مؤرشفة' }[b.status] || b.status)),
          h('td', null, h('button', { class: 'btn sm', type: 'button', onclick: () => fill(b) }, 'تعديل'))))))));
      else main.appendChild(h('div', { class: 'card' },
        emptyState('calendar', 'لا خدمات حجز بعد', 'أضف أول خدمة حجز من النموذج أعلاه.')));
      return;
    }

    if (tab === 'branches') {
      const f = {
        id: h('input', { type: 'hidden' }),
        slug: h('input', { type: 'text', class: 'ltr', placeholder: 'branch-slug' }),
        name_ar: h('input', { type: 'text', placeholder: 'اسم الفرع بالعربية' }),
        name_en: h('input', { type: 'text', class: 'ltr', placeholder: 'Branch name (English)' }),
        address_ar: h('input', { type: 'text', placeholder: 'العنوان بالعربية' }),
        address_en: h('input', { type: 'text', class: 'ltr', placeholder: 'Address (English)' }),
        phone: h('input', { type: 'text', class: 'ltr', placeholder: '9665XXXXXXXX' }),
        start: h('input', { type: 'time', value: '09:00', class: 'ltr' }),
        end: h('input', { type: 'time', value: '17:00', class: 'ltr' }),
        blackout: h('textarea', { rows: 2, class: 'ltr', placeholder: '2026-12-31\n2027-01-01' }),
        status: h('select', null, [['published', 'منشور — يظهر للزوار'], ['draft', 'مسودة — لا يظهر'], ['archived', 'مؤرشف']].map(([k, l]) => h('option', { value: k }, l))),
      };
      const dayBoxes = dayBoxesOf(null);
      const form = h('div', { class: 'card' }, h('h3', null, icon('building-store'), ' إضافة فرع أو تعديله'),
        h('p', { class: 'small muted' }, 'لكل فرع مواعيده وأيامه المغلقة وخدماته وحجوزاته؛ الزائر يختار الفرع في صفحة الحجز فتظهر مواعيد هذا الفرع فقط، وحجوزات فرع لا تستهلك سعة فرع آخر.'),
        h('div', { class: 'grid2' }, fld('الرابط (slug)', f.slug), fld('الحالة', f.status),
          fld('الاسم بالعربية', f.name_ar), fld('الاسم بالإنجليزية', f.name_en),
          fld('العنوان بالعربية', f.address_ar), fld('العنوان بالإنجليزية', f.address_en),
          fld('جوال الفرع', f.phone), fld('بداية الدوام', f.start), fld('نهاية الدوام', f.end)),
        h('div', { class: 'f' }, h('span', null, 'أيام العمل'), h('div', { class: 'row' }, dayBoxes.map(d => d.el))),
        fld('أيام مغلقة (تاريخ في كل سطر)', f.blackout),
        h('button', { class: 'btn primary', type: 'button', onclick: async () => {
          const body = { id: f.id.value ? Number(f.id.value) : undefined,
            slug: f.slug.value.trim(), name_ar: f.name_ar.value.trim(), name_en: f.name_en.value.trim(),
            address_ar: f.address_ar.value.trim(), address_en: f.address_en.value.trim(),
            phone: f.phone.value.trim(), working_days: dayBoxes.filter(d => d.box.checked).map(d => d.i),
            start_time: f.start.value, end_time: f.end.value,
            blackout_dates: f.blackout.value.split('\n').map(x => x.trim()).filter(Boolean),
            status: f.status.value };
          if (await act(() => api('PUT', '/api/app/booking-branches', body), 'حُفظ الفرع', out)) route();
        } }, 'حفظ الفرع'));
      main.appendChild(form);
      const fill = (br) => { f.id.value = br.id; f.slug.value = br.slug;
        f.name_ar.value = br.name_ar || ''; f.name_en.value = br.name_en || '';
        f.address_ar.value = br.address_ar || ''; f.address_en.value = br.address_en || '';
        f.phone.value = br.phone || ''; f.start.value = String(br.start_time || '').slice(0, 5);
        f.end.value = String(br.end_time || '').slice(0, 5); f.status.value = br.status;
        f.blackout.value = (br.blackout_dates || []).join('\n');
        dayBoxes.forEach(d => { d.box.checked = (br.working_days || []).includes(d.i); });
        form.scrollIntoView({ behavior: 'smooth' }); };
      if (branches.length) main.appendChild(h('div', { class: 'table-wrap' }, h('table', { class: 'cards' },
        h('thead', null, h('tr', null, ['الفرع', 'الدوام', 'العنوان', 'الحالة', ''].map(t => h('th', null, t)))),
        h('tbody', null, branches.map(br => h('tr', null,
          h('td', { 'data-label': 'الفرع' }, h('b', null, br.name_ar), h('div', { class: 'small muted mono ltr' }, br.slug)),
          h('td', { 'data-label': 'الدوام' }, (br.working_days || []).map(i => DAY_AR[i]).join('، ') + ` · ${String(br.start_time || '').slice(0, 5)}–${String(br.end_time || '').slice(0, 5)}`),
          h('td', { 'data-label': 'العنوان' }, br.address_ar || '—'),
          h('td', { 'data-label': 'الحالة' }, h('span', { class: 'badge' }, { draft: 'مسودة', published: 'منشور', archived: 'مؤرشف' }[br.status] || br.status)),
          h('td', null, h('button', { class: 'btn sm', type: 'button', onclick: () => fill(br) }, 'تعديل'))))))));
      else main.appendChild(h('div', { class: 'card' },
        emptyState('building-store', 'لا فروع بعد', 'أضف أول فرع من النموذج أعلاه حتى يختاره الزائر في صفحة الحجز.')));
      return;
    }

    if (tab === 'policy') {
      const tokenMeta = settings.whatsapp_token || {};
      const f = {
        deadline: h('input', { type: 'number', min: 0, step: 1, value: settings.refund_deadline_hours ?? 24 }),
        percent: h('input', { type: 'number', min: 0, max: 100, step: 1, value: settings.refund_percent ?? 100 }),
        late: h('input', { type: 'number', min: 0, max: 100, step: 1, value: settings.late_refund_percent ?? 0 }),
        reminder_hours: h('input', { type: 'number', min: 0, max: 720, step: 1, value: settings.reminder_hours_before ?? 24 }),
        reminder_enabled: h('input', { type: 'checkbox', checked: settings.reminder_enabled !== false ? 'checked' : null }),
        wa_enabled: h('input', { type: 'checkbox', checked: settings.whatsapp_enabled ? 'checked' : null }),
        wa_phone_id: h('input', { type: 'text', class: 'ltr', value: settings.whatsapp_phone_number_id || '', placeholder: 'Meta phone number ID' }),
        wa_template: h('input', { type: 'text', class: 'ltr', value: settings.whatsapp_template || '', placeholder: 'booking_reminder' }),
        wa_language: h('input', { type: 'text', class: 'ltr', value: settings.whatsapp_language || 'ar', placeholder: 'ar' }),
        wa_token: h('input', { type: 'password', class: 'ltr', autocomplete: 'off',
          placeholder: tokenMeta.set ? `محفوظ ••••${tokenMeta.last4 || ''} — اتركه فارغًا للإبقاء` : 'توكن واتساب الخاص بالمنشأة' }),
        wa_clear: h('input', { type: 'checkbox' }),
      };
      main.appendChild(h('div', { class: 'card' }, h('h3', null, icon('shield-check'), ' سياسة الإلغاء والاسترداد'),
        h('p', { class: 'small muted' },
          'تُنسخ السياسة على كل حجز وقت إنشائه وتُطبق فعليًا عند الإلغاء: داخل المهلة يُسترد من المدفوع بالنسبة المضبوطة عبر Tap تلقائيًا، وخارجها تُطبق نسبة التأخير (٠ = لا استرداد تلقائي ويظهر السبب في الحجز). حجز البطاقة يُلغى ويُحرّر بدل الاسترداد.'),
        h('div', { class: 'grid2' },
          fld('مهلة الاسترداد قبل الموعد (ساعة)', f.deadline),
          fld('نسبة الاسترداد داخل المهلة ٪', f.percent),
          fld('نسبة الاسترداد خارج المهلة ٪', f.late),
          fld('التذكير قبل الموعد (ساعة)', f.reminder_hours)),
        h('label', { class: 'orb-day' }, f.reminder_enabled, ' تفعيل تذكير الحجز'),
        h('h3', null, icon('brand-whatsapp'), ' تذكير واتساب (تكامل المنشأة)'),
        h('p', { class: 'small muted' },
          'يُرسل التذكير من رقم واتساب المنشأة عبر Meta Cloud API ببياناتها هي، بقالب رسالة معتمد متغيراته: اسم العميل، الخدمة، الفرع، الموعد. إن لم يُهيأ فالبديل البريد إن كان مهيأ وتنبيه داخل اللوحة، ولا يُرسل شيء من رقم المنصة.'),
        h('label', { class: 'orb-day' }, f.wa_enabled, ' تفعيل تذكير واتساب'),
        h('div', { class: 'grid2' },
          fld('رقم الهاتف التعريفي عند Meta', f.wa_phone_id),
          fld('اسم قالب الرسالة المعتمد', f.wa_template),
          fld('لغة القالب', f.wa_language),
          fld('توكن الوصول', f.wa_token)),
        h('label', { class: 'orb-day' }, f.wa_clear, ' حذف التوكن المحفوظ'),
        h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: async () => {
          const body = { refund_deadline_hours: Number(f.deadline.value) || 0,
            refund_percent: Number(f.percent.value) || 0,
            late_refund_percent: Number(f.late.value) || 0,
            reminder_hours_before: Number(f.reminder_hours.value) || 0,
            reminder_enabled: f.reminder_enabled.checked,
            whatsapp_enabled: f.wa_enabled.checked,
            whatsapp_phone_number_id: f.wa_phone_id.value.trim(),
            whatsapp_template: f.wa_template.value.trim(),
            whatsapp_language: f.wa_language.value.trim() || 'ar',
            whatsapp_token: f.wa_token.value.trim() || undefined,
            clear_whatsapp_token: f.wa_clear.checked };
          if (await act(() => api('PUT', '/api/app/booking-settings', body), 'حُفظت السياسة والتذكير', out)) route();
        } }, 'حفظ السياسة والتذكير'))));
      return;
    }

    // bookings tab
    const branchSel = h('select', { 'aria-label': 'الفرع' },
      h('option', { value: '' }, 'كل الفروع'),
      branches.map(br => h('option', { value: br.id }, br.name_ar)));
    branchSel.value = qs.get('branch_id') || '';
    branchSel.addEventListener('change', () => {
      const q = new URLSearchParams(qs);
      if (branchSel.value) q.set('branch_id', branchSel.value); else q.delete('branch_id');
      location.hash = '#/bookings?' + q;
    });
    main.appendChild(h('div', { class: 'row' }, fld('الفرع', branchSel)));
    const chip = (v, l) => { const q = new URLSearchParams(qs); q.set('tab', 'bookings');
      if (v) q.set('status', v); else q.delete('status');
      return h('a', { class: 'btn sm' + ((qs.get('status') || '') === v ? ' primary' : ''), href: '#/bookings?' + q }, l); };
    main.appendChild(h('div', { class: 'row rq-chips' }, chip('', 'الكل'), chip('confirmed', 'مؤكد'),
      chip('cancelled', 'ملغي'), chip('attended', 'تم الحضور'), chip('no_show', 'لم يحضر')));
    if (!bookings.items.length) main.appendChild(h('div', { class: 'card' },
      emptyState('calendar', 'لا حجوزات بعد', 'حجوزات العملاء تظهر هنا مجمعة بالتاريخ، وتدخل صندوق الطلبات أيضًا.')));
    else {
      const byDate = new Map();
      for (const b of bookings.items) {
        const key = new Date(b.starts_at).toLocaleDateString('ar-SA-u-nu-latn',
          { timeZone: 'Asia/Riyadh', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
        if (!byDate.has(key)) byDate.set(key, []);
        byDate.get(key).push(b);
      }
      for (const [dateLabel, list] of byDate) {
        main.appendChild(h('h3', null, dateLabel));
        main.appendChild(h('div', { class: 'table-wrap' }, h('table', { class: 'cards' },
          h('thead', null, h('tr', null, ['الوقت', 'الخدمة والفرع', 'العميل', 'الدفع', 'التذكير', 'الحالة', 'إجراء'].map(t => h('th', null, t)))),
          h('tbody', null, list.map(b => {
            const sel = h('select', { 'aria-label': 'حالة الحجز' },
              [['confirmed', 'مؤكد'], ['cancelled', 'ملغي'], ['attended', 'تم الحضور'], ['no_show', 'لم يحضر']]
                .map(([k, l]) => h('option', { value: k }, l)));
            sel.value = b.status;
            const payLines = [b.payment_mode_label || b.payment_mode];
            if (Number(b.due_amount) > 0) payLines.push(`المستحق الآن ${orbSar(b.due_amount)}`);
            if (Number(b.paid_amount) > 0) payLines.push(`المدفوع ${orbSar(b.paid_amount)}`);
            if (Number(b.hold_amount) > 0) payLines.push(`حجز بطاقة ${orbSar(b.hold_amount)} — ${b.hold_status_label}`);
            if (b.refund_status && b.refund_status !== 'none') {
              payLines.push(`${b.refund_status_label}${Number(b.refund_amount) > 0 ? ' ' + orbSar(b.refund_amount) : ''}`);
            }
            const actions = [sel,
              h('button', { class: 'btn sm', type: 'button', onclick: async () => {
                const r = await act(() => api('PATCH', `/api/app/bookings/${b.id}`, { status: sel.value }), null, out);
                if (r) { if (r.message_ar) out.appendChild(h('div', { class: 'card' }, r.message_ar)); route(); }
              } }, 'حفظ')];
            if (b.hold_status === 'authorized') {
              actions.push(moneyBtn('تحصيل الحجز', `/api/app/bookings/${b.id}/capture-hold`));
              actions.push(moneyBtn('إلغاء حجز البطاقة', `/api/app/bookings/${b.id}/void-hold`));
            }
            if (Number(b.paid_amount) > 0 && b.refund_status !== 'refunded') {
              actions.push(moneyBtn('استرداد حسب السياسة', `/api/app/bookings/${b.id}/refund`));
            }
            if (b.status === 'confirmed') {
              actions.push(h('button', { class: 'btn sm', type: 'button',
                title: waReady ? null : 'واتساب غير مهيأ: سيُستخدم البريد إن كان مهيأ وتنبيه اللوحة',
                onclick: async () => {
                  const r = await act(() => api('POST', `/api/app/bookings/${b.id}/remind`, {}), null, out);
                  if (r) route();
                } }, 'إرسال تذكير الآن'));
            }
            return h('tr', null,
              h('td', { 'data-label': 'الوقت' }, new Date(b.starts_at).toLocaleTimeString('ar-SA-u-nu-latn',
                { timeZone: 'Asia/Riyadh', hour: '2-digit', minute: '2-digit' }),
                b.ref ? h('div', { class: 'small muted mono' }, b.ref) : null),
              h('td', { 'data-label': 'الخدمة والفرع' }, b.service_ar,
                h('div', { class: 'small muted' }, b.branch_ar ? `فرع ${b.branch_ar}` : 'بدون فرع')),
              h('td', { 'data-label': 'العميل' }, h('b', null, b.customer_name),
                h('div', { class: 'small muted' }, b.customer_phone), h('div', { class: 'small muted ltr' }, b.customer_email)),
              h('td', { 'data-label': 'الدفع' }, payLines.map((l, i) =>
                h('div', { class: i ? 'small muted' : null }, l)),
                b.refund_reason ? h('div', { class: 'small muted' }, b.refund_reason) : null),
              h('td', { 'data-label': 'التذكير' }, b.reminder_status_label || b.reminder_status,
                b.reminder_channel ? h('div', { class: 'small muted' },
                  b.reminder_channel === 'whatsapp' ? 'عبر واتساب' : 'عبر البريد') : null,
                b.reminder_error ? h('div', { class: 'small muted' }, b.reminder_error) : null),
              h('td', { 'data-label': 'الحالة' }, h('span', { class: 'badge' }, b.status_label)),
              h('td', { 'data-label': 'إجراء' }, h('span', { class: 'row' }, actions)));
          })))));
      }
    }
  }
  function catalogueView(kind) {
    if (kind === 'physical') return viewOrbitPhysical();
    if (kind === 'plans') return viewOrbitPlans();
    if (kind === 'bookings') return viewBookings();
    return viewOrbitProducts();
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
    if (p === 'knowledge.read') return true;
    if (p === 'knowledge.write' || p === 'knowledge.approve') return mgr;
    if (p === 'notifications.manage' || p === 'users.manage' || p === 'audit.read') return mgr;
    if (p === 'integrations.manage') return mgr && moduleEnabled('integrations') !== false;
    if (p.startsWith('leads.') || p.startsWith('customers.')) return moduleEnabled('customers') !== false;
    if (p === 'tracking.read') return moduleEnabled('tracking') !== false;
    if (p === 'tracking.write') return mgr && moduleEnabled('tracking') !== false;
    if (p === 'campaigns.read') return moduleEnabled('campaigns') !== false;
    if (p === 'campaigns.write') return mgr && moduleEnabled('campaigns') !== false;
    if (p === 'analytics.read') return moduleEnabled('analytics') !== false;
    if (p === 'verify.read') return moduleEnabled('verification') !== false;
    if (p === 'verify.run' || p === 'verify.watch') return mgr && moduleEnabled('verification') !== false;
    if (p === 'verify.manage') return false; // Monid key/catalog sync/quota allocation: super-admin only
    if (p === 'affiliates.read' || p === 'referrals.read') return moduleEnabled('affiliate') !== false;
    if (p === 'affiliates.manage' || p === 'referrals.manage') return mgr && moduleEnabled('affiliate') !== false;
    if (p === 'commissions.read') return moduleEnabled('affiliate') !== false;
    if (p === 'landing.publish') return mgr;
    if (p.startsWith('payments.')) return p === 'payments.read'
      ? moduleEnabled('finance') !== false
      : mgr && moduleEnabled('finance') !== false;
    if (p.startsWith('commissions.')) return p === 'commissions.read'
      ? moduleEnabled('affiliate') !== false
      : mgr && moduleEnabled('affiliate') !== false;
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
      const r = await act(() => revealFn ? revealFn(pw) : api('POST', '/api/app/settings/secrets/reveal', { id, password: pw }));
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

  const CMD_KIND = { article: ['مقال للمدونة', 'book', 'يكتبه بالعربي والإنجليزي ثم ينشره'], social: ['منشور أو فيديو', 'device-mobile', 'لقناة واحدة أو أكثر'], share: ['مشاركة مقال', 'repeat', 'يحوّل مقالاً منشوراً إلى منشورات'], edit: ['تعديل مقال', 'pencil', ''], landing: ['صفحة هبوط', 'layout', ''], free: ['طلب حر', 'messages', 'أي شيء من صلاحيات المساعد المنفّذ في اللوحة'] };
  const CMD_IDEAS = [['مواضيع مقالات جديدة', 'اقترح 10 مواضيع مقالات يبحث عنها أصحاب الأعمال في السعودية، غير المكتوب والمخطط له، مع الكلمة المفتاحية لكل موضوع.'], ['ملخص أداء صفحتي', 'لخّص أداء صفحتي آخر 7 أيام مقارنة بما قبلها، وأعطني أهم ثلاث ملاحظات.'], ['مقالات تحتاج تحديثاً', 'راجع مقالات المدونة المنشورة واقترح المقالات التي تحتاج تحديثاً ولماذا.'], ['مسودة صفحة خدمة', 'اكتب مسودة صفحة لخدمة أحددها هنا: ']];
  let cmdPoll = null;
  async function viewCommands() {
    if (ctGate('commands')) return null;
    clearInterval(cmdPoll); let d = await api('GET', '/api/app/commands'); const main = shell('الأوامر', null, null); main.classList.add('ct-page');
    const kinds = Object.keys(CMD_KIND).filter(k => k !== 'edit' && k !== 'landing' && (k !== 'free' || d.can_free)); const pre = new URLSearchParams(location.hash.split('?')[1] || ''); let kind = kinds.includes(pre.get('kind')) ? pre.get('kind') : kinds[0]; const box = h('div'); const pick = h('div', { class: 'cmd-kinds', role: 'radiogroup', 'aria-label': 'نوع الطلب' }); const list = h('section', { class: 'card' });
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
      return h('details', { class: 'ct-run', open: live || x === d.items[0], 'data-id': x.id }, h('summary', null, h('span', { class: 'ct-row-d' }, h('bdi', null, RY(x.created_at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))), h('b', { class: 'cmd-t', dir: 'auto' }, (q.title || q.text).split('\n')[0].slice(0, 110)), h('span', { class: 'small muted' }, (CMD_KIND[q.kind] || [q.kind || 'طلب'])[0]), h('span', { class: 'spacer' }), ctTag(x.status === 'cancelled' ? { cancelled: ['ملغى', ''] } : CT_RUN, x.status)),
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
      can('leads.write') && l.phone && !archived ? h('button', { class: 'btn', type: 'button', onclick: async () => {
        const r = await act(() => api('POST', `/api/app/leads/${l.id}/whatsapp-ref`, {}), null, out);
        if (!r) return;
        dialog('مرجع واتساب', [h('p', null, 'أُنشئ المرجع ورُبط بملف العميل المحتمل. افتح واتساب وستجد الرسالة جاهزة بالمرجع، أو انسخه:'), copyRow(r.code),
          h('a', { class: 'btn primary', href: r.url, target: '_blank', rel: 'noopener' }, icon('brand-whatsapp'), 'فتح واتساب بالمرجع')], async () => { reload(); return true; }, 'تم');
      } }, icon('brand-whatsapp'), 'مرجع واتساب') : null,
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
      can('payments.record') && !c.deleted_at ? h('a', { class: 'btn',
        href: `#/invoices?customer_id=${c.id}&customer_name=${encodeURIComponent(c.name || '')}${(c.opportunities || []).length === 1 ? `&opportunity_id=${c.opportunities[0].id}` : ''}${liveLead ? `&lead_id=${liveLead.id}` : ''}` },
        icon('receipt'), 'إصدار فاتورة') : null,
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

  // ==================== marketing parity: copied from the admin panel ====================
  // Tracking links, campaigns, analytics 360, landing performance, the
  // verification center, marketers, referrals and the affiliate program are
  // the admin pages themselves (same components, classes, button places, tabs
  // and element order), tenant-scoped through /api/app/*. Named differences:
  // destinations/pickers are the tenant's own storefront pages and products;
  // a marketer can also be added manually (tenant applications have no public
  // platform page); referral money status stays pending/approved/paid/
  // rejected with the richer review stage beside it, and approval still needs
  // a confirmed collected payment; verification shows the tenant plan quota
  // and its own usage, while the Monid key, catalog sync and platform quota
  // allocation stay super-admin-only and are not rendered here.
  const shellM = (title, actions) => shell(title, null, actions);
  const sar = () => icon('riyal', 'sar');
  const MKT_STATUS = { draft: 'مسودة', published: 'منشورة', archived: 'مؤرشفة',
    active: 'نشط', suspended: 'موقوف', pending_approval: 'بانتظار الموافقة',
    pending_verification: 'بانتظار التحقق', rejected: 'مرفوض', closed: 'مغلق',
    retired: 'متقاعد', alias: 'اسم بديل', under_review: 'قيد المراجعة',
    interested_lead: 'عميل مهتم', qualified: 'مؤهل', in_progress: 'قيد التنفيذ',
    awaiting_payment: 'بانتظار الدفع', successful: 'ناجحة', approved: 'معتمدة',
    paid: 'مدفوعة', pending: 'معلقة', cancelled: 'ملغاة' };
  const TOUCH_AR = { attributed: 'نُسبت له', repeat: 'تكرار لنفس المسوق',
    kept_existing: 'بقيت لمسوق سابق', invalid: 'غير صالحة', bot: 'آلية',
    suspicious: 'مشبوهة', opted_out: 'رفض التتبع' };
  const LABELS = {
    headline: 'العنوان الرئيسي', subheadline: 'العنوان الفرعي', heading: 'العنوان', subheading: 'العنوان الفرعي', eyebrow: 'نص تمهيدي',
    title: 'العنوان', text: 'النص', body: 'المحتوى', items: 'العناصر', label: 'النص الظاهر', href: 'الرابط / الهدف', action: 'نوع الإجراء',
    message: 'الرسالة', goal: 'هدف التحويل', style: 'النمط', image: 'الصورة', src: 'رابط الملف', alt: 'النص البديل', width: 'العرض', height: 'الارتفاع',
    primary_cta: 'زر الإجراء الرئيسي', secondary_cta: 'زر الإجراء الثانوي', video: 'الفيديو', poster: 'صورة الغلاف', icon: 'أيقونة',
    q: 'السؤال', a: 'الإجابة', source: 'مفتاح من قاعدة المعرفة', description: 'الوصف', summary: 'الملخص', note: 'ملاحظة', caption: 'تعليق',
    before: 'قبل', after: 'بعد', steps: 'الخطوات', columns: 'الأعمدة', rows: 'الصفوف', points: 'النقاط', price: 'السعر', features: 'المزايا',
    art_direction: 'الاتجاه الفني', color_scheme: 'نظام الألوان', accent: 'لون التمييز', typography: 'الخطوط', density: 'الكثافة', corners: 'الزوايا',
    navigation: 'التنقل', header_cta: 'زر الترويسة', sticky_mobile_cta: 'زر ثابت للجوال', animation: 'الحركة',
    objective: 'هدف الحملة', icp: 'العميل المثالي', persona: 'الشخصية', industry: 'القطاع', pain_points: 'نقاط الألم', desired_outcomes: 'النتائج المرغوبة',
    awareness_level: 'مستوى الوعي', funnel_stage: 'مرحلة القمع', objections: 'الاعتراضات', value_proposition: 'القيمة المقدمة', offer: 'العرض',
    primary_conversion_goal: 'هدف التحويل الأساسي', traffic_source: 'مصدر الزيارات', copy_framework: 'إطار الكتابة', differentiators: 'عوامل التميز',
    primary_keyword: 'الكلمة المفتاحية الأساسية', secondary_keywords: 'كلمات ثانوية', search_intent: 'نية البحث', breadcrumb_label: 'اسم المسار',
    og_title: 'عنوان المشاركة', og_description: 'وصف المشاركة', image_alt: 'النص البديل للصورة', x_card: 'بطاقة X',
    cover: 'صورة الغلاف', cover_alt: 'النص البديل للغلاف', cta_label: 'نص زر البطاقة (مهمل — الزر موحّد: تفاصيل العرض)', campaign_type_label: 'نوع الحملة (ظاهر)',
    primary_goal: 'الهدف الأساسي', secondary_goal: 'الهدف الثانوي', enabled: 'مفعّل', terms: 'الشروط', marketing_notes: 'ملاحظات للمسوقين',
    eligible_from: 'مؤهل من', eligible_until: 'مؤهل حتى', quote: 'الاقتباس', author: 'القائل', role: 'المنصب', company: 'الشركة',
    value: 'القيمة', as_of: 'تاريخ/مصدر الرقم', name: 'الاسم', logo: 'الشعار', client: 'العميل', link: 'الرابط', issuer: 'الجهة المانحة',
    plan: 'الباقة', currency: 'العملة', period: 'المدة', permission: 'إذن النشر',
    session_minutes: 'مدة الزيارة (دقائق)', suspicious_clicks_per_hour: 'حد النقرات المشبوهة في الساعة', visitor_cookie_days: 'مدة ملف الزائر (أيام)',
    key: 'المفتاح', type: 'النوع', required: 'إلزامي', placeholder: 'نص توضيحي داخل الحقل', help: 'مساعدة', options: 'الخيارات', min: 'الحد الأدنى', max: 'الحد الأعلى',
    max_length: 'أقصى طول', show_if: 'إظهار بشرط', field: 'الحقل', equals: 'يساوي', consent_text: 'نص الموافقة', submit_label: 'نص زر الإرسال',
    success_message: 'رسالة النجاح', thank_you_path: 'صفحة الشكر', notify_emails: 'بريد إضافي للتنبيه', interest: 'المنتج / الخدمة المطلوبة',
    max_submissions_per_10min: 'أقصى عدد إرسال لكل شبكة خلال 10 دقائق', min_fill_ms: 'أقل زمن تعبئة (ملي ثانية)', duplicate_window_days: 'مدة كشف التكرار (أيام)', whatsapp_ref_days: 'صلاحية مرجع واتساب (أيام)',
    service_name: 'اسم الخدمة (عنوان بطاقة العرض)', internal_name: 'الاسم الداخلي', channel: 'القناة', destination: 'الوجهة', affiliate_code: 'كود المسوق', expires_at: 'ينتهي في', page: 'صفحة الهبوط', params: 'معاملات التتبع',
  };
  const labelOf = (k) => (LABELS[k] ? `${LABELS[k]} (${k})` : k);

  // ---------------- schema-driven form (JSON-schema subset used by the Hub) ----------------
  // get() returns the current value, set(v) stores it (undefined = remove).
  function field(schema, key, get, set, required) {
    schema = schema || {};
    const type = Array.isArray(schema.type) ? (schema.type.includes('string') ? 'string' : schema.type[0]) : schema.type;
    const hint = schema.description ? h('small', null, schema.description) : null;
    const title = labelOf(key) + (required ? ' *' : '');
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
      const inp = h('input', { type: 'number', value: get() == null ? '' : get(), min: schema.minimum, max: schema.maximum,
        oninput: () => set(inp.value === '' ? undefined : (type === 'integer' ? parseInt(inp.value, 10) : Number(inp.value))) });
      return h('label', { class: 'f' }, h('span', null, title), inp, hint);
    }
    if (type === 'string' || (!type && !schema.properties && !schema.items)) {
      if (!type && schema.type === undefined && !schema.maxLength && !schema.format) return jsonField(key, get, set, hint, title);
      const ltr = ['link', 'https', 'media', 'email', 'phone', 'slug', 'date_time'].includes(schema.format);
      if (schema.format === 'date_time') {
        const inp = h('input', { type: 'datetime-local', value: toLocalInput(get()), onchange: () => set(inp.value ? new Date(inp.value).toISOString() : undefined) });
        return h('label', { class: 'f' }, h('span', null, title), inp, hint);
      }
      const long = (schema.maxLength || 0) > 160;
      const inp = long
        ? h('textarea', { maxlength: schema.maxLength, oninput: () => set(inp.value === '' ? undefined : inp.value) })
        : h('input', { type: 'text', class: ltr ? 'ltr' : null, maxlength: schema.maxLength, oninput: () => set(inp.value === '' ? undefined : inp.value) });
      inp.value = get() == null ? '' : String(get());
      return h('label', { class: 'f' }, h('span', null, title), inp,
        schema.maxLength ? h('small', null, `${schema.description ? schema.description + ' · ' : ''}حتى ${schema.maxLength} حرف`) : hint);
    }
    if (type === 'object' && schema.properties) {
      const req = new Set(schema.required || []);
      const obj = () => { const v = get(); return v && typeof v === 'object' ? v : {}; };
      const fs = h('fieldset', null, h('legend', null, title));
      if (schema.description) fs.appendChild(h('small', { class: 'muted' }, schema.description));
      for (const [k, sub] of Object.entries(schema.properties)) {
        fs.appendChild(field(sub, k, () => obj()[k], (v) => {
          const o = { ...obj() };
          if (v === undefined || (typeof v === 'object' && v && !Array.isArray(v) && !Object.keys(v).length)) delete o[k]; else o[k] = v;
          set(Object.keys(o).length ? o : undefined);
        }, req.has(k)));
      }
      return fs;
    }
    if (type === 'array') {
      const box = h('fieldset', null, h('legend', null, title + (schema.maxItems ? ` (حتى ${schema.maxItems})` : '')));
      const list = h('div');
      const arr = () => (Array.isArray(get()) ? get() : []);
      const draw = () => {
        clear(list);
        arr().forEach((_, i) => {
          const tools = h('div', { class: 'row' }, h('strong', { class: 'small' }, `#${i + 1}`), h('span', { class: 'spacer' }),
            h('button', { type: 'button', class: 'btn sm', 'aria-label': 'تحريك لأعلى', onclick: () => move(i, -1) }, '↑'),
            h('button', { type: 'button', class: 'btn sm', 'aria-label': 'تحريك لأسفل', onclick: () => move(i, 1) }, '↓'),
            h('button', { type: 'button', class: 'btn sm danger', onclick: () => { const a = arr().slice(); a.splice(i, 1); set(a.length ? a : undefined); draw(); } }, 'حذف'));
          list.appendChild(h('div', { class: 'arr-item' }, tools, field(schema.items, `${key}[${i + 1}]`, () => arr()[i], (v) => { const a = arr().slice(); a[i] = v; set(a); })));
        });
      };
      const move = (i, d) => { const a = arr().slice(); const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; set(a); draw(); };
      const itemType = schema.items && (Array.isArray(schema.items.type) ? schema.items.type[0] : schema.items.type);
      box.append(list, h('button', { type: 'button', class: 'btn sm', onclick: () => {
        if (schema.maxItems && arr().length >= schema.maxItems) return toast('وصلت للحد الأعلى', true);
        set([...arr(), itemType === 'object' ? {} : itemType === 'integer' || itemType === 'number' ? 0 : '']); draw();
      } }, icon('plus'), 'إضافة عنصر'));
      draw();
      return box;
    }
    return jsonField(key, get, set, hint, title);
  }
  function jsonField(key, get, set, hint, title) {
    const ta = h('textarea', { class: 'code' });
    ta.value = get() === undefined ? '' : JSON.stringify(get(), null, 2);
    const err = h('small', { class: 'muted' });
    ta.addEventListener('input', () => {
      if (!ta.value.trim()) { set(undefined); err.textContent = ''; return; }
      try { set(JSON.parse(ta.value)); err.textContent = ''; } catch (_) { err.textContent = 'JSON غير صالح'; }
    });
    return h('label', { class: 'f' }, h('span', null, title || key), ta, err, hint);
  }
  const SI_PLAT = {
    tiktok: { label: 'TikTok', ar: 'تيك توك', c1: '#0f0f14', c2: '#25f4ee', glyph: '♪' },
    youtube: { label: 'YouTube', ar: 'يوتيوب', c1: '#c81e1e', c2: '#ff5a3c', glyph: '▶' },
    instagram: { label: 'Instagram', ar: 'إنستغرام', c1: '#7c3aed', c2: '#f59e0b', glyph: '◎' },
    reddit: { label: 'Reddit', ar: 'ريديت', c1: '#ea580c', c2: '#fbbf24', glyph: '◉' },
    linkedin: { label: 'LinkedIn', ar: 'لينكدإن', c1: '#0a66c2', c2: '#38bdf8', glyph: 'in' },
    people: { label: 'People', ar: 'الأشخاص', c1: '#6d28d9', c2: '#c084fc', glyph: '◍' },
    web: { label: 'Web', ar: 'الويب', c1: '#0f766e', c2: '#2dd4bf', glyph: '◎' },
    defi: { label: 'DeFi', ar: 'الرصد المالي', c1: '#b45309', c2: '#facc15', glyph: '◆' },
  };
  const siPlat = (k) => SI_PLAT[k] || SI_PLAT.web;
  const siFmt = (n) => { n = Number(n) || 0;
    if (Math.abs(n) >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
    if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    return num(Math.round(n)); };
  const SI_METRICS = [['views', 'مشاهدة', 'eye'], ['likes', 'إعجاب', 'trending-up'],
    ['comments', 'تعليق', 'message-2'], ['shares', 'مشاركة', 'send'],
    ['followers', 'متابع', 'users'], ['following', 'يتابع', 'user-check'],
    ['posts', 'منشور', 'layout-grid'], ['tvl', 'TVL $', 'coins'], ['price', 'السعر $', 'cash']];
  function siMetricChips(metrics, max) {
    const rows = SI_METRICS.filter(([k]) => metrics && metrics[k] != null).slice(0, max || 5);
    if (!rows.length) return null;
    return h('div', { class: 'si-metrics' }, rows.map(([k, label, ic]) =>
      h('span', { class: 'si-metric', title: label }, icon(ic), h('b', null, siFmt(metrics[k])), h('small', null, label))));
  }
  // Log-scale engagement bars: views dwarf likes, linear bars would hide them.
  function siEngagement(metrics, color) {
    const rows = SI_METRICS.filter(([k]) => metrics && metrics[k] > 0 && k !== 'price').slice(0, 4);
    if (rows.length < 2) return null;
    const top = Math.max(...rows.map(([k]) => Math.log10(metrics[k] + 1)));
    return h('div', { class: 'si-chart', 'aria-label': 'مؤشرات التفاعل' }, rows.map(([k, label]) =>
      h('div', { class: 'si-chart-row' }, h('small', null, label),
        h('span', { class: 'si-chart-track' }, h('span', { style: `width:${Math.max(4, Math.round(Math.log10(metrics[k] + 1) / top * 100))}%;background:${color}` })),
        h('b', null, siFmt(metrics[k])))));
  }
  const siMedia=(u)=>u?'/api/app/verify/media?u='+encodeURIComponent(u):null;
  function siCover(item, platform, big) {
    const p = siPlat(platform);
    const box = h('div', { class: 'si-cover' + (big ? ' big' : ''), style: `background:linear-gradient(135deg,${p.c1},${p.c2})` },
      h('span', { class: 'si-glyph', 'aria-hidden': 'true' }, p.glyph),
      h('span', { class: 'si-cover-plat' }, p.label));
    const src = item && (item.image || item.cover || item.avatar);
    if (item && item.video && big) { const v = h('video', { src: siMedia(item.video), poster: siMedia(src), controls: true, preload: 'metadata', playsinline: true });
      v.addEventListener('error', () => v.remove()); box.insertBefore(v, box.firstChild); }
    else if (src) { const img = h('img', { src: siMedia(src), alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
      img.addEventListener('error', () => img.remove()); box.insertBefore(img, box.firstChild); }
    if (item && (item.video || item.url) && !big) box.appendChild(h('span', { class: 'si-play', 'aria-hidden': 'true' }, '▶'));
    if (item && item.duration) box.appendChild(h('span', { class: 'si-dur' }, Math.floor(item.duration / 60) + ':' + String(Math.round(item.duration % 60)).padStart(2, '0')));
    return box;
  }
  function siItemCard(item, platform) {
    const p = siPlat(platform);
    return h('article', { class: 'si-item' }, siCover(item, platform),
      h('div', { class: 'si-item-body' },
        item.author || item.handle ? h('div', { class: 'si-author' },
          item.avatar ? (() => { const a = h('img', { src: siMedia(item.avatar), alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
            a.addEventListener('error', () => a.remove()); return a; })() : h('span', { class: 'si-ava', style: `background:${p.c1}` }, (item.author || p.label).slice(0, 1)),
          h('span', null, h('b', null, item.author || item.handle), item.handle ? h('small', null, ' @' + item.handle) : null)) : null,
        h('p', { class: 'si-item-title' }, item.title || item.text || '—'),
        siMetricChips(item.metrics, 4), siEngagement(item.metrics, p.c1),
        item.url ? h('a', { class: 'si-src', href: item.url, target: '_blank', rel: 'noopener noreferrer' }, icon('external-link'), 'فتح المصدر') : null));
  }
  function siResultCard(r, onOpen) {
    const p = siPlat(r.platform); const n = r.normalized || {};
    const items = n.items || [];
    const head = items[0] || { title: r.title, text: r.summary, image: n.cover, avatar: n.avatar, url: r.source_url, metrics: n.metrics || {} };
    return h('article', { class: 'si-result' }, siCover(head, r.platform, true),
      h('div', { class: 'si-result-body' },
        h('div', { class: 'si-result-meta' },
          h('span', { class: 'si-chip', style: `background:${p.c1}` }, p.label),
          h('span', { class: 'muted small' }, (n.item_count || items.length || 1) + ' عنصر · ' + fmtDate(r.fetched_at)),
          h('span', { class: 'mono small muted' }, r.ref)),
        h('h4', null, r.title || head.title || 'نتيجة تحقق'),
        r.summary && r.summary !== r.title ? h('p', { class: 'si-summary' }, r.summary) : null,
        siMetricChips(n.metrics || head.metrics, 5),
        siEngagement(n.metrics || head.metrics, p.c1),
        items.length > 1 ? (() => { let page = 0; const per = 4; const rest = items.slice(1);
          const wrap = h('div', { class: 'si-inline-items' });
          const render = () => { clear(wrap); const pages = Math.ceil(rest.length / per);
            wrap.appendChild(h('div', { class: 'si-thumbs big' }, rest.slice(page * per, page * per + per).map(it =>
              h('button', { class: 'si-thumb-btn', type: 'button', title: it.title || it.text || '', onclick: () => onOpen(r) }, siCover(it, r.platform)))));
            wrap.appendChild(h('div', { class: 'si-pager' },
              h('button', { class: 'btn sm', type: 'button', disabled: page === 0, onclick: () => { page--; render(); } }, 'السابق'),
              h('span', { class: 'small muted' }, `${items.length} عنصرًا · صفحة ${page + 1} من ${pages}`),
              h('button', { class: 'btn sm', type: 'button', disabled: page >= pages - 1, onclick: () => { page++; render(); } }, 'التالي'))); };
          render(); return wrap; })() : null,
        h('div', { class: 'si-actions' },
          h('button', { class: 'btn sm primary', type: 'button', onclick: () => onOpen(r) }, icon('eye'), 'عرض كل العناصر'),
          r.source_url ? h('a', { class: 'btn sm', href: r.source_url, target: '_blank', rel: 'noopener noreferrer' }, icon('external-link'), 'المصدر') : null)));
  }
  // True pagination (owner 6.167): a page replaces the previous one instead of
  // "load more" stacking cards endlessly down the page.
  function siPaged(items, per, cls, renderItem, unit) {
    let page = 0; const wrap = h('div', null);
    const render = () => { clear(wrap); const pages = Math.max(1, Math.ceil(items.length / per));
      page = Math.min(page, pages - 1);
      wrap.appendChild(h('div', { class: cls }, items.slice(page * per, page * per + per).map(renderItem)));
      if (pages > 1) wrap.appendChild(h('div', { class: 'si-pager' },
        h('button', { class: 'btn sm', type: 'button', disabled: page === 0,
          onclick: () => { page--; render(); wrap.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, 'السابق'),
        h('span', { class: 'small muted' }, `صفحة ${page + 1} من ${pages} · ${items.length} ${unit}`),
        h('button', { class: 'btn sm primary', type: 'button', disabled: page >= pages - 1,
          onclick: () => { page++; render(); wrap.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, 'التالي'))); };
    render(); return wrap;
  }

  /* ---- Google Business reputation (سمعة قوقل) — identical page, place,
     buttons and workflow in admin and tenant panels; only the API base
     and the data/plan differ. No reply publishes without approval
     unless the owner explicitly enabled auto-reply rules. ---- */
  /* Locked plan (starter/trial): read-only sample preview of every tab
   * with labelled sample data and a clear upgrade path. No connection
   * and no real action — the server keeps those module-gated. */
  async function viewReputationPreview() {
    const p = await api('GET', '/api/app/reputation/preview');
    const main = shellM('سمعة قوقل', null);
    main.querySelector('.page-pretitle').textContent = 'Google Business · سمعة قوقل · معاينة';
    const t = p.totals || {};
    const body = h('div', null);
    let tab = 'overview';
    const render = () => {
      const cur = (p.tabs || []).find(x => x.key === tab) || {};
      clear(body).append(
        h('section', { class: 'card' }, h('h3', null, cur.label || ''),
          h('p', { class: 'muted' }, cur.desc || ''),
          tab === 'overview' ? h('div', { class: 'kpi-grid' },
            kpi({ title: 'متوسط التقييم (عينة)', ic: 'award', value: num(t.avg_rating || 0), small: `${num(t.reviews || 0)} تقييمًا` }),
            kpi({ title: 'بانتظار الاعتماد (عينة)', ic: 'clock', value: num(t.awaiting_approval || 0), small: 'مسودات رد جاهزة' }),
            kpi({ title: 'حوادث خطيرة (عينة)', ic: 'alert-triangle', value: num(t.critical || 0), small: 'تحتاج تدخلًا فوريًا' })) : null,
          tab === 'reviews' ? h('div', null, (p.sample_reviews || []).map(r =>
            h('div', { class: 'card' }, h('b', null, `${r.author} · ${'★'.repeat(r.rating)}`),
              h('p', null, r.text),
              h('p', { class: 'muted' }, `مسودة الرد (عينة): ${r.draft}`),
              h('button', { class: 'btn sm', type: 'button', disabled: true }, 'اعتماد الرد — بعد الترقية')))) : null,
          h('p', { class: 'small muted' }, 'هذه معاينة ببيانات عينة موسومة؛ لا ربط ولا إجراءات حقيقية قبل الترقية.')));
    };
    const tabBar = h('div', { class: 'row', role: 'tablist', 'aria-label': 'أقسام السمعة — معاينة' },
      (p.tabs || []).map(x => h('button', { class: 'btn sm' + (x.key === tab ? ' primary' : ''),
        type: 'button', role: 'tab', 'aria-selected': x.key === tab ? 'true' : 'false', 'data-tab': x.key,
        onclick: () => { tab = x.key;
          tabBar.querySelectorAll('[data-tab]').forEach(b => {
            b.classList.toggle('primary', b.dataset.tab === x.key);
            b.setAttribute('aria-selected', b.dataset.tab === x.key ? 'true' : 'false'); });
          render(); } }, x.label)));
    main.append(
      h('div', { class: 'card locked-hero' },
        h('span', { class: 'badge warn' }, 'معاينة'),
        h('h2', null, 'سمعة قوقل تبدأ من الباقة المتوسطة'),
        h('p', null, p.note_ar || ''),
        h('div', { class: 'row', style: 'justify-content:center;margin-top:16px' },
          h('a', { class: 'btn primary', href: '#/billing' }, icon('award'), 'عرض الباقات والترقية'))),
      tabBar, body);
    render();
    return null;
  }
  async function viewReputation() {
    if (moduleEnabled('reputation') === false) return viewReputationPreview();
    dirtyCheck = null;
    const API = '/api/app/reputation';
    const [ov, conn, locs, branches] = await Promise.all([
      api('GET', API + '/overview'), api('GET', API + '/connection'),
      api('GET', API + '/locations'), api('GET', API + '/branches')]);
    const main = shellM('سمعة قوقل', null);
    main.querySelector('.page-pretitle').textContent = 'Google Business · سمعة قوقل';
    const t = ov.totals || {};
    const c = conn.connection || {};
    const stars = (n) => '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n);
    const statusAr = { none: 'بلا رد', draft: 'مسودة', pending_approval: 'بانتظار الاعتماد',
      approved: 'معتمد — بانتظار قوقل', published: 'منشور', failed: 'فشل النشر',
      scheduled: 'مجدول', unanswered: 'بلا إجابة', answered: 'تمت الإجابة',
      not_connected: 'غير مربوط', connected: 'مربوط', expired: 'انتهت الصلاحية — أعد الربط',
      pending_approval_conn: 'بانتظار موافقة قوقل', manual: 'يدوي' };
    const sevAr = { normal: 'عادي', high: 'مرتفع', critical: 'حادثة خطيرة' };
    // connection card: one-step connect + honest state + manual fallback
    const connCard = h('section', { class: 'card' },
      h('div', { class: 'card-head' }, h('h3', null, icon('world'), ' ربط قوقل'),
        h('span', { class: 'badge' + (c.status === 'connected' ? ' ok' : c.status === 'expired' ? ' bad' : ' warn') },
          statusAr[c.status] || c.status)),
      h('p', { class: 'muted' }, c.google_configured
        ? (c.status === 'connected'
          ? `مربوط${c.google_account_email ? ' بحساب ' + c.google_account_email : ''} · آخر مزامنة: ${c.last_sync_at ? fmtDate(c.last_sync_at) : '—'} · التنبيهات: ${c.notifications_mode === 'pubsub' ? 'فورية (Pub/Sub)' : 'استطلاع ذكي بحدود الحصة'}`
          : 'اربط بخطوة واحدة: سجّل دخولك بقوقل واختر منشأتك من قائمة حسابك، بلا أي معرفات. نكتشف الفروع ونطابقها بفروع Orbit، وأول مزامنة تجلب التقييمات والصور والمنشورات والساعات.')
        : 'الربط الحي غير مهيأ بعد من إدارة المنصة (موافقة Google على المشروع ومفاتيح OAuth في الخادم). حتى يكتمل: الاستيراد اليدوي وCSV ورابط طلب التقييم وQR والمسودات والتحليل والتقارير تعمل كلها من اليوم الأول، ولا يُنشر شيء على قوقل قبل الربط.'),
      h('ol', { class: 'small muted' }, (conn.connect_steps || []).map(s => h('li', null, s))),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', type: 'button', onclick: async () => {
          try { const x = await api('POST', API + '/connection/connect-url'); location.href = x.url; }
          catch (e) { toast(errText(e), true); } } },
          icon('plug'), c.status === 'expired' ? 'أعد ربط قوقل بخطوة واحدة' : 'اربط قوقل بخطوة واحدة'),
        c.status === 'connected' ? h('button', { class: 'btn', type: 'button', onclick: async () => {
          try { const x = await api('POST', API + '/sync');
            toast(`اكتملت المزامنة: ${x.locations} فرعًا، ${x.reviews_imported} تقييمًا جديدًا`); route(); }
          catch (e) { toast(errText(e), true); } } }, icon('refresh'), 'مزامنة الآن') : null,
        c.status === 'connected' ? h('button', { class: 'btn', type: 'button', onclick: async () => {
          try { await api('POST', API + '/connection/disconnect'); toast('فُصل ربط قوقل؛ بياناتك المحلية محفوظة.'); route(); }
          catch (e) { toast(errText(e), true); } } }, icon('x'), 'فصل الربط') : null));
    // review-request link + QR (works from day one)
    const linkIn = h('input', { type: 'url', dir: 'ltr', value: c.review_link || '',
      placeholder: 'https://g.page/r/.../review', 'aria-label': 'رابط طلب التقييم' });
    const qrBox = h('div', { class: 'row' });
    const loadQr = async () => {
      clear(qrBox);
      try {
        const x = await api('GET', API + '/review-qr');
        if (x.qr) qrBox.appendChild(h('img', { src: x.qr, alt: 'QR طلب التقييم', width: 160, height: 160 }));
        else qrBox.appendChild(h('span', { class: 'muted small' }, 'احفظ رابط طلب التقييم ليظهر QR جاهز للطباعة.'));
      } catch (e) { qrBox.appendChild(errBox(e)); }
    };
    const linkCard = h('section', { class: 'card' },
      h('div', { class: 'card-head' }, h('h3', null, icon('copy'), ' اطلب تقييمًا من عملائك')),
      h('p', { class: 'muted' }, 'رابط مراجعة قوقل الخاص بمنشأتك + QR للكاونتر والفواتير. يعمل فورًا حتى قبل اكتمال الربط الحي.'),
      h('div', { class: 'row' }, linkIn,
        h('button', { class: 'btn primary', type: 'button', onclick: async () => {
          try { await api('POST', API + '/connection/review-link', { review_link: linkIn.value.trim() });
            toast('حُفظ رابط طلب التقييم.'); loadQr(); }
          catch (e) { toast(errText(e), true); } } }, icon('check'), 'حفظ')),
      qrBox);
    loadQr();
    const kpis = h('div', { class: 'kpi-grid' },
      kpi({ title: 'متوسط التقييم', ic: 'award', value: num(t.avg_rating || 0), small: `${num(t.reviews || 0)} تقييمًا` }),
      kpi({ title: 'بانتظار الاعتماد', ic: 'clock', value: num(t.awaiting_approval || 0), small: 'مسودات رد جاهزة' }),
      kpi({ title: 'حوادث خطيرة', ic: 'alert-triangle', value: num(t.critical || 0), small: 'تحتاج تدخلًا فوريًا' }),
      kpi({ title: 'قالوا لن يعودوا', ic: 'users', value: num(t.wont_return || 0), small: 'فرصة استرجاع' }),
      kpi({ title: 'تنبيهات غير مقروءة', ic: 'bell', value: num(ov.unread_alerts || 0), small: 'في تبويب التنبيهات' }));
    const body = h('div', null);
    const TABS = [['overview', 'نظرة عامة'], ['reviews', 'التقييمات والردود'],
      ['analysis', 'الشكاوى والتحليل'], ['posts', 'منشورات قوقل'],
      ['profile', 'ملف المنشأة والفروع'], ['qa', 'الأسئلة والأجوبة'],
      ['alerts', 'التنبيهات'], ['settings', 'إعدادات الرد والقوالب'],
      ['reports', 'التقارير والتدقيق']];
    let tab = 'overview';
    const tabBar = h('div', { class: 'row', role: 'tablist', 'aria-label': 'أقسام السمعة' },
      TABS.map(([k, label]) => h('button', { class: 'btn sm' + (k === tab ? ' primary' : ''),
        type: 'button', role: 'tab', 'aria-selected': k === tab ? 'true' : 'false', 'data-tab': k,
        onclick: () => { tab = k;
          tabBar.querySelectorAll('[data-tab]').forEach(b => {
            b.classList.toggle('primary', b.dataset.tab === k);
            b.setAttribute('aria-selected', b.dataset.tab === k ? 'true' : 'false'); });
          render(); } }, label)));
    const table = (heads, rows) => h('div', { class: 'table-wrap' },
      h('table', { class: 'cards' }, h('thead', null, h('tr', null, heads.map(x => h('th', null, x)))),
        h('tbody', null, rows.length ? rows
          : [h('tr', null, h('td', { colspan: heads.length }, 'لا توجد بيانات بعد'))])));
    async function render() {
      clear(body).appendChild(h('p', { class: 'muted' }, 'جار التحميل…'));
      try {
        if (tab === 'overview') {
          const dist = (ov.distribution || []).map(d =>
            h('div', { class: 'row' }, h('span', null, stars(d.rating)),
              h('span', { class: 'badge' }, num(d.n))));
          clear(body).append(
            h('section', { class: 'card' }, h('h3', null, 'توزيع النجوم'), dist.length ? dist : h('p', { class: 'muted' }, 'لا تقييمات بعد. استورد أول دفعة من تبويب التقييمات.')),
            h('section', { class: 'card' }, h('h3', null, 'مقارنة الفروع'),
              table(['الفرع', 'فرع Orbit', 'التقييم', 'التقييمات', 'التوثيق', 'المطابقة'],
                (ov.branches || []).map(b => h('tr', null,
                  h('td', { 'data-label': 'الفرع' }, b.name),
                  h('td', { 'data-label': 'فرع Orbit' }, b.branch_name || '—'),
                  h('td', { 'data-label': 'التقييم' }, num(b.avg_rating || b.rating || 0)),
                  h('td', { 'data-label': 'التقييمات' }, num(b.imported_reviews || b.reviews_count || 0)),
                  h('td', { 'data-label': 'التوثيق' }, b.verification_status === 'verified' ? 'موثّق' : 'غير مؤكد'),
                  h('td', { 'data-label': 'المطابقة' }, { confirmed: 'مؤكدة', suggested: 'مقترحة — أكّدها', unmatched: 'غير مربوطة' }[b.match_status] || b.match_status))))));
        } else if (tab === 'reviews') {
          const data = await api('GET', API + '/reviews');
          const authorIn = h('input', { type: 'text', placeholder: 'اسم العميل', 'aria-label': 'اسم العميل' });
          const ratingIn = h('select', { 'aria-label': 'النجوم' },
            [5, 4, 3, 2, 1].map(n => h('option', { value: n }, n + ' نجوم')));
          const textIn = h('textarea', { placeholder: 'نص التقييم كما ظهر في قوقل', 'aria-label': 'نص التقييم' });
          const csvIn = h('textarea', { dir: 'ltr', placeholder: 'author,rating,text', 'aria-label': 'استيراد CSV' });
          const locSel = h('select', { 'aria-label': 'الفرع' },
            [h('option', { value: '' }, 'بدون فرع محدد'),
             ...(locs.items || []).map(l => h('option', { value: l.id }, l.name))]);
          const importCard = h('section', { class: 'card' },
            h('h3', null, icon('upload'), ' استيراد يدوي (يعمل قبل موافقة قوقل)'),
            h('div', { class: 'form-grid' }, authorIn, ratingIn, locSel, textIn),
            h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: async () => {
              try { await api('POST', API + '/reviews/import', { items: [{
                author_name: authorIn.value, rating: Number(ratingIn.value),
                text: textIn.value, location_id: locSel.value || null }] });
                toast('استُورد التقييم ووُلّدت مسودة رد بانتظار اعتمادك.'); route(); }
              catch (e) { toast(errText(e), true); } } }, icon('plus'), 'استيراد تقييم')),
            h('h4', null, 'أو استيراد CSV'), csvIn,
            h('button', { class: 'btn', type: 'button', onclick: async () => {
              try { const x = await api('POST', API + '/reviews/import',
                { csv: csvIn.value, location_id: locSel.value || null });
                toast(`استُورد ${x.created} تقييمًا.`); route(); }
              catch (e) { toast(errText(e), true); } } }, icon('upload'), 'استيراد CSV'));
          const cards = (data.items || []).map(r => {
            const replyTa = h('textarea', { 'aria-label': 'مسودة الرد' });
            replyTa.value = r.reply_text || '';
            return h('article', { class: 'card' },
              h('div', { class: 'row' }, h('b', null, r.author_name || 'عميل'),
                h('span', null, stars(r.rating)),
                h('span', { class: 'badge' + (r.severity === 'critical' ? ' bad' : r.severity === 'high' ? ' warn' : '') }, sevAr[r.severity] || r.severity),
                r.wont_return ? h('span', { class: 'badge bad' }, 'لن يعود') : null,
                h('span', { class: 'badge' }, statusAr[r.reply_status] || r.reply_status),
                h('span', { class: 'small muted' }, (r.location_name || '') + ' · ' + fmtDate(r.reviewed_at))),
              h('p', null, r.text || '—'),
              (r.areas || []).length ? h('p', { class: 'small muted' },
                'مجالات الشكوى: ' + r.areas.map(a => a.label).join('، ')
                + ((r.staff_mentions || []).length ? ' · موظفون بالاسم: ' + r.staff_mentions.join('، ') : '')) : null,
              h('label', { class: 'f' }, h('span', null, 'مسودة الرد (مصدرها: '
                + ({ template: 'قالب', generated: 'توليد بنبرتك', manual: 'يدوي', auto: 'تلقائي بقواعدك' }[r.reply_source] || '—') + ')'), replyTa),
              h('div', { class: 'row' },
                h('button', { class: 'btn sm', type: 'button', onclick: async () => {
                  try { await api('PATCH', API + '/reviews/' + r.id + '/reply', { text: replyTa.value });
                    toast('حُفظت المسودة بانتظار الاعتماد.'); route(); }
                  catch (e) { toast(errText(e), true); } } }, icon('check'), 'حفظ المسودة'),
                h('button', { class: 'btn sm', type: 'button', onclick: async () => {
                  try { await api('POST', API + '/reviews/' + r.id + '/regenerate');
                    toast('وُلّدت مسودة جديدة بنبرتك وقوالبك.'); route(); }
                  catch (e) { toast(errText(e), true); } } }, icon('sparkles'), 'توليد مسودة'),
                h('button', { class: 'btn sm primary', type: 'button', onclick: async () => {
                  try { await api('PATCH', API + '/reviews/' + r.id + '/reply', { text: replyTa.value });
                    const x = await api('POST', API + '/reviews/' + r.id + '/approve');
                    toast(x.published ? 'اعتُمد الرد ونُشر على قوقل.' : (x.note || 'اعتُمد الرد.')); route(); }
                  catch (e) { toast(errText(e), true); } } }, icon('check'), 'اعتماد ونشر')));
          });
          clear(body).append(importCard,
            cards.length ? cards : h('section', { class: 'card' },
              h('p', { class: 'muted' }, 'لا تقييمات بعد. اربط قوقل أو استورد يدويًا لتبدأ المسودات والتحليل.')));
        } else if (tab === 'analysis') {
          clear(body).append(
            h('section', { class: 'card' }, h('h3', null, 'مجالات الشكاوى'),
              table(['المجال', 'عدد التقييمات', 'متوسط النجوم'],
                (ov.areas || []).map(a => h('tr', null, h('td', null, a.label),
                  h('td', null, num(a.n)), h('td', null, num(a.avg_rating)))))),
            h('section', { class: 'card' }, h('h3', null, 'موظفون ذُكروا بالاسم'),
              table(['الموظف', 'مرات الذكر', 'متوسط النجوم'],
                (ov.staff || []).map(s => h('tr', null, h('td', null, s.name),
                  h('td', null, num(s.mentions)), h('td', null, num(s.avg_rating)))))),
            h('section', { class: 'card' }, h('h3', null, 'الحوادث الخطيرة ولن يعودوا'),
              h('p', null, `حوادث خطيرة: ${num(t.critical || 0)} · قالوا لن يعودوا: ${num(t.wont_return || 0)} · بلا رد: ${num(t.no_reply || 0)}`),
              h('p', { class: 'muted small' }, 'التفاصيل في تبويب التقييمات مع تصنيف الخطورة ومجالات الشكوى لكل تقييم.')));
        } else if (tab === 'posts') {
          const data = await api('GET', API + '/posts');
          const titleIn = h('input', { type: 'text', placeholder: 'عنوان المنشور', 'aria-label': 'العنوان' });
          const bodyIn = h('textarea', { placeholder: 'نص المنشور كما سيظهر في قوقل', 'aria-label': 'النص' });
          const photoIn = h('input', { type: 'url', dir: 'ltr', placeholder: 'رابط صورة https://', 'aria-label': 'الصورة' });
          const ctaSel = h('select', { 'aria-label': 'زر الإجراء' },
            [['', 'بدون زر'], ['learn_more', 'اعرف المزيد'], ['call', 'اتصل'], ['book', 'احجز'],
             ['order', 'اطلب'], ['shop', 'تسوّق'], ['sign_up', 'سجّل']]
              .map(([v, l]) => h('option', { value: v }, l)));
          const ctaUrlIn = h('input', { type: 'url', dir: 'ltr', placeholder: 'رابط الزر', 'aria-label': 'رابط الزر' });
          const whenIn = h('input', { type: 'datetime-local', 'aria-label': 'موعد الجدولة' });
          const allIn = h('input', { type: 'checkbox' });
          const locSel = h('select', { 'aria-label': 'الفرع' },
            [h('option', { value: '' }, 'اختر فرعًا'),
             ...(locs.items || []).map(l => h('option', { value: l.id }, l.name))]);
          clear(body).append(
            h('section', { class: 'card' }, h('h3', null, icon('speakerphone'), ' منشور قوقل جديد'),
              h('div', { class: 'form-grid' }, titleIn, locSel, bodyIn, photoIn, ctaSel, ctaUrlIn, whenIn,
                h('label', { class: 'row' }, allIn, 'كل الفروع')),
              h('div', { class: 'row' },
                h('button', { class: 'btn', type: 'button', onclick: async () => {
                  try { await api('POST', API + '/posts', { title: titleIn.value, body: bodyIn.value,
                    photo_url: photoIn.value, cta_type: ctaSel.value || null, cta_url: ctaUrlIn.value,
                    location_id: locSel.value || null, apply_all_locations: allIn.checked,
                    status: 'draft' }); toast('حُفظت مسودة المنشور.'); route(); }
                  catch (e) { toast(errText(e), true); } } }, icon('check'), 'حفظ مسودة'),
                h('button', { class: 'btn primary', type: 'button', onclick: async () => {
                  try { await api('POST', API + '/posts', { title: titleIn.value, body: bodyIn.value,
                    photo_url: photoIn.value, cta_type: ctaSel.value || null, cta_url: ctaUrlIn.value,
                    location_id: locSel.value || null, apply_all_locations: allIn.checked,
                    status: whenIn.value ? 'scheduled' : 'pending_approval',
                    scheduled_at: whenIn.value ? new Date(whenIn.value).toISOString() : null });
                    toast(whenIn.value ? 'جُدول المنشور بانتظار اعتمادك.' : 'المنشور بانتظار اعتمادك.'); route(); }
                  catch (e) { toast(errText(e), true); } } }, icon('calendar'), 'جدولة / إرسال للاعتماد'))),
            h('section', { class: 'card' }, h('h3', null, 'المنشورات'),
              table(['العنوان', 'الفرع', 'الحالة', 'الموعد', 'إجراء'],
                (data.items || []).map(p => h('tr', null,
                  h('td', null, p.title || (p.body || '').slice(0, 60)),
                  h('td', null, p.apply_all_locations ? 'كل الفروع' : (p.location_name || '—')),
                  h('td', null, statusAr[p.status] || p.status),
                  h('td', null, p.scheduled_at ? fmtDate(p.scheduled_at) : '—'),
                  h('td', null, p.status !== 'published' ? h('button', { class: 'btn sm primary', type: 'button',
                    onclick: async () => {
                      try { const x = await api('POST', API + '/posts/' + p.id + '/approve');
                        toast(x.published ? 'اعتُمد المنشور ونُشر على قوقل.' : (x.note || 'اعتُمد المنشور.')); route(); }
                      catch (e) { toast(errText(e), true); } } }, icon('check'), 'اعتماد') : '—'))))));
        } else if (tab === 'profile') {
          const cards = (locs.items || []).map(l => {
            const phoneIn = h('input', { type: 'tel', dir: 'ltr', value: l.phone || '', 'aria-label': 'الهاتف' });
            const webIn = h('input', { type: 'url', dir: 'ltr', value: l.website || '', 'aria-label': 'الموقع' });
            const descIn = h('textarea', { 'aria-label': 'الوصف' }); descIn.value = l.description || '';
            const hoursIn = h('textarea', { dir: 'ltr', 'aria-label': 'ساعات الدوام JSON' });
            hoursIn.value = JSON.stringify(l.hours || {}, null, 1);
            const allIn = h('input', { type: 'checkbox' });
            const branchSel = h('select', { 'aria-label': 'فرع Orbit المقابل' },
              [h('option', { value: '' }, 'غير مربوط'),
               ...(branches.items || []).map(b => h('option', { value: b.id }, b.name))]);
            branchSel.value = l.branch_id || '';
            return h('article', { class: 'card' },
              h('div', { class: 'row' }, h('b', null, l.name),
                h('span', { class: 'badge' + (l.verification_status === 'verified' ? ' ok' : ' warn') },
                  l.verification_status === 'verified' ? 'موثّق في قوقل' : 'التوثيق غير مؤكد'),
                h('span', { class: 'badge' }, { confirmed: 'مطابقة مؤكدة', suggested: `مطابقة مقترحة ${l.match_score || ''}% — أكّدها بنقرة`, unmatched: 'غير مربوط بفرع' }[l.match_status] || l.match_status),
                h('span', { class: 'small muted' }, l.address || '')),
              h('div', { class: 'form-grid' },
                h('label', { class: 'f' }, h('span', null, 'الهاتف'), phoneIn),
                h('label', { class: 'f' }, h('span', null, 'الموقع'), webIn),
                h('label', { class: 'f' }, h('span', null, 'الوصف'), descIn),
                h('label', { class: 'f' }, h('span', null, 'ساعات الدوام (JSON)'), hoursIn),
                h('label', { class: 'f' }, h('span', null, 'فرع Orbit المقابل'), branchSel),
                h('label', { class: 'row' }, allIn, 'تطبيق الهاتف والموقع والوصف والدوام على كل الفروع')),
              (l.photos || []).length ? h('p', { class: 'small muted' }, `صور الملف: ${l.photos.length}`) : null,
              h('div', { class: 'row' },
                h('button', { class: 'btn primary', type: 'button', onclick: async () => {
                  try { let hours; try { hours = JSON.parse(hoursIn.value || '{}'); }
                    catch (_) { toast('ساعات الدوام JSON غير صالح.', true); return; }
                    const x = await api('PATCH', API + '/locations/' + l.id, {
                      phone: phoneIn.value, website: webIn.value, description: descIn.value,
                      hours, apply_all_locations: allIn.checked });
                    toast(x.note || 'حُفظ الملف.'); route(); }
                  catch (e) { toast(errText(e), true); } } }, icon('check'), 'حفظ الملف'),
                h('button', { class: 'btn', type: 'button', onclick: async () => {
                  try { await api('POST', API + '/locations/' + l.id + '/match',
                      { branch_id: branchSel.value || null });
                    toast('حُفظت مطابقة الفرع.'); route(); }
                  catch (e) { toast(errText(e), true); } } }, icon('link'), 'تأكيد المطابقة')));
          });
          const nameIn = h('input', { type: 'text', placeholder: 'اسم الفرع', 'aria-label': 'اسم الفرع' });
          const addrIn = h('input', { type: 'text', placeholder: 'العنوان', 'aria-label': 'العنوان' });
          clear(body).append(
            h('section', { class: 'card' }, h('h3', null, icon('plus'), ' إضافة فرع يدويًا'),
              h('div', { class: 'row' }, nameIn, addrIn,
                h('button', { class: 'btn primary', type: 'button', onclick: async () => {
                  try { await api('POST', API + '/locations', { name: nameIn.value, address: addrIn.value });
                    toast('أُضيف الفرع واقتُرحت مطابقته بفروع Orbit.'); route(); }
                  catch (e) { toast(errText(e), true); } } }, icon('plus'), 'إضافة'))),
            cards.length ? cards : h('section', { class: 'card' },
              h('p', { class: 'muted' }, 'لا فروع بعد. اربط قوقل لاكتشافها تلقائيًا أو أضفها يدويًا.')));
        } else if (tab === 'qa') {
          const data = await api('GET', API + '/qa');
          const qIn = h('input', { type: 'text', placeholder: 'سؤال عميل على ملف قوقل', 'aria-label': 'السؤال' });
          clear(body).append(
            h('section', { class: 'card' }, h('h3', null, icon('message-2'), ' الأسئلة والأجوبة'),
              h('p', { class: 'muted small' }, 'إضافة على نمط Orbit: أسئلة ملف قوقل وإجاباتها باعتمادك قبل أي نشر.'),
              h('div', { class: 'row' }, qIn, h('button', { class: 'btn primary', type: 'button', onclick: async () => {
                try { await api('POST', API + '/qa', { question: qIn.value }); toast('أُضيف السؤال.'); route(); }
                catch (e) { toast(errText(e), true); } } }, icon('plus'), 'إضافة سؤال'))),
            ...(data.items || []).map(q => {
              const aTa = h('textarea', { 'aria-label': 'الإجابة' }); aTa.value = q.answer || '';
              return h('article', { class: 'card' },
                h('div', { class: 'row' }, h('b', null, q.question),
                  h('span', { class: 'badge' }, statusAr[q.status] || q.status)),
                aTa,
                h('div', { class: 'row' },
                  h('button', { class: 'btn sm', type: 'button', onclick: async () => {
                    try { await api('PATCH', API + '/qa/' + q.id, { answer: aTa.value });
                      toast('حُفظت الإجابة بانتظار الاعتماد.'); route(); }
                    catch (e) { toast(errText(e), true); } } }, icon('check'), 'حفظ إجابة'),
                  h('button', { class: 'btn sm primary', type: 'button', onclick: async () => {
                    try { const x = await api('PATCH', API + '/qa/' + q.id, { answer: aTa.value, approve: true });
                      toast(x.note || 'اعتُمدت الإجابة.'); route(); }
                    catch (e) { toast(errText(e), true); } } }, icon('check'), 'اعتماد')));
            }));
        } else if (tab === 'alerts') {
          const data = await api('GET', API + '/alerts');
          clear(body).append(h('section', { class: 'card' },
            h('div', { class: 'row' }, h('h3', null, icon('bell'), ' التنبيهات'),
              h('button', { class: 'btn sm', type: 'button', onclick: async () => {
                try { await api('POST', API + '/alerts/read', {}); route(); }
                catch (e) { toast(errText(e), true); } } }, icon('checks'), 'تعليم الكل كمقروء')),
            table(['التنبيه', 'الخطورة', 'الوقت', 'الحالة'],
              (data.items || []).map(a => h('tr', null,
                h('td', null, h('b', null, a.title), h('div', { class: 'small muted' }, a.body || '')),
                h('td', null, sevAr[a.severity] || a.severity),
                h('td', null, fmtDate(a.created_at)),
                h('td', null, a.read_at ? 'مقروء' : 'جديد'))))));
        } else if (tab === 'settings') {
          const [st, tpl] = await Promise.all([api('GET', API + '/settings'), api('GET', API + '/templates')]);
          const s = st.settings || {};
          const toneSel = h('select', { 'aria-label': 'النبرة' },
            [['warm', 'دافئة'], ['formal', 'رسمية'], ['brief', 'مختصرة'], ['apologetic', 'اعتذارية']]
              .map(([v, l]) => h('option', { value: v }, l)));
          toneSel.value = s.tone || 'warm';
          const dialectSel = h('select', { 'aria-label': 'اللهجة' },
            [['saudi', 'سعودية'], ['fusha', 'فصحى'], ['en', 'English']]
              .map(([v, l]) => h('option', { value: v }, l)));
          dialectSel.value = s.dialect || 'saudi';
          const sigIn = h('input', { type: 'text', value: s.signature || '', placeholder: 'توقيع الرد', 'aria-label': 'التوقيع' });
          const autoIn = h('input', { type: 'checkbox' }); autoIn.checked = !!s.auto_reply_enabled;
          const bandSel = (band) => {
            const sel = h('select', { 'aria-label': 'قاعدة ' + band },
              [['draft', 'مسودة باعتمادي'], ['auto', 'تلقائي'], ['off', 'إيقاف']]
                .map(([v, l]) => h('option', { value: v }, l)));
            sel.value = ((s.band_rules || {})[band] || {}).mode || 'draft';
            return sel;
          };
          const posSel = bandSel('positive'); const neuSel = bandSel('neutral'); const negSel = bandSel('negative');
          const tplName = h('input', { type: 'text', placeholder: 'اسم القالب', 'aria-label': 'اسم القالب' });
          const tplMin = h('select', { 'aria-label': 'من نجمة' }, [1, 2, 3, 4, 5].map(n => h('option', { value: n }, n)));
          const tplMax = h('select', { 'aria-label': 'إلى نجمة' }, [1, 2, 3, 4, 5].map(n => h('option', { value: n }, n)));
          tplMax.value = '5';
          const tplBody = h('textarea', { placeholder: 'نص القالب — {name} اسم العميل، {business} اسم المنشأة', 'aria-label': 'نص القالب' });
          clear(body).append(
            h('section', { class: 'card' }, h('h3', null, icon('adjustments'), ' إعدادات الرد'),
              h('p', { class: 'muted small' }, 'الأصل: كل رد مسودة باعتمادك. التلقائي الكامل خيار صريح منك هنا، ويعمل فقط للفئات التي تختارها.'),
              h('div', { class: 'form-grid' },
                h('label', { class: 'f' }, h('span', null, 'النبرة'), toneSel),
                h('label', { class: 'f' }, h('span', null, 'اللهجة'), dialectSel),
                h('label', { class: 'f' }, h('span', null, 'التوقيع'), sigIn),
                h('label', { class: 'f' }, h('span', null, 'إيجابي (4-5 نجوم)'), posSel),
                h('label', { class: 'f' }, h('span', null, 'محايد (3 نجوم)'), neuSel),
                h('label', { class: 'f' }, h('span', null, 'سلبي (1-2 نجمة)'), negSel),
                h('label', { class: 'row' }, autoIn, 'تفعيل الرد التلقائي للفئات المختارة أعلاه')),
              h('button', { class: 'btn primary', type: 'button', onclick: async () => {
                try { await api('PUT', API + '/settings', { tone: toneSel.value, dialect: dialectSel.value,
                  signature: sigIn.value, auto_reply_enabled: autoIn.checked,
                  band_rules: { positive: { mode: posSel.value }, neutral: { mode: neuSel.value },
                    negative: { mode: negSel.value } } });
                  toast('حُفظت إعدادات الرد.'); route(); }
                catch (e) { toast(errText(e), true); } } }, icon('check'), 'حفظ الإعدادات')),
            h('section', { class: 'card' }, h('h3', null, icon('note'), ' قوالب الرد'),
              table(['القالب', 'النجوم', 'النص', 'الحالة'],
                (tpl.items || []).map(x => h('tr', null, h('td', null, x.name),
                  h('td', null, `${x.star_min}-${x.star_max}`),
                  h('td', null, (x.body || '').slice(0, 90)),
                  h('td', null, x.active ? 'مفعّل' : 'موقوف')))),
              h('div', { class: 'form-grid' }, tplName, tplMin, tplMax, tplBody),
              h('button', { class: 'btn primary', type: 'button', onclick: async () => {
                try { await api('POST', API + '/templates', { name: tplName.value,
                  star_min: Number(tplMin.value), star_max: Number(tplMax.value), body: tplBody.value });
                  toast('أُضيف القالب.'); route(); }
                catch (e) { toast(errText(e), true); } } }, icon('plus'), 'إضافة قالب')));
        } else if (tab === 'reports') {
          const auditData = await api('GET', API + '/audit');
          clear(body).append(
            h('section', { class: 'card' }, h('h3', null, icon('report-analytics'), ' تقرير السمعة'),
              h('p', { class: 'muted' }, `متوسط ${num(t.avg_rating || 0)} من ${num(t.reviews || 0)} تقييمًا · ردود منشورة ${num(t.published_replies || 0)} · بانتظار الاعتماد ${num(t.awaiting_approval || 0)}`),
              h('button', { class: 'btn primary', type: 'button', onclick: async () => {
                try { const x = await api('GET', API + '/report');
                  const a = document.createElement('a');
                  a.href = URL.createObjectURL(new Blob([x.csv], { type: 'text/csv;charset=utf-8' }));
                  a.download = 'reputation-report.csv'; a.click();
                  URL.revokeObjectURL(a.href); }
                catch (e) { toast(errText(e), true); } } }, icon('download'), 'تصدير CSV')),
            h('section', { class: 'card' }, h('h3', null, icon('history'), ' سجل تدقيق السمعة'),
              table(['الإجراء', 'الفاعل', 'الوقت'],
                (auditData.items || []).map(a => h('tr', null, h('td', null, a.action),
                  h('td', null, a.actor), h('td', null, fmtDate(a.created_at)))))));
        }
      } catch (e) { clear(body).appendChild(errBox(e)); }
    }
    main.append(connCard, linkCard, kpis, tabBar, body);
    render();
  }

  async function viewVerification() {
    if (ctGate('verification')) return null;
    dirtyCheck = null;
    const [o, cat] = await Promise.all([api('GET', '/api/app/verify/overview'), api('GET', '/api/app/verify/catalog')]);
    const main = shellM('مركز التحقق والرصد الذكي', null);
    main.querySelector('.page-pretitle').textContent = 'Social Intelligence Center · NX Verification & Social Intelligence Center';
    const ring = (label, b, sub) => {
      const pct = b.limit ? Math.min(100, Math.round(b.used / b.limit * 100)) : 0;
      const tone = pct >= 90 ? '#f87171' : pct >= 80 ? '#fbbf24' : '#38bdf8';
      return h('div', { class: 'si-ring-card' },
        h('div', { class: 'si-ring', style: `background:conic-gradient(${tone} ${pct * 3.6}deg,rgba(255,255,255,.18) 0)` },
          h('div', { class: 'si-ring-in' }, h('b', null, num(b.remaining)), h('small', null, 'متبقي'))),
        h('div', null, h('b', null, label), h('div', { class: 'small si-dim' }, `${num(b.used)} من ${num(b.limit)} · ${sub}`)));
    };
    // ---- hero: radar command center ----
    main.appendChild(h('section', { class: 'si-hero' },
      h('div', { class: 'si-radar', 'aria-hidden': 'true' },
        h('span', { class: 'si-orbit o1' }), h('span', { class: 'si-orbit o2' }), h('span', { class: 'si-orbit o3' }),
        Object.values(SI_PLAT).slice(0, 6).map((p, i) => h('span', { class: 'si-orb p' + i, style: `background:linear-gradient(135deg,${p.c1},${p.c2})` }, p.glyph))),
      h('div', { class: 'si-hero-main' },
        h('span', { class: 'si-live' }, h('span', { class: 'si-dot' }), 'مجاني فقط · maxCost=0 · 56 أداة مربوطة'),
        h('h2', null, 'تحقق ورصد عبر المنصات، ونتائج بصرية بالأدلة'),
        h('p', null, 'الصق حسابًا أو رابطًا أو ادعاءً، أو شغّل أي أداة مباشرة من وحدة العمليات. النتيجة بطاقات بصور ومؤشرات تفاعل ورسوم، محفوظة هنا برابط دائم، والعداد لا ينقص إلا عند نتيجة فعلية.'),
        h('div', { class: 'si-hero-meta' },
          h('span', null, icon('key'), o.monid_key.set ? 'أدوات التحقق المجانية مفعلة لمنشأتك' : 'أدوات التحقق غير مفعلة بعد من إدارة المنصة'),
          h('span', null, icon('clock'), o.tenant_quota && o.tenant_quota.limit != null ? `حصة باقتك هذا الشهر: استخدمت ${num(o.tenant_quota.used)} من ${num(o.tenant_quota.limit)}` : 'حصة باقتك هذا الشهر: غير محدودة'),
          h('span', null, icon('refresh'), o.catalog.checked_at ? 'آخر فحص كتالوج ' + fmtDate(o.catalog.checked_at) : 'لم يُفحص الكتالوج حيًا بعد'))),
      h('div', { class: 'si-rings' },
        ring('تواصل اليوم', o.buckets.social_day, '200 مشتركة'),
        ring('تواصل الساعة', o.buckets.social_hour, '50/ساعة'),
        ring('كل sft اليوم', o.buckets.sft_day, '300/يوم'))));
    (o.alerts || []).forEach(a => main.appendChild(h('div', { class: 'alert alert-warning' }, icon('alert-triangle'), a)));
    // ---- how to verify, in three visible steps ----
    main.appendChild(h('section', { class: 'si-steps' },
      [['1', 'search', 'اختر واكتب', 'قالب جاهز أو أداة مباشرة، ثم حساب أو رابط أو ادعاء أو كلمة بحث.'],
       ['2', 'list-details', 'اعرض الخطة', 'ترى قبل التنفيذ: ماذا سيُجلب، من أي منصات، وكم طلبًا سيُخصم.'],
       ['3', 'chart-bar', 'نفّذ واستلم الأدلة', 'بطاقات بصور ومؤشرات ورسوم وحكم ثقة مفسّر، محفوظة داخل المنصة.']]
        .map(([n, ic, t, d]) => h('div', { class: 'si-step' }, h('span', { class: 'si-step-n' }, n),
          h('div', null, h('b', null, icon(ic), ' ', t), h('p', null, d))))));
    // ---- result detail overlay ----
    const detail = h('div', { class: 'si-detail', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'تفاصيل النتيجة' });
    const openDetail = async (r) => {
      clear(detail); detail.hidden = false;
      detail.appendChild(h('div', { class: 'si-detail-card' }, h('p', { class: 'muted' }, 'جار تحميل العناصر…')));
      try {
        const x = await api('GET', '/api/app/verify/results/' + r.id); const full = x.result; const n = full.normalized || {};
        const items = n.items || [];
        clear(detail).appendChild(h('div', { class: 'si-detail-card' },
          h('div', { class: 'si-detail-head' },
            h('span', { class: 'si-chip', style: `background:${siPlat(full.platform).c1}` }, siPlat(full.platform).label),
            h('h3', null, full.title || 'نتيجة تحقق'),
            h('button', { class: 'btn sm', type: 'button', onclick: () => { detail.hidden = true; } }, icon('x'), 'إغلاق')),
          h('div', { class: 'small muted' }, full.ref + ' · ' + (n.item_count || items.length) + ' عنصر · جُلبت ' + fmtDate(full.fetched_at)),
          siMetricChips(n.metrics, 6), siEngagement(n.metrics, siPlat(full.platform).c1),
          items.length ? (() => { let page = 0; const per = 12; const wrap = h('div', null);
            const render = () => { clear(wrap); const pages = Math.ceil(items.length / per);
              wrap.appendChild(h('div', { class: 'si-items' }, items.slice(page * per, page * per + per).map(it => siItemCard(it, full.platform))));
              wrap.appendChild(h('div', { class: 'si-pager' },
                h('button', { class: 'btn sm', type: 'button', disabled: page === 0, onclick: () => { page--; render(); } }, 'السابق'),
                h('span', { class: 'small muted' }, `صفحة ${page + 1} من ${pages} · ${items.length} عنصرًا كاملًا`),
                h('button', { class: 'btn sm', type: 'button', disabled: page >= pages - 1, onclick: () => { page++; render(); } }, 'التالي'))); };
            render(); return wrap; })()
            : h('p', { class: 'muted' }, full.summary || 'لا عناصر مفصلة في هذه النتيجة.')));
      } catch (e) { clear(detail).appendChild(h('div', { class: 'si-detail-card' }, errBox(e),
        h('button', { class: 'btn', type: 'button', onclick: () => { detail.hidden = true; } }, 'إغلاق'))); }
    };
    detail.addEventListener('click', (e) => { if (e.target === detail) detail.hidden = true; });
    main.appendChild(detail);
    // ---- verification builder ----
    const TEMPLATES = [['claim', 'shield-check', 'تحقق من ادعاء أو خبر'], ['account', 'user-search', 'تحقق من حساب أو قناة'],
      ['trend', 'trending-up', 'رصد ترند عبر المنصات'], ['competitor', 'target', 'تحليل منافس'],
      ['content', 'sparkles', 'فرص محتوى وأسئلة جمهور'], ['person', 'id-badge-2', 'تحقق مهني من شخص'],
      ['cross', 'world', 'تحقق متقاطع اجتماعي + ويب'], ['defi', 'coins', 'لقطة سوق DeFi']];
    let template = 'claim';
    const query = h('input', { id: 'si-query', placeholder: 'الصق رابطًا أو حسابًا أو ادعاءً أو موضوعًا… مثال: رابط فيديو، أو @حساب، أو «خبر منتشر عن…»', 'aria-label': 'مدخل التحقق' });
    const chips = h('div', { class: 'si-templates' }, TEMPLATES.map(([v, ic, t]) =>
      h('button', { class: 'si-template' + (v === template ? ' on' : ''), type: 'button', 'data-v': v,
        onclick: (e) => { template = v; chips.querySelectorAll('.si-template').forEach(c => c.classList.toggle('on', c.dataset.v === v)); query.focus(); } },
        icon(ic), t)));
    const planBox = h('div', { class: 'si-plan', 'aria-live': 'polite' },
      h('b', null, 'كيف تتحقق؟ '), 'اختر قالبًا واكتب المدخل، ثم «عرض الخطة» لترى التكلفة قبل أي خصم، ثم «تنفيذ التحقق». النتائج تظهر هنا بطاقات بصرية وتُحفظ في لوحة الأدلة أسفل الصفحة.');
    let siBusy = false; let pendingKey = null; let pendingSig = '';
    const planBtn = h('button', { class: 'btn', type: 'button', onclick: () => runClaim(true) }, icon('list-details'), 'عرض الخطة والتكلفة');
    const runBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => runClaim(false) }, icon('shield-check'), 'تنفيذ التحقق');
    const setBusy = (on, label) => { siBusy = on;
      [planBtn, runBtn].forEach(b => { b.disabled = on; b.setAttribute('aria-busy', on ? 'true' : 'false'); });
      query.disabled = on; chips.querySelectorAll('.si-template').forEach(c => { c.disabled = on; });
      runBtn.innerHTML = on ? '<span class="si-spinner" aria-hidden="true"></span>' + (label || 'جار التحقق… لا تضغط مجددًا') : '';
      if (!on) { runBtn.appendChild(icon('shield-check')); runBtn.appendChild(document.createTextNode('تنفيذ التحقق')); } };
    const runClaim = async (planOnly) => {
      if (siBusy) return toast('التحقق جارٍ الآن — انتظر اكتماله، لن تُنفذ عملية مكررة', true);
      if (!query.value.trim() && template !== 'defi') return toast('أدخل حسابًا أو رابطًا أو ادعاءً أولًا', true);
      const sig = template + '|' + query.value.trim() + '|' + planOnly;
      if (pendingSig !== sig || !pendingKey) { pendingSig = sig;
        pendingKey = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'si-' + Date.now() + '-' + Math.random().toString(36).slice(2); }
      setBusy(true, planOnly ? 'جار عرض الخطة…' : 'جار التحقق… لا تضغط مجددًا');
      const t0 = Date.now();
      clear(planBox).appendChild(h('div', { class: 'si-loading', role: 'status' },
        h('span', { class: 'si-spinner dark', 'aria-hidden': 'true' }),
        h('div', null, h('b', null, planOnly ? 'جار تجهيز الخطة والتكلفة…' : 'التحقق جارٍ الآن'),
          h('div', { class: 'small muted si-elapsed' }, 'حجز آمن أولًا، ثم جلب من المنصات. لا خصم إلا عند نتيجة فعلية. 0 ثانية'))));
      const elapsedEl = planBox.querySelector('.si-elapsed');
      const timer = setInterval(() => { if (elapsedEl) elapsedEl.textContent =
        'حجز آمن أولًا، ثم جلب من المنصات. لا خصم إلا عند نتيجة فعلية. ' + Math.round((Date.now() - t0) / 1000) + ' ثانية'; }, 1000);
      try {
        if (template === 'defi' && !planOnly) {
          const r = await api('POST', '/api/app/verify/run', { provider: 'defillama', endpoint: '/free/v2/chains', input: {}, idempotency_key: pendingKey });
          clear(planBox).appendChild(h('div', null, h('b', null, r.cached ? 'لقطة من الذاكرة، بلا خصم' : 'حُفظت لقطة السوق'),
            r.result ? siResultCard(r.result, openDetail) : null));
          return;
        }
        const r = await api('POST', '/api/app/verify/claim', { claim: query.value, kind: template, plan_only: planOnly, idempotency_key: pendingKey });
        if (planOnly) {
          clear(planBox).appendChild(h('div', null,
            h('b', null, `خطة التحقق: ${r.plan.total_quota} طلبات كحد أعلى — لا خصم إلا عند نتيجة فعلية`),
            h('ol', { class: 'si-plan-steps' }, r.plan.steps.map(s => h('li', null,
              h('span', { class: 'si-chip', style: `background:${siPlat(s.provider === 'tinyfish' ? 'web' : (s.endpoint.split('/')[2] || 'web')).c1}` }, s.provider),
              h('span', null, s.why), h('code', { dir: 'ltr', class: 'small muted' }, s.endpoint),
              h('span', { class: 'badge bg-blue-lt' }, 'طلب واحد')))),
            h('small', { class: 'muted' }, r.plan.note)));
        } else {
          const v = r.verdict || {};
          clear(planBox).appendChild(h('div', null,
            h('div', { class: 'si-verdict' },
              h('div', { class: 'si-gauge', style: `background:conic-gradient(#1f5fd6 ${(v.confidence_pct || 0) * 3.6}deg,#e6edf7 0)` },
                h('div', { class: 'si-gauge-in' }, h('b', null, (v.confidence_pct || 0) + '%'), h('small', null, 'ثقة'))),
              h('div', null, h('b', null, 'حكم التحقق'), h('p', { class: 'small' }, v.unverified || ''),
                h('div', { class: 'small muted' }, `خصم فعلي ${r.quota_used} · مصادر ناجحة ${(v.factors || {}).successful_sources || 0} · منصات ${((v.factors || {}).platforms || []).join('، ') || '—'}`))),
            (r.evidence || []).filter(e => e.id).length
              ? h('div', { class: 'si-results' }, r.evidence.filter(e => e.id).map(e => siResultCard(e, openDetail)))
              : h('p', { class: 'muted' }, 'لا أدلة ناجحة في هذه المحاولة — لم يُخصم إلا ما نجح فعلًا. راجع سجل العمليات.')));
          toast(`اكتمل التحقق: ثقة ${v.confidence_pct || 0}% · خصم ${r.quota_used}`);
        }
        pendingKey = null; pendingSig = '';
        planBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (e) { clear(planBox).appendChild(h('div', null, errBox(e),
        h('p', { class: 'small muted' }, 'لم تُنفذ عملية مكررة. يمكنك إعادة المحاولة بنفس المدخل وسيُستخدم مفتاح عدم التكرار نفسه.')));
        toast(errText(e), true); }
      finally { clearInterval(timer); setBusy(false); }
    };
    query.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runClaim(false); } });
    main.appendChild(h('section', { class: 'card raw si-builder' },
      h('h3', null, icon('sparkles'), ' منشئ التحقق الذكي'),
      chips,
      h('div', { class: 'si-form' }, query, planBtn, runBtn),
      planBox));
    // ---- operations console: every free tool, runnable here ----
    const tools = cat.items.filter(c => c.enabled);
    const toolSearch = h('input', { placeholder: 'ابحث في الأدوات: بحث، ملف، تعليقات، تفريغ، أسعار…', 'aria-label': 'بحث الأدوات' });
    const toolGrid = h('div', { class: 'si-tools' });
    const opBox = h('div', { class: 'si-op', 'aria-live': 'polite' },
      h('p', { class: 'muted' }, 'اختر أداة من القائمة لتشغيلها مباشرة هنا — نفس عمليات موقع Monid، لكن داخل منصتك وبعداداتك.'));
    let selectedTool = null;
    const fieldFor = (tool) => {
      const e = tool.endpoint;
      if (tool.provider === 'defillama') return [['input', 'مدخلات JSON (اختياري)', '{}']];
      if (/transcript|comments|video$|post$|enrich/.test(e) && tool.platform !== 'people') return [['url', 'رابط المحتوى أو الملف', 'https://…'], ['limit', 'حد النتائج', '10']];
      if (/profile|videos|posts|reels|channel|user/.test(e)) return [['handle', 'الحساب أو القناة (بدون @)', 'username'], ['limit', 'حد النتائج', '10']];
      if (e === '/free/fetch') return [['urls', 'الروابط (كل رابط في سطر، حتى 10)', 'https://…']];
      if (/people|linkedin\/search/.test(e)) return [['query', 'الوصف أو المنصب والشركة والموقع', 'مدير تسويق في الرياض'], ['limit', 'حد النتائج', '10']];
      return [['query', 'كلمة البحث أو الموضوع', 'اكتب كلمة البحث'], ['limit', 'حد النتائج', '10']];
    };
    const renderTools = () => {
      const q = toolSearch.value.trim().toLowerCase();
      clear(toolGrid);
      for (const t of tools.filter(t => !q || (t.display_name + ' ' + t.endpoint + ' ' + t.platform + ' ' + (t.instructions_ar || '')).toLowerCase().includes(q))) {
        const p = siPlat(t.platform);
        toolGrid.appendChild(h('button', { class: 'si-tool' + (selectedTool === t ? ' on' : ''), type: 'button',
          onclick: () => { selectedTool = t; renderTools(); renderOp(t); } },
          h('span', { class: 'si-tool-ic', style: `background:linear-gradient(135deg,${p.c1},${p.c2})` }, p.glyph),
          h('span', { class: 'si-tool-t' }, h('b', null, t.display_name), h('small', null, p.ar + ' · مجاني $0.00'))));
      }
      if (!toolGrid.children.length) toolGrid.appendChild(h('p', { class: 'muted' }, 'لا أدوات مطابقة.'));
    };
    const renderOp = (tool) => {
      const p = siPlat(tool.platform); const fields = {};
      clear(opBox).appendChild(h('div', null,
        h('div', { class: 'si-op-head' },
          h('span', { class: 'si-tool-ic big', style: `background:linear-gradient(135deg,${p.c1},${p.c2})` }, p.glyph),
          h('div', null, h('b', null, tool.display_name),
            h('div', { class: 'small muted' }, tool.instructions_ar || ''),
            h('code', { dir: 'ltr', class: 'small muted' }, tool.provider + ' ' + tool.endpoint + ' · ' + (tool.limits_text || '')))),
        h('div', { class: 'si-form' }, fieldFor(tool).map(([k, label, ph]) => {
            fields[k] = h('input', { placeholder: ph, 'aria-label': label, dir: k === 'url' || k === 'urls' || k === 'handle' ? 'ltr' : null });
            return h('label', { class: 'si-field' }, h('span', null, label), fields[k]); }),
          (() => { const btn = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
            if (btn.disabled) return;
            const input = {};
            for (const [k, el] of Object.entries(fields)) { const v = el.value.trim(); if (!v) continue;
              if (k === 'limit') input.limit = Math.min(20, Number(v) || 10);
              else if (k === 'urls') input.urls = v.split(/\s+/).filter(Boolean).slice(0, 10);
              else if (k === 'input') { try { Object.assign(input, JSON.parse(v)); } catch (_) { return toast('مدخلات JSON غير صالحة', true); } }
              else if (k === 'handle') { input.handle = v.replace(/^@/, ''); input.username = input.handle; input.account = v; }
              else input[k] = v; }
            btn.disabled = true; btn.setAttribute('aria-busy', 'true');
            btn.innerHTML = '<span class="si-spinner" aria-hidden="true"></span>جار التنفيذ… لا تضغط مجددًا';
            const out = h('div', { class: 'si-op-out' }, h('div', { class: 'si-loading', role: 'status' },
              h('span', { class: 'si-spinner dark', 'aria-hidden': 'true' }),
              h('div', null, h('b', null, 'العملية جارية الآن'), h('div', { class: 'small muted' }, 'الحجز أولًا، ولا خصم إلا عند نتيجة فعلية.'))));
            opBox.appendChild(out);
            try {
              const r = await api('POST', '/api/app/verify/run', { provider: tool.provider, endpoint: tool.endpoint, input, idempotency_key: btn.dataset.idem || (btn.dataset.idem = 'si-tool-' + Date.now() + '-' + Math.random().toString(36).slice(2)) }); btn.dataset.idem = '';
              clear(out).appendChild(h('div', null,
                h('b', null, r.empty ? 'نتيجة فارغة — لم يُخصم من العداد'
                  : r.cached ? 'من الذاكرة المؤقتة — بلا خصم' : `تم — خُصم ${r.quota_used} من العداد`),
                r.result ? siResultCard(r.result, openDetail) : null));
            } catch (e) { clear(out).appendChild(errBox(e)); }
            finally { btn.disabled = false; btn.innerHTML = ''; btn.appendChild(icon('player-play')); btn.appendChild(document.createTextNode('تشغيل الأداة')); }
          } }, icon('player-play'), 'تشغيل الأداة'); return btn; })())));
      const first = opBox.querySelector('input'); if (first) first.focus();
    };
    toolSearch.addEventListener('input', renderTools); renderTools();
    main.appendChild(h('section', { class: 'card raw si-console' },
      h('h3', null, icon('adjustments'), ` وحدة العمليات — كل الأدوات المجانية (${tools.length})`),
      h('p', { class: 'small muted' }, 'كل عملية متاحة في Monid تُشغَّل هنا: اختر الأداة، عبّئ مدخلاتها، نفّذ، واستلم بطاقة بصرية محفوظة في لوحة الأدلة.'),
      toolSearch, toolGrid, opBox));
    // ---- platform cards + usage chart ----
    const grid = h('div', { class: 'si-grid' });
    for (const [k, p] of Object.entries(o.platforms)) {
      const m = siPlat(k);
      const pct = p.pct_of_allocation == null ? 0 : Math.min(100, p.pct_of_allocation);
      grid.appendChild(h('article', { class: 'si-plat' + (pct >= 90 ? ' danger' : pct >= 80 ? ' warn' : '') },
        h('div', { class: 'si-plat-head' },
          h('span', { class: 'si-tool-ic', style: `background:linear-gradient(135deg,${m.c1},${m.c2})` }, m.glyph),
          h('div', null, h('b', null, p.label), h('div', { class: 'small muted' }, p.ar)),
          h('span', { class: 'spacer' }),
          h('span', { class: 'si-plat-num' }, p.allocation == null ? num(p.used_today) : num(p.remaining_allocation),
            h('small', null, p.allocation == null ? 'اليوم' : 'متبقي'))),
        p.allocation == null ? null : h('div', { class: 'si-bar', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100 },
          h('span', { style: `width:${pct}%;background:linear-gradient(90deg,${m.c1},${m.c2})` })),
        h('div', { class: 'small muted' }, p.allocation == null ? 'عداد مستقل بحدوده الخاصة'
          : `استهلك ${num(p.used_today)} من حصة ${num(p.allocation)} (${pct}%)`,
          ' · ', p.last_run ? 'آخر عملية ' + fmtDate(p.last_run.created_at) : 'لا عمليات بعد'),
        h('button', { class: 'btn sm primary', type: 'button', onclick: () => {
          query.focus(); query.placeholder = 'تحقق عبر ' + p.label + ': حساب أو رابط أو موضوع';
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } }, icon('search'), 'تحقق الآن')));
    }
    const usageRows = Object.entries(o.platforms).filter(([, p]) => p.used_today > 0);
    const usageMax = Math.max(1, ...usageRows.map(([, p]) => p.used_today));
    main.appendChild(h('h3', { class: 'si-h' }, icon('chart-bar'), ' المنصات والمجموعات'));
    main.appendChild(grid);
    if (usageRows.length) main.appendChild(h('section', { class: 'card raw si-usage' },
      h('h3', null, 'استهلاك اليوم بالمنصة'),
      h('div', { class: 'si-chart big' }, usageRows.map(([k, p]) =>
        h('div', { class: 'si-chart-row' }, h('small', null, siPlat(k).ar),
          h('span', { class: 'si-chart-track' }, h('span', { style: `width:${Math.max(3, Math.round(p.used_today / usageMax * 100))}%;background:linear-gradient(90deg,${siPlat(k).c1},${siPlat(k).c2})` })),
          h('b', null, num(p.used_today)))))));
    // ---- evidence gallery ----
    main.appendChild(h('h3', { class: 'si-h' }, icon('photo'), ' لوحة الأدلة والنتائج'));
    if (o.recent_results.length) {
      main.appendChild(siPaged(o.recent_results, 6, 'si-results', r => siResultCard(r, openDetail), 'نتيجة محفوظة'));
    } else {
      const sample = { platform: 'tiktok', ref: 'مثال توضيحي', title: 'هكذا تظهر نتيجتك: فيديو بصورته ومؤشراته',
        summary: 'بعد أول تحقق ناجح تظهر هنا بطاقات حقيقية بصور المحتوى والحساب ومشاهداته وإعجابه وتعليقاته ورسم تفاعله، لا نصوص فقط.',
        fetched_at: new Date().toISOString(), source_url: null,
        normalized: { item_count: 20, cover: null, metrics: { views: 1200000, likes: 84500, comments: 3200, shares: 910 },
          items: [{ title: 'مثال', metrics: { views: 1200000, likes: 84500, comments: 3200, shares: 910 } }] } };
      main.appendChild(h('div', { class: 'si-results' }, siResultCard(sample, () => toast('هذا مثال توضيحي — نفّذ تحققًا لتظهر نتائجك الحقيقية هنا'))));
      main.appendChild(h('p', { class: 'muted' }, 'لا نتائج محفوظة بعد. البطاقة أعلاه مثال لشكل النتيجة فقط.'));
    }
    // ---- investigations ----
    if ((o.investigations || []).length) {
      main.appendChild(h('h3', { class: 'si-h' }, icon('report-analytics'), ' التحقيقات المحفوظة'));
      main.appendChild(siPaged(o.investigations, 3, 'si-results', inv => {
        const v = inv.verdict || {};
        return h('article', { class: 'si-result' }, h('div', { class: 'si-result-body' },
          h('div', { class: 'si-verdict' },
            h('div', { class: 'si-gauge', style: `background:conic-gradient(#1f5fd6 ${(v.confidence_pct || 0) * 3.6}deg,#e6edf7 0)` },
              h('div', { class: 'si-gauge-in' }, h('b', null, (v.confidence_pct || 0) + '%'), h('small', null, 'ثقة'))),
            h('div', null, h('h4', null, inv.title || inv.query), h('div', { class: 'small muted' }, inv.ref + ' · ' + fmtDate(inv.created_at) + ' · ' + inv.status),
              h('p', { class: 'small' }, v.unverified || ''))),
          (v.supporting || []).length ? h('div', { class: 'si-thumbs' }, v.supporting.map(s =>
            h('span', { class: 'si-chip', style: `background:${siPlat(s.platform).c1}` }, siPlat(s.platform).label))) : null));
      }, 'تحقيق محفوظ'));
    }
    // ---- audit timeline + watchlists + catalog + agents ----
    const STATUS_AR = { committed: ['ناجحة وخُصمت', '#15803d'], released: ['فاشلة بلا خصم', '#b91c1c'],
      empty: ['فارغة بلا خصم', '#b45309'], blocked: ['بلغت الحد بلا خصم', '#b91c1c'], reserved: ['محجوزة', '#1f5fd6'] };
    main.appendChild(h('section', { class: 'card raw' }, h('h3', null, icon('history'), ' سجل العمليات والتدقيق'),
      o.recent_runs.length ? siPaged(o.recent_runs, 10, 'si-audit', r => {
        const st = STATUS_AR[r.status] || [r.status, '#475569'];
        return h('div', { class: 'si-audit-row' },
          h('span', { class: 'si-tool-ic sm', style: `background:linear-gradient(135deg,${siPlat(r.platform).c1},${siPlat(r.platform).c2})` }, siPlat(r.platform).glyph),
          h('div', null, h('b', { class: 'small' }, r.operation || r.endpoint),
            h('div', { class: 'small muted' }, fmtDate(r.created_at) + ' · ' + (r.actor_label || r.channel || '—') + (r.borrowed_from ? ' · اقتراض مسجل' : ''))),
          h('span', { class: 'spacer' }),
          h('span', { class: 'badge', style: `background:${st[1]}1a;color:${st[1]}` }, st[0] + (r.status === 'committed' ? ' ' + num(r.quota_units) : '')));
      }, 'عملية') : h('p', { class: 'muted' }, 'لا عمليات بعد — أول تحقق تنفذه يظهر هنا بحالته وخصمه.')));
    if (can('verify.watch')) {
      const wq = h('input', { placeholder: 'موضوع أو منافس أو كلمة للرصد', 'aria-label': 'قائمة رصد' });
      main.appendChild(h('section', { class: 'card raw' }, h('h3', null, icon('eye'), ' قوائم الرصد'),
        h('div', { class: 'si-form' }, wq, h('button', { class: 'btn', type: 'button', onclick: async () => {
          try { await api('POST', '/api/app/verify/watchlists', { query: wq.value, name: wq.value }); toast('أُضيفت قائمة الرصد'); route(); }
          catch (e) { toast(errText(e), true); } } }, 'إضافة رصد')),
        o.watchlists.length ? h('div', { class: 'si-thumbs' }, o.watchlists.map(w =>
          h('span', { class: 'badge bg-blue-lt' }, w.name + ' · ' + w.cadence))) : h('p', { class: 'muted' }, 'لا قوائم رصد بعد.')));
    }
    const byPlat = {};
    for (const c of cat.items) (byPlat[c.platform] = byPlat[c.platform] || []).push(c);
    main.appendChild(h('section', { class: 'card raw' }, h('h3', null, icon('database'), ` سجل الأدوات المجانية (${cat.total})`),
      Object.entries(byPlat).map(([k, items]) => h('details', { class: 'si-cat' },
        h('summary', null, h('span', { class: 'si-tool-ic sm', style: `background:linear-gradient(135deg,${siPlat(k).c1},${siPlat(k).c2})` }, siPlat(k).glyph),
          h('b', null, ' ' + siPlat(k).label + ' — ' + siPlat(k).ar), h('span', { class: 'badge bg-blue-lt' }, items.length + ' أداة')),
        h('div', { class: 'si-cat-items' }, items.map(c => h('div', { class: 'si-cat-item' },
          h('b', { class: 'small' }, c.display_name), h('span', { class: 'small muted' }, c.instructions_ar || ''),
          h('code', { dir: 'ltr', class: 'small muted' }, c.provider + ' ' + c.endpoint),
          h('span', { class: 'badge ' + (c.enabled ? 'bg-green-lt' : 'bg-red-lt') }, c.enabled ? '$0.00' : 'موقوفة'))))))));
    main.appendChild(h('section', { class: 'card raw' }, h('h3', null, icon('robot'), ' حصة باقتك وحدود المنصة'),
      h('p', null, o.tenant_quota && o.tenant_quota.limit != null
        ? `استخدمت منشأتك ${num(o.tenant_quota.used)} من ${num(o.tenant_quota.limit)} عملية تحقق هذا الشهر، والمتبقي ${num(o.tenant_quota.remaining)}. لا يُخصم إلا عند نتيجة فعلية، والأدوات المجانية فقط هي المتاحة.`
        : 'باقتك لا تضع حدًا شهريًا لعمليات التحقق، والأدوات المجانية فقط هي المتاحة. لا يُخصم إلا عند نتيجة فعلية.'),
      h('p', { class: 'small muted' }, 'مفتاح Monid وفحص الكتالوج الحي وتوزيع حصص المنصة إعدادات مشرف عام، ولا تظهر في لوحة المنشأة.')));
  }
  function statsBlock(st) {
    const ev = Object.fromEntries(st.events.map(e => [e.type, e.n]));
    const aff = Object.fromEntries(st.affiliate_touches.map(e => [e.outcome, e.n]));
    return h('div', null,
      h('div', { class: 'grid' }, [['زيارات (آخر ' + st.days + ' يوم)', st.visits], ['زوار فريدون', st.visitors], ['مشاهدات الصفحة', ev.page_view || 0], ['نقرات الأزرار', ev.cta_click || 0],
        ['نقرات الروابط المختصرة', ev.short_link_click || 0], ['إحالات مسوقين جديدة', aff.attributed || 0], ['زيارات آلية مستبعدة', st.bot_visits]].map(([k, v]) =>
        h('div', { class: 'card' }, h('div', { class: 'muted small' }, k), h('div', { class: 'stat' }, v)))),
      st.sources.length ? h('div', { class: 'card' }, h('h3', null, 'المصادر'), h('table', null, h('tbody', null, st.sources.map(x => h('tr', null, h('td', null, x.source), h('td', null, x.visits)))))) : null,
      st.affiliate_touches.length ? h('div', { class: 'card' }, h('h3', null, 'لمسات المسوقين'), h('p', { class: 'small muted' }, 'attributed = إحالة جديدة · repeat = نفس المسوق (لا تمدد المدة) · kept_existing = مسوق آخر خلال المدة · invalid / bot / suspicious / opted_out = لا تُحتسب'),
        h('table', null, h('tbody', null, st.affiliate_touches.map(x => h('tr', null, h('td', { class: 'mono' }, x.outcome), h('td', null, x.n)))))) : null);
  }
  function linksTable(items) {
    return h('table', null, h('thead', null, h('tr', null, ['الرابط', 'الرابط المختصر', 'الوجهة', 'القناة / المسوق', 'نقرات', 'الحالة'].map(t => h('th', null, t)))),
      h('tbody', null, items.length ? items.map(l => h('tr', null, h('td', null, h('a', { href: `#/links/${l.id}` }, l.name)),
        h('td', null, h('span', { class: 'mono' }, l.short_url), ' ', h('button', { class: 'btn sm', type: 'button', onclick: () => copy(l.short_url) }, icon('copy'), 'نسخ')),
        h('td', { class: 'mono' }, l.destination), h('td', { class: 'small' }, l.channel || '—', l.affiliate_code ? h('div', { class: 'mono' }, l.affiliate_code) : null),
        h('td', null, `${l.human_clicks}`, h('div', { class: 'small muted' }, `${l.clicks - l.human_clicks} مستبعدة`)), h('td', null, badge(l.status === 'active' ? 'active' : l.status === 'paused' ? 'suspended' : 'archived'))))
        : h('tr', null, h('td', { colspan: 6, class: 'muted' }, 'لا توجد روابط.'))));
  }
  const CHANNELS = [
    ['linkedin', 'لينكدإن', 'linkedin', 'social'], ['x', 'إكس (تويتر)', 'x', 'social'], ['instagram', 'إنستقرام', 'instagram', 'social'],
    ['snapchat', 'سناب شات', 'snapchat', 'social'], ['tiktok', 'تيك توك', 'tiktok', 'social'], ['facebook', 'فيسبوك', 'facebook', 'social'],
    ['youtube', 'يوتيوب', 'youtube', 'video'], ['whatsapp', 'واتساب', 'whatsapp', 'messaging'], ['email', 'البريد / النشرة', 'newsletter', 'email'],
    ['sms', 'رسائل SMS', 'sms', 'sms'], ['google_ads', 'إعلانات Google', 'google', 'cpc'], ['meta_ads', 'إعلانات Meta (فيسبوك وإنستقرام)', 'meta', 'paid_social'],
    ['snapchat_ads', 'إعلانات سناب شات', 'snapchat', 'paid_social'], ['tiktok_ads', 'إعلانات تيك توك', 'tiktok', 'paid_social'], ['x_ads', 'إعلانات إكس', 'x', 'paid_social'],
    ['linkedin_ads', 'إعلانات لينكدإن', 'linkedin', 'paid_social'], ['affiliate', 'مسوق بالعمولة', 'affiliate', 'referral'], ['partner', 'شريك / موقع آخر', 'partner', 'referral'],
    ['qr', 'رمز QR / مطبوعات', 'qr', 'offline'], ['event', 'فعالية / معرض', 'event', 'offline'], ['other', 'أخرى', '', ''],
  ];
  function destPicker(dest, pre = {}, onChange = () => {}) {
    const groups = dest.groups || [];
    const CUSTOM = '_custom';
    const preLang = /^\/(affiliate\/)?en\//.test(pre.path || '') ? 'en' : 'ar';
    const langOk = (p, l) => p.lang === l;
    const section = h('select', { required: true, 'aria-label': 'القسم' });
    const lang = h('select', { 'aria-label': 'لغة الصفحة' }, h('option', { value: 'ar' }, 'عربي'), h('option', { value: 'en' }, 'English'));
    const page = h('select', { required: true, 'aria-label': 'الصفحة' });
    const custom = h('input', { type: 'text', class: 'ltr', maxlength: 500, placeholder: '/ar/contact/', pattern: '/[^\\s]*', autocomplete: 'off', spellcheck: 'false' });
    const count = h('span');
    const fillSections = () => {
      const l = lang.value;
      const keep = section.value;
      section.replaceChildren(h('option', { value: '' }, 'اختر القسم…'),
        ...groups.map(g => { const n = g.pages.filter(p => langOk(p, l)).length; return h('option', { value: g.key, disabled: !n }, `${g.name} (${n})`); }),
        h('option', { value: CUSTOM }, 'رابط مخصص (مسار آخر داخل صفحات منشأتك)'));
      if (keep) section.value = keep;
    };
    const fillPages = () => {
      const g = groups.find(x => x.key === section.value);
      const list = g ? g.pages.filter(p => langOk(p, lang.value)) : [];
      const keep = page.value;
      page.replaceChildren(h('option', { value: '' }, g ? (list.length ? 'اختر الصفحة…' : 'لا توجد صفحات بهذه اللغة') : 'اختر القسم أولاً'),
        ...list.map(p => h('option', { value: p.path, title: p.path }, p.name)));
      page.disabled = !g || !list.length;
      if (keep && list.some(p => p.path === keep)) page.value = keep;
      hint();
    };
    // under the page: its path once chosen, else how many pages the section has
    const hint = () => {
      const g = groups.find(x => x.key === section.value);
      const n = g ? g.pages.filter(p => langOk(p, lang.value)).length : 0;
      count.textContent = page.value ? `orbit.nx.sa${page.value}` : (g ? (g.key === 'landing' ? 'صفحات /landing المنشورة فقط' : `${n} صفحة في هذا القسم`) : '');
      count.className = page.value ? 'ltr mono' : '';
    };
    const isCustom = () => section.value === CUSTOM;
    const pageRow = fld('الصفحة', page, count, true);
    const customRow = fld('المسار', custom, 'مسار داخل صفحات منشأتك يبدأ باسم المستخدم (لا روابط خارجية)', true);
    const sync = () => { pageRow.hidden = isCustom(); customRow.hidden = !isCustom(); page.required = !isCustom(); custom.required = isCustom(); };
    section.addEventListener('change', () => { page.value = ''; fillPages(); sync(); onChange(); });
    lang.addEventListener('change', () => { fillSections(); fillPages(); onChange(); });
    page.addEventListener('change', () => { hint(); onChange(); }); custom.addEventListener('input', onChange);
    // preselect: a landing slug, or an existing path
    const prePath = pre.page ? `/landing/${pre.page}/` : pre.path;
    const found = prePath && groups.find(g => g.pages.some(p => p.path === prePath));
    if (found) { const pg = found.pages.find(p => p.path === prePath); lang.value = pg.lang === 'en' ? 'en' : 'ar'; } else lang.value = preLang;
    fillSections();
    if (found) section.value = found.key; else if (prePath) { section.value = CUSTOM; custom.value = prePath; }
    fillPages(); if (found) page.value = prePath; hint(); sync();
    const selected = () => { const g = groups.find(x => x.key === section.value); return g && g.pages.find(p => p.path === page.value); };
    return {
      el: h('div', null, h('div', { class: 'dest-top' }, fld('القسم', section, null, true), fld('اللغة', lang)), pageRow, customRow),
      path: () => (isCustom() ? custom.value.trim() : page.value),
      value: () => { if (isCustom()) return { destination: custom.value.trim() }; const p = selected(); return p && p.page ? { page: p.page } : { destination: page.value }; },
      // default utm_campaign from the page: landing slug, else the path without the language
      campaignKey: () => { const p = selected(); if (p && p.page) return slugify(p.page); const v = isCustom() ? custom.value : page.value; return slugify(String(v || '').replace(/^\/(ar|en)\//, '/').replace(/^\/affiliate\/en\//, '/affiliate/')) || (v === '/' || v === '/ar/' || v === '/en/' ? 'home' : ''); },
      focus: () => section.focus(),
    };
  }
  async function linkDialog(pre = {}, onDone) {
    const [cfg, dests, affs] = await Promise.all([api('GET', '/api/app/tracking/config'), api('GET', '/api/app/tracking/destinations'),
      can('affiliates.read') ? api('GET', '/api/app/affiliates?status=active').catch(() => ({ items: [] })) : Promise.resolve({ items: [] })]);
    const name = h('input', { type: 'text', required: true, maxlength: 160, placeholder: 'مثال: منشور لينكدإن - إطلاق نظام الشحن', autocomplete: 'off' });
    let refresh = () => {};
    const dp = destPicker(dests, { page: pre.page, path: pre.destination }, () => refresh());
    const channel = h('select', { required: true }, h('option', { value: '' }, 'اختر القناة…'), CHANNELS.map(([k, l]) => h('option', { value: k }, l)));
    const campaign = h('input', { type: 'text', class: 'ltr', maxlength: 100, pattern: '[a-z0-9_\\-]+', placeholder: 'shipping_launch_2026' });
    const aff = h('select', null, h('option', { value: '' }, 'بدون مسوق'), affs.items.filter(a => a.code).map(a => h('option', { value: a.code }, `${a.display_name} — ${a.code}`)));
    const exp = h('input', { type: 'date' });
    const src = h('input', { type: 'text', class: 'ltr', maxlength: 100 }); const med = h('input', { type: 'text', class: 'ltr', maxlength: 100 });
    const content = h('input', { type: 'text', class: 'ltr', maxlength: 100, placeholder: 'post_1, banner_a…' }); const term = h('input', { type: 'text', class: 'ltr', maxlength: 100 });
    const custom = cfg.parameters.filter(x => x.active).map(x => [x.key, h('input', { type: 'text', class: 'ltr', maxlength: 200 }), x.description]);
    const preview = h('div', { class: 'mono small preview', dir: 'ltr' });
    let campaignTouched = false; let srcTouched = false;
    if (pre.affiliate_code) aff.value = pre.affiliate_code;
    const params = () => {
      const o = {}; const set = (k, v) => { v = String(v || '').trim(); if (v) o[k] = v; };
      set('utm_source', src.value); set('utm_medium', med.value); set('utm_campaign', campaign.value); set('utm_content', content.value); set('utm_term', term.value);
      for (const [k, el] of custom) set(k, el.value);
      return o;
    };
    refresh = () => {
      const ch = CHANNELS.find(c => c[0] === channel.value);
      if (ch && !srcTouched) { src.value = ch[2]; med.value = ch[3]; }
      if (!campaignTouched) campaign.value = dp.campaignKey();
      const q = new URLSearchParams(params()); if (aff.value) q.set('ref', aff.value);
      const path = dp.path();
      preview.textContent = /^\/(?![\/\\])/.test(path) ? `${location.origin}${path}${q.toString() ? '?' + q : ''}` : '—';
    };
    channel.addEventListener('change', () => { srcTouched = false; refresh(); }); aff.addEventListener('change', refresh);
    campaign.addEventListener('input', () => { campaignTouched = true; refresh(); });
    for (const el of [src, med]) el.addEventListener('input', () => { srcTouched = true; refresh(); });
    for (const el of [content, term, ...custom.map(c => c[1])]) el.addEventListener('input', refresh);
    if (pre.channel) channel.value = pre.channel;
    refresh();
    const adv = h('details', { class: 'adv' }, h('summary', null, 'إعدادات متقدمة (UTM ومعاملات مخصصة)'),
      h('div', { class: 'grid2' }, fld('المصدر utm_source', src, 'يُعبأ تلقائياً من القناة'), fld('الوسيط utm_medium', med, 'يُعبأ تلقائياً من القناة'),
        fld('المحتوى utm_content', content, 'لتمييز منشورين أو إعلانين على نفس القناة'), fld('الكلمة utm_term', term, 'للإعلانات البحثية'),
        custom.map(([k, el, d]) => fld(k, el, d))));
    dialog('رابط تتبع جديد', [
      h('p', { class: 'small muted' }, 'ينشئ رابطاً مختصراً على orbit.nx.sa/go/… يوجّه لأي صفحة في منشأتك (الرئيسية، منتج، باقة، حجز، مقال، نموذج…) مع معاملات التتبع. النقرات الآلية والمشبوهة لا تُحتسب.'),
      fld('اسم الرابط', name, 'اسم داخلي يساعدك تعرف الرابط في التقارير', true),
      h('fieldset', { class: 'dest-pick' }, h('legend', null, 'وجهة الرابط'), dp.el),
      h('div', { class: 'grid2' }, fld('القناة', channel, 'أين ستنشر الرابط', true), fld('اسم الحملة utm_campaign', campaign, 'بالإنجليزية الصغيرة وشرطة سفلية')),
      h('div', { class: 'grid2' }, fld('المسوق (اختياري)', aff, 'يُضاف كوده للرابط، ولا يتغير بعد الإنشاء'), fld('ينتهي في (اختياري)', exp, 'بعده يُحوَّل الزائر للصفحة بدون تتبع الحملة')),
      adv, h('div', { class: 'f' }, h('span', null, 'الرابط النهائي'), preview)],
    async () => {
      const ch = CHANNELS.find(c => c[0] === channel.value);
      const r = await api('POST', '/api/app/tracking/links', { name: name.value.trim(), ...dp.value(), channel: ch ? ch[0] : null, affiliate_code: aff.value || null,
        expires_at: exp.value ? new Date(exp.value + 'T23:59:59').toISOString() : null, params: params() });
      toast('أُنشئ الرابط: ' + r.short_url); if (onDone) onDone(r); else route(); return r;
    }, 'إنشاء الرابط');
    name.focus();
  }
  async function viewLinks() {
    if (ctGate('tracking')) return null;
    dirtyCheck = null;
    const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    const list = await api('GET', '/api/app/tracking/links?' + qs);
    const main = shellM('روابط التتبع والروابط المختصرة', can('tracking.write') ? [h('button', { class: 'btn primary', type: 'button', onclick: () => linkDialog() }, icon('plus'), 'رابط جديد')] : null);
    main.appendChild(h('p', { class: 'small muted' }, 'كل رابط مختصر على orbit.nx.sa/go/… يوجّه لصفحة داخل منشأتك فقط، ويحافظ على معاملات UTM وكود المسوق. النقرات الآلية والمشبوهة لا تُحتسب.'));
    main.appendChild(linksTable(list.items));
    // open once: drop ?new so re-rendering the list after creating a link does not reopen the dialog
    if (qs.get('new') && can('tracking.write')) { history.replaceState(null, '', '#/links'); linkDialog(); }
  }
  async function viewLinkDetail(id) {
    if (ctGate('tracking')) return null;
    dirtyCheck = null;
    const [l, st] = await Promise.all([api('GET', `/api/app/tracking/links/${id}`), api('GET', `/api/app/tracking/stats?link=${id}&days=90`)]);
    const out = h('div');
    const setStatus = async (status) => { if (await act(() => api('PATCH', `/api/app/tracking/links/${id}`, { status }), 'حُدّث', out)) viewLinkDetail(id); };
    const main = shellM(l.name, can('tracking.write') ? [
      l.status !== 'active' ? h('button', { class: 'btn', type: 'button', onclick: () => setStatus('active') }, 'تفعيل') : h('button', { class: 'btn', type: 'button', onclick: () => setStatus('paused') }, 'إيقاف مؤقت'),
      l.status !== 'archived' ? h('button', { class: 'btn danger', type: 'button', onclick: () => confirm('أرشفة الرابط؟ سيرجع 404 لكن الإحصاءات تبقى.') && setStatus('archived') }, 'أرشفة') : null] : null);
    main.append(out, h('div', { class: 'card' }, h('div', null, 'الرابط المختصر: ', h('span', { class: 'mono' }, l.short_url), ' ', h('button', { class: 'btn sm', type: 'button', onclick: () => copy(l.short_url) }, icon('copy'), 'نسخ')),
      h('div', null, 'الوجهة: ', h('span', { class: 'mono' }, l.destination)), h('div', null, 'الحالة: ', badge(l.status === 'active' ? 'active' : l.status === 'paused' ? 'suspended' : 'archived')),
      l.affiliate_code ? h('div', null, 'المسوق: ', h('span', { class: 'mono' }, l.affiliate_code)) : null,
      Object.keys(l.params).length ? h('div', { class: 'mono small' }, new URLSearchParams(l.params).toString()) : null));
    if (can('tracking.write')) {
      const dests = await api('GET', '/api/app/tracking/destinations').catch(() => ({ groups: [] }));
      const dp = destPicker(dests, { path: l.destination });
      main.appendChild(h('div', { class: 'card dest-pick' }, h('h3', { class: 'card-title' }, 'تغيير الوجهة'), h('p', { class: 'small muted' }, 'يُحفظ سجل التغيير، وتبقى النقرات والإحصاءات السابقة محسوبة.'), dp.el,
        h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: async () => {
          const path = dp.path(); if (!path) return toast('اختر الصفحة أولاً');
          if (path === l.destination) return toast('هذه هي الوجهة الحالية');
          if (await act(() => api('PATCH', `/api/app/tracking/links/${id}`, { destination: path }), 'حُدّثت الوجهة', out)) viewLinkDetail(id);
        } }, 'حفظ الوجهة'))));
    }
    main.appendChild(statsBlock(st));
    if (l.history.length) main.append(h('h2', null, 'سجل التغييرات'), h('table', null, h('tbody', null, l.history.map(x => h('tr', null, h('td', { class: 'small' }, fmtDate(x.changed_at)), h('td', { class: 'mono' }, x.changed_by),
      h('td', { class: 'mono small' }, `${x.before.destination} → ${x.after.destination}`, x.before.status !== x.after.status ? ` · ${x.before.status} → ${x.after.status}` : ''))))));
  }
  const CHL = { website: 'موقع إلكتروني', blog: 'مدونة', social_media: 'التواصل الاجتماعي', youtube: 'YouTube', podcast: 'بودكاست', email: 'بريد / نشرات', whatsapp: 'واتساب',
  community: 'مجتمعات رقمية', consulting: 'استشارات وعلاقات مهنية', events: 'فعاليات', paid_ads: 'إعلانات مدفوعة', other: 'أخرى' };
const chList = (a) => (a || []).map(c => CHL[c] || c).join('، ');
const SYS_REASON = { registered: 'تسجيل جديد', 'email verified': 'تأكيد البريد', 'auto-approved (program setting)': 'اعتماد تلقائي (حسب إعداد البرنامج)' };
const SYS_ACTOR = { 'public:register': 'المسوّق (التسجيل)', 'public:verify': 'المسوّق (رابط التأكيد)', 'system:auto-approve': 'النظام' };
const ACC = { individual: 'فرد', company: 'شركة', institution: 'مؤسسة' };

  // Shared partners/finance design layer (owner 6.124): Tremor-style KPI cards already
  // exist via kpi(); these add shadcn-like surfaces, Tabler icons, Recharts-style SVG-free
  // funnel/stacked bars and timelines in vanilla, inside the hub identity.
  const finNum = (v) => { const x = parseFloat(v); return isNaN(x) ? 0 : x; };
  const avatar = (name, sub) => h('span', { class: 'fin-person' }, h('span', { class: 'fin-avatar', 'aria-hidden': 'true' }, initials(name)),
    h('span', { class: 'fin-person-t' }, h('b', null, name || '—'), sub ? h('small', null, sub) : null));
  const finHero = (ic, title, sub, stats) => h('section', { class: 'fin-hero' },
    h('div', { class: 'fin-hero-ic' }, icon(ic)),
    h('div', { class: 'fin-hero-t' }, h('h2', null, title), h('p', null, sub)),
    stats && stats.length ? h('div', { class: 'fin-hero-stats' }, stats.filter(Boolean).map(([l, v]) =>
      h('div', null, h('small', null, l), h('b', null, v)))) : null);
  const finFunnel = (title, rows) => {
    const max = Math.max(1, ...rows.map(r => finNum(r[1])));
    return h('section', { class: 'card fin-panel' }, h('div', { class: 'fin-panel-h' }, icon('chart-bar'), h('h3', null, title)),
      rows.map(([l, v, note], i) => h('div', { class: 'fin-funnel-r' },
        h('span', { class: 'fin-funnel-l' }, l), h('span', { class: 'fin-bar' },
          h('i', { style: `width:${Math.max(v ? 4 : 0, Math.round(finNum(v) / max * 100))}%`, class: 'tone' + (i % 4) })),
        h('b', null, typeof v === 'number' ? num(v) : v), note ? h('small', null, note) : null)));
  };
  const finStack = (title, parts) => {
    const total = parts.reduce((a, x) => a + finNum(x[1]), 0);
    return h('section', { class: 'card fin-panel' }, h('div', { class: 'fin-panel-h' }, icon('report-analytics'), h('h3', null, title)),
      h('div', { class: 'fin-stack', role: 'img', 'aria-label': title },
        total ? parts.filter(x => finNum(x[1]) > 0).map((x, i) =>
          h('i', { class: 'tone' + (i % 5), style: `flex:${finNum(x[1])}`, title: `${x[0]}: ${x[2] || x[1]}` })) : h('i', { class: 'tone-empty', style: 'flex:1' })),
      h('div', { class: 'fin-legend' }, parts.map((x, i) =>
        h('span', null, h('i', { class: 'fin-dot tone' + (i % 5) }), x[0], ' ', h('b', null, x[2] || num(finNum(x[1])))))));
  };
  const finSection = (title, ic, ...body) => h('section', { class: 'card raw fin-section' },
    h('div', { class: 'card-header fin-section-h' }, icon(ic), h('h3', { class: 'card-title' }, title)), ...body);
  const finTimeline = (items) => h('ol', { class: 'fin-timeline' }, items.length ? items.map(x =>
    h('li', null, h('span', { class: 'fin-tl-dot' }, icon(x.ic || 'circle-check')),
      h('div', null, h('b', null, x.title), x.sub ? h('p', null, x.sub) : null,
        h('small', null, [x.at ? fmtDate(x.at) : '', x.actor || ''].filter(Boolean).join(' · '))))) :
    h('li', { class: 'muted' }, 'لا أحداث بعد.'));

  async function viewAffiliates() {
    if (ctGate('affiliate')) return null;
    dirtyCheck = null;
    const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    const list = await api('GET', '/api/app/affiliates?' + qs);
    const main = shellM('المسوقون بالعمولة', [
      list.program_url ? h('a', { class: 'btn', href: list.program_url, target: '_blank', rel: 'noopener' }, 'صفحة البرنامج العامة') : null,
      can('affiliates.manage') ? h('button', { class: 'btn primary', type: 'button', onclick: () => {
        const name = h('input', { required: true, maxlength: 160 });
        const email = h('input', { type: 'email', class: 'ltr', maxlength: 160 });
        const phone = h('input', { class: 'ltr', maxlength: 40 });
        const type = h('select', null, Object.entries(ACC).map(([k, l]) => h('option', { value: k }, l)));
        const company = h('input', { maxlength: 160 });
        const country = h('input', { maxlength: 80 });
        const channels = Object.entries(CHL).map(([k, l]) => ({ k, el: h('input', { type: 'checkbox' }), l }));
        dialog('إضافة مسوق', [fld('الاسم', name, null, true),
          fld('البريد الإلكتروني (حساب بوابة المسوق)', email, 'به يدخل بوابته بعد اعتمادك؛ تصدر له رابط تعيين كلمة المرور من صفحته'),
          fld('الجوال', phone),
          h('div', { class: 'grid2' }, fld('النوع', type), fld('الشركة', company)),
          fld('الدولة', country),
          h('div', null, h('div', { class: 'small muted' }, 'القنوات'), channels.map(c => h('label', { class: 'check' }, c.el, h('span', null, c.l))))],
        async () => { const r = await api('POST', '/api/app/affiliates', { display_name: name.value,
            email: email.value || null,
            phone: phone.value || null, account_type: type.value,
            company_name: company.value || null, country: country.value || null,
            channels: channels.filter(c => c.el.checked).map(c => c.k) });
          toast('أُضيف المسوق بانتظار الموافقة'); location.hash = `#/affiliates/${r.id}`; route(); return r; });
      } }, icon('plus'), 'مسوق جديد') : null]);
    const clicks = list.items.reduce((a, x) => a + finNum(x.clicks), 0);
    const refs = list.items.reduce((a, x) => a + finNum(x.referrals), 0);
    const pending = finNum(list.counts.pending_approval) + finNum(list.counts.pending_verification);
    main.appendChild(finHero('users-group', 'شركاء يبيعون معك، وأداؤهم أمامك',
      'راجع طلبات الانضمام، تابع النقرات والإحالات، وادخل ملف أي مسوق لترى عقده وعمولاته وخطه الزمني.',
      [['نشط', num(list.counts.active || 0)], ['بانتظار إجراء', num(pending)], ['إحالات', num(refs)]]));
    main.appendChild(h('div', { class: 'kpi-grid fin-kpis' },
      kpi({ ic: 'users-group', title: 'مسوقون نشطون', value: num(list.counts.active || 0), href: '#/affiliates?status=active',
        rows: [['بانتظار الموافقة', num(list.counts.pending_approval || 0), list.counts.pending_approval ? 'warn' : ''],
          ['بانتظار تأكيد البريد', num(list.counts.pending_verification || 0)]] }),
      kpi({ ic: 'click', title: 'نقرات الروابط', value: num(clicks), foot: 'للمعروضين في القائمة الحالية' }),
      kpi({ ic: 'arrows-split-2', title: 'إحالات مسجلة', value: num(refs), href: '#/referrals',
        rows: [['تحويل النقرة إلى إحالة', clicks ? Math.round(refs / clicks * 1000) / 10 + '%' : '—']] }),
      kpi({ ic: 'alert-triangle', title: 'يحتاج قرارك', value: num(pending), tone: pending ? 'warn' : '',
        foot: pending ? 'طلبات لم تُحسم بعد' : 'لا طلبات معلقة' })));
    main.appendChild(finFunnel('قمع شركاء التسويق', [['نقرات', clicks], ['إحالات', refs],
      ['مسوقون نشطون', finNum(list.counts.active)]]));
    main.appendChild(filterChips([['', 'الكل'], ['pending_approval', 'بانتظار الموافقة'], ['pending_verification', 'بانتظار تأكيد البريد'], ['active', 'نشط'], ['suspended', 'موقوف'], ['rejected', 'مرفوض'], ['closed', 'مغلق']]
      .map(([v, l]) => ({ label: l, active: (qs.get('status') || '') === v, href: '#/affiliates' + (v ? '?status=' + v : ''),
        count: v && list.counts[v] != null ? list.counts[v] : null })), 'تصفية المسوقين حسب الحالة'));
    const q = h('input', { type: 'search', placeholder: 'بحث بالاسم أو البريد أو الكود', value: qs.get('q') || '' });
    main.appendChild(h('form', { class: 'card row', onsubmit: (e) => { e.preventDefault(); const n = new URLSearchParams(qs); if (q.value) n.set('q', q.value); else n.delete('q'); location.hash = '#/affiliates?' + n; } }, h('span', { class: 'spacer' }, q), h('button', { class: 'btn', type: 'submit' }, 'بحث')));
    main.appendChild(finSection('المسوقون', 'users-group', sortableTable(h('table', { class: 'cards' }, h('thead', null, h('tr', null, ['المسوق', 'الكود', 'النوع', 'القنوات', 'النقرات', 'الإحالات', 'التحويل', 'الحالة', 'التسجيل'].map(t => h('th', null, t)))),
      h('tbody', null, list.items.length ? list.items.map(a => h('tr', null,
        h('td', { 'data-label': 'المسوق' }, h('a', { href: `#/affiliates/${a.id}`, class: 'fin-person-link' }, avatar(a.display_name, a.email || ''))),
        h('td', { 'data-label': 'الكود' }, a.code ? h('span', { class: 'fin-code mono' }, a.code) : '—'),
        h('td', { 'data-label': 'النوع' }, ACC[a.account_type] || a.account_type),
        h('td', { 'data-label': 'القنوات', class: 'small' }, chList(a.channels) || '—'),
        h('td', { 'data-label': 'النقرات', 'data-sort-value': a.clicks || 0 }, num(a.clicks)), h('td', { 'data-label': 'الإحالات', 'data-sort-value': a.referrals || 0 }, num(a.referrals)),
        h('td', { 'data-label': 'التحويل', 'data-sort-value': a.clicks ? a.referrals / a.clicks : -1 }, a.clicks ? Math.round(a.referrals / a.clicks * 1000) / 10 + '%' : '—'),
        h('td', { 'data-label': 'الحالة' }, badge(a.status)), h('td', { 'data-label': 'التسجيل', class: 'small', 'data-sort-value': a.created_at || '' }, fmtDate(a.created_at)))) :
        h('tr', null, h('td', { colspan: 9, class: 'muted' }, 'لا يوجد مسوقون بهذا الفرز. شارك صفحة برنامج التسويق بالعمولة لبدء استقبال الطلبات.')))), { label: 'المسوقين' })));
  }
  async function viewAffiliateDetail(id) {
    if (ctGate('affiliate')) return null;
    dirtyCheck = null;
    const a = await api('GET', `/api/app/affiliates/${id}`);
    const out = h('div');
    const reload = () => viewAffiliateDetail(id);
    const setStatus = async (status, needReason, label) => {
      const reason = needReason ? prompt(`سبب ${label} (يُسجّل ويُرسل للمسوق):`) : (prompt(`ملاحظة (اختياري) لـ ${label}:`) || undefined);
      if (needReason && !reason) return;
      if (await act(() => api('POST', `/api/app/affiliates/${id}/status`, { status, reason }), 'حُدّثت الحالة', out)) reload();
    };
    const T2 = { pending_verification: [['pending_approval', 'اعتبار البريد مؤكدا', false], ['rejected', 'رفض', true]], pending_approval: [['active', 'موافقة وتفعيل', false], ['rejected', 'رفض', true]],
      active: [['suspended', 'إيقاف', true], ['closed', 'إغلاق', true]], suspended: [['active', 'إعادة تفعيل', false], ['closed', 'إغلاق', true]], rejected: [['active', 'موافقة وتفعيل', false], ['closed', 'إغلاق', true]], closed: [] };
    const main = shellM(`${a.display_name}`, can('affiliates.manage') ? (T2[a.status] || []).map(([s, l, r]) => h('button', { class: 'btn' + (s === 'active' ? ' primary' : r ? ' danger' : ''), type: 'button', onclick: () => setStatus(s, r, l) }, l)) : null);
    main.appendChild(out);
    main.appendChild(finHero('user-check', a.display_name,
      `${ACC[a.account_type] || a.account_type}${a.company_name ? ' · ' + a.company_name : ''} · ${a.country || '—'} · كود ${a.code || 'يُنشأ عند الموافقة'}`,
      [['نقرات ٩٠ يومًا', num(a.stats.clicks)], ['إحالات ناجحة', num(a.stats.successful_referrals)],
       ['التحويل', a.stats.conversion_rate + '%']]));
    main.appendChild(h('div', { class: 'kpi-grid fin-kpis' },
      kpi({ ic: 'click', title: 'النقرات (٩٠ يومًا)', value: num(a.stats.clicks),
        rows: [['زوار فريدون', num(a.stats.unique_visitors)], ['ضمن الإسناد الآن', num(a.stats.active_attributions)]] }),
      kpi({ ic: 'users', title: 'عملاء مهتمون', value: num(a.stats.interested_leads) }),
      kpi({ ic: 'circle-check', title: 'إحالات ناجحة', value: num(a.stats.successful_referrals),
        rows: [['نسبة التحويل', a.stats.conversion_rate + '%', 'good']] }),
      kpi({ ic: 'file-text', title: 'العقد والشروط', value: a.terms_version || '—', unit: a.terms_version ? 'إصدار الشروط' : null,
        foot: a.terms_accepted_at ? 'قُبلت ' + fmtDate(a.terms_accepted_at) : 'لم تُقبل بعد' })));
    main.appendChild(finFunnel('رحلة إحالات هذا المسوق', [['نقرات', a.stats.clicks],
      ['زوار فريدون', a.stats.unique_visitors], ['عملاء مهتمون', a.stats.interested_leads],
      ['إحالات ناجحة', a.stats.successful_referrals]]));
    main.appendChild(h('div', { class: 'grid2' },
      h('div', { class: 'card' }, h('h2', null, 'بيانات المسوق'), h('div', null, 'الحالة: ', badge(a.status), a.status_reason ? h('span', { class: 'small muted' }, ` · ${a.status_reason}`) : null),
        h('div', null, 'البريد: ', h('span', { class: 'mono' }, a.email || '—'), a.email_verified ? ' ✓' : ' (غير مؤكد)'), h('div', null, 'الجوال: ', h('span', { class: 'mono' }, a.phone || '—')),
        h('div', null, 'النوع: ', ACC[a.account_type] || a.account_type, a.company_name ? ` · ${a.company_name}` : ''), h('div', null, 'الدولة: ', a.country || '—'),
        h('div', null, 'القنوات: ', chList(a.channels) || '—'), a.website ? h('div', null, 'الموقع: ', h('a', { href: a.website, target: '_blank', rel: 'noopener noreferrer', class: 'mono' }, a.website)) : null,
        (a.social_profiles || []).length ? h('div', null, 'الحسابات: ', a.social_profiles.map(u => h('a', { href: u, target: '_blank', rel: 'noopener noreferrer', class: 'mono small' }, u + ' '))) : null,
        a.experience ? h('p', { class: 'pre small' }, a.experience) : null,
        h('div', { class: 'small muted' }, `الشروط المقبولة: الإصدار ${a.terms_version || '—'} · ${fmtDate(a.terms_accepted_at)}`)),
      h('div', { class: 'card' }, h('h2', null, 'الكود والأداء'),
        h('div', null, 'الكود الحالي: ', h('strong', { class: 'mono' }, a.code || '— (يُنشأ عند الموافقة)')),
        a.codes.length > 1 ? h('div', { class: 'small' }, 'أكواد سابقة: ', a.codes.filter(c => c.status !== 'active').map(c => h('span', null, h('span', { class: 'mono' }, c.code), ` (${c.status === 'alias' ? 'ما زال يعمل' : 'متوقف'}) `,
          c.status === 'alias' && can('affiliates.manage') ? h('button', { class: 'btn sm', type: 'button', onclick: async () => { if (confirm(`إيقاف الكود القديم ${c.code}؟ الروابط المنشورة به لن تُنسب بعد الآن.`) && await act(() => api('POST', `/api/app/affiliates/${id}/retire-code`, { code: c.code }), 'أُوقف', out)) reload(); } }, 'إيقاف') : null))) : null,
        a.status === 'active' && can('affiliates.manage') ? h('button', { class: 'btn sm', type: 'button', onclick: async () => { const c = prompt('الكود الجديد (يبقى القديم يعمل للروابط المنشورة):', a.code); if (c && c !== a.code && await act(() => api('POST', `/api/app/affiliates/${id}/code`, { code: c }), 'تغيّر الكود', out)) reload(); } }, 'تغيير الكود') : null,
        h('div', { class: 'grid', style: null }, [['النقرات (90 يوما)', a.stats.clicks], ['زوار فريدون', a.stats.unique_visitors], ['ضمن الإسناد الآن', a.stats.active_attributions], ['عملاء مهتمون', a.stats.interested_leads], ['ناجحة', a.stats.successful_referrals], ['التحويل', a.stats.conversion_rate + '%']]
          .map(([l, v]) => h('div', null, h('div', { class: 'small muted' }, l), h('div', { class: 'stat' }, v)))),
        Object.keys(a.touch_outcomes).length ? h('div', { class: 'small muted' }, 'نتائج النقرات: ', Object.entries(a.touch_outcomes).map(([k, v]) => `${TOUCH_AR[k] || k}: ${v}`).join(' · ')) : null)));
    // Marketer portal account (096): his own sign-in to see his link,
    // referrals, commissions and payout state. The tenant issues the
    // one-time activation/reset link here and copies it to him; approval
    // and suspension above govern whether he can sign in at all.
    if (a.portal) {
      const portal = a.portal; const acc = portal.account;
      const linkSlot = h('div');
      const issueLink = async () => {
        let email = null;
        if (!acc && !a.email) {
          email = prompt('بريد المسوق لإنشاء حساب بوابته:');
          if (!email) return;
        }
        const r = await act(() => api('POST', `/api/app/affiliates/${id}/portal/link`,
          email ? { email } : {}), null, out);
        if (!r) return;
        clear(linkSlot);
        linkSlot.appendChild(h('p', { class: 'small muted' },
          `رابط تعيين كلمة المرور لـ ${r.email} — يظهر مرة واحدة، انسخه وأرسله للمسوق. صالح حتى ${fmtDate(r.expires_at)}، وينتهي بعد أول استخدام.`));
        linkSlot.appendChild(copyRow(r.url));
      };
      main.appendChild(h('div', { class: 'card' }, h('h2', null, 'بوابة المسوق'),
        h('p', { class: 'small muted' },
          'حساب دخول خاص بهذا المسوق يرى فيه رابطه وإحالاته وعمولاته وحالة صرفه هو فقط. لا يدخل إلا وهو معتمد نشط، وتعليقه يقطع دخوله فورًا وينهي جلساته.'),
        h('div', null, 'رابط البوابة: ', h('a', { href: portal.portal_url, target: '_blank', rel: 'noopener', class: 'mono small' }, portal.portal_url)),
        acc ? h('div', null,
          h('div', null, 'بريد الدخول: ', h('span', { class: 'mono' }, acc.email),
            acc.has_password ? ' · كلمة المرور معيّنة' : ' · لم يعيّن كلمة مرور بعد'),
          h('div', null, 'التحقق بخطوتين: ', acc.mfa_enabled ? 'مفعّل' : 'متوقف',
            ' · جلسات نشطة: ', num(acc.active_sessions),
            acc.last_login_at ? ` · آخر دخول ${fmtDate(acc.last_login_at)}` : ' · لم يدخل بعد'),
          acc.locked ? h('div', { class: 'small' }, `الحساب مقفل مؤقتًا بعد محاولات دخول خاطئة حتى ${fmtDate(acc.locked_until)}.`) : null)
          : h('p', { class: 'small muted' }, a.email
            ? 'لا حساب بوابة بعد. أصدر رابط التفعيل فيُنشأ الحساب ببريده المسجل.'
            : 'لا بريد مسجل لهذا المسوق، فلا حساب بوابة بعد. أصدر رابط التفعيل وأدخل بريده.'),
        linkSlot,
        can('affiliates.manage') ? h('div', { class: 'row' },
          h('button', { class: 'btn sm', type: 'button', onclick: issueLink },
            acc && acc.has_password ? 'رابط إعادة تعيين كلمة المرور' : 'إصدار رابط تفعيل البوابة'),
          acc && acc.active_sessions ? h('button', { class: 'btn sm', type: 'button', onclick: async () => {
            if (confirm('إنهاء كل جلسات بوابة هذا المسوق الآن؟')
              && await act(() => api('POST', `/api/app/affiliates/${id}/portal/sessions/end`, {}), 'أُنهيت الجلسات', out)) reload();
          } }, 'إنهاء جلساته') : null,
          acc && acc.mfa_enabled ? h('button', { class: 'btn sm', type: 'button', onclick: async () => {
            if (confirm('إعادة تعيين التحقق بخطوتين لهذا المسوق؟ سيحتاج تفعيله من جديد، وستنتهي جلساته.')
              && await act(() => api('POST', `/api/app/affiliates/${id}/portal/mfa-reset`, {}), 'أُعيد تعيين التحقق بخطوتين', out)) reload();
          } }, 'إعادة تعيين التحقق بخطوتين') : null,
          acc && acc.locked ? h('button', { class: 'btn sm', type: 'button', onclick: async () => {
            if (await act(() => api('POST', `/api/app/affiliates/${id}/portal/unlock`, {}), 'فُك القفل', out)) reload();
          } }, 'فك قفل الدخول') : null) : null));
    }
    if (a.pages.length) main.appendChild(finFunnel('الأداء حسب الصفحة',
      a.pages.map(p => [p.slug, p.clicks, `${num(p.leads)} عميل مهتم`])));
    main.append(h('h2', null, 'الإحالات'), referralsTable(a.referrals.map(r => ({ ...r, affiliate_name: a.display_name, affiliate_id: a.id }))));
    if (can('commissions.read')) {
      const fin = await api('GET', `/api/app/affiliates/${id}/finance`);
      main.append(h('h2', null, 'العمولات والأرصدة'), fin.balances.length ? h('div', { class: 'grid' }, fin.balances.flatMap(b => [['معلّقة', b.pending], ['معتمدة', b.approved], ['مستحقة الصرف', b.payable], ['مدفوعة', b.paid], ['معكوسة', b.reversed]]
        .map(([l, v]) => h('div', { class: 'card' }, h('div', { class: 'muted small' }, l), h('div', { class: 'stat' }, moneyEl(v, b.currency)))))) : h('p', { class: 'muted' }, 'لا توجد حركات مالية بعد.'),
      h('a', { class: 'btn sm', href: '#/commissions' }, 'كل العمولات'),
      a.status === 'closed' ? h('p', { class: 'small muted' },
        'تسوية رصيد المسوق المغلق تتم من «الصرف والسحب» في قسم المالية.') : '');
    }
    main.appendChild(finSection('الخط الزمني للحالة', 'history', h('div', { class: 'fin-pad' },
      finTimeline(a.history.map(x => ({ at: x.at, ic: x.to_status === 'active' ? 'circle-check' : 'clock',
        title: (x.from_status ? `${MKT_STATUS[x.from_status] || x.from_status} ← ` : '') + (MKT_STATUS[x.to_status] || x.to_status),
        sub: SYS_REASON[x.reason] || x.reason || '', actor: SYS_ACTOR[x.actor_label] || x.actor_label || '' }))))));
  }
  function referralsTable(items) {
    return sortableTable(h('table', null, h('thead', null, h('tr', null, ['الإحالة', 'المسوق', 'العميل المحتمل', 'الصفحة', 'الحالة', 'التاريخ', ''].map(t => h('th', null, t)))),
      h('tbody', null, items.length ? items.map(r => h('tr', null, h('td', { class: 'mono' }, `R-${String(r.id).padStart(5, '0')}`), h('td', null, h('a', { href: `#/affiliates/${r.affiliate_id}` }, r.affiliate_name)),
        h('td', null, h('a', { class: 'mono', href: `#/leads/${r.lead_id}` }, r.lead_ref), r.interest ? h('div', { class: 'small muted' }, r.interest) : null), h('td', { class: 'mono small' }, r.page_slug || '—'),
        h('td', null, badge(r.status === 'pending' ? r.stage : r.status === 'approved' ? 'successful' : r.status),
          MKT_STATUS[r.status === 'pending' ? r.stage : r.status] || r.status,
          r.status === 'pending' && r.stage === 'awaiting_payment' ? h('div', { class: 'small muted' }, 'بانتظار تحصيل الدفعة لتأكيد النجاح') : null,
          r.status === 'approved' ? h('div', { class: 'small muted' }, 'دفعة مؤكدة محصّلة، والعمولة مستحقة') : null,
          r.status_reason ? h('div', { class: 'small muted' }, r.status_reason) : null), h('td', { class: 'small', 'data-sort-value': r.created_at || '' }, fmtDate(r.created_at)),
        h('td', null, can('referrals.manage') && ['pending', 'approved'].includes(r.status) ? h('button', { class: 'btn sm', type: 'button', onclick: () => reviewDialog(r) }, 'مراجعة') : null))) : h('tr', null, h('td', { colspan: 7, class: 'muted' }, 'لا توجد إحالات.')))), { label: 'الإحالات' });
  }
  function reviewDialog(r) {
    const opts = r.status === 'approved' ? [['paid', 'مدفوعة'], ['rejected', 'مرفوضة']]
      : ['interested_lead', 'qualified', 'in_progress', 'awaiting_payment', 'rejected', 'cancelled']
        .map(s => [s, MKT_STATUS[s]]);
    const st = h('select', null, opts.map(([s, l]) => h('option', { value: s }, l)));
    st.value = r.status === 'approved' ? 'paid'
      : ['interested_lead', 'qualified', 'in_progress', 'awaiting_payment'].includes(r.stage) ? r.stage : 'qualified';
    const reason = h('textarea', { required: true, placeholder: 'السبب (يُسجّل في سجل العميل والتدقيق)' });
    dialog(`مراجعة الإحالة R-${String(r.id).padStart(5, '0')}`, [h('p', { class: 'small muted' }, 'الإحالة لا تصبح ناجحة من هنا: النجاح يتطلب دفعة مؤكدة محصّلة، وبعدها تُعلَّم العمولة مدفوعة من هنا.'),
      h('label', { class: 'f' }, h('span', null, 'الحالة'), st), h('label', { class: 'f' }, h('span', null, 'السبب'), reason)],
    async () => { const x = await api('POST', `/api/app/referrals/${r.id}/review`, { status: st.value, reason: reason.value }); toast('حُفظت المراجعة'); route(); return x; });
  }
  async function viewReferrals() {
    if (ctGate('affiliate')) return null;
    dirtyCheck = null;
    const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    const list = await api('GET', '/api/app/referrals?' + qs);
    const main = shellM('الإحالات');
    const byStatus = (st) => list.items.filter(r => st === 'successful' ? ['approved', 'paid'].includes(r.status) : r.status === 'pending' ? r.stage === st : r.status === st).length;
    main.appendChild(finHero('arrows-split-2', 'كل إحالة مثبتة لصاحبها',
      'من اهتمام العميل خلال مدة الإسناد إلى الدفعة المؤكدة، بلا نزاع على صاحب الإحالة.',
      [['إجمالي المعروض', num(list.items.length)], ['قيد المراجعة', num(byStatus('under_review'))],
       ['ناجحة', num(byStatus('successful'))]]));
    main.appendChild(h('div', { class: 'kpi-grid fin-kpis' },
      kpi({ ic: 'alert-triangle', title: 'قيد المراجعة', value: num(byStatus('under_review')), href: '#/referrals?status=under_review',
        tone: byStatus('under_review') ? 'warn' : '', foot: 'تحتاج حسمًا منك' }),
      kpi({ ic: 'users', title: 'عملاء مهتمون ومؤهلون', value: num(byStatus('interested_lead') + byStatus('qualified')) }),
      kpi({ ic: 'trending-up', title: 'قيد التنفيذ وبانتظار الدفع', value: num(byStatus('in_progress') + byStatus('awaiting_payment')) }),
      kpi({ ic: 'circle-check', title: 'ناجحة بدفعة مؤكدة', value: num(byStatus('successful')) })));
    main.appendChild(finFunnel('قمع الإحالات المعروضة', [['مهتم', byStatus('interested_lead')],
      ['مؤهل', byStatus('qualified')], ['قيد التنفيذ', byStatus('in_progress')],
      ['بانتظار الدفع', byStatus('awaiting_payment')], ['ناجحة', byStatus('successful')]]));
    main.appendChild(filterChips([['', 'الكل'], ['under_review', 'قيد المراجعة'], ['interested_lead', 'عميل مهتم'], ['qualified', 'مؤهل'], ['in_progress', 'قيد التنفيذ'], ['awaiting_payment', 'بانتظار الدفع'], ['successful', 'ناجحة'], ['paid', 'مدفوعة'], ['rejected', 'مرفوضة']]
      .map(([v, l]) => ({ label: l, active: (qs.get('status') || '') === v, href: '#/referrals' + (v ? '?status=' + v : '') })), 'تصفية الإحالات حسب الحالة'));
    main.appendChild(h('p', { class: 'small muted' }, 'تُنشأ الإحالة عندما يسجّل العميل اهتمامه خلال مدة الإسناد، وتثبت للمسوق. الإحالات قيد المراجعة تشمل العملاء الحاليين والإحالة الذاتية المحتملة والمسوقين غير النشطين.'));
    const rq = h('input', { type: 'search', placeholder: 'تصفية فورية بالمسوق أو العميل أو الصفحة' });
    const rSlot = h('div'); const drawRefs = () => { clear(rSlot); const qv = rq.value.trim();
      rSlot.appendChild(referralsTable(qv ? list.items.filter(r =>
        JSON.stringify(r).toLowerCase().includes(qv.toLowerCase())) : list.items)); };
    rq.addEventListener('input', drawRefs); drawRefs();
    main.appendChild(h('div', { class: 'card row fin-toolbar' }, icon('search'), h('span', { class: 'spacer' }, rq)));
    main.appendChild(finSection('الإحالات', 'arrows-split-2', rSlot));
  }
  async function viewAffiliateProgram() {
    if (ctGate('affiliate')) return null;
    const pr = await api('GET', '/api/app/affiliate-program');
    const out = h('div');
    const st = clone(pr.settings);
    const page = clone(pr.page || {});
    dirtyCheck = null;
    const main = shellM('إعدادات برنامج التسويق بالعمولة', [pr.program_url ? h('a', { class: 'btn', href: pr.program_url, target: '_blank', rel: 'noopener' }, 'صفحة البرنامج العامة') : null]);
    main.appendChild(out);
    main.appendChild(finHero('award', 'برنامج التسويق بالعمولة',
      'سياسة الموافقة ونصوص الصفحة العامة والشروط والعقد الإلكتروني ومجموعات المسوقين، من مكان واحد.',
      [['سياسة الموافقة', st.approval_mode === 'auto' ? 'تلقائية' : 'يدوية'],
       ['إصدار الشروط', (pr.terms.find(x => x.is_current) || {}).version || '—']]));
    const mode = h('select', null, h('option', { value: 'manual' }, 'موافقة يدوية (افتراضي)'), h('option', { value: 'auto' }, 'موافقة تلقائية بعد تأكيد البريد')); mode.value = st.approval_mode;
    const maxLinks = h('input', { type: 'number', min: 1, max: 1000, value: st.max_links_per_affiliate || 100 });
    const types = Object.entries(ACC).map(([k, l]) => ({ k, el: h('input', { type: 'checkbox', checked: st.allow_account_types.includes(k) }), l }));
    const LANGS = { type: 'object', properties: {
      hero_headline: { type: 'string', maxLength: 110, description: 'يترك فارغا لاستخدام النص الافتراضي' }, hero_subheadline: { type: 'string', maxLength: 320, description: '{days} تُستبدل بمدة الإسناد الحالية' },
      commission_text: { type: 'string', maxLength: 600, description: 'سياسة العمولة المعتمدة كما تظهر للعامة. اتركه فارغا حتى تعتمدها الإدارة (لا أرقام غير معتمدة).' },
      payout_text: { type: 'string', maxLength: 600, description: 'مواعيد وطريقة الصرف المعتمدة. فارغ حتى الاعتماد.' },
      extra_faq: { type: 'array', maxItems: 6, items: { type: 'object', required: ['q', 'a'], properties: { q: { type: 'string', maxLength: 200 }, a: { type: 'string', maxLength: 800 } } } } } };
    main.appendChild(h('div', { class: 'card' }, h('h2', null, 'التسجيل والموافقة'),
      h('label', { class: 'f' }, h('span', null, 'سياسة الموافقة على الطلبات'), mode),
      h('label', { class: 'f' }, h('span', null, 'أقصى عدد للروابط المختصرة النشطة لكل مسوّق'), maxLinks),
      h('div', { class: 'row' }, h('span', null, 'أنواع الحسابات المسموحة:'), types.map(x => h('label', { class: 'check' }, x.el, h('span', null, x.l)))),
      h('h2', null, 'نصوص صفحة برنامجك العامة'), h('p', { class: 'small muted' }, 'هذه نصوص منشأتك أنت، وتظهر في صفحة برنامجك العامة. الحفظ هنا يطبَّق مباشرة، ولا تُنسخ نصوص برنامج المنصة.'),
      field({ type: 'object', properties: { ar: LANGS, en: LANGS } }, 'page', () => page, (v) => { Object.keys(page).forEach(k => delete page[k]); Object.assign(page, v || {}); }),
      can('settings.manage') ? h('button', { class: 'btn primary', type: 'button', onclick: () => act(() => api('PUT', '/api/app/affiliate-program', { approval_mode: mode.value, max_links_per_affiliate: Number(maxLinks.value), allow_account_types: types.filter(x => x.el.checked).map(x => x.k), page }), 'حُفظت الإعدادات', out) }, 'حفظ') : null));
    const cur = pr.terms.find(x => x.is_current);
    const nextV = cur && /^\d+$/.test(cur.version) ? String(Number(cur.version) + 1) : '';
    const v = h('input', { type: 'text', class: 'ltr', placeholder: 'مثال: 2', value: nextV }); const ar = h('textarea', { rows: 14 }); const en = h('textarea', { rows: 14, class: 'ltr' });
    const cAr = h('textarea', { rows: 18 }); const cEn = h('textarea', { rows: 18, class: 'ltr' });
    if (cur) { ar.value = cur.lang_ar; en.value = cur.lang_en; }
    cAr.value = (cur && cur.contract_ar) || (pr.contract_defaults || {}).ar || '';
    cEn.value = (cur && cur.contract_en) || (pr.contract_defaults || {}).en || '';
    const out2 = h('div');
    main.appendChild(h('div', { class: 'card' }, h('h2', null, 'شروط التسويق بالعمولة والعقد الإلكتروني'), h('p', { class: 'small muted' }, `الإصدار الحالي: ${cur ? cur.version : '—'}. الشروط والعقد حزمة قانونية واحدة بإصدار واحد: عدّل هنا ثم انشر كإصدار جديد، فينعكس تلقائيًا في صفحة الشروط الظاهرة في الموقع وفي عقد كل مسوّق جديد، ويُطلب من المسوقين الحاليين إعادة التوقيع. العقود الموقعة سابقًا تحتفظ بلقطتها كاملة ولا تتغير أبدًا.`),
      out2,
      h('label', { class: 'f' }, h('span', null, 'رقم الإصدار الجديد'), v),
      h('h3', null, 'أولًا: شروط برنامج التسويق بالعمولة'), h('p', { class: 'small muted' }, 'تظهر في صفحة الشروط بالموقع، وتُرفق ملحقًا داخل العقد الموقع. كل بند عنوان في سطر ثم نصه، ويفصل بين البنود سطر فارغ.'),
      h('label', { class: 'f' }, h('span', null, 'نص الشروط العربي'), ar), h('label', { class: 'f' }, h('span', null, 'English terms text'), en),
      h('h3', null, 'ثانيًا: نص عقد اتفاقية التسويق بالعمولة'), h('p', { class: 'small muted' }, 'صيغة العقد بين الشركة طرفًا أول والمسوّق طرفًا ثانيًا، وليست نسخًا من الشروط. كل بند عنوان في سطر ثم نصه، ويفصل بين البنود سطر فارغ. تظهر بيانات الطرفين وتاريخ التوقيع والاعتماد آليًا في صدر العقد وخاتمته.'),
      h('p', { class: 'small muted' }, 'رموز اختيارية داخل النص تُستبدل آليًا عند العرض والتوقيع: ', h('span', { class: 'mono' }, '{{company_name}} {{marketer_name}} {{marketer_code}} {{nationality}} {{id_type}} {{id_number}} {{signed_date}} {{terms_version}}')),
      h('label', { class: 'f' }, h('span', null, 'نص العقد العربي'), cAr), h('label', { class: 'f' }, h('span', null, 'English contract text'), cEn),
      can('settings.manage') ? h('button', { class: 'btn primary', type: 'button', onclick: async () => { if (confirm(`نشر الإصدار ${v.value} من الشروط والعقد؟ العقود الموقعة لن تتغير.`) && await act(() => api('POST', '/api/app/affiliate-program/terms', { version: v.value, lang_ar: ar.value, lang_en: en.value, contract_ar: cAr.value, contract_en: cEn.value }), 'نُشر الإصدار', out2)) viewAffiliateProgram(); } }, 'نشر الشروط والعقد كإصدار جديد') : null,
      h('table', null, h('tbody', null, pr.terms.map(x => h('tr', null, h('td', null, `v${x.version}`, x.is_current ? [' ', badge('active')] : null), h('td', { class: 'small' }, fmtDate(x.created_at)), h('td', { class: 'mono small' }, x.created_by || '')))))));
    // groups (§38): used by commission rules and per-page audience
    const [groups, affs] = await Promise.all([api('GET', '/api/app/affiliate-groups'), api('GET', '/api/app/affiliates?status=active')]);
    const groupDialog = (g) => {
      const name = h('input', { required: true, value: g ? g.name : '' }); const key = h('input', { required: true, class: 'ltr', value: g ? g.key : '', placeholder: 'vip-partners', readonly: !!g });
      const boxes = affs.items.map(a => ({ id: a.id, el: h('input', { type: 'checkbox', checked: !!g && g.members.includes(a.id) }), l: `${a.display_name} (${a.code || '—'})` }));
      dialog(g ? `مجموعة: ${g.name}` : 'مجموعة مسوقين جديدة', [h('label', { class: 'f' }, h('span', null, 'الاسم'), name), h('label', { class: 'f' }, h('span', null, 'المعرّف'), key),
        h('div', null, h('div', { class: 'small muted' }, 'الأعضاء (المسوقون النشطون)'), boxes.map(b => h('label', { class: 'check' }, b.el, h('span', null, b.l))))],
      async () => { const x = await api('PUT', '/api/app/affiliate-groups', { key: key.value, name: name.value, members: boxes.filter(b => b.el.checked).map(b => b.id) }); toast('حُفظت المجموعة'); viewAffiliateProgram(); return x; });
    };
    main.appendChild(h('div', { class: 'card' }, h('div', { class: 'row' }, h('h2', null, 'مجموعات المسوقين'), h('span', { class: 'spacer' }),
      can('affiliates.manage') ? h('button', { class: 'btn', type: 'button', onclick: () => groupDialog(null) }, icon('plus'), 'مجموعة') : null),
      h('p', { class: 'small muted' }, 'استخدم المجموعات لتنظيم مسوقي منشأتك أو لقاعدة عمولة خاصة بمجموعة.'),
      groups.items.length ? h('table', null, h('tbody', null, groups.items.map(g => h('tr', null, h('td', null, g.name), h('td', { class: 'mono small' }, g.key), h('td', null, `${g.members.length} مسوق`),
        h('td', null, can('affiliates.manage') ? h('button', { class: 'btn sm', type: 'button', onclick: () => groupDialog(g) }, 'تعديل') : null))))) : h('p', { class: 'muted' }, 'لا توجد مجموعات.')));
  }

  // ---------- requests / leads / customers lifecycle (owner 6.90) ----------
  // One lifecycle in three sections: a request is one form submission, a lead is the
  // person behind one or more requests, a customer exists only after conversion.
  const NOTE_AR = { exclusions: 'الزيارات الآلية والطلبات المزعجة والمكررة مستبعدة، وكل عميل محتمل يُحسب مرة واحدة.',
    collected_money: 'المبالغ هي المحصّل فعلا: الدفعات المؤكدة ناقص المسترد، حسب تاريخ الدفع. لا تُخلط بقيمة عقود.',
    attribution_models: 'تقارير الصفحة والمصدر تنسب العميل المحتمل لمكان تحويله. العمولة لأول إحالة صحيحة خلال مدة الإسناد كما هي، و«آخر مصدر قبل الشراء» في المصادر والحملات قراءة تحليلية فقط لا تغيّر عمولة أحد.',
    product_payments_only: 'فلتر المنتج يطبَّق على المدفوعات فقط، لأن الزيارات والعملاء المحتملين غير مرتبطين بمنتج.' };
  const pctTxt = (v) => (v == null ? '—' : `${v}%`);
  const BY = { page: 'الصفحة', source: 'المصدر', device: 'الجهاز', affiliate: 'المسوق', campaign: 'الحملة', day: 'اليوم' };
  const DEV = { mobile: 'جوال', desktop: 'كمبيوتر', tablet: 'جهاز لوحي' };
  function filtersForm(qs, base, extra = []) {
    const from = h('input', { type: 'date', value: qs.get('from') || '' }); const to = h('input', { type: 'date', value: qs.get('to') || '' });
    return h('form', { class: 'card row', onsubmit: (e) => { e.preventDefault();
      const p = new URLSearchParams(qs); for (const [k, el] of [['from', from], ['to', to], ...extra]) { if (el.value) p.set(k, el.value); else p.delete(k); }
      location.hash = base + '?' + p; } },
    h('label', { class: 'f' }, h('span', null, 'من'), from), h('label', { class: 'f' }, h('span', null, 'إلى'), to),
    extra.map(([k, el, label]) => h('label', { class: 'f' }, h('span', null, label), el)), h('button', { class: 'btn', type: 'submit' }, 'تطبيق'));
  }
  function funnelBlock(f) {
    const stat = (k, v, sub) => h('div', { class: 'card' }, h('div', { class: 'muted small' }, k), h('div', { class: 'stat' }, v), sub ? h('div', { class: 'small muted' }, sub) : null);
    const m = f.money.find(x => x.currency === 'SAR') || f.money[0];
    const steps = [['زوار فريدون', f.traffic.unique_visitors], ['نقرات الأزرار', f.traffic.cta_clicks], ['بدء تعبئة نموذج', f.traffic.form_starts], ['عملاء محتملون', f.leads.leads],
      ['مؤهلون', f.leads.qualified], ['عملاء', f.leads.customers], ['دفعات مؤكدة', m ? m.payments : 0]];
    const top = Math.max(1, ...steps.map(s => s[1]));
    return h('div', null,
      h('div', { class: 'grid' }, stat('الزيارات', f.traffic.visits, `${f.traffic.unique_visitors} زائر فريد`), stat('عملاء محتملون', f.leads.leads, `نموذج ${f.leads.form_leads} · واتساب ${f.leads.whatsapp_leads}`),
        stat('تحويل الزائر لعميل محتمل', pctTxt(f.rates.visitor_to_lead)), stat('عملاء', f.leads.customers, `إحالات ناجحة ${f.leads.successful_referrals}`),
        stat('المحصّل', m ? moneyEl(m.collected, m.currency) : '—', m ? ['الصافي المؤهل ', moneyEl(m.net_collected, m.currency)] : 'لا دفعات مؤكدة في الفترة'),
        f.commissions ? stat('العمولات', f.commissions.length ? f.commissions.map((c, i) => [i ? ' · ' : null, moneyEl(c.due, c.currency)]) : '—', f.commissions.length ? ['مدفوعة ', f.commissions.map((c, i) => [i ? ' · ' : null, moneyEl(c.paid, c.currency)])] : null) : null,
        f.roi ? stat('العائد على الحملة', pctTxt(f.roi.roi_percent), ['التكلفة ', moneyEl(f.roi.cost, f.roi.currency)]) : null),
      h('div', { class: 'card' }, h('h2', null, 'مؤشرات التحويل'), h('p', { class: 'small muted' }, 'الخطوات بوحدات مختلفة (زوار، نقرات، أشخاص، دفعات) فلا تُقرأ كقمع متسلسل واحد.'), h('table', { class: 'funnel' }, h('tbody', null, steps.map(([k, v]) => h('tr', null, h('th', null, k),
        h('td', { class: 'barcell' }, h('progress', { class: 'bar', value: v, max: top, 'aria-label': k })), h('td', { class: 'num' }, v))))),
        h('div', { class: 'grid small' }, [['نقر الأزرار من المشاهدات', pctTxt(f.rates.cta_click_rate)], ['ترك النموذج بعد البدء', pctTxt(f.rates.form_abandonment)], ['عميل محتمل ← مؤهل', pctTxt(f.rates.lead_to_qualified)],
          ['عميل محتمل ← عميل', pctTxt(f.rates.lead_to_customer)], ['الإيراد لكل زائر', (f.rates.revenue_per_visitor ? moneyEl(f.rates.revenue_per_visitor) : '—')], ['الإيراد لكل عميل محتمل', (f.rates.revenue_per_lead ? moneyEl(f.rates.revenue_per_lead) : '—')],
          ['تكلفة اكتساب العميل عبر المسوقين', (f.rates.affiliate_acquisition_cost ? moneyEl(f.rates.affiliate_acquisition_cost) : '—')]].map(([k, v]) => h('div', null, h('span', { class: 'muted' }, k + ': '), v)))),
      h('ul', { class: 'small muted' }, (f.note_codes || []).map(c => h('li', null, NOTE_AR[c]))));
  }
  function breakdownTable(b) {
    const hasCom = b.items.some(i => i.commissions !== undefined); const hasCost = b.by === 'campaign'; const hasCollected = b.items.some(i => i.collected != null);
    const lbl = (i) => b.by === 'page' && !i.key ? h('span', { class: 'muted' }, 'صفحات أخرى') : b.by === 'device' ? (DEV[i.label] || i.label) : b.by === 'page' && i.key ? h('span', { class: 'mono small' }, i.label) : b.by === 'affiliate' && i.key ? h('a', { href: `#/affiliates/${i.key}` }, i.label)
      : b.by === 'campaign' && i.key ? h('a', { href: `#/campaigns/${i.key}` }, i.label) : i.label === 'direct' ? 'مباشر' : i.label;
    return h('table', null, h('thead', null, h('tr', null, [BY[b.by], 'زيارات', 'زوار', 'عملاء محتملون', 'تحويل', 'عملاء', ...(hasCollected ? ['المحصّل'] : []), ...(hasCom ? ['العمولات'] : []), ...(hasCost ? ['التكلفة'] : [])].map(t => h('th', null, t)))),
      h('tbody', null, b.items.length ? b.items.map(i => h('tr', null, h('td', null, lbl(i)), h('td', null, i.visits), h('td', null, i.unique_visitors), h('td', null, i.leads), h('td', null, pctTxt(i.visitor_to_lead)),
        h('td', null, i.customers), h('td', null, i.collected == null ? '—' : moneyEl(i.collected)), hasCom ? h('td', null, i.commissions == null ? '—' : moneyEl(i.commissions)) : null, hasCost ? h('td', null, i.cost == null ? '—' : moneyEl(i.cost)) : null))
        : h('tr', null, h('td', { colspan: 9, class: 'muted' }, 'لا توجد بيانات في هذه الفترة.'))));
  }
  // ---------------- Analytics 360 (owner 6.58) ----------------
  // One request (/analytics/overview) feeds every tab; a click on any page, source, campaign, device or
  // country adds it as a filter (drill-down). Filters, period and tab live in the URL hash, so a view can be shared.
  const CH = { direct: ['مباشر', 'arrow-up-right'], organic: ['بحث طبيعي', 'search'], ai: ['مساعدات الذكاء الاصطناعي', 'sparkles'], social: ['تواصل اجتماعي', 'messages'],
    email: ['بريد إلكتروني', 'mail'], paid: ['إعلانات مدفوعة', 'speakerphone'], campaign: ['حملات UTM أخرى', 'target'], affiliate: ['المسوقون', 'users-group'], referral: ['مواقع محيلة', 'link'] };
  const KINDS = { site: 'صفحات منشأتك', blog: 'المدونة' };
  const FIL_AR = { source: 'المصدر', medium: 'الوسيط', campaign: 'الحملة', content: 'المحتوى', term: 'الكلمة', channel: 'القناة', path: 'صفحة تمت زيارتها', entry: 'صفحة الدخول',
    device: 'الجهاز', country: 'الدولة', kind: 'نوع الصفحة', lang: 'اللغة', visitor: 'زائر' };
  const AN_TABS = [['overview', 'نظرة شاملة', 'layout-dashboard'], ['pages', 'الصفحات', 'file-text'], ['sources', 'المصادر والحملات', 'target'], ['visits', 'الزيارات لحظة بلحظة', 'route'],
    ['audience', 'الجمهور والأجهزة', 'users'], ['conversion', 'القمع والتحويل', 'filter']];
  const AN_KEYS = ['from', 'to', 'compare', 'source', 'medium', 'campaign', 'content', 'term', 'channel', 'path', 'entry', 'device', 'country', 'kind', 'lang', 'visitor'];
  const regionAr = (() => { try { return new Intl.DisplayNames(['ar'], { type: 'region' }); } catch (_) { return null; } })();
  const countryName = (c) => (!c || c === '(none)' ? 'غير معروفة' : (regionAr && regionAr.of(c)) || c);
  const flag = (c) => (c && /^[A-Z]{2}$/.test(c) ? String.fromCodePoint(...[...c].map(x => 0x1F1A5 + x.charCodeAt(0))) + ' ' : '');
  const fmtDur = (s) => { if (s == null || !(s > 0)) return '—'; s = Math.round(s); if (s < 60) return `${s} ث`; const m = Math.floor(s / 60); if (m < 60) return `${m} د ${s % 60 ? (s % 60) + ' ث' : ''}`.trim(); return `${Math.floor(m / 60)} س ${m % 60} د`; };
  const noneTxt = (v) => (v == null || v === '(none)' || v === '' ? '—' : v);
  const srcTxt = (s) => (s === 'direct' ? 'مباشر' : s);
  const anHash = (qs, patch) => { const p = new URLSearchParams(qs); for (const [k, v] of Object.entries(patch)) { if (v == null || v === '') p.delete(k); else p.set(k, v); } return '#/analytics?' + p; };
  // a value that drills down: click = filter by it
  const drill = (qs, key, value, text, cls) => h('a', { class: 'drill' + (cls ? ' ' + cls : ''), href: anHash(qs, { [key]: value }), title: `تصفية حسب ${FIL_AR[key] || key}` }, text);
  function trendPill(now, prev, invert) {
    if (prev == null || (now == null)) return null;
    if (!prev && !now) return null;
    const p = prev ? Math.round(((now - prev) / prev) * 100) : null;
    const good = invert ? now <= prev : now >= prev;
    return h('span', { class: 'kpi-trend ' + (good ? 'up' : 'down'), title: `الفترة السابقة: ${typeof prev === 'number' ? num(prev) : prev}` }, icon(now >= prev ? 'trending-up' : 'trending-down'), p == null ? 'جديد' : `${p > 0 ? '+' : ''}${p}%`);
  }
  function anKpi({ title, ic, value, now, prev, invert, rows, foot }) {
    const card = kpi({ title, ic, value, rows, foot });
    const tr = trendPill(now, prev, invert); if (tr) card.querySelector('.kpi-top').appendChild(tr);
    return card;
  }
  // Horizontal bar list: label (drillable), value, share of the top value. One hue (magnitude).
  const shareTxt = (v, sum) => { const x = sum ? v / sum * 100 : 0; return x > 0 && x < 1 ? '<1%' : (x < 10 ? x.toFixed(1) : String(Math.round(x))) + '%'; };
  function barList(items, { max, value = (i) => i.visits, label, sub, total } = {}) {
    const top = max || Math.max(1, ...items.map(value));
    const sum = total || items.reduce((a, i) => a + value(i), 0);
    if (!items.length) return h('div', { class: 'empty an-empty' }, icon('database'), h('span', null, 'لا توجد بيانات في هذه الفترة'));
    return h('ul', { class: 'an-bars' }, items.map(i => h('li', null,
      h('div', { class: 'an-bar-t' }, h('span', { class: 'an-bar-l' }, label(i), sub ? h('small', null, sub(i)) : null), h('b', null, num(value(i)), sum ? h('small', null, ` ${shareTxt(value(i), sum)}`) : null)),
      h('progress', { class: 'an-bar', value: value(i), max: top, 'aria-label': String(value(i)) }))));
  }
  const card = (title, ic, body, extra) => h('div', { class: 'card raw an-card' }, h('div', { class: 'card-header' }, ic ? h('span', { class: 'an-ic' }, icon(ic)) : null, h('h3', { class: 'card-title' }, title), h('span', { class: 'spacer' }), extra || null), h('div', { class: 'card-body' }, body));
  // Line chart of one measure per day; the previous period (same length) is drawn dashed on the same axis.
  function lineChart(series, key, label, withPrev) {
    const W = 760, H = 210, padT = 16, padB = 26, padX = 8, n = series.length;
    const vals = series.map(d => d[key]); const prev = withPrev ? series.map(d => d.prev_visits) : [];
    const max = Math.max(1, ...vals, ...prev.filter(v => v != null));
    const x = (i) => n === 1 ? W / 2 : W - padX - i * ((W - 2 * padX) / (n - 1));   // RTL: newest on the left
    const y = (v) => padT + (H - padT - padB) * (1 - v / max);
    const mk = (t, a) => { const e = document.createElementNS(SVGNS, t); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
    const svg = mk('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart an-line', role: 'img', 'aria-label': label });
    [0, 0.5, 1].forEach(f => { svg.appendChild(mk('line', { x1: 0, x2: W, y1: y(max * f), y2: y(max * f), class: 'grid-l' }));
      const t = mk('text', { x: W - 2, y: y(max * f) - 4, class: 'ax', 'text-anchor': 'start' }); t.textContent = num(Math.round(max * f)); svg.appendChild(t); });
    const path = (arr) => arr.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v || 0).toFixed(1)}`).join(' ');
    if (withPrev && prev.some(v => v != null)) svg.appendChild(mk('path', { d: path(prev), class: 'ln prev' }));
    svg.appendChild(mk('path', { d: `${path(vals)} L${x(n - 1).toFixed(1)},${H - padB} L${x(0).toFixed(1)},${H - padB} Z`, class: 'area' }));
    svg.appendChild(mk('path', { d: path(vals), class: 'ln' }));
    const step = Math.ceil(n / 8);
    series.forEach((d, i) => {
      const g = mk('g', { class: 'pt-g' });
      const bw = n === 1 ? W : (W - 2 * padX) / (n - 1);
      g.appendChild(mk('rect', { x: x(i) - bw / 2, y: 0, width: bw, height: H - padB, class: 'hit' }));
      g.appendChild(mk('line', { x1: x(i), x2: x(i), y1: padT, y2: H - padB, class: 'xh' }));
      g.appendChild(mk('circle', { cx: x(i), cy: y(d[key] || 0), r: 4.5, class: 'dot' }));
      const t = mk('title', {}); t.textContent = `${d.day}: ${num(d[key])} ${label}${withPrev && d.prev_visits != null ? ` · الفترة السابقة (${d.prev_day}): ${num(d.prev_visits)}` : ''}`; g.appendChild(t);
      if (i % step === 0) { const tx = mk('text', { x: x(i), y: H - 8, class: 'ax' }); tx.textContent = d.day.slice(8) + '/' + d.day.slice(5, 7); g.appendChild(tx); }
      svg.appendChild(g);
    });
    return svg;
  }
  // Day × hour heatmap (Riyadh time), one hue: darker = more visits.
  function heatmap(cells) {
    const DAYS = ['الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'الأحد'];
    const m = new Map(cells.map(c => [`${c.dow}-${c.hour}`, c.visits])); const max = Math.max(1, ...cells.map(c => c.visits));
    const cw = 26, ch = 22, lx = 62, W = lx + 24 * cw, H = 7 * ch + 22;
    const mk = (t, a) => { const e = document.createElementNS(SVGNS, t); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
    const svg = mk('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart an-heat', role: 'img', 'aria-label': 'الزيارات حسب اليوم والساعة' });
    DAYS.forEach((d, r) => { const t = mk('text', { x: W - 4, y: r * ch + 15, class: 'ax', 'text-anchor': 'start' }); t.textContent = d; svg.appendChild(t);
      for (let hr = 0; hr < 24; hr++) { const v = m.get(`${r + 1}-${hr}`) || 0;
        const rc = mk('rect', { x: W - lx - (hr + 1) * cw + 2, y: r * ch + 2, width: cw - 3, height: ch - 3, rx: 4, class: 'cell' + (v ? '' : ' zero'), 'fill-opacity': v ? (0.15 + 0.85 * v / max).toFixed(2) : 1 });
        const t2 = mk('title', {}); t2.textContent = `${d} ${String(hr).padStart(2, '0')}:00 · ${num(v)} زيارة`; rc.appendChild(t2); svg.appendChild(rc); } });
    for (let hr = 0; hr < 24; hr += 3) { const t = mk('text', { x: W - lx - hr * cw - cw / 2, y: H - 4, class: 'ax' }); t.textContent = String(hr).padStart(2, '0'); svg.appendChild(t); }
    return svg;
  }
  function csvButton(name, head, rows) {
    return h('button', { class: 'btn sm', type: 'button', title: 'تنزيل CSV', onclick: () => {
      const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      const blob = new Blob(['﻿' + [head, ...rows].map(r => r.map(esc).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
      const a = h('a', { href: URL.createObjectURL(blob), download: `nx-${name}.csv` }); document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    } }, icon('download'), 'CSV');
  }
  const pageCell = (qs, p, label) => h('div', { class: 'an-page' }, drill(qs, 'path', p, label || p, 'an-page-l'),
    h('span', { class: 'an-path' }, label && label !== p ? h('bdi', null, p) : null, h('a', { href: p, target: '_blank', rel: 'noopener', title: 'فتح الصفحة', class: 'an-open' }, icon('external-link'))));
  const kindBadge = (k) => h('span', { class: 'badge an-kind ' + k }, KINDS[k] || k);
  const chBadge = (k) => h('span', { class: 'an-ch ' + k }, icon((CH[k] || [])[1] || 'point'), (CH[k] || [k])[0]);

  function anToolbar(qs, d) {
    const presets = [['today', 'اليوم', 0], ['7', '7 أيام', 6], ['30', '30 يوماً', 29], ['90', '90 يوماً', 89], ['365', '12 شهراً', 364]];
    const riyadhToday = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
    const minus = (n) => new Date(Date.parse(riyadhToday) - n * 864e5).toISOString().slice(0, 10);
    const on = (n) => d.range.to === riyadhToday && d.range.from === minus(n);
    const from = h('input', { type: 'date', value: d.range.from, 'aria-label': 'من' }); const to = h('input', { type: 'date', value: d.range.to, 'aria-label': 'إلى' });
    const cmp = h('input', { type: 'checkbox', checked: qs.get('compare') !== 'none', onchange: () => { location.hash = anHash(qs, { compare: cmp.checked ? '' : 'none' }); } });
    const sel = (key, opts, all) => { const s = h('select', { 'aria-label': FIL_AR[key], onchange: () => { location.hash = anHash(qs, { [key]: s.value }); } },
      h('option', { value: '' }, all), opts.map(([v, l]) => h('option', { value: v, selected: qs.get(key) === v }, l))); return s; };
    return h('div', { class: 'an-toolbar card raw' },
      h('div', { class: 'an-presets', role: 'group', 'aria-label': 'الفترة' }, presets.map(([k, l, n]) => h('a', { class: 'chip' + (on(n) ? ' on' : ''), href: anHash(qs, { from: minus(n), to: riyadhToday }) }, l))),
      h('form', { class: 'an-range', onsubmit: (e) => { e.preventDefault(); location.hash = anHash(qs, { from: from.value, to: to.value }); } },
        icon('calendar'), from, h('span', { class: 'text-secondary' }, '←'), to, h('button', { class: 'btn sm', type: 'submit' }, 'تطبيق')),
      h('label', { class: 'an-cmp' }, cmp, h('span', null, 'مقارنة بالفترة السابقة')),
      h('div', { class: 'an-sels' }, sel('channel', Object.entries(CH).map(([k, [l]]) => [k, l]), 'كل القنوات'), sel('kind', Object.entries(KINDS), 'كل الصفحات'),
        sel('device', Object.entries(DEV), 'كل الأجهزة'), sel('lang', [['ar', 'العربية'], ['en', 'English']], 'كل اللغات')));
  }
  function anChips(qs, d) {
    const act = Object.entries(d.filters || {});
    if (!act.length) return null;
    const show = (k, v) => k === 'channel' ? (CH[v] || [v])[0] : k === 'kind' ? KINDS[v] || v : k === 'device' ? DEV[v] || v : k === 'country' ? countryName(v) : k === 'lang' ? T.lang[v] || v : k === 'visitor' ? v.slice(0, 8) : v === '(none)' ? '—' : srcTxt(v);
    return h('div', { class: 'an-chips' }, icon('filter'), act.map(([k, v]) => h('a', { class: 'an-chip', href: anHash(qs, { [k]: '' }), title: 'إزالة الفلتر' }, h('small', null, FIL_AR[k] || k), h('bdi', null, show(k, v)), icon('x'))),
      h('a', { class: 'btn sm', href: anHash(new URLSearchParams([...qs].filter(([k]) => ['from', 'to', 'compare', 'tab'].includes(k))), {}) }, 'مسح الكل'));
  }
  function anKpis(d) {
    const k = d.kpis; const p = d.previous || {};
    const has = !!d.previous;
    const mob = (d.devices.find(x => x.key === 'mobile') || {}).visits || 0;
    return h('div', { class: 'kpi-grid an-kpis' },
      anKpi({ title: 'الزيارات', ic: 'chart-bar', value: num(k.visits), now: k.visits, prev: has ? p.visits : null,
        rows: [['زوار فريدون', num(k.visitors)], ['أول ظهور لهم في الفترة', num(k.new_visitors)], ['معروفون من قبلها', num(k.returning_visitors)], ['من الجوال', k.visits ? `${Math.round(mob / k.visits * 100)}%` : '—']] }),
      anKpi({ title: 'مشاهدات الصفحات', ic: 'eye', value: num(k.page_views), now: k.page_views, prev: has ? p.page_views : null,
        rows: [['صفحات لكل زيارة', k.pages_per_visit == null ? '—' : String(k.pages_per_visit)], ['متوسط مدة الجلسة المقاسة', fmtDur(k.avg_duration_seconds)],
          ['معدل الارتداد', pctTxt(k.bounce_rate), k.bounce_rate > 70 ? 'warn' : '']] }),
      anKpi({ title: 'التفاعل', ic: 'hand-click', value: num(k.cta_clicks + k.whatsapp_clicks + k.form_starts + k.form_submits), foot: 'نقرات وأفعال داخل الصفحات',
        now: k.cta_clicks + k.whatsapp_clicks + k.form_starts + k.form_submits, prev: has ? p.cta_clicks + p.whatsapp_clicks + p.form_starts + p.form_submits : null,
        rows: [['نقرات الأزرار', num(k.cta_clicks)], ['نقرات واتساب', num(k.whatsapp_clicks)], ['بدء تعبئة نموذج', num(k.form_starts)], ['إرسال نموذج', num(k.form_submits), k.form_submits ? 'good' : '']] }),
      anKpi({ title: 'العملاء المحتملون', ic: 'user-search', value: num(k.leads), now: k.leads, prev: has ? p.leads : null,
        rows: [['زائر ← عميل محتمل', pctTxt(k.visitor_to_lead), k.visitor_to_lead ? 'good' : ''], ['من النماذج', num(k.form_leads)], ['من واتساب', num(k.whatsapp_leads)], ['عبر المسوقين (قد يتداخل)', num(k.affiliate_leads)], ['منهم مؤهلون', num(k.qualified)]] }),
      anKpi({ title: 'العملاء والمحصّل', ic: 'wallet', value: moneyEl(k.collected, k.currency || 'SAR'), foot: 'المحصّل فعلاً في الفترة', now: Number(k.collected) || 0, prev: has ? Number(p.collected) || 0 : null,
        rows: [['تحوّلوا لعملاء', num(k.customers), k.customers ? 'good' : ''], ['دفعات/طلبات مدفوعة', num(k.payments)], ['عميل محتمل ← عميل', pctTxt(k.lead_to_customer)]] }));
  }
  function anTrend(d) {
    const metrics = [['visits', 'الزيارات', 'زيارة'], ['visitors', 'الزوار', 'زائر'], ['page_views', 'المشاهدات', 'مشاهدة'], ['leads', 'العملاء المحتملون', 'عميل محتمل']];
    const box = h('div', { class: 'an-chart-box' }); let cur = 'visits';
    const legend = h('div', { class: 'an-legend' });
    const draw = () => { clear(box); const m = metrics.find(x => x[0] === cur); const withPrev = cur === 'visits' && !!d.compare_range;
      box.appendChild(lineChart(d.series, cur, m[2], withPrev));
      add(clear(legend), [h('span', { class: 'lg cur' }, `${d.range.from} ← ${d.range.to}`), withPrev ? h('span', { class: 'lg prev' }, `الفترة السابقة ${d.compare_range.from} ← ${d.compare_range.to}`) : (d.compare_range ? h('span', { class: 'lg prev' }, 'المقارنة بالفترة السابقة متاحة لقياس الزيارات') : null)]);
      seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === cur)); };
    const seg = h('div', { class: 'an-seg', role: 'group' }, metrics.map(([k, l]) => h('button', { type: 'button', 'data-k': k, onclick: () => { cur = k; draw(); } }, l)));
    draw();
    return card('الاتجاه اليومي', 'trending-up', [legend, box], seg);
  }
  function anChannels(qs, d, limit) {
    const total = d.channels.reduce((a, c) => a + c.visits, 0);
    return card('القنوات', 'arrows-split-2', barList(d.channels.slice(0, limit || 20), { total, label: (c) => drill(qs, 'channel', c.key, chBadge(c.key)),
      sub: (c) => `${num(c.visitors)} زائر · ${num(c.leads)} عميل محتمل` }));
  }
  function anTopPages(qs, d, limit) {
    return card('أكثر الصفحات زيارة', 'file-text', barList(d.pages.slice(0, limit), { value: (p) => p.views, total: d.kpis.page_views || undefined, label: (p) => pageCell(qs, p.path, p.label),
      sub: (p) => `${num(p.visitors)} زائر · دخول ${num(p.entries)}${p.leads ? ` · ${num(p.leads)} عميل محتمل` : ''}` }), h('a', { class: 'btn sm', href: anHash(qs, { tab: 'pages' }) }, 'كل الصفحات', icon('chevron-left')));
  }
  function anTopSources(qs, d, limit) {
    const by = new Map(); for (const s of d.sources) { const k = s.source; const o = by.get(k) || { source: k, visits: 0, visitors: 0, leads: 0, combos: 0 }; o.visits += s.visits; o.visitors += s.visitors; o.leads += s.leads; o.combos++; by.set(k, o); }
    const items = [...by.values()].sort((a, b) => b.visits - a.visits).slice(0, limit);
    return card('أهم المصادر', 'target', barList(items, { total: d.kpis.visits || undefined, label: (s) => drill(qs, 'source', s.source, h('bdi', null, srcTxt(s.source))),
      sub: (s) => `${num(s.leads)} عميل محتمل${s.combos > 1 ? ` · ${s.combos} صيغ تتبع` : ''}` }), h('a', { class: 'btn sm', href: anHash(qs, { tab: 'sources' }) }, 'التفاصيل', icon('chevron-left')));
  }
  function anVisitCard(qs, v) {
    const u = v.utm || {};
    const tags = [u.medium && ['medium', u.medium], u.campaign && ['campaign', u.campaign], u.content && ['content', u.content], u.term && ['term', u.term]].filter(Boolean);
    const actions = Object.entries(v.actions || {}).filter(([k]) => ['cta_click', 'whatsapp_click', 'form_start', 'form_submit', 'short_link_click', 'outbound_click', 'scroll_depth'].includes(k));
    const ACT = { cta_click: 'نقرة زر', whatsapp_click: 'واتساب', form_start: 'بدء نموذج', form_submit: 'إرسال نموذج', short_link_click: 'رابط مختصر', outbound_click: 'خروج لرابط', scroll_depth: 'تمرير' };
    return h('li', { class: 'an-visit' },
      h('div', { class: 'an-v-time' }, h('b', null, ago(v.started_at)), h('small', null, fmtDate(v.started_at))),
      h('div', { class: 'an-v-main' },
        h('div', { class: 'an-v-src' }, chBadge(v.channel), drill(qs, 'source', v.source, h('bdi', { class: 'an-v-s' }, srcTxt(v.source))),
          tags.map(([k, val]) => drill(qs, k, val, h('span', { class: 'an-tag' }, h('small', null, FIL_AR[k]), h('bdi', null, val)))),
          v.affiliate_code ? h('span', { class: 'an-tag aff' }, h('small', null, 'كود مسوق'), h('bdi', null, v.affiliate_code)) : null,
          v.link_code ? h('span', { class: 'an-tag' }, h('small', null, 'رابط تتبع'), h('bdi', null, '/go/' + v.link_code)) : null),
        h('ol', { class: 'an-trail' }, (() => { const folded = []; for (const pg of v.pages) { const last = folded[folded.length - 1]; if (last && last.path === pg.path) last.n++; else folded.push({ ...pg, n: 1 }); }
          return [...folded.slice(0, 12).map((p, i) => h('li', { class: i === 0 ? 'entry' : '' }, drill(qs, 'path', p.path, h('span', null, (p.label || p.path) + (p.n > 1 ? ` ×${p.n}` : ''))), p.label && p.label !== p.path ? h('small', null, h('bdi', null, p.path)) : null)),
            folded.length > 12 ? h('li', { class: 'more' }, `+${folded.length - 12}`) : null]; })()),
        h('div', { class: 'an-v-meta' },
          h('span', null, icon('clock'), fmtDur(v.duration_seconds)), h('span', null, icon('file-text'), `${num(v.page_count)} مشاهدة`),
          h('span', null, icon(v.device === 'mobile' ? 'device-mobile' : v.device === 'tablet' ? 'device-tablet' : 'device-desktop'), `${DEV[v.device] || v.device} · ${v.browser === 'Other' ? 'متصفح آخر' : v.browser} · ${v.os === 'Other' ? 'نظام آخر' : v.os}`),
          v.country ? h('span', null, flag(v.country), countryName(v.country), v.city ? ` · ${v.city}` : '') : null,
          h('span', { class: v.returning ? 'ret' : 'new' }, v.returning ? 'زائر عائد' : 'زائر جديد'),
          actions.map(([k, n]) => h('span', { class: 'act' }, icon('hand-click'), `${ACT[k]} ×${n}`)),
          (v.leads || []).map(l => l.id ? h('a', { class: 'lead', href: `#/leads/${l.id}` }, icon('user-check'), `عميل محتمل #${l.id}`) : h('span', { class: 'lead' }, icon('user-check'), 'أصبح عميلاً محتملاً')))),
      v.visitor_id ? h('button', { class: 'btn sm primary an-v-btn', type: 'button', title: 'كل زيارات هذا الزائر وجلساته', onclick: () => journeyDialog(v.visitor_id) }, icon('route-2'), 'رحلة الزائر') : null);
  }
  async function journeyDialog(id) {
    const body = h('div', { class: 'an-journey' }, h('p', { class: 'muted' }, 'جار التحميل…'));
    const dlg = dialog('رحلة الزائر', body, async () => true, 'إغلاق');
    dlg.classList.add('wide'); const cancel = dlg.querySelector('.dlg-foot .btn:not(.btn-primary)'); if (cancel) cancel.remove();
    const EV = { cta_click: 'نقر زر', scroll_depth: 'تمرير', form_start: 'بدأ نموذج', form_submit: 'أرسل نموذج', whatsapp_click: 'نقر واتساب', short_link_click: 'فتح رابط مختصر', outbound_click: 'خرج لرابط' };
    const dur = (s) => (s == null ? '—' : fmtDur(s));
    const tm = (at) => new Date(at).toLocaleTimeString('ar-SA-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
    const sessionCard = (v) => h('li', null,
      h('div', { class: 'an-j-v' }, h('b', null, fmtDate(v.started_at)), chBadge(v.channel),
        h('bdi', { class: 'mono small' }, [srcTxt(v.source), v.utm.medium, v.utm.campaign, v.utm.content].filter(Boolean).join(' / ')),
        h('span', { class: 'small muted' }, `${dur(v.duration_seconds)} · ${num(v.page_count)} مشاهدة · ${DEV[v.device] || v.device}${v.country ? ' · ' + flag(v.country) + countryName(v.country) : ''}${v.city ? ' · ' + v.city : ''}`)),
      h('ol', { class: 'an-j-pages' }, v.pages.map(p => h('li', null,
        h('span', { class: 'tm' }, tm(p.at)),
        h('b', null, p.label || p.path), ' ',
        h('bdi', { class: 'mono small' }, p.path),
        p.count > 1 ? h('span', { class: 'an-tag' }, `×${num(p.count)}`) : null))),
      v.events.length ? h('ul', { class: 'an-j-ev' }, v.events.map(e => h('li', { class: e.type },
        h('span', { class: 'tm' }, tm(e.at)), h('span', null, EV[e.type] || e.type),
        e.path ? h('bdi', { class: 'mono small' }, ' ' + e.path) : null,
        e.detail ? h('span', { class: 'small muted' }, ' · ' + e.detail) : null))) : null);
    try {
      const j = await api('GET', `/api/app/analytics/visitors/${id}`);
      const c = j.counters; const s = j.summary;
      const info = (k, v) => (v ? h('div', { class: 'an-j-info' }, h('small', null, k), h('b', null, v)) : null);
      const list = h('ol', { class: 'an-j-visits' }, j.visits.map(sessionCard));
      let offset = j.visits.length;
      const more = h('button', { class: 'btn', type: 'button', onclick: async () => {
        more.disabled = true;
        try {
          const r = await api('GET', `/api/app/analytics/visitors/${id}?limit=20&offset=${offset}`);
          r.visits.forEach(v => list.appendChild(sessionCard(v)));
          offset += r.visits.length; more.hidden = !r.pagination.has_more;
        } catch (e) { body.appendChild(errBox(e)); }
        more.disabled = false;
      } }, icon('refresh'), 'عرض جلسات أقدم');
      more.hidden = !j.pagination.has_more;
      add(clear(body), [
        h('div', { class: 'an-j-summary' },
          h('div', { class: 'an-j-total' },
            h('small', null, 'إجمالي الزيارات'),
            h('b', { class: 'an-j-total-n' }, num(c.total)),
            h('div', { class: 'an-j-break' },
              h('span', null, 'اليوم ', h('b', null, num(c.today))),
              h('span', null, 'آخر 7 أيام ', h('b', null, num(c.last_7_days))),
              h('span', null, 'آخر 30 يومًا ', h('b', null, num(c.last_30_days))),
              h('span', null, 'آخر 90 يومًا ', h('b', null, num(c.last_90_days))))),
          h('div', { class: 'an-j-infos' },
            info('المصدر الأخير', [srcTxt(s.source), s.campaign].filter(Boolean).join(' / ')),
            info('القناة', (CH[s.channel] || [s.channel])[0]),
            info('الجهاز', [DEV[s.device] || s.device, s.browser, s.os].filter(Boolean).join(' · ')),
            info('الموقع', s.country ? flag(s.country) + countryName(s.country) + (s.city ? ' · ' + s.city : '') : null),
            info('اللغة', s.language === 'ar' ? 'العربية' : s.language === 'en' ? 'English' : null),
            info('مشاهدات الصفحات', num(c.page_views)),
            info('أيام نشطة', num(c.active_days)),
            info('أول ظهور', fmtDate(j.visitor.first_seen_at)),
            info('آخر ظهور', fmtDate(j.visitor.last_seen_at)),
            info('المعرّف', j.visitor.id.slice(0, 8)),
            info('النوع', s.returning ? 'زائر عائد' : 'زائر جديد'))),
        j.leads.length ? h('div', { class: 'msg ok' }, 'تحوّل إلى عميل محتمل: ', j.leads.map((l, i) => [i ? '، ' : null, h('a', { href: `#/leads/${l.id}`, onclick: () => dlg.close() }, `#${l.id}`), ` (${MKT_STATUS[l.status] || l.status})`]),
          s.customer_id ? [' · ', h('a', { href: `#/customers/${s.customer_id}`, onclick: () => dlg.close() }, `عميل #${s.customer_id}`)] : null) : null,
        h('h4', { class: 'an-j-h' }, 'الجلسات من الأحدث'),
        list,
        h('div', { class: 'an-more' }, more)]);
    } catch (e) { clear(body).appendChild(errBox(e)); }
  }
  async function visitsFeed(qs, d, first) {
    const list = h('ol', { class: 'an-visits' }, first.map(v => anVisitCard(qs, v)));
    let next = first.length >= 12 ? first[first.length - 1].id : null;
    const more = h('button', { class: 'btn', type: 'button', onclick: async () => {
      more.disabled = true;
      const p = new URLSearchParams([...qs].filter(([k]) => AN_KEYS.includes(k))); p.set('limit', '30'); if (next) p.set('before', next);
      const r = await act(() => api('GET', '/api/app/analytics/visits?' + p));
      if (r) { r.items.forEach(v => list.appendChild(anVisitCard(qs, v))); next = r.next_before; }
      more.disabled = false; more.hidden = !next;
    } }, icon('refresh'), 'عرض المزيد');
    more.hidden = !next;
    return h('div', null, first.length ? list : h('div', { class: 'empty an-empty' }, icon('route'), h('span', null, 'لا زيارات في هذه الفترة')), h('div', { class: 'an-more' }, more));
  }
  function pagesTab(qs, d) {
    const q = h('input', { type: 'search', placeholder: 'ابحث في الصفحات أو الروابط…', 'aria-label': 'بحث' });
    let kind = '';
    const tbody = h('tbody');
    const draw = () => { clear(tbody); const t = q.value.trim().toLowerCase();
      const rows = d.pages.filter(p => (!kind || p.kind === kind) && (!t || p.path.toLowerCase().includes(t) || String(p.label || '').toLowerCase().includes(t)));
      rows.forEach(p => tbody.appendChild(h('tr', null, h('td', null, pageCell(qs, p.path, p.label)), h('td', null, kindBadge(p.kind)), h('td', { class: 'num' }, num(p.views)),
        h('td', { class: 'num' }, num(p.visitors)), h('td', { class: 'num' }, num(p.entries)), h('td', { class: 'num' }, p.leads ? h('b', { class: 'text-success' }, num(p.leads)) : num(0)), h('td', { class: 'small' }, p.last_at ? ago(p.last_at) : '—'))));
      if (!rows.length) tbody.appendChild(h('tr', null, h('td', { colspan: 7, class: 'muted' }, 'لا نتائج.')));
      segK.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === kind)); };
    const counts = d.pages.reduce((a, p) => { a[p.kind] = (a[p.kind] || 0) + 1; return a; }, {});
    const segK = h('div', { class: 'an-seg' }, [['', `الكل (${d.pages.length})`], ...Object.entries(KINDS).filter(([k]) => counts[k]).map(([k, l]) => [k, `${l} (${counts[k]})`])].map(([k, l]) =>
      h('button', { type: 'button', 'data-k': k, onclick: () => { kind = k; draw(); } }, l)));
    q.addEventListener('input', draw); draw();
    const csv = csvButton('pages', ['الرابط', 'العنوان', 'النوع', 'مشاهدات', 'زوار', 'زيارات بدأت منها', 'عملاء رأوها في الفترة'], d.pages.map(p => [p.path, p.label, KINDS[p.kind] || p.kind, p.views, p.visitors, p.entries, p.leads]));
    const ent = d.entry_pages;
    return [card(d.truncated && d.truncated.pages ? 'أعلى 200 صفحة زيارة' : 'كل الصفحات التي تمت زيارتها', 'file-text', [h('div', { class: 'an-filterbar' }, segK, q),
      h('table', null, h('thead', null, h('tr', null, ['الصفحة والرابط', 'النوع', 'مشاهدات', 'زوار', 'زيارات بدأت منها', 'عملاء رأوها في الفترة', 'آخر زيارة'].map(x => h('th', null, x)))), tbody)], csv),
    card(d.truncated && d.truncated.entry_pages ? 'صفحات الدخول (أعلى 100)' : 'صفحات الدخول', 'arrow-up-right', h('table', null, h('thead', null, h('tr', null, ['الصفحة', 'زيارات بدأت منها', 'ارتداد', 'متوسط مدة الجلسة المقاسة', 'عملاء من زياراتها في الفترة'].map(x => h('th', null, x)))),
      h('tbody', null, ent.map(p => h('tr', null, h('td', null, h('div', { class: 'an-page' }, drill(qs, 'entry', p.path, p.label || p.path, 'an-page-l'), p.label && p.label !== p.path ? h('span', { class: 'an-path' }, h('bdi', null, p.path)) : null)),
        h('td', { class: 'num' }, num(p.visits)), h('td', null, pctTxt(p.bounce_rate)), h('td', null, fmtDur(p.avg_duration)), h('td', { class: 'num' }, num(p.leads)))))),
    csvButton('entry-pages', ['الرابط', 'زيارات بدأت منها', 'معدل الارتداد %', 'متوسط مدة الجلسة المقاسة (ث)', 'عملاء من زياراتها في الفترة'], ent.map(p => [p.path, p.visits, p.bounce_rate, p.avg_duration, p.leads])))];
  }
  // First referral (commission) beside last source before purchase
  // (analytical only, owner 2026-12-30). Identical card/place both panels.
  function attributionReadingCard(d) {
    const r = d.attribution_reading;
    if (!r) return null;
    const t = r.totals || {};
    const hasCom = (r.first_referral || []).some(x => x.commissions != null);
    const firstRows = (r.first_referral || []).map(x => h('tr', null,
      h('td', null, x.label || h('span', { class: 'muted' }, 'بدون إحالة مسوّق مسجلة')),
      h('td', { class: 'num' }, num(x.purchases)),
      h('td', null, moneyEl(x.collected, r.currency)),
      hasCom ? h('td', null, x.commissions == null ? '—' : moneyEl(x.commissions, r.currency)) : null));
    const lastRows = (r.last_touch || []).map(x => h('tr', null,
      h('td', null, x.source ? h('bdi', null, srcTxt(x.source)) : h('span', { class: 'muted' }, 'غير مسجل')),
      h('td', null, h('bdi', null, noneTxt(x.campaign))),
      h('td', null, x.last_marketer || '—'),
      h('td', { class: 'num' }, num(x.purchases)),
      h('td', null, moneyEl(x.collected, r.currency))));
    const tbl = (heads, rows) => h('table', null,
      h('thead', null, h('tr', null, heads.map(x => h('th', null, x)))),
      h('tbody', null, rows.length ? rows
        : h('tr', null, h('td', { colspan: heads.length, class: 'muted' }, 'لا مشتريات مدفوعة في هذه الفترة.'))));
    return card('أول إحالة وآخر مصدر قبل الشراء', 'route', [
      h('p', { class: 'small muted' },
        'العمولة تُحسب لأول إحالة صحيحة خلال مدة الإسناد، كما هي تمامًا. «آخر مصدر قبل الشراء» قراءة للتحليل فقط: يوضح من أين رجع العميل آخر مرة قبل ما يشتري، ولا يغيّر عمولة أحد ولا ينقل الإسناد لمسوّق ثانٍ.'),
      h('p', { class: 'small muted' },
        `مشتريات مدفوعة في الفترة: ${num(t.purchases)} بقيمة `, moneyEl(t.collected || 0, r.currency),
        ` · منها ${num(t.with_first_referral)} بإحالة مسوّق أولى، و${num(t.with_last_source)} لها مصدر أخير مسجل قبل الشراء`,
        t.last_marketer_differs ? `، وفي ${num(t.last_marketer_differs)} منها كان آخر مسوّق لمس العميل غير صاحب الإحالة الأولى (العمولة تبقى للأول).` : '.',
        ' هذه القراءة للفترة كاملة ولا تتأثر بفلاتر الزيارات.'),
      h('div', { class: 'nx-grid2' },
        h('div', null, h('h4', null, 'أول إحالة — عليها العمولة'),
          tbl(['المسوّق', 'مشتريات', 'قيمة المشتريات', ...(hasCom ? ['العمولة المسجلة'] : [])], firstRows)),
        h('div', null, h('h4', null, 'آخر مصدر قبل الشراء — للتحليل فقط'),
          tbl(['المصدر', 'الحملة', 'آخر مسوّق لمس العميل', 'مشتريات', 'قيمة المشتريات'], lastRows))),
    ]);
  }
  function sourcesTab(qs, d) {
    // tree: source → medium → campaign → content (utm_term shown on the leaf)
    const tree = new Map();
    const node = (m, k) => { if (!m.has(k)) m.set(k, { k, visits: 0, visitors: 0, leads: 0, page_views: 0, kids: new Map(), rows: [] }); return m.get(k); };
    for (const s of d.sources) { const path = [s.source, s.medium, s.campaign, s.content]; let m = tree; let n;
      for (const k of path) { n = node(m, k); n.visits += s.visits; n.visitors += s.visitors; n.leads += s.leads; n.page_views += s.page_views; m = n.kids; } n.rows.push(s); }
    const LV = [['source', 'المصدر'], ['medium', 'الوسيط'], ['campaign', 'الحملة'], ['content', 'المحتوى']];
    const visitsLink = (p) => h('a', { class: 'btn sm', href: anHash(qs, { ...p, tab: 'visits' }) }, icon('route'), 'الزيارات');
    const render = (m, depth, prefix, keepName) => [...m.values()].sort((a, b) => b.visits - a.visits).map(n => {
      const patch = { ...prefix, [LV[depth][0]]: n.k };
      const stats = h('span', { class: 'an-tree-s' }, h('span', null, h('b', null, num(n.visits)), ' زيارة'), h('span', null, h('b', null, shareTxt(n.visits, d.kpis.visits)), ' من الزيارات'), h('span', null, h('b', null, num(n.page_views)), ' مشاهدة'),
        h('span', { class: n.leads ? 'good' : '' }, h('b', null, num(n.leads)), ' عميل محتمل'));
      const name = keepName || h('span', { class: 'an-tree-n' }, h('small', null, LV[depth][1]), h('bdi', null, depth === 0 ? srcTxt(n.k) : noneTxt(n.k)));
      if (depth === 3) return h('div', { class: 'an-tree-leaf' }, name, stats,
        h('div', { class: 'an-tree-x' }, n.rows.map(r => [r.term !== '(none)' ? h('span', { class: 'an-tag' }, h('small', null, 'الكلمة'), h('bdi', null, r.term)) : null,
          r.top_entry ? h('span', { class: 'an-tag' }, h('small', null, 'صفحة الدخول'), h('bdi', null, r.top_entry)) : null, h('span', { class: 'small muted' }, 'آخر زيارة ' + ago(r.last_at))]),
        h('a', { class: 'btn sm', href: anHash(qs, patch) }, icon('filter'), 'تصفية'), visitsLink(patch)));
      const only = n.kids.size === 1 ? [...n.kids.values()][0] : null;
      if (only && only.k === '(none)') return render(n.kids, depth + 1, patch, name);
      return h('details', { class: 'an-tree d' + depth, open: depth === 0 && m.size <= 3 ? true : null }, h('summary', null, icon('chevron-left', 'an-caret'), name, stats,
        h('a', { class: 'btn sm', href: anHash(qs, patch), onclick: (e) => e.stopPropagation() }, icon('filter'), 'تصفية')), h('div', { class: 'an-tree-kids' }, render(n.kids, depth + 1, patch)));
    });
    const totalCh = d.channels.reduce((a, c) => a + c.visits, 0);
    return [h('div', { class: 'nx-grid2' }, card('القنوات', 'arrows-split-2', h('table', null, h('thead', null, h('tr', null, ['القناة', 'زيارات', 'الحصة', 'زوار', 'عملاء محتملون', 'تحويل'].map(x => h('th', null, x)))),
      h('tbody', null, d.channels.map(c => h('tr', null, h('td', null, drill(qs, 'channel', c.key, chBadge(c.key))), h('td', { class: 'num' }, num(c.visits)), h('td', null, pctTxt(totalCh ? Math.round(c.visits / totalCh * 1000) / 10 : null)),
        h('td', { class: 'num' }, num(c.visitors)), h('td', { class: 'num' }, num(c.leads)), h('td', null, pctTxt(c.visitors ? Math.round(c.leads / c.visitors * 1000) / 10 : null))))))),
    card('المواقع المحيلة', 'link', [barList(d.referrers.slice(0, 15), { total: d.referrers.reduce((a, r) => a + r.visits, 0) || undefined, label: (r) => h('bdi', null, r.host), sub: (r) => `${num(r.visitors)} زائر` }), h('p', { class: 'small muted' }, 'الموقع الذي جاء منه الزائر فعليًا؛ قد يختلف عن مصدر الحملة، لذلك لا يُستخدم كفلتر مصدر.')])),
    attributionReadingCard(d),
    card('المصادر والحملات بالتفصيل', 'target', [h('p', { class: 'small muted' }, 'افتح أي مصدر لترى الوسيط ثم الحملة ثم المحتوى، مع صفحة الدخول وعدد الزيارات والعملاء المحتملين في كل مستوى.' + (d.truncated && d.truncated.sources ? ' تظهر أعلى 300 صيغة تتبع فقط.' : '')),
      d.sources.length ? h('div', { class: 'an-tree-root' }, render(tree, 0, {})) : h('div', { class: 'empty an-empty' }, icon('database'), h('span', null, 'لا مصادر في هذه الفترة'))],
    csvButton('sources', ['المصدر', 'الوسيط', 'الحملة', 'المحتوى', 'الكلمة', 'زيارات', 'زوار', 'مشاهدات', 'عملاء محتملون في الفترة', 'أهم صفحة دخول'], d.sources.map(s => [srcTxt(s.source), noneTxt(s.medium), noneTxt(s.campaign), noneTxt(s.content), noneTxt(s.term), s.visits, s.visitors, s.page_views, s.leads, s.top_entry])))];
  }
  function audienceTab(qs, d) {
    const k = d.kpis;
    const LANG = { ar: 'العربية', en: 'English', other: 'أخرى' };
    return [h('div', { class: 'nx-grid3' },
      card('الأجهزة (زيارات)', 'device-mobile', barList(d.devices, { label: (x) => drill(qs, 'device', x.key, DEV[x.key] || x.key) })),
      card('أول ظهور ومعروفون من قبل (زوار)', 'repeat', barList([{ key: 'new', visits: k.new_visitors }, { key: 'ret', visits: k.returning_visitors }], { label: (x) => x.key === 'new' ? 'أول ظهور لهم في الفترة' : 'معروفون من قبلها' })),
      card('لغة الصفحات (زيارات)', 'language', barList(d.languages, { label: (x) => x.key === 'other' ? LANG.other : drill(qs, 'lang', x.key, LANG[x.key] || x.key) })),
      card('المتصفحات (زيارات)', 'world', barList(d.browsers, { label: (x) => x.key === 'Other' ? 'أخرى' : x.key })),
      card('أنظمة التشغيل (زيارات)', 'device-desktop', barList(d.os, { label: (x) => x.key === 'Other' ? 'أخرى' : x.key })),
      card('الدول (زيارات)', 'flag-3', barList(d.countries.slice(0, 12), { total: d.kpis.visits || undefined, label: (x) => drill(qs, 'country', x.key, flag(x.key) + countryName(x.key)), sub: (x) => `${num(x.visitors)} زائر` }))),
    h('div', { class: 'nx-grid2' }, card('المدن (زيارات)', 'building', barList(d.cities.slice(0, 15), { total: d.kpis.visits || undefined, label: (x) => `${flag(x.country)}${x.key}` })),
      card('أوقات الزيارة (بتوقيت الرياض)', 'clock', heatmap(d.heatmap)))];
  }
  async function conversionTab(qs, d) {
    const by = qs.get('by') || 'page';
    const base = { from: d.range.from, to: d.range.to }; if (qs.get('source')) base.source = qs.get('source');
    const [fun, br] = await Promise.all([api('GET', '/api/app/analytics/funnel?' + new URLSearchParams(base)), api('GET', '/api/app/analytics/breakdown?' + new URLSearchParams({ ...base, by }))]);
    return [h('p', { class: 'small muted' }, 'القمع يربط الزيارات بالعملاء المحتملين ثم العملاء والمدفوعات المؤكدة، ويطبَّق عليه فلتر الفترة والمصدر فقط.'), funnelBlock(fun),
      h('div', { class: 'card raw an-card' }, h('div', { class: 'card-header' }, h('h3', { class: 'card-title' }, 'مقارنة حسب'), h('span', { class: 'spacer' }),
        h('div', { class: 'an-seg' }, Object.entries(BY).map(([k, l]) => h('a', { class: k === by ? 'on' : '', href: anHash(qs, { by: k }) }, l)))), h('div', { class: 'card-body' }, breakdownTable(br)))];
  }
  async function viewAnalytics() {
    if (ctGate('analytics')) return null;
    dirtyCheck = null;
    const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    const tab = AN_TABS.some(t => t[0] === qs.get('tab')) ? qs.get('tab') : 'overview';
    const f = Object.fromEntries([...qs].filter(([k]) => AN_KEYS.includes(k)));
    const d = await api('GET', '/api/app/analytics/overview?' + new URLSearchParams(f));
    d.recent = d.recent || []; d.channels = d.channels || []; d.devices = d.devices || []; d.countries = d.countries || []; d.range = d.range || {};
    const live = d.recent[0];
    const main = shellM('التحليلات', [live ? h('span', { class: 'an-live' }, h('i'), 'آخر زيارة ', ago(live.started_at)) : null,
      h('a', { class: 'btn', href: anHash(qs, {}), title: 'تحديث', onclick: (e) => { e.preventDefault(); route(); } }, icon('refresh'), 'تحديث')]);
    main.querySelector('.page-pretitle').textContent = `نظرة 360° على منشأتك · ${d.range.from} إلى ${d.range.to} · بتوقيت الرياض`;
    main.append(anToolbar(qs, d), anChips(qs, d) || '', anKpis(d),
      h('nav', { class: 'tabs an-tabs', role: 'tablist' }, AN_TABS.map(([k, l, ic]) => h('a', { class: k === tab ? 'on' : '', role: 'tab', 'aria-selected': k === tab ? 'true' : 'false', href: anHash(qs, { tab: k === 'overview' ? '' : k }) }, icon(ic), l))));
    const body = h('div', { class: 'an-body' }); main.appendChild(body);
    if (tab === 'overview' && !d.kpis.visits) body.append(card('لا زيارات في هذه الفترة', 'route',
      h('p', { class: 'muted' }, 'شارك رابط صفحتك أو غيّر الفترة/الفلاتر؛ عند وصول أول زيارة ستظهر هنا القنوات والصفحات والمصادر.')));
    else if (tab === 'overview') body.append(
      h('div', { class: 'an-split' }, anTrend(d), anChannels(qs, d, 9)),
      h('div', { class: 'nx-grid2' }, anTopPages(qs, d, 8), anTopSources(qs, d, 8)),
      h('div', { class: 'an-split rev' }, card('آخر الزيارات', 'route', [h('p', { class: 'small muted' }, 'زر «رحلة الزائر» بجانب كل زيارة لها معرّف زائر يفتح كل زياراته وجلساته في نافذة واحدة.'), await visitsFeed(qs, d, d.recent.slice(0, 6))], h('a', { class: 'btn sm', href: anHash(qs, { tab: 'visits' }) }, 'كل الزيارات', icon('chevron-left'))),
        h('div', null, card('الأجهزة (زيارات)', 'device-mobile', barList(d.devices, { label: (x) => drill(qs, 'device', x.key, DEV[x.key] || x.key) })),
          card('الدول (زيارات)', 'flag-3', barList(d.countries.slice(0, 6), { total: d.kpis.visits || undefined, label: (x) => drill(qs, 'country', x.key, flag(x.key) + countryName(x.key)) })))));
    else if (tab === 'pages') body.append(...pagesTab(qs, d));
    else if (tab === 'sources') body.append(...sourcesTab(qs, d));
    else if (tab === 'visits') body.append(card('الزيارات لحظة بلحظة', 'route', [h('p', { class: 'small muted' }, 'كل زيارة بمصدرها وحملتها والصفحات التي تنقل بينها بالترتيب. اضغط أي قيمة لتصفية التقرير بها، أو «رحلة الزائر» لكل زياراته وأفعاله.'),
      await visitsFeed(qs, d, d.recent)]));
    else if (tab === 'audience') body.append(...audienceTab(qs, d));
    else if (tab === 'conversion') body.append(...(await conversionTab(qs, d)));
    body.appendChild(h('ul', { class: 'small muted an-notes' }, (d.notes || []).map(n => h('li', null, n))));
  }
  async function viewLandingPerformance() {
    if (ctGate('analytics')) return null;
    dirtyCheck = null;
    const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    const f = {}; for (const k of ['from', 'to']) if (qs.get(k)) f[k] = qs.get(k);
    const d = await api('GET', '/api/app/analytics/landing-performance?' + new URLSearchParams(f));
    const main = shellM('أداء الصفحات');
    main.querySelector('.page-pretitle').textContent = `الزيارات وطلبات النموذج ونسبة التحويل لكل صفحة منشورة · ${d.range.from} إلى ${d.range.to}`;
    const rate = (v) => (v == null ? h('span', { class: 'muted' }, 'لا بيانات بعد') : `${v}%`);
    const srcLabel = (s) => (s.source === 'direct' ? 'مباشر' : s.source === 'unknown' ? 'غير مسجل' : s.source);
    const srcCell = (i) => (i.sources.length
      ? h('ul', { class: 'small', style: 'margin:0;padding-inline-start:1.1rem' }, i.sources.map(s => h('li', null,
        h('bdi', null, srcLabel(s)),
        s.medium || s.campaign ? h('span', { class: 'muted mono' }, ` (${[s.medium, s.campaign].filter(Boolean).join(' / ')})`) : null,
        h('span', { class: 'muted' }, `: ${num(s.visits)} زيارة، ${num(s.submissions)} طلب`))))
      : h('span', { class: 'muted' }, 'لا بيانات بعد'));
    main.append(filtersForm(qs, '#/landing-performance'),
      h('div', { class: 'grid' },
        kpi({ title: 'صفحات منشأتك', ic: 'file-text', value: num(d.totals.pages), foot: d.totals.pages ? `${num(d.totals.pages_with_data)} منها لديها بيانات في الفترة` : 'لا توجد صفحات منشورة بعد' }),
        kpi({ title: 'زيارات الصفحات', ic: 'chart-bar', value: num(d.totals.visits), foot: `${num(d.totals.page_views)} مشاهدة` }),
        kpi({ title: 'طلبات النموذج', ic: 'inbox', value: num(d.totals.submissions), href: '#/requests' }),
        kpi({ title: 'نسبة التحويل العامة', ic: 'target', value: d.totals.conversion_rate == null ? '—' : `${d.totals.conversion_rate}%`, foot: d.totals.conversion_rate == null ? 'لا بيانات بعد' : 'طلبات النموذج مقسومة على الزيارات' })),
      h('div', { class: 'card' },
        d.items.length ? h('table', null,
          h('thead', null, h('tr', null, ['الصفحة', 'زيارات', 'مشاهدات', 'طلبات النموذج', 'نسبة التحويل', 'أبرز المصادر'].map(t => h('th', null, t)))),
          h('tbody', null, d.items.map(i => h('tr', null,
            h('td', null, h('span', null, i.name || i.slug),
              h('div', { class: 'small muted mono', dir: 'ltr', style: 'text-align:end' }, i.path),
              i.has_data ? null : h('div', { class: 'small muted' }, 'لا بيانات بعد في هذه الفترة')),
            h('td', { class: 'num' }, num(i.visits)), h('td', { class: 'num' }, num(i.page_views)),
            h('td', { class: 'num' }, num(i.submissions),
              i.spam_submissions ? h('div', { class: 'small muted' }, `منها ${num(i.spam_submissions)} مزعجة مستبعدة`) : null),
            h('td', null, rate(i.conversion_rate)), h('td', null, srcCell(i))))))
          : h('div', { class: 'empty' }, icon('file-text'), h('span', null, 'لا توجد صفحات منشورة بعد.'))),
      h('ul', { class: 'small muted' },
        h('li', null, 'الزيارة جلسة واحدة شاهدت الصفحة، والمشاهدات تعد كل عرض للصفحة. الزيارات الآلية مستبعدة.'),
        h('li', null, 'طلبات النموذج هي الطلبات المحفوظة من نموذج الصفحة، والطلبات المزعجة تظهر منفصلة ولا تدخل في نسبة التحويل.'),
        h('li', null, 'المصدر يؤخذ من معاملات UTM أولا، ثم من الموقع المحيل. الصفحة التي لا زيارات مسجلة لها لا نسبة تحويل لها، وتظهر عبارة «لا بيانات بعد» بدلا من رقم غير حقيقي.'),
        h('li', null, 'قد تتجاوز نسبة التحويل 100% في فترة قصيرة إذا أرسل طلب من الصفحة دون أن تسجل مشاهدتها، كأن يمنع المتصفح التتبع.')));
  }

  const CSTAT = { draft: 'مسودة', active: 'نشطة', paused: 'متوقفة', ended: 'منتهية' };
  async function campaignDialog(c) {
    const pick = await api('GET', '/api/app/campaigns/pickers').catch(() => ({ pages: [], products: [] }));
    const pages = { items: pick.pages || [] }; const prods = { items: pick.products || [] };
    const sel = new Set((c && c.pages || []).map(p => p.id)); const selP = new Set((c && c.products || []).map(p => p.slug));
    const f = { name: h('input', { required: true, maxlength: 160, value: c ? c.name : '' }), slug: h('input', { required: !c, disabled: !!c, class: 'ltr', pattern: '[a-z0-9]+(-[a-z0-9]+)*', value: c ? c.slug : '' }),
      objective: h('textarea', { maxlength: 500 }, c && c.objective || ''), status: h('select', null, Object.entries(CSTAT).map(([k, l]) => h('option', { value: k, selected: c && c.status === k }, l))),
      starts: h('input', { type: 'date', value: c && c.starts_at ? c.starts_at.slice(0, 10) : '' }), ends: h('input', { type: 'date', value: c && c.ends_at ? c.ends_at.slice(0, 10) : '' }),
      cost: h('input', { dir: 'ltr', inputmode: 'decimal', placeholder: 'الإنفاق الفعلي فقط', value: c && c.cost_amount || '' }) };
    const pb = pages.items.map(p => ({ id: p.id, el: h('input', { type: 'checkbox', checked: sel.has(p.id) }), label: `${p.internal_name || p.slug}` }));
    const prb = prods.items.map(p => ({ id: p.slug, el: h('input', { type: 'checkbox', checked: selP.has(p.slug) }), label: p.name_ar || p.slug }));
    dialog(c ? 'تعديل الحملة' : 'حملة جديدة', [h('label', { class: 'f' }, h('span', null, 'الاسم'), f.name), h('label', { class: 'f' }, h('span', null, 'المعرّف (slug)'), f.slug),
      h('label', { class: 'f' }, h('span', null, 'الهدف'), f.objective), h('div', { class: 'row' }, h('label', { class: 'f' }, h('span', null, 'الحالة'), f.status),
        h('label', { class: 'f' }, h('span', null, 'تبدأ'), f.starts), h('label', { class: 'f' }, h('span', null, 'تنتهي'), f.ends)),
      h('label', { class: 'f' }, h('span', null, 'التكلفة (', sar(), ')'), f.cost, h('small', null, 'تُستخدم لحساب العائد. اتركها فارغة إن لم يكن هناك إنفاق مسجل.')),
      h('fieldset', null, h('legend', null, 'صفحات منشأتك'), pb.length ? pb.map(b => h('label', { class: 'check' }, b.el, h('span', null, b.label))) : h('p', { class: 'muted small' }, 'لا صفحات.')),
      prb.length ? h('fieldset', null, h('legend', null, 'المنتجات'), prb.map(b => h('label', { class: 'check' }, b.el, h('span', null, b.label)))) : null],
    async () => { const body = { name: f.name.value, objective: f.objective.value, status: f.status.value, starts_at: f.starts.value || null, ends_at: f.ends.value || null, cost_amount: f.cost.value || null,
      page_ids: pb.filter(b => b.el.checked).map(b => b.id), product_ids: prb.filter(b => b.el.checked).map(b => b.id) };
      const r = c ? await api('PUT', `/api/app/campaigns/${c.id}`, body) : await api('POST', '/api/app/campaigns', { ...body, slug: f.slug.value });
      toast('حُفظت الحملة'); location.hash = `#/campaigns/${r.id}`; route(); return r; });
  }
  async function viewCampaigns() {
    if (ctGate('campaigns')) return null;
    dirtyCheck = null;
    const list = await api('GET', '/api/app/campaigns');
    const main = shellM('الحملات', can('campaigns.write') ? h('button', { class: 'btn primary', type: 'button', onclick: () => campaignDialog(null) }, icon('plus'), 'حملة جديدة') : null);
    main.append(h('p', { class: 'small muted' }, 'الحملة تجمع صفحات منشأتك ومنتجاتك حول هدف وفترة. أدخل التكلفة الفعلية ليُحسب العائد.'),
      h('table', null, h('thead', null, h('tr', null, ['الحملة', 'الحالة', 'الفترة', 'الصفحات', 'التكلفة'].map(t => h('th', null, t)))),
        h('tbody', null, list.items.length ? list.items.map(c => h('tr', null, h('td', null, h('a', { href: `#/campaigns/${c.id}` }, c.name), h('div', { class: 'small muted mono' }, c.slug)),
          h('td', null, h('span', { class: 'badge ' + c.status }, CSTAT[c.status])), h('td', { class: 'small' }, `${c.starts_at ? c.starts_at.slice(0, 10) : '—'} ← ${c.ends_at ? c.ends_at.slice(0, 10) : '—'}`),
          h('td', null, c.pages), h('td', null, c.cost_amount ? moneyEl(c.cost_amount, c.currency) : '—'))) : h('tr', null, h('td', { colspan: 5, class: 'muted' }, 'لا توجد حملات.')))));
  }
  async function viewCampaignDetail(id) {
    if (ctGate('campaigns')) return null;
    dirtyCheck = null;
    const c = await api('GET', `/api/app/campaigns/${id}`);
    const main = shellM(`الحملة: ${c.name}`, can('campaigns.write') ? h('button', { class: 'btn', type: 'button', onclick: () => campaignDialog(c) }, 'تعديل') : null);
    main.append(h('div', { class: 'card' }, h('div', null, 'الحالة: ', h('span', { class: 'badge ' + c.status }, CSTAT[c.status])), c.objective ? h('p', null, c.objective) : null,
      h('div', { class: 'small muted' }, `الفترة: ${c.starts_at ? c.starts_at.slice(0, 10) : '—'} ← ${c.ends_at ? c.ends_at.slice(0, 10) : '—'} · التكلفة: `, c.cost_amount ? moneyEl(c.cost_amount, c.currency) : 'غير مسجلة'),
      h('div', null, 'الصفحات: ', c.pages.length ? c.pages.map((p, i) => [i ? '، ' : '', h('span', null, p.internal_name || p.slug)]) : '—'),
      c.products.length ? h('div', null, 'المنتجات: ', c.products.map(p => p.name_ar || p.slug).join('، ')) : null));
    if (can('analytics.read')) {
      const from = c.starts_at ? c.starts_at.slice(0, 10) : undefined;
      const fun = await api('GET', '/api/app/analytics/funnel?' + new URLSearchParams({ campaign: c.id, ...(from ? { from } : {}) }));
      main.append(h('h2', null, 'الأداء'), funnelBlock(fun), h('a', { class: 'btn sm', href: `#/analytics?campaign=${c.id}&by=page` }, 'تفاصيل حسب الصفحة'));
    }
  }

  // Notifications list: near-verbatim admin viewNotifications (timeline,
  // title opens + marks read, mark-all only when unread, no KPI grid).
  // Tenant endpoints: GET /api/app/notifications, POST .../:id/read and
  // POST .../read-all (existing tenant contracts).
  async function viewNotifications() {
    dirtyCheck = null;
    const n = await api('GET', '/api/app/notifications');
    const items = itemsOf(n);
    const unread = n.unread != null ? n.unread : items.filter(x => !x.read && !x.read_at).length;
    const main = shell('الإشعارات', null, unread ? [h('button', { class: 'btn', type: 'button', onclick: async () => { if (await act(() => api('POST', '/api/app/notifications/read-all', {}))) viewNotifications(); } }, 'تعليم الكل كمقروء')] : null);
    main.appendChild(items.length ? h('div', { class: 'card timeline' }, items.map(x => {
      const read = x.read || x.read_at;
      return h('div', { class: 'tl' + (read ? '' : ' unread') },
        h('a', { href: /^#\//.test(x.link || '') ? x.link : '#/', onclick: () => { if (!read) api('POST', `/api/app/notifications/${x.id}/read`, {}).catch(() => {}); } }, h('strong', null, x.title)),
        x.body ? h('div', { class: 'small' }, x.body) : null, h('div', { class: 'small muted' }, fmtDate(x.created_at)));
    })) : h('p', { class: 'muted' }, 'لا توجد إشعارات.'));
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
    if (o.sender && o.sender.sender_domain_note_ar) main.appendChild(h('div', { class: 'alert warn' }, o.sender.sender_domain_note_ar));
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

// ==================== finance parity: copied from the admin panel ====================
  // Same structure, classes, tabs, button places and workflow as admin
  // viewInvoices/viewInvoice/viewPayments/viewPayment/viewCommissions/
  // viewCommission/viewPayouts/viewRules/settingsPayments. Only the API
  // base (/api/app/finance/*), shell() arity, plan gates, order rows
  // (read-only, o{id} ids) and tenant wording differ.
  const LEDGER_AR = { earned: 'استحقاق', approved: 'اعتماد', payable: 'استحقاق الصرف', paid: 'صرف', reversed: 'عكس', adjusted: 'تعديل' };
  const PAY_ACT = { gateway_link: 'رابط دفع إلكتروني', gateway_test_captured: 'دفع تجريبي مكتمل (بدون تأكيد)', gateway_failed: 'فشل الدفع الإلكتروني', gateway_mismatch: 'مبلغ الدفع لا يطابق', recorded: 'تسجيل', edited: 'تعديل', confirmed: 'تأكيد', processed: 'معالجة الإحالة والعمولة', failed: 'فشل', refund: 'استرداد', reversal: 'عكس' };
  const METHOD = { bank_transfer: 'تحويل بنكي', payment_gateway: 'بوابة دفع', card: 'بطاقة', other: 'أخرى' };
  const money = moneyEl;
  const comRef = (c) => h('a', { class: 'mono', href: `#/commissions/${c.id}` }, c.ref);
  function paymentsTable(items, { enhance = false } = {}) {
    const tbl = h('table', null, h('thead', null, h('tr', null, ['الدفعة', 'العميل', 'المبلغ', 'الصافي المؤهل', 'الطريقة', 'التاريخ', 'الحالة', 'المسوق'].map(t => h('th', null, t)))),
      h('tbody', null, items.length ? items.map(p => h('tr', null, h('td', null, h('a', { class: 'mono', href: `#/payments/${p.id}` }, p.ref)),
        h('td', null, p.customer_name, p.opportunity_title ? h('div', { class: 'small muted' }, p.opportunity_title) : null), h('td', { 'data-sort-value': p.amount }, money(p.amount, p.currency)),
        h('td', { 'data-sort-value': p.net_after_refunds }, money(p.net_after_refunds, p.currency)), h('td', { class: 'small' }, METHOD[p.method] || p.method), h('td', { class: 'small', 'data-sort-value': p.paid_at || '' }, p.paid_at),
        h('td', null, badge(p.status)), h('td', null, p.affiliate_name ? h('a', { href: `#/affiliates/${p.affiliate_id}` }, p.affiliate_name) : '—'))) : h('tr', null, h('td', { colspan: 8, class: 'muted' }, 'لا توجد دفعات.'))));
    return enhance ? sortableTable(tbl, { filter: true, label: 'المدفوعات' }) : tbl;
  }
  async function paymentDialog() {
    const out = { customer: null };
    const q = h('input', { type: 'search', placeholder: 'ابحث عن العميل بالاسم أو الشركة أو البريد' });
    const res = h('div'); const opp = h('select', null, h('option', { value: '' }, 'اختر الفرصة التجارية'));
    const prods = await api('GET', '/api/app/finance/products').catch(() => ({ items: [] }));
    const prod = h('select', null, h('option', { value: '' }, '— بدون —'), prods.items.map(p => h('option', { value: p.id }, p.name_ar || p.slug)));
    const f = { amount: h('input', { required: true, inputmode: 'decimal', placeholder: '1150.00', dir: 'ltr' }), tax: h('input', { inputmode: 'decimal', placeholder: '150.00', dir: 'ltr' }),
      net: h('input', { inputmode: 'decimal', placeholder: 'تلقائي: المبلغ ناقص الضريبة', dir: 'ltr' }), paid: h('input', { type: 'date', required: true, value: new Date().toISOString().slice(0, 10) }),
      method: h('select', null, Object.entries(METHOD).map(([k, l]) => h('option', { value: k }, l))), ext: h('input', { dir: 'ltr', placeholder: 'رقم العملية لدى البنك/البوابة' }),
      inv: h('input', { dir: 'ltr' }), provider: h('input', { dir: 'ltr', value: 'manual' }), notes: h('textarea') };
    let timer;
    q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(async () => {
      const r = await api('GET', '/api/app/finance/payments/customer-lookup?q=' + encodeURIComponent(q.value)); clear(res);
      res.appendChild(h('div', { class: 'row' }, r.items.map(c => h('button', { class: 'btn sm' + (out.customer === c.id ? ' primary' : ''), type: 'button', onclick: () => {
        out.customer = c.id; clear(opp).appendChild(h('option', { value: '' }, 'اختر الفرصة التجارية'));
        c.opportunities.forEach(o => opp.appendChild(h('option', { value: o.id }, `${o.title} (${STATUS_AR[o.status] || o.status})`)));
        if (c.opportunities.length === 1) opp.value = String(c.opportunities[0].id);
        Array.from(res.querySelectorAll('button')).forEach(b => b.classList.remove('btn-primary')); }}, c.name + (c.company_name ? ` · ${c.company_name}` : '')))));
      if (!r.items.length) res.appendChild(h('p', { class: 'small muted' }, 'لا يوجد عميل بهذا الاسم. حوّل العميل المحتمل إلى عميل أولا من صندوق العملاء المحتملين.'));
    }, 250); });
    dialog('تسجيل دفعة', [h('p', { class: 'small muted' }, 'تُسجّل الدفعة معلّقة. لا تنجح الإحالة ولا تُحتسب عمولة إلا بعد تأكيدها من مستخدم مالي.'),
      h('label', { class: 'f' }, h('span', null, 'العميل'), q), res, h('label', { class: 'f' }, h('span', null, 'الفرصة التجارية (مطلوبة للتأكيد)'), opp),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', null, 'المبلغ المدفوع'), f.amount), h('label', { class: 'f' }, h('span', null, 'ضريبة القيمة المضافة'), f.tax)),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', null, 'الصافي المؤهل للعمولة'), f.net), h('label', { class: 'f' }, h('span', null, 'تاريخ الدفع'), f.paid)),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', null, 'طريقة الدفع'), f.method), h('label', { class: 'f' }, h('span', null, 'المنتج / الخدمة'), prod)),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', null, 'المرجع الخارجي'), f.ext), h('label', { class: 'f' }, h('span', null, 'رقم الفاتورة'), f.inv)),
      h('label', { class: 'f' }, h('span', null, 'مزود الدفع (manual للتسجيل اليدوي)'), f.provider), h('label', { class: 'f' }, h('span', null, 'ملاحظات داخلية'), f.notes)],
    async () => {
      if (!out.customer) throw Object.assign(new Error('اختر العميل أولا'), { status: 400 });
      const x = await api('POST', '/api/app/finance/payments', { customer_id: out.customer, opportunity_id: opp.value ? Number(opp.value) : undefined, product_id: prod.value ? Number(prod.value) : undefined,
        amount: f.amount.value, tax_amount: f.tax.value || undefined, eligible_net_amount: f.net.value || undefined, paid_at: f.paid.value, method: f.method.value,
        external_reference: f.ext.value || undefined, invoice_ref: f.inv.value || undefined, provider: f.provider.value || 'manual', notes: f.notes.value || undefined });
      location.hash = `#/payments/${x.id}`; return x;
    }, 'تسجيل');
  }
  // ---------- invoices & accounting (owner 6.109) ----------
  const INV_STATUS = { issued: 'صادرة', partially_paid: 'مدفوعة جزئيًا', paid: 'مدفوعة', void: 'ملغاة' };
  const ENTRY_AR = { invoice_issued: 'إصدار فاتورة', payment_received: 'تحصيل دفعة', refund: 'استرداد', invoice_void: 'إلغاء فاتورة', commission_earned: 'استحقاق عمولة' };
  const invBadge = (s) => badge(s, INV_STATUS[s] || s);
  const invProgress = (i) => {
    const pct = Number(i.total) > 0 ? Math.min(100, Math.round(Number(i.collected) / Number(i.total) * 100)) : 0;
    return h('div', { class: 'inv-progress', title: `${pct}%` }, h('span', { style: `width:${pct}%` }), h('small', null, `${pct}%`));
  };
  async function invoiceDialog(preset = {}) {
    const out = { customer: preset.customer_id || null, opportunity: preset.opportunity_id || null };
    const q = h('input', { type: 'search', placeholder: 'ابحث عن العميل بالاسم أو الشركة أو البريد', value: preset.customer_name || '' });
    const res = h('div'); const opp = h('select', null, h('option', { value: '' }, 'اختر الفرصة التجارية'));
    const f = { number: h('input', { dir: 'ltr', placeholder: 'رقم الفاتورة كما صدرت للعميل (اختياري)' }),
      subtotal: h('input', { required: true, inputmode: 'decimal', placeholder: '10000.00', dir: 'ltr' }),
      vatRate: h('input', { inputmode: 'decimal', value: '15', dir: 'ltr' }),
      issued: h('input', { type: 'date', required: true, value: new Date().toISOString().slice(0, 10) }),
      due: h('input', { type: 'date' }), notes: h('textarea') };
    const preview = h('p', { class: 'notice' }, 'أدخل قيمة الصفقة قبل الضريبة ليظهر الإجمالي.');
    const upd = () => { const sub = Number(f.subtotal.value) || 0; const rate = Number(f.vatRate.value) || 0;
      preview.textContent = sub > 0 ? `قيمة الصفقة ${sub.toLocaleString('en')} + ضريبة ${rate}% = الإجمالي ${(sub * (1 + rate / 100)).toLocaleString('en', { maximumFractionDigits: 2 })}` : 'أدخل قيمة الصفقة قبل الضريبة ليظهر الإجمالي.'; };
    f.subtotal.addEventListener('input', upd); f.vatRate.addEventListener('input', upd);
    const pickCustomer = (c) => { out.customer = c.id; clear(opp).appendChild(h('option', { value: '' }, 'اختر الفرصة التجارية'));
      (c.opportunities || []).forEach(o => opp.appendChild(h('option', { value: o.id }, `${o.title} (${STATUS_AR[o.status] || o.status})`)));
      if (preset.opportunity_id) opp.value = String(preset.opportunity_id);
      else if ((c.opportunities || []).length === 1) opp.value = String(c.opportunities[0].id); };
    if (preset.customer_id) {
      const r = await api('GET', '/api/app/finance/payments/customer-lookup?q=' + encodeURIComponent(preset.customer_name || '')).catch(() => ({ items: [] }));
      const c = r.items.find(x => x.id === preset.customer_id) || { id: preset.customer_id, opportunities: preset.opportunity_id ? [{ id: preset.opportunity_id, title: preset.opportunity_title || 'الفرصة', status: 'open' }] : [] };
      pickCustomer(c);
    }
    let timer;
    q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(async () => {
      const r = await api('GET', '/api/app/finance/payments/customer-lookup?q=' + encodeURIComponent(q.value)); clear(res);
      res.appendChild(h('div', { class: 'row' }, r.items.map(c => h('button', { class: 'btn sm' + (out.customer === c.id ? ' primary' : ''), type: 'button',
        onclick: () => { pickCustomer(c); Array.from(res.querySelectorAll('button')).forEach(b => b.classList.remove('primary')); } },
        c.name + (c.company_name ? ` · ${c.company_name}` : '')))));
      if (!r.items.length) res.appendChild(h('p', { class: 'small muted' }, 'لا يوجد عميل بهذا الاسم. حوّل العميل المحتمل إلى عميل أولًا.'));
    }, 250); });
    dialog('إصدار فاتورة / تسجيل قيمة صفقة', [
      h('p', { class: 'small muted' }, 'الفاتورة هي سجل الصفقة: قيمة قبل الضريبة وضريبة وإجمالي، ويُسجّل قيدها المحاسبي فور الإصدار. كل دفعة تُحصّل عليها لاحقًا تُرصد عمولة المسوق على صافيها إن وجدت إحالة.'),
      h('label', { class: 'f' }, h('span', null, 'العميل'), q), res,
      h('label', { class: 'f' }, h('span', null, 'الفرصة التجارية (تربط الإحالة والعمولة)'), opp),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', null, 'قيمة الصفقة قبل الضريبة'), f.subtotal),
        h('label', { class: 'f' }, h('span', null, 'نسبة ضريبة القيمة المضافة %'), f.vatRate)),
      preview,
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', null, 'رقم الفاتورة'), f.number),
        h('label', { class: 'f' }, h('span', null, 'تاريخ الإصدار'), f.issued)),
      h('label', { class: 'f' }, h('span', null, 'تاريخ الاستحقاق (اختياري)'), f.due),
      h('label', { class: 'f' }, h('span', null, 'ملاحظات'), f.notes)],
    async () => {
      if (!out.customer) throw Object.assign(new Error('اختر العميل أولًا'), { status: 400 });
      const x = await api('POST', '/api/app/finance/invoices', { customer_id: out.customer, opportunity_id: opp.value ? Number(opp.value) : undefined,
        lead_id: preset.lead_id || undefined, number: f.number.value || undefined, subtotal: f.subtotal.value,
        vat_rate: f.vatRate.value === '' ? undefined : Number(f.vatRate.value), issued_at: f.issued.value,
        due_at: f.due.value || undefined, notes: f.notes.value || undefined });
      location.hash = `#/invoices/${x.id}`; return x;
    }, 'إصدار الفاتورة');
  }
  function instalmentDialog(inv) {
    const f = { amount: h('input', { required: true, inputmode: 'decimal', dir: 'ltr', value: inv.outstanding }),
      paid: h('input', { type: 'date', required: true, value: new Date().toISOString().slice(0, 10) }),
      method: h('select', null, Object.entries(METHOD).map(([k, l]) => h('option', { value: k }, l))),
      ext: h('input', { dir: 'ltr', placeholder: 'رقم عملية التحويل' }),
      confirm: h('input', { type: 'checkbox', checked: can('payments.confirm') }) };
    dialog(`تسجيل دفعة على ${inv.number || inv.ref}`, [
      h('p', { class: 'small muted' }, `المتبقي ${inv.outstanding} ${inv.currency}. تُحسب حصة الضريبة تلقائيًا بنسبة الفاتورة، وتُرصد عمولة المسوق على الصافي المحصّل عند التأكيد.`),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', null, 'المبلغ المحصّل'), f.amount),
        h('label', { class: 'f' }, h('span', null, 'تاريخ التحصيل'), f.paid)),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', null, 'طريقة الدفع'), f.method),
        h('label', { class: 'f' }, h('span', null, 'مرجع التحويل'), f.ext)),
      can('payments.confirm') ? h('label', { class: 'check' }, f.confirm, h('span', null, 'تأكيد التحصيل الآن ورصد العمولة')) : null],
    async () => {
      const x = await api('POST', `/api/app/finance/invoices/${inv.id}/payments`, { amount: f.amount.value, paid_at: f.paid.value,
        method: f.method.value, external_reference: f.ext.value || undefined, confirm: f.confirm.checked });
      toast(x.confirmed ? 'سُجّلت الدفعة وأُكّدت' : 'سُجّلت الدفعة بانتظار التأكيد'); route(); return x;
    }, 'تسجيل الدفعة');
  }
  async function viewInvoices() {
    dirtyCheck = null;
    if (ctGate('finance')) return;
    const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    const tab = qs.get('tab') || 'invoices';
    const main = shell('الفواتير والقيود', null, can('payments.record') ? h('button', { class: 'btn primary', type: 'button', onclick: () => invoiceDialog() }, icon('plus'), 'إصدار فاتورة') : null);
    main.appendChild(h('nav', { class: 'tabs', 'aria-label': 'أقسام الفواتير' },
      [['invoices', 'الفواتير'], ['entries', 'القيود المحاسبية']].map(([k, l]) =>
        h('a', { class: tab === k ? 'on' : '', href: '#/invoices' + (k === 'entries' ? '?tab=entries' : '') }, l))));
    if (tab === 'entries') {
      const list = await api('GET', '/api/app/finance/accounting-entries');
      const debit = list.items.reduce((a, e) => a + finNum(e.amount), 0);
      main.appendChild(h('div', { class: 'kpi-grid fin-kpis' },
        kpi({ ic: 'book', title: 'قيود مسجلة', value: num(list.items.length), foot: 'لا تُعدّل ولا تُحذف، والعكس بقيد مقابل' }),
        kpi({ ic: 'arrows-exchange', title: 'إجمالي حركة القيود', value: money(debit, (list.items[0] || {}).currency || 'SAR') })));
      main.appendChild(sortableTable(h('table', null, h('thead', null, h('tr', null, ['التاريخ', 'القيد', 'مدين', 'دائن', 'المبلغ', 'الفاتورة', 'البيان'].map(t => h('th', null, t)))),
        h('tbody', null, list.items.length ? list.items.map(e => h('tr', null, h('td', { class: 'small' }, e.entry_date),
          h('td', null, ENTRY_AR[e.entry_type] || e.entry_type), h('td', { class: 'small' }, e.debit_account), h('td', { class: 'small' }, e.credit_account),
          h('td', { 'data-sort-value': e.amount }, money(e.amount, e.currency)),
          h('td', null, e.invoice_id ? h('a', { class: 'mono', href: `#/invoices/${e.invoice_id}` }, e.invoice_number || e.invoice_ref) : '—'),
          h('td', { class: 'small muted' }, e.memo || ''))) : h('tr', null, h('td', { colspan: 7, class: 'muted' }, 'لا قيود بعد.')))), { filter: true, label: 'القيود المحاسبية' }));
      return;
    }
    if (qs.get('customer_id') && can('payments.record')) {
      invoiceDialog({ customer_id: Number(qs.get('customer_id')),
        customer_name: qs.get('customer_name') || '',
        opportunity_id: qs.get('opportunity_id') ? Number(qs.get('opportunity_id')) : null,
        lead_id: qs.get('lead_id') ? Number(qs.get('lead_id')) : null });
    }
    const list = await api('GET', '/api/app/finance/invoices?' + qs);
    (list.totals || []).forEach(t => {
      const rate = finNum(t.invoiced) ? Math.round(finNum(t.collected) / finNum(t.invoiced) * 100) : 0;
      main.appendChild(h('div', { class: 'kpi-grid fin-kpis' },
        kpi({ ic: 'receipt', title: 'إجمالي المفوتر', value: money(t.invoiced, t.currency),
          rows: [['ضريبة القيمة المضافة', money(t.vat, t.currency)]] }),
        kpi({ ic: 'circle-check', title: 'المحصّل', value: money(t.collected, t.currency),
          rows: [['نسبة التحصيل', rate + '%', 'good']] }),
        kpi({ ic: 'clock', title: 'المتبقي للتحصيل', value: money(t.outstanding, t.currency),
          tone: finNum(t.outstanding) ? 'warn' : '' })));
      main.appendChild(finStack('تقدم التحصيل', [['محصّل', t.collected, money(t.collected, t.currency)],
        ['متبقٍ', t.outstanding, money(t.outstanding, t.currency)]]));
    });
    main.appendChild(h('div', { class: 'row' }, [['', 'الكل'], ['issued', 'صادرة'], ['partially_paid', 'مدفوعة جزئيًا'], ['paid', 'مدفوعة'], ['void', 'ملغاة']]
      .map(([v, l]) => h('a', { class: 'btn sm' + ((qs.get('status') || '') === v ? ' primary' : ''), href: '#/invoices' + (v ? '?status=' + v : '') }, l))));
    main.appendChild(sortableTable(h('table', null, h('thead', null, h('tr', null, ['الفاتورة', 'العميل', 'الإجمالي', 'المحصّل', 'المتبقي', 'التحصيل', 'الإصدار', 'الحالة', 'المسوق'].map(t => h('th', null, t)))),
      h('tbody', null, list.items.length ? list.items.map(i => h('tr', null,
        h('td', null, h('a', { class: 'mono', href: `#/invoices/${i.id}` }, i.number || i.ref), i.number ? h('div', { class: 'small muted mono' }, i.ref) : null),
        h('td', null, i.customer_name, i.opportunity_title ? h('div', { class: 'small muted' }, i.opportunity_title) : null),
        h('td', { 'data-sort-value': i.total }, money(i.total, i.currency)), h('td', { 'data-sort-value': i.collected }, money(i.collected, i.currency)), h('td', { 'data-sort-value': i.outstanding }, money(i.outstanding, i.currency)),
        h('td', { 'data-sort-value': finNum(i.total) ? finNum(i.collected) / finNum(i.total) : 0 }, invProgress(i)), h('td', { class: 'small', 'data-sort-value': i.issued_at || '' }, i.issued_at), h('td', null, invBadge(i.status)),
        h('td', null, i.affiliate_name || '—'))) : h('tr', null, h('td', { colspan: 9, class: 'muted' }, 'لا فواتير بعد. أصدر أول فاتورة من قيمة صفقة متفق عليها.')))), { filter: true, label: 'الفواتير' }));
  }
  async function viewInvoice(id) {
    dirtyCheck = null;
    if (ctGate('finance')) return;
    const inv = await api('GET', `/api/app/finance/invoices/${id}`);
    const acts = [];
    if (inv.kind === 'order') acts.push(h('a', { class: 'btn', href: `#/orders/${inv.submission_id}` }, 'فتح الطلب'));
    if (inv.kind !== 'order' && inv.status !== 'void' && Number(inv.outstanding) > 0 && can('payments.record')) {
      acts.push(h('button', { class: 'btn primary', type: 'button', onclick: () => instalmentDialog(inv) }, icon('plus'), 'تسجيل دفعة محصّلة'));
    }
    if (inv.kind !== 'order' && inv.status !== 'void' && can('payments.confirm')) {
      acts.push(h('button', { class: 'btn danger', type: 'button', onclick: () => {
        const reason = h('textarea', { required: true });
        dialog('إلغاء الفاتورة', [h('p', { class: 'small muted' }, 'يُسجّل قيد عكسي وتبقى الفاتورة في السجل ملغاة. لا يمكن إلغاء فاتورة حُصّل منها مبلغ قبل استرداده.'),
          h('label', { class: 'f' }, h('span', null, 'السبب'), reason)],
        async () => { const x = await api('POST', `/api/app/finance/invoices/${inv.id}/void`, { reason: reason.value }); toast('أُلغيت الفاتورة'); route(); return x; }, 'إلغاء الفاتورة');
      } }, 'إلغاء الفاتورة'));
    }
    const main = shell(`الفاتورة ${inv.number || inv.ref}`, null, acts);
    if (inv.kind === 'order') main.appendChild(h('p', { class: 'notice' }, 'فاتورة طلب من متجرك: تُحصّل عبر رابط دفع الطلب، ولا تُسجّل عليها أقساط ولا تُلغى من هنا.'));
    const stat = (label, v, sub) => h('div', { class: 'card' }, h('div', { class: 'muted small' }, label), h('div', { class: 'stat' }, v), sub ? h('div', { class: 'small muted' }, sub) : null);
    main.appendChild(h('div', { class: 'grid' },
      stat('قيمة الصفقة قبل الضريبة', money(inv.subtotal, inv.currency)),
      stat('ضريبة القيمة المضافة', money(inv.vat_amount, inv.currency)),
      stat('الإجمالي', money(inv.total, inv.currency)),
      stat('المحصّل', money(inv.collected, inv.currency), `المتبقي ${inv.outstanding} ${inv.currency}`)));
    main.appendChild(h('div', { class: 'grid2' },
      h('div', { class: 'card' }, h('h2', null, 'بيانات الفاتورة'),
        h('div', null, 'الحالة: ', invBadge(inv.status)), invProgress(inv),
        h('div', null, `العميل: ${inv.customer_name}${inv.company_name ? ` · ${inv.company_name}` : ''}`),
        h('div', null, `الفرصة: ${inv.opportunity_title || '—'}`),
        inv.lead_id ? h('div', null, 'العميل المحتمل: ', h('a', { href: `#/leads/${inv.lead_id}` }, inv.lead_ref || 'فتح')) : null,
        h('div', null, `الإصدار: ${inv.issued_at}${inv.due_at ? ` · الاستحقاق: ${inv.due_at}` : ''}`),
        inv.affiliate_name ? h('div', null, `المسوق صاحب الإحالة: ${inv.affiliate_name}`) : h('div', { class: 'small muted' }, 'لا إحالة مسوق على هذه الصفقة.'),
        inv.void_reason ? h('p', { class: 'notice' }, `سبب الإلغاء: ${inv.void_reason}`) : null,
        inv.notes ? h('p', { class: 'small' }, inv.notes) : null),
      h('div', { class: 'card' }, h('h2', null, 'العمولات المرصودة'),
        inv.commissions && inv.commissions.length ? inv.commissions.map(c => h('div', null, comRef(c), ' · ',
          c.amount == null ? 'تحتاج قاعدة' : money(c.amount, c.currency), ' · ', badge(c.status),
          h('div', { class: 'small muted' }, `على دفعة ${c.payment_ref} · أساس ${c.base_amount} ${c.currency}`)))
          : h('p', { class: 'small muted' }, 'تُرصد العمولة عند تأكيد كل دفعة محصّلة إن وجدت إحالة وقاعدة عمولة نشطة.'))));
    main.appendChild(h('h2', null, 'الدفعات على الفاتورة'));
    main.appendChild(paymentsTable(inv.payments || []));
    main.appendChild(h('h2', null, 'القيود المحاسبية'));
    main.appendChild(h('table', null, h('thead', null, h('tr', null, ['التاريخ', 'القيد', 'مدين', 'دائن', 'المبلغ', 'البيان'].map(t => h('th', null, t)))),
      h('tbody', null, inv.accounting_entries.length ? inv.accounting_entries.map(e => h('tr', null, h('td', { class: 'small' }, e.entry_date),
        h('td', null, ENTRY_AR[e.entry_type] || e.entry_type), h('td', { class: 'small' }, e.debit_account), h('td', { class: 'small' }, e.credit_account),
        h('td', null, money(e.amount, e.currency)), h('td', { class: 'small muted' }, e.memo || '')))
        : h('tr', null, h('td', { colspan: 6, class: 'muted' }, 'لا قيود.')))));
  }
  async function viewPayments() {
    dirtyCheck = null;
    if (ctGate('finance')) return;
    const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    const [list, ov] = await Promise.all([api('GET', '/api/app/finance/payments?' + qs), api('GET', '/api/app/finance/overview')]);
    const main = shell('المدفوعات', null, can('payments.record') ? h('button', { class: 'btn primary', type: 'button', onclick: paymentDialog }, icon('plus'), 'تسجيل دفعة') : null);
    main.appendChild(finHero('credit-card', 'دفعات العملاء، مؤكدة قبل أي عمولة',
      'الدفعة المعلقة لا تنجح إحالة ولا ترصد عمولة؛ التأكيد وحده يحرّك المنظومة.',
      [['بانتظار التأكيد', num(ov.payments.pending)], ['مؤكدة', num(ov.payments.confirmed)]]));
    main.appendChild(h('div', { class: 'kpi-grid fin-kpis' },
      kpi({ ic: 'clock', title: 'بانتظار التأكيد', value: num(ov.payments.pending), href: '#/payments?status=pending',
        tone: ov.payments.pending ? 'warn' : '' }),
      kpi({ ic: 'circle-check', title: 'دفعات مؤكدة', value: num(ov.payments.confirmed), href: '#/payments?status=confirmed' }),
      ...(list.totals || []).map(t => kpi({ ic: 'cash', title: 'إجمالي المؤكد', value: money(t.confirmed || '0', t.currency) }))));
    const payBy = (st) => list.items.filter(x => x.status === st).length;
    main.appendChild(finStack('حالات الدفعات المعروضة', [['معلقة', payBy('pending')], ['مؤكدة', payBy('confirmed')],
      ['مستردة', payBy('refunded') + payBy('partially_refunded')], ['معكوسة/فاشلة', payBy('reversed') + payBy('failed')]]));
    main.appendChild(h('div', { class: 'row' }, [['', 'الكل'], ['pending', 'معلّقة'], ['confirmed', 'مؤكدة'], ['partially_refunded', 'مستردة جزئيا'], ['refunded', 'مستردة'], ['reversed', 'معكوسة'], ['failed', 'فاشلة']]
      .map(([v, l]) => h('a', { class: 'btn sm' + ((qs.get('status') || '') === v ? ' primary' : ''), href: '#/payments' + (v ? '?status=' + v : '') }, l))));
    main.appendChild(paymentsTable(list.items, { enhance: true }));
  }
  async function viewPayment(id) {
    dirtyCheck = null;
    if (ctGate('finance')) return;
    const p = await api('GET', `/api/app/finance/payments/${id}`);
    const out = h('div');
    const reasonDlg = (title, path, extra = [], body = () => ({})) => { const reason = h('textarea', { required: true });
      dialog(title, [...extra, h('label', { class: 'f' }, h('span', null, 'السبب'), reason)], async () => { const x = await api('POST', path, { ...body(), reason: reason.value }); toast('تم'); route(); return x; }); };
    const acts = [];
    if (p.kind === 'order') acts.push(h('a', { class: 'btn', href: `#/orders/${p.submission_id}` }, 'فتح الطلب'));
    if (p.kind !== 'order' && p.status === 'pending' && can('payments.confirm')) {
      acts.push(h('button', { class: 'btn primary', type: 'button', onclick: () => act(async () => { const x = await api('POST', `/api/app/finance/payments/${p.id}/confirm`, {}); route(); return x; }, 'تم تأكيد الدفعة', out) }, 'تأكيد الدفعة'));
      acts.push(h('button', { class: 'btn danger', type: 'button', onclick: () => reasonDlg('تسجيل فشل الدفعة', `/api/app/finance/payments/${p.id}/fail`) }, 'لم تصل'));
    }
    if (p.kind !== 'order' && ['confirmed', 'partially_refunded'].includes(p.status) && can('payments.confirm')) {
      const amt = h('input', { inputmode: 'decimal', dir: 'ltr', placeholder: 'فارغ = كامل المتبقي' }); const ext = h('input', { dir: 'ltr' });
      acts.push(h('button', { class: 'btn', type: 'button', onclick: () => reasonDlg('استرداد', `/api/app/finance/payments/${p.id}/refund`, [h('label', { class: 'f' }, h('span', null, 'المبلغ المسترد'), amt), h('label', { class: 'f' }, h('span', null, 'مرجع الاسترداد'), ext)],
        () => ({ amount: amt.value || undefined, external_reference: ext.value || undefined })) }, 'استرداد'));
      acts.push(h('button', { class: 'btn danger', type: 'button', onclick: () => reasonDlg('عكس الدفعة بالكامل', `/api/app/finance/payments/${p.id}/refund`, [h('p', { class: 'small muted' }, 'مثل رد المبلغ من البنك. تُعكس العمولة المرتبطة بحركة في السجل المالي.')], () => ({ kind: 'reversal' })) }, 'عكس'));
    }
    if (p.kind !== 'order' && p.status === 'pending' && can('payments.record')) {
      const tapReady = p.tap && p.tap.ready;
      acts.unshift(h('button', { class: 'btn', type: 'button', disabled: tapReady ? null : true,
        title: tapReady ? null : 'Tap غير مهيأ بعد: أضف مفاتيحك من الإعدادات ← الدفع الإلكتروني (Tap)',
        onclick: async () => {
        const lang = h('select', null, h('option', { value: 'ar' }, 'عربي'), h('option', { value: 'en' }, 'English'));
        dialog('رابط دفع Tap', [h('p', null, 'ينشئ رابط دفع آمن على Tap بمبلغ ', money(p.amount, p.currency), ` باسم ${p.customer_name}. ترسله للعميل، وعند اكتمال الدفع تتأكد الدفعة تلقائياً.`),
          fld('لغة صفحة الرجوع', lang)], async () => {
          const r = await api('POST', `/api/app/finance/payments/${p.id}/tap-charge`, { lang: lang.value });
          dialog(r.mode === 'live' ? 'رابط الدفع جاهز' : 'رابط دفع تجريبي جاهز', [r.mode === 'test' ? h('p', { class: 'notice' }, 'البيئة تجريبية: لن يُخصم مبلغ ولن تُؤكَّد الدفعة.') : null,
            h('p', null, 'أرسل هذا الرابط للعميل:'), copyRow(r.payment_url)], async () => { route(); return true; }, 'تم');
          return r;
        }, 'إنشاء الرابط');
      } }, 'رابط دفع Tap'));
    }
    const main = shell(`الدفعة ${p.ref}`, null, acts);
    main.appendChild(out);
    if (p.kind === 'order') main.appendChild(h('p', { class: 'notice' }, 'دفعة طلب من متجرك عبر Tap: حالتها من بوابة الدفع، ولا تُؤكَّد أو تُسترد يدويًا من هنا.'));
    else if (p.status === 'pending' && !(p.tap && p.tap.ready)) main.appendChild(h('p', { class: 'notice' },
      'رابط دفع Tap معطّل: لم تُهيّئ مفاتيح Tap بعد. ', h('a', { href: '#/settings/payments' }, 'أضف مفاتيحك من الإعدادات'),
      ' ليصدر الرابط من حسابك، أو سجّل التحويل يدويًا وأكّده.'));
    const gc = await api('GET', `/api/app/finance/payments/${p.id}/gateway-charges`).catch(() => ({ items: [] }));
    if (gc.items.length) main.appendChild(h('div', { class: 'card' }, h('h2', null, 'روابط الدفع الإلكتروني'),
      h('table', null, h('thead', null, h('tr', null, ['التاريخ', 'البيئة', 'الحالة', 'المبلغ', 'الرابط'].map(x => h('th', null, x)))),
        h('tbody', null, gc.items.map(c => h('tr', null, h('td', { class: 'small' }, fmtDate(c.created_at)), h('td', null, badge(c.mode)), h('td', { class: 'mono' }, c.status),
          h('td', null, money(c.amount, c.currency)), h('td', null, c.status === 'INITIATED' ? h('button', { class: 'btn sm', type: 'button', onclick: () => copy(c.payment_url) }, 'نسخ الرابط') : h('span', { class: 'mono small' }, c.charge_id))))))));
    if (p.kind !== 'order' && p.status === 'pending' && !p.opportunity_id) main.appendChild(h('p', { class: 'notice' }, 'لا فرصة تجارية مرتبطة: يمكن تأكيد الدفعة، لكن لن تُرصد عمولة مسوق عليها دون إحالة مرتبطة.'));
    main.appendChild(h('div', { class: 'grid2' },
      h('div', { class: 'card' }, h('h2', null, 'بيانات الدفعة'),
        h('div', null, 'الحالة: ', badge(p.status), ' ', badge(p.verification_status)), h('div', null, 'المبلغ: ', money(p.amount, p.currency), ' · الضريبة: ', money(p.tax_amount, p.currency)),
        h('div', null, 'الصافي المؤهل: ', money(p.eligible_net_amount, p.currency), ' · بعد الاسترداد: ', money(p.net_after_refunds, p.currency)), p.refunded_amount !== '0.00' ? h('div', null, 'المسترد: ', money(p.refunded_amount, p.currency)) : null,
        h('div', null, `الطريقة: ${METHOD[p.method] || p.method} · المزود: `, h('span', { class: 'mono' }, p.provider)), p.external_reference ? h('div', null, 'المرجع الخارجي: ', h('span', { class: 'mono' }, p.external_reference)) : null,
        p.invoice_ref ? h('div', null, 'الفاتورة: ', h('span', { class: 'mono' }, p.invoice_ref)) : null, h('div', null, `تاريخ الدفع: ${p.paid_at}`), p.product_name ? h('div', null, `المنتج: ${p.product_name}`) : null,
        h('div', { class: 'small muted' }, `سجّلها ${p.recorded_by}${p.verified_by ? ` · أكدها ${p.verified_by} ${fmtDate(p.verified_at)}` : ''}`), p.notes ? h('p', { class: 'small' }, p.notes) : null),
      h('div', { class: 'card' }, h('h2', null, 'الربط والعمولة'),
        h('div', null, `العميل: ${p.customer_name}${p.company_name ? ` · ${p.company_name}` : ''}`), h('div', null, `الفرصة: ${p.opportunity_title || '—'}`),
        p.lead_id ? h('div', null, 'العميل المحتمل: ', h('a', { href: `#/leads/${p.lead_id}` }, 'فتح')) : null,
        p.referral_id ? h('div', null, `الإحالة: R-${String(p.referral_id).padStart(5, '0')} · `, badge(p.referral_status), ' · ', h('a', { href: `#/affiliates/${p.affiliate_id}` }, p.affiliate_name)) : h('div', { class: 'muted' }, 'لا توجد إحالة مسوّق على هذه الصفقة.'),
        p.commission ? h('div', null, 'العمولة: ', comRef(p.commission), ' · ', p.commission.amount == null ? 'تحتاج قاعدة' : money(p.commission.amount, p.currency), ' · ', badge(p.commission.status),
          p.commission.status_reason ? h('div', { class: 'small muted' }, p.commission.status_reason) : null) : null)));
    if (p.refunds.length) main.append(h('h2', null, 'الاستردادات'), h('table', null, h('tbody', null, p.refunds.map(r => h('tr', null, h('td', { class: 'small' }, fmtDate(r.created_at)), h('td', null, r.kind === 'reversal' ? 'عكس' : 'استرداد'),
      h('td', null, money(r.amount, p.currency)), h('td', { class: 'small' }, 'من الصافي: ', money(r.eligible_net_amount, p.currency)), h('td', { class: 'small' }, r.reason), h('td', { class: 'mono small' }, r.recorded_by))))));
    main.append(h('h2', null, 'سجل الدفعة'), h('table', null, h('tbody', null, p.history.map(x => h('tr', null, h('td', { class: 'small' }, fmtDate(x.at)), h('td', null, PAY_ACT[x.action] || x.action),
      h('td', null, x.to_status ? badge(x.to_status) : ''), h('td', { class: 'small mono' }, JSON.stringify(x.detail)), h('td', { class: 'mono small' }, x.actor_label))))));
  }
  function commissionsTable(items, { pick, actions, enhance = false } = {}) {
    const tbl = h('table', null, h('thead', null, h('tr', null, [pick ? '' : null, 'العمولة', 'المسوق', 'الدفعة', 'الأساس', 'العمولة', 'الحالة', 'موعد الاستحقاق', '', actions ? 'التحكم بالصرف' : null].filter(x => x !== null).map(t => h('th', null, t)))),
      h('tbody', null, items.length ? items.map(c => h('tr', null, pick ? h('td', null, pick(c)) : null, h('td', null, comRef(c)), h('td', null, h('a', { href: `#/affiliates/${c.affiliate_id}` }, c.affiliate_name)),
        h('td', null, c.payment_id ? h('a', { class: 'mono', href: `#/payments/${c.payment_id}` }, c.payment_ref) : h('span', { class: 'mono' }, c.payment_ref || '—')), h('td', { 'data-sort-value': c.base_amount }, money(c.base_amount, c.currency)), h('td', { 'data-sort-value': c.amount == null ? '' : c.amount }, c.amount == null ? h('span', { class: 'muted' }, 'تحتاج قاعدة') : money(c.amount, c.currency)),
        h('td', null, badge(c.status), c.status_reason ? h('div', { class: 'small muted' }, c.status_reason) : null), h('td', { class: 'small', 'data-sort-value': c.paid_date || c.hold_until || '' }, c.paid_date ? `صُرفت ${c.paid_date}` : (c.hold_until || '—')),
        h('td', { class: 'small' }, c.rule ? c.rule.name : ''), actions ? h('td', null, holdBtn(c)) : null)) : h('tr', null, h('td', { colspan: 9, class: 'muted' }, 'لا توجد عمولات.'))));
    return enhance ? sortableTable(tbl, { filter: true, label: 'العمولات' }) : tbl;
  }
  async function viewCommissions() {
    dirtyCheck = null;
    if (ctGate('affiliate')) return;
    const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    const list = await api('GET', '/api/app/finance/commissions?' + qs);
    const main = shell('العمولات', null, null);
    const comSum = (sts) => list.items.filter(c => sts.includes(c.status)).reduce((a, c) => a + finNum(c.amount), 0);
    const comCur = (list.items[0] || {}).currency || 'SAR';
    main.appendChild(finHero('coins', 'عمولات على المحصّل فعليًا فقط',
      'اعتماد، فترة انتظار، استحقاق صرف، إيقاف مؤقت أو عكس، وكل حركة في سجل مالي لا يُعدّل.',
      [['مستحقة الصرف', money(comSum(['payable']), comCur)], ['مدفوعة', money(comSum(['paid']), comCur)]]));
    main.appendChild(h('div', { class: 'kpi-grid fin-kpis' },
      kpi({ ic: 'alert-triangle', title: 'تحتاج مراجعة أو اعتمادًا', value: money(comSum(['under_review', 'pending']), comCur),
        href: '#/commissions?status=pending', tone: comSum(['under_review', 'pending']) ? 'warn' : '' }),
      kpi({ ic: 'clock', title: 'معتمدة في فترة الانتظار', value: money(comSum(['approved']), comCur) }),
      kpi({ ic: 'cash', title: 'مستحقة الصرف', value: money(comSum(['payable']), comCur), href: '#/payouts' }),
      kpi({ ic: 'circle-check', title: 'مدفوعة', value: money(comSum(['paid']), comCur),
        rows: [['معكوسة', money(comSum(['reversed']), comCur)]] })));
    main.appendChild(finStack('توزيع العمولات المعروضة', [['مراجعة/اعتماد', comSum(['under_review', 'pending'])],
      ['انتظار', comSum(['approved'])], ['مستحقة', comSum(['payable'])], ['مدفوعة', comSum(['paid'])],
      ['معكوسة', comSum(['reversed'])]]));
    main.appendChild(h('div', { class: 'row' }, [['', 'الكل'], ['under_review', 'تحتاج مراجعة'], ['pending', 'بانتظار الاعتماد'], ['approved', 'معتمدة (فترة الانتظار)'], ['payable', 'مستحقة الصرف'], ['paid', 'مدفوعة'], ['reversed', 'معكوسة']]
      .map(([v, l]) => h('a', { class: 'btn sm' + ((qs.get('status') || '') === v ? ' primary' : ''), href: '#/commissions' + (v ? '?status=' + v : '') }, l))));
    main.appendChild(h('p', { class: 'small muted' }, 'تُنشأ العمولة تلقائيا عند تأكيد دفعة مرتبطة بإحالة ناجحة، على الصافي المدفوع فعليا وحسب قاعدة معتمدة. الأرصدة تُحسب من السجل المالي ولا تُعدّل مباشرة.'));
    main.appendChild(commissionsTable(list.items, { actions: true, enhance: true }));
  }
  async function viewCommission(id) {
    dirtyCheck = null;
    if (ctGate('affiliate')) return;
    const c = await api('GET', `/api/app/finance/commissions/${id}`);
    const out = h('div'); const acts = [];
    const withReason = (title, path, extra = [], body = () => ({})) => { const reason = h('textarea', { required: true });
      dialog(title, [...extra, h('label', { class: 'f' }, h('span', null, 'السبب'), reason)], async () => { const x = await api('POST', path, { ...body(), reason: reason.value }); toast('تم'); route(); return x; }); };
    if (can('commissions.approve')) {
      if (c.amount == null && c.status === 'under_review') acts.push(h('button', { class: 'btn primary', type: 'button', onclick: () => act(async () => { const x = await api('POST', `/api/app/finance/commissions/${c.id}/recalculate`); route(); return x; }, 'أعيد الاحتساب', out) }, 'إعادة الاحتساب بالقواعد الحالية'));
      if (c.amount != null && ['pending', 'under_review'].includes(c.status)) acts.push(h('button', { class: 'btn primary', type: 'button', onclick: () => act(async () => { const x = await api('POST', `/api/app/finance/commissions/${c.id}/approve`, {}); route(); return x; }, 'اعتُمدت العمولة', out) }, 'اعتماد'));
      if (c.amount != null && c.status !== 'reversed') { const d = h('input', { dir: 'ltr', placeholder: '-25.00 أو 10' });
        acts.push(h('button', { class: 'btn', type: 'button', onclick: () => withReason('تعديل العمولة', `/api/app/finance/commissions/${c.id}/adjust`, [h('label', { class: 'f' }, h('span', null, 'مقدار التعديل (+/-)'), d)], () => ({ delta: d.value })) }, 'تعديل')); }
      if (!['reversed', 'paid'].includes(c.status)) acts.push(h('button', { class: 'btn danger', type: 'button', onclick: () => withReason('عكس العمولة', `/api/app/finance/commissions/${c.id}/reverse`) }, 'عكس'));
      const hb = holdBtn(c); if (hb) acts.push(hb);
    }
    const main = shell(`العمولة ${c.ref}`, null, acts);
    main.appendChild(out);
    main.appendChild(h('div', { class: 'grid2' },
      h('div', { class: 'card' }, h('h2', null, 'العمولة'), h('div', null, 'الحالة: ', badge(c.status), isHeld(c) ? [' ', h('span', { class: 'badge on_hold' }, 'موقوفة مؤقتًا عن الصرف')] : null), (c.hold_reason || (c.payout_hold && c.payout_hold.reason)) ? h('div', { class: 'small muted' }, `سبب الإيقاف: ${c.hold_reason || c.payout_hold.reason}`) : null, c.status_reason ? h('div', { class: 'small muted' }, c.status_reason) : null,
        h('div', null, 'المبلغ: ', c.amount == null ? 'تحتاج قاعدة عمولة' : money(c.amount, c.currency)), h('div', null, 'الأساس (الصافي المدفوع): ', money(c.base_amount, c.currency)),
        h('div', null, `المسوق: `, h('a', { href: `#/affiliates/${c.affiliate_id}` }, c.affiliate_name), ` · الإحالة ${c.referral_ref}`),
        h('div', null, 'الدفعة: ', c.payment_id ? h('a', { class: 'mono', href: `#/payments/${c.payment_id}` }, c.payment_ref) : h('span', { class: 'mono' }, c.payment_ref || '—'), ` (${c.payment_date})`),
        h('div', null, `نهاية فترة الانتظار: ${c.hold_until || '—'}`), c.approved_by ? h('div', { class: 'small muted' }, `اعتمدها ${c.approved_by} ${fmtDate(c.approved_at)}`) : null,
        c.payout_ref ? h('div', null, `صُرفت في ${c.paid_date} (${c.payout_ref})`)
          : c.legacy_paid_no_reference ? h('div', { class: 'small muted' }, 'مدفوعة قبل نظام الصرف الحالي — لا مرجع صرف مسجل لها.') : null),
      h('div', { class: 'card' }, h('h2', null, 'القاعدة المطبّقة (نسخة مجمّدة)'), c.rule_snapshot ? [h('div', null, c.rule_snapshot.name),
        h('div', null, c.rule_snapshot.kind === 'percentage' ? `${Number(c.rule_snapshot.rate)}% من الصافي` : ['مبلغ ثابت ', money(c.rule_snapshot.fixed_amount, c.rule_snapshot.currency)]),
        h('div', { class: 'small muted' }, `تُطبّق على: ${c.rule_snapshot.applies_to === 'first_payment' ? 'أول دفعة فقط' : 'كل الدفعات'} · حد أدنى ${c.rule_snapshot.min_payment} · انتظار ${c.rule_snapshot.holding_days} يوما`)]
        : h('p', { class: 'muted' }, 'لا توجد قاعدة معتمدة تنطبق على هذه الدفعة. أنشئ قاعدة وفعّلها، ثم أعد الاحتساب.'))));
    main.append(h('h2', null, 'السجل المالي'), h('table', null, h('thead', null, h('tr', null, ['التاريخ', 'الحركة', 'معلّق', 'معتمد', 'مستحق', 'مدفوع', 'معكوس', 'السبب', 'بواسطة'].map(t => h('th', null, t)))),
      h('tbody', null, c.ledger.map(l => h('tr', null, h('td', { class: 'small' }, fmtDate(l.at)), h('td', null, LEDGER_AR[l.entry_type] || l.entry_type), ...['pending_delta', 'approved_delta', 'payable_delta', 'paid_delta', 'reversed_delta'].map(k => h('td', { class: 'mono small' }, l[k] === '0.00' ? '' : l[k])),
        h('td', { class: 'small' }, l.reason || ''), h('td', { class: 'mono small' }, l.actor_label))))));
  }
  async function viewRules() {
    dirtyCheck = null;
    if (!settingsFrameKey && ctGate('affiliate')) return;
    const [list, ctx] = await Promise.all([
      api('GET', '/api/app/finance/commission-rules'),
      api('GET', '/api/app/finance/commission-rules/context').catch(() => ({}))]);
    const affs = { items: ctx.affiliates || [] };
    const prods = { items: ctx.products || [] };
    const groups = { items: ctx.groups || [] };
    const pages = { items: ctx.campaigns || [] };
    const ruleDialog = (r) => {
      const v = r || {};
      const kind = h('select', null, h('option', { value: 'percentage' }, 'نسبة من الصافي المدفوع'), h('option', { value: 'fixed' }, 'مبلغ ثابت')); kind.value = v.kind || 'percentage';
      const sel = (items, val, lab) => { const s = h('select', null, h('option', { value: '' }, '— الكل —'), items.map(x => h('option', { value: x.id }, lab(x)))); s.value = val ? String(val) : ''; return s; };
      const f = { name: h('input', { required: true, value: v.name || '' }), rate: h('input', { dir: 'ltr', inputmode: 'decimal', value: v.rate ? String(Number(v.rate)) : '' }), fixed: h('input', { dir: 'ltr', inputmode: 'decimal', value: v.fixed_amount || '' }),
        currency: h('input', { dir: 'ltr', value: v.currency || 'SAR', maxlength: 3 }), aff: sel(affs.items, v.profile_id, a => `${a.display_name} (${a.code || '—'})`), grp: sel(groups.items, v.group_id, g => g.name),
        page: sel(pages.items || [], v.campaign_id, p => p.name || p.slug), prod: sel(prods.items, v.product_id, p => p.name_ar || p.slug),
        applies: h('select', null, h('option', { value: 'all_payments' }, 'كل الدفعات المؤكدة (أقساط)'), h('option', { value: 'first_payment' }, 'أول دفعة مؤهلة فقط')),
        min: h('input', { dir: 'ltr', inputmode: 'decimal', value: v.min_payment || '0' }), hold: h('input', { type: 'number', min: 0, max: 365, value: v.holding_days == null ? 30 : v.holding_days }),
        approval: h('select', null, h('option', { value: 'manual' }, 'اعتماد يدوي'), h('option', { value: 'auto_after_hold' }, 'اعتماد تلقائي بعد فترة الانتظار')),
        from: h('input', { type: 'date', value: v.effective_from ? String(v.effective_from).slice(0, 10) : new Date().toISOString().slice(0, 10) }), until: h('input', { type: 'date', value: v.effective_until ? String(v.effective_until).slice(0, 10) : '' }),
        note: h('input', { value: v.public_note || '', placeholder: 'ما يراه المسوق في مكتبة التسويق (اختياري)' }) };
      f.applies.value = v.applies_to || 'all_payments'; f.approval.value = v.approval || 'manual';
      const rateRow = h('label', { class: 'f' }, h('span', null, 'النسبة %'), f.rate); const fixedRow = h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', null, 'المبلغ الثابت'), f.fixed), h('label', { class: 'f' }, h('span', null, 'العملة'), f.currency));
      const sync = () => { rateRow.hidden = kind.value !== 'percentage'; fixedRow.hidden = kind.value !== 'fixed'; }; kind.addEventListener('change', sync); sync();
      const active = v.status === 'active';
      dialog(r ? `قاعدة: ${v.name}` : 'قاعدة عمولة جديدة', [
        active ? h('p', { class: 'notice' }, 'القاعدة النشطة لا تتغير شروطها حتى تبقى العمولات السابقة صحيحة. يمكن تعديل تاريخ الانتهاء والنص الظاهر للمسوقين فقط. لشروط جديدة أنشئ قاعدة جديدة.') :
          h('p', { class: 'small muted' }, 'تُحفظ القاعدة مسودة، ولا تُطبّق إلا بعد تفعيلها. الأولوية: مسوق محدد ثم مجموعة ثم صفحة ثم منتج ثم القاعدة العامة.'),
        h('label', { class: 'f' }, h('span', null, 'الاسم'), f.name), h('label', { class: 'f' }, h('span', null, 'النوع'), kind), rateRow, fixedRow,
        h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', null, 'مسوق محدد'), f.aff), h('label', { class: 'f' }, h('span', null, 'مجموعة مسوقين'), f.grp)),
        h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', null, 'حملة محددة'), f.page), h('label', { class: 'f' }, h('span', null, 'منتج / خدمة'), f.prod)),
        h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', null, 'تُطبّق على'), f.applies), h('label', { class: 'f' }, h('span', null, 'أقل دفعة مؤهلة'), f.min)),
        h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', null, 'فترة الانتظار (أيام) قبل الاستحقاق'), f.hold), h('label', { class: 'f' }, h('span', null, 'الاعتماد'), f.approval)),
        h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', null, 'تبدأ من'), f.from), h('label', { class: 'f' }, h('span', null, 'تنتهي في (اختياري)'), f.until)),
        h('label', { class: 'f' }, h('span', null, 'نص للمسوقين'), f.note)],
      async () => {
        const body = active ? { effective_until: f.until.value || null, public_note: f.note.value } : { name: f.name.value, kind: kind.value, rate: kind.value === 'percentage' ? f.rate.value : undefined,
          fixed_amount: kind.value === 'fixed' ? f.fixed.value : undefined, currency: f.currency.value.toUpperCase(), profile_id: f.aff.value ? Number(f.aff.value) : null, group_id: f.grp.value ? Number(f.grp.value) : null,
          campaign_id: f.page.value ? Number(f.page.value) : null, product_id: f.prod.value ? Number(f.prod.value) : null, applies_to: f.applies.value, min_payment: f.min.value || '0',
          holding_days: Number(f.hold.value), approval: f.approval.value, effective_from: f.from.value, effective_until: f.until.value || null, public_note: f.note.value };
        const x = r ? await api('PATCH', `/api/app/finance/commission-rules/${r.id}`, body) : await api('POST', '/api/app/finance/commission-rules', body);
        toast('حُفظت القاعدة'); route(); return x;
      });
    };
    const main = shell('قواعد العمولة', null, can('commissions.manage') ? h('button', { class: 'btn primary', type: 'button', onclick: () => ruleDialog(null) }, icon('plus'), 'قاعدة جديدة') : null);
    main.appendChild(h('p', { class: 'small muted' }, 'لا توجد نسبة افتراضية. تُحتسب العمولة فقط بقاعدة نشطة تنطبق على المسوق والصفحة والمنتج في تاريخ الدفع، على الصافي المدفوع فعليا بعد استبعاد الضريبة والمبالغ المستردة.'));
    if (!list.items.some(r => r.status === 'active')) main.appendChild(h('p', { class: 'notice' }, 'لا توجد قاعدة عمولة نشطة: الإحالات الناجحة ستظهر بعمولة "تحتاج قاعدة" حتى تُفعّل قاعدة.'));
    main.appendChild(h('table', null, h('thead', null, h('tr', null, ['القاعدة', 'الشروط', 'النطاق', 'السريان', 'الحالة', 'عمولات', ''].map(t => h('th', null, t)))),
      h('tbody', null, list.items.length ? list.items.map(r => h('tr', null, h('td', null, r.name), h('td', { class: 'small' }, r.summary, h('div', { class: 'muted' }, `${r.applies_to === 'first_payment' ? 'أول دفعة' : 'كل الدفعات'} · انتظار ${r.holding_days} يوما · ${r.approval === 'manual' ? 'اعتماد يدوي' : 'اعتماد تلقائي'}`)),
        h('td', { class: 'small' }, [r.affiliate_name && `مسوق: ${r.affiliate_name}`, r.group_name && `مجموعة: ${r.group_name}`, r.page_slug && `صفحة: ${r.page_slug}`, r.campaign_name && `حملة: ${r.campaign_name}`, r.product_name && `منتج: ${r.product_name}`].filter(Boolean).join(' · ') || 'عامة'),
        h('td', { class: 'small' }, `${String(r.effective_from).slice(0, 10)} ← ${r.effective_until ? String(r.effective_until).slice(0, 10) : 'مفتوح'}`), h('td', null, badge(r.status)), h('td', null, r.commissions),
        h('td', null, can('commissions.manage') && r.status !== 'archived' ? h('div', { class: 'row' }, h('button', { class: 'btn sm', type: 'button', onclick: () => ruleDialog(r) }, 'تعديل'),
          r.status === 'draft' ? h('button', { class: 'btn sm primary', type: 'button', onclick: () => act(async () => { const x = await api('POST', `/api/app/finance/commission-rules/${r.id}/status`, { status: 'active' }); route(); return x; }, 'فُعّلت القاعدة') }, 'تفعيل') : null,
          h('button', { class: 'btn sm', type: 'button', onclick: () => act(async () => { const x = await api('POST', `/api/app/finance/commission-rules/${r.id}/status`, { status: 'archived' }); route(); return x; }, 'أُرشفت القاعدة') }, 'أرشفة')) : null)))
        : h('tr', null, h('td', { colspan: 7, class: 'muted' }, 'لا توجد قواعد بعد.')))));
  }
  // Commission hold/release (payout control): a held commission cannot be withdrawn or paid
  // until released. Shapes are read defensively (status or a held flag/reason).
  const isHeld = (c) => !!c && (c.status === 'on_hold' || c.status === 'held' || c.held === true || c.on_hold === true || !!c.hold_reason || !!(c.payout_hold && c.payout_hold.held));
  function holdBtn(c, after) {
    if (!can('commissions.approve') && !can('commissions.pay') && !can('commissions.manage')) return null;
    if (['paid', 'reversed'].includes(c.status)) return null;
    const held = isHeld(c);
    return h('button', { class: 'btn sm' + (held ? ' primary' : ''), type: 'button', onclick: () => {
      const reason = h('textarea', { required: !held, placeholder: held ? 'سبب الإفراج (اختياري)' : 'سبب الإيقاف المؤقت، يظهر في سجل العمولة' });
      dialog(held ? `إفراج عن العمولة ${c.ref || ''}` : `إيقاف العمولة ${c.ref || ''} مؤقتًا`, [
        h('p', { class: 'small muted' }, held
          ? 'تعود العمولة إلى حالتها السابقة وتصبح قابلة للسحب والصرف من جديد.'
          : 'العمولة الموقوفة لا تدخل طلبات السحب ولا تُصرف حتى تفرج عنها. لا يتغير مبلغها ولا حالتها المالية.'),
        (c.hold_reason || (c.payout_hold && c.payout_hold.reason)) ? h('p', { class: 'notice' }, `سبب الإيقاف الحالي: ${c.hold_reason || c.payout_hold.reason}`) : null,
        h('label', { class: 'f' }, h('span', null, 'السبب'), reason),
      ], async () => {
        const x = await api('POST', `/api/app/finance/commissions/${c.id}/${held ? 'release' : 'hold'}`, { reason: reason.value || undefined });
        toast(held ? 'أُفرج عن العمولة' : 'أُوقفت العمولة مؤقتًا');
        if (after) after(); else route();
        return x;
      }, held ? 'إفراج' : 'إيقاف مؤقت');
    } }, icon(held ? 'circle-check' : 'clock'), held ? 'إفراج' : 'إيقاف مؤقت');
  }
  // الصرف والسحب: affiliate statements (revenue + commission states per marketer),
  // withdrawal requests with approve/reject/pay control, direct manual payout, payout history.
  // New endpoints are read defensively: any of them may be absent, the rest still renders.
  async function viewPayouts() {
    dirtyCheck = null;
    if (ctGate('affiliate')) return;
    const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    const [wdRes, stRes, list, payable] = await Promise.all([
      api('GET', '/api/app/finance/withdrawals' + (qs.get('status') ? '?status=' + encodeURIComponent(qs.get('status')) : '')).catch(e => ({ __err: e, items: [] })),
      api('GET', '/api/app/finance/affiliate-statements').catch(() => null),
      api('GET', '/api/app/finance/payouts').catch(() => ({ items: [] })),
      api('GET', '/api/app/finance/commissions?status=payable').catch(() => ({ items: [] })),
    ]);
    const main = shell('الصرف والسحب', null, can('commissions.approve') ? h('button', { class: 'btn primary', type: 'button', onclick: () => withdrawalCreateDialog() }, icon('plus'), 'طلب سحب لمسوق') : null);
    const pick = (o, keys) => { if (!o) return undefined; for (const k of keys) if (o[k] != null) return o[k]; return undefined; };
    const n = (v) => { const x = parseFloat(v); return isNaN(x) ? 0 : x; };
    const WD = { pending: 'بانتظار المراجعة', requested: 'بانتظار المراجعة', approved: 'معتمد، بانتظار التحويل',
      processing: 'قيد التحويل', paid: 'تم التحويل', rejected: 'مرفوض', cancelled: 'ملغي', canceled: 'ملغي' };
    const wdItems = (wdRes && (wdRes.items || wdRes.withdrawals || wdRes.requests)) || [];
    const stItems = (stRes && (stRes.marketers || stRes.items)) || [];
    const stTotals = (stRes && (stRes.totals || stRes.summary || stRes.total)) || {};
    const sumOf = (keys) => {
      const t = pick(stTotals, keys);
      if (t != null) return n(t);
      return stItems.reduce((a, s) => a + n(pick(s, keys)), 0);
    };
    const currency = pick(stTotals, ['currency']) || (stItems[0] && stItems[0].currency) || 'SAR';
    const comAmt = (s, k) => n(s.commissions && s.commissions[k] && s.commissions[k].amount);
    const revenue = stItems.reduce((a, s) => a + n(s.revenue_net), 0);
    const earned = stItems.reduce((a, s) => a + n(s.earned), 0);
    const payableSum = stItems.reduce((a, s) => a + comAmt(s, 'payable'), 0) ||
      (payable.items || []).reduce((a, c) => a + n(c.amount), 0);
    const paidSum = stItems.reduce((a, s) => a + comAmt(s, 'paid'), 0) ||
      (list.items || []).reduce((a, p) => a + n(p.amount), 0);
    const pendingCom = stItems.reduce((a, s) => a + comAmt(s, 'pending') + comAmt(s, 'under_review'), 0);
    const pendingWd = wdItems.filter(w => ['pending', 'requested'].includes(w.status));
    const pendingWdSum = pendingWd.reduce((a, w) => a + n(pick(w, ['amount', 'total', 'total_amount'])), 0);
    main.appendChild(finHero('wallet', 'الصرف والسحب بلا صرف مزدوج',
      'كشوف المسوقين وطلبات السحب والتحويلات: راجع واعتمد، حوّل من البنك، وسجّل المرجع. لا تحويلات آلية.',
      [['طلبات بانتظار المراجعة', num(pendingWd.length)], ['مستحق الصرف', money(payableSum, currency)]]));
    main.appendChild(h('div', { class: 'kpi-grid wd-kpis' },
      kpi({ ic: 'trending-up', title: 'إيرادات منسوبة للمسوقين', value: money(revenue, currency),
        foot: 'من دفعات مؤكدة مرتبطة بإحالات', rows: [['مسوقون في الكشف', num(stItems.length)]] }),
      kpi({ ic: 'coins', title: 'عمولات مستحقة الصرف', value: money(payableSum, currency), href: '#/commissions?status=payable',
        rows: [['إجمالي العمولات المحتسبة', money(earned, currency)],
          ['بانتظار الاعتماد', money(pendingCom, currency), 'warn']] }),
      kpi({ ic: 'cash', title: 'مدفوعة للمسوقين', value: money(paidSum, currency),
        rows: [['عمليات صرف مسجلة', num((list.items || []).length)]] }),
      kpi({ ic: 'clock', title: 'طلبات سحب بانتظار المراجعة', value: num(pendingWd.length),
        rows: [['قيمتها', money(pendingWdSum, currency), pendingWd.length ? 'warn' : ''],
          ['كل الطلبات', num(wdItems.length)]] })));

    // ---- withdrawal requests ----
    const wdSlot = h('div');
    let wdFilter = qs.get('status') || '';
    const canReview = can('commissions.approve') || can('commissions.pay') || can('commissions.manage');
    const canPay = can('commissions.pay') || can('commissions.manage');
    const wdDialog = (w, kind) => {
      const amount = pick(w, ['amount', 'total', 'total_amount']);
      const ref = h('input', { dir: 'ltr', required: kind === 'pay', placeholder: 'رقم التحويل البنكي' });
      const date = h('input', { type: 'date', value: new Date().toISOString().slice(0, 10) });
      const reason = h('textarea', { required: kind === 'reject',
        placeholder: kind === 'reject' ? 'سبب الرفض، يصل إلى المسوق' : 'ملاحظة (اختياري)' });
      const titles = { approve: 'اعتماد طلب السحب', reject: 'رفض طلب السحب', pay: 'تسجيل تحويل طلب السحب' };
      dialog(titles[kind], [
        h('p', null, `${pick(w, ['affiliate_name', 'display_name', 'name']) || 'مسوق'} · `, money(amount, w.currency || currency),
          w.commission_ids || w.commissions ? ` · ${(w.commission_ids || w.commissions).length} عمولة` : ''),
        kind === 'pay' ? h('p', { class: 'small muted' }, 'حوّل المبلغ من البنك أولًا إلى حساب المسوق المسجل، ثم سجّل المرجع هنا. تُعلَّم عمولات الطلب مدفوعة.') : null,
        kind === 'reject' ? h('p', { class: 'small muted' }, 'تعود عمولات الطلب إلى رصيد المسوق المتاح، ويمكنه طلب سحبها لاحقًا.') : null,
        kind === 'pay' ? h('label', { class: 'f' }, h('span', null, 'مرجع التحويل البنكي'), ref) : null,
        kind === 'pay' ? h('label', { class: 'f' }, h('span', null, 'تاريخ التحويل'), date) : null,
        h('label', { class: 'f' }, h('span', null, kind === 'reject' ? 'سبب الرفض' : 'السبب / ملاحظة'), reason),
      ], async () => {
        const body = kind === 'pay'
          ? { reference: ref.value, paid_at: date.value, reason: reason.value || undefined }
          : { reason: reason.value || undefined };
        const x = await api('POST', `/api/app/finance/withdrawals/${w.id}/${kind}`, body);
        toast(kind === 'approve' ? 'اعتُمد طلب السحب' : kind === 'reject' ? 'رُفض طلب السحب' : 'سُجّل التحويل');
        route();
        return x;
      }, kind === 'approve' ? 'اعتماد' : kind === 'reject' ? 'رفض الطلب' : 'تسجيل التحويل');
    };
    const drawWithdrawals = (items, err) => {
      clear(wdSlot);
      if (err) {
        wdSlot.appendChild(h('p', { class: 'notice' }, `طلبات السحب غير متاحة حاليًا (${err.message}). يبقى الصرف اليدوي المباشر في الأسفل متاحًا.`));
        return;
      }
      if (!items.length) {
        wdSlot.appendChild(emptyState('wallet', wdFilter ? 'لا طلبات بهذه الحالة' : 'لا طلبات سحب بعد',
          'عندما يطلب مسوق سحب عمولاته المستحقة يظهر طلبه هنا للمراجعة والاعتماد والتحويل، ويظهر أيضاً في صندوق قرارات النظرة العامة.'));
        return;
      }
      wdSlot.appendChild(sortableTable(h('table', { class: 'cards' }, h('thead', null, h('tr', null,
        ['الطلب', 'المسوق', 'المبلغ', 'عمولات', 'بيانات الصرف', 'تاريخ الطلب', 'الحالة', ''].map(t => h('th', null, t)))),
        h('tbody', null, items.map(w => {
          const pd = w.payout_details || w.payout || {};
          const ben = pick(w, ['beneficiary_name']) || pd.beneficiary_name;
          const bank = pick(w, ['bank_name']) || pd.bank_name;
          const last4 = pick(w, ['iban_last4']) || pd.iban_last4;
          const masked = pick(w, ['iban_masked']) || pd.iban_masked || (last4 ? `•••• ${last4}` : null);
          const acts = [];
          if (canReview && ['pending', 'requested'].includes(w.status)) {
            acts.push(h('button', { class: 'btn sm primary', type: 'button', onclick: () => wdDialog(w, 'approve') }, icon('circle-check'), 'اعتماد'));
            acts.push(h('button', { class: 'btn sm danger', type: 'button', onclick: () => wdDialog(w, 'reject') }, icon('x'), 'رفض'));
          }
          if (canPay && ['approved', 'processing'].includes(w.status))
            acts.push(h('button', { class: 'btn sm primary', type: 'button', onclick: () => wdDialog(w, 'pay') }, icon('cash'), 'تسجيل التحويل'));
          const reason = pick(w, ['reason', 'rejection_reason', 'status_reason']);
          const paidAt = pick(w, ['paid_at', 'paid_date']);
          const payRef = pick(w, ['payout_ref', 'payment_reference', 'reference']);
          return h('tr', null,
            h('td', { 'data-label': 'الطلب', class: 'mono' }, pick(w, ['ref', 'code']) || `#${w.id}`),
            h('td', { 'data-label': 'المسوق' }, w.affiliate_id
              ? h('a', { href: `#/affiliates/${w.affiliate_id}` }, pick(w, ['affiliate_name', 'display_name', 'name']) || `#${w.affiliate_id}`)
              : (pick(w, ['affiliate_name', 'display_name', 'name']) || '—'),
              pick(w, ['affiliate_code', 'code']) && w.affiliate_id ? h('div', { class: 'small muted mono' }, pick(w, ['affiliate_code'])) : null),
            h('td', { 'data-label': 'المبلغ' }, money(pick(w, ['amount', 'total', 'total_amount']), w.currency || currency)),
            h('td', { 'data-label': 'عمولات' }, num(pick(w, ['commissions_count', 'commission_count']) ??
              ((w.commission_ids || w.commissions || []).length || '—'))),
            h('td', { 'data-label': 'بيانات الصرف', class: 'small' }, ben || bank || masked
              ? [ben, bank, masked].filter(Boolean).join(' · ') : h('span', { class: 'muted' }, 'غير مسجلة')),
            h('td', { 'data-label': 'تاريخ الطلب', class: 'small' }, fmtDate(pick(w, ['created_at', 'requested_at', 'date']))),
            h('td', { 'data-label': 'الحالة' }, h('span', { class: 'badge ' + w.status }, WD[w.status] || w.status),
              reason ? h('div', { class: 'small muted' }, reason) : null,
              paidAt ? h('div', { class: 'small muted' }, `حُوّل ${String(paidAt).slice(0, 10)}${payRef ? ' · ' + payRef : ''}`) : null),
            h('td', null, acts.length ? h('div', { class: 'row wd-acts' }, acts) : null));
        }))), { label: 'طلبات السحب' }));
    };
    const chips = h('div', { class: 'row wd-chips' },
      [['', 'الكل'], ['pending', 'بانتظار المراجعة'], ['approved', 'معتمدة'], ['paid', 'تم تحويلها'], ['rejected', 'مرفوضة'], ['cancelled', 'ملغاة']]
        .map(([v, l]) => {
          const b = h('button', { type: 'button', class: 'btn sm' + (wdFilter === v ? ' primary' : ''), onclick: async () => {
            wdFilter = v;
            chips.querySelectorAll('.btn').forEach(x => x.classList.remove('btn-primary'));
            b.classList.add('btn-primary');
            clear(wdSlot).appendChild(h('p', { class: 'small muted' }, 'جار التحميل…'));
            const r = await api('GET', '/api/app/finance/withdrawals' + (v ? '?status=' + v : ''))
              .catch(e => ({ __err: e, items: [] }));
            drawWithdrawals((r && (r.items || r.withdrawals || r.requests)) || [], r && r.__err);
          } }, l);
          return b;
        }));
    main.append(h('div', { class: 'card raw wd-card' },
      h('div', { class: 'card-header' }, icon('wallet'), h('h3', { class: 'card-title' }, 'طلبات السحب'),
        h('span', { class: 'spacer' }), chips),
      h('div', { class: 'card-body' }, wdSlot)));
    drawWithdrawals(wdItems, wdRes && wdRes.__err);

    // ---- affiliate statements ----
    if (stItems.length) {
      const cell = (s, keys) => { const v = keys[0] === 'revenue_net' ? s.revenue_net : comAmt(s, keys[0]); return money(v, s.currency || currency); };
      main.append(h('div', { class: 'card raw wd-card' },
        h('div', { class: 'card-header' }, icon('receipt'), h('h3', { class: 'card-title' }, 'كشوف المسوقين'),
          h('span', { class: 'spacer' }), h('span', { class: 'small text-secondary' }, 'الإيرادات والعمولات بحالاتها لكل مسوق')),
        h('table', { class: 'cards' }, h('thead', null, h('tr', null,
          ['المسوق', 'إحالات ناجحة', 'إيرادات منسوبة', 'بانتظار الاعتماد', 'معتمدة', 'متاحة للسحب', 'مدفوعة', 'مرفوضة / معكوسة']
            .map(t => h('th', null, t)))),
          h('tbody', null, stItems.map(s => h('tr', null,
            h('td', { 'data-label': 'المسوق' }, pick(s, ['affiliate_id', 'id'])
              ? h('a', { href: `#/affiliates/${pick(s, ['affiliate_id', 'id'])}` }, pick(s, ['affiliate_name', 'display_name', 'name']) || '—')
              : (pick(s, ['affiliate_name', 'display_name', 'name']) || '—'),
              pick(s, ['affiliate_code', 'code']) ? h('div', { class: 'small muted mono' }, pick(s, ['affiliate_code', 'code'])) : null),
            h('td', { 'data-label': 'إحالات ناجحة' }, num(pick(s, ['successful_referrals', 'referrals_successful', 'successful']) ?? '—')),
            h('td', { 'data-label': 'إيرادات منسوبة' }, cell(s, ['revenue_net'])),
            h('td', { 'data-label': 'بانتظار الاعتماد' }, money(comAmt(s, 'pending') + comAmt(s, 'under_review'), s.currency || currency)),
            h('td', { 'data-label': 'معتمدة' }, cell(s, ['approved'])),
            h('td', { 'data-label': 'متاحة للسحب' }, h('b', null, cell(s, ['payable']))),
            h('td', { 'data-label': 'مدفوعة' }, cell(s, ['paid'])),
            h('td', { 'data-label': 'مرفوضة / معكوسة' }, cell(s, ['rejected']))))))));
    }

    // ---- direct manual payout (no withdrawal request) ----
    if (can('commissions.pay') && (payable.items || []).length) {
      const byAff = {}; payable.items.forEach(c => { (byAff[c.affiliate_id] = byAff[c.affiliate_id] || []).push(c); });
      const manual = h('details', { class: 'card wd-manual', open: !wdItems.length ? true : null },
        h('summary', null, icon('cash'), h('b', null, 'صرف يدوي مباشر'), h('span', { class: 'small muted' }, 'عمولات مستحقة لم تدخل طلب سحب')));
      for (const cs of Object.values(byAff)) {
        const picked = new Set(cs.map(c => c.id));
        const pickCb = (c) => { const cb = h('input', { type: 'checkbox', checked: true }); cb.addEventListener('change', () => { cb.checked ? picked.add(c.id) : picked.delete(c.id); }); return cb; };
        const ref = h('input', { dir: 'ltr', placeholder: 'رقم التحويل البنكي', required: true });
        const date = h('input', { type: 'date', value: new Date().toISOString().slice(0, 10) });
        const slot = h('div');
        manual.appendChild(h('div', { class: 'wd-manual-aff' }, h('h3', null, cs[0].affiliate_name),
          commissionsTable(cs, { pick: pickCb }), slot,
          h('div', { class: 'row' }, ref, date, h('button', { class: 'btn primary', type: 'button',
            onclick: () => act(async () => { const x = await api('POST', '/api/app/finance/payouts', { commission_ids: [...picked], reference: ref.value, paid_at: date.value }); route(); return x; }, 'سُجّل الصرف', slot) }, 'تسجيل الصرف'))));
      }
      main.appendChild(manual);
    }
    main.append(h('h2', null, 'عمليات الصرف المسجلة'), h('table', { class: 'cards' },
      h('thead', null, h('tr', null, ['المرجع', 'المسوق', 'المبلغ', 'التحويل', 'التاريخ', 'عمولات', 'بواسطة'].map(t => h('th', null, t)))),
      h('tbody', null, (list.items || []).length ? list.items.map(p => h('tr', null,
        h('td', { 'data-label': 'المرجع', class: 'mono' }, p.ref),
        h('td', { 'data-label': 'المسوق' }, h('a', { href: `#/affiliates/${p.affiliate_id}` }, p.affiliate_name)),
        h('td', { 'data-label': 'المبلغ' }, money(p.amount, p.currency)),
        h('td', { 'data-label': 'التحويل', class: 'mono small' }, p.reference),
        h('td', { 'data-label': 'التاريخ', class: 'small' }, p.paid_at),
        h('td', { 'data-label': 'عمولات' }, p.commissions),
        h('td', { 'data-label': 'بواسطة', class: 'mono small' }, p.recorded_by)))
        : h('tr', null, h('td', { colspan: 7, class: 'muted' }, 'لا توجد عمليات صرف بعد.')))));
    if ((list.legacy_paid || []).length) {
      main.append(h('h2', null, 'عمولات مدفوعة قبل نظام الصرف الحالي'),
        h('p', { class: 'small muted' }, 'دُفعت قبل تسجيل عمليات الصرف بمرجع بنكي، فلا مرجع صرف مسجل لها — تظهر هنا بصدق كما هي.'),
        h('table', { class: 'cards' },
          h('thead', null, h('tr', null, ['العمولة', 'المسوق', 'المبلغ', 'المرجع'].map(t => h('th', null, t)))),
          h('tbody', null, list.legacy_paid.map(c => h('tr', null,
            h('td', { 'data-label': 'العمولة', class: 'mono' }, h('a', { href: `#/commissions/${c.id}` }, c.ref)),
            h('td', { 'data-label': 'المسوق' }, h('a', { href: `#/affiliates/${c.affiliate_id}` }, c.affiliate_name)),
            h('td', { 'data-label': 'المبلغ' }, money(c.amount, c.currency)),
            h('td', { 'data-label': 'المرجع', class: 'small muted' }, 'لا مرجع صرف مسجل'))))));
    }
  }
  async function settingsPayments(main) {
    const t = await api('GET', '/api/app/finance/tap');
    const out = h('div');
    const en = h('input', { type: 'checkbox', checked: t.enabled });
    let mode = t.mode;
    const modeBox = h('div', { class: 'mode', role: 'radiogroup', 'aria-label': 'بيئة الدفع' });
    const paintMode = () => modeBox.querySelectorAll('label').forEach(l => l.classList.toggle('on', l.dataset.m === mode));
    for (const [m, l] of [['test', 'تجريبية (Test)'], ['live', 'حقيقية (Live)']]) {
      const r = h('input', { type: 'radio', name: 'tapmode', value: m, checked: m === mode, onchange: () => { mode = m; paintMode(); } });
      const lab = h('label', null, r, l); lab.dataset.m = m; modeBox.appendChild(lab);
    }
    paintMode();
    const side = (m) => {
      const pk = h('input', { type: 'text', class: 'ltr', autocomplete: 'off', value: t[m].public_key, placeholder: `pk_${m}_…` });
      const sk = secretInput(t[m].secret_key, `tap.${m}.secret_key`, `sk_${m}_…`);
      return { pk, sk, el: h('fieldset', null, h('legend', null, m === 'test' ? 'مفاتيح البيئة التجريبية' : 'مفاتيح البيئة الحقيقية', ' ', t.ready[m] ? badge('ready') : null),
        h('div', { class: 'grid2' }, fld('المفتاح العام (Public key)', pk), fld('المفتاح السري (Secret key)', sk, 'يُحفظ مشفّراً ولا يُعرض كاملاً'))) };
    };
    const T1 = side('test'); const L1 = side('live');
    main.appendChild(h('form', { class: 'card', onsubmit: async (e) => { e.preventDefault();
      if (mode === 'live' && t.mode !== 'live' && !confirm('التحويل للبيئة الحقيقية يعني أن روابط الدفع الجديدة تخصم مبالغ حقيقية، وأن الدفعات المكتملة تُؤكَّد وتُحتسب عليها العمولات. متابعة؟')) return;
      const body = { enabled: en.checked, mode, test: { public_key: T1.pk.value.trim() }, live: { public_key: L1.pk.value.trim() } };
      if (T1.sk.value.trim()) body.test.secret_key = T1.sk.value.trim(); if (L1.sk.value.trim()) body.live.secret_key = L1.sk.value.trim();
      if (await act(() => api('PUT', '/api/app/finance/tap', body), 'حُفظت إعدادات Tap', out)) route(); } },
      h('div', { class: 'row' }, h('h2', null, 'بوابة الدفع Tap'), h('span', { class: 'spacer' }), t.enabled ? badge(t.mode) : badge('archived')),
      h('p', { class: 'small muted' }, 'تُنشئ من صفحة أي دفعة معلّقة رابط دفع Tap ترسله للعميل. تأكيد الدفع يأتي من Tap مباشرة (webhook موثّق بالتوقيع)، وليس من رجوع العميل للموقع.'),
      out, h('label', { class: 'check' }, en, h('span', null, 'تفعيل الدفع الإلكتروني عبر Tap')),
      h('div', { class: 'f' }, h('span', null, 'البيئة الحالية'), modeBox, h('small', null, 'التجريبية: بطاقات اختبار بدون خصم، والدفعة لا تُؤكَّد ولا تُحتسب عليها عمولة. الحقيقية: خصم فعلي وتأكيد تلقائي.')),
      T1.el, L1.el,
      h('details', { class: 'adv' }, h('summary', null, 'من أين أحصل على المفاتيح؟'), h('ol', { class: 'steps small' },
        h('li', null, 'ادخل لوحة Tap ← goSell / Developers ← API Keys.'), h('li', null, 'انسخ المفتاحين التجريبيين (pk_test و sk_test) وابدأ بهما.'),
        h('li', null, 'بعد اعتماد حسابك من Tap، انسخ المفتاحين الحقيقيين (pk_live و sk_live) وحوّل البيئة إلى «حقيقية».'),
        h('li', null, 'رابط الإشعارات يُرسل تلقائياً مع كل عملية، ولا يحتاج إعداداً في لوحة Tap. للعلم هو:'), copyRow(t.webhook_url),
        t.return_url ? h('li', null, 'يعود العميل بعد الدفع إلى: ', h('span', { class: 'mono' }, t.return_url)) : null)),
      h('button', { class: 'btn primary', type: 'submit' }, 'حفظ'),
      t.updated_by ? h('p', { class: 'small muted' }, `آخر تعديل: ${t.updated_by} · ${fmtDate(t.updated_at)}`) : null));
    const fs = await api('GET', '/api/app/finance/settings').catch(() => null);
    if (fs) {
      const minS = h('input', { type: 'text', dir: 'ltr', inputmode: 'decimal', value: fs.min_success_payment }); const four = h('input', { type: 'checkbox', checked: !!fs.four_eyes });
      const cur = h('input', { type: 'text', dir: 'ltr', maxlength: 3, value: fs.default_currency }); const o3 = h('div');
      main.appendChild(h('form', { class: 'card', onsubmit: (e) => { e.preventDefault(); act(() => api('PUT', '/api/app/finance/settings', { min_success_payment: minS.value || '0', four_eyes: four.checked, default_currency: cur.value.toUpperCase() }), 'حُفظت', o3); } },
        h('h2', null, 'قواعد المالية'), o3,
        h('div', { class: 'grid2' }, fld('أقل صافي دفعة يجعل الإحالة ناجحة', minS, '0 = أول دفعة مؤكدة غير صفرية'), fld('العملة الافتراضية', cur, 'رمز من 3 أحرف، مثل SAR')),
        h('label', { class: 'check' }, four, h('span', null, 'مبدأ الشخصين: من يسجّل الدفعة لا يؤكدها')),
        can('settings.manage') ? h('button', { class: 'btn primary', type: 'submit' }, 'حفظ') : null));
    }
  }

  // Finance summary (tenant page; admin has none): same components as the
  // admin finance pages, fed by /api/app/finance.
  async function viewFinance() {
    dirtyCheck = null;
    if (ctGate('finance')) return;
    const d = await api('GET', '/api/app/finance');
    const ov = d.overview || {};
    const main = shell('ملخص المالية', null, [
      can('payments.record') ? h('button', { class: 'btn', type: 'button', onclick: paymentDialog }, icon('plus'), 'تسجيل دفعة') : null,
      can('payments.record') ? h('button', { class: 'btn primary', type: 'button', onclick: () => invoiceDialog() }, icon('plus'), 'إصدار فاتورة') : null,
    ]);
    main.appendChild(finHero('wallet', 'مالية منشأتك في مكان واحد',
      'فواتير وقيود ودفعات وعمولات وصرف، بنفس سير عمل لوحة الأدمن. العمولة على المحصّل المؤكد فقط، والتحويل البنكي تسجّله بمرجعه بعد تنفيذه من بنكك.',
      [['بانتظار التأكيد', num((ov.payments || {}).pending)], ['مؤكدة', num((ov.payments || {}).confirmed)]]));
    if (d.tap && !d.tap.ready) main.appendChild(h('p', { class: 'notice' },
      'الدفع الإلكتروني عبر Tap غير مهيأ بعد: روابط الدفع معطّلة حتى تضيف مفاتيحك. ',
      h('a', { href: '#/settings/payments' }, 'إعداد مفاتيح Tap')));
    main.appendChild(h('div', { class: 'kpi-grid fin-kpis' },
      kpi({ ic: 'receipt', title: 'فواتير صادرة', value: num((ov.invoices || {}).issued),
        href: '#/invoices?status=issued',
        rows: [['مدفوعة جزئيًا', num((ov.invoices || {}).partial)], ['مدفوعة', num((ov.invoices || {}).paid)]] }),
      kpi({ ic: 'clock', title: 'المتبقي للتحصيل', value: money((ov.invoices || {}).open_total || '0', 'SAR'),
        href: '#/invoices', tone: finNum((ov.invoices || {}).open_total) ? 'warn' : '' }),
      kpi({ ic: 'credit-card', title: 'دفعات بانتظار التأكيد', value: num((ov.payments || {}).pending),
        href: '#/payments?status=pending', tone: (ov.payments || {}).pending ? 'warn' : '',
        rows: [['مؤكدة', num((ov.payments || {}).confirmed)]] }),
      ov.commissions ? kpi({ ic: 'coins', title: 'عمولات مستحقة الصرف', value: num(ov.commissions.payable),
        href: '#/payouts',
        rows: [['تحتاج مراجعة', num(ov.commissions.review)], ['موقوفة مؤقتًا', num(ov.commissions.held)]] }) : null,
      ov.withdrawals ? kpi({ ic: 'cash', title: 'طلبات سحب بانتظار المراجعة', value: num(ov.withdrawals.pending),
        href: '#/payouts', tone: ov.withdrawals.pending ? 'warn' : '',
        rows: [['معتمدة بانتظار التحويل', num(ov.withdrawals.approved)]] }) : null));
    main.appendChild(h('h2', null, 'أحدث الفواتير'));
    main.appendChild(h('table', null, h('thead', null, h('tr', null,
      ['الفاتورة', 'العميل', 'الإجمالي', 'المحصّل', 'المتبقي', 'الإصدار', 'الحالة'].map(t => h('th', null, t)))),
      h('tbody', null, (d.invoices.items || []).length ? d.invoices.items.map(i => h('tr', null,
        h('td', null, h('a', { class: 'mono', href: `#/invoices/${i.id}` }, i.number || i.ref)),
        h('td', null, i.customer_name), h('td', null, money(i.total, i.currency)),
        h('td', null, money(i.collected, i.currency)), h('td', null, money(i.outstanding, i.currency)),
        h('td', { class: 'small' }, i.issued_at), h('td', null, invBadge(i.status))))
        : h('tr', null, h('td', { colspan: 7, class: 'muted' }, 'لا فواتير بعد.')))));
    main.appendChild(h('h2', null, 'أحدث الدفعات'));
    main.appendChild(paymentsTable(d.payments.items || []));
    if ((d.commissions.items || []).length) {
      main.appendChild(h('h2', null, 'أحدث العمولات'));
      main.appendChild(commissionsTable(d.commissions.items, { actions: true }));
    }
  }
  // Create a withdrawal on a marketer's behalf (admin marketer-detail
  // workflow, surfaced here): collects payout bank details first when
  // they are missing, then reserves the payable commissions. Approval
  // and recording the bank transfer stay the separate steps above.
  async function withdrawalCreateDialog() {
    const ctx = await api('GET', '/api/app/finance/commission-rules/context').catch(() => ({}));
    const affs = ctx.affiliates || [];
    const sel = h('select', null, affs.map(a => h('option', { value: a.id }, a.display_name)));
    const reason = h('textarea', { required: true, placeholder: 'سبب إنشاء الطلب نيابة عن المسوق' });
    const ben = h('input', { placeholder: 'اسم المستفيد كما في البنك' });
    const bank = h('input', { placeholder: 'اسم البنك' });
    const iban = h('input', { dir: 'ltr', placeholder: 'SA00 0000 0000 0000 0000 0000' });
    dialog('طلب سحب لمسوق', [
      h('p', { class: 'small muted' }, 'يُحجز رصيد المسوق المستحق الصرف في طلب سحب بانتظار اعتمادك، ثم تحوّل من بنكك وتسجّل المرجع. إن لم تكن بياناته البنكية مسجلة، املأها هنا أولًا.'),
      h('label', { class: 'f' }, h('span', null, 'المسوق'), sel),
      h('label', { class: 'f' }, h('span', null, 'السبب'), reason),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', null, 'المستفيد (إن لم يكن مسجلًا)'), ben),
        h('label', { class: 'f' }, h('span', null, 'البنك'), bank)),
      h('label', { class: 'f' }, h('span', null, 'الآيبان'), iban),
    ], async () => {
      if (!sel.value) throw Object.assign(new Error('اختر المسوق أولًا'), { status: 400 });
      if (ben.value || bank.value || iban.value) {
        await api('PUT', `/api/app/finance/affiliates/${sel.value}/payout-details`,
          { beneficiary_name: ben.value, bank_name: bank.value, iban: iban.value });
      }
      const x = await api('POST', `/api/app/finance/affiliates/${sel.value}/withdrawals`,
        { reason: reason.value });
      toast('أُنشئ طلب السحب بانتظار الاعتماد'); route(); return x;
    }, 'إنشاء الطلب');
  }

  // ---------- integrations & pixels (admin viewIntegrations copy) ----------
  // Same shell title + header Webhook button, signature card, 6-column
  // table (incl. أُرسل / فشل), row buttons اختبار/تعديل/السجل/حذف in
  // admin order, Arabic event checkboxes, webhookDialog with secret
  // rotation, delivery log and the 9-field pixelsCard. Tenant contracts:
  // GET /api/app/integrations {webhooks,events,pixels}; PUT
  // /api/app/integrations/webhooks {id?,name,url,active,events,
  // rotate_secret?} (secret returned once); DELETE .../webhooks/:id;
  // POST .../webhooks/:id/test; GET .../webhooks/:id/deliveries;
  // PUT /api/app/integrations/pixels. No attribution field here (that
  // lives in tracking settings, as in admin). Forms are hidden from
  // non-managers (staff sees the table, test and log only).
  const EVT_AR = { 'lead.created': 'عميل محتمل جديد', 'referral.registered': 'إحالة جديدة', 'referral.successful': 'إحالة ناجحة', 'affiliate.registered': 'تسجيل مسوق', 'affiliate.approved': 'اعتماد مسوق',
    'affiliate.reactivated': 'إعادة تفعيل مسوق', 'affiliate.suspended': 'إيقاف مسوق', 'affiliate.rejected': 'رفض مسوق', 'affiliate.closed': 'إغلاق حساب مسوق', 'payment.recorded': 'تسجيل دفعة',
    'commission.created': 'إنشاء عمولة', 'payout.recorded': 'صرف عمولة', 'landing_page.published': 'نشر صفحة هبوط', 'campaign.activated': 'تفعيل حملة', 'campaign.expired': 'انتهاء حملة',
    'order.created': 'طلب جديد', 'order.paid': 'طلب مدفوع', 'inquiry.created': 'استفسار جديد', 'booking.created': 'حجز جديد', 'booking.cancelled': 'إلغاء حجز',
    'subscription.created': 'اشتراك جديد', 'subscription.cancelled': 'إلغاء اشتراك', 'customer.created': 'عميل جديد', 'form.submitted': 'إرسال نموذج' };
  const evtKey = (e) => (typeof e === 'string' ? e : e.key || e.event_type || e.type);
  const evtLabel = (e) => (typeof e === 'object' && (e.label_ar || e.label)) || EVT_AR[evtKey(e)] || evtKey(e);
  function webhookDialog(ep, events) {
    const name = h('input', { required: true, maxlength: 120, value: ep ? ep.name : '' }); const url = h('input', { required: true, type: 'url', class: 'ltr', placeholder: 'https://…', value: ep ? ep.url : '' });
    const active = h('input', { type: 'checkbox', checked: ep ? ep.active : true }); const rotate = h('input', { type: 'checkbox' });
    const boxes = events.map(e => ({ e: evtKey(e), label: evtLabel(e), el: h('input', { type: 'checkbox', checked: ep ? (ep.events || []).includes(evtKey(e)) : false }) }));
    dialog(ep ? 'تعديل Webhook' : 'Webhook جديد', [h('label', { class: 'f' }, h('span', null, 'الاسم'), name), h('label', { class: 'f' }, h('span', null, 'رابط الاستقبال (https فقط)'), url),
      h('fieldset', null, h('legend', null, 'الأحداث'), boxes.map(b => h('label', { class: 'check' }, b.el, h('span', null, `${b.label} `, h('span', { class: 'mono small' }, b.e))))),
      h('label', { class: 'check' }, active, h('span', null, 'مفعّل')), ep ? h('label', { class: 'check' }, rotate, h('span', null, 'توليد مفتاح توقيع جديد')) : null],
    async () => { const body = { id: ep ? ep.id : undefined, name: name.value, url: url.value, active: active.checked, events: boxes.filter(b => b.el.checked).map(b => b.e), ...(rotate.checked ? { rotate_secret: true } : {}) };
      const r = await api('PUT', '/api/app/integrations/webhooks', body);
      if (r.secret) dialog('مفتاح التوقيع', [h('p', null, 'انسخ المفتاح الآن. لن يظهر مرة أخرى.'), h('div', { class: 'msg ok mono' }, r.secret), h('button', { class: 'btn sm', type: 'button', onclick: () => copy(r.secret) }, icon('copy'), 'نسخ')], async () => true, 'تم');
      route(); return r; });
  }
  async function viewIntegrations() {
    dirtyCheck = null;
    if (!settingsFrameKey && ctGate('integrations')) return;
    const list = await api('GET', '/api/app/integrations');
    const hooks = list.webhooks || list.items || [];
    const events = list.events || [];
    const mgr = can('integrations.manage');
    const main = shell('التكاملات', null, mgr ? h('button', { class: 'btn primary', type: 'button', onclick: () => webhookDialog(null, events) }, icon('plus'), 'Webhook') : null);
    const out = h('div');
    main.append(out, h('div', { class: 'card' }, h('h2', null, 'Webhooks الصادرة'),
      h('p', { class: 'small muted' }, 'ترسل اللوحة كل حدث مختار إلى رابطك (CRM، Google Sheets عبر Zapier/Make، أنظمة داخلية) بعد حفظ العملية. كل طلب موقّع: X-NX-Signature: t=…,v1=HMAC-SHA256 للنص "t.body" بمفتاحك. الرسائل تحمل المعرّفات فقط بدون بيانات تواصل العميل، ومعرّف الحدث في X-NX-Delivery لمنع التكرار. الفشل يُعاد تلقائيا.'),
      h('table', null, h('thead', null, h('tr', null, ['الاسم', 'الرابط', 'الأحداث', 'أُرسل / فشل', 'الحالة', ''].map(t => h('th', null, t)))),
        h('tbody', null, hooks.length ? hooks.map(ep => h('tr', null, h('td', null, ep.name), h('td', { class: 'mono small' }, ep.url), h('td', { class: 'small' }, (ep.events || []).map(e => EVT_AR[e] || e).join('، ')),
          h('td', null, `${ep.sent || 0} / ${ep.failed || 0}`), h('td', null, badge(ep.active ? 'active' : 'suspended')),
          h('td', { class: 'row' }, h('button', { class: 'btn sm', type: 'button', onclick: async () => { const r = await act(() => api('POST', `/api/app/integrations/webhooks/${ep.id}/test`, {}), null, out);
              if (r) toast(r.ok ? `وصل (HTTP ${r.response_code})` : `فشل: ${r.error}`, !r.ok); } }, 'اختبار'),
            mgr ? h('button', { class: 'btn sm', type: 'button', onclick: () => webhookDialog(ep, events) }, 'تعديل') : null,
            h('button', { class: 'btn sm', type: 'button', onclick: async () => { const d = await act(() => api('GET', `/api/app/integrations/webhooks/${ep.id}/deliveries`), null, out); if (!d) return;
              const rows = d.items || d.deliveries || [];
              dialog(`آخر الإرسالات: ${ep.name}`, h('table', null, h('tbody', null, rows.length ? rows.map(x => h('tr', null, h('td', { class: 'mono small' }, x.event_type), h('td', null, badge(x.status === 'sent' ? 'confirmed' : x.status === 'failed' ? 'failed' : 'pending')),
                h('td', { class: 'small' }, `${x.attempts} محاولة${x.response_code ? ` · HTTP ${x.response_code}` : ''}`), h('td', { class: 'small muted' }, x.last_error || fmtDate(x.sent_at || x.created_at)))) : h('tr', null, h('td', { class: 'muted' }, 'لا إرسالات بعد.')))), async () => true, 'إغلاق'); } }, 'السجل'),
            mgr ? h('button', { class: 'btn sm danger', type: 'button', onclick: () => { if (window.confirm('حذف هذا الـ Webhook؟')) act(async () => { const x = await api('DELETE', `/api/app/integrations/webhooks/${ep.id}`); route(); return x; }, 'حُذف', out); } }, 'حذف') : null)))
          : h('tr', null, h('td', { colspan: 6, class: 'muted' }, 'لا يوجد Webhooks.'))))));
    if (can('settings.manage')) main.appendChild(pixelsCard(list.pixels || {}));
  }
  const PIXELS = [['ga4', 'Google Analytics 4', 'G-XXXXXXXXXX'], ['gtm', 'Google Tag Manager', 'GTM-XXXXXXX'], ['meta', 'Meta Pixel', '1234567890'], ['tiktok', 'TikTok Pixel', 'CXXXXXXXXXXXX'],
    ['snapchat', 'Snap Pixel', 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx'], ['x', 'X (Twitter) Pixel', 'o1234'], ['linkedin', 'LinkedIn Insight Tag', '1234567'],
    ['google_verification', 'Google Search Console (رمز التحقق من وسم meta)', 'abc123...'], ['bing_verification', 'Bing Webmaster Tools (رمز msvalidate.01)', '32 حرفاً ورقماً']];
  function pixelsCard(px) {
    const out = h('div');
    const inputs = PIXELS.map(([k, label, ph]) => [k, h('input', { class: 'ltr', placeholder: ph, value: px[k] || '' }), label]);
    return h('div', { class: 'card' }, h('h2', null, 'التتبّع والتحقق من محركات البحث'),
      h('p', { class: 'small muted' }, 'تعمل في صفحة منشأتك وصفحات الهبوط. أدوات Google (GA4 وTag Manager) تعمل بوضع الموافقة: لا ملفات ارتباط قبل موافقة الزائر. بكسلات الإعلانات لا تُحمَّل إلا بعد موافقته. عند إرسال نموذج يُرسل حدث Lead لكل أداة مفعّلة. رموز التحقق تُضاف وسم meta في صفحتك، والصق الرمز فقط (قيمة content). اترك الحقل فارغاً لتعطيله.'),
      out, inputs.map(([, el, label]) => h('label', { class: 'f' }, h('span', null, label), el)),
      h('button', { class: 'btn primary', type: 'button', onclick: () => act(() => api('PUT', '/api/app/integrations/pixels', Object.fromEntries(inputs.map(([k, el]) => [k, el.value.trim()]))), 'حُفظت البكسلات', out) }, 'حفظ'));
  }

  // «حالة صفحتي»: admin viewHealth structure (refresh button, summary,
  // check rows, last runs, recent errors, closing line) on the tenant
  // contract GET /api/app/health {checks,summary,checked_at,last_runs,
  // recent_errors}. Platform infrastructure checks are the named
  // super-admin exclusion; these are this business's page checks.
  async function viewHealth() {
    dirtyCheck = null;
    const s = await api('GET', '/api/app/health');
    const main = shell('حالة صفحتي', null, [h('button', { type: 'button', class: 'btn', onclick: () => route() }, icon('refresh'), 'تحديث الفحص')]);
    main.classList.add('ct-page');
    const tag = { ok: ['سليم', 'ok'], warn: ['يحتاج انتباهك', 'warn'], bad: ['فيه مشكلة', 'bad'], todo: ['لم يُضبط بعد', 'warn'] };
    const checks = (s.checks || []).map(c => ({ key: c.key || '', label: c.label || c.label_ar || c.key || 'فحص',
      detail: c.detail || c.detail_ar || '', state: c.state || (c.ok ? 'ok' : 'warn'), channels: c.channels }));
    const sum = (s.summary && typeof s.summary === 'object') ? s.summary : {};
    const bad = sum.bad != null ? sum.bad : sum.problems != null ? sum.problems
      : checks.filter(c => c.state === 'bad').length;
    const warn = sum.warn != null ? sum.warn : sum.attention != null ? sum.attention
      : checks.filter(c => ['warn', 'todo'].includes(c.state)).length;
    const overall = sum.overall || s.overall || (bad ? 'bad' : warn ? 'warn' : 'ok');
    main.appendChild(h('section', { class: 'card ct-switch' + (overall === 'ok' ? ' on' : '') },
      h('div', { class: 'ai-sum' }, h('span', { class: 'ai-sum-i ' + (overall === 'ok' ? 'ok' : 'warn') }, icon(overall === 'ok' ? 'circle-check' : 'alert-triangle')),
        h('div', null, h('h2', null, bad ? `مشكلات تحتاج إصلاحاً: ${num(bad)}` : warn ? `عناصر تحتاج انتباهك: ${num(warn)}` : 'كل شيء سليم'),
          h('p', { class: 'small muted' }, (typeof s.summary === 'string' && s.summary) || sum.text || 'فحص صفحة منشأتك: النشر والدومين والدفع والكتالوج والاشتراك.', s.checked_at ? [' آخر فحص: ', ctWhen(s.checked_at), '.'] : null)))));
    const icons = { page: 'world', domain: 'world', payments: 'credit-card', tap: 'credit-card', catalogue: 'package', catalog: 'package',
      subscription: 'award', billing: 'receipt', blog: 'book', buffer: 'device-mobile', storage: 'cloud-upload', media: 'photo', mcp: 'sparkles', email: 'mail' };
    main.appendChild(h('section', { class: 'card' }, h('h2', null, 'الفحوصات'),
      h('div', { class: 'ct-list' }, checks.map(c => h('div', { class: 'ct-row ai-row' },
        h('span', { class: 'ai-ic' }, icon(icons[c.key] || 'info-circle')),
        h('div', { class: 'ct-row-m' }, h('b', null, c.label), h('span', { class: 'small muted' }, c.detail),
          c.channels && c.channels.length
            ? h('span', null, c.channels.map(ch => h('span', { class: 'ai-ch' }, ctChan(ch.service), ch.disconnected ? h('span', { class: 'ct-err' }, ' مفصولة') : null))) : null),
        ctTag(tag, c.state))))));
    const STREAM_AR = { blog: 'المدونة', blog_social: 'مشاركة المقالات', social: 'السوشال ميديا' };
    const runs = (s.last_runs || s.streams || []).map(x => x.stream && !x.label
      ? { ...x, label: STREAM_AR[x.stream] || x.stream,
          last_run: { status: x.status, finished_at: x.at, error: x.error } } : x);
    const runLine = (label, r) => r ? [label, ctTag(CT_RUN, r.status), ' ', ctWhen(r.finished_at || r.created_at), r.error ? h('span', { class: 'small ct-err' }, ` ${r.error}`) : null] : `${label} لا توجد بعد.`;
    main.appendChild(h('section', { class: 'card' }, h('h2', null, 'آخر تشغيلة في كل قسم'),
      runs.length ? h('div', { class: 'ct-list' }, runs.map(x => h('div', { class: 'ct-row' },
        h('div', { class: 'ct-row-m' }, h('b', null, x.label || x.key),
          h('span', { class: 'small muted' }, runLine('آخر تشغيلة: ', x.last_run || x)),
          h('span', { class: 'small muted' }, x.last_done
            ? ['آخر تشغيلة مكتملة: ', ctWhen(x.last_done.finished_at || x.last_done.created_at)]
            : 'لا توجد تشغيلة مكتملة بعد.')),
        x.enabled != null ? h('span', { class: 'ct-tag ' + (x.enabled ? 'ok' : '') }, x.enabled ? 'يعمل' : 'متوقف') : null)))
        : h('p', { class: 'small muted' }, 'لا توجد تشغيلات بعد.')));
    const errors = s.recent_errors || s.errors || [];
    main.appendChild(h('section', { class: 'card' }, h('h2', null, 'آخر الأخطاء'),
      errors.length ? h('div', { class: 'ct-list' }, errors.map(e => h('div', { class: 'ct-row' },
        h('div', { class: 'ct-row-m' }, h('b', null, e.title || e.label || e.label_ar),
          h('span', { class: 'small muted' }, e.label || e.label_ar, e.channel ? [' · ', ctChan(e.channel)] : null, ' · ', ctWhen(e.at || e.created_at)),
          h('span', { class: 'small ct-err' }, e.error)))))
        : h('p', { class: 'small muted' }, 'لا توجد أخطاء مسجلة في التشغيلات أو المنشورات.')));
    main.appendChild(h('p', { class: 'small muted' },
      'تُفحص هذه العناصر عند فتح هذه الصفحة، ويصلك إشعار عن كل مشكلة مستمرة. تنبيهات الإشعارات تُعدل من الإعدادات ثم الإشعارات.'));
  }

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
      m.direction === 'out' ? deliveryChips(m) : null,
      m.key ? h('a', { class: 'small', href: `#/emails/${m.key}` }, 'تتبع الرسالة') : null));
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
      const designMgr = ['owner', 'admin'].includes((S.me && S.me.user && S.me.user.role) || '');
      if (!designMgr) {
        main.appendChild(h('div', { class: 'alert info' },
          'أنت عضو بصلاحية فريق العمل: تقدر تشوف التصميم الحالي، لكن الحفظ والنشر والتراجع ومفتاح الذكاء ومحادثة التصميم للمالك والمديرين.'));
        actionRow.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      }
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
  // ---------- AI & connections (admin viewAi / aiMcp copy) ----------
  // Tabs الحالة / اتصالات MCP / المدونة والسوشال ميديا in admin order.
  // Named super-admin exclusions: the storage and Claude API status rows
  // and their tabs (platform infrastructure / platform key). Tenant
  // contracts: status GET /api/app/content/status; tokens GET
  // /api/app/mcp, POST /api/app/mcp/tokens, POST .../tokens/:id (edit),
  // POST .../tokens/:id/test, DELETE .../tokens/:id (revoke); worker
  // GET/PUT /api/app/content/connections {worker}; catalog GET
  // /api/app/mcp/catalog; latest actions GET /api/app/mcp/actions.
  // Staff sees the explanation + latest actions only.
  const AI_TASK = 'You are a content worker of this NX Orbit business. Once, and whenever your schedule changes, register your pass with register_executor_pass on the NX Orbit connector: method scheduled with your pass_times, or standby with your standby_times (HH:MM, Asia/Riyadh).\nAt every pass FIRST call get_executor_status on the NX Orbit connector, before anything else. If command.order is stop, disable your own scheduled pass task immediately and do not pass again until a START order; a separate cheap standby check twice a day may stay only so START can reach you. If command.order is start, re-enable or resume your usual pass schedule stored in the registry. If mode is standby, stop immediately, do no work and read no instructions; check again only at your standby times.\nOnly in mode active call claim_content_run. If this session started with a routine-fire-payload block holding "NX content run <id>", pass that number as run_id. If claimed is false, stop. Otherwise follow the returned steps exactly, using the instructions the panel gives you.\nAfter complete_content_run, call claim_content_run again, and stop when claimed is false.\nThe panel checks, schedules and publishes; never publish through another connector. Write to the owner in Arabic.';
  const MCP_PRESET_AR = { full: 'كاملة (كل صلاحيات MCP agent)', content: 'المحتوى والمدونة والسوشال', landing: 'صفحات الهبوط والتسويق', read_only: 'قراءة فقط', custom: 'مخصصة' };
  const MCP_SCOPE_AR = { 'content.read': 'يقرأ المحتوى', 'content.write': 'يكتب المحتوى', 'content.approve': 'يعتمد المحتوى', 'knowledge.read': 'يقرأ المعرفة', 'knowledge.write': 'يعدّل المعرفة', 'media.write': 'يرفع الصور والمقاطع', 'landing.read': 'يقرأ صفحات الهبوط', 'landing.write': 'يعدّل صفحات الهبوط', 'landing.publish': 'ينشر صفحات الهبوط', 'analytics.read': 'يقرأ الإحصائيات', 'hub.manage': 'يدير اللوحة', 'campaigns.read': 'يقرأ الحملات', 'campaigns.write': 'يعدّل الحملات', 'tracking.read': 'يقرأ التتبع', 'tracking.write': 'يعدّل التتبع', 'forms.read': 'يقرأ النماذج والطلبات', 'forms.write': 'يعدّل النماذج', 'site.read': 'يقرأ صفحات الموقع', 'site.write': 'يعدّل صفحات الموقع', 'pricing.read': 'يقرأ الأسعار', 'pricing.write': 'يعدّل الأسعار والخدمات', 'finance.read': 'يقرأ المالية', 'finance.write': 'يعدّل المالية والدفع', 'settings.manage': 'يعدّل الإعدادات', 'users.manage': 'يدير المستخدمين والمفاتيح', read: 'يقرأ لوحتك', 'design.write': 'يصمم صفحتك' };
  const MCP_DANGER_SCOPES = ['finance.write', 'users.manage', 'settings.manage'];
  const MCP_PRESET_DESC = { full: 'كل ما يقدر عليه مساعد MCP: الطلبات والخدمات والمحتوى والإعدادات غير السرية. المالية قراءة فقط.', content: 'يقرأ ويكتب المحتوى والمدونة ويرفع الصور والمقاطع، بدون نشر صفحات هبوط أو تعديل أسعار.', landing: 'صفحات الهبوط والحملات والأسعار والنماذج، بدون إدارة مستخدمين أو مفاتيح.', read_only: 'يقرأ فقط ولا يغيّر شيئاً.' };
  const scopeChips = (t) => {
    if (!t.scopes || !t.scopes.length) return h('div', { class: 'perm-chips' }, h('span', { class: 'perm-chip danger' }, 'صلاحيات كاملة'), h('span', { class: 'perm-chip' }, 'يقرأ الطلبات'), h('span', { class: 'perm-chip' }, 'يعدّل الخدمات'), h('span', { class: 'perm-chip' }, 'ينشر مقالات'));
    const shown = t.scopes.slice(0, 8);
    return h('div', { class: 'perm-chips' }, shown.map(x => h('span', { class: 'perm-chip' + (MCP_DANGER_SCOPES.includes(x) ? ' danger' : '') }, MCP_SCOPE_AR[x] || x)),
      t.scopes.length > shown.length ? h('span', { class: 'perm-chip' }, `+ ${num(t.scopes.length - shown.length)} صلاحية أخرى`) : null);
  };
  async function assistantActionsCard() {
    const list = await api('GET', '/api/app/mcp/actions').catch(() => null);
    if (!list) return null;
    const items = (list.items || list.actions || []).slice(0, 8);
    return h('section', { class: 'card raw nx-tools-card' },
      h('div', { class: 'card-header' }, icon('sparkles'), h('h3', { class: 'card-title' }, 'آخر إجراءات المساعدين'),
        h('span', { class: 'spacer' }), h('a', { class: 'btn sm', href: '#/audit' }, 'سجل التدقيق كاملاً', icon('chevron-left'))),
      h('div', { class: 'card-body' }, items.length
        ? h('div', { class: 'nx-tools' }, items.map(toolCallCard))
        : emptyState('sparkles', 'لا إجراءات مساعدين بعد', 'عندما يعمل مساعد عبر اتصال MCP يظهر كل إجراء له هنا بسطر واحد قابل للتوسيع.')));
  }
  async function mcpCatalog(main) {
    const cat = await api('GET', '/api/app/mcp/catalog').catch(() => null);
    if (!cat) return;
    const items = cat.items || cat.permissions || cat.tools || [];
    const on = items.filter(p => p.ai_agent).length;
    const rows = items.map(p => h('tr', null,
      h('td', null, h('div', null, p.label_ar || p.description || p.name || p.key), h('div', { class: 'small muted ltr' }, p.key || p.name || '')),
      h('td', null, p.ai_agent == null ? badge('active', 'متاحة') : p.ai_agent ? badge('active', 'مسموح') : badge(p.is_financial ? 'suspended' : 'draft', p.is_financial ? 'مالي: لا' : 'لا')),
      h('td', { class: 'small' }, (p.tools || []).length ? h('details', null, h('summary', null, `${p.tools.length} أداة`), h('ul', { class: 'small' }, p.tools.map(x => h('li', null, h('bdi', { class: 'mono' }, x.name), ' ', h('span', { class: 'muted ltr' }, x.description))))) : h('span', { class: 'muted' }, p.description && p.name ? p.description : '—'))));
    main.appendChild(h('div', { class: 'card' }, h('h2', null, 'صلاحيات اتصالات MCP'),
      h('p', null, `فيه ${cat.tool_count != null ? cat.tool_count : items.length} أداة.${items.some(p => p.ai_agent != null) ? ` هوية «MCP agent» الافتراضية عندها ${on} صلاحية من ${items.length}: يدير المحتوى والنشر والعملاء والإعدادات غير السرية.` : ' كل مساعد يعمل بصلاحيات الحزمة التي اخترتها له عند إنشاء اتصاله.'}`),
      h('ul', { class: 'small' }, h('li', null, 'المالية للقراءة فقط: لا يسجّل ولا يؤكد مدفوعات، ولا يعتمد أو يصرف عمولات، ولا يغيّر قواعدها.'),
        h('li', null, 'تبقى عندك: المستخدمون ومفاتيح الوصول، واعتماد معلومات منشأتك (حتى لا يعتمد المساعد ادعاءات كتبها بنفسه).'),
        h('li', null, 'لا توجد أداة MCP للمفاتيح السرية (البريد، التخزين، Tap، سياسة الأمان).'),
        h('li', null, 'بوابة الجودة تمنع نشر أي صفحة فيها روابط مكسورة أو ادعاءات غير معتمدة، وكل عملية تُسجَّل في سجل التدقيق.')),
      h('details', null, h('summary', { class: 'small' }, 'عرض كل الصلاحيات والأدوات'), h('div', { class: 'table-responsive' }, h('table', { class: 'table' }, h('thead', null, h('tr', null, h('th', null, 'الصلاحية'), h('th', null, 'الهوية الافتراضية'), h('th', null, 'الأدوات'))), h('tbody', null, rows))))));
  }
  async function aiMcp(main, st) {
    const head = await api('GET', '/api/app/mcp').catch(() => ({}));
    const mcp = head.mcp_url || `https://${DOMAIN}/mcp`;
    main.appendChild(h('section', { class: 'card mcp-explain' }, h('h2', null, 'الربط MCP باختصار'),
      h('p', null, 'كل مساعد له مفتاحه الخاص وصلاحياته، وتقدر توقفه وحده دون أن يتأثر غيره. المفتاح يظهر مرة واحدة فقط عند إنشائه، ثم ينحفظ في قاعدة البيانات مشفراً بالتجزئة ولا يقدر أحد يقرأ قيمته بعدها.'),
      h('p', { class: 'small' }, h('b', null, 'عنوان الاتصال:')), copyRow(mcp)));
    if (!can('users.manage')) {
      main.appendChild(h('section', { class: 'card' }, h('h2', null, 'اتصالات MCP'), h('p', { class: 'small' }, 'إنشاء الاتصالات والمفاتيح عند مالك المنشأة والمديرين، لأنها تحتاج صلاحية إدارة المستخدمين.')));
      const acts0 = await assistantActionsCard(); if (acts0) main.appendChild(acts0);
      return;
    }
    const box = h('div'); main.appendChild(box);
    const paint = async () => {
      const [k, conn] = await Promise.all([api('GET', '/api/app/mcp'), api('GET', '/api/app/content/connections').catch(() => null)]);
      const items = (k.items || k.tokens || []).map(t => ({ ...t, active: t.active != null ? t.active : !t.revoked_at && !(t.expires_at && new Date(t.expires_at) < new Date()),
        client_type: t.client_type || 'custom', permission_preset: t.permission_preset || (t.scopes && t.scopes.includes('content.write') ? 'content' : 'read_only') }));
      const out = h('div');
      const type = h('select', null, (k.client_type_keys || (k.client_types || []).map(t => t.key || t)).map(t => h('option', { value: t }, MCP_CLIENT_AR[t] || t)));
      const nm = h('input', { type: 'text', maxlength: 80, placeholder: 'مثال: مساعدي، Claude العمل، ChatGPT العمل' });
      const preset = h('select', null, (k.permission_preset_keys || (k.permission_presets || []).map(x => x.key || x)).map(x => h('option', { value: x }, MCP_PRESET_AR[x] || x)));
      const expiry = h('select', null, [['', 'بدون انتهاء'], ['30', '30 يوماً'], ['90', '90 يوماً'], ['180', '180 يوماً'], ['365', 'سنة']].map(([v, l]) => h('option', { value: v }, l)));
      const rot = h('input', { type: 'checkbox' });
      const how = h('p', { class: 'small muted' });
      const paintHow = () => { how.textContent = {
        muse: 'في Muse: الصق جزء المفتاح بعد ‎/mcp/‎ فقط في صفحة الإدخال الآمنة التي يجهزها لك، ولا ترسل الرابط كاملاً في المحادثة.',
        claude: 'في Claude: Settings ← Connectors ← Add custom connector، والصق رابط الموصل كاملاً باسم NX Orbit.',
        chatgpt: 'في ChatGPT: Plugins ثم زر الإضافة ثم Add custom MCP server، والصق رابط الموصل كاملاً. أدوات التعديل والنشر حسب باقتك.',
        custom: 'في أي مساعد يدعم MCP: أضف خادم MCP بعيداً (Streamable HTTP) برابط الموصل كاملاً، أو بالرابط الأساسي مع ترويسة Authorization: Bearer ثم المفتاح.',
      }[type.value]; };
      type.addEventListener('change', paintHow); paintHow();
      preset.addEventListener('change', () => { const d = document.getElementById('mcp-preset-desc'); if (d) d.textContent = MCP_PRESET_DESC[preset.value] || ''; });
      const scopeText = (t) => !t.scopes || !t.scopes.length ? 'كاملة' : `${num(t.scopes.length)} صلاحية`;
      const eligible = items.filter(t => t.active && (!(t.scopes || []).length || t.scopes.includes('content.write')));
      const workerSel = h('select', null, h('option', { value: '' }, 'أي اتصال مؤهل (الأول الذي يمر)'),
        eligible.map(t => h('option', { value: String(t.id) }, `${t.name} (${MCP_CLIENT_AR[t.client_type] || t.client_type})`)));
      if (conn && conn.worker && conn.worker.token_id) workerSel.value = String(conn.worker.token_id);
      const pass = conn ? ctTimes(conn.worker.poll_times || [], 'مواعيد مرور المساعد المنفّذ', 'توقيت الرياض. هذه المواعيد موجودة في مكانين: مهمة مجدولة داخل حساب المساعد المنفّذ نفسه، ونسخة هنا تعرف بها اللوحة متى تنبهك إذا لم يحضر المساعد في موعده.') : null;
      const standby = conn ? ctTimes(conn.worker.standby_times || ['06:00', '18:00'], 'مواعيد فحص الاحتياط', 'توقيت الرياض. المساعد غير المثبّت يكتفي بفحص رخيص في هذه المواعيد، مرتين يومياً عادة، حتى يعود منفّذاً تلقائياً عند إعادة تثبيته دون هدر رصيده.') : null;
      const registry = (conn && conn.pass_registry) || [];
      const MODE_AR = { pinned: 'منفّذ', standby: 'احتياط', any_eligible: 'مؤهل' };
      const METHOD_AR = { instant: 'بدء فوري', scheduled: 'مرور مجدول', standby: 'فحص احتياط', pass: 'مرور مجدول' };
      const orderState = (e) => e.pending_order && !e.order_acknowledged_at
        ? badge('pending', e.pending_order === 'stop' ? 'أمر إيقاف بانتظار تأكيد الاستلام' : 'أمر تفعيل بانتظار تأكيد الاستلام')
        : e.pending_order === 'stop' ? badge('suspended', 'موقّف بأمر المنصة')
          : e.mode === 'standby' ? badge('scheduled', 'احتياط') : badge('active', 'مفعّل');
      const regRow = (e) => h('tr', null,
        h('td', null, e.name), h('td', null, MCP_CLIENT_AR[e.client_type] || e.client_type),
        h('td', null, badge(e.mode === 'pinned' ? 'active' : 'scheduled', MODE_AR[e.mode] || e.mode)),
        h('td', { class: 'small' }, METHOD_AR[e.method] || e.method),
        h('td', { class: 'small' }, (e.pass_times || []).join('، ')),
        h('td', { class: 'small' }, (e.standby_times || []).join('، ')),
        h('td', null, orderState(e),
          e.order_acknowledged_at ? h('div', { class: 'small muted' }, 'أكّد الاستلام: ', ctWhen(e.order_acknowledged_at)) : null),
        h('td', { class: 'small' }, e.last_checkin_at ? ctWhen(e.last_checkin_at) : 'لم يفحص بعد'),
        h('td', { class: 'small' }, e.last_claim_at ? ctWhen(e.last_claim_at) : 'لم يستلم بعد'));
      const secretDialog = (title, r, note) => dialog(title, [
        h('p', null, note || 'انسخ الآن، فلن يظهر المفتاح مرة أخرى.'),
        h('p', { class: 'small' }, h('b', null, 'رابط الموصل الكامل:')), copyRow(r.connector_url || `${mcp}/${r.token}`),
        h('p', { class: 'small' }, h('b', null, 'المفتاح وحده (لمن يطلب جزء المفتاح فقط):')), copyRow(r.token),
        h('p', { class: 'small muted' }, 'الرابط فيه المفتاح، فعامله ككلمة مرور ولا تصوّره.')], async () => true, 'تم');
      box.replaceChildren(
        h('section', { class: 'card' }, h('h2', null, 'إنشاء مفتاح جديد'),
          h('ol', { class: 'steps-num' },
            h('li', null, 'سمِّ المساعد واختر نوعه.'),
            h('li', null, 'اختر صلاحياته بلغة واضحة تحت كل خيار.'),
            h('li', null, 'انسخ المفتاح فور ظهوره، فلن يظهر مرة أخرى.'),
            h('li', null, 'الصقه في صفحة الربط الآمنة عند المساعد، ولا ترسله في محادثة.')),
          h('p', { class: 'small' }, 'كل مفتاح يعمل بهوية «MCP agent» لكن بصلاحيات الاتصال الذي تختاره: المالية قراءة فقط، والمستخدمون والمفاتيح واعتماد المعلومات تبقى عندك.'),
          h('p', { class: 'small', id: 'mcp-preset-desc' }, MCP_PRESET_DESC[preset.value] || ''),
          preset.value === 'full' ? h('p', { class: 'msg err small' }, 'تنبيه: الصلاحيات الكاملة تشمل تعديل الخدمات والأسعار والإعدادات غير السرية. اخترها فقط لمساعد تثق به تماماً.') : null,
          h('div', { class: 'grid2' }, fld('نوع المساعد', type), fld('اسم الاتصال', nm, 'اسم يميّزه في القائمة وسجل التدقيق')),
          h('div', { class: 'grid2' }, fld('الصلاحيات', preset), fld('انتهاء المفتاح', expiry)),
          h('label', { class: 'check' }, rot, h('span', null, 'إلغاء مفاتيح نفس النوع السابقة (تدوير، لا يمس المساعدين الآخرين)')),
          how,
          h('button', { class: 'btn primary', type: 'button', onclick: async () => {
            if (rot.checked && !confirm(`إلغاء مفاتيح «${MCP_CLIENT_AR[type.value]}» السابقة؟ أي ربط يستخدمها سيتوقف.`)) return;
            const r = await act(() => api('POST', '/api/app/mcp/tokens', { name: nm.value, client_type: type.value, permission_preset: preset.value,
              expires_days: expiry.value ? Number(expiry.value) : null, revoke_others: rot.checked }), null, out); if (!r) return;
            secretDialog(`رابط ${MCP_CLIENT_AR[r.client_type || type.value] || r.name || nm.value} جاهز`, r);
            paint(); } }, icon('key'), 'إنشاء الاتصال والمفتاح'), out),
        h('section', { class: 'card' }, h('h2', null, 'مساعدوك المربوطون'),
          items.length ? h('div', { class: 'mcp-cards' }, items.map(t => {
            const status = !t.active ? badge('suspended', t.revoked_at ? 'ملغى' : 'منتهي')
              : t.last_used_at ? badge('active', 'مربوط') : badge('scheduled', 'لم يُستخدم بعد — بانتظار أول اتصال');
            return h('article', { class: 'mcp-card' },
              h('div', { class: 'row' }, h('h3', null, t.name), h('span', { class: 'spacer' }), status),
              h('p', { class: 'small muted' }, `${MCP_CLIENT_AR[t.client_type] || t.client_type} · ${MCP_PRESET_AR[t.permission_preset] || t.permission_preset}`),
              scopeChips(t),
              h('p', { class: 'small' }, t.last_used_at ? `آخر نشاط: ${fmtDate(t.last_used_at)}` : 'لا نشاط مسجل بعد، فلا نعتبره مربوطاً حتى يتصل فعلياً.'),
              h('p', { class: 'small muted' }, `أُنشئ ${fmtDate(t.created_at)} · ${t.expires_at ? 'ينتهي ' + fmtDate(t.expires_at) : 'بدون انتهاء'}`),
              t.active ? h('div', { class: 'row' },
                h('button', { class: 'btn sm', type: 'button', onclick: async () => {
                  if (!confirm(`تجديد مفتاح «${t.name}»؟ ينشأ مفتاح جديد بنفس الاسم والصلاحيات ويُلغى القديم فوراً، فيتوقف الربط الحالي حتى تلصق الجديد.`)) return;
                  const body = { name: t.name, client_type: t.client_type, permission_preset: t.permission_preset === 'custom' ? 'full' : t.permission_preset };
                  if (t.permission_preset === 'custom' && t.scopes && t.scopes.length) body.scopes = t.scopes;
                  const r = await act(() => api('POST', '/api/app/mcp/tokens', body), null, out); if (!r) return;
                  await act(() => api('DELETE', `/api/app/mcp/tokens/${t.id}`), null, out);
                  secretDialog(`مفتاح «${t.name}» الجديد جاهز`, r, 'انسخ الآن، فلن يظهر مرة أخرى، والصقه في صفحة الربط الآمنة. المفتاح القديم أُلغي.');
                  paint(); } }, icon('refresh'), 'تجديد المفتاح'),
                h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
                  if (confirm(`إلغاء اتصال «${t.name}»؟ سيتوقف فوراً وحده دون غيره.`) && await act(() => api('DELETE', `/api/app/mcp/tokens/${t.id}`), 'أُلغي الاتصال', out)) paint(); } }, 'إلغاء')) : null);
          })) : h('p', { class: 'muted' }, 'لا يوجد مساعدون بعد. أنشئ أول مفتاح من الأعلى.')),
        h('section', { class: 'card' }, h('h2', null, 'الاتصالات الحالية'),
          items.length ? h('div', { class: 'table-responsive' }, h('table', { class: 'table' },
            h('thead', null, h('tr', null, ['الاتصال', 'النوع', 'الصلاحيات', 'الحالة', 'أُنشئ', 'آخر استخدام', 'ينتهي', ''].map(x => h('th', null, x)))),
            h('tbody', null, items.flatMap(t => {
              const nmE = h('input', { type: 'text', maxlength: 80, value: t.name });
              const presetE = h('select', null, [...(t.permission_preset === 'custom' ? [['custom', 'مخصصة (الحالية)']] : []),
                ...(k.permission_preset_keys || (k.permission_presets || []).map(x => x.key || x)).map(x => [x, MCP_PRESET_AR[x] || x])].map(([v, l]) => h('option', { value: v }, l)));
              presetE.value = t.permission_preset || 'full';
              const expE = h('select', null, [['keep', t.expires_at ? `إبقاء الانتهاء الحالي (${fmtDate(t.expires_at)})` : 'بدون انتهاء (كما هو)'],
                ['', 'بدون انتهاء'], ['30', '30 يوماً من الآن'], ['90', '90 يوماً من الآن'], ['180', '180 يوماً من الآن'], ['365', 'سنة من الآن']]
                .map(([v, l]) => h('option', { value: v }, l)));
              const edit = h('tr', { hidden: true }, h('td', { colspan: 8 },
                h('p', { class: 'small muted' }, 'قيمة المفتاح نفسها لا تظهر ولا تُعدَّل، فهي محفوظة مجزأة. التعديل للاسم والصلاحيات والانتهاء فقط، ولتغيير المفتاح أنشئ اتصالاً جديداً مع التدوير.'),
                h('div', { class: 'grid2' }, fld('اسم الاتصال', nmE), fld('الصلاحيات', presetE)),
                fld('انتهاء المفتاح', expE),
                h('div', { class: 'row' }, h('button', { class: 'btn primary sm', type: 'button', onclick: async () => {
                  const b = { name: nmE.value, permission_preset: presetE.value };
                  if (expE.value !== 'keep') b.expires_days = expE.value ? Number(expE.value) : null;
                  if (await act(() => api('POST', `/api/app/mcp/tokens/${t.id}`, b), 'حُفظ تعديل الاتصال', out)) paint(); } }, 'حفظ'))));
              const row = h('tr', null,
                h('td', null, t.name),
                h('td', null, MCP_CLIENT_AR[t.client_type] || t.client_type),
                h('td', { class: 'small', title: (t.scopes || []).join('، ') }, scopeText(t)),
                h('td', null, badge(t.active ? 'active' : 'suspended', t.active ? 'فعّال' : (t.revoked_at ? 'ملغى' : 'منتهي'))),
                h('td', { class: 'small' }, fmtDate(t.created_at)),
                h('td', { class: 'small' }, t.last_used_at ? fmtDate(t.last_used_at) : 'لم يُستخدم'),
                h('td', { class: 'small' }, t.expires_at ? fmtDate(t.expires_at) : 'بدون انتهاء'),
                h('td', null, h('div', { class: 'row' },
                  h('button', { class: 'btn sm', type: 'button', onclick: async () => { const r = await act(() => api('POST', `/api/app/mcp/tokens/${t.id}/test`, {}), null, out);
                    if (r) toast(r.ok ? `الاتصال فعّال: صلاحيات ${MCP_PRESET_AR[r.permission_preset] || r.permission_preset || ''}${r.eligible ? '، مؤهل للعمل المجدول' : '، غير مؤهل للعمل المجدول'}` : (r.status === 'revoked' ? 'الاتصال ملغى' : 'الاتصال منتهي'), !r.ok); } }, icon('refresh'), 'اختبار'),
                  h('button', { class: 'btn sm', type: 'button', onclick: () => { edit.hidden = !edit.hidden; } }, 'تعديل'),
                  t.active ? h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
                    if (confirm(`إلغاء اتصال «${t.name}»؟ سيتوقف فوراً وحده دون غيره.`) && await act(() => api('DELETE', `/api/app/mcp/tokens/${t.id}`), 'أُلغي الاتصال', out)) paint(); } }, 'إلغاء') : null)));
              return [row, edit];
            }))))
            : h('p', { class: 'muted' }, 'لا توجد اتصالات بعد.')),
        conn ? h('section', { class: 'card' }, h('h2', null, 'المنفّذ والمرور'),
          executorScope(),
          h('p', { class: 'small muted' }, 'الإدارة هنا لأن المنفّذ اتصال MCP؛ وفي تبويب «المدونة والسوشال ميديا» ملخص فقط.'),
          fld('منفّذ العمل المجدول', workerSel, 'الاتصالات المؤهلة هي الفعّالة التي عندها صلاحية كتابة المحتوى.'),
          registry.length ? h('div', { class: 'table-responsive' }, h('table', { class: 'table' },
            h('thead', null, h('tr', null, ['المساعد', 'النوع', 'الوضع', 'الطريقة', 'مواعيد المرور', 'مواعيد الاحتياط', 'أمر المنصة', 'آخر فحص', 'آخر استلام'].map(x => h('th', null, x)))),
            h('tbody', null, registry.map(regRow))))
            : h('p', { class: 'muted small' }, 'لا توجد اتصالات مؤهلة بعد.'),
          pass.el, standby.el,
          h('details', null, h('summary', { class: 'small' }, 'كيف يعمل التبديل؟'),
            h('ul', { class: 'small' },
              h('li', null, 'عند تغيير المنفّذ تصدر اللوحة أمرين صريحين: للمساعد السابق «أنت موقّف، لا تكرر المرور حتى يتم تفعيلك»، وللجديد «أنت الآن مفعّل، عالج مرورك وفق مواعيدك المعتادة المخزنة».'),
              h('li', null, 'المساعد السابق يصير في وضع الاحتياط: يوقف مهمة مروره في حسابه عند وصول الأمر إليه، ولا يستهلك رصيده في مرور لا عمل فيه. إن أبقى فحص احتياط رخيصاً مرتين يومياً وصله أمر التفعيل عند إعادة تثبيته تلقائياً.'),
              h('li', null, 'المساعد الجديد إن كان رابط تشغيله مربوطاً وصله أمر التفعيل وبدأ فوراً. وإن لم يكن مربوطاً وصله الأمر عند فحصه القادم وعاد تلقائياً وفق مواعيده المخزنة، أو فعّل مهمة مروره في حسابه الآن خطوة واحدة ليبدأ فوراً.'),
              h('li', null, 'تسليم الأمر يكون عند فحص المساعد القادم أو فوراً عبر رابط تشغيله إن كان مربوطاً، ويؤكّد المساعد الاستلام في الفحص نفسه فيظهر وقته في الجدول. اللوحة لا تستطيع الدخول إلى حساب المزود وإيقاف مهمة فيه بنفسها، فالأمر يصل إلى المساعد وهو من يوقف مهمته.'))),
          h('details', null, h('summary', { class: 'small' }, 'نص مهمة المرور المجدول (ينسخ إلى مهمة كل مساعد، أياً كان)'),
            h('pre', { class: 'ct-body', dir: 'auto' }, AI_TASK),
            h('button', { class: 'btn primary sm', type: 'button', onclick: () => copy(AI_TASK) }, icon('copy'), 'نسخ النص')),
          h('button', { class: 'btn primary', type: 'button', onclick: async () => {
            const before = conn.worker && conn.worker.token_id ? String(conn.worker.token_id) : '';
            if (workerSel.value !== before) {
              const prev = registry.find(e => String(e.connection_id) === before);
              const nextE = registry.find(e => String(e.connection_id) === workerSel.value);
              const lines = ['تأكيد تبديل المنفّذ:'];
              if (prev && nextE) lines.push(`سيصدر أمر إيقاف صريح إلى «${prev.name}»: أنت موقّف، لا تكرر المرور حتى يتم تفعيلك. يصله ${prev.instant_linked ? 'فوراً عبر رابط تشغيله' : 'عند فحصه القادم'}، فيوقف مهمة مروره في حسابه ويصير في وضع الاحتياط بفحص رخيص مرتين يومياً دون هدر رصيد.`);
              if (nextE) lines.push(`سيصدر أمر تفعيل صريح إلى «${nextE.name}»: أنت الآن مفعّل، عالج مرورك وفق مواعيدك المعتادة المخزنة. ${nextE.instant_linked ? 'رابط تشغيله مربوط، فيصله الأمر ويبدأ فوراً.' : 'يصله الأمر عند فحص الاحتياط القادم فيعود تلقائياً، أو فعّل مهمة مروره في حسابه الآن خطوة واحدة ليبدأ فوراً.'}`);
              if (!nextE) lines.push('سيُلغى التثبيت، وأي اتصال مؤهل يستلم العمل عند مروره القادم.');
              lines.push('اللوحة لا تدخل حساب المزود بنفسها: الأمر يصل إلى المساعد عند فحصه القادم أو فوراً عبر رابط تشغيله، وهو من يوقف مهمته أو يعيد تفعيلها.');
              if (!confirm(lines.join('\n\n'))) return;
            }
            const r = await act(() => api('PUT', '/api/app/content/connections', { worker: { token_id: workerSel.value ? Number(workerSel.value) : null, poll_times: pass.value(), standby_times: standby.value() } }), null, out);
            if (r) { toast(r.executor_change && r.executor_change.changed ? r.executor_change.resume : 'حُفظ المنفّذ والمرور.'); route(); }
          } }, 'حفظ المنفّذ والمرور'),
          h('p', { class: 'small muted' }, st && st.worker && st.worker.last_pass_at ? ['آخر مرور: ', ctWhen(st.worker.last_pass_at)] : 'لم يُسجَّل مرور بعد.')) : null);
    };
    await paint();
    await ctConnections(main, ['claude']);
    await mcpCatalog(main);
    const acts = await assistantActionsCard(); if (acts) main.appendChild(acts);
  }
  async function viewAi() {
    if (ctGate('mcp')) return;
    dirtyCheck = null;
    const p = new URLSearchParams(location.hash.split('?')[1] || ''); const tab = p.get('tab') || '';
    const st = await api('GET', '/api/app/content/status').catch(() => ({}));
    const main = shell('الذكاء الاصطناعي والربط', null, null); main.classList.add('ct-page');
    main.appendChild(ctTabs('#/mcp', [['', 'الحالة'], ['mcp', 'اتصالات MCP'], ['platforms', 'المدونة والسوشال ميديا']], ['claude', 'other'].includes(tab) ? 'mcp' : tab));
    if (['mcp', 'claude', 'other'].includes(tab)) return aiMcp(main, st);
    if (tab === 'platforms') {
      main.appendChild(h('p', { class: 'small muted' }, 'هذا تبويب المدونة والسوشال ميديا: اللوحة هي التي تنشر المقالات والمنشورات، لذلك تحتاج إلى مفتاح Buffer، وBuffer هنا أداة النشر في قنوات السوشال لا قسم مستقل. مفتاح Buffer واحد للنشر. الصق المفتاح واحفظ ثم اضغط «اختبار».'));
      // Admin card order: Buffer first, the blog card after it.
      await ctConnections(main, ['buffer']);
      main.appendChild(h('section', { class: 'card' },
        h('div', { class: 'nx-row' }, h('h2', null, 'المدونة'), h('span', { class: 'spacer' }), h('span', { class: 'ct-tag ok' }, 'داخل لوحتك')),
        h('p', { class: 'small' }, 'مدونتك داخل لوحتك على صفحة منشأتك، فلا تحتاج مفتاح مدونة خارجياً ولا ربطاً إضافياً: اللوحة تفحص المقالات وتنشرها بنفسها، ومساعدوك يكتبون عبر اتصالات MCP بصلاحياتهم.')));
      return;
    }
    // Status: one sentence that says if anything needs the person, then every link with its own fix.
    const key = st.key || { active: 0, state: 'todo' };
    const w = st.worker || { state: 'wait' };
    const blog = { state: 'ok' };
    const buffer = st.buffer || { channels: [], state: 'todo' };
    const guides = st.guides || { live: 0, total: 0, waiting: 0, state: 'ok' };
    const sync = st.sync || {};
    const states = { key: key.state || (key.active ? 'ok' : 'todo'), worker: w.state || 'wait', blog: 'ok',
      buffer: buffer.state || ((buffer.channels || []).length ? 'ok' : 'todo'), guides: guides.state || (guides.waiting ? 'warn' : 'ok') };
    const tag = { ok: ['يعمل', 'ok'], warn: ['يحتاج انتباهك', 'warn'], todo: ['لم يُربط بعد', 'bad'], wait: ['بانتظار أول مرور', 'info'], off: ['اختياري', ''] };
    const rows = [
      ['key', 'key', 'اتصالات MCP', key.active ? (key.last_used_at ? [`${num(key.active)} اتصال فعّال، آخر استخدام: `, ctWhen(key.last_used_at)] : 'أُنشئ اتصال ولم يُستخدم بعد. أضف رابطه في المساعد.') : 'بدون اتصال لا يصل أي مساعد إلى اللوحة.', 'mcp', 'إدارة الاتصالات'],
      ['worker', 'clock', 'مرور منفّذ العمل المجدول', w.state === 'warn' ? ['لم يمر في موعده أو منفّذه غير مؤهل. آخر مرور: ', ctWhen(w.last_pass_at), '. تأكد من اختيار المنفّذ ومهمته المجدولة.'] : w.last_pass_at ? ['آخر مرور: ', ctWhen(w.last_pass_at), ' · القادم: ', ctWhen(w.next_pass)] : ['يُسجَّل عند المرور القادم: ', ctWhen(w.next_pass)], 'mcp', 'المنفّذ والمرور'],
      ['blog', 'book', 'المدونة', 'مدونتك داخل لوحتك: تفحص اللوحة المقالات وتنشرها دون مفتاح مدونة خارجي.', 'platforms', 'الإعداد'],
      ['buffer', 'device-mobile', 'Buffer وقنوات السوشال', (buffer.channels || []).length ? buffer.channels.map(c => h('span', { class: 'ai-ch' }, ctChan(c.service), c.disconnected ? h('span', { class: 'ct-err' }, ' مفصولة في Buffer') : null)) : 'أضف مفتاح Buffer واختر القنوات.', 'platforms', 'الإعداد', 'buffer'],
      ['guides', 'clipboard-list', 'التعليمات المعتمدة', `${num(guides.live)} من ${num(guides.total)} معتمدة${guides.waiting ? `، وتعديلات تنتظر اعتمادك: ${num(guides.waiting)}` : ''}`, '#/blog?tab=guides', 'فتح التعليمات']];
    const need = rows.filter(([k]) => ['todo', 'warn'].includes(states[k])).length; const wait = w.state === 'wait'; const bad = need || sync.error;
    const test = (x) => ctBtn('refresh', 'اختبار', async () => { const r = await act(() => api('POST', `/api/app/content/connections/${x}/test`, {})); if (r) toast(r.ok ? 'الاتصال يعمل' : r.error, !r.ok); });
    main.appendChild(h('section', { class: 'card ct-switch' + (bad ? '' : ' on') }, h('div', { class: 'ai-sum' }, h('span', { class: 'ai-sum-i ' + (bad ? 'warn' : 'ok') }, icon(bad ? 'alert-triangle' : 'circle-check')), h('div', null, h('h2', null, need ? `عناصر تحتاج انتباهك: ${num(need)}` : sync.error ? 'تعذر التحديث من إحدى المنصات' : 'كل شيء مربوط'), h('p', { class: 'small muted' }, sync.error || (bad ? 'ابدأ من أول عنصر عليه تنبيه، وبجانبه زر الحل.' : wait ? 'بقي أن يُسجَّل أول مرور لمنفّذ العمل المجدول، ويظهر تلقائياً.' : 'لا يوجد شيء مطلوب منك الآن.'))))));
    main.appendChild(h('section', { class: 'card' }, h('div', { class: 'ct-list' }, rows.map(([k, ic, t, d, to, label, tst]) => h('div', { class: 'ct-row ai-row' }, h('span', { class: 'ai-ic' }, icon(ic)), h('div', { class: 'ct-row-m' }, h('b', null, t), h('span', { class: 'small muted' }, d)), ctTag(tag, states[k]), h('div', { class: 'row ct-row-a' }, tst && states[k] !== 'todo' ? test(tst) : null, to ? h('a', { class: 'btn sm' + (states[k] === 'todo' ? ' primary' : ''), href: to.startsWith('#') ? to : `#/mcp?tab=${to}` }, label) : null))))));
    const name = { blog: ['كتابة المقالات', '#/blog?tab=settings'], blog_social: ['نشر المقالات في السوشال', '#/blog?tab=settings'], social: ['محتوى السوشال ميديا', '#/social?tab=settings'] };
    main.appendChild(h('section', { class: 'card' }, h('h2', null, 'الأقسام الآلية'), h('p', { class: 'small muted' }, 'تشغيلها ومواعيدها من إعدادات كل قسم. أي تعديل يُطبق من التشغيل القادم، ولا تحتاج تغيير شيء عند المساعد المنفّذ.'), h('div', { class: 'ct-list' }, (st.streams || []).map(x => h('div', { class: 'ct-row' }, h('div', { class: 'ct-row-m' }, h('b', null, (name[x.key] || [x.key])[0])), h('span', { class: 'ct-tag ' + (x.enabled ? 'ok' : '') }, x.enabled ? 'يعمل' : 'متوقف'), h('div', { class: 'row ct-row-a' }, h('a', { class: 'btn sm', href: x.key === 'blog_social' ? '#/blog?tab=share' : (name[x.key] || [])[1] }, 'فتح')))))));
  }
  const viewMcp = viewAi;

  // Plan card for billing/plan pages (was called but never defined, so
  // both pages crashed): name, monthly price before VAT, the modules it
  // opens and its limits, current badge, then the caller's action button.
  function planCard(plan, current, btn) {
    const mods = MODULES.filter((m) => planHasModule(plan, m.key));
    const lims = Object.keys(LIMIT_AR)
      .filter((k) => plan.limits && k in plan.limits)
      .map((k) => [LIMIT_AR[k], plan.limits[k] == null ? 'بدون حد' : num(plan.limits[k])]);
    return h('div', { class: 'card plan-card' + (current ? ' is-current' : '') },
      h('div', { class: 'row' }, h('h3', null, plan.name_ar || plan.slug),
        h('span', { class: 'spacer' }),
        current ? h('span', { class: 'badge ok' }, 'باقتك الحالية') : null),
      h('div', { class: 'kpi-v' }, moneyEl(plan.price_monthly, plan.currency),
        h('span', { class: 'kpi-unit' }, ' / شهريًا قبل الضريبة')),
      mods.length ? h('ul', { class: 'plan-mods' }, mods.map((m) =>
        h('li', null, icon('check'), ' ', m.label))) : null,
      lims.length ? h('dl', { class: 'kv' }, lims.map(([k, v]) =>
        h('div', null, h('dt', null, k), h('dd', null, v)))) : null,
      btn || null);
  }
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
        // The plan the trial sits on IS the current plan: mark it and
        // never offer to "activate" a trial the tenant is already in.
        const current = planOf() && planOf().slug === p.slug
          && ['active', 'trial', 'past_due'].includes(sub.status);
        const btn = h('button', { class: 'btn ' + (current ? '' : 'primary'), type: 'button',
          disabled: !isOwner || current, onclick: () => subscribe(p, btn) },
          current ? (sub.status === 'trial' ? 'أنت في الفترة التجريبية' : 'باقتك الحالية')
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
              td('إجراءات', ['issued', 'past_due'].includes(inv.status) ? payBtn : null));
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
        h('div', { class: 'grid3' }, itemsOf(plans, 'plans').map(p => {
          const current = planOf() && planOf().slug === p.slug;
          return planCard(p, current, current
            ? h('button', { class: 'btn', type: 'button', disabled: true },
              tenantOf().status === 'trial' ? 'أنت في الفترة التجريبية' : 'باقتك الحالية')
            : h('a', { class: 'btn primary', href: '#/billing' }, 'اختيار من الفوترة'));
        })),
      ];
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

  // Settings frame identical to admin: same groups, keys, labels, icons,
  // permissions and descriptions (admin SETTINGS), rendered by shell()
  // with set-wrap/set-nav/set-body from admin.css when settingsFrameKey
  // is set (admin S.frame). Each pane is the admin function copied with
  // tenant contracts; only tenant data/plan and the named super-admin
  // exclusions differ. No link cards, no dead forms.
  const SETTINGS = [
    ['الواجهة والهوية', [['storefront', 'إعدادات الواجهة', 'palette', 'settings.manage', 'القالب، الألوان، الشعار، اسم المتجر والصفحة الرئيسية'],
      ['general', 'هوية المتجر والتواصل', 'adjustments', 'settings.manage', 'بيانات التواصل المعتمدة وبوابة الجودة'],
      ['storage', 'التخزين والوسائط', 'cloud-upload', 'settings.manage', 'حالة تخزين صورك ومقاطعك واستهلاك باقتك']]],
    ['النشاط والوحدات', [['activity', 'النشاط والوحدات', 'layout-grid', 'settings.manage', 'نوع نشاطك، وحدات المتجر، ترتيب الأقسام والمميز']]],
    ['SEO/AEO/GEO', [['seo', 'SEO/AEO/GEO', 'search', 'settings.manage', 'العناوين والوصف، خريطة الموقع، llms.txt والأسئلة الشائعة']]],
    ['المالية', [['payments', 'الدفع الإلكتروني (Tap)', 'credit-card', 'settings.manage', 'المفاتيح، البيئة التجريبية والحقيقية، وقواعد المالية'],
      ['commission-rules', 'قواعد العمولة', 'percentage', 'commissions.read', 'كيف تُحتسب عمولة المسوقين']]],
    ['البريد والإشعارات', [['email', 'البريد الإلكتروني', 'mail', 'settings.manage', 'مزوّد الإرسال، تنبيه الطلبات الجديدة، ومراسلة العملاء وردودهم'],
      ['notifications', 'الإشعارات', 'bell', 'notifications.manage', 'من يُبلَّغ، وبأي قناة'],
      ['leads', 'استقبال العملاء المحتملين', 'user-search', 'leads.read', 'الحماية من التكرار والإرسال الآلي']]],
    ['الربط MCP', [['claude', 'الذكاء الاصطناعي والربط', 'sparkles', 'settings.manage', 'اتصالات MCP لأي مساعد، والمدونة والسوشال ميديا، وحالة كل ربط'],
      ['tokens', 'مفاتيح الوصول', 'key', 'users.manage', 'مفاتيح MCP والـ API وصلاحياتها'],
      ['knowledge', 'قاعدة المعرفة', 'book', 'knowledge.read', 'ماذا يقول عن منشأتك: الحقائق المعتمدة فقط'],
      ['tracking', 'التتبع والإسناد', 'route', 'tracking.read', 'مدة الإسناد ومعاملات التتبع'],
      ['integrations', 'التكاملات والبكسلات', 'plug', 'integrations.manage', 'Webhooks وبكسلات الإعلانات']]],
    ['الفريق والأمان', [['users', 'المستخدمون والأدوار', 'users', 'users.manage', 'الحسابات والصلاحيات'],
      ['security', 'سياسة الأمان', 'shield-lock', 'settings.manage', 'مهلة الجلسة، قفل الحساب، والحمايات الدائمة']]],
  ];
  const SETTINGS_MODULE = { 'commission-rules': 'affiliate', claude: 'mcp', tokens: 'mcp',
    tracking: 'tracking', integrations: 'integrations' };
  const settingsAllowed = () => SETTINGS.flatMap(([, it]) => it)
    .filter(x => can(x[3]) && (!SETTINGS_MODULE[x[0]] || moduleEnabled(SETTINGS_MODULE[x[0]]) !== false));
  const unwrapSettings = (d, key) => (d && (d.settings || d.store || d.data || (key && d[key]))) || d || {};
  const saveSettings = async (section, patch, out, msg) => {
    const r = await act(() => api('PUT', `/api/app/settings/${section}`, patch), msg || 'حُفظت الإعدادات', out);
    if (r) route();
    return r;
  };
  const bidiText = (t) => String(t).split(/([A-Za-z][A-Za-z0-9 .\/-]*[A-Za-z0-9])/).map((x, i) => (i % 2 ? h('bdi', null, x) : x));

  // «إعدادات الواجهة»: admin settingsStorefront(identity/activity/seo)
  // copied; each tab reads/writes its tenant contract GET/PUT
  // /api/app/settings/storefront|activity|seo. The design/domain links
  // keep their places after the identity form (not link cards).
  async function settingsStorefront(main, tab) {
    const sectionKey = tab === 'identity' ? 'storefront' : tab;
    const store = unwrapSettings(await api('GET', `/api/app/settings/${sectionKey}`), sectionKey);
    const out = h('div'); main.appendChild(out);
    const tabs = [['identity', 'الهوية والمظهر'], ['activity', 'النشاط والوحدات والرئيسية'], ['seo', 'SEO/AEO/GEO']];
    main.appendChild(h('div', { class: 'row rq-chips' }, tabs.map(([k, l]) =>
      h('a', { class: 'btn sm' + (tab === k ? ' primary' : ''),
        href: k === 'identity' ? '#/settings/storefront' : `#/settings/${k}` }, l))));
    const inp = (value, opts = {}) => h('input', { type: opts.type || 'text', class: opts.ltr ? 'ltr' : null,
      value: value || '', placeholder: opts.ph || null, maxlength: opts.max || null });
    const area = (value, rows, ltr) => h('textarea', { rows: rows || 2, class: ltr ? 'ltr' : null, value: value || '' });
    const sel = (value, options) => { const el = h('select', null,
      options.map(([k, l]) => h('option', { value: k }, l))); el.value = value; return el; };
    const check = (value, label) => { const box = h('input', { type: 'checkbox', checked: value ? 'checked' : null });
      return { box, el: h('label', { class: 'orb-day' }, box, ' ' + label) }; };
    const save = (patch, msg) => saveSettings(sectionKey, patch, out, msg || 'حُفظت إعدادات الواجهة');
    if (tab === 'identity') {
      const THEMES = [['orbital', 'المداري الداكن (الافتراضي)', '#070b16', '#e9c46a'],
        ['light', 'الفاتح النظيف', '#f6f8fc', '#00594f'],
        ['teal', 'الفيروزي العميق', '#03211e', '#7fe3d0'],
        ['sand', 'الرملي الدافئ', '#faf3e6', '#7a4500']];
      const themeSel = sel(store.theme || 'orbital', THEMES.map(([k, l]) => [k, l]));
      const swatches = h('div', { class: 'row' }, THEMES.map(([k, l]) =>
        h('button', { type: 'button', class: 'btn sm orb-theme-swatch orb-theme-' + k + (store.theme === k ? ' primary' : ''),
          onclick: () => { themeSel.value = k; } }, l)));
      const brand = store.brand || {};
      const colorField = (label, value, hint) => {
        const picker = h('input', { type: 'color', value: value || '#e9c46a', 'aria-label': label });
        const text = inp(value, { ltr: true, ph: '#e9c46a (فارغ = لون القالب)' });
        picker.addEventListener('input', () => { text.value = picker.value; });
        text.addEventListener('input', () => { if (/^#[0-9a-f]{6}$/i.test(text.value)) picker.value = text.value; });
        const clearBtn = h('button', { type: 'button', class: 'btn sm', onclick: () => { text.value = ''; } }, 'لون القالب');
        return { text, el: fld(label, h('span', { class: 'row' }, picker, text, clearBtn), hint) };
      };
      const primary = colorField('اللون الأساسي (الأزرار)', brand.primary);
      const secondary = colorField('اللون الثانوي (نصوص وروابط)', brand.secondary, 'يُرفض الحفظ إن كان تباينه على خلفية القالب أقل من 4.5:1');
      const accent = colorField('اللون المميز (العناوين والأسعار)', brand.accent, 'يُرفض الحفظ إن كان تباينه أقل من 4.5:1');
      const presets = h('div', { class: 'row' },
        [['ذهبي مداري', '#e9c46a', '#7dd3c8', '#f2d38a'], ['فيروزي', '#14b8a6', '#0f766e', '#0b5546'],
         ['كحلي', '#2563eb', '#1d4ed8', '#1e40af'], ['عنبري', '#f59e0b', '#b45309', '#92400e']]
        .map(([l, a, b, c]) => h('button', { type: 'button', class: 'btn sm', onclick: () => {
          primary.text.value = a; secondary.text.value = b; accent.text.value = c;
        } }, l)));
      const radius = sel(brand.radius || 'md', [['sm', 'زوايا خفيفة'], ['md', 'زوايا متوسطة (الافتراضي)'], ['lg', 'زوايا كبيرة']]);
      const font = sel('tajawal', [['tajawal', 'Tajawal (خط المنصة)']]);
      const logoUrl = inp(brand.logo_url, { ltr: true, ph: 'https://… (فارغ = علامة Orbit)' });
      const logoFile = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', 'aria-label': 'رفع شعار' });
      const site = store.site || {};
      const nameAr = inp(site.name_ar || tenantOf().name, { ph: 'اسم منشأتك' }), nameEn = inp(site.name_en, { ltr: true, ph: 'Business name' });
      const tagAr = inp(site.tagline_ar, { ph: 'الشعار النصي لصفحتك' }), tagEn = inp(site.tagline_en, { ltr: true, ph: 'Tagline' });
      const shipping = h('input', { type: 'number', min: 0, step: '0.01', value: store.shipping_flat || 0 });
      main.appendChild(h('form', { class: 'card', onsubmit: async (e) => { e.preventDefault();
          await save({ theme: themeSel.value, shipping_flat: Number(shipping.value) || 0,
            brand: { primary: primary.text.value.trim(), secondary: secondary.text.value.trim(),
              accent: accent.text.value.trim(), radius: radius.value, font: font.value,
              logo_url: logoUrl.value.trim() },
            site: { name_ar: nameAr.value.trim(), name_en: nameEn.value.trim(),
              tagline_ar: tagAr.value.trim(), tagline_en: tagEn.value.trim() } });
        } },
        h('h2', null, 'هوية المتجر — قالب الواجهة'),
        h('p', { class: 'small muted' }, 'اختر قالب الواجهة وألوان هويتك؛ تُطبق على صفحتك فور الحفظ. الافتراضي هو المداري الداكن.'),
        fld('قالب الواجهة', themeSel), swatches,
        h('h3', null, 'ألوان الهوية'), presets,
        h('div', { class: 'grid2' }, primary.el, secondary.el, accent.el),
        h('div', { class: 'grid2' }, fld('زوايا البطاقات', radius), fld('الخط', font)),
        h('h3', null, 'الشعار'),
        brand.logo_url ? h('img', { src: brand.logo_url, alt: 'الشعار الحالي', class: 'orb-logo-preview' }) : null,
        fld('رابط الشعار', logoUrl, 'يظهر في صفحتك واللوحة. فارغ = علامة Orbit الافتراضية.'),
        fld('أو ارفع شعارًا (PNG/JPG/WebP، حتى 1MB)', logoFile),
        h('button', { type: 'button', class: 'btn', onclick: async () => {
          const file = logoFile.files[0];
          if (!file) { toast('اختر ملف الشعار أولاً', true); return; }
          if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { toast('نوع الملف غير مدعوم: PNG أو JPG أو WebP فقط', true); return; }
          if (file.size > 1024 * 1024) { toast('الشعار أكبر من 1MB', true); return; }
          const r = await act(() => uploadMedia(file, 'شعار المتجر'), null, out);
          if (!r || !r.url) return;
          logoUrl.value = r.url; toast('رُفع الشعار؛ احفظ لتطبيقه');
        } }, 'رفع الشعار'),
        h('h3', null, 'اسم المتجر'),
        h('div', { class: 'grid2' }, fld('اسم المتجر عربي', nameAr), fld('اسم المتجر إنجليزي', nameEn),
          fld('الشعار النصي عربي', tagAr), fld('الشعار النصي إنجليزي', tagEn)),
        fld('رسوم الشحن الموحدة للمنتجات الملموسة (ر.س)', shipping, 'تُستخدم عندما لا يكون للمنتج رسم شحن خاص.'),
        h('button', { class: 'btn primary', type: 'submit' }, 'حفظ الهوية والمظهر')));
      main.appendChild(h('div', { class: 'row' },
        h('a', { class: 'btn', href: '#/design' }, icon('palette'), 'مصمم الصفحة'),
        h('a', { class: 'btn', href: '#/domain' }, icon('world'), 'الدومين وصفحة المنشأة'),
        h('span', { class: 'small muted mono', dir: 'ltr' }, pageUrl())));
    } else if (tab === 'activity') {
      const ACTIVITIES = [['general', 'عام — كل شيء'], ['services', 'خدمات'], ['store', 'متجر منتجات'],
        ['clinic', 'عيادة وحجوزات'], ['subscriptions', 'اشتراكات']];
      const activity = sel(store.activity || store.type || 'general', ACTIVITIES);
      const applyPreset = check(false, 'تطبيق ترتيب ووحدات النشاط المختار عند الحفظ');
      const modules = store.modules || {};
      // Plan modules stay visible; ones outside the plan are locked.
      const PLAN_MOD = { services: 'services', products: 'physical', subscriptions: 'subscriptions', bookings: 'bookings', blog: 'blog' };
      const moduleChecks = [['services', 'الخدمات والمنتجات الرقمية'], ['products', 'المنتجات الملموسة'],
        ['subscriptions', 'الاشتراكات'], ['bookings', 'الحجوزات'], ['blog', 'المدونة']]
        .map(([k, l]) => {
          const locked = moduleEnabled(PLAN_MOD[k]) === false;
          const c = check(!locked && modules[k] !== false, locked ? `${l} (غير مفعلة في باقتك)` : l);
          if (locked) { c.box.disabled = true; c.el.appendChild(h('span', { class: 'lock-chip' }, icon('lock'), 'ترقية')); }
          return { k, locked, ...c };
        });
      const SECTION_AR = { services: 'الخدمات', products: 'المنتجات', subscriptions: 'الاشتراكات',
        booking: 'الحجوزات', how: 'كيف يعمل الطلب', faq: 'الأسئلة الشائعة', inquiry: 'الاستفسار' };
      let order = [...(store.sections || store.modules_order || Object.keys(SECTION_AR))].filter(k => SECTION_AR[k]);
      for (const k of Object.keys(SECTION_AR)) if (!order.includes(k)) order.push(k);
      const hiddenSet = new Set(store.hidden_sections || []);
      const orderBox = h('div');
      const paintOrder = () => {
        orderBox.replaceChildren(...order.map((key, i) => {
          const show = check(!hiddenSet.has(key), 'إظهار');
          show.box.addEventListener('change', () => { show.box.checked ? hiddenSet.delete(key) : hiddenSet.add(key); });
          const up = h('button', { type: 'button', class: 'btn sm', 'aria-label': 'تقديم', disabled: i === 0 ? 'disabled' : null,
            onclick: () => { [order[i - 1], order[i]] = [order[i], order[i - 1]]; paintOrder(); } }, '↑');
          const down = h('button', { type: 'button', class: 'btn sm', 'aria-label': 'تأخير', disabled: i === order.length - 1 ? 'disabled' : null,
            onclick: () => { [order[i + 1], order[i]] = [order[i], order[i + 1]]; paintOrder(); } }, '↓');
          return h('div', { class: 'row' }, h('b', null, SECTION_AR[key] || key), show.el, up, down);
        }));
      };
      paintOrder();
      const hero = store.hero || {};
      const heroTitleAr = inp(hero.title_ar, { ph: 'فارغ = العنوان الافتراضي' });
      const heroTitleEn = inp(hero.title_en, { ltr: true, ph: 'Empty = default headline' });
      const heroSubAr = area(hero.subtitle_ar), heroSubEn = area(hero.subtitle_en, 2, true);
      const heroCtaAr = inp(hero.cta_ar, { ph: 'تصفح الخدمات' }), heroCtaEn = inp(hero.cta_en, { ltr: true, ph: 'Browse services' });
      const featured = area((store.featured || []).join('\n'), 3, true);
      main.appendChild(h('form', { class: 'card', onsubmit: async (e) => { e.preventDefault();
          await save({ activity: activity.value, apply_preset: applyPreset.box.checked,
            modules: Object.fromEntries(moduleChecks.map(m => [m.k, m.locked ? false : m.box.checked])),
            sections: order, hidden_sections: [...hiddenSet],
            featured: featured.value.split('\n').map(x => x.trim()).filter(Boolean),
            hero: { title_ar: heroTitleAr.value.trim(), title_en: heroTitleEn.value.trim(),
              subtitle_ar: heroSubAr.value.trim(), subtitle_en: heroSubEn.value.trim(),
              cta_ar: heroCtaAr.value.trim(), cta_en: heroCtaEn.value.trim() } });
        } },
        h('h2', null, 'النشاط والوحدات'),
        h('p', { class: 'small muted' }, 'Orbit يشغّل أي نشاط: اختر نشاطك فيُرتَّب المتجر والقائمة حوله، ثم عدّل الوحدات والأقسام كما تريد — اختيارك يغلب القالب. الوحدات المقفلة خارج باقتك ظاهرة ولا تُفعَّل إلا بالترقية.'),
        fld('نوع النشاط', activity), applyPreset.el,
        h('h3', null, 'وحدات المتجر'),
        h('div', { class: 'row' }, moduleChecks.map(m => m.el)),
        h('h3', null, 'ترتيب أقسام الصفحة الرئيسية وإظهارها'), orderBox,
        fld('عناصر مميزة (slug في كل سطر — تظهر أولًا)', featured),
        h('h3', null, 'واجهة الصفحة الرئيسية (Hero)'),
        h('div', { class: 'grid2' }, fld('العنوان عربي', heroTitleAr), fld('العنوان إنجليزي', heroTitleEn)),
        fld('الوصف عربي', heroSubAr), fld('الوصف إنجليزي', heroSubEn),
        h('div', { class: 'grid2' }, fld('نص الزر عربي', heroCtaAr), fld('نص الزر إنجليزي', heroCtaEn)),
        h('button', { class: 'btn primary', type: 'submit' }, 'حفظ النشاط والرئيسية')));
    } else {
      const seo = store.seo || store;
      const titleAr = inp(seo.title_ar), titleEn = inp(seo.title_en, { ltr: true });
      const descAr = area(seo.description_ar), descEn = area(seo.description_en, 2, true);
      const og = inp(seo.og_image, { ltr: true, ph: 'https://…/og-1200x630.jpg' });
      const canonical = inp(seo.canonical, { ltr: true, ph: pageUrl() });
      const robots = check(seo.robots_index !== false, 'السماح لمحركات البحث بالفهرسة (robots)');
      const faqAr = area((seo.faq || []).map(f => `${f.q_ar} | ${f.a_ar}`).join('\n'), 5);
      const faqEn = area((seo.faq || []).map(f => `${f.q_en} | ${f.a_en}`).join('\n'), 5, true);
      const parseFaq = (text) => text.split('\n').map(x => x.trim()).filter(Boolean).map(line => {
        const [q, ...rest] = line.split('|'); return { q: (q || '').trim(), a: rest.join('|').trim() };
      });
      const base = pageUrl().replace(/\/$/, '');
      main.appendChild(h('form', { class: 'card', onsubmit: async (e) => { e.preventDefault();
          const fa = parseFaq(faqAr.value), fe = parseFaq(faqEn.value);
          const faq = fa.map((f, i) => ({ q_ar: f.q, a_ar: f.a,
            q_en: (fe[i] || {}).q || '', a_en: (fe[i] || {}).a || '' }));
          await save({ seo: { title_ar: titleAr.value.trim(), title_en: titleEn.value.trim(),
            description_ar: descAr.value.trim(), description_en: descEn.value.trim(),
            og_image: og.value.trim(), canonical: canonical.value.trim(),
            robots_index: robots.box.checked, faq } });
        } },
        h('h2', null, 'SEO/AEO/GEO'),
        h('p', { class: 'small muted' },
          'تُحقن العناوين والوصف وبيانات JSON-LD (المنظمة، الخدمات والمنتجات، الأسئلة) في HTML من الخادم، مع hreflang عربي/إنجليزي. الملفات المولّدة لمنشأتك: ',
          h('a', { href: `${base}/sitemap.xml`, target: '_blank', rel: 'noopener' }, 'sitemap.xml'), ' · ',
          h('a', { href: `${base}/robots.txt`, target: '_blank', rel: 'noopener' }, 'robots.txt'), ' · ',
          h('a', { href: `${base}/llms.txt`, target: '_blank', rel: 'noopener' }, 'llms.txt')),
        h('div', { class: 'grid2' }, fld('عنوان الميتا عربي', titleAr), fld('عنوان الميتا إنجليزي', titleEn)),
        fld('وصف الميتا عربي', descAr), fld('وصف الميتا إنجليزي', descEn),
        fld('صورة المشاركة OG (1200×630)', og), fld('النطاق الأساسي Canonical', canonical),
        robots.el,
        fld('الأسئلة الشائعة عربي (سطر لكل سؤال: السؤال | الجواب)', faqAr),
        fld('الأسئلة الشائعة إنجليزي (بنفس الترتيب)', faqEn),
        h('button', { class: 'btn primary', type: 'submit' }, 'حفظ SEO')));
    }
  }

  // Admin settingsGeneral copy: status overview sections with badges,
  // approved contact (WhatsApp first), quality gate. Tenant contract
  // GET/PUT /api/app/settings/general.
  async function settingsGeneral(main) {
    const raw = await api('GET', '/api/app/settings/general');
    const s = unwrapSettings(raw, 'general');
    const contact = s.hub_contact || s.contact || s;
    const status = s.status || raw.status || {};
    const identityOk = !!(contact.email || contact.whatsapp || contact.contact_email || contact.contact_phone);
    const tapOk = status.tap != null ? !!status.tap : null;
    const mailOk = status.email != null ? !!status.email : (status.mail != null ? !!status.mail : null);
    const keysOk = status.mcp != null ? !!status.mcp : null;
    const sec = (href, title, ok, okText, missingText) => h('a', { class: 'set-sec', href },
      h('div', { class: 'row' }, h('h3', null, title), h('span', { class: 'spacer' }), badge(ok ? 'active' : 'pending', ok ? 'جاهز' : 'يحتاج ضبط')),
      h('p', null, ok ? okText : missingText));
    main.appendChild(h('section', { class: 'card' }, h('h2', null, 'أقسام الإعدادات'),
      h('p', { class: 'small muted' }, 'كل قسم يقول وش ناقصه بعلامة واضحة، واضغطه يودّيك لصفحته.'),
      h('div', { class: 'set-overview' },
        sec('#/settings/general', 'هوية المتجر', identityOk, 'بيانات التواصل المعتمدة موجودة تحت.', 'ناقص: أضف بريد التواصل أو رقم واتساب الأعمال تحت.'),
        sec('#/settings/payments', 'الدفع Tap', tapOk, 'الدفع مفعّل ومفاتيحه جاهزة.', 'الدفع غير مفعّل: أضف مفاتيح Tap وفعّل البوابة.'),
        sec('#/settings/email', 'البريد', mailOk, 'إرسال البريد مفعّل.', 'البريد غير مفعّل: اضبط إعدادات البريد لتصل التنبيهات.'),
        sec('#/settings/storefront', 'إعدادات الواجهة', true, 'القالب والألوان والشعار والنشاط وSEO من مكان واحد.', ''),
        sec('#/settings/activity', 'النشاط والوحدات', true, 'نوع النشاط ووحدات المتجر وترتيب الأقسام.', ''),
        sec('#/settings/seo', 'SEO/AEO/GEO', true, 'الميتا وJSON-LD وخريطة الموقع وllms.txt.', ''),
        sec('#/mcp', 'الربط MCP', keysOk, 'مساعد متصل بلوحتك.', 'لا اتصال بعد: أنشئ مفتاحاً لكل مساعد من صفحة الربط.'))));
    const out = h('div');
    const wa = h('input', { type: 'text', class: 'ltr', inputmode: 'tel', value: contact.whatsapp || '', placeholder: '9665XXXXXXXX', pattern: '9665[0-9]{8}' });
    const em = h('input', { type: 'email', class: 'ltr', value: contact.email || contact.contact_email || '', placeholder: 'hello@example.sa' });
    const ph = h('input', { type: 'text', class: 'ltr', inputmode: 'tel', value: contact.phone || contact.contact_phone || '', placeholder: '9665XXXXXXXX' });
    main.appendChild(h('form', { class: 'card', onsubmit: (e) => { e.preventDefault();
      saveSettings('general', { hub_contact: { whatsapp: wa.value.trim(), email: em.value.trim(), phone: ph.value.trim() },
 }, out, 'حُفظت'); } },
      h('h2', null, 'بيانات التواصل المعتمدة'), h('p', { class: 'small muted' }, 'تُستخدم في أزرار صفحتك وصفحات الهبوط (واتساب، اتصال، بريد). زر واتساب لا يُنشر بدون رقم معتمد.'), out,
      h('div', { class: 'grid2' }, fld('رقم واتساب الأعمال', wa, 'بصيغة دولية بدون + أو أصفار، مثال 966570009449'), fld('رقم الاتصال', ph, 'اختياري، بنفس الصيغة')),
      fld('البريد الإلكتروني', em),
      h('button', { class: 'btn primary', type: 'submit' }, 'حفظ')));
    const threshold = (s.hub_quality && s.hub_quality.threshold) || s.quality_threshold;
    main.appendChild(h('div', { class: 'card' }, h('h2', null, 'بوابة الجودة'),
      h('p', null, threshold != null
        ? `أقل تقييم تحريري مطلوب قبل نشر أي صفحة: ${threshold} من 100.`
        : 'بوابة الجودة تفحص كل صفحة قبل نشرها: الروابط، والادعاءات المعتمدة في قاعدة المعرفة، ووضوح النصوص. الصفحة التي لا تجتازها لا تُنشر.')));
  }

  // Admin settingsStorage adapted: status + plan usage, no R2 keys
  // (platform storage is the named super-admin exclusion).
  // GET/PUT /api/app/settings/storage.
  async function settingsStorage(main) {
    const raw = await api('GET', '/api/app/settings/storage');
    const s = unwrapSettings(raw, 'storage');
    const out = h('div');
    const ready = s.ready != null ? s.ready : (s.effective ? s.effective.ready : true);
    const used = s.used != null ? s.used : (s.usage && s.usage.media_items);
    const limit = s.limit != null ? s.limit : limitsOf().media_items;
    main.appendChild(h('div', { class: 'card' }, h('div', { class: 'nx-row' }, h('h2', null, 'حالة التخزين'), h('span', { class: 'spacer' }), badge(ready ? 'active' : 'suspended')),
      h('p', { class: 'small text-secondary' }, ready
        ? 'جاهز للرفع: صورك ومقاطعك وملفاتك محفوظة في مكتبة الصور والمقاطع على تخزين المنصة، وروابطها تعمل على صفحتك.'
        : 'غير مضبوط: لا يمكن رفع الملفات من مكتبة الصور والمقاطع حتى تُهيأ المنصة.'),
      used != null ? h('div', null, h('h3', null, 'استهلاك باقتك'), usageBar(used, limit)) : null,
      s.bytes != null ? h('p', { class: 'small muted' }, `حجم ملفاتك: ${num(Math.round(s.bytes / 104857.6) / 10)} ميغابايت`) : null,
      h('div', { class: 'row' }, h('a', { class: 'btn', href: '#/media' }, icon('photo'), 'فتح مكتبة الصور والمقاطع'),
        h('a', { class: 'btn', href: '#/plan' }, icon('award'), 'الباقة والوحدات'))));
    const retention = h('input', { type: 'number', min: 1, max: 365, class: 'ltr', value: s.orphan_retention_days != null ? s.orphan_retention_days : 30 });
    const autoDelete = h('input', { type: 'checkbox', checked: s.auto_delete_orphans !== false });
    main.appendChild(h('form', { class: 'card', onsubmit: (e) => { e.preventDefault();
      saveSettings('storage', { orphan_retention_days: Number(retention.value), auto_delete_orphans: autoDelete.checked }, out, 'حُفظت'); } },
      h('h2', null, 'الملفات اليتيمة'), out,
      h('p', { class: 'small muted' }, 'الملف الذي لا يرتبط بأي صفحة أو محتوى حي يصير يتيماً. يُحذف تلقائياً بعد مدة الاحتفاظ، ويصلك تنبيه قبل الحذف بسبعة أيام. الملف المعروض في أي صفحة حية لا يُحذف أبداً.'),
      fld('مدة الاحتفاظ بالملف اليتيم (أيام)', retention, 'الافتراضي 30 يوماً'),
      h('label', { class: 'check' }, autoDelete, h('span', null, 'حذف الملفات اليتيمة تلقائياً بعد مدة الاحتفاظ')),
      h('button', { class: 'btn primary', type: 'submit' }, 'حفظ')));
  }

  // Admin settingsEmail + settingsEmailCustomers adapted to the tenant
  // sender identity (platform Resend key is super-admin only): status
  // card, sender form, customer-messaging card, latest email events,
  // new-request notice. Contracts: GET/PUT /api/app/settings/email,
  // GET /api/app/settings/email-events, POST /api/app/settings/email/test.
  async function settingsEmail(main) {
    const raw = await api('GET', '/api/app/settings/email');
    const s = unwrapSettings(raw, 'email');
    const out = h('div');
    const st = s.status || raw.status || {};
    const configured = st.configured != null ? st.configured : !!s.configured;
    main.appendChild(h('div', { class: 'card' }, h('div', { class: 'nx-row' }, h('h2', null, 'حالة الإرسال'), h('span', { class: 'spacer' }), badge(configured ? 'active' : 'suspended')),
      h('p', { class: 'small text-secondary' }, configured
        ? `مفعّل${st.sent != null ? ` · أُرسل ${st.sent} · فشل ${st.failed || 0}` : ''}`
        : 'غير مفعّل: الإشعارات داخل اللوحة تعمل، ورسائل البريد لا تُرسل حتى تُهيأ المنصة.'),
      st.lastError ? h('div', { class: 'msg err small' }, st.lastError.reason || st.lastError) : null));
    const senderName = h('input', { type: 'text', value: s.sender_name || '', placeholder: tenantOf().name || '' });
    const from = h('input', { type: 'text', class: 'ltr', value: s.from || '', placeholder: s.effective_from || '' });
    const reply = h('input', { type: 'email', class: 'ltr', value: s.reply_to || '', placeholder: 'hello@example.sa' });
    main.appendChild(h('form', { class: 'card', onsubmit: async (e) => { e.preventDefault();
      const body = { sender_name: senderName.value.trim(), reply_to: reply.value.trim() };
      if ('from' in s || from.value.trim()) body.from = from.value.trim();
      if (await act(() => api('PUT', '/api/app/settings/email', body), 'حُفظت', out)) route(); } },
      h('h2', null, 'هوية المرسل'), out,
      h('p', { class: 'small muted' }, 'يظهر اسم منشأتك مرسلاً لرسائلك لعملائك، وردودهم تصل إلى بريد الرد. عنوان الإرسال نفسه من نطاق المنصة الموثّق حتى لا ترتد رسائلك.'),
      h('div', { class: 'nx-grid2' }, fld('اسم المرسل', senderName), fld('الرد إلى (اختياري)', reply)),
      'from' in s ? fld('المرسل', from, 'من نطاق موثّق في مزوّد الإرسال') : null,
      h('div', { class: 'nx-row' }, h('button', { class: 'btn primary', type: 'submit' }, 'حفظ'),
        h('button', { class: 'btn', type: 'button', onclick: async () => { const r = await act(() => api('POST', '/api/app/settings/email/test', {}), null, out); if (r) toast(r.ok ? `أُرسلت رسالة اختبار إلى ${r.to}` : `فشل الإرسال: ${r.error}`, !r.ok); } }, icon('send'), 'إرسال رسالة اختبار'))));
    await settingsEmailCustomers(main, s, configured);
  }
  async function settingsEmailCustomers(main, s, configured) {
    const out = h('div');
    const cf = h('input', { type: 'text', class: 'ltr', value: s.customer_from || '', placeholder: 'اسم منشأتك <hello@example.sa>' });
    const ia = h('input', { type: 'email', class: 'ltr', value: s.inbound_address || '', placeholder: 'requests@<your-id>.resend.app' });
    const hasInbound = 'inbound_address' in s || 'inbound_secret' in s;
    const sec = hasInbound ? secretInput(s.inbound_secret || { set: false }, 'mail.inbound_secret', 'whsec_...') : null;
    const url = h('input', { type: 'text', class: 'ltr', value: s.inbound_webhook_url || '', readonly: true });
    main.appendChild(h('form', { class: 'card', onsubmit: async (e) => { e.preventDefault();
      const body = { customer_from: cf.value.trim() };
      if (hasInbound) { body.inbound_address = ia.value.trim(); if (sec.value) body.inbound_secret = sec.value; }
      if (await act(() => api('PUT', '/api/app/settings/email', body), 'حُفظت', out)) route(); } },
      h('div', { class: 'nx-row' }, h('h2', null, 'مراسلة العملاء من صفحة الطلب'), h('span', { class: 'spacer' }),
        badge(configured ? 'active' : 'pending', configured ? 'الردود تصل للوحة' : 'استقبال الردود غير مكتمل')), out,
      h('ol', { class: 'steps small' },
        h('li', null, 'المرسل للعملاء: عنوان يظهر للعميل عند مراسلتك له من صفحة الطلب.'),
        h('li', null, 'ردود العملاء على رسائلك تصل إلى لوحتك داخل الطلب نفسه، فلا تحتاج فتح بريد خارجي لمتابعتها.'),
        hasInbound ? h('li', null, 'في مزوّد البريد أضف Webhook على الرابط أدناه واختر All events، ثم الصق Signing secret هنا.') : null),
      h('div', { class: 'nx-grid2' }, fld('المرسل للعملاء', cf, 'إن تُرك فارغاً يُستخدم المرسل العام'),
        hasInbound ? fld('عنوان استقبال الردود (Reply-To)', ia) : null),
      hasInbound && s.inbound_webhook_url ? fld('رابط Webhook (انسخه إلى مزوّد البريد)', url) : null,
      hasInbound ? fld('Signing secret للـ Webhook', sec, 'يُحفظ مشفّراً، ويُرفض أي رد غير موقّع') : null,
      h('div', { class: 'nx-row' }, h('button', { class: 'btn primary', type: 'submit' }, 'حفظ'),
        hasInbound && s.inbound_secret && s.inbound_secret.set ? h('button', { class: 'btn danger', type: 'button', onclick: async () => { if (confirm('حذف مفتاح توقيع الردود؟ لن تصل ردود العملاء بعدها.') && await act(() => api('PUT', '/api/app/settings/email', { clear_inbound_secret: true }), 'حُذف', out)) route(); } }, 'حذف المفتاح') : null)));
    const evs = await api('GET', '/api/app/settings/email-events?limit=25').catch(() => ({ items: [] }));
    const evItems = evs.items || evs.events || [];
    main.appendChild(h('div', { class: 'card' }, h('div', { class: 'nx-row' }, h('h2', null, 'آخر أحداث البريد'), h('span', { class: 'spacer' }), badge(evItems.length ? 'active' : 'pending', evItems.length ? 'الـ Webhook يعمل' : 'لم يصل أي حدث بعد')),
      h('p', { class: 'small text-secondary' }, 'كل حدث لبريد منشأتك (إرسال، وصول، فتح، ضغط رابط، ارتداد، رد عميل...). أحداث رسائل الطلبات تظهر أيضاً داخل الطلب نفسه.'),
      evItems.length ? h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, h('tr', null, ['الحدث', 'إلى / من', 'الموضوع', 'المصدر والروابط', 'الوقت'].map(x => h('th', null, x)))),
        h('tbody', null, evItems.map(e => h('tr', null, h('td', null, h('span', { class: 'dl' + (/bounced|failed|complained|suppressed/.test(e.type) ? ' bad' : /delivery_delayed|scheduled/.test(e.type) ? ' warn' : /opened|clicked|received/.test(e.type) ? ' seen' : /delivered/.test(e.type) ? ' ok' : '') }, e.label || e.type)),
          h('td', { class: 'small mono' }, e.recipient || '—'),
          h('td', { class: 'small' }, e.subject || '—',
            e.link ? h('div', { class: 'small muted ltr' }, icon('external-link'), ' ', e.link) : null,
            e.reason ? h('div', { class: 'small text-danger' }, e.reason, e.bounce_type ? ` (${e.bounce_type})` : '') : null),
          h('td', { class: 'small' }, h('div', { class: e.source && e.source.startsWith('unmatched') ? 'muted' : null }, e.source_label || '—'),
            h('div', { class: 'em-ev-links' },
              e.lead ? h('a', { href: `#/leads/${e.lead.id}` }, e.lead.name || e.lead.ref_code) : null,
              e.request ? h('a', { class: 'mono', href: `#/orders/${e.request.id}` }, e.request.ref_code) : null,
              e.message ? h('a', { href: `#/emails/${e.message.key}` }, 'الرسالة') : null,
              e.campaign && e.campaign.kind !== 'single' ? h('a', { href: `#/emails/campaigns/${e.campaign.id}` }, e.campaign.name) : null)),
          h('td', { class: 'small nowrap' }, fmtDate(e.at || e.created_at)))))))
        : h('p', { class: 'small muted' }, 'بعد ضبط البريد أرسل رسالة اختبار، وستظهر أحداثها هنا خلال ثوانٍ.')));
    const nr = await api('GET', '/api/app/notification-rules').catch(() => null);
    if (nr) {
      const rule = (nr.rules || []).find(x => x.event_type === 'request.received' && x.channel === 'email') || { roles: ['owner', 'admin'], emails: [], to_assigned: false, active: true };
      const no = h('div');
      const act1 = h('input', { type: 'checkbox', checked: rule.active });
      const extra = h('input', { type: 'text', class: 'ltr', value: (rule.emails || []).join(', '), placeholder: 'owner@example.sa, sales@example.sa' });
      const emailOn = nr.email ? nr.email.configured : configured;
      main.appendChild(h('div', { class: 'card' },
        h('div', { class: 'nx-row' }, h('h2', null, 'تنبيه الطلب الجديد بالبريد'), h('span', { class: 'spacer' }),
          badge(emailOn && rule.active ? 'active' : 'suspended', emailOn && rule.active ? 'يعمل' : 'لا يصل بريد')), no,
        h('p', { class: 'small text-secondary' }, emailOn
          ? `عند وصول طلب جديد يصلك بريد${nr.email && nr.email.from ? ` من ${nr.email.from}` : ''} فيه تفاصيل الطلب ورابطه، إضافة إلى إشعار داخل اللوحة.`
          : 'إرسال البريد غير مضبوط بعد: تنبيه الطلب الجديد يظهر داخل اللوحة فقط ولا يصلك بريد. اضبط إعدادات البريد أعلى هذه الصفحة ثم أرسل رسالة اختبار.'),
        h('p', { class: 'small text-secondary' }, 'المستلمون الأساسيون: أصحاب أدوار ', (rule.roles || []).map(r => STATUS_AR[r] || r).join('، ') || 'لا أحد',
          '. أضف بريدك الشخصي في العناوين الإضافية إن أردت وصول التنبيه إليه مباشرة.'),
        h('label', { class: 'form-check' }, act1, h('span', { class: 'form-check-label' }, 'إرسال بريد عند وصول طلب جديد')),
        fld('عناوين إضافية تستلم التنبيه (افصل بينها بفاصلة)', extra),
        h('div', { class: 'nx-row' }, h('button', { class: 'btn primary', type: 'button', onclick: async () => {
            if (await act(() => api('PUT', '/api/app/notification-rules', { event_type: 'request.received', channel: 'email', active: act1.checked,
              to_assigned: !!rule.to_assigned, roles: rule.roles || [], emails: extra.value.split(/[\s,]+/).filter(Boolean) }), 'حُفظت إعدادات التنبيه', no)) route();
          } }, 'حفظ'),
          h('a', { class: 'btn', href: '#/settings/notifications' }, 'كل قواعد الإشعارات'))));
    }
  }

  // Admin settingsLeads copy. GET/PUT /api/app/settings/leads-intake.
  async function settingsLeads(main) {
    if (!can('leads.read')) return main.appendChild(h('p', { class: 'muted' }, 'لا تملك صلاحية هذا القسم.'));
    const ls = unwrapSettings(await api('GET', '/api/app/settings/leads-intake'), 'leads-intake');
    const out4 = h('div');
    const numF = (k, min, max, dflt) => h('input', { type: 'number', min, max, value: ls[k] != null ? ls[k] : dflt });
    const f = { max_submissions_per_10min: numF('max_submissions_per_10min', 1, 100, 5), min_fill_ms: numF('min_fill_ms', 0, 30000, 3000),
      duplicate_window_days: numF('duplicate_window_days', 1, 365, ls.dedupe_days || 30), whatsapp_ref_days: numF('whatsapp_ref_days', 1, 365, 30) };
    main.appendChild(h('form', { class: 'card', onsubmit: (e) => { e.preventDefault();
      saveSettings('leads-intake', { ...Object.fromEntries(Object.entries(f).map(([k, el]) => [k, Number(el.value)])) }, out4, 'حُفظت'); } },
      h('h2', null, 'استقبال العملاء المحتملين'), out4,
      h('div', { class: 'grid2' }, fld('أقصى إرسال من نفس الشبكة كل 10 دقائق', f.max_submissions_per_10min, 'حماية من الإرسال المتكرر'), fld('أقل وقت لتعبئة النموذج (ملّي ثانية)', f.min_fill_ms, 'الأسرع منه يُعتبر آلياً'),
        fld('مدة دمج المكرر (أيام)', f.duplicate_window_days, 'نفس البريد أو الجوال خلالها يُضاف للسجل المفتوح'), fld('عمر مرجع واتساب (أيام)', f.whatsapp_ref_days, 'عند تسجيل المحادثة يدوياً')),
      can('settings.manage') ? h('button', { class: 'btn primary', type: 'submit' }, 'حفظ') : null));
  }

  // Admin settingsNotifications copy: reminder settings card, rules
  // matrix (event × channel, roles, assigned, emails, detail level),
  // email status, latest messages. Tenant roles owner/admin/staff.
  // Contracts: GET/PUT /api/app/notification-rules,
  // PUT /api/app/notification-reminder-settings,
  // GET /api/app/notification-deliveries.
  async function settingsNotifications(main) {
    if (!can('notifications.manage')) return main.appendChild(h('p', { class: 'muted' }, 'لا تملك صلاحية هذا القسم.'));
    const nr = await api('GET', '/api/app/notification-rules');
    const roles = (nr.roles || [{ key: 'owner', name: 'مالك المنشأة' }, { key: 'admin', name: 'مدير' }, { key: 'staff', name: 'فريق العمل' }])
      .map(r => (typeof r === 'string' ? { key: r, name: STATUS_AR[r] || r } : r));
    const EV = { 'request.received': 'طلب جديد من نموذج', 'request.reply': 'رد العميل على رسالة', 'request.stale': 'تذكير بمتابعة طلب', 'lead.stale': 'تذكير بمتابعة عميل محتمل', 'request.email_problem': 'رسالتنا للعميل لم تصل', 'lead.created': 'عميل محتمل جديد (يدوي)', 'lead.reply': 'رد العميل المحتمل على رسالة بريد', 'lead.email_problem': 'رسالتنا للعميل المحتمل لم تصل', 'lead.reminder': 'تذكير شخصي بمتابعة عميل محتمل', 'referral.registered': 'إحالة جديدة من مسوق', 'affiliate.registered': 'طلب انضمام مسوق جديد', 'command.done': 'اكتمل طلب من صفحة الأوامر', 'content.problem': 'مشكلة في تشغيل المحتوى أو نشره', 'content.review': 'محتوى ينتظر الاعتماد', 'executor.changed': 'تبديل منفّذ المحتوى', 'payment.recorded': 'دفعة جديدة', 'referral.successful': 'إحالة ناجحة', 'commission.created': 'عمولة جديدة', 'withdrawal.requested': 'طلب سحب جديد', 'withdrawal.approved': 'اعتماد طلب سحب', 'withdrawal.rejected': 'رفض طلب سحب', 'withdrawal.paid': 'صرف طلب سحب', 'withdrawal.cancelled': 'إلغاء طلب سحب', 'health.problem': 'مشكلة حالة صفحتي', 'order.created': 'طلب متجر جديد', 'order.paid': 'طلب مدفوع', 'booking.created': 'حجز جديد' };
    {
      const rs = nr.reminder_settings || { enabled: true, lead_idle_days: 7, request_new_business_days: 1, repeat_days: 1, max_reminders: 0 };
      const outR = h('div');
      const en = h('input', { type: 'checkbox', checked: rs.enabled !== false });
      const numR = (k, min, max) => h('input', { type: 'number', min, max, step: 1, value: rs[k] });
      const fR = { lead_idle_days: numR('lead_idle_days', 1, 365), request_new_business_days: numR('request_new_business_days', 1, 30),
        repeat_days: numR('repeat_days', 1, 365), max_reminders: numR('max_reminders', 0, 100) };
      main.appendChild(h('form', { class: 'card', onsubmit: (e) => { e.preventDefault();
        act(() => api('PUT', '/api/app/notification-reminder-settings', { enabled: en.checked,
          ...Object.fromEntries(Object.entries(fR).map(([k, el]) => [k, Number(el.value)])) }), 'حُفظت إعدادات التذكير', outR); } },
        h('h2', null, 'تذكيرات المتابعة التلقائية'), outR,
        h('p', { class: 'small muted' }, 'يُفحص كل دقيقة في أيام العمل (الأحد إلى الخميس). العميل المحتمل المفتوح بلا حركة أطول من مدة الخمول، أو حان موعد متابعته، والطلب الذي بقي «جديد» أطول من أيام العمل المحددة أو حان موعد متابعته، يرفع تذكيرًا واحدًا في اليوم كحد أقصى، ويتكرر بفاصل التكرار حتى الحد الأقصى لكل فترة خمول أو موعد. يتوقف التذكير عند التعامل مع السجل أو إغلاقه أو حذفه أو أرشفته، وتُلغى تذكيراته الشخصية وموعد متابعته عند الحذف أو الأرشفة. التذكير الشخصي الذي تضعه بنفسك على عميل محتمل يصلك مرة واحدة في موعده ولا تشمله هذه الإعدادات، وقواعد الإشعارات بالأسفل تحدد القناة والمستلمين.'),
        h('label', { class: 'check' }, en, h('span', null, 'تفعيل تذكيرات المتابعة التلقائية')),
        h('div', { class: 'grid2' },
          fld('خمول العميل المحتمل قبل التذكير (أيام)', fR.lead_idle_days, 'بلا أي حركة على السجل'),
          fld('بقاء الطلب «جديد» قبل التذكير (أيام عمل)', fR.request_new_business_days, 'الأحد إلى الخميس'),
          fld('الفاصل بين تكرار التذكير (أيام)', fR.repeat_days, '1 = مرة كل يوم عمل كحد أقصى'),
          fld('الحد الأقصى للتذكيرات لكل فترة', fR.max_reminders, '0 = بلا حد أقصى')),
        h('button', { class: 'btn primary', type: 'submit' }, 'حفظ إعدادات التذكير')));
    }
    const email = nr.email || {};
    const card = h('div', { class: 'card' }, h('h2', null, 'قواعد الإشعارات'),
      h('p', { class: 'small muted' }, 'لكل نوع إشعار قاعدة مستقلة: التفعيل، القناة (داخل اللوحة أو بريد)، الأدوار والمستلمون، ومستوى تفاصيل البريد (مفصّل يعرض كل البيانات، ومختصر يعرض العنوان والملخص وملاحظة مكان التفاصيل فقط). صيغة البريد موحدة بقالب منشأتك وبلا زر؛ آخر البريد ملاحظة تسمي القسم والصفحة.'),
      h('p', { class: 'small muted' }, email.configured ? `البريد مفعّل (المرسل: ${email.from}).` : ['البريد غير مفعّل بعد: الإشعارات داخل اللوحة تعمل، ورسائل البريد تُسجّل كـ «تخطي». ', h('a', { href: '#/settings/email' }, 'فعّل البريد')]));
    for (const ev of nr.event_types || []) for (const ch of ['in_app', 'email']) {
      const r = (nr.rules || []).find(x => x.event_type === ev && x.channel === ch) || { event_type: ev, channel: ch, roles: [], emails: [], to_assigned: false, active: false };
      const out5 = h('div');
      const act1 = h('input', { type: 'checkbox', checked: r.active });
      const toA = h('input', { type: 'checkbox', checked: r.to_assigned });
      const boxes = roles.map(x => ({ key: x.key, el: h('input', { type: 'checkbox', checked: (r.roles || []).includes(x.key) }), name: x.name || STATUS_AR[x.key] || x.key }));
      const emails = ch === 'email' ? h('input', { type: 'text', class: 'ltr', value: (r.emails || []).join(', '), placeholder: 'sales@example.sa, ...' }) : null;
      const detail = ch === 'email' ? h('select', null, h('option', { value: 'detailed', selected: (r.detail_level || 'detailed') === 'detailed' }, 'بريد مفصّل'), h('option', { value: 'summary', selected: r.detail_level === 'summary' }, 'بريد مختصر')) : null;
      card.appendChild(h('div', { class: 'rule' }, h('div', { class: 'row' }, h('strong', null, `${EV[ev] || ev} · ${ch === 'email' ? 'بريد' : 'داخل اللوحة'}`), h('span', { class: 'spacer' }), h('label', { class: 'check' }, act1, h('span', null, 'مفعّلة'))), out5,
        h('div', { class: 'row small' }, boxes.map(b => h('label', { class: 'check' }, b.el, h('span', null, b.name))), h('label', { class: 'check' }, toA, h('span', null, 'المسؤول عن العميل'))),
        emails ? h('label', { class: 'f' }, h('span', null, 'عناوين إضافية'), emails) : null,
        detail ? h('label', { class: 'f' }, h('span', null, 'مستوى تفاصيل البريد'), detail) : null,
        h('button', { class: 'btn sm', type: 'button', onclick: () => act(() => api('PUT', '/api/app/notification-rules', { event_type: ev, channel: ch, active: act1.checked, to_assigned: toA.checked,
          roles: boxes.filter(b => b.el.checked).map(b => b.key), detail_level: detail ? detail.value : 'detailed', emails: emails ? emails.value.split(/[\s,]+/).filter(Boolean) : [] }), 'حُفظت القاعدة', out5) }, 'حفظ')));
    }
    const deliveries = await api('GET', '/api/app/notification-deliveries').catch(() => null);
    const recent = (deliveries && (deliveries.items || deliveries.recent_emails)) || nr.recent_emails || [];
    if (recent.length) card.append(h('h3', null, 'آخر رسائل البريد'), h('table', null, h('tbody', null, recent.map(d => h('tr', null, h('td', { class: 'small' }, fmtDate(d.created_at)), h('td', { class: 'mono' }, d.recipient), h('td', null, d.type), h('td', null, d.status), h('td', { class: 'small muted' }, d.last_error || ''))))));
    main.appendChild(card);
  }

  // Admin settingsSecurity adapted: applied policy + always-on
  // protections; no dead 2FA requirement (tenant 2FA does not exist —
  // named honestly, no button). GET/PUT /api/app/settings/security
  // when present, else the applied defaults are shown read-only.
  async function settingsSecurity(main) {
    const raw = await api('GET', '/api/app/settings/security').catch(() => null);
    const s = raw ? unwrapSettings(raw, 'security') : {};
    const p = s.policy || s;
    const limits = s.limits || { idle_minutes: [15, 20160], lock_after: [3, 20], lock_minutes: [1, 1440] };
    const defaults = s.defaults || { idle_minutes: 720, lock_after: 5, lock_minutes: 15 };
    const out = h('div');
    const idle = h('input', { type: 'number', min: limits.idle_minutes[0], max: limits.idle_minutes[1], value: p.idle_minutes != null ? p.idle_minutes : defaults.idle_minutes, class: 'ltr' });
    const after = h('input', { type: 'number', min: limits.lock_after[0], max: limits.lock_after[1], value: p.lock_after != null ? p.lock_after : defaults.lock_after, class: 'ltr' });
    const mins = h('input', { type: 'number', min: limits.lock_minutes[0], max: limits.lock_minutes[1], value: p.lock_minutes != null ? p.lock_minutes : defaults.lock_minutes, class: 'ltr' });
    main.appendChild(h('form', { class: 'card', onsubmit: async (e) => { e.preventDefault();
      if (await act(() => api('PUT', '/api/app/settings/security', { idle_minutes: Number(idle.value), lock_after: Number(after.value), lock_minutes: Number(mins.value) }), 'حُفظت سياسة الأمان', out)) route(); } },
      h('h2', null, 'الضوابط'), out,
      h('p', { class: 'small muted' }, 'التحقق بخطوتين (2FA) متاح لكل عضو من صفحة حسابي والأمان، لكن لا يوجد إلزام به على مستوى المنشأة بعد. حماية حسابك: كلمة مرور قوية، وقفل مؤقت بعد المحاولات الفاشلة، وجلسات تقدر تنهيها من حسابك.'),
      h('div', { class: 'nx-grid2' }, fld('مهلة الخمول (بالدقائق)', idle, `تنتهي الجلسة بعد هذه المدة بلا نشاط. الافتراضي ${defaults.idle_minutes} (12 ساعة). الحد الأقصى المطلق للجلسة 14 يوماً.`),
        h('div')),
      h('div', { class: 'nx-grid2' }, fld('قفل الحساب بعد محاولات فاشلة', after, `الافتراضي ${defaults.lock_after}`), fld('مدة القفل الأولى (بالدقائق)', mins, `الافتراضي ${defaults.lock_minutes}. تتضاعف مع كل قفل تالٍ حتى 24 ساعة.`)),
      h('button', { class: 'btn primary', type: 'submit' }, 'حفظ')));
    main.appendChild(h('div', { class: 'card' }, h('h2', null, 'حمايات تعمل دائماً'),
      h('ul', { class: 'small mb-0' }, ['كلمات المرور مخزنة بخوارزمية bcrypt بكلفة 12، وتُرفض الكلمات الشائعة أو القصيرة.', 'الجلسة في كوكي محمي من السكربتات ومن الطلبات الخارجية، ويُخزَّن رمزها كبصمة SHA-256 فقط.',
        'حد لمحاولات الدخول لكل عنوان IP، وقفل مؤقت لكل حساب، وكل محاولة دخول ناجحة أو فاشلة في سجل التدقيق.', 'مفاتيح الدفع والبريد والتخزين مشفّرة بـ AES-256-GCM ولا تُعرض كاملة أبداً.',
        'سياسة أمان محتوى صارمة، ومنع عرض اللوحة داخل إطارات، وعدم تخزين ردود الـ API في أي ذاكرة مؤقتة.', 'التحقق من مصدر كل طلب تعديل، وفحص ملفات SVG المرفوعة من أي سكربت.'].map(t => h('li', null, ...bidiText(t))))));
  }

  // ---------- knowledge base (admin settingsKnowledge copy) ----------
  const KST = { approved: 'معتمدة', needs_confirmation: 'بانتظار التأكيد', retired: 'مستبعدة' };
  const KST_HINT = { approved: 'يستخدمها المساعد كحقيقة في الصفحات', needs_confirmation: 'لا تظهر كحقيقة حتى تعتمدها', retired: 'لا تُستخدم أبداً، وتبقى في السجل' };
  const KKIND = { company_profile: 'نبذة الشركة', brand_guidelines: 'صوت العلامة', contact: 'التواصل', service: 'خدمة', product: 'منتج أو حل', feature: 'ميزة',
    pricing: 'سعر', offer: 'عرض', industry: 'قطاع', persona: 'شريحة عملاء', integration: 'تكامل', certification: 'شهادة', case_study: 'من أعمالنا',
    customer_logo: 'شعار عميل', testimonial: 'رأي عميل', statistic: 'رقم', claim: 'تعهد أو حقيقة', faq: 'أسئلة شائعة', media_asset: 'وسائط' };
  const KSECTIONS = [
    ['company', 'الشركة والهوية والتواصل', 'من نحن، صوت العلامة، وقنوات التواصل الرسمية.', ['company_profile', 'brand_guidelines', 'contact']],
    ['services', 'الخدمات والحلول', 'ما تقدمه منشأتك: الخدمات، الحلول الجاهزة ومزاياها.', ['service', 'product', 'feature']],
    ['offers', 'الأسعار والعروض', 'أي سعر أو عرض يظهر في صفحة يجب أن يكون هنا ومعتمداً.', ['pricing', 'offer']],
    ['industries', 'القطاعات والجمهور', 'القطاعات التي تخدمها وشرائح العملاء.', ['industry', 'persona']],
    ['integrations', 'التكاملات والشهادات', 'الجهات والأنظمة التي تربط بها، وأي شهادة رسمية.', ['integration', 'certification']],
    ['work', 'أعمالنا وآراء العملاء', 'دراسات الحالة وشعارات العملاء وآراؤهم. لا تُذكر إلا بإذن.', ['case_study', 'customer_logo', 'testimonial']],
    ['stats', 'الأرقام والإحصاءات', 'كل رقم يظهر في صفحة يجب أن يكون معتمداً هنا مع تاريخه.', ['statistic']],
    ['claims', 'التعهدات والحقائق', 'ما تعد به العميل، وحقائق تنظيمية تستند إليها.', ['claim']],
    ['faq', 'الأسئلة الشائعة', 'إجابات معتمدة لأسئلة العملاء المتكررة.', ['faq']],
    ['media', 'الوسائط المعتمدة', 'صور وفيديوهات مسموح استخدامها.', ['media_asset']],
  ];
  const KLBL = { quote: 'نص الرأي', author: 'صاحب الرأي', role: 'المنصب', company: 'الجهة', permission: 'إذن النشر', value: 'الرقم', label: 'ماذا يقيس (عربي)', label_en: 'ماذا يقيس (إنجليزي)',
    as_of: 'حتى تاريخ / طريقة القياس', name: 'الاسم', logo: 'الشعار (رابط صورة)', client: 'العميل', title: 'العنوان', summary: 'الملخص (عربي)', summary_en: 'الملخص (إنجليزي)', link: 'رابط الصفحة',
    sector: 'القطاع', issuer: 'الجهة المانحة', text: 'وصف قصير (عربي)', text_en: 'وصف قصير (إنجليزي)', plan: 'الباقة', price: 'السعر', currency: 'العملة', period: 'المدة', features: 'ما تشمله (سطر لكل بند)',
    note: 'ملاحظة', url: 'رابط الصفحة', service: 'اسم الخدمة', hq: 'المقر', tagline: 'الشعار النصي', website: 'الموقع', services: 'الخدمات (سطر لكل خدمة)', positioning: 'الفكرة المحورية',
    email: 'البريد', phone: 'الهاتف', whatsapp: 'واتساب', city: 'المدينة', country: 'الدولة', hours_ar: 'ساعات العمل (عربي)', hours_en: 'ساعات العمل (إنجليزي)', response_time_ar: 'مدة الرد (عربي)',
    response_time_en: 'مدة الرد (إنجليزي)', contact_page_ar: 'صفحة التواصل (عربي)', contact_page_en: 'صفحة التواصل (إنجليزي)', audience: 'الجمهور', deliverables: 'المخرجات (سطر لكل بند)', pricing: 'التسعير',
    typical_duration: 'المدة المعتادة', engines: 'المحركات (سطر لكل بند)', gateways: 'الجهات (سطر لكل جهة)', sectors: 'القطاعات (سطر لكل قطاع)', base_url: 'رابط القسم', deadline: 'الموعد النهائي',
    deadline_type: 'نوع الموعد', threshold_sar: 'الحد بالريال', years: 'السنوات (سطر لكل سنة)', source_ar: 'المصدر (عربي)', window_days: 'المدة بالأيام', reply_sla: 'مدة الرد', stage_ar: 'المرحلة',
    permission_to_name_client: 'إذن ذكر اسم العميل', legal_name_needs_confirmation: 'الاسم القانوني يحتاج تأكيداً', commerce_url: 'رابط حلول التجارة', delivery_url: 'رابط منصة التوصيل',
    solutions_url: 'رابط الحلول', plate_market_url: 'رابط سوق اللوحات', items: 'الأسئلة' };
  const KFIELDS = { testimonial: ['quote', 'author', 'role', 'company', 'permission'], statistic: ['value', 'label', 'label_en', 'as_of'], customer_logo: ['name', 'logo'],
    case_study: ['client', 'title', 'summary', 'summary_en', 'sector', 'link'], certification: ['name', 'issuer'], integration: ['name', 'text', 'text_en', 'logo'],
    pricing: ['plan', 'price', 'currency', 'period', 'features', 'note'], offer: ['price'], service: ['service', 'url'], product: [], company_profile: ['name', 'tagline', 'positioning', 'hq', 'website', 'services'],
    contact: ['email', 'phone', 'whatsapp', 'city', 'hours_ar', 'hours_en'], faq: ['items'] };
  const KLONG = new Set(['quote', 'summary', 'summary_en', 'text', 'text_en', 'note']);
  const kbPreview = (e) => String(e.body || (e.data && (e.data.summary || e.data.text || e.data.label)) || '').replace(/\s+/g, ' ').trim();

  async function settingsKnowledge(main) {
    const [meta, list] = await Promise.all([api('GET', '/api/app/content/knowledge-meta'), api('GET', '/api/app/content/knowledge?status=all&limit=500')]);
    const items = list.items || [];
    const canW = can('knowledge.write'); const canA = can('knowledge.approve');
    const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    const f = { status: qs.get('status') || '', q: '' };
    const c = meta.counts || {};
    main.appendChild(h('div', { class: 'card gd-status' },
      h('div', { class: 'gd-status-top' }, h('div', null, h('div', { class: 'small muted' }, 'قاعدة المعرفة التسويقية'), h('div', { class: 'gd-ver' }, `${num(items.length)} معلومة عن منشأتك`),
        h('div', { class: 'small muted' }, 'يقرؤها المساعد قبل كتابة أي صفحة، مع دليل التصميم.')),
        h('div', { class: 'gd-counts' }, h('div', { class: 'gd-count kb-ok' }, h('b', null, num(c.approved || 0)), h('span', null, KST.approved)),
          h('div', { class: 'gd-count kb-wait' }, h('b', null, num(c.needs_confirmation || 0)), h('span', null, KST.needs_confirmation)),
          c.retired ? h('div', { class: 'gd-count off' }, h('b', null, num(c.retired)), h('span', null, KST.retired)) : null)),
      h('div', { class: 'kb-explain' },
        h('a', { class: 'kb-x', href: '#/blog?tab=guides' }, icon('clipboard-list'), h('span', null, h('b', null, 'دليل التصميم'), h('small', null, 'كيف يكتب المساعد ويصمم الصفحة: القواعد والأسلوب.'))),
        h('div', { class: 'kb-x on' }, icon('book'), h('span', null, h('b', null, 'قاعدة المعرفة (هنا)'), h('small', null, 'ماذا يقول عن منشأتك: الخدمات والأعمال والأرقام والأسعار.')))),
      h('p', null, 'فقط المعلومات ', h('b', null, 'المعتمدة'), ' تُستخدم كحقائق في الصفحات. أي رقم أو سعر أو رأي عميل أو اسم عميل غير معتمد هنا لا يظهر في أي صفحة. المساعد يقترح معلومات جديدة، وتبقى بانتظار تأكيدك حتى تعتمدها.'),
      h('ul', { class: 'gd-legend small' }, Object.keys(KST).map(k => h('li', null, h('span', { class: 'kb-tag ' + k }, KST[k]), ' ', KST_HINT[k])))));
    const search = h('input', { type: 'search', placeholder: 'ابحث في العناوين والنصوص…', 'aria-label': 'بحث', oninput: (e) => { f.q = e.target.value.trim().toLowerCase(); draw(); } });
    const chips = h('div', { class: 'kb-chips', role: 'group', 'aria-label': 'تصفية حسب الحالة' });
    const drawChips = () => {
      clear(chips);
      [['', 'الكل', items.length], ['needs_confirmation', KST.needs_confirmation, c.needs_confirmation || 0], ['approved', KST.approved, c.approved || 0], ['retired', KST.retired, c.retired || 0]].forEach(([v, l, n]) =>
        chips.appendChild(h('button', { type: 'button', class: 'kb-chip' + (f.status === v ? ' on' : ''), 'aria-pressed': String(f.status === v), onclick: () => { f.status = v; drawChips(); draw(); } }, l, h('span', null, num(n)))));
    };
    drawChips();
    main.appendChild(h('div', { class: 'card kb-bar' }, chips, h('div', { class: 'kb-bar-r' }, search,
      canW ? h('button', { class: 'btn primary', type: 'button', onclick: () => kbEdit({}, meta) }, icon('plus'), 'إضافة معلومة') : null)));
    const jump = h('nav', { class: 'kb-jump', 'aria-label': 'أقسام المعرفة' });
    main.appendChild(jump);
    const box = h('div'); main.appendChild(box);
    const out = h('div'); main.prepend(out);
    const bulk = async (keys, status, label) => {
      if (!confirm(`${label} (${num(keys.length)})؟`)) return;
      const r = await act(() => api('POST', '/api/app/content/knowledge-bulk/status', { keys, status }), null, out);
      if (r) { toast(status === 'approved' ? `اعتُمدت ${num(r.changed)} معلومة` : 'حُفظ'); route(); }
    };
    const setSt = async (e, status, msg) => { if (await act(() => api('POST', `/api/app/content/knowledge/${encodeURIComponent(e.key)}/status`, { status }), msg, out)) route(); };

    function entryRow(e) {
      const prev = kbPreview(e);
      const more = h('div', { class: 'kb-more' });
      return h('article', { class: 'kb-e kb-' + e.status },
        h('div', { class: 'kb-e-main' },
          h('div', { class: 'kb-e-top' }, h('span', { class: 'kb-tag ' + e.status }, KST[e.status]), h('span', { class: 'kb-kind' }, KKIND[e.kind] || e.kind),
            e.lang ? h('span', { class: 'kb-kind' }, e.lang === 'ar' ? 'عربي' : 'English') : null),
          h('h3', { class: 'kb-e-t', dir: 'auto' }, e.title),
          prev ? h('p', { class: 'kb-e-p', dir: 'auto' }, prev.length > 220 ? prev.slice(0, 220) + '…' : prev) : null,
          h('div', { class: 'kb-e-meta small muted' },
            e.source ? h('span', null, 'المصدر: ', /^https?:\/\//.test(e.source) ? h('a', { href: e.source, target: '_blank', rel: 'noopener', class: 'ltr', dir: 'ltr' }, e.source.replace(/^https?:\/\//, '').slice(0, 60)) : h('bdi', null, e.source)) : h('span', { class: 'kb-warn' }, 'بلا مصدر'),
            e.status === 'approved' && e.approved_by ? h('span', null, 'اعتمدها ', h('bdi', null, e.approved_by), ' · ', h('bdi', null, fmtDate(e.approved_at))) : h('span', null, 'آخر تعديل ', h('bdi', null, fmtDate(e.updated_at)))),
          more),
        h('div', { class: 'kb-e-act' },
          canA && e.status !== 'approved' ? h('button', { class: 'btn sm primary', type: 'button', onclick: () => setSt(e, 'approved', 'اعتُمدت') }, icon('check'), 'اعتماد') : null,
          canW ? h('button', { class: 'btn sm', type: 'button', onclick: () => kbEdit(e, meta) }, icon('pencil'), 'تعديل') : h('button', { class: 'btn sm', type: 'button', onclick: () => kbEdit(e, meta, true) }, icon('eye'), 'عرض'),
          h('button', { class: 'btn sm', type: 'button', onclick: () => kbHistory(e) }, icon('history'), 'السجل'),
          h('span', { class: 'kb-sp' }),
          canA && e.status === 'approved' ? h('button', { class: 'btn sm', type: 'button', title: 'تعود بانتظار التأكيد ولا تُستخدم حتى تعتمدها مجدداً', onclick: () => setSt(e, 'needs_confirmation', 'أُعيدت للمراجعة') }, icon('refresh'), 'إعادة للمراجعة') : null,
          canA && e.status !== 'retired' ? h('button', { class: 'btn sm danger', type: 'button', onclick: () => { if (confirm(`استبعاد «${e.title}»؟ لن يستخدمها المساعد ولن تظهر في الصفحات، وتبقى في السجل.`)) setSt(e, 'retired', 'استُبعدت'); } }, icon('eye-off'), 'استبعاد') : null));
    }
    function draw() {
      clear(box); clear(jump);
      const match = (e) => (!f.status || e.status === f.status) && (!f.q || [e.key, e.title, e.body, JSON.stringify(e.data || {})].join(' ').toLowerCase().includes(f.q));
      let shown = 0;
      KSECTIONS.forEach(([id, title, desc, kinds], si) => {
        const all = items.filter(e => kinds.includes(e.kind));
        const list = all.filter(match);
        if (!list.length) return;
        shown += list.length;
        const pending = all.filter(e => e.status === 'needs_confirmation');
        const ok = all.filter(e => e.status === 'approved').length;
        jump.appendChild(h('a', { href: '#kb-' + id, class: 'kb-jl', onclick: (ev) => { ev.preventDefault(); document.getElementById('kb-' + id).scrollIntoView({ behavior: 'smooth' }); } }, title, pending.length ? h('span', { class: 'kb-dot' }, num(pending.length)) : null));
        box.appendChild(h('section', { class: 'card gd-sec kb-sec', id: 'kb-' + id },
          h('div', { class: 'gd-sec-head' }, h('span', { class: 'gd-num' }, num(si + 1)), h('div', { class: 'kb-sec-t' }, h('h2', null, title), h('p', { class: 'small muted' }, desc)),
            h('div', { class: 'kb-sec-c small' }, h('span', { class: 'kb-tag approved' }, `${num(ok)} ${KST.approved}`), pending.length ? h('span', { class: 'kb-tag needs_confirmation' }, `${num(pending.length)} بالانتظار`) : null)),
          canA && pending.length ? h('div', { class: 'kb-sec-bulk' }, h('span', { class: 'small' }, `في هذا القسم ${num(pending.length)} معلومة بانتظار تأكيدك. راجعها، ثم اعتمدها دفعة واحدة إن كانت صحيحة.`),
            h('button', { class: 'btn sm primary', type: 'button', onclick: () => bulk(pending.map(e => e.key), 'approved', `اعتماد كل ما ينتظر في «${title}»`) }, icon('checks'), `اعتماد الكل (${num(pending.length)})`)) : null,
          h('div', { class: 'kb-list' }, list.map(entryRow)),
          canW ? h('button', { class: 'btn sm gd-add', type: 'button', onclick: () => kbEdit({ kind: kinds[0] }, meta) }, icon('plus'), `إضافة إلى «${title}»`) : null));
      });
      if (!shown) box.appendChild(h('div', { class: 'card muted' }, items.length ? 'لا نتائج بهذه التصفية.' : 'قاعدة المعرفة فارغة. أضف أول معلومة عن منشأتك.'));
    }
    draw();
  }

  function kbEdit(e, meta, readOnly) {
    const isNew = !e.key;
    const st = { key: e.key || '', kind: e.kind || 'service', lang: e.lang || '', title: e.title || '', body: e.body || '', source: e.source || '' };
    const orig = clone(e.data || {});
    const data = clone(orig);
    const ro = !!readOnly;
    const dataBox = h('div', { class: 'kb-data' });
    const schema = () => (meta.data_schemas || {})[st.kind] || null;
    const req = () => new Set((schema() && schema().required) || []);
    const lblOf = (k) => KLBL[k] || k.replace(/_/g, ' ');
    const setVal = (k, v) => { if (v === '' || v == null || (Array.isArray(v) && !v.length)) { if (orig[k] === null) data[k] = null; else delete data[k]; } else data[k] = v; };
    function input(k) {
      const v = data[k];
      if (k === 'items' && (Array.isArray(v) || st.kind === 'faq') && (!v || v.every(x => x && typeof x === 'object' && ('q' in x || 'a' in x)))) return qaEditor(k);
      if (typeof v === 'boolean') { const cb = h('input', { type: 'checkbox', checked: v, disabled: ro, onchange: (ev) => { data[k] = ev.target.checked; } }); return h('label', { class: 'check' }, cb, h('span', null, lblOf(k))); }
      if (v && typeof v === 'object' && !Array.isArray(v)) return fld(lblOf(k), h('pre', { class: 'gd-md ltr', dir: 'ltr' }, JSON.stringify(v, null, 2)), 'محفوظة كما هي (تُعدَّل عبر المساعد).');
      if (Array.isArray(v) && v.some(x => x && typeof x === 'object')) return fld(lblOf(k), h('pre', { class: 'gd-md ltr', dir: 'ltr' }, JSON.stringify(v, null, 2)), 'محفوظة كما هي (تُعدَّل عبر المساعد).');
      const isList = Array.isArray(v) || /\(سطر لكل/.test(KLBL[k] || '');
      const isNum = typeof v === 'number';
      const long = KLONG.has(k) || (typeof v === 'string' && v.length > 90);
      const ltr = /(_en$|^url$|link|logo|email|phone|whatsapp|website|_url$|^contact_page)/.test(k);
      const p = schema() && schema().properties && schema().properties[k];
      const attrs = { disabled: ro, dir: ltr ? 'ltr' : 'auto', maxlength: p && p.maxLength ? p.maxLength : undefined, class: ltr ? 'ltr' : undefined };
      let el;
      if (isList) el = h('textarea', { ...attrs, rows: Math.min(8, Math.max(3, (v || []).length + 1)), value: (v || []).join('\n'), oninput: (ev) => setVal(k, ev.target.value.split('\n').map(x => x.trim()).filter(Boolean)) });
      else if (long) el = h('textarea', { ...attrs, rows: 3, value: v == null ? '' : String(v), oninput: (ev) => setVal(k, ev.target.value) });
      else el = h('input', { ...attrs, type: isNum ? 'number' : 'text', value: v == null ? '' : String(v), oninput: (ev) => setVal(k, isNum && ev.target.value !== '' ? Number(ev.target.value) : ev.target.value) });
      const row = fld(lblOf(k), el, KLBL[k] ? null : h('span', { class: 'mono ltr' }, k), req().has(k));
      if (!ro && !(KFIELDS[st.kind] || []).includes(k) && !req().has(k)) row.appendChild(h('button', { class: 'btn sm gd-ib danger kb-rm', type: 'button', title: 'حذف هذا الحقل', 'aria-label': 'حذف هذا الحقل', onclick: () => { delete data[k]; drawData(); } }, icon('trash')));
      return row;
    }
    function qaEditor(k) {
      if (!Array.isArray(data[k])) data[k] = [];
      const arr = data[k];
      const wrap = h('div', { class: 'kb-qa' }, h('b', { class: 'small' }, 'الأسئلة والإجابات'));
      arr.forEach((it, i) => wrap.appendChild(h('div', { class: 'kb-qa-i' },
        h('input', { type: 'text', disabled: ro, value: it.q || '', placeholder: 'السؤال', 'aria-label': 'السؤال', dir: 'auto', oninput: (ev) => { it.q = ev.target.value; } }),
        h('textarea', { rows: 2, disabled: ro, value: it.a || '', placeholder: 'الإجابة', 'aria-label': 'الإجابة', dir: 'auto', oninput: (ev) => { it.a = ev.target.value; } }),
        ro ? null : h('button', { class: 'btn sm gd-ib danger', type: 'button', title: 'حذف السؤال', 'aria-label': 'حذف السؤال', onclick: () => { arr.splice(i, 1); drawData(); } }, icon('trash')))));
      if (!ro) wrap.appendChild(h('button', { class: 'btn sm gd-add', type: 'button', onclick: () => { arr.push({ q: '', a: '' }); drawData(); } }, icon('plus'), 'إضافة سؤال'));
      return wrap;
    }
    function drawData() {
      clear(dataBox);
      const main = [...new Set([...(KFIELDS[st.kind] || []), ...req()])];
      main.forEach(k => { if (!(k in data)) data[k] = k === 'items' ? [] : (KLBL[k] && /\(سطر لكل/.test(KLBL[k]) ? [] : ''); });
      if (main.length) dataBox.appendChild(h('div', { class: 'kb-fields' }, h('h3', { class: 'kb-h' }, 'تفاصيل ' + (KKIND[st.kind] || '')), main.map(input)));
      const rest = Object.keys(data).filter(k => !main.includes(k));
      const restBox = h('div', { class: 'kb-fields' }, h('h3', { class: 'kb-h' }, 'تفاصيل أخرى'), rest.map(input));
      if (!ro) {
        const nk = h('input', { type: 'text', class: 'ltr', dir: 'ltr', placeholder: 'field_name', pattern: '[a-z][a-z0-9_]*', 'aria-label': 'اسم الحقل بالإنجليزية' });
        restBox.appendChild(h('div', { class: 'row kb-addf' }, nk, h('button', { class: 'btn sm', type: 'button', onclick: () => { const k = nk.value.trim(); if (!/^[a-z][a-z0-9_]{0,40}$/.test(k)) { toast('اسم الحقل بالإنجليزية الصغيرة، مثل: launch_date', true); return; } if (!(k in data)) data[k] = ''; drawData(); } }, icon('plus'), 'إضافة حقل')));
      }
      if (rest.length || !ro) dataBox.appendChild(restBox);
    }
    const kindSel = h('select', { disabled: ro, onchange: (ev) => { st.kind = ev.target.value; drawData(); } }, KSECTIONS.map(([, t, , kinds]) => h('optgroup', { label: t }, kinds.map(k => h('option', { value: k }, KKIND[k])))));
    kindSel.value = st.kind;
    const langSel = h('select', { disabled: ro, onchange: (ev) => { st.lang = ev.target.value; } }, h('option', { value: '' }, 'اللغتين (أو بلا لغة)'), h('option', { value: 'ar' }, 'عربي فقط'), h('option', { value: 'en' }, 'English فقط'));
    langSel.value = st.lang;
    const keyIn = h('input', { type: 'text', class: 'ltr', dir: 'ltr', required: true, maxlength: 120, pattern: '[a-z0-9]+([._\\-][a-z0-9]+)*', placeholder: 'service.my-service', value: st.key, oninput: (ev) => { st.key = ev.target.value.trim(); } });
    const fit = (ta) => { if (!ta.isConnected) return; ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight + 2, 420)}px`; };
    const bodyTa = h('textarea', { rows: 5, disabled: ro, maxlength: 4000, dir: 'auto', value: st.body, class: 'kb-body', oninput: (ev) => { st.body = ev.target.value; fit(ev.target); } });
    const approve = h('input', { type: 'checkbox', checked: isNew ? false : e.status === 'approved' });
    const note = h('input', { type: 'text', maxlength: 300, placeholder: 'ما الذي غيّرته؟ (اختياري، يظهر في السجل)' });
    drawData();
    const body = [
      ro ? null : h('p', { class: 'small muted' }, 'اكتب كما تتكلم. ما تكتبه هنا يقرؤه المساعد حرفياً قبل كتابة أي صفحة.'),
      h('div', { class: 'kb-grid' }, fld('نوع المعلومة', kindSel, null, true), fld('اللغة', langSel)),
      fld('العنوان', h('input', { type: 'text', required: true, disabled: ro, maxlength: 200, dir: 'auto', value: st.title, oninput: (ev) => { st.title = ev.target.value; } }), 'جملة تلخص المعلومة، مثل: ملكية الكود للعميل بالكامل.', true),
      fld('النص الكامل', bodyTa, 'التفاصيل كما يجب أن يفهمها المساعد. لا تكتب أرقاماً أو وعوداً غير مؤكدة.'),
      dataBox,
      fld('المصدر', h('input', { type: 'text', disabled: ro, maxlength: 300, dir: 'auto', value: st.source, oninput: (ev) => { st.source = ev.target.value; } }), 'من أين جاءت؟ رابط صفحة، عقد، موافقة عميل…'),
      isNew ? fld('المعرّف', keyIn, 'بالإنجليزية الصغيرة، لا يتغير بعد الحفظ. يستخدمه المساعد للإشارة إلى المعلومة.', true) : h('p', { class: 'small muted' }, 'المعرّف: ', h('span', { class: 'mono ltr', dir: 'ltr' }, st.key)),
      ro ? null : (can('knowledge.approve') ? h('label', { class: 'check kb-approve' }, approve, h('span', null, h('b', null, 'معتمدة كحقيقة'), h('small', { class: 'muted' }, ' تحققت من صحتها، ويستخدمها المساعد في الصفحات فوراً. إن ألغيت التحديد تُحفظ بانتظار التأكيد.')))
        : h('p', { class: 'small muted' }, 'ستُحفظ بانتظار التأكيد حتى يعتمدها من يملك الصلاحية.')),
      ro ? null : fld('ملاحظة التعديل', note),
    ];
    requestAnimationFrame(() => fit(bodyTa));
    if (isNew && !st.key) { const pre = { company_profile: 'company', brand_guidelines: 'brand', case_study: 'case', statistic: 'stat', customer_logo: 'logo' }; keyIn.value = st.key = (pre[st.kind] || st.kind.replace(/_/g, '-')) + '.'; kindSel.addEventListener('change', () => { if (/^[a-z-]+\.$/.test(keyIn.value)) keyIn.value = st.key = (pre[st.kind] || st.kind.replace(/_/g, '-')) + '.'; }); }
    if (ro) return dialog(e.title, body, async () => true, 'إغلاق');
    const dlg = dialog(isNew ? 'معلومة جديدة' : 'تعديل معلومة', body, async () => {
      const clean = {};
      Object.entries(data).forEach(([k, v]) => {
        if (k === 'items' && Array.isArray(v)) { const q = v.filter(x => !(x && typeof x === 'object' && 'q' in x && !String(x.q || '').trim() && !String(x.a || '').trim())); if (q.length || orig[k]) clean[k] = q; return; }
        if (v === '' || (Array.isArray(v) && !v.length && !Array.isArray(orig[k]))) return;
        clean[k] = v;
      });
      const r = await api('POST', '/api/app/content/knowledge', { key: st.key, kind: st.kind, lang: st.lang || undefined, title: st.title, body: st.body || undefined, source: st.source || undefined, data: clean, approve: approve.checked, note: note.value || undefined });
      toast(r.status === 'approved' ? 'حُفظت ومعتمدة' : 'حُفظت بانتظار التأكيد'); route(); return r;
    }, 'حفظ');
    dlg.classList.add('kb-dlg');
    return dlg;
  }

  const KACT = { import: 'نقطة البداية', create: 'أُضيفت', update: 'عُدّلت', approved: 'اعتُمدت', needs_confirmation: 'أُعيدت للمراجعة', retired: 'استُبعدت', restore: 'استُرجعت' };
  async function kbHistory(e) {
    const x = await act(() => api('GET', `/api/app/content/knowledge/${encodeURIComponent(e.key)}/history`)); if (!x) return;
    const canRestore = can('knowledge.write');
    const view = (s) => h('div', { class: 'kb-snap' }, h('div', null, h('span', { class: 'kb-tag ' + s.status }, KST[s.status]), ' ', h('span', { class: 'kb-kind' }, KKIND[s.kind] || s.kind)),
      h('b', { dir: 'auto' }, s.title), s.body ? h('p', { class: 'small', dir: 'auto' }, s.body) : null,
      Object.keys(s.data || {}).length ? h('ul', { class: 'small kb-snap-d' }, Object.entries(s.data).map(([k, v]) => h('li', null, h('b', null, KLBL[k] || k, ': '), h('span', { dir: 'auto' }, Array.isArray(v) ? v.map(i => (i && typeof i === 'object' ? (i.q ? `${i.q} ← ${i.a || ''}` : JSON.stringify(i)) : i)).join('، ') : (v && typeof v === 'object' ? JSON.stringify(v) : String(v)))))) : null,
      s.source ? h('div', { class: 'small muted' }, 'المصدر: ', h('bdi', null, s.source)) : null);
    dialog(`سجل التغييرات: ${e.title}`, [
      h('p', { class: 'small muted' }, 'كل تعديل أو اعتماد أو استبعاد يُحفظ هنا ولا يُحذف. الاسترجاع يحفظ نسخة جديدة ولا يمسح ما قبلها.'),
      h('ol', { class: 'kb-hist' }, (x.revisions || []).map((r, i) => h('li', null,
        h('div', { class: 'kb-hist-h' }, h('span', { class: 'gd-num' }, num(r.rev)), h('b', null, KACT[r.action] || r.action), h('span', { class: 'small muted' }, h('bdi', null, r.created_by), ' · ', h('bdi', null, fmtDate(r.created_at))),
          i === 0 ? h('span', { class: 'kb-tag approved' }, 'الحالية') : null),
        r.note ? h('div', { class: 'small muted' }, r.note) : null,
        h('details', null, h('summary', { class: 'small' }, 'عرض المحتوى'), view(r.snapshot),
          canRestore && i > 0 ? h('button', { class: 'btn sm', type: 'button', onclick: async () => {
            if (!confirm(`استرجاع النسخة ${r.rev}؟ تُحفظ كنسخة جديدة${r.snapshot.status === 'approved' && can('knowledge.approve') ? '' : '، بانتظار التأكيد'}.`)) return;
            if (await act(() => api('POST', `/api/app/content/knowledge/${encodeURIComponent(e.key)}/revisions/${r.rev}/restore`, {}), `استُرجعت النسخة ${r.rev}`)) { document.querySelectorAll('dialog').forEach(d => d.close()); route(); }
          } }, icon('refresh'), 'استرجاع هذه النسخة') : null)))),
    ], async () => true, 'إغلاق');
  }

  // Admin viewTracking copy. Tenant contracts: GET
  // /api/app/tracking/config, POST /api/app/tracking/policy,
  // POST /api/app/tracking/parameters, PUT /api/app/tracking/settings.
  async function viewTracking() {
    dirtyCheck = null;
    const cfg = await api('GET', '/api/app/tracking/config');
    const main = shell('إعدادات التتبع والإسناد', null, null);
    const policies = cfg.policies || [{ version: 1, window_days: cfg.attribution_days || 90, is_current: true, created_by: '', created_at: null, note: '' }];
    const cur = policies.find(p => p.is_current) || policies[0];
    const out = h('div');
    const days = h('input', { type: 'number', min: 1, max: 365, value: cur.window_days });
    const note = h('input', { type: 'text', placeholder: 'سبب التغيير (يُسجّل)' });
    main.appendChild(h('div', { class: 'card' }, h('h2', null, 'سياسة إسناد المسوقين'), out,
      h('p', null, `السياسة الحالية: الإصدار ${cur.version} · أول لمسة صحيحة (First Valid Touch) · ${cur.window_days} يوم.`),
      h('p', { class: 'small muted' }, 'تغيير المدة يُنشئ إصداراً جديداً يطبق على الإحالات الجديدة فقط. الإحالات القائمة تحتفظ بسياستها (لا أثر رجعي).'),
      h('p', { class: 'small muted' }, 'العمولة تبقى لأول إحالة كما هي تمامًا. «آخر مصدر قبل الشراء» قراءة تحليلية فقط تراها في التحليلات ← المصادر والحملات، ولا يغيّر الإسناد ولا مدته ولا عمولة أحد.'),
      h('a', { class: 'btn sm', href: '#/analytics?tab=sources' }, 'عرض قراءة آخر مصدر قبل الشراء'),
      can('settings.manage') ? h('div', { class: 'row' }, h('label', { class: 'f' }, h('span', null, 'مدة الإسناد بالأيام'), days), h('label', { class: 'f spacer' }, h('span', null, 'السبب'), note),
        h('button', { class: 'btn', type: 'button', onclick: async () => { if (Number(days.value) === cur.window_days) return toast('نفس المدة الحالية'); if (confirm(`إنشاء سياسة جديدة بمدة ${days.value} يوم للإحالات الجديدة؟`) && await act(() => api('POST', '/api/app/tracking/policy', { window_days: Number(days.value), note: note.value }), 'أُنشئت سياسة جديدة', out)) route(); } }, 'حفظ كإصدار جديد')) : null,
      h('table', null, h('thead', null, h('tr', null, ['الإصدار', 'المدة', 'بواسطة', 'التاريخ', 'ملاحظة'].map(t => h('th', null, t)))),
        h('tbody', null, policies.map(p => h('tr', null, h('td', null, p.version, p.is_current ? [' ', badge('active')] : null), h('td', null, p.window_days), h('td', { class: 'small' }, p.created_by), h('td', { class: 'small' }, fmtDate(p.created_at)), h('td', { class: 'small' }, p.note || '')))))));
    const st = clone(cfg.settings || {}); const out2 = h('div');
    const S8 = { type: 'object', properties: { session_minutes: { type: 'integer', minimum: 5, maximum: 240, description: 'مدة عدم النشاط التي تنهي الزيارة' },
      suspicious_clicks_per_hour: { type: 'integer', minimum: 3, maximum: 1000, description: 'عدد نقرات نفس الكود من نفس الشبكة خلال ساعة قبل اعتبارها مشبوهة' },
      visitor_cookie_days: { type: 'integer', minimum: 30, maximum: 395, description: 'مدة ملف تعريف الزائر (first-party)' } } };
    main.appendChild(h('div', { class: 'card' }, h('h2', null, 'إعدادات التتبع'), out2, field(S8, 'settings', () => st, (v) => { Object.keys(st).forEach(k => delete st[k]); Object.assign(st, v || {}); }),
      can('settings.manage') ? h('button', { class: 'btn primary', type: 'button', onclick: () => act(() => api('PUT', '/api/app/tracking/settings', st), 'حُفظت', out2) }, 'حفظ') : null));
    const out3 = h('div');
    const key = h('input', { type: 'text', class: 'ltr', placeholder: 'مثال: ad_set' }); const desc = h('input', { type: 'text', placeholder: 'الوصف' });
    const standard = cfg.standard_parameters || { utm: [], click_ids: [] };
    main.appendChild(h('div', { class: 'card' }, h('h2', null, 'معاملات تتبع مخصصة'), h('p', { class: 'small muted' }, `المعاملات القياسية مفعلة دائماً: ${[...(standard.utm || []), ...(standard.click_ids || []), 'ref'].join('، ')}. أي معامل آخر لا يُسجّل إلا إذا أضفته هنا.`), out3,
      h('table', null, h('tbody', null, (cfg.parameters || []).map(p => h('tr', null, h('td', { class: 'mono' }, p.key), h('td', null, p.description || ''), h('td', null, p.active ? badge('active') : badge('retired')),
        h('td', null, p.active && can('tracking.write') ? h('button', { class: 'btn sm danger', type: 'button', onclick: async () => { if (await act(() => api('POST', '/api/app/tracking/parameters', { action: 'deactivate', key: p.key }), 'أُوقف', out3)) route(); } }, 'إيقاف') : null))))),
      can('tracking.write') ? h('div', { class: 'row' }, key, desc, h('button', { class: 'btn', type: 'button', onclick: async () => { if (await act(() => api('POST', '/api/app/tracking/parameters', { action: 'upsert', key: key.value, description: desc.value }), 'أُضيف', out3)) route(); } }, 'إضافة')) : null));
    main.appendChild(h('div', { class: 'card small muted' }, 'الخصوصية: لا بصمة أجهزة. الزائر الذي يرفض التتبع (أو يرسل Global Privacy Control) لا يُعطى معرفاً ولا تُسجل له إحالة. حذف ملفات التعريف يجعله زائراً جديداً.'));
  }

  // Admin viewUsers adapted to tenant roles (owner/admin/staff):
  // create/invite dialog, edit name/password/role/status, lock/unlock,
  // roles & permissions table. No 2FA — labelled honestly, no dead
  // button. Contracts: GET /api/app/team, POST /api/app/team/invites,
  // PUT /api/app/team/members/:id, DELETE /api/app/team/invites/:id.
  const TENANT_ROLES = [
    { key: 'owner', name: 'مالك المنشأة', permissions: ['كل شيء: الفوترة والباقة، الفريق والأدوار، الإعدادات والمفاتيح، المالية، المحتوى والعمليات'] },
    { key: 'admin', name: 'مدير', permissions: ['كل شيء عدا فوترة الاشتراك: الفريق، الإعدادات والمفاتيح، المالية، المحتوى والعمليات'] },
    { key: 'staff', name: 'فريق العمل', permissions: ['العمليات اليومية: الطلبات والعملاء والمحتوى حسب وحدات الباقة، دون الإعدادات والمفاتيح والفوترة'] },
  ];
  async function viewUsers() {
    dirtyCheck = null;
    const d = await api('GET', '/api/app/team');
    const members = d.users || d.members || [], invites = d.invites || [];
    const myRole = S.me.user && S.me.user.role;
    const canManage = ['owner', 'admin'].includes(myRole);
    const out = h('div');
    function userDialog(u) {
      const name = h('input', { type: 'text', required: !!u, value: u ? u.name : '', placeholder: u ? '' : 'يكتبه العضو عند قبول الدعوة' });
      const email = h('input', { type: 'email', class: 'ltr', required: !u, value: u ? u.email : '', readonly: u ? true : null });
      const pw = h('input', { type: 'password', autocomplete: 'new-password', minlength: 10, placeholder: u ? 'اتركها فارغة بدون تغيير' : 'يضعها العضو بنفسه عند قبول الدعوة', readonly: u ? null : true });
      const status = h('select', null, [['active', 'نشط'], ['disabled', 'معطّل']].map(([v, l]) => h('option', { value: v }, l)));
      if (u) status.value = ['active', 'disabled'].includes(u.status) ? u.status : 'active';
      const roleSel = h('select', null, TENANT_ROLES.filter(r => myRole === 'owner' || r.key !== 'owner')
        .map(r => h('option', { value: r.key }, `${r.name} (${r.key})`)));
      roleSel.value = u ? u.role : 'staff';
      dialog(u ? 'تعديل مستخدم' : 'مستخدم جديد', [h('label', { class: 'f' }, h('span', null, 'الاسم'), name), h('label', { class: 'f' }, h('span', null, 'البريد'), email),
        h('label', { class: 'f' }, h('span', null, 'كلمة المرور (10 أحرف على الأقل، ليست شائعة)'), pw),
        u ? h('label', { class: 'f' }, h('span', null, 'الحالة'), status) : null,
        h('fieldset', null, h('legend', null, 'الأدوار'), h('label', { class: 'f' }, h('span', null, 'الدور'), roleSel)),
        u ? null : h('p', { class: 'small muted' }, 'تصل الدعوة بالبريد إن كان مهيأ، ويظهر لك رابطها دائماً للنسخ والمشاركة بنفسك. الرابط يُستخدم مرة واحدة.')],
      async () => {
        if (u) {
          const body = { name: name.value, status: status.value, role: roleSel.value, ...(pw.value ? { password: pw.value } : {}) };
          const r = await api('PUT', `/api/app/team/members/${u.id}`, body);
          toast('حُفظ'); route(); return r;
        }
        const r = await api('POST', '/api/app/team/invites', { email: email.value, role: roleSel.value });
        clear(out).appendChild(h('div', { class: 'alert info' },
          h('b', null, r.mail_sent ? 'أُرسلت الدعوة بالبريد. ' : 'رابط الدعوة جاهز للنسخ والمشاركة. '),
          r.note_ar ? h('span', null, r.note_ar + ' ') : null,
          h('div', { class: 'mono token-box', dir: 'ltr' }, r.invite_link),
          copyBtn(r.invite_link, 'نسخ رابط الدعوة'),
          h('div', { class: 'small' }, `تنتهي صلاحية الرابط في ${fmtDay(r.invite && r.invite.expires_at)} ويُستخدم مرة واحدة.`)));
        toast('أُنشئت الدعوة.'); return r;
      });
    }
    const main = shell('المستخدمون والأدوار', null, canManage ? [h('button', { class: 'btn primary', type: 'button', onclick: () => userDialog(null) }, icon('plus'), 'مستخدم جديد')] : null);
    main.appendChild(out);
    if (!canManage) main.appendChild(h('div', { class: 'alert info' },
      'أنت عضو بصلاحية فريق العمل؛ دعوة الأعضاء وتغيير الأدوار للمالك والمديرين.'));
    main.appendChild(h('table', null, h('thead', null, h('tr', null, ['المستخدم', 'الأدوار', 'الحالة', 'أُنشئ', ''].map(t => h('th', null, t)))),
      h('tbody', null, members.map(u => h('tr', null, h('td', null, u.name || '—', h('div', { class: 'mono' }, u.email)),
        h('td', null, h('span', { class: 'badge' }, STATUS_AR[u.role] || u.role)),
        h('td', null, badge(u.status === 'disabled' ? 'suspended' : u.status), ' ',
          u.mfa_enabled ? h('span', { class: 'badge bg-green-lt' }, icon('shield-check'), '2FA')
            : h('span', { class: 'badge bg-yellow-lt' }, 'بدون 2FA'),
          u.locked_until && new Date(u.locked_until) > new Date() ? h('span', { class: 'badge bg-red-lt' }, icon('lock'), 'مقفل مؤقتاً') : null),
        h('td', { class: 'small' }, fmtDate(u.created_at || u.last_login_at)),
        h('td', null, canManage && (myRole === 'owner' || u.role !== 'owner') ? h('div', { class: 'nx-row' }, h('button', { class: 'btn sm', type: 'button', onclick: () => userDialog(u) }, 'تعديل'),
          u.mfa_enabled && S.me.user && u.id !== S.me.user.id ? h('button', { class: 'btn sm', type: 'button', title: 'لمن فقد جواله وتطبيق المصادقة', onclick: async () => { if (confirm(`إعادة ضبط التحقق بخطوتين لـ ${u.email}؟ سيُطلب منه تفعيله من جديد، وستُنهى جلساته الحالية.`) && await act(() => api('POST', `/api/app/team/members/${u.id}/reset-2fa`), 'أُعيد ضبط التحقق بخطوتين', out)) route(); } }, 'إعادة ضبط 2FA') : null,
          u.locked_until && new Date(u.locked_until) > new Date() ? h('button', { class: 'btn sm', type: 'button', onclick: async () => { if (await act(() => api('PUT', `/api/app/team/members/${u.id}`, { locked_until: null, unlock: true }), 'فُتح الحساب', out)) route(); } }, 'فتح القفل')
            : u.status === 'active' ? h('button', { class: 'btn sm', type: 'button', onclick: async () => { if (confirm(`قفل حساب ${u.email}؟ لن يقدر على الدخول حتى تفتحه.`) && await act(() => api('PUT', `/api/app/team/members/${u.id}`, { status: 'disabled' }), 'قُفل الحساب', out)) route(); } }, 'قفل')
            : h('button', { class: 'btn sm', type: 'button', onclick: async () => { if (await act(() => api('PUT', `/api/app/team/members/${u.id}`, { status: 'active' }), 'فُتح الحساب', out)) route(); } }, 'فتح القفل')) : null))))));
    if (invites.length) {
      main.appendChild(h('h2', null, 'الدعوات'));
      main.appendChild(h('table', null, h('thead', null, h('tr', null, ['البريد', 'الدور', 'الحالة', 'تنتهي', ''].map(t => h('th', null, t)))),
        h('tbody', null, invites.map(i => h('tr', null, h('td', { class: 'mono' }, i.email),
          h('td', null, h('span', { class: 'badge' }, STATUS_AR[i.role] || i.role)), h('td', null, badge(i.state)),
          h('td', { class: 'small' }, fmtDay(i.expires_at)),
          h('td', null, i.state === 'pending' && canManage
            ? h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
              if (await act(() => api('DELETE', `/api/app/team/invites/${i.id}`), 'أُلغيت الدعوة', out)) route();
            } }, 'إلغاء الدعوة') : null))))));
    }
    main.appendChild(h('h2', null, 'الأدوار وصلاحياتها'));
    main.appendChild(h('table', null, h('tbody', null, TENANT_ROLES.map(r => h('tr', null, h('td', null, h('strong', null, r.name), h('div', { class: 'mono' }, r.key)), h('td', { class: 'small' }, r.permissions.join('، ')))))));
  }
  const viewTeam = viewUsers;

  // Admin viewAccount copy: 2FA card first (QR enrolment, recovery
  // codes, disable/regenerate), password, sessions; the tenant-only
  // بياناتي card stays last. No tenant-wide require-2FA policy exists,
  // so enrolment is voluntary (named in security settings).
  function uaLabel(ua) {
    const u = String(ua || ''); if (!u) return 'غير معروف';
    const os = /iPhone|iPad/.test(u) ? 'iOS' : /Android/.test(u) ? 'Android' : /Mac OS X/.test(u) ? 'macOS' : /Windows/.test(u) ? 'Windows' : /Linux/.test(u) ? 'Linux' : '';
    const br = /Edg\//.test(u) ? 'Edge' : /Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : 'متصفح';
    return `${br}${os ? ' · ' + os : ''}`;
  }
  async function viewAccount() {
    dirtyCheck = null;
    const d = await api('GET', '/api/app/account');
    const sec = await api('GET', '/api/app/account/security');
    const u = d.user || (S.me && S.me.user) || {};
    const sessions = sec.sessions || [];
    const m = sec.mfa || { enabled: false, recovery_codes_left: 0 };
    const main = shell('حسابي والأمان', null, null);
    // two-factor
    const mfaOut = h('div');
    const mfaCard = h('div', { class: 'card' }, h('div', { class: 'nx-row' }, h('h2', null, 'التحقق بخطوتين (2FA)'), h('span', { class: 'spacer' }), badge(m.enabled ? 'active' : 'suspended')), mfaOut);
    if (m.enabled) {
      const pw = h('input', { type: 'password', autocomplete: 'current-password' }); const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, class: 'ltr', placeholder: '123456' });
      mfaCard.append(h('p', { class: 'small text-secondary' }, `مفعّل منذ ${fmtDate(m.enabled_at)}. رموز الاسترداد المتبقية: ${m.recovery_codes_left} من 10.`),
        h('div', { class: 'nx-grid2' }, fld('كلمة المرور', pw), fld('رمز من التطبيق', code)),
        h('div', { class: 'nx-row' },
          h('button', { class: 'btn', type: 'button', onclick: async () => { const r = await act(() => api('POST', '/api/app/account/2fa/recovery-codes', { password: pw.value, code: code.value }), null, mfaOut); if (r) showCodes(r.recovery_codes); } }, 'رموز استرداد جديدة'),
          h('button', { class: 'btn danger', type: 'button', onclick: async () => { if (confirm('إيقاف التحقق بخطوتين يضعف حماية حسابك. متأكد؟') && await act(() => api('POST', '/api/app/account/2fa/disable', { password: pw.value, code: code.value }), 'أُوقف التحقق بخطوتين', mfaOut)) route(); } }, 'إيقاف')));
    } else {
      mfaCard.append(h('p', { class: 'small text-secondary' }, 'يحمي حسابك حتى لو تسرّبت كلمة المرور: يُطلب رمز من تطبيق مصادقة (Google Authenticator، Microsoft Authenticator، 1Password…) عند كل دخول.'),
        h('button', { class: 'btn primary', type: 'button', onclick: startSetup }, icon('shield-lock'), 'تفعيل التحقق بخطوتين'));
    }
    main.appendChild(mfaCard);
    async function startSetup() {
      const r = await act(() => api('POST', '/api/app/account/2fa/setup'), null, mfaOut); if (!r) return;
      const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, required: true, class: 'ltr code-input', placeholder: '123456' });
      dialog('تفعيل التحقق بخطوتين', [h('ol', { class: 'steps small' }, h('li', null, 'افتح تطبيق المصادقة في جوالك وامسح الرمز.'), h('li', null, 'أدخل الرمز المكوّن من 6 أرقام الذي يظهر في التطبيق.')),
        h('div', { class: 'qr-box' }, h('img', { src: r.qr, alt: 'رمز QR لإضافة الحساب إلى تطبيق المصادقة', width: 220, height: 220 })),
        h('details', { class: 'small' }, h('summary', null, 'لا تستطيع المسح؟ أدخل المفتاح يدوياً'), h('code', { class: 'ltr d-block mt-2 user-select-all' }, r.secret.replace(/(.{4})/g, '$1 ').trim())),
        fld('رمز التحقق', code)],
        async () => { const x = await api('POST', '/api/app/account/2fa/enable', { code: code.value.trim() }); S.me = await api('GET', '/api/saas/me').catch(() => S.me); setTimeout(() => showCodes(x.recovery_codes, true), 50); return x; }, 'تفعيل');
    }
    function showCodes(codes, first) {
      const txt = codes.join('\n');
      dialog(first ? 'تم التفعيل: احفظ رموز الاسترداد' : 'رموز الاسترداد الجديدة', [h('div', { class: 'msg notice' }, 'كل رمز يُستخدم مرة واحدة للدخول إذا فقدت جوالك. احفظها في مكان آمن الآن: لن تظهر مرة أخرى. الرموز القديمة لم تعد تعمل.'),
        h('pre', { class: 'codes ltr user-select-all' }, txt), h('button', { class: 'btn', type: 'button', onclick: () => copy(txt) }, icon('copy'), 'نسخ')], async () => { route(); return {}; }, 'حفظتها');
    }

    const pOut = h('div');
    const pwField = (autocomplete) => {
      const inp = h('input', { type: 'password', autocomplete, required: true, minlength: autocomplete === 'new-password' ? 10 : null });
      return { inp, el: inp };
    };
    const cur = pwField('current-password'), nw = pwField('new-password'), nw2 = pwField('new-password');
    main.appendChild(h('form', { class: 'card', onsubmit: async (e) => { e.preventDefault();
      if (nw.inp.value !== nw2.inp.value) { clear(pOut).appendChild(h('div', { class: 'msg err' }, 'كلمتا المرور غير متطابقتين')); return; }
      const r = await act(() => api('POST', '/api/app/settings/password', { current_password: cur.inp.value, new_password: nw.inp.value }), null, pOut);
      if (r) { toast(`تغيّرت كلمة المرور${r.other_sessions_ended ? ` وأُنهيت ${r.other_sessions_ended} جلسة أخرى` : ''}`); route(); } } },
      h('h2', null, 'كلمة المرور'), pOut, fld('كلمة المرور الحالية', cur.el),
      h('div', { class: 'nx-grid2' }, fld('الجديدة', nw.el, '10 أحرف على الأقل، ليست شائعة، ولا تحتوي اسم بريدك'), fld('تأكيد الجديدة', nw2.el)),
      h('button', { class: 'btn primary', type: 'submit' }, 'تغيير كلمة المرور')));
    const others = sessions.filter(x => !x.current).length;
    const sOut = h('div');
    main.appendChild(h('div', { class: 'card raw' }, h('div', { class: 'card-header' }, h('h2', { class: 'card-title' }, 'الجلسات النشطة'), h('span', { class: 'spacer' }),
      others ? h('button', { class: 'btn sm danger', type: 'button', onclick: async () => { if (await act(() => api('POST', '/api/app/account/sessions/revoke-others', {}), 'أُنهيت الجلسات الأخرى', sOut)) route(); } }, 'إنهاء كل الجلسات الأخرى') : null),
      sOut,
      h('table', null, h('thead', null, h('tr', null, ['الجهاز', 'آخر نشاط', 'بدأت', ''].map(t => h('th', null, t)))),
        h('tbody', null, sessions.length ? sessions.map(x => h('tr', null, h('td', { class: 'small' }, uaLabel(x.ua || x.user_agent || x.device), x.current ? h('span', { class: 'badge bg-green-lt ms-1' }, 'هذه الجلسة') : null),
          h('td', { class: 'small' }, fmtDate(x.last_seen_at)), h('td', { class: 'small' }, fmtDate(x.created_at)),
          h('td', null, x.current ? null : h('button', { class: 'btn sm', type: 'button', onclick: async () => { if (await act(() => api('DELETE', `/api/app/account/sessions/${x.id}`), 'أُنهيت الجلسة', sOut)) route(); } }, 'إنهاء'))))
          : h('tr', null, h('td', { colspan: 4, class: 'muted' }, 'لا جلسات ظاهرة. جلستك الحالية هي الوحيدة.'))))));
    const nameOut = h('div');
    const nameIn = h('input', { type: 'text', required: true, value: u.name || '' });
    main.appendChild(h('form', { class: 'card', onsubmit: async (e) => { e.preventDefault();
      if (await act(() => api('PUT', '/api/app/account', { name: nameIn.value }), 'حُفظ اسمك', nameOut)) {
        S.me = await api('GET', '/api/saas/me').catch(() => S.me); route();
      } } },
      h('h2', null, 'بياناتي'), nameOut,
      h('p', { class: 'small muted' }, `بريدك: ${u.email || ''} · دورك: ${STATUS_AR[u.role] || u.role || ''} · صفحة منشأتك: ${pageUrl()}`),
      fld('الاسم', nameIn),
      h('div', { class: 'nx-row' }, h('button', { class: 'btn primary', type: 'submit' }, 'حفظ الاسم'),
        h('button', { class: 'btn danger', type: 'button', onclick: logout }, icon('logout'), 'تسجيل الخروج'))));
  }

  // ---------- audit (admin viewAudit / toolCallCard copy) ----------
  const CHANNEL_AR = { mcp: 'مساعد MCP', admin: 'اللوحة', api: 'API', system: 'النظام', public: 'عام', app: 'اللوحة' };
  const AUD_E = { auth: 'الحساب', user: 'مستخدم', payment: 'دفعة', payout: 'صرف', lead: 'عميل محتمل', request: 'طلب', affiliate: 'مسوق', affiliate_group: 'مجموعة مسوقين', commission: 'عمولة', commission_rule: 'قاعدة عمولة',
    landing_page: 'صفحة هبوط', landing: 'صفحة هبوط', landing_hub: 'واجهة الصفحات', landing_category: 'تصنيف', site: 'صفحة موقع', form: 'نموذج', tracking_link: 'رابط تتبع', settings: 'الإعدادات', api_token: 'مفتاح وصول',
    webhook: 'Webhook', notification_rule: 'قاعدة إشعار', opportunity: 'فرصة', referral: 'إحالة', media: 'وسائط', attribution_policy: 'سياسة الإسناد', customer: 'عميل',
    content_guide: 'تعليمات المحتوى', content_item: 'عنصر محتوى', content_run: 'تشغيل محتوى', content_stream: 'قسم محتوى', content: 'محتوى', withdrawal: 'طلب سحب',
    invoice: 'فاتورة', knowledge_entry: 'عنصر معرفة', email_campaign: 'حملة بريد', campaign: 'حملة', ai_job: 'مهمة ذكاء اصطناعي', db_backup: 'نسخة احتياطية',
    affiliate_contract: 'عقد مسوق', affiliate_terms: 'شروط التسويق بالعمولة', blog_key: 'مفتاح مدونة', landing_guide: 'دليل صفحات الهبوط', media_asset: 'ملف وسائط',
    pricing_service: 'خدمة تسعير', tenant: 'منشأة مشتركة', saas_plan: 'باقة اشتراك', plan: 'باقة', setting: 'إعداد', site_page: 'صفحة موقع', tracking_parameter: 'معامل تتبع', webhook_endpoint: 'Webhook',
    order: 'طلب متجر', booking: 'حجز', product: 'منتج', service: 'خدمة', subscription: 'اشتراك', team_member: 'عضو فريق', invite: 'دعوة', domain: 'دومين' };
  const AUD_V = { login: 'تسجيل دخول', logout: 'تسجيل خروج', confirm: 'تأكيد', record: 'تسجيل', convert: 'تحويل لعميل', update: 'تعديل', create: 'إنشاء', status: 'تغيير الحالة', publish: 'نشر', email: 'رسالة للعميل',
    note: 'ملاحظة', save: 'حفظ', delete: 'حذف', approve: 'اعتماد', reverse: 'عكس', adjust: 'تعديل مبلغ', recalculate: 'إعادة احتساب', review: 'مراجعة', fail: 'فشل', archive: 'أرشفة', upsert: 'حفظ', revoke: 'إلغاء',
    secret_reveal: 'كشف مفتاح', secret_reveal_denied: 'محاولة كشف مفتاح مرفوضة', password_change: 'تغيير كلمة المرور', mfa_enable: 'تفعيل التحقق بخطوتين', mfa_disable: 'إيقاف التحقق بخطوتين', unlock: 'فك القفل',
    sessions_end: 'إنهاء الجلسات', code_change: 'تغيير الكود', code_retire: 'إيقاف كود', page_publish: 'نشر الصفحة', page_update: 'تعديل الصفحة', page_import: 'استيراد الصفحة', page_load: 'تحميل مسودة', page_restore: 'استعادة نسخة', duplicate: 'نسخ', rollback: 'استرجاع' };
  function auditLabel(code) { const [e, v] = String(code || '').split('.'); return AUD_V[v] ? `${AUD_V[v]} · ${AUD_E[e] || e}` : code; }
  function toolCallCard(a) {
    const entity = a.entity_type ? `${AUD_E[a.entity_type] || a.entity_type}${a.entity_id != null ? ' #' + a.entity_id : ''}` : '—';
    const detail = (a.before || a.after || (a.meta && Object.keys(a.meta).length))
      ? h('pre', { class: 'mono nx-tool-json', dir: 'ltr' }, JSON.stringify({ before: a.before, after: a.after, meta: a.meta }, null, 2)) : null;
    return h('details', { class: 'nx-tool' + (a.channel === 'mcp' ? ' is-assistant' : '') },
      h('summary', null,
        h('span', { class: 'nx-tool-ic' }, icon(a.channel === 'mcp' ? 'sparkles' : a.channel === 'system' ? 'server' : 'user')),
        h('b', { class: 'nx-tool-actor' }, a.actor_label || a.actor || '—'),
        h('span', { class: 'nx-tool-act' }, auditLabel(a.action)),
        h('span', { class: 'nx-tool-ent small muted' }, entity),
        h('span', { class: 'spacer' }),
        h('span', { class: 'small muted nx-tool-at' }, fmtDate(a.at || a.created_at)),
        icon('chevron-down', 'nx-tool-caret')),
      h('div', { class: 'nx-tool-body' },
        h('div', { class: 'small muted' }, `القناة: ${CHANNEL_AR[a.channel] || a.channel || '—'} · `, h('span', { class: 'mono', dir: 'ltr' }, a.action || '')),
        detail,
        a.entity_type
          ? h('a', { class: 'btn sm', href: `#/audit?entity_type=${encodeURIComponent(a.entity_type)}${a.entity_id != null ? '&entity_id=' + encodeURIComponent(a.entity_id) : ''}` }, icon('history'), 'كل أحداث هذا العنصر')
          : null));
  }
  function auditTable(items) {
    return h('table', null, h('thead', null, h('tr', null, ['الوقت', 'المنفذ', 'القناة', 'الإجراء', 'العنصر'].map(t => h('th', null, t)))),
      h('tbody', null, items.map(a => h('tr', null, h('td', { class: 'small' }, fmtDate(a.at || a.created_at)), h('td', { class: 'mono' }, a.actor_label || a.actor || '—'), h('td', null, CHANNEL_AR[a.channel] || a.channel || '—'),
        h('td', null, auditLabel(a.action), h('div', { class: 'mono small muted' }, a.action)), h('td', { class: 'small' }, a.entity_type ? `${AUD_E[a.entity_type] || a.entity_type} #${a.entity_id}` : '—',
          a.after || a.before ? h('details', null, h('summary', null, 'التفاصيل'), h('pre', { class: 'mono' }, JSON.stringify({ before: a.before, after: a.after, meta: a.meta }, null, 2))) : null)))));
  }
  async function viewAudit() {
    dirtyCheck = null;
    if (!can('audit.read')) { shell('سجل التدقيق', null, null, h('p', { class: 'muted' }, 'سجل التدقيق للمالك والمديرين.')); return; }
    const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    const list = await api('GET', '/api/app/audit?' + qs);
    const main = shell('سجل التدقيق', null, null);
    const type = h('input', { type: 'text', class: 'ltr', placeholder: 'entity_type مثل landing_page', value: qs.get('entity_type') || '' });
    const eid = h('input', { type: 'text', class: 'ltr', placeholder: 'entity_id', value: qs.get('entity_id') || '' });
    const q = h('input', { type: 'search', placeholder: 'ابحث بإجراء أو منفذ…', value: qs.get('q') || '', 'aria-label': 'بحث في سجل التدقيق' });
    main.appendChild(h('form', { class: 'card row', onsubmit: (e) => { e.preventDefault(); location.hash = '#/audit?' + new URLSearchParams(Object.entries({ entity_type: type.value, entity_id: eid.value, q: q.value, channel: qs.get('channel') || '' }).filter(([, v]) => v)); } }, type, eid, q, h('button', { class: 'btn', type: 'submit' }, 'تصفية')));
    main.appendChild(h('p', { class: 'small muted' }, 'السجل للإضافة فقط ولا يمكن تعديله أو حذفه. يظهر آخر 200 حدث، كل حدث بسطر واحد يفتح على تفاصيله.'));
    const slot = h('div'); let channel = qs.get('channel') || '';
    const items0 = list.items || itemsOf(list);
    const paintAudit = () => {
      const items = items0.filter(a => !channel || a.channel === channel);
      clear(slot).append(
        filterChips([['', 'الكل'], ['mcp', 'إجراءات المساعدين'], ['admin', 'اللوحة'], ['system', 'النظام'], ['api', 'API']]
          .map(([v, l]) => ({ label: l, active: channel === v,
            count: v ? items0.filter(a => a.channel === v).length : items0.length,
            onClick: () => { channel = v; paintAudit(); } })), 'تصفية سجل التدقيق حسب القناة'),
        items.length ? h('div', { class: 'nx-tools' }, items.map(toolCallCard))
          : emptyState('history', 'لا أحداث بهذه التصفية', 'جرّب قناة أخرى، أو امسح تصفية العنصر في الأعلى.'));
    };
    paintAudit(); main.appendChild(slot);
  }

  async function viewSettings(key) {
    dirtyCheck = null;
    const params = new URLSearchParams((location.hash.split('?')[1] || ''));
    const legacyMap = { identity: 'general', legacy: 'payments' };
    const wanted = key || legacyMap[params.get('g')] || params.get('g') || '';
    const items = settingsAllowed();
    if (!items.length) { settingsFrameKey = null; return shell('الإعدادات', null, h('p', { class: 'muted' }, 'لا تملك صلاحية أي قسم من الإعدادات.')); }
    if (wanted === 'claude') { location.replace('#/mcp'); return; }
    if (wanted === 'tokens') { location.replace('#/mcp?tab=mcp'); return; }
    const sec = items.find(x => x[0] === wanted) || items[0];
    if (!wanted || sec[0] !== wanted) { location.replace(`#/settings/${sec[0]}`); return; }
    settingsFrameKey = sec[0];
    const inline = (fn) => async () => { const m = shell(sec[1], null, null); await fn(m); };
    const fns = { storefront: inline((m) => settingsStorefront(m, 'identity')), activity: inline((m) => settingsStorefront(m, 'activity')), seo: inline((m) => settingsStorefront(m, 'seo')),
      general: inline(settingsGeneral), payments: inline(settingsPayments), leads: inline(settingsLeads),
      notifications: inline(settingsNotifications), email: inline(settingsEmail), storage: inline(settingsStorage),
      security: inline(settingsSecurity), knowledge: inline(settingsKnowledge),
      users: viewUsers, tracking: viewTracking, 'commission-rules': viewRules, integrations: viewIntegrations };
    try { await fns[sec[0]](); } finally { settingsFrameKey = null; }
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
        if (r.mfa_required) { renderMfaStep(remember.checked); return; }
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
  // Second login step when the member enabled 2FA (admin login parity):
  // the pending session cookie only completes here, within 10 minutes.
  function renderMfaStep(remember) {
    const out = h('div');
    const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', required: true, class: 'ltr code-input', placeholder: '123456' });
    const btn = h('button', { class: 'btn primary auth-btn', type: 'submit' }, 'تأكيد ودخول');
    const form = h('form', { novalidate: true, onsubmit: async (e) => {
      e.preventDefault(); clear(out);
      if (!code.value.trim()) { out.appendChild(errBox(new Error('أدخل رمز التحقق.'))); return; }
      btn.disabled = true; btn.textContent = 'جارٍ التحقق…';
      try {
        const r = await api('POST', '/api/saas/mfa', { code: code.value.trim(), remember });
        S.me = r.me || await api('GET', '/api/saas/me');
        location.hash = '#/'; route();
      } catch (err) {
        out.appendChild(errBox(err));
        btn.disabled = false; btn.textContent = 'تأكيد ودخول';
      }
    } }, out,
      fld('رمز التحقق بخطوتين', code, 'الرمز المكوّن من 6 أرقام من تطبيق المصادقة، أو رمز استرداد من رموزك المحفوظة.'),
      btn,
      h('p', { class: 'auth-alt' }, h('a', { href: '#/login' }, 'عودة لتسجيل الدخول')));
    authShell('التحقق بخطوتين', 'أدخل الرمز من تطبيق المصادقة لإكمال دخولك.', form);
    code.focus();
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
    '/reputation': viewReputation, '/verification': viewVerification, '/affiliates': viewAffiliates,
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
    [/^\/invoices\/(o?\d+)$/, viewInvoice],
    [/^\/payments\/(o?\d+)$/, viewPayment],
    [/^\/commissions\/(\d+)$/, viewCommission],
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
