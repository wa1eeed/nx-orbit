'use strict';
/* Radical per-tenant AI design v2, stored as data and rendered instantly.
 * A design is tokens + layout variants + background / hero media / header /
 * motion + an ordered section list + optional FULL custom pages (home,
 * services, products, bookings, blog, inquiry, login). Custom HTML/CSS is
 * sanitized here and CSS-scoped to one wrapper class so it cannot script or
 * restyle the rest of the page; commerce stays live through placeholders
 * ({{products}}, {{booking_form}}, ...) the storefront swaps for real
 * modules. Draft and published specs live in tenant_designs; every
 * publish/rollback writes a version row. The tenant may also store its own
 * AI provider key (sealed, migration 072) and chat-design from the panel. */
const crypto = require('crypto');
const dns = require('dns');
const { query, tx } = require('../../db/pool');
const S = require('./service');
const SECRETS = require('../../core/secrets');

const MAX_DESIGN_BYTES = 900000;
const MAX_CUSTOM_HTML = 60000;
const MAX_CUSTOM_CSS = 60000;
const MAX_PAGE_HTML = 120000;
const MAX_PAGE_CSS = 80000;
const MAX_SECTIONS = 30;
const HEROES = ['split', 'centered', 'full-bleed', 'product-showcase', 'booking-first', 'editorial'];
const NAVBARS = ['classic', 'floating', 'minimal', 'centered', 'dark-bar'];
const FOOTERS = ['classic', 'minimal', 'editorial', 'dark', 'cta'];
const SECTION_TYPES = ['features', 'gallery', 'testimonials', 'pricing', 'faq', 'stats', 'cta',
  'custom', 'services', 'products', 'subscriptions', 'booking', 'how', 'inquiry'];
const SECTION_VARIANTS = ['grid', 'list', 'cards', 'split', 'band', 'editorial', 'minimal'];
const MOTION = ['none', 'subtle', 'lively', 'cinematic', 'playful'];
const DENSITY = ['compact', 'comfortable', 'spacious'];
const SHADOWS = ['none', 'soft', 'strong'];
const MODES = ['light', 'dark'];
const PAGE_KEYS = ['home', 'services', 'products', 'bookings', 'blog', 'inquiry', 'login'];
/* Placeholders survive sanitization as plain text; the storefront replaces
 * each token with the tenant's live module / identity at render time. */
const PLACEHOLDERS = ['{{services}}', '{{products}}', '{{plans}}', '{{booking_form}}',
  '{{inquiry_form}}', '{{blog_posts}}', '{{tenant_name}}', '{{tagline}}', '{{logo}}',
  '{{nav}}', '{{account_buttons}}', '{{hero_title}}', '{{contact_email}}', '{{contact_phone}}'];
const PLACEHOLDER_INFO = {
  '{{services}}': 'Live services list (cards with prices)',
  '{{products}}': 'Live products grid with add-to-cart',
  '{{plans}}': 'Live subscription plans with subscribe buttons',
  '{{booking_form}}': 'Live booking form (service, date, time)',
  '{{inquiry_form}}': 'Live inquiry / contact form',
  '{{blog_posts}}': 'Latest published blog posts',
  '{{tenant_name}}': 'Business name (text)',
  '{{tagline}}': 'Business tagline (text)',
  '{{logo}}': 'Business logo image',
  '{{nav}}': 'Main navigation links',
  '{{account_buttons}}': 'Login / register / account buttons',
  '{{hero_title}}': 'Hero title from the design spec (text)',
  '{{contact_email}}': 'Contact email (text)',
  '{{contact_phone}}': 'Contact phone (text)',
};
/* Allowed font stacks only — no external font loading from a design spec. */
const FONT_STACKS = {
  tajawal: "'Tajawal','Segoe UI',Tahoma,Arial,sans-serif",
  system: "system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif",
  serif: "Georgia,'Times New Roman','Noto Naskh Arabic',serif",
  rounded: "'Baloo Bhaijaan 2','Tajawal','Segoe UI Rounded',Arial,sans-serif",
};
const FONTS = Object.keys(FONT_STACKS);
const BACKGROUND_TYPES = ['color', 'gradient', 'image'];
const HEADER_BUTTON_STYLES = ['solid', 'outline', 'soft', 'pill', 'minimal'];
const HEADER_BUTTON_SIZES = ['sm', 'md', 'lg'];
const MOTION_PRESETS = MOTION.slice();
const HERO_ENTRANCES = ['none', 'fade', 'rise', 'zoom', 'slide'];
const MOTION_REVEALS = ['none', 'fade', 'rise', 'stagger'];
const MOTION_HOVERS = ['none', 'lift', 'glow', 'tilt'];
/* Harmonized header-button defaults per navbar variant, applied when the
 * variant changes and the caller did not pick button settings explicitly. */
const HEADER_VARIANT_DEFAULTS = {
  classic: { button_style: 'solid', button_size: 'md', button_radius: 12 },
  floating: { button_style: 'pill', button_size: 'md', button_radius: 99 },
  minimal: { button_style: 'minimal', button_size: 'sm', button_radius: 8 },
  centered: { button_style: 'soft', button_size: 'md', button_radius: 16 },
  'dark-bar': { button_style: 'solid', button_size: 'md', button_radius: 10 },
};

const clean = (v, max = 500) => S.clean(v, max) || '';
const oneOf = (v, list, fallback) => list.includes(v) ? v : fallback;
const hex = (v, fallback) => /^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v).toLowerCase() : fallback;
const clamp = (v, lo, hi, fallback) => {
  const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};
const slug = (v, fallback) => {
  const s = String(v || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return s.length >= 2 ? s : fallback;
};
const safeUrl = (v) => {
  const u = clean(v, 2000);
  if (!u || /[\s"'<>]/.test(u)) return '';
  if (/^(#|\/(?!\/))/.test(u)) return u;
  if (/^(mailto:|tel:)/i.test(u)) return u;
  if (/^https:\/\/[^\s"'<>]+$/i.test(u)) return u;
  return '';
};
/* Images/media: same-origin tenant media, https, or an inline data image
 * (no SVG data URIs — they can carry script). Plain http is rejected. */
const safeImage = (v) => {
  const u = String(v == null ? '' : v).trim();
  if (!u || /[\s"'<>]/.test(u)) return '';
  if (/^\/(?!\/)/.test(u) && u.length <= 2000) return u;
  if (/^https:\/\/[^\s"'<>]+$/i.test(u) && u.length <= 2000) return u;
  if (/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(u) && u.length < 400000) return u;
  return '';
};
const safeMedia = (v) => { // video src / poster: same-origin or https only
  const u = clean(v, 2000);
  if (!u || /[\s"'<>]/.test(u)) return '';
  if (/^\/(?!\/)/.test(u) || /^https:\/\/[^\s"'<>]+$/i.test(u)) return u;
  return '';
};
const bool = (v, fallback) => (typeof v === 'boolean' ? v : fallback);

function defaultBackground() {
  return { type: 'color', color: '#faf6ee', gradient_from: '#faf6ee',
    gradient_to: '#e9f2ec', gradient_angle: 160, image_url: '',
    overlay_color: '#0b1220', overlay_opacity: 0, blur: 0,
    position: 'center', fixed: false };
}
function defaultHeroMedia() {
  return { image_url: '', poster_url: '', fit: 'cover', position_x: 50,
    position_y: 50, overlay_opacity: 0.25, height: 'standard', show: false };
}
function defaultHeader(variant = 'classic') {
  return { variant, logo_size: 40, nav_align: 'start',
    ...(HEADER_VARIANT_DEFAULTS[variant] || HEADER_VARIANT_DEFAULTS.classic),
    sticky: true, transparent: false, glass: false, mobile_menu: 'panel',
    show_login: true, show_register: true, show_language: true,
    cta_label_ar: '', cta_label_en: '', cta_href: '' };
}
function defaultMotion() {
  return { preset: 'subtle', hero_entrance: 'rise', reveal: 'rise',
    marquee: false, counters: false, hover: 'lift', parallax: false, speed: 1 };
}
function defaultPages() {
  return Object.fromEntries(PAGE_KEYS.map(k => [k,
    { enabled: false, html: '', css: '', scope_class: `orbit-page-${k}` }]));
}

function defaultDesign(activity = 'general') {
  return {
    version: 1, template: null, activity,
    tokens: { mode: 'light', bg: '#faf6ee', surface: '#ffffff', ink: '#17233b',
      muted: '#5b6474', accent: '#0e6b5c', accent2: '#a8740a', line: '#e7ddc9',
      radius: 18, density: 'comfortable', shadow: 'soft', motion: 'subtle',
      font: 'tajawal', typeScale: 1, headingWeight: 900, bodyWeight: 400 },
    layout: { hero: 'split', navbar: 'classic', footer: 'classic' },
    background: defaultBackground(),
    hero_media: defaultHeroMedia(),
    header: defaultHeader('classic'),
    motion: defaultMotion(),
    pages: defaultPages(),
    hero: { eyebrow_ar: '', eyebrow_en: '', title_ar: '', title_en: '',
      subtitle_ar: '', subtitle_en: '', cta_ar: '', cta_en: '', cta_href: '#services',
      image_url: '' },
    sections: [
      { id: 'services', type: 'services', variant: 'cards', visible: true },
      { id: 'booking', type: 'booking', variant: 'cards', visible: true },
      { id: 'subscriptions', type: 'subscriptions', variant: 'cards', visible: true },
      { id: 'products', type: 'products', variant: 'cards', visible: true },
      { id: 'how', type: 'how', variant: 'grid', visible: true },
      { id: 'faq', type: 'faq', variant: 'list', visible: true },
      { id: 'inquiry', type: 'inquiry', variant: 'split', visible: true },
    ],
  };
}

/* Starter templates are deliberately unlike each other: palette, hero,
 * navbar, footer, radius, density, type and section order all change.
 * Store / clinic / subscriptions also ship a FULL custom home page —
 * radically different structures built on CSS gradients/animations (no
 * external images) with live placeholders for commerce. */
const TEMPLATE_HOME_PAGES = {
  store: {
    html: `<section class="hero"><p class="kick">{{tenant_name}} — جديد كل أسبوع</p>
      <h1 class="mega">قطع تنفد<br>بسرعة<span class="dot">.</span></h1>
      <p class="sub">{{tagline}}</p>
      <div class="ticker"><span>شحن سريع ✦ استبدال سهل ✦ دفع آمن ✦ جديد كل أسبوع ✦ شحن سريع ✦ استبدال سهل ✦ دفع آمن ✦ جديد كل أسبوع ✦</span></div></section>
      <section class="shelf"><h2>تشكيلة هذا الأسبوع</h2>{{products}}</section>
      <section class="band"><div><h2>ليش تطلب منا؟</h2><p>طلبك يتحرك في نفس اليوم، والاستبدال بدون أسئلة معقدة.</p></div>
      <div class="band-services">{{services}}</div></section>`,
    css: `.hero{position:relative;overflow:hidden;padding:96px 6vw 72px;background:radial-gradient(60% 90% at 85% 0%,#ff5c39 0%,transparent 55%),radial-gradient(50% 80% at 0% 100%,#3a2b12 0%,transparent 60%),#111014;color:#fff7ea}
      .kick{letter-spacing:.18em;font-weight:700;color:#ffcf3f;text-transform:uppercase}
      .mega{font-size:clamp(56px,11vw,150px);line-height:.92;font-weight:900;margin:18px 0;animation:rise .9s cubic-bezier(.2,.8,.2,1) both}
      .dot{color:#ffcf3f}.sub{max-width:520px;font-size:20px;color:#e8ddc9}
      .ticker{margin-top:56px;border-block:2px solid #ffcf3f;overflow:hidden;white-space:nowrap;padding:12px 0;font-weight:900}
      .ticker span{display:inline-block;animation:slide 22s linear infinite}
      .shelf{padding:72px 6vw;background:#111014;color:#fff7ea}
      .shelf h2,.band h2{font-size:clamp(34px,5vw,64px);font-weight:900}
      .band{display:grid;grid-template-columns:1fr 1.4fr;gap:48px;padding:72px 6vw;background:linear-gradient(120deg,#ffcf3f,#ffb03a);color:#171205}
      @keyframes rise{from{opacity:0;transform:translateY(60px) rotate(-1deg)}to{opacity:1;transform:none}}
      @keyframes slide{from{transform:translateX(0)}to{transform:translateX(50%)}}
      @media (max-width:760px){.band{grid-template-columns:1fr}.hero{padding-top:64px}}`,
  },
  clinic: {
    html: `<section class="hero"><div class="copy"><p class="kick">{{tenant_name}}</p>
      <h1>صحتك بهدوء،<br>وموعدك بلا انتظار</h1>
      <p class="sub">{{tagline}}</p>
      <ul class="points"><li>تذكير قبل زيارتك</li><li>فريق يستقبلك بالاسم</li><li>متوسط انتظار 15 دقيقة</li></ul></div>
      <aside class="book"><h2>احجز موعدك</h2>{{booking_form}}</aside></section>
      <section class="care"><h2>خدماتنا العلاجية</h2>{{services}}</section>
      <section class="calm"><p>«رعاية تليق بك»</p><small>{{contact_phone}} · {{contact_email}}</small></section>`,
    css: `.hero{position:relative;display:grid;grid-template-columns:1.15fr .85fr;gap:56px;align-items:center;padding:88px 6vw;background:radial-gradient(45% 70% at 8% 12%,#cdeee4 0%,transparent 60%),radial-gradient(40% 60% at 95% 90%,#dcefe9 0%,transparent 55%),linear-gradient(180deg,#f4fbf8,#eef7f4);color:#123332;overflow:hidden}
      .hero::after{content:"";position:absolute;width:420px;height:420px;border-radius:50%;background:linear-gradient(140deg,#7ac5b8,#0b7a6e);opacity:.14;inset-inline-end:-140px;top:-160px;animation:drift 9s ease-in-out infinite alternate}
      .kick{font-weight:800;color:#0b7a6e;letter-spacing:.08em}
      h1{font-size:clamp(42px,6.5vw,84px);line-height:1.12;font-weight:800;margin:14px 0;animation:fade 1s ease both}
      .sub{font-size:20px;color:#3f5c59;max-width:520px}
      .points{display:flex;gap:12px;flex-wrap:wrap;list-style:none;padding:0;margin-top:28px}
      .points li{background:#ffffff;border:1px solid #cfe6df;border-radius:99px;padding:10px 18px;font-weight:700}
      .book{position:relative;z-index:1;background:#ffffff;border-radius:32px;padding:32px;box-shadow:0 30px 70px rgba(11,90,80,.16);animation:fade 1.1s .15s ease both}
      .book h2{margin-top:0;color:#0b7a6e}
      .care{padding:76px 6vw;background:#ffffff;color:#123332}
      .care h2{font-size:clamp(32px,4.5vw,54px);font-weight:800}
      .calm{padding:64px 6vw;text-align:center;background:linear-gradient(120deg,#0b7a6e,#095e55);color:#eafff8}
      .calm p{font-size:clamp(28px,4vw,44px);font-weight:800;margin:0 0 10px}
      @keyframes fade{from{opacity:0;transform:translateY(26px)}to{opacity:1;transform:none}}
      @keyframes drift{from{transform:translateY(0) scale(1)}to{transform:translateY(46px) scale(1.12)}}
      @media (max-width:860px){.hero{grid-template-columns:1fr}}`,
  },
  subscriptions: {
    html: `<section class="hero"><p class="kick">{{tenant_name}} · اشتراك واحد يكفي</p>
      <h1>كل ما تحتاجه،<br><span class="grad">شهريًا وببساطة</span></h1>
      <p class="sub">{{tagline}}</p>
      <div class="orbs"><span></span><span></span><span></span></div></section>
      <section class="plans"><h2>قارن الباقات</h2>{{plans}}</section>
      <section class="steps"><div><strong>01</strong><h3>اختر باقتك</h3><p>أسعار واضحة بدون رسوم خفية.</p></div>
      <div><strong>02</strong><h3>فعّل فورًا</h3><p>ابدأ خلال دقائق من الدفع.</p></div>
      <div><strong>03</strong><h3>رقِّ أو أوقف</h3><p>مرونة كاملة متى شئت.</p></div></section>
      <section class="ask"><h2>عندك سؤال؟</h2>{{inquiry_form}}</section>`,
    css: `.hero{position:relative;text-align:center;padding:110px 6vw 84px;overflow:hidden;background:linear-gradient(180deg,#eef2ff,#f7f9ff);color:#172554}
      .kick{font-weight:800;color:#1d4ed8}
      h1{font-size:clamp(46px,8vw,104px);line-height:1.05;font-weight:900;margin:16px 0;animation:zoom .9s cubic-bezier(.2,.8,.2,1) both}
      .grad{background:linear-gradient(90deg,#1d4ed8,#0891b2,#7c3aed);-webkit-background-clip:text;background-clip:text;color:transparent}
      .sub{font-size:21px;color:#42557d;max-width:620px;margin-inline:auto}
      .orbs span{position:absolute;border-radius:50%;filter:blur(2px);opacity:.5;animation:float 7s ease-in-out infinite alternate}
      .orbs span:nth-child(1){width:180px;height:180px;background:#93c5fd;top:8%;inset-inline-start:6%}
      .orbs span:nth-child(2){width:110px;height:110px;background:#67e8f9;bottom:12%;inset-inline-end:10%;animation-delay:1.2s}
      .orbs span:nth-child(3){width:64px;height:64px;background:#c4b5fd;top:22%;inset-inline-end:22%;animation-delay:2s}
      .plans{padding:76px 6vw;background:#ffffff;color:#172554;text-align:center}
      .plans h2,.ask h2{font-size:clamp(34px,5vw,60px);font-weight:900}
      .steps{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;padding:64px 6vw;background:linear-gradient(120deg,#172554,#1d4ed8);color:#eaf0ff}
      .steps strong{font-size:52px;color:#67e8f9}
      .ask{padding:76px 6vw;background:#eef2ff;color:#172554}
      @keyframes zoom{from{opacity:0;transform:scale(.92)}to{opacity:1;transform:scale(1)}}
      @keyframes float{from{transform:translateY(-14px)}to{transform:translateY(22px)}}
      @media (max-width:760px){.steps{grid-template-columns:1fr}}`,
  },
};
const TEMPLATES = {
  clinic: { name_ar: 'عيادة هادئة', name_en: 'Calm clinic', activity: 'clinic',
    design: { template: 'clinic',
      tokens: { mode: 'light', bg: '#eef7f4', surface: '#ffffff', ink: '#123332',
        muted: '#55706d', accent: '#0b7a6e', accent2: '#7ac5b8', line: '#cfe6df',
        radius: 28, density: 'spacious', shadow: 'soft', motion: 'subtle',
        font: 'tajawal', typeScale: 1.05, headingWeight: 800, bodyWeight: 400 },
      layout: { hero: 'booking-first', navbar: 'floating', footer: 'minimal' },
      background: { type: 'gradient', color: '#eef7f4', gradient_from: '#f4fbf8',
        gradient_to: '#dcefe9', gradient_angle: 180 },
      hero_media: { show: false, height: 'standard', overlay_opacity: 0.15 },
      header: { variant: 'floating', glass: true, transparent: false },
      motion: { preset: 'subtle', hero_entrance: 'fade', reveal: 'rise', hover: 'lift', counters: true },
      pages: { home: { enabled: true, ...TEMPLATE_HOME_PAGES.clinic } },
      hero: { eyebrow_ar: 'رعاية تليق بك', title_ar: 'احجز موعدك وارتاح',
        subtitle_ar: 'مواعيد واضحة، تذكير قبل زيارتك، وفريق يستقبلك بالاسم.',
        cta_ar: 'احجز الآن', cta_href: '#booking' },
      sections: [
        { id: 'trust', type: 'stats', variant: 'band', visible: true, title_ar: 'أرقام تهمك',
          items: [{ value: '+12', label_ar: 'سنة خبرة' }, { value: '98%', label_ar: 'رضا المراجعين' },
            { value: '15 د', label_ar: 'متوسط الانتظار' }] },
        { id: 'booking', type: 'booking', variant: 'cards', visible: true },
        { id: 'services', type: 'services', variant: 'list', visible: true },
        { id: 'faq', type: 'faq', variant: 'list', visible: true },
        { id: 'inquiry', type: 'inquiry', variant: 'split', visible: true }] } },
  store: { name_ar: 'متجر جريء', name_en: 'Bold store', activity: 'store',
    design: { template: 'store',
      tokens: { mode: 'dark', bg: '#111014', surface: '#1d1b22', ink: '#fff7ea',
        muted: '#c9c0b2', accent: '#ffcf3f', accent2: '#ff5c39', line: '#39343f',
        radius: 6, density: 'compact', shadow: 'strong', motion: 'lively',
        font: 'rounded', typeScale: 1.15, headingWeight: 900, bodyWeight: 500 },
      layout: { hero: 'product-showcase', navbar: 'dark-bar', footer: 'dark' },
      background: { type: 'gradient', color: '#111014', gradient_from: '#111014',
        gradient_to: '#241a10', gradient_angle: 150 },
      hero_media: { show: false, height: 'tall', overlay_opacity: 0.35 },
      header: { variant: 'dark-bar', glass: false, transparent: false },
      motion: { preset: 'lively', hero_entrance: 'rise', reveal: 'stagger',
        marquee: true, hover: 'lift', speed: 1.1 },
      pages: { home: { enabled: true, ...TEMPLATE_HOME_PAGES.store } },
      hero: { eyebrow_ar: 'جديد كل أسبوع', title_ar: 'قطع تنفد بسرعة',
        subtitle_ar: 'تشكيلة مختارة بعناية، سعر واضح، وتوصيل سريع لبابك.',
        cta_ar: 'تسوق الآن', cta_href: '#products' },
      sections: [
        { id: 'products', type: 'products', variant: 'grid', visible: true },
        { id: 'why', type: 'features', variant: 'band', visible: true, title_ar: 'ليش تطلب منا؟',
          items: [{ title_ar: 'شحن سريع', body_ar: 'طلبك يتحرك في نفس اليوم.' },
            { title_ar: 'استبدال سهل', body_ar: 'بدون أسئلة معقدة.' },
            { title_ar: 'دفع آمن', body_ar: 'مدى وبطاقات وآبل باي.' }] },
        { id: 'services', type: 'services', variant: 'cards', visible: true },
        { id: 'faq', type: 'faq', variant: 'minimal', visible: true },
        { id: 'inquiry', type: 'inquiry', variant: 'band', visible: true }] } },
  services: { name_ar: 'خدمات تحريرية', name_en: 'Editorial services', activity: 'services',
    design: { template: 'services',
      tokens: { mode: 'light', bg: '#f7f2e9', surface: '#fffdf8', ink: '#211a12',
        muted: '#6d6152', accent: '#8a4b12', accent2: '#234e3a', line: '#ddd0ba',
        radius: 2, density: 'spacious', shadow: 'none', motion: 'subtle',
        font: 'serif', typeScale: 1.2, headingWeight: 900, bodyWeight: 400 },
      layout: { hero: 'editorial', navbar: 'minimal', footer: 'editorial' },
      background: { type: 'color', color: '#f7f2e9' },
      hero_media: { show: false, height: 'compact', overlay_opacity: 0.1 },
      header: { variant: 'minimal', sticky: true },
      motion: { preset: 'subtle', hero_entrance: 'fade', reveal: 'fade', hover: 'none' },
      hero: { eyebrow_ar: 'خبرة تصنع الفرق', title_ar: 'ننجز عملك كما يجب',
        subtitle_ar: 'خدمات متخصصة بخطوات واضحة ومدة تسليم تعرفها قبل أن تبدأ.',
        cta_ar: 'شاهد الخدمات', cta_href: '#services' },
      sections: [
        { id: 'services', type: 'services', variant: 'editorial', visible: true },
        { id: 'how', type: 'how', variant: 'list', visible: true },
        { id: 'voices', type: 'testimonials', variant: 'editorial', visible: true,
          title_ar: 'ماذا قال عملاؤنا',
          items: [{ title_ar: '«تسليم قبل الموعد»', body_ar: 'وضوح من أول يوم حتى الاستلام.' },
            { title_ar: '«أفضل استثمار»', body_ar: 'نتيجة فاقت ما توقعناه.' }] },
        { id: 'faq', type: 'faq', variant: 'list', visible: true },
        { id: 'inquiry', type: 'inquiry', variant: 'split', visible: true }] } },
  subscriptions: { name_ar: 'اشتراكات عصرية', name_en: 'Modern subscriptions', activity: 'subscriptions',
    design: { template: 'subscriptions',
      tokens: { mode: 'light', bg: '#eef2ff', surface: '#ffffff', ink: '#172554',
        muted: '#5b6b8c', accent: '#1d4ed8', accent2: '#0891b2', line: '#cbd8f5',
        radius: 24, density: 'comfortable', shadow: 'soft', motion: 'lively',
        font: 'tajawal', typeScale: 1.08, headingWeight: 900, bodyWeight: 400 },
      layout: { hero: 'centered', navbar: 'centered', footer: 'cta' },
      background: { type: 'gradient', color: '#eef2ff', gradient_from: '#eef2ff',
        gradient_to: '#e0f2fe', gradient_angle: 170 },
      hero_media: { show: false, height: 'standard', overlay_opacity: 0.2 },
      header: { variant: 'centered', glass: true, nav_align: 'center' },
      motion: { preset: 'cinematic', hero_entrance: 'zoom', reveal: 'stagger',
        counters: true, hover: 'glow', parallax: true },
      pages: { home: { enabled: true, ...TEMPLATE_HOME_PAGES.subscriptions } },
      hero: { eyebrow_ar: 'اشتراك واحد يكفي', title_ar: 'كل ما تحتاجه، شهريًا',
        subtitle_ar: 'اختر باقتك، فعّلها فورًا، وأوقف أو رقِّ متى شئت بدون التزام.',
        cta_ar: 'قارن الباقات', cta_href: '#subscriptions' },
      sections: [
        { id: 'subscriptions', type: 'subscriptions', variant: 'cards', visible: true },
        { id: 'features', type: 'features', variant: 'grid', visible: true, title_ar: 'داخل كل باقة',
          items: [{ title_ar: 'تفعيل فوري', body_ar: 'ابدأ خلال دقائق.' },
            { title_ar: 'إيقاف مرن', body_ar: 'بدون رسوم خفية.' },
            { title_ar: 'دعم سريع', body_ar: 'نرد عليك في نفس اليوم.' }] },
        { id: 'faq', type: 'faq', variant: 'cards', visible: true },
        { id: 'inquiry', type: 'inquiry', variant: 'band', visible: true }] } },
};

// ---------- custom HTML/CSS sanitization (sections + full pages) ----------
const ALLOWED_TAGS = new Set(['div', 'section', 'article', 'header', 'footer', 'main', 'aside',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'span', 'a', 'img', 'ul', 'ol', 'li', 'strong',
  'em', 'small', 'figure', 'figcaption', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'td',
  'th', 'br', 'hr', 'button', 'details', 'summary', 'video', 'source']);
/* Dropped with their content. <video>/<source> are allowed (safe src/poster,
 * muted/loop/playsinline/autoplay only — never controls or scripts). */
const DROP_WITH_CONTENT = /<(script|style|iframe|object|embed|form|input|textarea|select|option|link|meta|base|title|noscript|template|svg|math|audio|canvas)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const escAttr = (v) => String(v).replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function sanitizeHtml(input, max = MAX_CUSTOM_HTML) {
  let html = String(input || '').slice(0, max);
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  let prev;
  do { prev = html; html = html.replace(DROP_WITH_CONTENT, ''); } while (html !== prev);
  html = html.replace(/<\/?([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g, (m, rawTag, rawAttrs) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (/^<\//.test(m)) return `</${tag}>`;
    const attrs = [];
    const seen = new Set();
    const attrRe = /([a-zA-Z-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/g;
    let a;
    while ((a = attrRe.exec(rawAttrs || ''))) {
      const name = a[1].toLowerCase();
      const value = a[2] ?? a[3] ?? a[4] ?? '';
      if (seen.has(name)) continue;
      seen.add(name);
      // Inline style stays stripped: styling belongs in the scoped CSS.
      if (name.startsWith('on') || name === 'style' || name === 'srcset' || name === 'formaction') continue;
      if (['class', 'id', 'title', 'alt', 'dir', 'lang', 'aria-label', 'colspan', 'rowspan'].includes(name)) {
        attrs.push(`${name}="${escAttr(value.slice(0, 300))}"`);
      } else if (name === 'href' && tag === 'a') {
        const href = safeUrl(value);
        if (href) attrs.push(`href="${escAttr(href)}"`);
      } else if (name === 'src' && tag === 'img') {
        const src = safeImage(value);
        if (src) attrs.push(`src="${escAttr(src)}" loading="lazy"`);
      } else if (name === 'src' && (tag === 'video' || tag === 'source')) {
        const src = safeMedia(value);
        if (src) attrs.push(`src="${escAttr(src)}"`);
      } else if (name === 'poster' && tag === 'video') {
        const poster = safeImage(value);
        if (poster) attrs.push(`poster="${escAttr(poster)}"`);
      } else if (tag === 'video' && ['muted', 'loop', 'playsinline', 'autoplay'].includes(name)) {
        attrs.push(name);
      } else if (name === 'type' && tag === 'source'
          && /^video\/(mp4|webm|ogg)$/i.test(value.trim())) {
        attrs.push(`type="${escAttr(value.trim().toLowerCase())}"`);
      }
    }
    return `<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}>`;
  });
  return html.trim();
}
const splitSelectors = (text) => {
  const out = []; let depth = 0, quote = null, cur = '';
  for (const ch of text) {
    if (quote) { cur += ch; if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
};
function scopeCss(input, scopeClass, max = MAX_CUSTOM_CSS) {
  let css = String(input || '').slice(0, max)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@import[^;]+;/gi, '')
    .replace(/<\/?\s*style/gi, '')
    .replace(/url\(\s*(?!['"]?(?:\/(?!\/)|data:image\/(?:png|jpeg|webp|gif);|https:\/\/))[^)]*\)/gi, 'none')
    .replace(/expression\s*\([^)]*\)/gi, 'none')
    .replace(/javascript\s*:/gi, '')
    .replace(/behavior\s*:[^;]+;?/gi, '')
    .replace(/-moz-binding\s*:[^;]+;?/gi, '')
    .replace(/position\s*:\s*fixed/gi, 'position:absolute');
  const scope = `.${scopeClass}`;
  /* @keyframes names are renamed to a scoped-unique name and every
   * animation / animation-name reference rewritten to match, so two
   * pages/sections can both define e.g. "float" without colliding.
   * Already-renamed names pass through (re-sanitizing is idempotent). */
  const keyframes = new Map();
  for (const m of css.matchAll(/@(?:-webkit-)?keyframes\s+([a-zA-Z_][\w-]*)/gi)) {
    const name = m[1];
    keyframes.set(name, name.startsWith(`${scopeClass}--`) ? name : `${scopeClass}--${name}`);
  }
  const rewriteDecls = (decls) => {
    let out = decls;
    for (const [from, to] of keyframes) {
      if (from === to) continue;
      out = out.replace(new RegExp(`(?<![\\w-])${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'g'), to);
    }
    return out;
  };
  const prefixSelectors = (selectors) => splitSelectors(selectors).map(s0 => {
    const s = s0.trim();
    if (!s || /[{};<]/.test(s)) return '';
    if (s === ':root' || s === 'body' || s === 'html' || s === '*') return scope;
    const rooted = s.replace(/^(?::root|html|body)(?=[\s>+~.#[:]|$)/, scope);
    if (rooted !== s) return rooted;
    if (s.startsWith(scope)) return s;
    return `${scope} ${s}`;
  }).filter(Boolean).join(',');
  // Recursive block walker: @media/@supports keep inner rules scoped,
  // @keyframes keep their steps with a renamed name; every other at-rule
  // (font-face, import, ...) is dropped.
  const walk = (text) => {
    let out = '', i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i);
      if (open === -1) break;
      const prelude = text.slice(i, open).trim();
      let depth = 1, j = open + 1;
      while (j < text.length && depth) {
        if (text[j] === '{') depth++;
        else if (text[j] === '}') depth--;
        j++;
      }
      const body = text.slice(open + 1, j - 1);
      const kf = /^@(?:-webkit-)?keyframes\s+([a-zA-Z_][\w-]*)$/i.exec(prelude);
      if (/^@media\b/i.test(prelude) && /^@media[\s\w():.,%/-]+$/i.test(prelude)) {
        out += `${prelude}{${walk(body)}}`;
      } else if (/^@supports\b/i.test(prelude)
          && /^@supports[\s\w():.,%/-]+$/i.test(prelude) && !/url\s*\(/i.test(prelude)) {
        out += `${prelude}{${walk(body)}}`;
      } else if (kf && keyframes.has(kf[1])) {
        // Steps (from/to/%) are not selectors to scope; declarations are
        // kept verbatim minus braces, with keyframe refs rewritten.
        const steps = [];
        let k = 0;
        while (k < body.length) {
          const o2 = body.indexOf('{', k);
          if (o2 === -1) break;
          const step = body.slice(k, o2).trim();
          let d2 = 1, j2 = o2 + 1;
          while (j2 < body.length && d2) {
            if (body[j2] === '{') d2++;
            else if (body[j2] === '}') d2--;
            j2++;
          }
          if (/^(from|to|\d+(?:\.\d+)?%)(\s*,\s*(from|to|\d+(?:\.\d+)?%))*$/i.test(step)) {
            steps.push(`${step}{${rewriteDecls(body.slice(o2 + 1, j2 - 1).replace(/[{}]/g, '').trim())}}`);
          }
          k = j2;
        }
        if (steps.length) out += `@keyframes ${keyframes.get(kf[1])}{${steps.join('')}}`;
      } else if (prelude && !prelude.startsWith('@')) {
        const sel = prefixSelectors(prelude);
        const decls = rewriteDecls(body.replace(/[{}]/g, '').trim());
        if (sel && decls) out += `${sel}{${decls}}`;
      }
      i = j;
    }
    return out;
  };
  return walk(css);
}
function sanitizeCustomSection(input = {}, fallbackId = 'custom') {
  const id = slug(input.id, fallbackId);
  const scopeClass = `orbit-custom-${id}`;
  return { id, type: 'custom', variant: 'minimal', visible: input.visible !== false,
    title_ar: clean(input.title_ar, 200), title_en: clean(input.title_en, 200),
    html: sanitizeHtml(input.html), css: scopeCss(input.css, scopeClass), scope_class: scopeClass };
}

// ---------- v2 spec blocks: background / hero media / header / motion / pages ----------
function sanitizeBackground(input, base = defaultBackground()) {
  const src = (input && typeof input === 'object') ? input : {};
  const b = { ...defaultBackground(), ...(base || {}) };
  return { type: oneOf(src.type, BACKGROUND_TYPES, b.type),
    color: hex(src.color, b.color),
    gradient_from: hex(src.gradient_from, b.gradient_from),
    gradient_to: hex(src.gradient_to, b.gradient_to),
    gradient_angle: clamp(src.gradient_angle, 0, 360, b.gradient_angle),
    image_url: safeImage(src.image_url ?? b.image_url),
    overlay_color: hex(src.overlay_color, b.overlay_color),
    overlay_opacity: clamp(src.overlay_opacity, 0, 0.9, b.overlay_opacity),
    blur: clamp(src.blur, 0, 24, b.blur),
    position: oneOf(src.position, ['center', 'top', 'bottom'], b.position),
    fixed: bool(src.fixed, b.fixed) };
}
function sanitizeHeroMedia(input, base = defaultHeroMedia()) {
  const src = (input && typeof input === 'object') ? input : {};
  const b = { ...defaultHeroMedia(), ...(base || {}) };
  return { image_url: safeImage(src.image_url ?? b.image_url),
    poster_url: safeImage(src.poster_url ?? b.poster_url),
    fit: oneOf(src.fit, ['cover', 'contain'], b.fit),
    position_x: clamp(src.position_x, 0, 100, b.position_x),
    position_y: clamp(src.position_y, 0, 100, b.position_y),
    overlay_opacity: clamp(src.overlay_opacity, 0, 0.9, b.overlay_opacity),
    height: oneOf(src.height, ['compact', 'standard', 'tall', 'full'], b.height),
    show: bool(src.show, b.show) };
}
function sanitizeHeader(input, base = defaultHeader()) {
  const src = (input && typeof input === 'object') ? input : {};
  const b = { ...defaultHeader(), ...(base || {}) };
  const variant = oneOf(src.variant, NAVBARS, b.variant);
  /* Variant changed and button settings were not picked explicitly:
   * fall back to that variant's harmonized button defaults. */
  const harmonize = src.variant && variant !== b.variant;
  const vd = HEADER_VARIANT_DEFAULTS[variant];
  const pick = (key, allowed) => (src[key] !== undefined
    ? oneOf(src[key], allowed, harmonize ? vd[key] : b[key])
    : (harmonize ? vd[key] : b[key]));
  return { variant,
    logo_size: clamp(src.logo_size, 24, 72, b.logo_size),
    nav_align: oneOf(src.nav_align, ['start', 'center', 'end'], b.nav_align),
    button_style: pick('button_style', HEADER_BUTTON_STYLES),
    button_size: pick('button_size', HEADER_BUTTON_SIZES),
    button_radius: src.button_radius !== undefined
      ? clamp(src.button_radius, 0, 99, harmonize ? vd.button_radius : b.button_radius)
      : (harmonize ? vd.button_radius : b.button_radius),
    sticky: bool(src.sticky, b.sticky),
    transparent: bool(src.transparent, b.transparent),
    glass: bool(src.glass, b.glass),
    mobile_menu: oneOf(src.mobile_menu, ['panel', 'fullscreen', 'dropdown'], b.mobile_menu),
    show_login: bool(src.show_login, b.show_login),
    show_register: bool(src.show_register, b.show_register),
    show_language: bool(src.show_language, b.show_language),
    cta_label_ar: clean(src.cta_label_ar ?? b.cta_label_ar, 80),
    cta_label_en: clean(src.cta_label_en ?? b.cta_label_en, 80),
    cta_href: safeUrl(src.cta_href ?? b.cta_href) };
}
function sanitizeMotion(input, base = defaultMotion()) {
  const src = (input && typeof input === 'object') ? input : {};
  const b = { ...defaultMotion(), ...(base || {}) };
  return { preset: oneOf(src.preset, MOTION_PRESETS, b.preset),
    hero_entrance: oneOf(src.hero_entrance, HERO_ENTRANCES, b.hero_entrance),
    reveal: oneOf(src.reveal, MOTION_REVEALS, b.reveal),
    marquee: bool(src.marquee, b.marquee),
    counters: bool(src.counters, b.counters),
    hover: oneOf(src.hover, MOTION_HOVERS, b.hover),
    parallax: bool(src.parallax, b.parallax),
    speed: clamp(src.speed, 0.5, 2, b.speed) };
}
function sanitizePage(key, input, base) {
  if (!PAGE_KEYS.includes(key)) {
    S.fail(400, `unknown page: ${key}; pages are ${PAGE_KEYS.join(', ')}`, 'unknown_page');
  }
  const src = (input && typeof input === 'object') ? input : {};
  const b = base || { enabled: false, html: '', css: '' };
  const scopeClass = `orbit-page-${key}`;
  const rawHtml = src.html !== undefined ? String(src.html || '') : String(b.html || '');
  const rawCss = src.css !== undefined ? String(src.css || '') : String(b.css || '');
  if (rawHtml.length > MAX_PAGE_HTML) {
    S.fail(400, `page html is too large (max ${MAX_PAGE_HTML} chars)`, 'page_too_large');
  }
  /* Already-scoped CSS (stored spec being re-sanitized) legitimately runs
   * longer than the raw authoring limit; allow it headroom. */
  const cssLimit = rawCss.includes(`.${scopeClass}`) ? MAX_PAGE_CSS * 2 : MAX_PAGE_CSS;
  if (rawCss.length > cssLimit) {
    S.fail(400, `page css is too large (max ${MAX_PAGE_CSS} chars)`, 'page_too_large');
  }
  return { enabled: bool(src.enabled, !!b.enabled),
    html: sanitizeHtml(rawHtml, MAX_PAGE_HTML),
    css: scopeCss(rawCss, scopeClass, cssLimit),
    scope_class: scopeClass };
}
function sanitizePages(input, base = defaultPages()) {
  const src = (input && typeof input === 'object') ? input : {};
  const out = {};
  for (const key of PAGE_KEYS) {
    out[key] = sanitizePage(key, src[key] !== undefined ? src[key] : {}, (base || {})[key]);
  }
  return out;
}

function sanitizeSection(input, i) {
  if (!input || typeof input !== 'object') return null;
  const type = oneOf(input.type, SECTION_TYPES, null);
  if (!type) return null;
  if (type === 'custom') return sanitizeCustomSection(input, `custom-${i + 1}`);
  const items = (Array.isArray(input.items) ? input.items : []).slice(0, 12).map(it => ({
    title_ar: clean(it && it.title_ar, 200), title_en: clean(it && it.title_en, 200),
    body_ar: clean(it && it.body_ar, 800), body_en: clean(it && it.body_en, 800),
    value: clean(it && it.value, 60), label_ar: clean(it && it.label_ar, 160),
    label_en: clean(it && it.label_en, 160), image_url: safeImage(it && it.image_url),
    href: safeUrl(it && it.href),
  })).filter(it => it.title_ar || it.title_en || it.body_ar || it.value || it.image_url);
  return { id: slug(input.id, `${type}-${i + 1}`), type,
    variant: oneOf(input.variant, SECTION_VARIANTS, 'cards'),
    visible: input.visible !== false,
    eyebrow_ar: clean(input.eyebrow_ar, 160), eyebrow_en: clean(input.eyebrow_en, 160),
    title_ar: clean(input.title_ar, 240), title_en: clean(input.title_en, 240),
    body_ar: clean(input.body_ar, 1200), body_en: clean(input.body_en, 1200),
    image_url: safeImage(input.image_url), items };
}
function sanitizeDesign(input = {}, base = defaultDesign()) {
  const src = (input && typeof input === 'object') ? input : {};
  const d = JSON.parse(JSON.stringify(base));
  if (src.template && TEMPLATES[src.template]) {
    const t = sanitizeDesign({ ...TEMPLATES[src.template].design, template: null }, defaultDesign(TEMPLATES[src.template].activity));
    Object.assign(d, t);
  }
  const tk = src.tokens || {};
  d.tokens = { ...d.tokens,
    mode: oneOf(tk.mode, MODES, d.tokens.mode),
    bg: hex(tk.bg, d.tokens.bg), surface: hex(tk.surface, d.tokens.surface),
    ink: hex(tk.ink, d.tokens.ink), muted: hex(tk.muted, d.tokens.muted),
    accent: hex(tk.accent, d.tokens.accent), accent2: hex(tk.accent2, d.tokens.accent2),
    line: hex(tk.line, d.tokens.line),
    radius: clamp(tk.radius, 0, 40, d.tokens.radius),
    density: oneOf(tk.density, DENSITY, d.tokens.density),
    shadow: oneOf(tk.shadow, SHADOWS, d.tokens.shadow),
    motion: oneOf(tk.motion, MOTION, d.tokens.motion),
    font: oneOf(tk.font, FONTS, d.tokens.font || 'tajawal'),
    typeScale: clamp(tk.typeScale, 0.85, 1.35, d.tokens.typeScale),
    headingWeight: [700, 800, 900].includes(Number(tk.headingWeight)) ? Number(tk.headingWeight) : d.tokens.headingWeight,
    bodyWeight: [300, 400, 500, 700].includes(Number(tk.bodyWeight)) ? Number(tk.bodyWeight) : d.tokens.bodyWeight };
  // Readable text on the accent colour, computed once server-side.
  const lum = (hexv) => [1,3,5].map(i => parseInt(hexv.slice(i,i+2),16)/255)
    .map(c => c <= 0.03928 ? c/12.92 : ((c+0.055)/1.055)**2.4)
    .reduce((a,c,i) => a + c*[0.2126,0.7152,0.0722][i], 0);
  d.tokens.onAccent = lum(d.tokens.accent) > 0.35 ? '#14100a' : '#ffffff';
  const lay = src.layout || {};
  d.layout = { hero: oneOf(lay.hero, HEROES, d.layout.hero),
    navbar: oneOf(lay.navbar, NAVBARS, d.layout.navbar),
    footer: oneOf(lay.footer, FOOTERS, d.layout.footer) };
  /* v2 blocks merge over the base (partial updates keep the rest).
   * header.variant and layout.navbar are one setting: an explicit header
   * variant wins, otherwise the navbar drives the header variant. */
  d.background = sanitizeBackground(src.background, d.background);
  d.hero_media = sanitizeHeroMedia(src.hero_media, d.hero_media);
  const headerInput = { ...(src.header || {}) };
  if (headerInput.variant === undefined && lay.navbar !== undefined) {
    headerInput.variant = lay.navbar;
  }
  d.header = sanitizeHeader(headerInput, d.header);
  d.layout.navbar = d.header.variant;
  d.motion = sanitizeMotion(src.motion, d.motion);
  if (src.motion && src.motion.preset !== undefined) d.tokens.motion = d.motion.preset;
  else if (tk.motion !== undefined) d.motion.preset = d.tokens.motion;
  d.pages = sanitizePages(src.pages, d.pages);
  const hero = src.hero || {};
  d.hero = { ...d.hero,
    eyebrow_ar: clean(hero.eyebrow_ar ?? d.hero.eyebrow_ar, 160),
    eyebrow_en: clean(hero.eyebrow_en ?? d.hero.eyebrow_en, 160),
    title_ar: clean(hero.title_ar ?? d.hero.title_ar, 240),
    title_en: clean(hero.title_en ?? d.hero.title_en, 240),
    subtitle_ar: clean(hero.subtitle_ar ?? d.hero.subtitle_ar, 600),
    subtitle_en: clean(hero.subtitle_en ?? d.hero.subtitle_en, 600),
    cta_ar: clean(hero.cta_ar ?? d.hero.cta_ar, 80),
    cta_en: clean(hero.cta_en ?? d.hero.cta_en, 80),
    cta_href: safeUrl(hero.cta_href ?? d.hero.cta_href) || '#services',
    image_url: safeImage(hero.image_url ?? d.hero.image_url) };
  if (Array.isArray(src.sections)) {
    const seen = new Set();
    d.sections = src.sections.slice(0, MAX_SECTIONS).map(sanitizeSection).filter(Boolean)
      .filter(s => { if (seen.has(s.id)) s.id = `${s.id}-${seen.size + 1}`; seen.add(s.id); return true; });
  }
  d.template = src.template && TEMPLATES[src.template] ? src.template : (d.template || null);
  if (Buffer.byteLength(JSON.stringify(d)) > MAX_DESIGN_BYTES) {
    S.fail(400, 'design is too large; shorten custom sections', 'design_too_large');
  }
  return d;
}
function designOptions() {
  return { heroes: HEROES, navbars: NAVBARS, footers: FOOTERS,
    section_types: SECTION_TYPES, section_variants: SECTION_VARIANTS,
    motion: MOTION, density: DENSITY, shadows: SHADOWS, modes: MODES,
    fonts: FONTS, font_stacks: FONT_STACKS,
    page_keys: PAGE_KEYS,
    pages: PAGE_KEYS.map(key => ({ key, scope_class: `orbit-page-${key}`,
      schema: { enabled: 'boolean', html: `string <= ${MAX_PAGE_HTML} chars`,
        css: `string <= ${MAX_PAGE_CSS} chars (auto-scoped to .orbit-page-${key})`,
        scope_class: `orbit-page-${key}` } })),
    placeholders: PLACEHOLDERS, placeholder_info: PLACEHOLDER_INFO,
    limits: { max_sections: MAX_SECTIONS, max_custom_html: MAX_CUSTOM_HTML,
      max_custom_css: MAX_CUSTOM_CSS, max_page_html: MAX_PAGE_HTML,
      max_page_css: MAX_PAGE_CSS, max_design_bytes: MAX_DESIGN_BYTES },
    tokens_schema: { mode: 'light|dark', bg: '#rrggbb', surface: '#rrggbb', ink: '#rrggbb',
      muted: '#rrggbb', accent: '#rrggbb', accent2: '#rrggbb', line: '#rrggbb',
      radius: '0..40', density: DENSITY.join('|'), shadow: SHADOWS.join('|'),
      motion: MOTION.join('|'), font: FONTS.join('|'), typeScale: '0.85..1.35',
      headingWeight: '700|800|900', bodyWeight: '300|400|500|700' },
    background_schema: { type: BACKGROUND_TYPES.join('|'), color: '#rrggbb',
      gradient_from: '#rrggbb', gradient_to: '#rrggbb', gradient_angle: '0..360',
      image_url: 'same-origin path or https URL', overlay_color: '#rrggbb',
      overlay_opacity: '0..0.9', blur: '0..24', position: 'center|top|bottom',
      fixed: 'boolean' },
    hero_media_schema: { image_url: 'same-origin path or https URL',
      poster_url: 'same-origin path or https URL', fit: 'cover|contain',
      position_x: '0..100', position_y: '0..100', overlay_opacity: '0..0.9',
      height: 'compact|standard|tall|full', show: 'boolean' },
    header_schema: { variant: `${NAVBARS.join('|')} (synced with layout.navbar)`,
      logo_size: '24..72', nav_align: 'start|center|end',
      button_style: HEADER_BUTTON_STYLES.join('|'),
      button_size: HEADER_BUTTON_SIZES.join('|'), button_radius: '0..99',
      sticky: 'boolean', transparent: 'boolean', glass: 'boolean',
      mobile_menu: 'panel|fullscreen|dropdown', show_login: 'boolean',
      show_register: 'boolean', show_language: 'boolean',
      cta_label_ar: 'string', cta_label_en: 'string',
      cta_href: '#anchor, /path or https URL',
      variant_button_defaults: HEADER_VARIANT_DEFAULTS },
    motion_schema: { preset: MOTION_PRESETS.join('|'),
      hero_entrance: HERO_ENTRANCES.join('|'), reveal: MOTION_REVEALS.join('|'),
      marquee: 'boolean', counters: 'boolean', hover: MOTION_HOVERS.join('|'),
      parallax: 'boolean', speed: '0.5..2' },
    templates: Object.entries(TEMPLATES).map(([key, t]) => ({ key,
      name_ar: t.name_ar, name_en: t.name_en, activity: t.activity,
      design: sanitizeDesign(t.design, defaultDesign(t.activity)) })),
    custom_section_rules: 'HTML/CSS only. Scripts, iframes, forms, inputs, event handlers and inline styles are stripped. Images/video may be same-origin tenant media or https; CSS url() allows same-origin, data-image or https. CSS selectors are auto-scoped to the wrapper; @media, @supports and @keyframes (auto-renamed per scope) are allowed, other at-rules are dropped. Placeholders like {{products}} are preserved and swapped for live modules.' };
}


function designGuide() {
  return { ok: true,
    purpose: 'Design this business radically with AI, as data — up to a full custom page per route. No deploy: publish applies instantly, rollback is one call.',
    workflow: [
      '1. Call list_design_options: templates, heroes/navbars/footers, section types, token/background/hero-media/header/motion schemas, page keys, placeholders and limits.',
      '2. Call get_design for the current draft + published spec; get_page_design for one page; list_placeholders before writing any custom page.',
      '3. Choose the level: (a) tokens+layout+sections, (b) background/hero_media/header/motion blocks, or (c) a FULL custom page via set_page_design — the radical option. Mix freely.',
      '4. apply_design / set_page_design / set_background / set_hero_media / set_header_design / set_motion all save a DRAFT. Call preview_design and give the owner the preview link.',
      '5. Publish only when the owner approves (publish_design, or publish:true). rollback_design restores any earlier version.',
      'In the panel the owner can also chat-design with their own AI key (POST /api/app/design/chat); it applies the same spec as a draft.'],
    full_pages: {
      how: 'pages.{home,services,products,bookings,blog,inquiry,login} each take {enabled, html, css}. Enabled pages replace the built-in page body entirely (header/footer/background/motion still apply). Write real layout HTML + CSS: gradients, keyframe animations, transforms, media queries. CSS is auto-scoped to .orbit-page-<key>; @keyframes names are auto-renamed per page.',
      placeholders_mandatory: 'Commerce must stay live: wherever products/services/plans/booking/inquiry/blog belong, put the placeholder token ({{products}}, {{services}}, {{plans}}, {{booking_form}}, {{inquiry_form}}, {{blog_posts}}) instead of hard-coding items, prices or fake forms. Identity tokens: {{tenant_name}}, {{tagline}}, {{logo}}, {{nav}}, {{account_buttons}}, {{hero_title}}, {{contact_email}}, {{contact_phone}}.',
      limits: `page html <= ${MAX_PAGE_HTML} chars, page css <= ${MAX_PAGE_CSS} chars, whole design <= ${MAX_DESIGN_BYTES} bytes.`,
      rules: 'No scripts/iframes/forms/inputs/handlers/inline styles (stripped). Images and <video muted loop playsinline autoplay poster> may use same-origin or https URLs. Prefer CSS gradients/animations over external images so the page never depends on a third-party host.' },
    header_harmony: 'header.variant is layout.navbar. When the variant changes, button_style/button_size/button_radius default to a harmonized set per variant (floating→pill, minimal→minimal/sm, centered→soft, classic/dark-bar→solid) unless you set them explicitly. Match logo_size, nav_align, sticky/transparent/glass and mobile_menu to the page mood; a transparent+glass header suits a full-bleed hero, a dark-bar suits a bold store.',
    motion: 'motion.preset (none/subtle/lively/cinematic/playful) sets the overall feel; hero_entrance, reveal, marquee, counters, hover, parallax and speed (0.5..2) fine-tune it. Custom-page CSS animations run on top — keep them transform/opacity based and respect the preset: none means no gratuitous movement.',
    background_and_hero: 'background is the page canvas (color/gradient/image + overlay/blur/position/fixed). hero_media is the hero image layer (fit, focal position_x/y, overlay, height compact..full, show). Use a gradient or image background for atmosphere, hero_media when the business has a real photo worth leading with.',
    inspiration: {
      how: 'The owner may give you a screenshot, a link, or a description of a site whose design they like. Translate its STYLE into this design system: layout structure, palette mood, typography scale and weights, hero composition, section rhythm, spacing density, radius and motion level. Then implement that spirit originally with tokens, layout variants, background/header/motion and custom pages.',
      steps: [
        'Look at the reference: dominant background, accent colour, heading size/weight, hero shape (split/centered/full-bleed/editorial/booking-first/product-showcase), navbar and footer style, section order and rhythm.',
        'Map each observation to tokens/layout/blocks; where no variant matches, write an original full custom page in the same spirit, with placeholders for commerce.',
        'Use the owner business name, copy, services and images — never the reference site content.',
        'Save as draft, preview, and let the owner compare before publishing.'],
      copyright_boundary: 'Inspiration means style and structure only. Never copy another site text, images, logo, icons, brand name or assets, and never reproduce its design pixel-for-pixel. The result must be an original implementation for this business.' },
    arabic_example_prompts: [
      'صمم صفحتي بروح هذا الموقع اللي أرفقت صورته: نفس الهدوء والألوان وحجم العناوين، لكن بمحتوى نشاطي واسمي.',
      'شوف رابط هذا الموقع وصمم صفحتي بأسلوب قريب منه: هيرو كبير ومساحات واسعة، بدون نسخ نصوصه أو صوره.',
      'أبغى تصميم جذري مختلف تمامًا: خلفية داكنة، عناوين ضخمة، وصفحة رئيسية مخصصة كاملة من عندك.',
      'غيّر الألوان لهوية عيادتي وخلّ الحجز أول شيء يشوفه الزائر، وورّني معاينة قبل النشر.',
      'خلّ الهيدر عائم وزجاجي والأزرار دائرية، والحركة سينمائية، وغيّر خلفية الصفحة لتدرّج من هويتي.'],
    safety: designOptions().custom_section_rules };
}

// ---------- persistence ----------
async function ensureRow(db, tenant) {
  const base = sanitizeDesign({}, defaultDesign(tenant.activity || 'general'));
  const row = (await db.query(
    `INSERT INTO tenant_designs(tenant_id, draft, published)
     VALUES ($1,$2,$2) ON CONFLICT (tenant_id) DO NOTHING
     RETURNING *`, [tenant.id, base])).rows[0];
  if (row) return row;
  return (await db.query('SELECT * FROM tenant_designs WHERE tenant_id=$1', [tenant.id])).rows[0];
}
const aiKeyStatus = (row) => ({ configured: !!(row && row.ai_key_sealed),
  provider: (row && row.ai_provider) || null, model: (row && row.ai_model) || null,
  base_url: (row && row.ai_base_url) || null });
const present = (row, versions = []) => ({ ok: true, ai_key: aiKeyStatus(row),
  draft: sanitizeDesign(row.draft || {}), published: sanitizeDesign(row.published || {}),
  draft_version: row.draft_version, published_version: row.published_version,
  has_unpublished: JSON.stringify(row.draft) !== JSON.stringify(row.published),
  updated_at: row.updated_at,
  versions: versions.map(v => ({ id: Number(v.id), version: v.version, source: v.source,
    actor: v.actor, note: v.note, created_at: v.created_at })) });
async function getDesign(tenant) {
  const row = await ensureRow({ query }, tenant);
  const versions = (await query(
    `SELECT id, version, source, actor, note, created_at FROM tenant_design_versions
      WHERE tenant_id=$1 ORDER BY version DESC LIMIT 30`, [tenant.id])).rows;
  return present(row, versions);
}
async function saveDraft(tenant, input, actor, source = 'panel') {
  return tx(async (db) => {
    const row = await ensureRow(db, tenant);
    const draft = sanitizeDesign(input && input.design ? input.design : input, sanitizeDesign(row.draft || {}));
    const next = (await db.query(
      `UPDATE tenant_designs SET draft=$2, draft_version=draft_version+1, updated_at=now()
        WHERE tenant_id=$1 RETURNING *`, [tenant.id, draft])).rows[0];
    await S.auditSaas(db, actor, tenant.id, 'design.draft_saved', { source, draft_version: next.draft_version });
    return present(next);
  });
}
async function publishDesign(tenant, actor, source = 'panel', note = null) {
  return tx(async (db) => {
    const row = await ensureRow(db, tenant);
    const design = sanitizeDesign(row.draft || {});
    const version = row.published_version + 1;
    const next = (await db.query(
      `UPDATE tenant_designs SET published=$2, published_version=$3, updated_at=now()
        WHERE tenant_id=$1 RETURNING *`, [tenant.id, design, version])).rows[0];
    await db.query(
      `INSERT INTO tenant_design_versions(tenant_id, version, design, source, actor, note)
       VALUES ($1,$2,$3,$4,$5,$6)`, [tenant.id, version, design, source, actor, clean(note, 300) || null]);
    await S.auditSaas(db, actor, tenant.id, 'design.published', { source, version });
    return present(next);
  });
}
async function applyDesign(tenant, input, actor, source = 'mcp') {
  const saved = await saveDraft(tenant, input, actor, source);
  if (input && input.publish === true) return publishDesign(tenant, actor, source, input.note);
  return saved;
}
async function createCustomSection(tenant, input, actor, source = 'mcp') {
  const state = await getDesign(tenant);
  const section = sanitizeCustomSection(input || {}, `custom-${state.draft.sections.length + 1}`);
  if (!section.html) S.fail(400, 'custom section html is empty after sanitization', 'empty_custom_section');
  const sections = state.draft.sections.filter(s => s.id !== section.id);
  if (sections.length >= MAX_SECTIONS) S.fail(400, `at most ${MAX_SECTIONS} sections`, 'too_many_sections');
  const at = Number.isInteger(input && input.position)
    ? Math.min(sections.length, Math.max(0, input.position)) : sections.length;
  sections.splice(at, 0, section);
  const saved = await saveDraft(tenant, { ...state.draft, sections }, actor, source);
  if (input && input.publish === true) return publishDesign(tenant, actor, source, 'custom section');
  return { ...saved, section };
}
// ---------- per-page + block operations (all draft-first) ----------
async function getPageDesign(tenant, page) {
  if (!PAGE_KEYS.includes(page)) {
    S.fail(400, `unknown page: ${page}; pages are ${PAGE_KEYS.join(', ')}`, 'unknown_page');
  }
  const state = await getDesign(tenant);
  const p = state.draft.pages[page];
  return { ok: true, page: { key: page, ...p }, page_key: page,
    enabled: p.enabled, html: p.html, css: p.css, scope_class: p.scope_class,
    placeholders: PLACEHOLDERS, placeholder_info: PLACEHOLDER_INFO,
    draft_version: state.draft_version, published_version: state.published_version };
}
async function setPageDesign(tenant, page, input = {}, actor, source = 'panel') {
  if (!PAGE_KEYS.includes(page)) {
    S.fail(400, `unknown page: ${page}; pages are ${PAGE_KEYS.join(', ')}`, 'unknown_page');
  }
  const state = await getDesign(tenant);
  const patch = { ...(input || {}) };
  delete patch.publish;
  const next = sanitizePage(page, patch, state.draft.pages[page]);
  const saved = await saveDraft(tenant,
    { ...state.draft, pages: { ...state.draft.pages, [page]: next } }, actor, source);
  const out = input && input.publish === true
    ? await publishDesign(tenant, actor, source, `page ${page}`) : saved;
  return { ...out, page: { key: page, ...out.draft.pages[page] }, page_key: page };
}
/* Publishing is global (one version covers the whole design); publishPage
 * is the per-page spelling of "make my page draft live". */
async function publishPage(tenant, page, actor, source = 'panel') {
  if (!PAGE_KEYS.includes(page)) {
    S.fail(400, `unknown page: ${page}; pages are ${PAGE_KEYS.join(', ')}`, 'unknown_page');
  }
  const out = await publishDesign(tenant, actor, source, `page ${page}`);
  return { ...out, page: { key: page, ...out.published.pages[page] }, page_key: page };
}
const blockSetter = (field, sanitize) => async (tenant, input = {}, actor, source = 'panel') => {
  const state = await getDesign(tenant);
  const raw = (input && typeof input === 'object' && input[field]
    && typeof input[field] === 'object') ? input[field] : (input || {});
  const patch = { ...raw };
  delete patch.publish;
  const next = sanitize(patch, state.draft[field]);
  /* Header variant also drives layout.navbar (sanitizeDesign syncs). */
  const saved = await saveDraft(tenant, { ...state.draft, [field]: next }, actor, source);
  const out = input && input.publish === true
    ? await publishDesign(tenant, actor, source, field) : saved;
  return { ...out, [field]: out.draft[field] };
};
const setBackground = blockSetter('background', sanitizeBackground);
const setHeroMedia = blockSetter('hero_media', sanitizeHeroMedia);
const setHeaderDesign = blockSetter('header', sanitizeHeader);
const setMotion = blockSetter('motion', sanitizeMotion);

// ---------- tenant AI key (sealed at rest, never returned) ----------
const AI_PROVIDERS = ['openai', 'anthropic', 'openai-compatible'];
const AI_DEFAULT_MODELS = { openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest', 'openai-compatible': 'gpt-4o-mini' };
const AI_DEFAULT_BASE = { openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1' };
function isPrivateIp(ip) {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip || '');
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19))
      || a >= 224;
  }
  const v6 = String(ip || '').toLowerCase();
  if (v6.startsWith('::ffff:')) return isPrivateIp(v6.slice(7));
  return v6 === '::1' || v6 === '::' || /^fe[89ab]/.test(v6) || /^f[cd]/.test(v6);
}
/** SSRF guard for a tenant-supplied AI base_url: https only, no credentials,
 * no localhost / private / metadata hosts. Returns the normalized base. */
function assertSafeBaseUrl(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch (_) {
    S.fail(400, 'base_url غير صالح — اكتب رابطًا كاملًا يبدأ بـ https://', 'ai_base_url_invalid');
  }
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (u.protocol !== 'https:' || u.username || u.password
      || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')
      || host === 'metadata.google.internal' || isPrivateIp(host)) {
    S.fail(400, 'base_url مرفوض: لازم https على نطاق عام (مو localhost أو عنوان داخلي)',
      'ai_base_url_blocked');
  }
  return u.toString().replace(/\/+$/, '');
}
async function assertBaseResolvesPublic(baseUrl) {
  const host = new URL(baseUrl).hostname;
  if (/^[\d.]+$/.test(host) || host.includes(':')) return; // literal IP already checked
  let addrs;
  try { addrs = await dns.promises.lookup(host, { all: true }); }
  catch (_) { S.fail(502, 'تعذّر الوصول لمزوّد الذكاء — تأكد من base_url', 'ai_provider_unreachable'); }
  if (!addrs.length || addrs.some(a => isPrivateIp(a.address))) {
    S.fail(400, 'base_url مرفوض: النطاق يشير لعنوان داخلي', 'ai_base_url_blocked');
  }
}
async function getAiKeyStatus(tenant) {
  const row = await ensureRow({ query }, tenant);
  return { ok: true, ai_key: aiKeyStatus(row) };
}
async function setAiKey(tenant, input = {}, actor) {
  const provider = oneOf(input.provider, AI_PROVIDERS, null);
  if (!provider) S.fail(400, `provider must be one of ${AI_PROVIDERS.join(', ')}`, 'ai_provider_invalid');
  const apiKey = String(input.api_key || '').trim();
  if (apiKey.length < 8 || apiKey.length > 500) {
    S.fail(400, 'api_key مطلوب (من 8 إلى 500 حرف)', 'ai_key_invalid');
  }
  const model = clean(input.model, 120) || AI_DEFAULT_MODELS[provider];
  let baseUrl = null;
  if (provider === 'openai-compatible') {
    if (!input.base_url) S.fail(400, 'base_url مطلوب لمزوّد openai-compatible', 'ai_base_url_required');
    baseUrl = assertSafeBaseUrl(input.base_url);
  } else if (provider === 'openai' && input.base_url) {
    baseUrl = assertSafeBaseUrl(input.base_url);
  } // anthropic always uses the official host
  await ensureRow({ query }, tenant);
  const row = (await query(
    `UPDATE tenant_designs SET ai_provider=$2, ai_model=$3, ai_base_url=$4,
       ai_key_sealed=$5, updated_at=now() WHERE tenant_id=$1 RETURNING *`,
    [tenant.id, provider, model, baseUrl, SECRETS.seal(apiKey)])).rows[0];
  await S.auditSaas({ query }, actor, tenant.id, 'design.ai_key_set', { provider, model });
  return { ok: true, ai_key: aiKeyStatus(row) };
}
async function deleteAiKey(tenant, actor) {
  await ensureRow({ query }, tenant);
  const row = (await query(
    `UPDATE tenant_designs SET ai_provider=NULL, ai_model=NULL, ai_base_url=NULL,
       ai_key_sealed=NULL, updated_at=now() WHERE tenant_id=$1 RETURNING *`,
    [tenant.id])).rows[0];
  await S.auditSaas({ query }, actor, tenant.id, 'design.ai_key_deleted', {});
  return { ok: true, ai_key: aiKeyStatus(row) };
}

// ---------- chat-design with the tenant's own AI key ----------
function parseAiDesignResponse(text) {
  let raw = String(text || '').trim()
    .replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const first = raw.indexOf('{'); const last = raw.lastIndexOf('}');
  if (first === -1 || last <= first) {
    S.fail(502, 'رد الذكاء ما كان بصيغة مفهومة — جرّب مرة ثانية بصياغة أبسط', 'ai_bad_response');
  }
  let parsed;
  try { parsed = JSON.parse(raw.slice(first, last + 1)); }
  catch (_) {
    S.fail(502, 'رد الذكاء ما كان بصيغة مفهومة — جرّب مرة ثانية بصياغة أبسط', 'ai_bad_response');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    S.fail(502, 'رد الذكاء ما كان بصيغة مفهومة — جرّب مرة ثانية بصياغة أبسط', 'ai_bad_response');
  }
  const design = (parsed.design && typeof parsed.design === 'object'
    && !Array.isArray(parsed.design)) ? parsed.design : null;
  let page = null;
  if (parsed.page && typeof parsed.page === 'object' && PAGE_KEYS.includes(parsed.page.key)) {
    page = { key: parsed.page.key, html: parsed.page.html, css: parsed.page.css,
      enabled: parsed.page.enabled !== false };
  }
  return { reply_ar: clean(parsed.reply_ar || parsed.reply, 2000)
      || 'تم تجهيز التصميم كمسودة — راجع المعاينة قبل النشر.',
    design, page };
}
/* Pure merge of a parsed AI answer into a saveDraft input (unit-testable). */
function mergeAiResponse(currentDraft, parsed) {
  const input = { ...(parsed.design || {}) };
  if (parsed.page) {
    input.pages = { ...(input.pages || {}),
      [parsed.page.key]: { html: parsed.page.html, css: parsed.page.css,
        enabled: parsed.page.enabled } };
  }
  return Object.keys(input).length ? input : null;
}
function buildAiSystemPrompt(tenant, draft, pageKey) {
  const opts = designOptions();
  const summary = { tokens: draft.tokens, layout: draft.layout,
    background: draft.background, hero_media: draft.hero_media,
    header: draft.header, motion: draft.motion, hero: draft.hero,
    sections: draft.sections.map(s => s.type),
    pages_enabled: PAGE_KEYS.filter(k => draft.pages[k].enabled) };
  const currentPage = pageKey && draft.pages[pageKey].html
    ? `\nCurrent ${pageKey} page HTML:\n${draft.pages[pageKey].html.slice(0, 20000)}\nCurrent ${pageKey} page CSS:\n${draft.pages[pageKey].css.slice(0, 20000)}`
    : '';
  return `You are the design assistant inside NX Orbit for the business "${tenant.name}" (activity: ${tenant.activity || 'general'}). You redesign its public page radically, as data. Reply in Arabic (Saudi dialect, plain words).
Return ONLY one JSON object, no markdown fences, no commentary:
{"reply_ar":"short Arabic summary of what you changed","design":{partial design spec},"page":{"key":"home","html":"...","css":"...","enabled":true}}
Include "design" and/or "page" only when you change something; omit both for a pure answer.
Design spec (partial merge over current draft): tokens ${JSON.stringify(opts.tokens_schema)}; layout {hero:${opts.heroes.join('|')}, navbar:${opts.navbars.join('|')}, footer:${opts.footers.join('|')}}; background ${JSON.stringify(opts.background_schema)}; hero_media ${JSON.stringify(opts.hero_media_schema)}; header ${JSON.stringify(opts.header_schema)}; motion ${JSON.stringify(opts.motion_schema)}; hero {eyebrow_ar,title_ar,subtitle_ar,cta_ar,cta_href,image_url}; sections ordered list of {type:${opts.section_types.join('|')},variant,title_ar,items:[{title_ar,body_ar}]}; template one of ${opts.templates.map(t => t.key).join('|')}.
Full custom pages: keys ${PAGE_KEYS.join('|')}. HTML/CSS only — no scripts, iframes, forms, inputs, inline styles or event handlers (stripped server-side). CSS is auto-scoped; @media/@supports/@keyframes allowed (keyframes auto-renamed). Images/video: same-origin or https; prefer CSS gradients/animations over external images. RTL Arabic layout, mobile responsive.
MANDATORY placeholders for live commerce — never hard-code products, prices or fake forms: ${PLACEHOLDERS.join(' ')}. Put {{products}}/{{services}}/{{plans}}/{{booking_form}}/{{inquiry_form}}/{{blog_posts}} exactly where that live module belongs.
Header harmony: when you change header.variant, button defaults harmonize per variant unless you set button_style/button_size/button_radius. Match motion preset to the mood.
The result is saved as a DRAFT for owner preview — never claim it is published.
Current draft summary: ${JSON.stringify(summary)}${currentPage}`;
}
async function callAiProvider(row, apiKey, system, messages) {
  const provider = row.ai_provider;
  const model = row.ai_model || AI_DEFAULT_MODELS[provider] || 'gpt-4o-mini';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  const scrub = (t) => String(t || '').split(apiKey).join('***').slice(0, 300);
  try {
    let res;
    if (provider === 'anthropic') {
      res = await fetch(`${AI_DEFAULT_BASE.anthropic}/messages`, {
        method: 'POST', signal: controller.signal,
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey,
          'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: 16000, system, messages }) });
    } else {
      const base = row.ai_base_url || AI_DEFAULT_BASE.openai;
      if (row.ai_base_url) await assertBaseResolvesPublic(base);
      res = await fetch(`${base.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST', signal: controller.signal,
        headers: { 'content-type': 'application/json',
          authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, temperature: 0.7,
          ...(provider === 'openai' ? { response_format: { type: 'json_object' } } : {}),
          messages: [{ role: 'system', content: system }, ...messages] }) });
    }
    const text = await res.text();
    if (!res.ok) {
      let detail = '';
      try { detail = (JSON.parse(text).error || {}).message || ''; } catch (_) { /* plain */ }
      S.fail(502, `مزوّد الذكاء رفض الطلب (${res.status})${detail ? `: ${scrub(detail)}` : ''} — تأكد من المفتاح والموديل`,
        'ai_provider_error');
    }
    let data;
    try { data = JSON.parse(text); } catch (_) {
      S.fail(502, 'رد مزوّد الذكاء ما كان مفهومًا', 'ai_bad_response');
    }
    const content = provider === 'anthropic'
      ? (Array.isArray(data.content) ? data.content.filter(b => b && b.type === 'text')
          .map(b => b.text).join('\n') : '')
      : (((data.choices || [])[0] || {}).message || {}).content || '';
    if (!content) S.fail(502, 'مزوّد الذكاء رد بدون محتوى — جرّب مرة ثانية', 'ai_bad_response');
    return content;
  } catch (e) {
    if (e && e.code) throw e;
    if (e && e.name === 'AbortError') {
      S.fail(504, 'مزوّد الذكاء تأخر أكثر من دقيقة — جرّب مرة ثانية', 'ai_timeout');
    }
    S.fail(502, 'تعذّر الوصول لمزوّد الذكاء — تأكد من المفتاح والاتصال', 'ai_provider_unreachable');
  } finally { clearTimeout(timer); }
}
async function chatDesign(tenant, input = {}, actor) {
  const message = clean(input.message, 4000);
  if (!message) S.fail(400, 'اكتب وش تبغى تغيّر في التصميم', 'message_required');
  const pageKey = input.page ? (PAGE_KEYS.includes(input.page) ? input.page
    : S.fail(400, `unknown page: ${input.page}`, 'unknown_page')) : null;
  const history = (Array.isArray(input.history) ? input.history : []).slice(-10)
    .filter(h => h && ['user', 'assistant'].includes(h.role) && clean(h.content, 4000))
    .map(h => ({ role: h.role, content: clean(h.content, 4000) }));
  const row = await ensureRow({ query }, tenant);
  const apiKey = row.ai_key_sealed ? SECRETS.open(row.ai_key_sealed) : null;
  if (!apiKey) {
    S.fail(400, 'ما فيه مفتاح ذكاء محفوظ — أضف مفتاحك من إعدادات التصميم (OpenAI أو Anthropic أو أي مزوّد متوافق) وبعدها صمم بالمحادثة',
      'ai_key_missing');
  }
  const state = await getDesign(tenant);
  const system = buildAiSystemPrompt(tenant, state.draft, pageKey);
  const content = await callAiProvider(row, apiKey, system,
    [...history, { role: 'user', content: pageKey
      ? `الصفحة المطلوبة: ${pageKey}\n${message}` : message }]);
  const parsed = parseAiDesignResponse(content);
  const mergeInput = mergeAiResponse(state.draft, parsed);
  let saved = state;
  if (mergeInput) saved = await saveDraft(tenant, mergeInput, actor, 'ai-chat');
  const preview = await previewDesign(tenant, actor);
  await S.auditSaas({ query }, actor, tenant.id, 'design.ai_chat',
    { provider: row.ai_provider, model: row.ai_model, page: pageKey,
      changed: !!mergeInput });
  const d = saved.draft;
  return { ok: true, reply: parsed.reply_ar, reply_ar: parsed.reply_ar,
    changed: !!mergeInput, preview_url: preview.preview_url,
    draft: { draft_version: saved.draft_version,
      published_version: saved.published_version,
      has_unpublished: saved.has_unpublished, template: d.template,
      tokens: d.tokens, layout: d.layout, background: d.background,
      hero_media: d.hero_media, header: d.header, motion: d.motion,
      pages_enabled: PAGE_KEYS.filter(k => d.pages[k].enabled),
      page: parsed.page ? { key: parsed.page.key, ...d.pages[parsed.page.key] } : null } };
}

async function rollbackDesign(tenant, version, actor, source = 'panel') {
  return tx(async (db) => {
    const row = await ensureRow(db, tenant);
    const target = version
      ? (await db.query('SELECT * FROM tenant_design_versions WHERE tenant_id=$1 AND version=$2',
          [tenant.id, Number(version)])).rows[0]
      : (await db.query(`SELECT * FROM tenant_design_versions WHERE tenant_id=$1
           AND version < $2 ORDER BY version DESC LIMIT 1`, [tenant.id, row.published_version])).rows[0];
    if (!target) S.fail(404, 'no earlier design version to roll back to', 'not_found');
    const design = sanitizeDesign(target.design || {});
    const nextVersion = row.published_version + 1;
    const next = (await db.query(
      `UPDATE tenant_designs SET draft=$2, published=$2, draft_version=draft_version+1,
         published_version=$3, updated_at=now() WHERE tenant_id=$1 RETURNING *`,
      [tenant.id, design, nextVersion])).rows[0];
    await db.query(
      `INSERT INTO tenant_design_versions(tenant_id, version, design, source, actor, note)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [tenant.id, nextVersion, design, source, actor, `rollback to v${target.version}`]);
    await S.auditSaas(db, actor, tenant.id, 'design.rolled_back',
      { source, from_version: row.published_version, to_version: target.version, version: nextVersion });
    return present(next);
  });
}
async function previewDesign(tenant, actor) {
  const token = crypto.randomBytes(24).toString('hex');
  await ensureRow({ query }, tenant);
  await query(
    `UPDATE tenant_designs SET preview_token_hash=$2,
       preview_expires_at=now() + interval '2 hours', updated_at=now() WHERE tenant_id=$1`,
    [tenant.id, S.sha256(token)]);
  await S.auditSaas({ query }, actor, tenant.id, 'design.preview_created', {});
  return { ok: true, preview_url: `${S.storefrontUrl(tenant)}?design_preview=${token}`,
    expires_in_hours: 2 };
}
/** Published design for the public page; a valid preview token swaps in
 * the draft. Returns null for the platform tenant / no design row yet. */
async function publicDesign(tenant, previewToken) {
  if (!tenant || tenant.slug === 'orbit') return null;
  const row = (await query('SELECT * FROM tenant_designs WHERE tenant_id=$1', [tenant.id]))
    .rows[0];
  if (!row) return null;
  const preview = previewToken && row.preview_token_hash
    && row.preview_expires_at && new Date(row.preview_expires_at) > new Date()
    && crypto.timingSafeEqual(Buffer.from(S.sha256(previewToken)), Buffer.from(row.preview_token_hash));
  return { ...sanitizeDesign(preview ? row.draft : row.published),
    preview: !!preview, published_version: row.published_version };
}

module.exports = { HEROES, NAVBARS, FOOTERS, SECTION_TYPES, SECTION_VARIANTS, TEMPLATES,
  PAGE_KEYS, PLACEHOLDERS, PLACEHOLDER_INFO, FONTS, FONT_STACKS,
  MAX_DESIGN_BYTES, MAX_PAGE_HTML, MAX_PAGE_CSS, AI_PROVIDERS, AI_DEFAULT_MODELS,
  defaultDesign, defaultBackground, defaultHeroMedia, defaultHeader, defaultMotion,
  defaultPages, sanitizeDesign, sanitizeHtml, scopeCss, sanitizeCustomSection,
  sanitizeBackground, sanitizeHeroMedia, sanitizeHeader, sanitizeMotion,
  sanitizePage, sanitizePages,
  designOptions, getDesign, saveDraft, publishDesign, applyDesign, createCustomSection,
  getPageDesign, setPageDesign, publishPage,
  setBackground, setHeroMedia, setHeaderDesign, setMotion,
  aiKeyStatus, getAiKeyStatus, setAiKey, deleteAiKey,
  assertSafeBaseUrl, isPrivateIp, parseAiDesignResponse, mergeAiResponse,
  buildAiSystemPrompt, chatDesign,
  rollbackDesign, previewDesign, publicDesign, designGuide };
