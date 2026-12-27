/* NX Orbit subscriber panel at /app (multi-tenant SaaS).
 * Vanilla JS, no build step. DOM built with createElement/textContent only:
 * no server or user data is ever parsed as HTML.
 * API contract:
 *   POST /api/saas/register|login|logout, GET /api/saas/me,
 *   GET /api/saas/plans-public (optional; section hides gracefully),
 *   tenant sections under /api/app/* (dashboard, products, orders, bookings,
 *   booking-services, plans, content, settings, entitlements).
 * A module outside the tenant's plan answers 403 {code:'upgrade_required',
 * module}; the panel shows it locked with an upgrade prompt, never hidden. */
(() => {
  'use strict';
  const $app = document.getElementById('app');

  // Theme: light by default, dark via toggle, saved choice wins (admin pattern).
  const THEME_KEY = 'orbit-app-theme';
  const theme = () => { try { return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'; } catch (_) { return 'light'; } };
  const applyTheme = (t) => { document.documentElement.dataset.appTheme = t; document.documentElement.style.colorScheme = t; };
  applyTheme(theme());

  // ---------------- DOM helpers (same shape as admin.js) ----------------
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
  const groupDigits = (str) => { const [i, d] = String(str).split('.'); const neg = i.startsWith('-');
    const g = i.replace('-', '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + g + (d && !/^0+$/.test(d) ? '.' + d : ''); };
  // Saudi riyal: the official SAMA symbol (admin vendor sprite #riyal), never "SAR" letters.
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

  // ---------------- API ----------------
  class ApiError extends Error {
    constructor(j, status) { super((j && (j.error || j.message)) || `HTTP ${status}`);
      this.code = j && j.code; this.module = j && j.module; this.status = status; this.data = j; }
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
    upgrade_required: 'هذه الوحدة غير مفعلة في باقتك الحالية.',
    invalid_credentials: 'البريد أو كلمة المرور غير صحيحة.',
    slug_taken: 'هذا الرابط مستخدم من منشأة أخرى. جرّب رابطًا مختلفًا.',
    email_taken: 'هذا البريد مسجل من قبل. سجّل دخولك بدل إنشاء حساب جديد.',
    tenant_suspended: 'حساب منشأتك موقوف حاليًا. تواصل معنا لإعادة التفعيل.',
    limit_reached: 'وصلت إلى حد باقتك الحالي. رقِّ باقتك لإضافة المزيد.',
  };
  const errText = (e) => (e && ERR_AR[e.code]) || (e && e.message) || 'حدث خطأ غير متوقع. حاول مرة أخرى.';
  const errBox = (e) => h('div', { class: 'alert err', role: 'alert' }, errText(e));

  // Tolerant readers: the contract fixes the endpoints, list payloads may wrap
  // items under items/<section> or return the array itself.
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
    refunded: 'مسترد', attended: 'حضر', no_show: 'لم يحضر', expired: 'منتهي', open: 'مفتوح', closed: 'مغلق' };
  const statusBadge = (s) => {
    const tone = ['published', 'active', 'confirmed', 'completed', 'delivered', 'paid', 'attended'].includes(s) ? ' ok'
      : ['suspended', 'cancelled', 'canceled', 'failed', 'refunded', 'expired', 'no_show'].includes(s) ? ' bad'
      : ['draft', 'pending', 'awaiting_payment', 'trial', 'past_due', 'new'].includes(s) ? ' warn' : '';
    return h('span', { class: 'badge' + tone }, STATUS_AR[s] || s || '—');
  };

  // ---------------- modules & entitlements ----------------
  // Aliases keep the panel correct whichever canonical key the backend chose.
  const MODULES = [
    { key: 'services', label: 'الخدمات والمنتجات', icon: 'shopping-cart', href: '#/services',
      aliases: ['services', 'products', 'catalog', 'store', 'commerce'],
      desc: 'خدماتك ومنتجاتك بأسعارها وحالتها، تظهر لعملائك عند نشرها.' },
    { key: 'orders', label: 'الطلبات', icon: 'inbox', href: '#/orders',
      aliases: ['orders', 'requests', 'sales'],
      desc: 'طلبات عملائك وحالة الدفع والتنفيذ لكل طلب.' },
    { key: 'bookings', label: 'الحجوزات', icon: 'calendar', href: '#/bookings',
      aliases: ['bookings', 'booking', 'appointments'],
      desc: 'خدمات الحجز ومواعيد عملائك القادمة والسابقة.' },
    { key: 'plans', label: 'الاشتراكات', icon: 'repeat', href: '#/plans',
      aliases: ['plans', 'subscriptions', 'subscription', 'memberships'],
      desc: 'باقات اشتراك شهرية تعرضها على عملائك بسعر معلن.' },
    { key: 'content', label: 'المحتوى والمدونة', icon: 'book', href: '#/content',
      aliases: ['content', 'blog', 'articles'],
      desc: 'مقالاتك ومحتواك المنشور الذي يجلب عملاءك من البحث.' },
  ];
  const NAV = [
    [null, [{ href: '#/', label: 'نظرة عامة', icon: 'layout-dashboard' }]],
    ['منشأتك', MODULES],
    ['الحساب', [
      { href: '#/settings', label: 'الإعدادات', icon: 'settings' },
      { href: '#/plan', label: 'الباقة والوحدات', icon: 'award' },
    ]],
  ];
  const S = { me: null };
  const modulesOf = () => (S.me && S.me.entitlements && S.me.entitlements.modules) || {};
  // enabled: true/false when the backend named the module; null when it did not
  // (then the section loads and a 403 upgrade_required decides, honestly).
  function entitlement(mod) {
    const mods = modulesOf();
    for (const a of mod.aliases) {
      if (mods[a] != null) {
        const m = mods[a];
        return { enabled: typeof m === 'boolean' ? m : m.enabled !== false, limits: (m && m.limits) || {}, raw: m };
      }
    }
    return { enabled: Object.keys(mods).length ? false : null, limits: {}, raw: null };
  }
  const planName = () => {
    const p = S.me && S.me.tenant && S.me.tenant.plan;
    if (!p) return '—';
    return typeof p === 'string' ? p : (p.name_ar || p.name || p.slug || p.id || '—');
  };
  const usageOf = () => (S.me && S.me.usage) || {};
  const LIMIT_AR = { products: 'الخدمات والمنتجات', services: 'الخدمات', orders_month: 'طلبات الشهر',
    orders: 'الطلبات', bookings: 'الحجوزات', users: 'المستخدمون', plans: 'باقات الاشتراك',
    articles: 'المقالات', content: 'المحتوى', booking_services: 'خدمات الحجز' };
  function usageBar(used, limit) {
    if (limit == null || !(Number(limit) > 0)) return null;
    const pct = Math.min(100, Math.round((Number(used || 0) / Number(limit)) * 100));
    return h('div', null,
      h('div', { class: 'usage-bar', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100,
        'aria-label': `استخدمت ${num(used)} من ${num(limit)}` },
        h('i', { class: pct >= 100 ? 'full' : pct >= 80 ? 'near' : '', style: `width:${pct}%` })),
      h('div', { class: 'kpi-foot' }, `${num(used)} من ${num(limit)}`));
  }

  // ---------------- shell ----------------
  const closeNav = () => document.body.classList.remove('nav-open');
  function shell(title, lead, actions, ...content) {
    const cur = (location.hash || '#/').split('?')[0];
    const tenant = (S.me && S.me.tenant) || {};
    const nav = h('nav', { class: 'snav', 'aria-label': 'أقسام اللوحة' });
    for (const [group, links] of NAV) {
      if (group) nav.appendChild(h('div', { class: 'snav-h' }, group));
      for (const item of links) {
        const locked = item.aliases && entitlement(item).enabled === false;
        const on = cur === item.href;
        nav.appendChild(h('a', { href: item.href, class: 'snav-a' + (on ? ' on' : ''),
          'aria-current': on ? 'page' : null, onclick: closeNav,
          'aria-label': locked ? `${item.label} — غير مفعلة في باقتك` : null },
          icon(item.icon), h('span', null, item.label),
          locked ? h('span', { class: 'lock-chip' }, icon('lock'), 'ترقية') : null));
      }
    }
    const side = h('aside', { class: 'side', id: 'side' },
      h('a', { class: 'side-brand', href: '#/' }, h('span', { class: 'orb-mark', 'aria-hidden': 'true' }),
        h('span', null, h('b', null, tenant.name || 'NX Orbit'),
          h('small', null, tenant.slug ? `لوحة المشترك · ${tenant.slug}` : 'لوحة المشترك'))),
      nav,
      h('div', { class: 'side-foot' },
        h('a', { href: '/', target: '_blank', rel: 'noopener' }, icon('external-link'), h('span', null, 'عرض المتجر')),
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
      tenant.status === 'suspended'
        ? h('div', { class: 'alert warn', role: 'alert' },
            'حساب منشأتك موقوف حاليًا، فقد لا تعمل بعض الأقسام. تواصل معنا لإعادة التفعيل.')
        : null,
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
        'رقِّ باقتك لتفعيلها فورًا دون أن تفقد أي بيانات.'),
      h('div', { class: 'row', style: 'justify-content:center;margin-top:24px' },
        h('a', { class: 'btn primary', href: '#/plan' }, icon('award'), 'عرض الباقات والترقية'),
        h('a', { class: 'btn', href: '#/' }, 'عودة إلى نظرة عامة'))));
  }
  // Run a section loader; a 403 upgrade_required becomes the locked prompt,
  // a 401 returns to login, anything else is shown in place with a retry.
  async function section(mod, title, lead, actions, load) {
    if (mod && entitlement(mod).enabled === false) { lockedView(mod); return; }
    const main = shell(title, lead, actions);
    const sk = loading(main);
    try { const nodes = await load(main); sk.remove(); if (nodes) add(main, [].concat(nodes)); }
    catch (e) {
      sk.remove();
      if (e.status === 401) { S.me = null; renderAuth('login'); return; }
      if (e.code === 'upgrade_required' || e.status === 403) {
        const m = MODULES.find(x => x.aliases.includes(e.module)) || mod;
        if (m) { lockedView(m); return; }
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
  const statusSel = (v) => { const s = h('select', null,
      [['draft', 'مسودة — لا تظهر للعملاء'], ['published', 'منشورة — تظهر للعملاء'], ['archived', 'مؤرشفة']]
        .map(([k, l]) => h('option', { value: k }, l)));
    s.value = ['draft', 'published', 'archived'].includes(v) ? v : 'draft'; return s; };
  const slugify = (v) => String(v || '').toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

  // ---------------- auth ----------------
  async function logout() {
    try { await api('POST', '/api/saas/logout', {}); } catch (_) { /* session already gone */ }
    S.me = null; location.hash = '#/login'; renderAuth('login');
  }
  const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/;
  function renderAuth(mode, preset) {
    preset = preset || {};
    const err = h('div');
    const tab = (m, label) => h('button', { type: 'button', class: mode === m ? 'on' : '',
      'aria-pressed': mode === m ? 'true' : 'false',
      onclick: () => { location.hash = m === 'register' ? '#/register' : '#/login'; renderAuth(m, preset); } }, label);
    const card = h('div', { class: 'auth-card' },
      h('div', { class: 'auth-brand' }, h('span', { class: 'orb-mark', 'aria-hidden': 'true' }),
        h('span', null, h('b', null, 'NX Orbit'), h('small', null, 'لوحة المشترك — منشأتك في مدار واحد'))),
      h('div', { class: 'auth-tabs', role: 'group', 'aria-label': 'تسجيل الدخول أو إنشاء حساب' },
        tab('login', 'تسجيل الدخول'), tab('register', 'إنشاء حساب منشأة')),
      err);
    if (preset.plan) {
      const note = h('div', { class: 'alert info' },
        `اخترت باقة «${preset.plan}». أنشئ حساب منشأتك أولًا، ثم فعّل الباقة من قسم «الباقة والوحدات».`);
      card.appendChild(note);
      publicPlans().then((plans) => { // show the plan's Arabic name, not its slug
        const p = (plans || []).find((x) => x.slug === preset.plan);
        if (p && note.isConnected)
          note.textContent = `اخترت باقة «${p.name_ar || p.name || preset.plan}». أنشئ حساب منشأتك أولًا، ثم فعّل الباقة من قسم «الباقة والوحدات».`;
      }).catch(() => {});
    }
    const busy = (btn, on, label) => { btn.disabled = on; btn.textContent = on ? 'جارٍ الإرسال…' : label; };
    if (mode === 'login') {
      const email = h('input', { type: 'email', autocomplete: 'email', class: 'ltr', placeholder: 'name@company.sa', required: true });
      const pass = h('input', { type: 'password', autocomplete: 'current-password', class: 'ltr', required: true });
      const btn = h('button', { class: 'btn primary block', type: 'submit' }, 'دخول اللوحة');
      card.appendChild(h('form', { onsubmit: async (e) => {
        e.preventDefault(); clear(err); busy(btn, true, 'دخول اللوحة');
        try { await api('POST', '/api/saas/login', { email: email.value.trim(), password: pass.value });
          S.me = null; location.hash = '#/'; route(); }
        catch (ex) { err.appendChild(errBox(ex)); busy(btn, false, 'دخول اللوحة'); }
      } }, fld('البريد الإلكتروني', email), fld('كلمة المرور', pass), btn));
      card.appendChild(h('p', { class: 'auth-foot' }, 'ليس لديك حساب بعد؟ ',
        h('a', { href: '#/register' }, 'أنشئ حساب منشأتك')));
    } else {
      const biz = textIn('', 'مثال: شركة الأفق للخدمات');
      const slug = h('input', { type: 'text', class: 'ltr', placeholder: 'my-company', autocomplete: 'off', required: true });
      const slugHint = h('small', null, 'حروف إنجليزية صغيرة وأرقام وشرطات فقط، من 3 إلى 40 حرفًا. هذا رابط منشأتك الدائم، اختره بعناية.');
      const slugPrev = h('div', { class: 'slug-preview', hidden: true });
      let slugTouched = false;
      const checkSlug = () => {
        const v = slug.value.trim();
        slugPrev.hidden = !v;
        if (v) { clear(slugPrev).appendChild(h('span', null, 'رابط منشأتك: ',
          h('b', { class: 'mono' }, v))); }
        if (!v) { slugHint.className = ''; slugHint.textContent = 'حروف إنجليزية صغيرة وأرقام وشرطات فقط، من 3 إلى 40 حرفًا. هذا رابط منشأتك الدائم، اختره بعناية.'; }
        else if (v.length < 3) { slugHint.className = 'bad'; slugHint.textContent = 'الرابط قصير جدًا: 3 أحرف على الأقل.'; }
        else if (!SLUG_RE.test(v)) { slugHint.className = 'bad'; slugHint.textContent = 'غير صالح: حروف إنجليزية صغيرة وأرقام وشرطات بينها فقط، ولا يبدأ أو ينتهي بشرطة.'; }
        else { slugHint.className = 'good'; slugHint.textContent = 'رابط صالح الشكل. سنتأكد عند الإنشاء أنه غير مستخدم من منشأة أخرى.'; }
        return SLUG_RE.test(v) && v.length >= 3;
      };
      slug.addEventListener('input', () => { slugTouched = true;
        slug.value = slug.value.toLowerCase().replace(/\s+/g, '-'); checkSlug(); });
      biz.addEventListener('input', () => { if (!slugTouched) { slug.value = slugify(biz.value); checkSlug(); } });
      const name = textIn('', 'اسمك الكامل');
      const email = h('input', { type: 'email', autocomplete: 'email', class: 'ltr', placeholder: 'name@company.sa', required: true });
      const pass = h('input', { type: 'password', autocomplete: 'new-password', class: 'ltr', required: true, minlength: 8 });
      const btn = h('button', { class: 'btn primary block', type: 'submit' }, 'إنشاء حساب المنشأة');
      card.appendChild(h('form', { onsubmit: async (e) => {
        e.preventDefault(); clear(err);
        if (!biz.value.trim()) { err.appendChild(h('div', { class: 'alert err', role: 'alert' }, 'فضلًا أدخل اسم المنشأة.')); biz.focus(); return; }
        if (!checkSlug()) { err.appendChild(h('div', { class: 'alert err', role: 'alert' }, 'فضلًا صحّح رابط المنشأة قبل الإرسال.')); slug.focus(); return; }
        if (pass.value.length < 8) { err.appendChild(h('div', { class: 'alert err', role: 'alert' }, 'كلمة المرور 8 أحرف على الأقل.')); pass.focus(); return; }
        busy(btn, true, 'إنشاء حساب المنشأة');
        try {
          await api('POST', '/api/saas/register', { business_name: biz.value.trim(), slug: slug.value.trim(),
            email: email.value.trim(), password: pass.value, name: name.value.trim() });
          S.me = null; location.hash = preset.plan ? '#/plan' : '#/'; route();
          toast('أهلًا بك في NX Orbit. حساب منشأتك جاهز.');
        } catch (ex) { err.appendChild(errBox(ex)); busy(btn, false, 'إنشاء حساب المنشأة'); }
      } },
        fld('اسم المنشأة', biz),
        h('label', { class: 'f' }, h('span', null, 'رابط المنشأة (slug)'), slug, slugHint, slugPrev),
        fld('اسمك', name),
        fld('البريد الإلكتروني', email, 'ستسجّل دخولك بهذا البريد.'),
        fld('كلمة المرور', pass, '8 أحرف على الأقل.'),
        btn));
      card.appendChild(h('p', { class: 'auth-foot' }, 'لديك حساب من قبل؟ ',
        h('a', { href: '#/login' }, 'سجّل دخولك')));
    }
    clear($app).appendChild(h('div', { class: 'auth-wrap' },
      h('div', { class: 'auth-theme' }, themeToggleBtn()), card));
    document.title = (mode === 'register' ? 'إنشاء حساب منشأة' : 'تسجيل الدخول') + ' · NX Orbit';
    const first = card.querySelector('input'); if (first) first.focus();
  }

  // ---------------- overview ----------------
  async function viewOverview() {
    await section(null, 'نظرة عامة', 'ملخص منشأتك: أرقامك، باقتك، ووحداتك المفعلة والمقفلة.', null, async () => {
      const d = await api('GET', '/api/app/dashboard').catch((e) => {
        if (e.status === 401 || e.code === 'upgrade_required') throw e; return {}; });
      const stats = (d && (d.stats || d.usage || d)) || {};
      const usage = { ...usageOf(), ...stats };
      const tenant = S.me.tenant || {};
      const kpi = (ic, title, value, foot, href, bar) => h(href ? 'a' : 'div',
        { class: 'card kpi', href: href || null },
        h('div', { class: 'kpi-top' }, icon(ic), h('span', null, title)),
        h('div', { class: 'kpi-v' }, value),
        foot ? h('div', { class: 'kpi-foot' }, foot) : null, bar || null);
      const svcLimit = (entitlement(MODULES[0]).limits || {}).products;
      const cards = h('div', { class: 'kpi-grid' },
        kpi('shopping-cart', 'الخدمات والمنتجات', num(usage.products), 'منشورة ومسودات', '#/services',
          usageBar(usage.products, svcLimit)),
        kpi('inbox', 'طلبات هذا الشهر', num(usage.orders_month), 'طلبات عملائك', '#/orders'),
        kpi('calendar', 'الحجوزات', num(usage.bookings), 'حجوزات مسجلة', '#/bookings'),
        kpi('users', 'المستخدمون', num(usage.users), 'فريق منشأتك على اللوحة', '#/settings'));
      if (stats.revenue_month != null || stats.revenue != null)
        cards.appendChild(kpi('wallet', 'إيراد الشهر', moneyEl(stats.revenue_month != null ? stats.revenue_month : stats.revenue, stats.currency), 'حسب طلباتك المدفوعة', '#/orders'));
      const planCard = h('div', { class: 'card' },
        h('div', { class: 'row' }, h('h3', { style: 'margin:0' }, icon('award'), ' باقتك الحالية'),
          h('span', { class: 'spacer' }), statusBadge(tenant.status || 'active')),
        h('p', { style: 'margin-top:12px' }, h('b', null, planName()),
          tenant.slug ? h('span', { class: 'muted' }, ' · رابط منشأتك: ', h('span', { class: 'mono' }, tenant.slug)) : null),
        h('a', { class: 'btn', href: '#/plan' }, 'تفاصيل الباقة والوحدات والترقية'));
      const mods = h('div', null, h('h2', null, 'وحدات منشأتك'),
        h('div', { class: 'module-grid' }, MODULES.map((m) => {
          const ent = entitlement(m); const locked = ent.enabled === false;
          const limits = Object.entries(ent.limits || {}).filter(([, v]) => v != null);
          return h('div', { class: 'card module-card' + (locked ? ' locked' : '') },
            h('h3', null, icon(m.icon), m.label,
              h('span', { class: 'spacer' }),
              locked ? h('span', { class: 'badge lock' }, icon('lock'), 'غير مفعلة')
                : h('span', { class: 'badge ok' }, 'مفعلة')),
            h('p', null, m.desc),
            limits.length ? h('div', { class: 'small muted' },
              limits.map(([k, v]) => `${LIMIT_AR[k] || k}: حتى ${num(v)}`).join(' · ')) : null,
            locked ? h('a', { class: 'btn', href: '#/plan' }, icon('lock'), 'الترقية لتفعيلها')
              : h('a', { class: 'btn', href: m.href }, 'فتح القسم'));
        })));
      const recent = itemsOf(d, 'recent_orders', 'recent');
      const recentNode = recent.length ? h('div', null, h('h2', null, 'أحدث الطلبات'),
        dataTable(['الطلب', 'العميل', 'الإجمالي', 'الحالة', 'التاريخ'], recent.slice(0, 8).map((o) => h('tr', null,
          td('الطلب', h('b', { class: 'mono' }, o.ref_code || o.ref || o.id || '—')),
          td('العميل', o.customer_name || o.client_name || o.name || '—'),
          td('الإجمالي', moneyEl(priceOf(o), o.currency)),
          td('الحالة', statusBadge(o.status || o.payment_status)),
          td('التاريخ', fmtDate(o.created_at)))))) : null;
      return [cards, planCard, mods, recentNode];
    });
  }

  // ---------------- services & products ----------------
  async function viewServices() {
    const mod = MODULES[0];
    await section(mod, mod.label, 'أضف خدماتك ومنتجاتك وعدّلها. المنشورة بسعر تظهر لعملائك، والمسودة لا تظهر.', null, async () => {
      const d = await api('GET', '/api/app/products');
      const items = itemsOf(d, 'products');
      const out = h('div');
      const f = {
        slug: h('input', { type: 'text', class: 'ltr', placeholder: 'service-slug' }),
        name_ar: textIn('', 'اسم الخدمة أو المنتج بالعربية'),
        name_en: textIn('', 'Name (English)', true),
        summary_ar: textIn('', 'وصف مختصر يظهر لعميلك'),
        price: numIn(null, 'السعر بالريال'),
        vat: h('select', null, h('option', { value: '1' }, 'السعر شامل الضريبة'), h('option', { value: '0' }, 'السعر قبل الضريبة')),
        kind: h('select', null, [['service', 'خدمة'], ['digital', 'منتج رقمي'], ['physical', 'منتج ملموس']]
          .map(([k, l]) => h('option', { value: k }, l))),
        status: statusSel('draft'),
        description_ar: areaIn('', 'وصف كامل: ماذا يشمل، وماذا يستلم العميل'),
      };
      let slugTouched = false;
      f.slug.addEventListener('input', () => { slugTouched = true; });
      f.name_en.addEventListener('input', () => { if (!slugTouched) f.slug.value = slugify(f.name_en.value); });
      const save = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        clear(out);
        if (!f.name_ar.value.trim()) { out.appendChild(h('div', { class: 'alert err', role: 'alert' }, 'فضلًا أدخل اسم الخدمة أو المنتج بالعربية.')); return; }
        if (!f.slug.value.trim()) f.slug.value = slugify(f.name_en.value) || slugify(f.name_ar.value);
        if (!SLUG_RE.test(f.slug.value.trim())) { out.appendChild(h('div', { class: 'alert err', role: 'alert' }, 'رابط العنصر غير صالح: حروف إنجليزية صغيرة وأرقام وشرطات فقط.')); return; }
        save.disabled = true;
        try {
          await api('PUT', '/api/app/products', { slug: f.slug.value.trim(), name_ar: f.name_ar.value.trim(),
            name_en: f.name_en.value.trim(), summary_ar: f.summary_ar.value.trim(),
            description_ar: f.description_ar.value.trim(), price_amount: Number(f.price.value) || 0,
            vat_included: f.vat.value === '1', kind: f.kind.value, status: f.status.value });
          toast('حُفظ العنصر.'); route();
        } catch (e) { out.appendChild(errBox(e)); save.disabled = false; }
      } }, 'حفظ الخدمة / المنتج');
      const form = h('div', { class: 'card' }, h('h3', null, icon('plus'), ' إضافة عنصر أو تعديله'),
        h('p', { class: 'small muted' }, 'للتعديل اضغط «تعديل» بجانب أي عنصر في القائمة، عدّل ثم احفظ. تعديل السعر لا يغيّر طلبات سابقة.'),
        h('div', { class: 'grid2' },
          fld('الاسم بالعربية *', f.name_ar), fld('الاسم بالإنجليزية', f.name_en),
          fld('الرابط (slug) *', f.slug, 'يُقترح من الاسم الإنجليزي، ويمكنك تغييره قبل أول حفظ.'),
          fld('النوع', f.kind), fld('السعر بالريال', f.price), fld('الضريبة', f.vat),
          fld('الحالة', f.status), fld('وصف مختصر', f.summary_ar)),
        fld('الوصف الكامل', f.description_ar), save);
      const fill = (p) => { slugTouched = true; f.slug.value = p.slug || ''; f.name_ar.value = p.name_ar || p.name || '';
        f.name_en.value = p.name_en || ''; f.summary_ar.value = p.summary_ar || '';
        f.description_ar.value = p.description_ar || ''; f.price.value = priceOf(p) == null ? '' : priceOf(p);
        f.vat.value = p.vat_included ? '1' : '0'; f.kind.value = p.kind || 'service';
        f.status.value = p.status || 'draft'; form.scrollIntoView({ behavior: 'smooth' }); f.name_ar.focus(); };
      const list = items.length
        ? dataTable(['العنصر', 'السعر', 'النوع', 'الحالة', ''], items.map((p) => h('tr', null,
            td('العنصر', h('b', null, nameOf(p)), h('div', { class: 'small muted mono' }, p.slug || '')),
            td('السعر', moneyEl(priceOf(p), p.currency),
              h('div', { class: 'small muted' }, p.vat_included ? 'شامل الضريبة' : 'قبل الضريبة')),
            td('النوع', { service: 'خدمة', digital: 'منتج رقمي', physical: 'منتج ملموس' }[p.kind] || p.kind || '—'),
            td('الحالة', statusBadge(p.status)),
            h('td', { class: 'no-label' }, h('button', { class: 'btn sm', type: 'button', onclick: () => fill(p) }, 'تعديل')))))
        : emptyCard('shopping-cart', 'لا عناصر بعد', 'أضف أول خدمة أو منتج من النموذج أعلاه، وانشره ليظهر لعملائك.');
      return [out, form, list];
    });
  }

  // ---------------- orders ----------------
  async function viewOrders() {
    const mod = MODULES[1];
    await section(mod, mod.label, 'طلبات عملائك كما وصلتك، بحالة الدفع والتنفيذ.', null, async () => {
      const d = await api('GET', '/api/app/orders');
      const items = itemsOf(d, 'orders');
      if (!items.length) return emptyCard('inbox', 'لا طلبات بعد',
        'عندما يطلب عميل خدمة أو منتجًا من منشأتك سيظهر طلبه هنا برقمه المرجعي وحالته.');
      return dataTable(['الطلب', 'العميل', 'البنود', 'الإجمالي', 'الدفع', 'التنفيذ', 'التاريخ'],
        items.map((o) => h('tr', null,
          td('الطلب', h('b', { class: 'mono' }, o.ref_code || o.ref || o.id || '—')),
          td('العميل', o.customer_name || o.client_name || o.name || '—',
            o.customer_email || o.email ? h('div', { class: 'small muted ltr' }, o.customer_email || o.email) : null),
          td('البنود', Array.isArray(o.items) && o.items.length
            ? o.items.map((i) => nameOf(i)).join('، ') : (o.item_name || o.product_name || '—')),
          td('الإجمالي', moneyEl(priceOf(o), o.currency)),
          td('الدفع', statusBadge(o.payment_status || o.status)),
          td('التنفيذ', statusBadge(o.fulfillment_status || o.fulfilment_status || o.status)),
          td('التاريخ', fmtDate(o.created_at)))));
    });
  }

  // ---------------- bookings ----------------
  async function viewBookings() {
    const mod = MODULES[2];
    await section(mod, mod.label, 'خدمات الحجز التي تعرضها، ومواعيد عملائك المسجلة عليها.', null, async () => {
      const [bd, sd] = await Promise.all([
        api('GET', '/api/app/bookings'),
        api('GET', '/api/app/booking-services').catch((e) => {
          if (e.code === 'upgrade_required' || e.status === 401) throw e; return { items: [] }; }),
      ]);
      const bookings = itemsOf(bd, 'bookings');
      const services = itemsOf(sd, 'booking_services', 'services');
      const out = h('div');
      const f = {
        slug: h('input', { type: 'text', class: 'ltr', placeholder: 'consultation' }),
        name_ar: textIn('', 'اسم خدمة الحجز بالعربية'),
        name_en: textIn('', 'Booking service (English)', true),
        duration: numIn(60, 'المدة بالدقائق'),
        price: numIn(null, 'السعر بالريال (0 = مجاني)'),
        status: statusSel('draft'),
        description_ar: areaIn('', 'وصف خدمة الحجز وما تشمله'),
      };
      let slugTouched = false;
      f.slug.addEventListener('input', () => { slugTouched = true; });
      f.name_en.addEventListener('input', () => { if (!slugTouched) f.slug.value = slugify(f.name_en.value); });
      const save = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        clear(out);
        if (!f.name_ar.value.trim()) { out.appendChild(h('div', { class: 'alert err', role: 'alert' }, 'فضلًا أدخل اسم خدمة الحجز.')); return; }
        if (!f.slug.value.trim()) f.slug.value = slugify(f.name_en.value);
        if (!SLUG_RE.test(f.slug.value.trim())) { out.appendChild(h('div', { class: 'alert err', role: 'alert' }, 'رابط خدمة الحجز غير صالح: حروف إنجليزية صغيرة وأرقام وشرطات فقط.')); return; }
        save.disabled = true;
        try {
          await api('PUT', '/api/app/booking-services', { slug: f.slug.value.trim(),
            name_ar: f.name_ar.value.trim(), name_en: f.name_en.value.trim(),
            description_ar: f.description_ar.value.trim(),
            duration_min: Number(f.duration.value) || 60,
            price_amount: Number(f.price.value) || 0, status: f.status.value });
          toast('حُفظت خدمة الحجز.'); route();
        } catch (e) { out.appendChild(errBox(e)); save.disabled = false; }
      } }, 'حفظ خدمة الحجز');
      const form = h('div', { class: 'card' }, h('h3', null, icon('plus'), ' إضافة خدمة حجز أو تعديلها'),
        h('div', { class: 'grid2' },
          fld('الاسم بالعربية *', f.name_ar), fld('الاسم بالإنجليزية', f.name_en),
          fld('الرابط (slug) *', f.slug), fld('المدة بالدقائق', f.duration),
          fld('السعر بالريال', f.price), fld('الحالة', f.status)),
        fld('الوصف', f.description_ar), save);
      const fill = (s) => { slugTouched = true; f.slug.value = s.slug || ''; f.name_ar.value = s.name_ar || s.name || '';
        f.name_en.value = s.name_en || ''; f.duration.value = s.duration_min || 60;
        f.price.value = priceOf(s) == null ? '' : priceOf(s); f.status.value = s.status || 'draft';
        f.description_ar.value = s.description_ar || ''; form.scrollIntoView({ behavior: 'smooth' }); };
      const svcList = services.length
        ? h('div', null, h('h2', null, 'خدمات الحجز'),
            dataTable(['الخدمة', 'المدة', 'السعر', 'الحالة', ''], services.map((s) => h('tr', null,
              td('الخدمة', h('b', null, nameOf(s)), h('div', { class: 'small muted mono' }, s.slug || '')),
              td('المدة', `${num(s.duration_min || 0)} دقيقة`),
              td('السعر', Number(priceOf(s)) > 0 ? moneyEl(priceOf(s), s.currency) : 'مجاني'),
              td('الحالة', statusBadge(s.status)),
              h('td', { class: 'no-label' }, h('button', { class: 'btn sm', type: 'button', onclick: () => fill(s) }, 'تعديل'))))))
        : emptyCard('calendar', 'لا خدمات حجز بعد', 'أضف أول خدمة حجز من النموذج أعلاه وانشرها ليحجز عملاؤك مواعيدهم.');
      const bkList = bookings.length
        ? h('div', null, h('h2', null, 'الحجوزات المسجلة'),
            dataTable(['الحجز', 'العميل', 'الخدمة', 'الموعد', 'الحالة'], bookings.map((b) => h('tr', null,
              td('الحجز', h('b', { class: 'mono' }, b.ref_code || b.ref || b.id || '—')),
              td('العميل', b.customer_name || b.client_name || b.name || '—'),
              td('الخدمة', b.service_name || b.booking_service_name || nameOf(b.service || {})),
              td('الموعد', fmtDate(b.starts_at || b.start_at || b.scheduled_at || b.created_at)),
              td('الحالة', statusBadge(b.status))))))
        : h('div', { class: 'card empty' }, icon('calendar'), h('b', null, 'لا حجوزات بعد'),
            h('p', null, 'حجوزات عملائك على خدمات الحجز المنشورة ستظهر هنا بمواعيدها وحالتها.'));
      return [out, form, svcList, bkList];
    });
  }

  // ---------------- subscription plans (tenant's own) ----------------
  async function viewPlans() {
    const mod = MODULES[3];
    await section(mod, mod.label, 'باقات اشتراك شهرية تعرضها على عملائك بسعر ومزايا واضحة.', null, async () => {
      const d = await api('GET', '/api/app/plans');
      const items = itemsOf(d, 'plans');
      const out = h('div');
      const f = {
        slug: h('input', { type: 'text', class: 'ltr', placeholder: 'monthly-plan' }),
        name_ar: textIn('', 'اسم الباقة بالعربية'),
        name_en: textIn('', 'Plan name (English)', true),
        price: numIn(null, 'السعر الشهري بالريال'),
        vat: h('select', null, h('option', { value: '1' }, 'السعر شامل الضريبة'), h('option', { value: '0' }, 'السعر قبل الضريبة')),
        status: statusSel('draft'),
        description_ar: areaIn('', 'وصف الباقة ولمن تناسب'),
        features_ar: areaIn('', 'المزايا، كل ميزة في سطر'),
      };
      let slugTouched = false;
      f.slug.addEventListener('input', () => { slugTouched = true; });
      f.name_en.addEventListener('input', () => { if (!slugTouched) f.slug.value = slugify(f.name_en.value); });
      const save = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        clear(out);
        if (!f.name_ar.value.trim()) { out.appendChild(h('div', { class: 'alert err', role: 'alert' }, 'فضلًا أدخل اسم الباقة.')); return; }
        if (!f.slug.value.trim()) f.slug.value = slugify(f.name_en.value);
        if (!SLUG_RE.test(f.slug.value.trim())) { out.appendChild(h('div', { class: 'alert err', role: 'alert' }, 'رابط الباقة غير صالح: حروف إنجليزية صغيرة وأرقام وشرطات فقط.')); return; }
        save.disabled = true;
        try {
          await api('PUT', '/api/app/plans', { slug: f.slug.value.trim(), name_ar: f.name_ar.value.trim(),
            name_en: f.name_en.value.trim(), description_ar: f.description_ar.value.trim(),
            features_ar: f.features_ar.value.trim(), price_monthly: Number(f.price.value) || 0,
            vat_included: f.vat.value === '1', status: f.status.value });
          toast('حُفظت الباقة.'); route();
        } catch (e) { out.appendChild(errBox(e)); save.disabled = false; }
      } }, 'حفظ الباقة');
      const form = h('div', { class: 'card' }, h('h3', null, icon('plus'), ' إضافة باقة اشتراك أو تعديلها'),
        h('div', { class: 'grid2' },
          fld('الاسم بالعربية *', f.name_ar), fld('الاسم بالإنجليزية', f.name_en),
          fld('الرابط (slug) *', f.slug), fld('السعر الشهري بالريال', f.price),
          fld('الضريبة', f.vat), fld('الحالة', f.status)),
        fld('وصف الباقة', f.description_ar), fld('المزايا (سطر لكل ميزة)', f.features_ar), save);
      const fill = (p) => { slugTouched = true; f.slug.value = p.slug || ''; f.name_ar.value = p.name_ar || p.name || '';
        f.name_en.value = p.name_en || ''; f.price.value = priceOf(p) == null ? '' : priceOf(p);
        f.vat.value = p.vat_included ? '1' : '0'; f.status.value = p.status || 'draft';
        f.description_ar.value = p.description_ar || '';
        f.features_ar.value = Array.isArray(p.features) ? p.features.join('\n') : (p.features_ar || '');
        form.scrollIntoView({ behavior: 'smooth' }); };
      const list = items.length
        ? dataTable(['الباقة', 'السعر الشهري', 'الحالة', 'المشتركون', ''], items.map((p) => h('tr', null,
            td('الباقة', h('b', null, nameOf(p)), h('div', { class: 'small muted mono' }, p.slug || '')),
            td('السعر الشهري', moneyEl(priceOf(p), p.currency),
              h('div', { class: 'small muted' }, p.vat_included ? 'شامل الضريبة' : 'قبل الضريبة')),
            td('الحالة', statusBadge(p.status)),
            td('المشتركون', p.subscribers != null ? num(p.subscribers) : '—'),
            h('td', { class: 'no-label' }, h('button', { class: 'btn sm', type: 'button', onclick: () => fill(p) }, 'تعديل')))))
        : emptyCard('repeat', 'لا باقات اشتراك بعد', 'أضف أول باقة شهرية من النموذج أعلاه وانشرها ليظهر سعرها ومزاياها لعملائك.');
      return [out, form, list];
    });
  }

  // ---------------- content ----------------
  async function viewContent() {
    const mod = MODULES[4];
    await section(mod, mod.label, 'محتواك ومقالاتك المنشورة والمسودات.', null, async () => {
      const d = await api('GET', '/api/app/content');
      const items = itemsOf(d, 'articles', 'content', 'posts');
      if (!items.length) return emptyCard('book', 'لا محتوى بعد',
        'مقالات منشأتك ستظهر هنا بحالتها وتاريخ نشرها عندما تُنشأ من محرك المحتوى.');
      return dataTable(['العنوان', 'الحالة', 'تاريخ النشر', ''], items.map((a) => h('tr', null,
        td('العنوان', h('b', null, a.title_ar || a.title || nameOf(a)),
          a.slug ? h('div', { class: 'small muted mono' }, a.slug) : null),
        td('الحالة', statusBadge(a.status)),
        td('تاريخ النشر', fmtDate(a.published_at || a.created_at)),
        h('td', { class: 'no-label' }, a.url
          ? h('a', { class: 'btn sm', href: a.url, target: '_blank', rel: 'noopener' }, 'عرض')
          : h('span', { class: 'small muted' }, '—')))));
    });
  }

  // ---------------- settings ----------------
  async function viewSettings() {
    await section(null, 'الإعدادات', 'بيانات منشأتك الأساسية التي تظهر لعملائك وتُستخدم في التواصل.', null, async () => {
      const d = await api('GET', '/api/app/settings');
      const cur = (d && (d.settings || d)) || {};
      const out = h('div');
      const f = {
        business_name: textIn(cur.business_name || cur.name || (S.me.tenant || {}).name, 'اسم المنشأة'),
        email: h('input', { type: 'email', class: 'ltr', value: cur.email || cur.contact_email || '', placeholder: 'name@company.sa' }),
        phone: h('input', { type: 'tel', class: 'ltr', value: cur.phone || '', placeholder: '+9665xxxxxxxx' }),
        whatsapp: h('input', { type: 'tel', class: 'ltr', value: cur.whatsapp || '', placeholder: '+9665xxxxxxxx' }),
        city: textIn(cur.city, 'المدينة'),
        website: h('input', { type: 'url', class: 'ltr', value: cur.website || '', placeholder: 'https://example.sa' }),
        description: areaIn(cur.description_ar || cur.description, 'نبذة قصيرة عن منشأتك ونشاطها'),
      };
      const save = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        clear(out); save.disabled = true;
        try {
          // Preserve keys this form does not edit; the server stays authoritative.
          await api('PUT', '/api/app/settings', { ...cur,
            business_name: f.business_name.value.trim(), email: f.email.value.trim(),
            phone: f.phone.value.trim(), whatsapp: f.whatsapp.value.trim(),
            city: f.city.value.trim(), website: f.website.value.trim(),
            description_ar: f.description.value.trim() });
          toast('حُفظت الإعدادات.');
          S.me = await api('GET', '/api/saas/me').catch(() => S.me); route();
        } catch (e) { out.appendChild(errBox(e)); save.disabled = false; }
      } }, 'حفظ الإعدادات');
      return [out, h('div', { class: 'card' }, h('h3', null, icon('building'), ' بيانات المنشأة'),
        h('div', { class: 'grid2' },
          fld('اسم المنشأة', f.business_name), fld('بريد التواصل', f.email),
          fld('رقم الجوال', f.phone), fld('واتساب الأعمال', f.whatsapp),
          fld('المدينة', f.city), fld('الموقع الإلكتروني', f.website)),
        fld('نبذة عن المنشأة', f.description), save),
        h('div', { class: 'card' }, h('h3', null, icon('shield-lock'), ' الحساب'),
          h('p', { class: 'muted' }, 'رابط منشأتك: ',
            h('b', { class: 'mono' }, (S.me.tenant || {}).slug || '—'),
            ' · الباقة الحالية: ', h('b', null, planName())),
          h('div', { class: 'row' },
            h('a', { class: 'btn', href: '#/plan' }, 'الباقة والوحدات'),
            h('button', { class: 'btn danger', type: 'button', onclick: logout }, icon('logout'), 'تسجيل الخروج')))];
    });
  }

  // ---------------- plan & modules ----------------
  const publicPlans = () => api('GET', '/api/saas/plans-public')
    .then((d) => itemsOf(d, 'plans')).catch(() => null); // 404/off: hide gracefully
  function planCard(p, current) {
    const name = p.name_ar || p.name || p.slug || 'باقة';
    const price = p.price_monthly != null ? p.price_monthly : p.price;
    const feats = Array.isArray(p.features) ? p.features
      : String(p.features_ar || p.features || '').split('\n').map((x) => x.trim()).filter(Boolean);
    const mods = p.modules && typeof p.modules === 'object'
      ? Object.entries(p.modules).filter(([, m]) => m === true || (m && m.enabled !== false))
          .map(([k]) => (MODULES.find((x) => x.aliases.includes(k)) || {}).label || k) : [];
    return h('div', { class: 'card plan-card' + (current ? ' current' : '') },
      h('div', { class: 'row' }, h('h3', { style: 'margin:0' }, name),
        h('span', { class: 'spacer' }),
        current ? h('span', { class: 'badge ok' }, 'باقتك الحالية') : null),
      p.description_ar || p.description ? h('p', { class: 'muted', style: 'margin:0' }, p.description_ar || p.description) : null,
      price != null ? h('div', { class: 'plan-price' }, moneyEl(price, p.currency),
        h('small', null, ' / شهريًا')) : null,
      feats.length ? h('ul', { class: 'plan-feats' }, feats.map((x) => h('li', null, x))) : null,
      mods.length ? h('div', { class: 'small muted' }, 'تشمل: ' + mods.join('، ')) : null,
      current ? h('button', { class: 'btn', type: 'button', disabled: true }, 'هذه باقتك الحالية')
        : h('a', { class: 'btn primary', href: '/inquiry' }, `طلب الترقية إلى ${name}`));
  }
  async function viewPlan() {
    await section(null, 'الباقة والوحدات', 'باقتك الحالية، حدودها، ما استخدمته منها، والباقات المتاحة للترقية.', null, async () => {
      const [ent, plans] = await Promise.all([
        api('GET', '/api/app/entitlements').catch((e) => {
          if (e.status === 401) throw e; return null; }),
        publicPlans(),
      ]);
      if (ent && (ent.modules || ent.entitlements)) {
        S.me.entitlements = ent.entitlements || ent;
        if (ent.usage) S.me.usage = ent.usage;
      }
      const tenant = S.me.tenant || {};
      const usage = usageOf();
      const usageRows = [['products', 'الخدمات والمنتجات'], ['orders_month', 'طلبات هذا الشهر'],
        ['bookings', 'الحجوزات'], ['users', 'المستخدمون']]
        .filter(([k]) => usage[k] != null)
        .map(([k, label]) => {
          const limit = MODULES.map((m) => (entitlement(m).limits || {})[k]).find((v) => v != null);
          return h('div', { class: 'card kpi', style: 'margin:0' },
            h('div', { class: 'kpi-top' }, h('span', null, label)),
            h('div', { class: 'kpi-v' }, num(usage[k])),
            usageBar(usage[k], limit) || h('div', { class: 'kpi-foot' }, 'بدون حد معلن في باقتك'));
        });
      const currentSlug = tenant.plan && typeof tenant.plan === 'object' ? tenant.plan.slug : tenant.plan;
      const nodes = [
        h('div', { class: 'card' },
          h('div', { class: 'row' }, h('h3', { style: 'margin:0' }, icon('award'), ' باقتك الحالية: ', planName()),
            h('span', { class: 'spacer' }), statusBadge(tenant.status || 'active')),
          h('p', { class: 'muted', style: 'margin:12px 0 0' },
            'الوحدات المقفلة تظهر لك دائمًا في القائمة مع علامة ترقية، ولا تُخفى عنك. الترقية تفعّلها فورًا وتبقى بياناتك كما هي.')),
        usageRows.length ? h('div', { class: 'kpi-grid' }, usageRows) : null,
        h('h2', null, 'وحداتك'),
        h('div', { class: 'module-grid' }, MODULES.map((m) => {
          const e = entitlement(m); const locked = e.enabled === false;
          const limits = Object.entries(e.limits || {}).filter(([, v]) => v != null);
          return h('div', { class: 'card module-card' + (locked ? ' locked' : '') },
            h('h3', null, icon(m.icon), m.label, h('span', { class: 'spacer' }),
              locked ? h('span', { class: 'badge lock' }, icon('lock'), 'غير مفعلة')
                : h('span', { class: 'badge ok' }, 'مفعلة')),
            h('p', null, m.desc),
            limits.length ? h('div', { class: 'small muted' },
              limits.map(([k, v]) => `${LIMIT_AR[k] || k}: حتى ${num(v)}`).join(' · ')) : null,
            locked ? h('a', { class: 'btn', href: '/inquiry' }, 'اطلب تفعيلها بالترقية')
              : h('a', { class: 'btn', href: m.href }, 'فتح القسم'));
        })),
      ];
      if (plans && plans.length) {
        nodes.push(h('h2', { style: 'margin-top:32px' }, 'الباقات المتاحة'),
          h('p', { class: 'muted' }, 'اختر الباقة المناسبة واطلب الترقية، وسنفعّلها لمنشأتك بعد تأكيد الطلب.'),
          h('div', { class: 'plan-grid' },
            plans.map((p) => planCard(p, p.slug && currentSlug && p.slug === currentSlug))));
      } else {
        nodes.push(h('div', { class: 'alert info', style: 'margin-top:24px' },
          'قائمة الباقات غير معروضة حاليًا. لطلب ترقية أو تفعيل وحدة، ',
          h('a', { href: '/inquiry' }, 'أرسل طلبك من نموذج الاستفسار'), ' وسنرد عليك بالتفاصيل.'));
      }
      return nodes;
    });
  }

  // ---------------- router ----------------
  const ROUTES = { '#/': viewOverview, '#/services': viewServices, '#/orders': viewOrders,
    '#/bookings': viewBookings, '#/plans': viewPlans, '#/content': viewContent,
    '#/settings': viewSettings, '#/plan': viewPlan };
  async function route() {
    const [hash, qs] = (location.hash || '#/').split('?');
    const params = new URLSearchParams(qs || '');
    if (hash === '#/login' || hash === '#/register') {
      if (!S.me) { try { S.me = await api('GET', '/api/saas/me'); } catch (_) { S.me = null; } }
      if (S.me) { location.hash = '#/'; return; }
      renderAuth(hash === '#/register' ? 'register' : 'login', { plan: params.get('plan') || '' });
      return;
    }
    if (!S.me) {
      try { S.me = await api('GET', '/api/saas/me'); }
      catch (e) {
        if (e.status === 401 || e.status === 403) {
          renderAuth(params.get('register') || params.get('plan') ? 'register' : 'login',
            { plan: params.get('plan') || '' });
          return;
        }
        clear($app).appendChild(h('div', { class: 'auth-wrap' },
          h('div', { class: 'auth-card' }, h('h1', null, 'تعذّر فتح اللوحة'), errBox(e),
            h('button', { class: 'btn primary block', type: 'button', onclick: () => route() }, 'حاول مرة أخرى'))));
        return;
      }
    }
    const fn = ROUTES[hash] || viewOverview;
    if (!ROUTES[hash]) history.replaceState(null, '', '#/');
    window.scrollTo(0, 0);
    await fn();
  }
  window.addEventListener('hashchange', () => route());
  route();
})();
