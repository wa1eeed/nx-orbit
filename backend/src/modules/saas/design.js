'use strict';
/* Radical per-tenant AI design, stored as data and rendered instantly.
 * A design is tokens + layout variants + an ordered section list. The
 * radical escape hatch is a custom HTML/CSS section, sanitized here and
 * CSS-scoped to one wrapper class so it cannot script, load external
 * resources, or restyle the rest of the page. Draft and published specs
 * live in tenant_designs; every publish/rollback writes a version row. */
const crypto = require('crypto');
const { query, tx } = require('../../db/pool');
const S = require('./service');

const MAX_DESIGN_BYTES = 180000;
const MAX_CUSTOM_HTML = 60000;
const MAX_CUSTOM_CSS = 60000;
const MAX_SECTIONS = 30;
const HEROES = ['split', 'centered', 'full-bleed', 'product-showcase', 'booking-first', 'editorial'];
const NAVBARS = ['classic', 'floating', 'minimal', 'centered', 'dark-bar'];
const FOOTERS = ['classic', 'minimal', 'editorial', 'dark', 'cta'];
const SECTION_TYPES = ['features', 'gallery', 'testimonials', 'pricing', 'faq', 'stats', 'cta',
  'custom', 'services', 'products', 'subscriptions', 'booking', 'how', 'inquiry'];
const SECTION_VARIANTS = ['grid', 'list', 'cards', 'split', 'band', 'editorial', 'minimal'];
const MOTION = ['none', 'subtle', 'lively'];
const DENSITY = ['compact', 'comfortable', 'spacious'];
const SHADOWS = ['none', 'soft', 'strong'];
const MODES = ['light', 'dark'];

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
  const u = clean(v, 700);
  if (!u) return '';
  if (/^(#|\/(?!\/))/.test(u)) return u;
  if (/^(mailto:|tel:)/i.test(u)) return u;
  return '';
};
const safeImage = (v) => {
  const u = clean(v, 700);
  if (/^\/(?!\/)/.test(u)) return u; // tenant media / same-origin only
  if (/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(u) && u.length < 300000) return u;
  return '';
};

function defaultDesign(activity = 'general') {
  return {
    version: 1, template: null, activity,
    tokens: { mode: 'light', bg: '#faf6ee', surface: '#ffffff', ink: '#17233b',
      muted: '#5b6474', accent: '#0e6b5c', accent2: '#a8740a', line: '#e7ddc9',
      radius: 18, density: 'comfortable', shadow: 'soft', motion: 'subtle',
      typeScale: 1, headingWeight: 900, bodyWeight: 400 },
    layout: { hero: 'split', navbar: 'classic', footer: 'classic' },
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
 * navbar, footer, radius, density, type and section order all change. */
const TEMPLATES = {
  clinic: { name_ar: 'عيادة هادئة', name_en: 'Calm clinic', activity: 'clinic',
    design: { template: 'clinic',
      tokens: { mode: 'light', bg: '#eef7f4', surface: '#ffffff', ink: '#123332',
        muted: '#55706d', accent: '#0b7a6e', accent2: '#7ac5b8', line: '#cfe6df',
        radius: 28, density: 'spacious', shadow: 'soft', motion: 'subtle',
        typeScale: 1.05, headingWeight: 800, bodyWeight: 400 },
      layout: { hero: 'booking-first', navbar: 'floating', footer: 'minimal' },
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
        typeScale: 1.15, headingWeight: 900, bodyWeight: 500 },
      layout: { hero: 'product-showcase', navbar: 'dark-bar', footer: 'dark' },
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
        typeScale: 1.2, headingWeight: 900, bodyWeight: 400 },
      layout: { hero: 'editorial', navbar: 'minimal', footer: 'editorial' },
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
        typeScale: 1.08, headingWeight: 900, bodyWeight: 400 },
      layout: { hero: 'centered', navbar: 'centered', footer: 'cta' },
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

// ---------- custom section sanitization ----------
const ALLOWED_TAGS = new Set(['div', 'section', 'article', 'header', 'footer', 'main', 'aside',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'span', 'a', 'img', 'ul', 'ol', 'li', 'strong',
  'em', 'small', 'figure', 'figcaption', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'td',
  'th', 'br', 'hr', 'button', 'details', 'summary']);
const DROP_WITH_CONTENT = /<(script|style|iframe|object|embed|form|input|textarea|select|option|link|meta|base|title|noscript|template|svg|math|video|audio|source|canvas)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const escAttr = (v) => String(v).replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function sanitizeHtml(input) {
  let html = String(input || '').slice(0, MAX_CUSTOM_HTML);
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  let prev;
  do { prev = html; html = html.replace(DROP_WITH_CONTENT, ''); } while (html !== prev);
  html = html.replace(/<\/?([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g, (m, rawTag, rawAttrs) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (/^<\//.test(m)) return `</${tag}>`;
    const attrs = [];
    const attrRe = /([a-zA-Z-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/g;
    let a;
    while ((a = attrRe.exec(rawAttrs || ''))) {
      const name = a[1].toLowerCase();
      const value = a[2] ?? a[3] ?? a[4] ?? '';
      if (name.startsWith('on') || name === 'style' || name === 'srcset' || name === 'formaction') continue;
      if (['class', 'id', 'title', 'alt', 'dir', 'lang', 'aria-label', 'colspan', 'rowspan'].includes(name)) {
        attrs.push(`${name}="${escAttr(value.slice(0, 300))}"`);
      } else if (name === 'href' && tag === 'a') {
        const href = safeUrl(value);
        if (href) attrs.push(`href="${escAttr(href)}"`);
      } else if (name === 'src' && tag === 'img') {
        const src = safeImage(value);
        if (src) attrs.push(`src="${escAttr(src)}" loading="lazy"`);
      }
    }
    return `<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}>`;
  });
  return html.trim();
}
function scopeCss(input, scopeClass) {
  let css = String(input || '').slice(0, MAX_CUSTOM_CSS)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@import[^;]+;/gi, '')
    .replace(/url\(\s*(?!['"]?(?:\/|data:image\/))[^)]*\)/gi, 'none')
    .replace(/expression\s*\([^)]*\)/gi, 'none')
    .replace(/javascript\s*:/gi, '')
    .replace(/behavior\s*:[^;]+;?/gi, '')
    .replace(/-moz-binding\s*:[^;]+;?/gi, '')
    .replace(/position\s*:\s*fixed/gi, 'position:absolute');
  const scope = `.${scopeClass}`;
  const prefixSelectors = (selectors) => selectors.split(',').map(s0 => {
    const s = s0.trim();
    if (!s || /[{}<>]/.test(s)) return '';
    if (s === ':root' || s === 'body' || s === 'html' || s === '*') return scope;
    if (s.startsWith(scope)) return s;
    return `${scope} ${s}`;
  }).filter(Boolean).join(',');
  // Recursive block walker: @media keeps its inner rules scoped; every
  // other at-rule (keyframes/font-face/supports) is dropped.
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
      if (/^@media\b/i.test(prelude) && /^@media[\s\w():.,-]+$/i.test(prelude)) {
        out += `${prelude}{${walk(body)}}`;
      } else if (prelude && !prelude.startsWith('@')) {
        const sel = prefixSelectors(prelude);
        const decls = body.replace(/[{}]/g, '').trim();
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
    limits: { max_sections: MAX_SECTIONS, max_custom_html: MAX_CUSTOM_HTML,
      max_custom_css: MAX_CUSTOM_CSS, max_design_bytes: MAX_DESIGN_BYTES },
    tokens_schema: { mode: 'light|dark', bg: '#rrggbb', surface: '#rrggbb', ink: '#rrggbb',
      muted: '#rrggbb', accent: '#rrggbb', accent2: '#rrggbb', line: '#rrggbb',
      radius: '0..40', density: DENSITY.join('|'), shadow: SHADOWS.join('|'),
      motion: MOTION.join('|'), typeScale: '0.85..1.35',
      headingWeight: '700|800|900', bodyWeight: '300|400|500|700' },
    templates: Object.entries(TEMPLATES).map(([key, t]) => ({ key,
      name_ar: t.name_ar, name_en: t.name_en, activity: t.activity,
      design: sanitizeDesign(t.design, defaultDesign(t.activity)) })),
    custom_section_rules: 'HTML/CSS only. Scripts, iframes, forms, event handlers, inline styles and external URLs are stripped. Images must be same-origin tenant media paths. CSS selectors are auto-scoped to the section wrapper; @media is allowed, other at-rules are dropped.' };
}


function designGuide() {
  return { ok: true,
    purpose: 'Design this business page radically with AI, as data. No deploy: publish applies instantly, rollback is one call.',
    workflow: [
      '1. Call list_design_options to see templates, heroes, navbars, footers, section types, token schema and limits.',
      '2. Call get_design to see the current draft and published design.',
      '3. Build a spec: tokens (palette/type/radius/density/shadow/motion), layout (hero/navbar/footer), hero copy, ordered sections. For a truly radical look add custom HTML/CSS sections with create_custom_section.',
      '4. apply_design saves a DRAFT. Call preview_design and give the owner the preview link.',
      '5. Publish only when the owner approves (publish_design, or publish:true). rollback_design restores any earlier version.'],
    inspiration: {
      how: 'The owner may give you a screenshot, a link, or a description of a site whose design they like. Translate its STYLE into this design system: layout structure, palette mood, typography scale and weights, hero composition, section rhythm, spacing density, radius and motion level. Then implement that spirit originally with tokens, layout variants and custom sections.',
      steps: [
        'Look at the reference: dominant background, accent colour, heading size/weight, hero shape (split/centered/full-bleed/editorial/booking-first/product-showcase), navbar and footer style, section order and rhythm.',
        'Map each observation to tokens/layout/sections; where no variant matches, write an original custom HTML/CSS section in the same spirit.',
        'Use the owner business name, copy, services and images — never the reference site content.',
        'Save as draft, preview, and let the owner compare before publishing.'],
      copyright_boundary: 'Inspiration means style and structure only. Never copy another site text, images, logo, icons, brand name or assets, and never reproduce its design pixel-for-pixel. The result must be an original implementation for this business.' },
    arabic_example_prompts: [
      'صمم صفحتي بروح هذا الموقع اللي أرفقت صورته: نفس الهدوء والألوان وحجم العناوين، لكن بمحتوى نشاطي واسمي.',
      'شوف رابط هذا الموقع وصمم صفحتي بأسلوب قريب منه: هيرو كبير ومساحات واسعة، بدون نسخ نصوصه أو صوره.',
      'أبغى تصميم جذري مختلف تمامًا: خلفية داكنة، عناوين ضخمة، وقسم مخصص من عندك يعرض قصتنا.',
      'غيّر الألوان لهوية عيادتي وخلّ الحجز أول شيء يشوفه الزائر، وورّني معاينة قبل النشر.'],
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
const present = (row, versions = []) => ({ ok: true,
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
  defaultDesign, sanitizeDesign, sanitizeHtml, scopeCss, sanitizeCustomSection,
  designOptions, getDesign, saveDraft, publishDesign, applyDesign, createCustomSection,
  rollbackDesign, previewDesign, publicDesign, designGuide };
