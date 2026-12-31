'use strict';
/* NX Orbit storefront — vanilla JS, client-side routing, API per contract.
   Routes: /  /en/  /services/:slug  /en/services/:slug  /checkout/:slug
   /en/checkout/:slug  /inquiry  /en/inquiry  /thanks/:ref  /en/thanks/:ref
   /pay-order/:ref?token=  (also accepted under /en/) */

var VAT_RATE = 0.15; /* Saudi VAT, used only for the live estimate; server total is authoritative. */
var config = { blog_url: null, site_name: 'NX Orbit', payment_enabled: null, payment_mode: null,
  theme: null, shipping_flat: 0, contact_email: null, mail_configured: false };
var client = null; /* signed-in storefront client, or null (guest) */
var sessionState = null; /* {subscriber,admin,client} from /api/session-status */
var authChecked = false;
try {
  var savedTheme = window.localStorage.getItem('orbit_theme');
  if (savedTheme) document.documentElement.setAttribute('data-theme', savedTheme);
} catch (e) { /* private mode */ }
function applyTheme(theme) {
  if (!theme) return;
  document.documentElement.setAttribute('data-theme', theme);
  try { window.localStorage.setItem('orbit_theme', theme); } catch (e) { /* ignore */ }
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content',
    { orbital: '#fbfaff', light: '#fbfaff', teal: '#170b33', sand: '#fdf9f2' }[theme] || '#fbfaff');
}
var configLoaded = false;
var renderToken = 0;
/* Subscriber page by username: orbit.nx.sa/{username}[/...]. The server only
   serves this shell under a real username, so a non-reserved first segment
   is that tenant; every API call is then scoped with ?tenant={username}
   and internal links stay under the username prefix. Subdomain and custom
   domain forms resolve server-side by Host and need no prefix. */
var RESERVED_SEGMENTS = ['admin','app','api','www','blog','orbit','nx','mail','support','help',
  'login','register','signup','account','dashboard','hub','mcp','assets','static','cdn','pay',
  'checkout','en','ar','demo','system','root','test','saas','tenants','plans','pricing',
  'affiliate','services','products','subscriptions','subscribe','booking','bookings','inquiry',
  'thanks','pay-order','orbit-assets','landing','legal','t','go','settings','billing','team',
  'domain','orders','requests','leads','customers','forms','emails','media','content','links',
  'campaigns','analytics','affiliates','referrals','invoices','payments','commissions',
  'payouts','ai','health','audit','commands','pages','social','calendar','verification',
  'invite','reset','forgot','onboarding','start','join','solutions'];
var TENANT_SLUG = (function () {
  var seg = window.location.pathname.split('/').filter(Boolean)[0] || '';
  if (/^[a-z0-9][a-z0-9-]{2,30}$/.test(seg) && RESERVED_SEGMENTS.indexOf(seg) === -1) return seg;
  var q = new URLSearchParams(window.location.search).get('tenant');
  return q && /^[a-z0-9][a-z0-9-]{2,30}$/.test(q) ? q : null;
})();
if (TENANT_SLUG) config.site_name = ''; /* never flash platform name on a tenant page */
function tenantPrefix() { return TENANT_SLUG ? '/' + TENANT_SLUG : ''; }
/* Platform vs tenant presentation boundary (Waleed 2026-12-29): a tenant
   storefront (username path, tenant subdomain, or custom domain) shows
   ONLY that business's own content. Platform marketing — SaaS plans,
   start-free CTA, sector pages, platform footer/auth framing — belongs
   to the platform landing alone. Host check covers subdomain/custom
   domain before config loads; config.tenant.is_platform confirms it. */
var PLATFORM_HOSTS = ['orbit.nx.sa', 'www.orbit.nx.sa', 'localhost', '127.0.0.1'];
function tenantPage() {
  if (TENANT_SLUG) return true;
  if (config.tenant) return !config.tenant.is_platform;
  return PLATFORM_HOSTS.indexOf(window.location.hostname) === -1;
}
function tenantCfg() { return (config.tenant && !config.tenant.is_platform) ? config.tenant : null; }
function tenantSettings() { var tn = tenantCfg(); return (tn && tn.settings) || {}; }
function tenantTagline(lang) {
  var st = tenantSettings();
  return (lang === 'en' ? (st.tagline_en || st.tagline_ar) : st.tagline_ar) || '';
}
function affiliateRef() {
  try {
    var q = new URLSearchParams(window.location.search).get('ref');
    var key = 'orbit_ref_' + (TENANT_SLUG || 'orbit');
    if (q) window.sessionStorage.setItem(key, q.slice(0, 40));
    return q || window.sessionStorage.getItem(key) || undefined;
  } catch (e) { return undefined; }
}
affiliateRef();

/* ---------------- i18n ---------------- */
var STR = {
  ar: {
    dir: 'rtl', langName: 'English', otherLang: 'en',
    skip: 'تخطَّ إلى المحتوى', menu: 'القائمة', admin: 'دخول اللوحة',
    tagline: 'منصة المنشآت ورواد الأعمال', navLabel: 'التنقل الرئيسي',
    navHome: 'الرئيسية', navServices: 'الخدمات', navBlog: 'المدونة', navInquiry: 'استفسار',
    titleHome: 'NX Orbit — منصة إدارة المنشآت ورواد الأعمال',
    heroEyebrow: 'جديد · سمعة قوقل: تقييماتك وردودك باعتمادك',
    heroTitleA: 'منشأتك كاملة', heroTitleB: 'في لوحة واحدة', heroTitleC: 'وبقواعدك',
    heroLead: 'NX Orbit للمنشآت ورواد الأعمال معًا: صفحتك وطلباتك وحجوزاتك واشتراكاتك ومحتواك وسمعتك في قوقل — تُدار من مكان واحد، من أول عميل إلى فروع متعددة، ولا شيء يطلع باسمك إلا باعتمادك.',
    heroCtaServices: 'تصفح الخدمات', heroCtaInquiry: 'عندك احتياج خاص؟ استفسر',
    heroPoint1: 'بدون برمجة ولا فريق تقني', heroPoint2: 'اعتمادك قبل أي نشر أو رد', heroPoint3: 'باقات معلنة تبدأ مجانًا',
    heroCardATag: 'طلب منظم', heroCardATitle: 'كل شيء في مكان واحد', heroCardABody: 'الخدمة والإضافات والمتطلبات داخل طلب واحد برقم مرجعي.',
    heroCardBTag: 'وضوح كامل', heroCardBTitle: 'تعرف الإجمالي قبل الدفع', heroCardBBody: 'ملخص سعر حي يشمل الضريبة قبل تأكيد الطلب.',
    servicesEyebrow: 'الخدمات', servicesTitle: 'خدمات جاهزة للطلب',
    servicesLead: 'كل خدمة بسعر معلن ومدة تسليم واضحة. اختر ما يناسبك وأضف الإضافات الاختيارية إن احتجتها.',
    loadingServices: 'جارٍ تحميل الخدمات…',
    emptyTitle: 'لا خدمات منشورة بعد',
    emptyBody: 'نجهّز أول خدماتنا للنشر قريبًا. إذا عندك احتياج محدد، أرسل استفسارك وسنرد عليك بما يمكن تنفيذه وتكلفته.',
    emptyCta: 'أرسل استفسارًا',
    loadErrorTitle: 'تعذّر تحميل الخدمات',
    loadErrorBody: 'حدثت مشكلة أثناء الاتصال بالخادم. تحقق من اتصالك ثم حاول مرة أخرى.',
    retry: 'حاول مرة أخرى',
    details: 'التفاصيل', orderNow: 'اطلب الآن',
    deliveryIn: function (d) { return 'التسليم خلال ' + d + (d === 1 ? ' يوم' : d === 2 ? ' يومين' : ' أيام'); },
    vatIncluded: 'شامل الضريبة', vatExcluded: 'غير شامل الضريبة',
    howEyebrow: 'كيف يعمل الطلب', howTitle: 'من الاختيار إلى التسليم في ثلاث خطوات',
    step1Title: 'اختر الخدمة', step1Body: 'تصفح الخدمات، راجع الوصف والسعر ومدة التسليم، وحدد الإضافات والكمية التي تحتاجها.',
    step2Title: 'اطلب وادفع', step2Body: 'عبّئ بياناتك ومتطلباتك، راجع ملخص السعر الشامل للضريبة، ثم أكّد الطلب وادفع عبر صفحة الدفع إن كانت مفعّلة.',
    step3Title: 'التسليم والمتابعة', step3Body: 'يصلك رقم مرجعي لطلبك، وننفذ الخدمة خلال المدة المعلنة ونتواصل معك على بياناتك عند الحاجة لأي توضيح.',
    faqEyebrow: 'أسئلة شائعة', faqTitle: 'قبل أن تطلب',
    faq: [
      ['هل السعر المعروض هو النهائي؟', 'السعر المعروض لكل خدمة موضّح بجانبه هل هو شامل للضريبة أم لا، وفي صفحة إتمام الطلب ترى ملخصًا حيًا بالإجمالي شاملًا الضريبة قبل التأكيد. الإجمالي النهائي هو ما يظهر في تأكيد طلبك.'],
      ['ماذا لو كان الدفع الإلكتروني غير مفعّل؟', 'يمكنك إتمام الطلب كالمعتاد وسيظهر بحالة «بانتظار الدفع»، وسنتواصل معك على بريدك أو جوالك لإتمام الدفع. لن يُنفَّذ الطلب قبل تأكيد الدفع ما لم نتفق على غير ذلك.'],
      ['متى يبدأ احتساب مدة التسليم؟', 'مدة التسليم المعلنة لكل خدمة تبدأ عادة من تأكيد الدفع واستلامنا متطلباتك كاملة. إذا احتجنا توضيحًا إضافيًا سنتواصل معك مباشرة.'],
      ['عندي احتياج لا يطابق أي خدمة منشورة، ماذا أفعل؟', 'أرسل استفسارك من نموذج الاستفسار واشرح احتياجك، وسنرد عليك بإمكانية التنفيذ والتكلفة والمدة قبل أي التزام.'],
      ['هل أحصل على فاتورة؟', 'يظهر رقم الفاتورة المرجعي في صفحة تأكيد طلبك متى صدرت. احتفظ برقم طلبك المرجعي للمتابعة.']
    ],
    inquiryBandTitle: 'ما لقيت الخدمة المناسبة؟',
    inquiryBandBody: 'اشرح احتياجك باختصار وسنرد عليك بما يمكن تنفيذه وتكلفته ومدته — بدون أي التزام.',
    inquiryBandCta: 'نموذج الاستفسار الكامل',
    quickInquiryTitle: 'استفسار سريع',
    footerAbout: 'متجر NX للخدمات الرقمية: خدمات بسعر معلن، طلب منظم برقم مرجعي، وتسليم بمدة واضحة.',
    footerStore: 'المتجر', footerMore: 'روابط أخرى',
    footerRights: function (y, n) { return '© ' + y + ' ' + n + ' — جميع الحقوق محفوظة.'; },
    footerNote: 'الأسعار بالريال السعودي ما لم يُذكر غير ذلك.',
    home: 'الرئيسية', services: 'الخدمات',
    serviceNotFoundTitle: 'الخدمة غير موجودة',
    serviceNotFoundBody: 'ربما تغيّر رابط الخدمة أو لم تعد منشورة. تصفح الخدمات المتاحة أو أرسل استفسارك.',
    backToServices: 'عودة إلى الخدمات',
    aboutService: 'عن الخدمة', requirementsTitle: 'ما نحتاجه منك',
    addonsTitle: 'إضافات اختيارية', addonsHint: 'اختر ما تحتاجه فقط؛ تُضاف أسعارها إلى الإجمالي.',
    noAddons: 'لا إضافات اختيارية لهذه الخدمة.',
    quantity: 'الكمية', decreaseQty: 'إنقاص الكمية', increaseQty: 'زيادة الكمية',
    basePrice: 'سعر الخدمة', estimatedTotal: 'الإجمالي التقديري شامل الضريبة',
    askAboutService: 'استفسر عن هذه الخدمة',
    checkoutTitle: 'إتمام الطلب', checkoutLead: 'راجع خدمتك وإضافاتك، عبّئ بياناتك، ثم أكّد الطلب.',
    yourDetails: 'بياناتك', orderSummary: 'ملخص الطلب',
    name: 'الاسم الكامل', email: 'البريد الإلكتروني', phone: 'رقم الجوال',
    company: 'الشركة / المنشأة', optional: 'اختياري',
    requirements: 'متطلباتك', requirementsHint: 'اشرح ما تحتاجه بالضبط حتى ننفذ بدون تأخير.',
    requirementsPh: 'مثال: أحتاج الخدمة لموقع شركتنا، والنطاق الأساسي هو…',
    interest: 'الخدمة أو الموضوع الذي تستفسر عنه', interestPh: 'مثال: خدمة معينة أو احتياج خاص',
    message: 'رسالتك', messagePh: 'اشرح احتياجك والهدف والمدة المطلوبة إن وجدت…',
    subtotal: 'المجموع قبل الضريبة', vat: 'ضريبة القيمة المضافة (15%)',
    totalInclVat: 'الإجمالي شامل الضريبة',
    totalNote: 'هذا ملخص تقديري حي؛ الإجمالي النهائي المؤكد هو ما يظهر في تأكيد طلبك بعد الإرسال.',
    confirmOrder: 'تأكيد الطلب', sending: 'جارٍ الإرسال…',
    paymentDisabledNote: 'الدفع الإلكتروني غير مفعّل حاليًا؛ يمكنك تأكيد الطلب وسيبقى بانتظار الدفع وسنتواصل معك لإتمامه.',
    inquiryTitle: 'استفسار', inquiryLead: 'اشرح احتياجك وسنرد عليك بإمكانية التنفيذ والتكلفة والمدة.',
    sendInquiry: 'إرسال الاستفسار',
    inquirySuccessTitle: 'وصلنا استفسارك',
    inquirySuccessBody: 'شكرًا لتواصلك. احتفظ برقمك المرجعي، وسنرد عليك على بريدك أو جوالك في أقرب وقت.',
    refLabel: 'الرقم المرجعي', backHome: 'عودة إلى الرئيسية',
    errName: 'فضلًا أدخل اسمك.', errEmail: 'فضلًا أدخل بريدًا إلكترونيًا صحيحًا.',
    errPhone: 'فضلًا أدخل رقم جوال صحيحًا.', errMessage: 'فضلًا اكتب رسالتك.',
    errGeneric: 'حدث خطأ غير متوقع. حاول مرة أخرى، وإذا استمرت المشكلة أرسل استفسارًا وسنساعدك.',
    errNetwork: 'تعذّر الاتصال بالخادم. تحقق من اتصالك ثم حاول مرة أخرى.',
    thanksTitle: 'شكرًا لك', thanksLead: 'تم استلام طلبك. هذه حالته الحالية:',
    orderRef: 'رقم الطلب', paymentStatus: 'حالة الدفع', fulfillmentStatus: 'حالة التنفيذ',
    invoiceRef: 'رقم الفاتورة', total: 'الإجمالي',
    statusPaid: 'مدفوع', statusAwaiting: 'بانتظار الدفع', statusChecking: 'قيد التحقق من الدفع',
    paidBody: 'تم تأكيد دفعك. سنبدأ تنفيذ طلبك ونتواصل معك على بياناتك عند الحاجة.',
    awaitingBody: 'طلبك محفوظ ولم يُدفع بعد. إذا كان الدفع الإلكتروني غير مفعّل حاليًا فسنتواصل معك لإتمام الدفع، ولن يبدأ التنفيذ قبل تأكيده ما لم نتفق على غير ذلك.',
    checkingBody: 'لم نستطع تأكيد حالة الدفع بعد. حدّث الحالة بعد قليل، وإذا دفعت فعلًا فاحتفظ بإيصالك وسنتحقق من جهتنا.',
    refreshStatus: 'تحديث الحالة', refreshing: 'جارٍ التحديث…',
    orderItems: 'بنود الطلب', qtyShort: 'الكمية',
    payTitle: 'إتمام دفع طلبك', payLead: 'راجع ملخص طلبك ثم انتقل إلى صفحة الدفع الآمنة.',
    payNow: 'ادفع الآن', redirecting: 'جارٍ تحويلك إلى صفحة الدفع…',
    payMissingToken: 'رابط الدفع ناقص أو غير صالح. تأكد من نسخ الرابط كاملًا كما وصلك، أو تواصل معنا عبر نموذج الاستفسار.',
    payAlreadyPaid: 'هذا الطلب مدفوع بالفعل، لا حاجة لدفع آخر. شكرًا لك.',
    orderLoadError: 'تعذّر تحميل بيانات الطلب. تأكد من الرابط وحاول مرة أخرى.',
    notFoundTitle: 'الصفحة غير موجودة', notFoundBody: 'الرابط الذي فتحته غير موجود في المتجر. عد إلى الرئيسية أو تصفح الخدمات.',
    loading: 'جارٍ التحميل…',
    navProducts: 'المنتجات', navSubscriptions: 'الاشتراكات', navBooking: 'الحجوزات',
    navLogin: 'تسجيل الدخول', navRegister: 'إنشاء حساب', navAccount: 'حسابي',
    kindService: 'خدمة', kindDigital: 'منتج رقمي', kindPhysical: 'منتج ملموس',
    kindSubscription: 'اشتراك شهري', kindBooking: 'حجز موعد',
    inStock: function (n) { return 'متوفر: ' + n; }, outOfStock: 'نفد المخزون',
    weight: function (g) { return g >= 1000 ? 'الوزن: ' + (g / 1000) + ' كجم' : 'الوزن: ' + g + ' جم'; },
    shippingFee: 'رسوم الشحن', freeShipping: 'شحن مجاني',
    productsTitle: 'منتجات ملموسة تصلك بالشحن', productsLead: 'منتجات حقيقية بمخزون معلن ورسوم شحن واضحة قبل تأكيد الطلب، وتوصيل لعنوانك.',
    productsEmpty: 'لا منتجات منشورة بعد. أرسل استفسارك وسنرد عليك بما يتوفر.',
    saasEyebrow: 'باقات المنصة', saasTitle: 'باقات معلنة، على حجمك اليوم وبكرة',
    saasLead: 'سواء كنت رائد أعمال تبدأ أول نشاطك أو منشأة بفروع: أنشئ حسابك واختر باقتك، وكل وحدة تفعّلها باقتك تظهر في لوحتك فورًا. الأسعار التجريبية موسومة كما هي حتى الإطلاق الرسمي.',
    saasCta: 'ابدأ بإنشاء حساب منشأتك', saasLogin: 'لديك حساب منشأة؟ ادخل لوحتك',
    saasMore: 'المزيد', saasLess: 'أقل',
    saasModules: {
      services: 'بيع خدماتك بأسعار معلنة وطلبات منظمة',
      digital: 'بيع منتجات رقمية وتسليمها لعملائك',
      physical: 'بيع منتجات ملموسة مع المخزون والشحن',
      subscriptions: 'باقات اشتراك شهرية وتجديد ومتابعة دفع',
      bookings: 'حجوزات مواعيد بأوقات متاحة وتأكيد فوري',
      blog: 'مدونة تنشر مقالاتك وتصل لعملائك',
      'content-calendar': 'تقويم محتوى يجدول منشوراتك باعتمادك',
      social: 'إدارة حسابات التواصل ونشر مجدول باعتمادك',
      affiliate: 'شركاء تسويق بروابط تتبع وعمولات عند التحصيل',
      mcp: 'ربط مساعد الذكاء بلوحتك بأوامر آمنة',
      design: 'تصميم صفحتك بالذكاء بألوانك وشعارك',
      verification: 'مركز تحقق ورصد للسجلات والحسابات',
      analytics: 'تحليلات وإحصاءات لطلباتك ومبيعاتك',
      media: 'مكتبة صور ومقاطع لصفحتك ومحتواك',
      customers: 'عملاء وعملاء محتملون في مكان واحد',
      finance: 'مالية وفواتير ومتابعة مدفوعاتك',
      tracking: 'روابط تتبع تعرف منها مصدر كل عميل',
      campaigns: 'حملات تسويقية موجهة لعملائك',
      emails: 'مراسلات بريدية لعملائك من لوحتك',
      forms: 'نماذج تجمع طلبات واستفسارات عملائك',
      integrations: 'ربط أدوات القياس والتسويق الخارجية',
      commands: 'أوامر سريعة تنفذ مهامك من لوحتك',
      reputation: 'سمعة قوقل: تقييمات وردود باعتمادك'
    },
    subsTitle: 'اشتراكات شهرية', subsLead: 'باقات شهرية بسعر معلن ومزايا واضحة؛ اشترك وتابع حالة اشتراكك من حسابك.',
    subsEmpty: 'لا باقات اشتراك منشورة بعد. أرسل استفسارك وسنرد عليك بالمتاح.',
    perMonth: '/ شهريًا', subscribeNow: 'اشترك الآن',
    subscribeTitle: 'تأكيد الاشتراك', subscribeLead: 'اشتراك شهري يتجدد باتفاقنا؛ تدفع الشهر الأول الآن ويبدأ اشتراكك بعد تأكيد الدفع.',
    monthlyNote: 'هذا المبلغ شهري. لا يُفعَّل الاشتراك قبل تأكيد الدفع، وسنتواصل معك قبل أي تجديد.',
    confirmSubscribe: 'تأكيد الاشتراك',
    addressTitle: 'عنوان التوصيل', city: 'المدينة', district: 'الحي', street: 'الشارع',
    building: 'رقم المبنى', postalCode: 'الرمز البريدي', addressNotes: 'ملاحظات التوصيل',
    errAddress: 'فضلًا أكمل عنوان التوصيل: المدينة والحي والشارع ورقم المبنى.',
    errPostal: 'الرمز البريدي ٥ أرقام.',
    bookingTitle: 'حجز موعد', bookingLead: 'اختر الخدمة واليوم والوقت المتاح، ثم أكّد حجزك. الأوقات الممتلئة تظهر معطّلة.',
    bookingEmpty: 'لا خدمات حجز منشورة بعد. أرسل استفسارك وسنرد عليك بالمتاح.',
    pickDate: 'اختر اليوم', pickTime: 'اختر الوقت', slotsLoading: 'جارٍ تحميل الأوقات…',
    slotFull: 'ممتلئ', slotPast: 'انتهى وقته', slotLeft: function (n) { return 'متبقي ' + n; },
    dayClosed: 'لا مواعيد في هذا اليوم (إجازة أو يوم مغلق). جرّب يومًا آخر.',
    durationMin: function (n) { return n + ' دقيقة'; }, freeBooking: 'حجز مجاني',
    confirmBooking: 'تأكيد الحجز', bookingNotes: 'ملاحظات (اختياري)',
    bookingSuccess: 'تم تأكيد حجزك', bookingWhen: 'موعدك',
    cancelFree: function (h) { return 'الإلغاء المجاني قبل ' + h + ' ساعة من الموعد.'; },
    reminderEmail: 'سنرسل لك تذكيرًا بالبريد قبل موعدك.',
    reminderWhatsapp: 'سنرسل لك تذكيرًا عبر واتساب قبل موعدك.',
    reminderNone: 'تنبيه: تذكير واتساب والبريد غير مفعّلين حاليًا، احتفظ برقم حجزك وموعدك.',
    pickBranch: 'اختر الفرع', branchLabel: 'الفرع',
    payFull: 'الدفع الكامل عند الحجز', payDeposit: function (a) { return 'عربون عند الحجز: ' + a; },
    payHold: function (a) { return 'حجز بطاقة بمبلغ ' + a + ' (تفويض فقط، لا خصم الآن)'; },
    payNone: 'الدفع عند الحضور',
    payDisabled: 'الدفع والعربون وحجز البطاقة معطلة حاليًا لأن المنشأة لم تهيئ مفاتيح Tap الخاصة بها، فلا يمكن تأكيد هذا الحجز المدفوع الآن.',
    refundPolicy: function (h, pct, late) { return 'سياسة الاسترداد: إلغاء قبل الموعد بـ' + h + ' ساعة أو أكثر يسترد ' + pct + '٪ مما دُفع، وبعدها ' + late + '٪.'; },
    holdFailed: 'لم يكتمل حجز البطاقة، فلم يُؤكد الحجز وتحرّر الموعد. لا مبلغ محجوز.',
    errSlot: 'فضلًا اختر وقتًا متاحًا أولًا.',
    loginTitle: 'تسجيل الدخول', loginLead: 'ادخل لحسابك لمتابعة طلباتك واشتراكاتك وحجوزاتك.',
    registerTitle: 'إنشاء حساب', registerLead: 'حساب واحد لمتابعة طلباتك واشتراكاتك وحجوزاتك في مكان واحد.',
    password: 'كلمة المرور', passwordHint: '٨ أحرف على الأقل.',
    errPassword: 'كلمة المرور ٨ أحرف على الأقل.',
    loginBtn: 'دخول', registerBtn: 'إنشاء الحساب', logout: 'تسجيل الخروج',
    noAccount: 'ما عندك حساب؟', haveAccount: 'عندك حساب؟',
    accountTitle: 'حسابي', accountOrders: 'طلباتي', accountSubs: 'اشتراكاتي', accountBookings: 'حجوزاتي',
    accountEmpty: 'لا شيء هنا بعد. تصفح الخدمات والمنتجات والاشتراكات والحجوزات وابدأ أول طلب.',
    guestNote: 'تقدر تطلب كزائر بدون حساب، أو تسجل دخولك لترتبط طلباتك بحسابك.',
    subStatus: { awaiting_payment: 'بانتظار الدفع', active: 'فعّال', cancelled: 'ملغي', expired: 'منتهي' },
    bookingStatus: { confirmed: 'مؤكد', cancelled: 'ملغي', attended: 'تم الحضور', no_show: 'لم يحضر' },
    periodUntil: 'حتى', orderedOn: 'بتاريخ',
    footerCtaTitle: 'عندك احتياج ما لقيته؟', footerCtaBody: 'اشرحه باختصار وسنرد عليك بما يمكن تنفيذه وتكلفته ومدته — بدون أي التزام.',
    footerAccount: 'حسابي', footerContact: 'تواصل معنا',
    trust1: 'سعر معلن قبل الطلب', trust2: 'طلب برقم مرجعي', trust3: 'ضريبة موضحة في الملخص',
    backToTop: 'إلى الأعلى',
    fulfillment: {
      new: 'جديد', pending: 'بانتظار البدء', in_progress: 'قيد التنفيذ', processing: 'قيد التنفيذ',
      waiting_customer: 'بانتظار العميل', shipped: 'تم الشحن',
      delivered: 'تم التسليم', completed: 'مكتمل', cancelled: 'ملغي', canceled: 'ملغي',
      awaiting_payment: 'بانتظار الدفع'
    },
    fulfillmentPhysical: { in_progress: 'قيد التجهيز', shipped: 'تم الشحن', delivered: 'تم التسليم' }
  },
  en: {
    dir: 'ltr', langName: 'العربية', otherLang: 'ar',
    skip: 'Skip to content', menu: 'Menu', admin: 'Dashboard login',
    tagline: 'For establishments & entrepreneurs', navLabel: 'Primary navigation',
    navHome: 'Home', navServices: 'Services', navBlog: 'Blog', navInquiry: 'Inquiry',
    titleHome: 'NX Orbit — The business platform for establishments and entrepreneurs',
    heroEyebrow: 'New · Google reputation: reviews and replies, approved by you',
    heroTitleA: 'Your whole business', heroTitleB: 'in one panel', heroTitleC: 'on your rules',
    heroLead: 'NX Orbit is for establishments and entrepreneurs alike: your page, orders, bookings, subscriptions, content and Google reputation — run from one place, from your first customer to many branches, with nothing published in your name without your approval.',
    heroCtaServices: 'Browse services', heroCtaInquiry: 'Have a custom need? Ask us',
    heroPoint1: 'No code, no tech team', heroPoint2: 'Your approval before anything publishes', heroPoint3: 'Published plans, start free',
    heroCardATag: 'Organised order', heroCardATitle: 'Everything in one place', heroCardABody: 'Service, add-ons and requirements in a single order with a reference number.',
    heroCardBTag: 'Full clarity', heroCardBTitle: 'Know the total before paying', heroCardBBody: 'A live price summary including VAT before you confirm.',
    servicesEyebrow: 'Services', servicesTitle: 'Services ready to order',
    servicesLead: 'Every service has a published price and a clear delivery time. Pick what fits and add optional extras if you need them.',
    loadingServices: 'Loading services…',
    emptyTitle: 'No services published yet',
    emptyBody: 'We are preparing our first services for launch. If you have a specific need, send an inquiry and we will reply with what we can do and what it costs.',
    emptyCta: 'Send an inquiry',
    loadErrorTitle: 'Could not load services',
    loadErrorBody: 'Something went wrong while contacting the server. Check your connection and try again.',
    retry: 'Try again',
    details: 'Details', orderNow: 'Order now',
    deliveryIn: function (d) { return 'Delivery within ' + d + (d === 1 ? ' day' : ' days'); },
    vatIncluded: 'VAT included', vatExcluded: 'VAT excluded',
    howEyebrow: 'How ordering works', howTitle: 'From choosing to delivery in three steps',
    step1Title: 'Choose your service', step1Body: 'Browse the services, review the description, price and delivery time, and pick the add-ons and quantity you need.',
    step2Title: 'Order and pay', step2Body: 'Fill in your details and requirements, review the live VAT-inclusive summary, then confirm and pay on the payment page when it is enabled.',
    step3Title: 'Delivery and follow-up', step3Body: 'You get an order reference, we deliver within the published timeframe, and we contact you if anything needs clarifying.',
    faqEyebrow: 'FAQ', faqTitle: 'Before you order',
    faq: [
      ['Is the displayed price final?', 'Each service shows whether its price includes VAT, and checkout shows a live VAT-inclusive total before you confirm. The final total is the one shown in your order confirmation.'],
      ['What if online payment is not enabled?', 'You can still place the order; it will show as “awaiting payment” and we will contact you by email or phone to complete payment. Work will not start before payment is confirmed unless we agree otherwise.'],
      ['When does the delivery time start?', 'The published delivery time normally starts once payment is confirmed and we have your complete requirements. If we need clarification, we will contact you directly.'],
      ['My need does not match any published service. What should I do?', 'Send an inquiry describing your need and we will reply with feasibility, cost and timeframe before any commitment.'],
      ['Do I get an invoice?', 'The invoice reference appears on your order confirmation page once issued. Keep your order reference for follow-up.']
    ],
    inquiryBandTitle: 'Did not find the right service?',
    inquiryBandBody: 'Briefly describe your need and we will reply with what we can do, the cost and the timeframe — with no commitment.',
    inquiryBandCta: 'Full inquiry form',
    quickInquiryTitle: 'Quick inquiry',
    footerAbout: 'The NX digital services store: published prices, organised orders with a reference number, and clear delivery times.',
    footerStore: 'Store', footerMore: 'More links',
    footerRights: function (y, n) { return '© ' + y + ' ' + n + ' — All rights reserved.'; },
    footerNote: 'Prices are in Saudi Riyal unless stated otherwise.',
    home: 'Home', services: 'Services',
    serviceNotFoundTitle: 'Service not found',
    serviceNotFoundBody: 'The service link may have changed or it is no longer published. Browse the available services or send an inquiry.',
    backToServices: 'Back to services',
    aboutService: 'About this service', requirementsTitle: 'What we need from you',
    addonsTitle: 'Optional add-ons', addonsHint: 'Pick only what you need; their prices are added to the total.',
    noAddons: 'This service has no optional add-ons.',
    quantity: 'Quantity', decreaseQty: 'Decrease quantity', increaseQty: 'Increase quantity',
    basePrice: 'Service price', estimatedTotal: 'Estimated total incl. VAT',
    askAboutService: 'Ask about this service',
    checkoutTitle: 'Checkout', checkoutLead: 'Review your service and add-ons, fill in your details, then confirm the order.',
    yourDetails: 'Your details', orderSummary: 'Order summary',
    name: 'Full name', email: 'Email address', phone: 'Mobile number',
    company: 'Company / organisation', optional: 'optional',
    requirements: 'Your requirements', requirementsHint: 'Describe exactly what you need so we can deliver without delay.',
    requirementsPh: 'Example: We need this service for our company website, mainly covering…',
    interest: 'Service or topic you are asking about', interestPh: 'Example: a specific service or a custom need',
    message: 'Your message', messagePh: 'Describe your need, goal and required timeframe if any…',
    subtotal: 'Subtotal before VAT', vat: 'VAT (15%)',
    totalInclVat: 'Total incl. VAT',
    totalNote: 'This is a live estimate; the confirmed final total is shown in your order confirmation after submitting.',
    confirmOrder: 'Confirm order', sending: 'Sending…',
    paymentDisabledNote: 'Online payment is not currently enabled; you can confirm the order, it will stay awaiting payment, and we will contact you to complete it.',
    inquiryTitle: 'Inquiry', inquiryLead: 'Describe your need and we will reply with feasibility, cost and timeframe.',
    sendInquiry: 'Send inquiry',
    inquirySuccessTitle: 'We received your inquiry',
    inquirySuccessBody: 'Thank you for reaching out. Keep your reference number; we will reply to your email or phone as soon as we can.',
    refLabel: 'Reference', backHome: 'Back to home',
    errName: 'Please enter your name.', errEmail: 'Please enter a valid email address.',
    errPhone: 'Please enter a valid mobile number.', errMessage: 'Please write your message.',
    errGeneric: 'An unexpected error occurred. Please try again; if it persists, send an inquiry and we will help.',
    errNetwork: 'Could not reach the server. Check your connection and try again.',
    thanksTitle: 'Thank you', thanksLead: 'Your order has been received. Its current status:',
    orderRef: 'Order reference', paymentStatus: 'Payment status', fulfillmentStatus: 'Fulfilment status',
    invoiceRef: 'Invoice reference', total: 'Total',
    statusPaid: 'Paid', statusAwaiting: 'Awaiting payment', statusChecking: 'Verifying payment',
    paidBody: 'Your payment is confirmed. We will start working on your order and contact you if we need anything.',
    awaitingBody: 'Your order is saved and not paid yet. If online payment is not currently enabled, we will contact you to complete payment; work will not start before it is confirmed unless we agree otherwise.',
    checkingBody: 'We could not confirm the payment status yet. Refresh the status shortly; if you already paid, keep your receipt and we will verify from our side.',
    refreshStatus: 'Refresh status', refreshing: 'Refreshing…',
    orderItems: 'Order items', qtyShort: 'Qty',
    payTitle: 'Complete your order payment', payLead: 'Review your order summary, then continue to the secure payment page.',
    payNow: 'Pay now', redirecting: 'Redirecting you to the payment page…',
    payMissingToken: 'This payment link is incomplete or invalid. Make sure you copied the full link as received, or contact us via the inquiry form.',
    payAlreadyPaid: 'This order is already paid; no further payment is needed. Thank you.',
    orderLoadError: 'Could not load the order details. Check the link and try again.',
    notFoundTitle: 'Page not found', notFoundBody: 'The link you opened does not exist in this store. Go back home or browse the services.',
    loading: 'Loading…',
    navProducts: 'Products', navSubscriptions: 'Subscriptions', navBooking: 'Booking',
    navLogin: 'Sign in', navRegister: 'Create account', navAccount: 'My account',
    kindService: 'Service', kindDigital: 'Digital product', kindPhysical: 'Physical product',
    kindSubscription: 'Monthly subscription', kindBooking: 'Appointment',
    inStock: function (n) { return 'In stock: ' + n; }, outOfStock: 'Out of stock',
    weight: function (g) { return g >= 1000 ? 'Weight: ' + (g / 1000) + ' kg' : 'Weight: ' + g + ' g'; },
    shippingFee: 'Shipping fee', freeShipping: 'Free shipping',
    productsTitle: 'Physical products, shipped to you', productsLead: 'Real products with published stock and a clear shipping fee before you confirm, delivered to your address.',
    productsEmpty: 'No products published yet. Send an inquiry and we will reply with what is available.',
    saasEyebrow: 'Platform plans', saasTitle: 'Published plans, sized for today and tomorrow',
    saasLead: 'Create your business account and pick a plan: every module your plan enables appears in your panel at once. Demo prices are labelled as demo until the official launch.',
    saasCta: 'Start by creating your business account', saasLogin: 'Already have a business account? Open your panel',
    saasMore: 'More', saasLess: 'Less',
    saasModules: {
      services: 'Sell your services with published prices and organised orders',
      digital: 'Sell digital products and deliver them to your customers',
      physical: 'Sell physical products with stock and shipping',
      subscriptions: 'Monthly subscription plans with renewal and payment tracking',
      bookings: 'Appointment bookings with live availability and instant confirmation',
      blog: 'A blog that publishes your articles to your customers',
      'content-calendar': 'A content calendar that schedules posts with your approval',
      social: 'Social accounts with scheduled publishing on your approval',
      affiliate: 'Affiliate partners with tracked links and commission on collection',
      mcp: 'Connect an AI assistant to your panel with safe commands',
      design: 'AI page design in your colours and logo',
      verification: 'A verification and monitoring centre for records and accounts',
      analytics: 'Analytics and statistics for your orders and sales',
      media: 'A media library for your page and content',
      customers: 'Customers and leads in one place',
      finance: 'Finance, invoices and payment tracking',
      tracking: 'Tracking links that show where each customer came from',
      campaigns: 'Marketing campaigns aimed at your customers',
      emails: 'Email messages to your customers from your panel',
      forms: 'Forms that collect customer requests and inquiries',
      integrations: 'Connect external measurement and marketing tools',
      commands: 'Quick commands that run your tasks from your panel',
      reputation: 'Google reputation: reviews and replies on your approval'
    },
    subsTitle: 'Monthly subscriptions', subsLead: 'Monthly plans with a published price and clear features; subscribe and track your status from your account.',
    subsEmpty: 'No subscription plans published yet. Send an inquiry and we will reply with what is available.',
    perMonth: '/ month', subscribeNow: 'Subscribe now',
    subscribeTitle: 'Confirm subscription', subscribeLead: 'A monthly subscription renewed by agreement; you pay the first month now and it starts after payment is confirmed.',
    monthlyNote: 'This amount is monthly. The subscription is not activated before payment is confirmed, and we will contact you before any renewal.',
    confirmSubscribe: 'Confirm subscription',
    addressTitle: 'Delivery address', city: 'City', district: 'District', street: 'Street',
    building: 'Building number', postalCode: 'Postal code', addressNotes: 'Delivery notes',
    errAddress: 'Please complete the delivery address: city, district, street and building.',
    errPostal: 'Postal code is 5 digits.',
    bookingTitle: 'Book an appointment', bookingLead: 'Pick the service, day and an available time, then confirm. Full times are shown disabled.',
    bookingEmpty: 'No booking services published yet. Send an inquiry and we will reply with what is available.',
    pickDate: 'Pick a day', pickTime: 'Pick a time', slotsLoading: 'Loading times…',
    slotFull: 'Full', slotPast: 'Past', slotLeft: function (n) { return n + ' left'; },
    dayClosed: 'No appointments on this day (closed or blackout). Try another day.',
    durationMin: function (n) { return n + ' min'; }, freeBooking: 'Free booking',
    confirmBooking: 'Confirm booking', bookingNotes: 'Notes (optional)',
    bookingSuccess: 'Your booking is confirmed', bookingWhen: 'Your appointment',
    cancelFree: function (h) { return 'Free cancellation up to ' + h + ' hours before the appointment.'; },
    reminderEmail: 'We will email you a reminder before your appointment.',
    reminderWhatsapp: 'We will send you a WhatsApp reminder before your appointment.',
    reminderNone: 'Note: WhatsApp and email reminders are not enabled yet; keep your booking reference and time.',
    pickBranch: 'Pick a branch', branchLabel: 'Branch',
    payFull: 'Full payment at booking', payDeposit: function (a) { return 'Deposit at booking: ' + a; },
    payHold: function (a) { return 'Card hold of ' + a + ' (authorization only, no charge now)'; },
    payNone: 'Pay at the venue',
    payDisabled: 'Payment, deposit and card hold are disabled because this business has not configured its own Tap keys, so this paid booking cannot be confirmed now.',
    refundPolicy: function (h, pct, late) { return 'Refund policy: cancelling ' + h + ' hours or more before refunds ' + pct + '% of what was paid; later refunds ' + late + '%.'; },
    holdFailed: 'The card hold did not complete, so the booking was not confirmed and the slot was released. Nothing is held.',
    errSlot: 'Please pick an available time first.',
    loginTitle: 'Sign in', loginLead: 'Sign in to track your orders, subscriptions and bookings.',
    registerTitle: 'Create account', registerLead: 'One account to track your orders, subscriptions and bookings in one place.',
    password: 'Password', passwordHint: 'At least 8 characters.',
    errPassword: 'Password must be at least 8 characters.',
    loginBtn: 'Sign in', registerBtn: 'Create account', logout: 'Sign out',
    noAccount: 'No account yet?', haveAccount: 'Already have an account?',
    accountTitle: 'My account', accountOrders: 'My orders', accountSubs: 'My subscriptions', accountBookings: 'My bookings',
    accountEmpty: 'Nothing here yet. Browse services, products, subscriptions and booking to place your first order.',
    guestNote: 'You can order as a guest, or sign in so orders link to your account.',
    subStatus: { awaiting_payment: 'Awaiting payment', active: 'Active', cancelled: 'Cancelled', expired: 'Expired' },
    bookingStatus: { confirmed: 'Confirmed', cancelled: 'Cancelled', attended: 'Attended', no_show: 'No-show' },
    periodUntil: 'until', orderedOn: 'on',
    footerCtaTitle: 'Need something you did not find?', footerCtaBody: 'Briefly describe it and we will reply with what we can do, the cost and the timeframe — no commitment.',
    footerAccount: 'My account', footerContact: 'Contact us',
    trust1: 'Price published before ordering', trust2: 'Order reference number', trust3: 'VAT shown in the summary',
    backToTop: 'Back to top',
    fulfillment: {
      new: 'New', pending: 'Pending start', in_progress: 'In progress', processing: 'In progress',
      waiting_customer: 'Waiting on customer', shipped: 'Shipped',
      delivered: 'Delivered', completed: 'Completed', cancelled: 'Cancelled', canceled: 'Cancelled',
      awaiting_payment: 'Awaiting payment'
    },
    fulfillmentPhysical: { in_progress: 'Preparing', shipped: 'Shipped', delivered: 'Delivered' }
  }
};

/* ---------------- helpers ---------------- */
function $(sel, root) { return (root || document).querySelector(sel); }
function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function safeUrl(u) {
  if (!u || typeof u !== 'string') return null;
  try {
    var parsed = new URL(u, window.location.origin);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href;
  } catch (e) { /* fall through */ }
  return null;
}
function parseRoute() {
  var path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (TENANT_SLUG && (path === '/' + TENANT_SLUG || path.indexOf('/' + TENANT_SLUG + '/') === 0)) {
    path = path.slice(TENANT_SLUG.length + 1) || '/';
  }
  var lang = 'ar';
  var rest = path;
  if (path === '/en' || path.indexOf('/en/') === 0) {
    lang = 'en';
    rest = path.slice(3) || '/';
  }
  var seg = rest.split('/').filter(Boolean).map(function (s) {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  });
  var query = new URLSearchParams(window.location.search);
  if (seg.length === 0) return { lang: lang, page: 'home', query: query };
  if (seg.length === 2 && seg[0] === 'services') return { lang: lang, page: 'service', slug: seg[1], query: query };
  if (seg.length === 2 && seg[0] === 'checkout') return { lang: lang, page: 'checkout', slug: seg[1], query: query };
  if (seg.length === 2 && seg[0] === 'solutions') return { lang: lang, page: 'sector', slug: seg[1], query: query };
  if (seg.length === 1 && seg[0] === 'inquiry') return { lang: lang, page: 'inquiry', query: query };
  if (seg.length === 2 && seg[0] === 'forms') return { lang: lang, page: 'tenant-form', slug: seg[1], query: query };
  if (seg.length === 1 && ['products', 'subscriptions', 'booking', 'login', 'register', 'account'].indexOf(seg[0]) !== -1) {
    return { lang: lang, page: seg[0], query: query };
  }
  if (seg.length === 2 && seg[0] === 'subscribe') return { lang: lang, page: 'subscribe', slug: seg[1], query: query };
  if (seg.length === 2 && seg[0] === 'booking') return { lang: lang, page: 'booking-service', slug: seg[1], query: query };
  if (seg.length === 1 && seg[0] === 'blog') return { lang: lang, page: 'blog', query: query };
  if (seg.length === 2 && seg[0] === 'blog') return { lang: lang, page: 'blog-article', slug: seg[1], query: query };
  if (seg.length === 2 && seg[0] === 'thanks') return { lang: lang, page: 'thanks', ref: seg[1], query: query };
  if (seg.length === 2 && seg[0] === 'pay-order') return { lang: lang, page: 'pay', ref: seg[1], query: query };
  return { lang: lang, page: 'notfound', query: query };
}
function prefix(lang) { return tenantPrefix() + (lang === 'en' ? '/en' : ''); }
function homePath(lang) { return tenantPrefix() + (lang === 'en' ? '/en/' : '/'); }
function money(amount, currency, lang) {
  var n = Number(amount);
  if (!isFinite(n)) n = 0;
  try {
    return new Intl.NumberFormat(lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-US', {
      style: 'currency', currency: currency || 'SAR',
      minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2
    }).format(n);
  } catch (e) {
    return n.toLocaleString(lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-US') + ' ' + (currency || 'SAR');
  }
}
function localField(item, base, lang) {
  var v = item[base + '_' + lang];
  if (v == null || v === '') v = item[base + '_' + (lang === 'ar' ? 'en' : 'ar')];
  return v == null ? '' : String(v);
}
function paragraphs(text) {
  return String(text || '').split(/\n{2,}/).map(function (p) {
    return '<p>' + esc(p.trim()).replace(/\n/g, '<br>') + '</p>';
  }).join('');
}
function api(path, options) {
  options = options || {};
  if (TENANT_SLUG && path.indexOf('/api/orbit/') === 0) {
    path += (path.indexOf('?') === -1 ? '?' : '&') + 'tenant=' + encodeURIComponent(TENANT_SLUG);
  }
  var previewToken = new URLSearchParams(window.location.search).get('design_preview');
  if (previewToken && path.indexOf('/api/orbit/config') === 0) {
    path += (path.indexOf('?') === -1 ? '?' : '&') + 'design_preview=' + encodeURIComponent(previewToken);
  }
  var init = { method: options.method || 'GET', headers: { 'Accept': 'application/json' } };
  if (options.body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  return fetch(path, init).then(function (res) {
    return res.text().then(function (text) {
      var data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
      if (!res.ok || (data && data.ok === false)) {
        var msg = (data && (data.error || data.message)) || ('HTTP ' + res.status);
        var err = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
        err.status = res.status; err.data = data;
        throw err;
      }
      return data || {};
    });
  }, function () {
    var err = new Error('network'); err.network = true; throw err;
  });
}
function errText(err, t) {
  if (err && err.network) return t.errNetwork;
  if (err && err.message && err.message !== 'network' && !/^HTTP \d+$/.test(err.message)) return err.message;
  return t.errGeneric;
}
function toast(msg) {
  var region = $('[data-toast-region]');
  if (!region) return;
  region.innerHTML = '<div class="toast" role="status">' + esc(msg) + '</div>';
  window.setTimeout(function () { region.innerHTML = ''; }, 5200);
}
function alertHtml(kind, msg) {
  return '<div class="alert alert--' + kind + '" role="' + (kind === 'error' ? 'alert' : 'status') + '"><p>' + esc(msg) + '</p></div>';
}
function orbitMarkSvg(cls) {
  return '<svg class="' + (cls || 'state-icon') + '" viewBox="0 0 120 120" aria-hidden="true" focusable="false">' +
    '<circle cx="60" cy="60" r="13" fill="#e9c46a"></circle>' +
    '<ellipse cx="60" cy="60" rx="52" ry="21" fill="none" stroke="#7dd3c8" stroke-width="2.4" transform="rotate(-24 60 60)"></ellipse>' +
    '<ellipse cx="60" cy="60" rx="52" ry="21" fill="none" stroke="rgba(233,196,106,.55)" stroke-width="1.6" transform="rotate(38 60 60)"></ellipse>' +
    '<circle cx="103" cy="37" r="5" fill="#f4f6fb"></circle></svg>';
}
function kindLabel(kind, t) {
  return { service: t.kindService, digital: t.kindDigital, physical: t.kindPhysical,
    subscription: t.kindSubscription, booking: t.kindBooking }[kind] || t.kindService;
}
function kindBadge(kind, t) {
  return '<span class="kind-badge kind-badge--' + esc(kind || 'service') + '">' + esc(kindLabel(kind, t)) + '</span>';
}
function storeCfg() { return config.store || {}; }
function moduleOn(name) {
  var tn = tenantCfg();
  if (tn && tn.modules_enabled) {
    var map = { services: ['services', 'digital'], products: ['physical'],
      subscriptions: ['subscriptions'], bookings: ['bookings'], blog: ['blog'] };
    var keys = map[name] || [name];
    return keys.some(function (k) { return tn.modules_enabled[k] !== false; });
  }
  var m = storeCfg().modules;
  return !m || m[name] !== false;
}
function featuredFirst(items) {
  var fav = storeCfg().featured || [];
  if (!fav.length) return items;
  return items.slice().sort(function (a, b) {
    var ia = fav.indexOf(a.slug), ib = fav.indexOf(b.slug);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
  });
}
function shippingFeeFor(item) {
  if (!item || item.kind !== 'physical') return 0;
  return item.shipping_fee != null ? Number(item.shipping_fee) : Number(config.shipping_flat || 0);
}
function navigate(path) {
  window.history.pushState({}, '', path);
  render();
  window.scrollTo({ top: 0, behavior: 'auto' });
  var main = $('#main'); if (main) main.focus({ preventScroll: true });
}

/* ---------------- chrome (header / footer) ---------------- */
function otherLangPath(route) {
  var path = window.location.pathname.replace(/\/+$/, '') || '/';
  var search = window.location.search || '';
  var tp = tenantPrefix();
  var rest = tp && path.indexOf(tp) === 0 ? (path.slice(tp.length) || '/') : path;
  if (route.lang === 'en') {
    var stripped = rest.slice(3) || '/';
    return tp + stripped + search;
  }
  return tp + '/en' + (rest === '/' ? '/' : rest) + search;
}
function renderChrome(route) {
  var t = STR[route.lang];
  /* Platform vs tenant presentation boundary, visible in the DOM: the
     formal platform palette and marketing chrome apply only under
     body.platform-page; tenant pages keep their own design untouched. */
  if (document.body) {
    document.body.classList.toggle('platform-page', !tenantPage());
    document.body.classList.toggle('tenant-page', tenantPage());
  }
  document.documentElement.lang = route.lang;
  document.documentElement.dir = t.dir;
  var skip = $('[data-i18n-skip]'); if (skip) skip.textContent = t.skip;
  var menuLabel = $('[data-menu-label]'); if (menuLabel) menuLabel.textContent = t.menu;
  applyTenantDesign();
  var tagline = $('[data-brand-tagline]'); if (tagline) tagline.textContent = tenantPage() ? tenantTagline(route.lang) : t.tagline;
  var siteName = $('[data-site-name]'); if (siteName) siteName.textContent = config.site_name || 'NX Orbit';
  var brand = $('[data-brand-link]'); if (brand) brand.setAttribute('href', homePath(route.lang));
  /* Global-platforms auth pattern: signed in -> single dashboard button;
     guest -> login + new account. No login item inside the main menu. */
  var authBox = $('[data-auth-actions]');
  var dash = null, loginHref = '/app#/login', registerHref = '/app#/register';
  var authBtns = '';
  if (authBox) {
    var ar = route.lang === 'ar';
    if (tenantPage()) {
      /* Tenant client account only — never platform signup framing. */
      if (client || (sessionState && sessionState.client)) dash = { href: prefix(route.lang) + '/account', label: ar ? 'حسابي' : 'My account' };
      loginHref = prefix(route.lang) + '/login'; registerHref = prefix(route.lang) + '/register';
    } else {
      if (sessionState && sessionState.admin) dash = { href: '/admin', label: ar ? 'الدخول للوحة' : 'Open dashboard' };
      else if (sessionState && sessionState.subscriber) dash = { href: '/app', label: ar ? 'الدخول للوحة' : 'Open dashboard' };
      loginHref = '/app#/login'; registerHref = '/app#/register';
    }
    var hd = tenantPage() ? (tdHeaderCfg || {}) : {};
    authBtns = dash
      ? '<a class="btn btn--dashboard" href="' + dash.href + '">' + ico('spark') + esc(dash.label) + '</a>'
      : (hd.show_login === false ? '' :
          '<a class="btn btn--login" href="' + loginHref + '">' + esc(tenantPage() ? (ar ? 'دخول العملاء' : 'Customer sign in') : t.navLogin) + '</a>') +
        (hd.show_register === false ? '' :
          '<a class="btn btn--register" href="' + registerHref + '">' + esc(tenantPage() ? (ar ? 'حساب عميل جديد' : 'New customer account') : (ar ? 'حساب جديد' : 'Create account')) + '</a>');
    var ctaLabel = ar ? (hd.cta_label_ar || hd.cta_label_en) : (hd.cta_label_en || hd.cta_label_ar);
    if (ctaLabel) {
      var ctaHref = typeof hd.cta_href === 'string' && hd.cta_href.charAt(0) === '/'
        ? hd.cta_href : safeUrl(hd.cta_href);
      if (ctaHref) authBtns += '<a class="btn btn--gold td-header-cta" href="' + esc(ctaHref) + '"' +
        (ctaHref.charAt(0) === '/' && ctaHref.indexOf('/app') !== 0 ? ' data-nav' : '') + '>' +
        esc(ctaLabel) + '</a>';
    }
    authBox.innerHTML = authBtns;
  }
  var langSwitch = $('[data-lang-switch]');
  if (langSwitch) {
    langSwitch.textContent = t.langName;
    langSwitch.setAttribute('href', otherLangPath(route));
    langSwitch.setAttribute('hreflang', t.otherLang);
    langSwitch.setAttribute('lang', t.otherLang);
    langSwitch.style.display = (tenantPage() && tdHeaderCfg &&
      tdHeaderCfg.show_language === false) ? 'none' : '';
  }
  var nav = $('[data-primary-nav]');
  if (nav) {
    nav.setAttribute('aria-label', t.navLabel);
    var blog = safeUrl(config.blog_url); if (blog && route.lang === 'en') blog = blog.replace('/ar/blog', '/en/blog');
    /* Menu order follows the activity preset's section order (emphasis),
       and disabled modules disappear from the menu entirely. */
    var items;
    if (!tenantPage()) {
      /* Platform marketing navigation only — never a tenant catalogue
         item (services/products/subscriptions/booking/blog/inquiry).
         Anchors land on the marketing sections of the home page. */
      var arN = route.lang === 'ar';
      var hp = homePath(route.lang);
      items = [
        { href: hp, label: t.navHome, current: route.page === 'home', nav: true },
        { href: hp + '#modules', label: arN ? 'الوحدات' : 'Modules' },
        { href: hp + '#sectors', label: arN ? 'القطاعات' : 'Sectors', current: route.page === 'sector' },
        { href: hp + '#reputation', label: arN ? 'سمعة قوقل' : 'Google reputation' },
        { href: hp + '#saas-plans', label: arN ? 'الباقات' : 'Plans' },
        { href: hp + '#faq', label: arN ? 'الأسئلة الشائعة' : 'FAQ' }
      ];
    } else {
      /* Tenant navigation: this business's own catalogue only, in the
         activity preset's section order, disabled modules hidden. */
      var moduleItems = {
        services: { href: homePath(route.lang) + '#services', label: t.navServices, current: route.page === 'service' || route.page === 'checkout', nav: true },
        products: { href: prefix(route.lang) + '/products', label: t.navProducts, current: route.page === 'products', nav: true },
        subscriptions: { href: prefix(route.lang) + '/subscriptions', label: t.navSubscriptions, current: route.page === 'subscriptions' || route.page === 'subscribe', nav: true },
        booking: { href: prefix(route.lang) + '/booking', label: t.navBooking, current: route.page === 'booking' || route.page === 'booking-service', nav: true }
      };
      var sectionOrder = (storeCfg().sections || ['services', 'products', 'subscriptions', 'booking']);
      items = [{ href: homePath(route.lang), label: t.navHome, current: route.page === 'home', nav: true }];
      sectionOrder.forEach(function (key) {
        var mod = key === 'booking' ? 'bookings' : key;
        if (moduleItems[key] && moduleOn(mod)) items.push(moduleItems[key]);
      });
      ['services', 'products', 'subscriptions', 'booking'].forEach(function (key) {
        var mod = key === 'booking' ? 'bookings' : key;
        if (sectionOrder.indexOf(key) === -1 && moduleOn(mod)) items.push(moduleItems[key]);
      });
      if (moduleOn('blog')) {
        items.push({ href: prefix(route.lang) + '/blog', label: t.navBlog,
          current: route.page === 'blog' || route.page === 'blog-article', nav: true });
      }
      items.push({ href: prefix(route.lang) + '/inquiry', label: t.navInquiry, current: route.page === 'inquiry', nav: true });
    }
    nav.innerHTML = items.map(function (i) {
      return '<a href="' + esc(i.href) + '"' + (i.nav ? ' data-nav' : '') +
        (i.external ? ' target="_blank" rel="noopener"' : '') +
        (i.current ? ' aria-current="page"' : '') + '>' + esc(i.label) + '</a>';
    }).join('') +
    /* Auth actions repeated inside the mobile menu panel only (modern.css
       hides .nav-auth on desktop; header keeps the single dashboard /
       login+register pattern). */
    '<span class="nav-auth">' + authBtns + '</span>';
    nav.classList.remove('open');
    var toggle = $('[data-menu-toggle]');
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
  }
  var footer = $('[data-site-footer]');
  if (footer) {
    var blogUrl = safeUrl(config.blog_url); if (blogUrl && route.lang === 'en') blogUrl = blogUrl.replace('/ar/blog', '/en/blog');
    var year = new Date().getFullYear();
    var pfx = prefix(route.lang);
    var contact = config.contact_email
      ? '<ul class="footer-contact"><li><a href="mailto:' + esc(config.contact_email) + '" dir="ltr">' +
        esc(config.contact_email) + '</a></li></ul>' : '';
    var arF = route.lang === 'ar';
    var L = arF ? 'ar' : 'en';
    var col = function (title, links) {
      return '<div class="footer-col"><h3>' + esc(title) + '</h3><ul>' + links.filter(Boolean).join('') + '</ul></div>';
    };
    var li = function (href, label, nav) {
      return '<li><a href="' + href + '"' + (nav ? ' data-nav' : '') + '>' + esc(label) + '</a></li>';
    };
    var social = [['x','X'],['instagram','Instagram'],['linkedin','LinkedIn'],['youtube','YouTube']].map(function (x) {
      return '<a class="footer-social" href="https://nx.sa" target="_blank" rel="noopener" aria-label="' + x[1] + '">' + ico(x[0]) + '</a>';
    }).join('');
    if (tenantPage()) {
      /* Tenant footer: this business only — no platform CTA, plans,
         sector/company columns, subscriber login, or platform socials. */
      var tst = tenantSettings();
      var tEmail = tst.contact_email || '';
      var tPhone = tst.contact_phone || '';
      var tName = config.site_name || '';
      footer.innerHTML =
      '<div class="container">' +
        '<div class="footer-inner">' +
          '<div class="footer-brand">' +
            '<a class="brand" href="' + homePath(route.lang) + '" data-nav aria-label="' + esc(tName) + '">' +
              orbitMarkSvg('brand-mark') +
              '<span class="brand-text"><strong>' + esc(tName) + '</strong>' +
              (tenantTagline(route.lang) ? '<small>' + esc(tenantTagline(route.lang)) + '</small>' : '') + '</span></a>' +
            '<p>' + esc(tenantTagline(route.lang) || (arF
              ? 'خدماتنا ومنتجاتنا وحجوزاتنا في مكان واحد، بسعر معلن وطلب منظم برقم مرجعي.'
              : 'Our services, products and bookings in one place, with published prices and an organised order reference.')) + '</p>' +
            '<ul class="footer-contact">' +
              (tEmail ? '<li>' + ico('mail') + '<a href="mailto:' + esc(tEmail) + '" dir="ltr">' + esc(tEmail) + '</a></li>' : '') +
              (tPhone ? '<li>' + ico('phone') + '<a href="tel:' + esc(String(tPhone).replace(/[^+\d]/g, '')) + '" dir="ltr">' + esc(tPhone) + '</a></li>' : '') +
            '</ul>' +
          '</div>' +
          col(arF ? 'تصفح' : 'Browse', [
            li(homePath(route.lang), t.navHome, true),
            moduleOn('services') ? li(homePath(route.lang) + '#services', t.navServices, true) : '',
            moduleOn('products') ? li(pfx + '/products', t.navProducts, true) : '',
            moduleOn('subscriptions') ? li(pfx + '/subscriptions', t.navSubscriptions, true) : '',
            moduleOn('bookings') ? li(pfx + '/booking', t.navBooking, true) : '',
            moduleOn('blog') ? li(pfx + '/blog', t.navBlog, true) : ''
          ]) +
          col(arF ? 'حساب العميل' : 'Customer account', [
            li(pfx + '/login', arF ? 'دخول العملاء' : 'Customer sign in', true),
            li(pfx + '/register', arF ? 'حساب عميل جديد' : 'New customer account', true),
            li(pfx + '/account', t.navAccount, true)
          ]) +
          col(arF ? 'تواصل معنا' : 'Contact us', [
            li(pfx + '/inquiry', t.navInquiry, true),
            tEmail ? '<li><a href="mailto:' + esc(tEmail) + '" dir="ltr">' + esc(tEmail) + '</a></li>' : '',
            '<li><a href="' + esc(otherLangPath(route)) + '" data-nav lang="' + t.otherLang + '">' + esc(t.langName) + '</a></li>'
          ]) +
        '</div>' +
        '<div class="footer-bottom"><span>' + esc(t.footerRights(year, tName)) + '</span>' +
          '<span>' + esc(t.footerNote) + '</span>' +
          '<a class="footer-top-btn" href="#main" data-back-top aria-label="' + esc(t.backToTop) + '">' +
            '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg></a>' +
        '</div>' +
      '</div>';
    } else {
      /* Unified NX footer (owner request 2026-12-31): quoted from the
         live nx.sa footer — same structure, sections, order, copy and
         styling (.sft in modern.css), including the original NX logo
         and VAT logo files referenced directly from nx.sa (the same
         files, never redrawn or copied). Links stay
         on nx.sa where they are NX offerings/legal pages; only links
         with a real Orbit equivalent point at Orbit (logo home,
         sectors, blog, contact). Tenant footers above are untouched. */
      var nx = 'https://nx.sa/' + L;
      var mailSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v12H4z"/><path d="m4 7 8 6 8-6"/></svg>';
      var pinSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>';
      var sftCol = function (title, links) {
        return '<div class="sft-col"><h2 class="sft-h">' + esc(title) + '</h2><ul>' +
          links.map(function (x) {
            return '<li><a href="' + esc(x[0]) + '"' + (x[2] ? ' data-nav' : '') + '>' +
              esc(x[1]) + '</a></li>';
          }).join('') + '</ul></div>';
      };
      var F = arF ? {
        eb: 'لنبدأ مشروعك', h: 'عندك فكرة أو نظام يحتاج تطوير؟',
        p: 'أخبرنا بما تحتاجه، ونعود إليك لنحدد معاً الخطوة التالية بوضوح.',
        btn: 'اطلب مشروعك', navLabel: 'روابط الموقع',
        about: 'شريكك التقني في بناء المنصات الرقمية وتطويرها وربطها بالجهات التنظيمية في المملكة، من الفكرة حتى التوسّع.',
        city: 'الرياض، المملكة العربية السعودية', reg: 'أطر تنظيمية نعمل وفقها',
        services: 'الخدمات', solutions: 'الحلول', company: 'الشركة',
        legalLabel: 'روابط قانونية', vatAlt: 'شعار ضريبة القيمة المضافة',
        copy: '© ' + year + ' NX Solutions. جميع الحقوق محفوظة.', top: 'إلى الأعلى'
      } : {
        eb: 'Start your project', h: 'Have an idea, or a system that needs work?',
        p: 'Tell us what you need, and we will get back to you to agree the next step together.',
        btn: 'Request your project', navLabel: 'Site links',
        about: "Your technology partner for building, evolving and integrating digital platforms with the Kingdom's regulators, from idea to scale.",
        city: 'Riyadh, Kingdom of Saudi Arabia', reg: 'Frameworks we work within',
        services: 'Services', solutions: 'Solutions', company: 'Company',
        legalLabel: 'Legal', vatAlt: 'Value Added Tax (VAT) logo',
        copy: '© ' + year + ' NX Solutions. All rights reserved.', top: 'Back to top'
      };
      footer.innerHTML =
      '<div class="sft"><div class="wrap">' +
        '<div class="sft-cta">' +
          '<div class="sft-cta-t"><span class="sft-eb">' + esc(F.eb) + '</span>' +
            '<p class="sft-cta-h">' + esc(F.h) + '</p>' +
            '<p class="sft-cta-p">' + esc(F.p) + '</p></div>' +
          '<div class="sft-cta-a">' +
            '<a class="sft-btn" href="' + nx + '/contact/">' + esc(F.btn) +
              '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>' +
            '<a class="sft-mail" href="mailto:hello@nx.sa">' + mailSvg +
              '<span dir="ltr">hello@nx.sa</span></a>' +
          '</div></div>' +
        '<nav class="sft-main" aria-label="' + esc(F.navLabel) + '">' +
          '<div class="sft-brand">' +
            '<a href="' + homePath(route.lang) + '" class="sft-logo" data-nav>' +
              '<img src="https://nx.sa/assets/images/logo.png" alt="NX Solutions" width="132" height="72" loading="lazy"></a>' +
            '<p>' + esc(F.about) + '</p>' +
            '<ul class="sft-contact">' +
              '<li>' + mailSvg + '<a href="mailto:hello@nx.sa" dir="ltr">hello@nx.sa</a></li>' +
              '<li>' + pinSvg + '<span>' + esc(F.city) + '</span></li></ul>' +
            '<p class="sft-reg">' + esc(F.reg) + '</p>' +
            '<ul class="sft-seals"><li>SAMA</li><li>ZATCA</li><li>NCA ECC</li><li>PDPL</li><li>PCI-DSS</li></ul>' +
          '</div>' +
          sftCol(F.services, arF ? [
            [nx + '/services/launch/', 'تطوير المنصات والأنظمة'],
            [nx + '/services/grow/', 'تحديث الأنظمة القائمة'],
            [nx + '/services/automation360/', 'أتمتة العمليات'],
            [nx + '/services/connect/', 'الربط الحكومي والامتثال'],
            [nx + '/services/scale/', 'الجاهزية للاستثمار والتوسع'],
            [nx + '/services/agent-ready/', 'تهيئة خدماتك ومنتجاتك لوكلاء العملاء']
          ] : [
            [nx + '/services/launch/', 'Platform development'],
            [nx + '/services/grow/', 'System modernization'],
            [nx + '/services/automation360/', 'Process automation'],
            [nx + '/services/connect/', 'Government integration and compliance'],
            [nx + '/services/scale/', 'Investment and scale readiness'],
            [nx + '/services/agent-ready/', 'Preparing your services and products for customer agents']
          ]) +
          sftCol(F.solutions, arF ? [
            [nx + '/solutions/commerce/', 'نظام البيع الذكي'],
            [nx + '/solutions/plate-market/', 'منصة مزادات اللوحات'],
            [nx + '/solutions/delivery/', 'منصة التوصيل'],
            [nx + '/solutions/', 'كل الحلول']
          ] : [
            [nx + '/solutions/commerce/', 'Smart commerce'],
            [nx + '/solutions/plate-market/', 'Plate auctions platform'],
            [nx + '/solutions/delivery/', 'Delivery platform'],
            [nx + '/solutions/', 'All solutions']
          ]) +
          sftCol(F.company, arF ? [
            [homePath(route.lang) + '#sectors', 'القطاعات'],
            ['/ar/blog/', 'المدونة'],
            ['https://nx.sa/affiliate/', 'برنامج التسويق بالعمولة'],
            [pfx + '/inquiry', 'تواصل معنا', true]
          ] : [
            [homePath(route.lang) + '#sectors', 'Sectors'],
            ['/en/blog/', 'Blog'],
            ['https://nx.sa/affiliate/en/', 'Affiliate program'],
            [pfx + '/inquiry', 'Contact us', true]
          ]) +
        '</nav>' +
        '<div class="sft-bar">' +
          '<div class="sft-id">' +
            '<img class="sft-vat" src="https://nx.sa/assets/images/vat-ksa.webp" alt="' + esc(F.vatAlt) + '" width="44" height="56" loading="lazy" decoding="async">' +
            '<p class="sft-copy">' + esc(F.copy) +
              ' <span class="sft-cr"><bdi dir="ltr">C.R: 7053481185</bdi></span></p></div>' +
          '<ul class="sft-legal" aria-label="' + esc(F.legalLabel) + '">' +
            '<li><a href="' + nx + '/legal/privacy/">' + esc(arF ? 'الخصوصية' : 'Privacy') + '</a></li>' +
            '<li><a href="' + nx + '/legal/terms/">' + esc(arF ? 'الشروط والأحكام' : 'Terms') + '</a></li>' +
            '<li><a href="' + nx + '/legal/refunds/">' + esc(arF ? 'سياسة الاسترداد' : 'Refund policy') + '</a></li>' +
            '<li><a href="' + nx + '/legal/sla/">' + esc(arF ? 'اتفاقية مستوى الخدمة' : 'Service level agreement') + '</a></li>' +
          '</ul>' +
          '<a class="sft-top" href="#main" data-back-top aria-label="' + esc(F.top) + '">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg></a>' +
        '</div>' +
      '</div></div>';
    }
    var topBtn = $('[data-back-top]', footer);
    if (topBtn) topBtn.addEventListener('click', function (e) {
      e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }
}

/* ---------------- pricing ---------------- */
function selectedAddons(item, ids) {
  var wanted = {};
  (ids || []).forEach(function (id) { wanted[String(id)] = true; });
  return (item.addons || []).filter(function (a) { return wanted[String(a.id)]; });
}
/* Add-on prices are treated as per-unit (multiplied by qty), matching the
   checkout payload of qty + addon_ids. Returns subtotal/VAT/total where
   total always includes VAT for display. */
function computeTotals(item, qty, addonIds, shippingFee) {
  var unit = Number(item.price_amount) || 0;
  var addons = selectedAddons(item, addonIds);
  var addonsUnit = addons.reduce(function (s, a) { return s + (Number(a.price_amount) || 0); }, 0);
  var gross = (unit + addonsUnit) * qty;
  var subtotal, vat, total;
  if (item.vat_included) {
    total = gross;
    subtotal = total / (1 + VAT_RATE);
    vat = total - subtotal;
  } else {
    subtotal = gross;
    vat = subtotal * VAT_RATE;
    total = subtotal + vat;
  }
  var shipping = Math.max(0, Number(shippingFee) || 0);
  return { unit: unit, addons: addons, addonsUnit: addonsUnit, subtotal: subtotal, vat: vat,
    shipping: shipping, total: total + shipping };
}
function summaryHtml(item, qty, addonIds, t, lang, shippingFee) {
  var c = computeTotals(item, qty, addonIds, shippingFee);
  var cur = item.currency || 'SAR';
  var lines = '<li><span>' + esc(localField(item, 'name', lang)) + ' × ' + qty + '</span><strong>' +
    esc(money(c.unit * qty, cur, lang)) + '</strong></li>';
  c.addons.forEach(function (a) {
    lines += '<li><span>+ ' + esc(localField(a, 'name', lang)) + ' × ' + qty + '</span><strong>' +
      esc(money((Number(a.price_amount) || 0) * qty, cur, lang)) + '</strong></li>';
  });
  lines += '<li><span>' + esc(t.subtotal) + '</span><strong>' + esc(money(c.subtotal, cur, lang)) + '</strong></li>';
  lines += '<li><span>' + esc(t.vat) + '</span><strong>' + esc(money(c.vat, cur, lang)) + '</strong></li>';
  if (c.shipping > 0 || (item.kind === 'physical')) {
    lines += '<li><span>' + esc(t.shippingFee) + '</span><strong>' +
      esc(c.shipping > 0 ? money(c.shipping, cur, lang) : t.freeShipping) + '</strong></li>';
  }
  return '<ul class="summary-lines">' + lines + '</ul>' +
    '<div class="summary-total"><span class="total-label">' + esc(t.totalInclVat) + '</span>' +
    '<span class="total-value">' + esc(money(c.total, cur, lang)) + '</span></div>' +
    '<p class="summary-note">' + esc(t.totalNote) + '</p>';
}
function addonsHtml(item, checkedIds, t, lang, namePrefix) {
  var addons = item.addons || [];
  if (!addons.length) return '<p class="muted">' + esc(t.noAddons) + '</p>';
  var checked = {};
  (checkedIds || []).forEach(function (id) { checked[String(id)] = true; });
  return '<div class="addon-list">' + addons.map(function (a) {
    var id = namePrefix + '-addon-' + String(a.id).replace(/[^a-zA-Z0-9_-]/g, '-');
    return '<label class="addon-item" for="' + esc(id) + '">' +
      '<input type="checkbox" id="' + esc(id) + '" name="addon" value="' + esc(a.id) + '"' +
      (checked[String(a.id)] ? ' checked' : '') + '>' +
      '<span class="addon-name">' + esc(localField(a, 'name', lang)) + '</span>' +
      '<span class="addon-price">+ ' + esc(money(a.price_amount, item.currency, lang)) + '</span></label>';
  }).join('') + '</div>';
}
function qtyHtml(qty, t) {
  return '<div class="qty-row"><span id="qty-label"><strong>' + esc(t.quantity) + '</strong></span>' +
    '<span class="qty-control">' +
    '<button type="button" data-qty-dec aria-label="' + esc(t.decreaseQty) + '">−</button>' +
    '<input type="number" name="qty" min="1" max="99" step="1" value="' + qty + '" aria-labelledby="qty-label" inputmode="numeric">' +
    '<button type="button" data-qty-inc aria-label="' + esc(t.increaseQty) + '">+</button>' +
    '</span></div>';
}
function bindQtyAndAddons(root, onChange) {
  var qtyInput = $('input[name="qty"]', root);
  function clamp() {
    var v = parseInt(qtyInput.value, 10);
    if (!isFinite(v) || v < 1) v = 1;
    if (v > 99) v = 99;
    qtyInput.value = v;
    var dec = $('[data-qty-dec]', root), inc = $('[data-qty-inc]', root);
    if (dec) dec.disabled = v <= 1;
    if (inc) inc.disabled = v >= 99;
    return v;
  }
  if (qtyInput) {
    var decBtn = $('[data-qty-dec]', root), incBtn = $('[data-qty-inc]', root);
    if (decBtn) decBtn.addEventListener('click', function () { qtyInput.value = (parseInt(qtyInput.value, 10) || 1) - 1; clamp(); onChange(); });
    if (incBtn) incBtn.addEventListener('click', function () { qtyInput.value = (parseInt(qtyInput.value, 10) || 1) + 1; clamp(); onChange(); });
    qtyInput.addEventListener('change', function () { clamp(); onChange(); });
    qtyInput.addEventListener('input', function () { onChange(); });
    clamp();
  }
  $all('input[name="addon"]', root).forEach(function (cb) { cb.addEventListener('change', onChange); });
  return {
    qty: function () { return qtyInput ? clamp() : 1; },
    addonIds: function () {
      return $all('input[name="addon"]:checked', root).map(function (cb) {
        var v = cb.value;
        return /^\d+$/.test(v) ? Number(v) : v;
      });
    }
  };
}

/* ---------------- form validation ---------------- */
function fieldHtml(opts) {
  var req = opts.required ? ' <span class="req" aria-hidden="true">*</span>' : '';
  var opt = opts.optionalLabel ? ' <span class="muted small">(' + esc(opts.optionalLabel) + ')</span>' : '';
  var input;
  if (opts.type === 'textarea') {
    input = '<textarea id="' + opts.id + '" name="' + opts.name + '" placeholder="' + esc(opts.placeholder || '') + '"' +
      (opts.required ? ' required' : '') + '></textarea>';
  } else {
    input = '<input type="' + opts.type + '" id="' + opts.id + '" name="' + opts.name + '" value="' + esc(opts.value || '') + '"' +
      ' placeholder="' + esc(opts.placeholder || '') + '"' +
      (opts.autocomplete ? ' autocomplete="' + opts.autocomplete + '"' : '') +
      (opts.ltr ? ' class="ltr-input" dir="ltr"' : '') +
      (opts.required ? ' required' : '') + '>';
  }
  return '<div class="field' + (opts.full ? ' field--full' : '') + '">' +
    '<label for="' + opts.id + '">' + esc(opts.label) + req + opt + '</label>' + input +
    (opts.hint ? '<span class="hint">' + esc(opts.hint) + '</span>' : '') +
    '<span class="field-error" data-error-for="' + opts.id + '" role="alert"></span></div>';
}
function validateForm(form, t, spec) {
  var firstBad = null;
  spec.forEach(function (rule) {
    var input = form.elements[rule.name];
    if (!input) return;
    var value = String(input.value || '').trim();
    var msg = '';
    if (rule.required && !value) msg = rule.message;
    else if (value && rule.pattern && !rule.pattern.test(value)) msg = rule.message;
    var errEl = $('[data-error-for="' + input.id + '"]', form);
    if (errEl) { errEl.textContent = msg; errEl.classList.toggle('show', !!msg); }
    input.setAttribute('aria-invalid', msg ? 'true' : 'false');
    if (msg && !firstBad) firstBad = input;
  });
  if (firstBad) { firstBad.focus(); return false; }
  return true;
}
var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
var PHONE_RE = /^[+\d][\d\s\-()]{6,19}$/;
function contactSpec(t, withMessage) {
  var spec = [
    { name: 'name', required: true, message: t.errName },
    { name: 'email', required: true, pattern: EMAIL_RE, message: t.errEmail },
    { name: 'phone', required: true, pattern: PHONE_RE, message: t.errPhone }
  ];
  if (withMessage) spec.push({ name: 'message', required: true, message: t.errMessage });
  return spec;
}
function setBusy(btn, busy, busyLabel, idleLabel) {
  if (!btn) return;
  btn.disabled = busy;
  btn.innerHTML = busy ? '<span class="spinner" aria-hidden="true"></span> ' + esc(busyLabel) : esc(idleLabel);
}
function formAlert(form, kind, msg) {
  var box = $('[data-form-alert]', form);
  if (box) {
    box.innerHTML = msg ? alertHtml(kind, msg) : '';
    if (msg) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

/* ---------------- home ---------------- */

/* Creative icon set: original rounded two-tone SVG in Iconly bulk style
   (react-iconly is MIT but underlying Iconly art is UI8-licensed, so paths
   here are drawn by us; primary + soft secondary tone from palette). */
var ICONS={
 globe:'<circle class="s" cx="12" cy="12" r="9"/><path class="p" d="M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18Zm-9 9h18M12 3c2.6 2.5 3.9 5.6 3.9 9S14.6 18.5 12 21c-2.6-2.5-3.9-5.6-3.9-9S9.4 5.5 12 3Z" fill-rule="evenodd"/>',
 receipt:'<path class="s" d="M6 3h12v18l-2-1.6L14 21l-2-1.6L10 21l-2-1.6L6 21Z"/><path class="p" d="M9 8h6v2.2H9Zm0 4h6v2.2H9Z"/>',
 pen:'<path class="s" d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19Z"/><path class="p" d="m14.5 6.5 3 3L9 18H6v-3Z"/>',
 bot:'<rect class="s" x="4" y="8" width="16" height="11" rx="4"/><path class="p" d="M12 8V4.8M9.5 13.5h.01M14.5 13.5h.01" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" fill="none"/><circle class="p" cx="12" cy="4" r="1.6"/><path class="p" d="M9.5 16.6h5v1.8h-5Z"/>',
 calendar:'<rect class="s" x="3.5" y="5" width="17" height="16" rx="4"/><path class="p" d="M3.5 10h17v2.4h-17ZM8 3v4M16 3v4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle class="p" cx="8.4" cy="15" r="1.5"/><circle class="p" cx="12" cy="15" r="1.5"/><circle class="p" cx="15.6" cy="15" r="1.5"/>',
 refresh:'<path class="s" d="M12 4a8 8 0 1 1-7.4 5H2.8A10 10 0 1 0 12 2Z"/><path class="p" d="M12 2v6l5-3Z"/>',
 chart:'<rect class="s" x="3.5" y="3.5" width="17" height="17" rx="4"/><path class="p" d="M7.5 16.5v-4h2.6v4Zm4.7 0V9h2.6v7.5Zm4.7 0v-6h2.6v6Z"/>',
 users:'<circle class="s" cx="9" cy="8.5" r="3.6"/><path class="s" d="M2.8 20c.7-3.4 3.1-5 6.2-5s5.5 1.6 6.2 5Z"/><circle class="p" cx="17" cy="9.5" r="2.8"/><path class="p" d="M16.4 15.2c2.6.2 4.3 1.7 4.9 4.3h-4.2c-.3-1.7-.9-3.1-1.8-4.2.4 0 .7-.1 1.1-.1Z"/>',
 share:'<circle class="s" cx="6" cy="12" r="3.2"/><circle class="p" cx="17.5" cy="5.5" r="3"/><circle class="p" cx="17.5" cy="18.5" r="3"/><path class="p" d="m8.7 10.6 6-3.6 1 1.7-6 3.6Zm0 2.8 6 3.6-1 1.7-6-3.6Z"/>',
 briefcase:'<rect class="s" x="3" y="7.5" width="18" height="12" rx="3.5"/><path class="p" d="M9 7.5V6a3 3 0 0 1 3-3v0a3 3 0 0 1 3 3v1.5h-2.2V6.2a.8.8 0 0 0-.8-.8.8.8 0 0 0-.8.8v1.3Z"/><path class="p" d="M3 12.6h18v2H3Z"/>',
 bag:'<path class="s" d="M5 8h14l-1.2 12a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8Z"/><path class="p" d="M8.5 10.5V6.8a3.5 3.5 0 0 1 7 0v3.7h-2.3V6.8a1.2 1.2 0 0 0-2.4 0v3.7Z"/>',
 heart:'<path class="s" d="M12 20.5S3.8 15.4 3.8 9.6A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8.2 2.9c0 5.8-8.2 10.9-8.2 10.9Z"/><path class="p" d="M6.5 12h3l1.4-2.6 2 4.4 1.4-1.8h3.2v2H15l-2.1 2.7-2-4.4-.9 1.7H6.5Z"/>',
 edit:'<rect class="s" x="4" y="4" width="16" height="16" rx="4.5"/><path class="p" d="m15.8 8.2-6.6 6.6H6.4v-2.8l6.6-6.6a1.9 1.9 0 0 1 2.8 0v0a1.9 1.9 0 0 1 0 2.8Z"/>',
 link:'<path class="s" d="M10.6 13.4a4.4 4.4 0 0 0 6.2 0l3-3a4.4 4.4 0 1 0-6.2-6.2l-1.5 1.5 1.6 1.6 1.5-1.5a2.2 2.2 0 1 1 3.1 3.1l-3 3a2.2 2.2 0 0 1-3.1 0Z"/><path class="p" d="M13.4 10.6a4.4 4.4 0 0 0-6.2 0l-3 3a4.4 4.4 0 1 0 6.2 6.2l1.5-1.5-1.6-1.6-1.5 1.5a2.2 2.2 0 1 1-3.1-3.1l3-3a2.2 2.2 0 0 1 3.1 0Z"/>',
 palette:'<path class="s" d="M12 3a9 9 0 1 0 0 18c1.4 0 2-.9 2-1.9 0-.8-.5-1.3-.5-2.1 0-1 .8-1.7 2-1.7H18a3.6 3.6 0 0 0 3.5-3.6C21.3 6.9 17.1 3 12 3Z"/><circle class="p" cx="7.6" cy="10.4" r="1.6"/><circle class="p" cx="11" cy="7.2" r="1.6"/><circle class="p" cx="15.2" cy="8.6" r="1.6"/>',
 rocket:'<path class="s" d="M12 2.8c3.4 1.9 5.4 5.6 5.6 10.4l3 3.4-4.4-.4a12 12 0 0 1-8.4 0l-4.4.4 3-3.4C6.6 8.4 8.6 4.7 12 2.8Z"/><circle class="p" cx="12" cy="9.6" r="2.4"/><path class="p" d="M9.6 16.8c.4 1.8 1.2 3.2 2.4 4.4 1.2-1.2 2-2.6 2.4-4.4Z"/>',
 wallet:'<rect class="s" x="3" y="6" width="18" height="13" rx="3.5"/><path class="p" d="M15.5 12.2h5.5v4.6h-5.5a2.3 2.3 0 0 1 0-4.6Z"/><circle class="p" cx="17.8" cy="14.5" r="1.1" fill="#fff"/>',
 bell:'<path class="s" d="M12 3a6 6 0 0 1 6 6c0 4 1.2 5.6 2.4 7H3.6C4.8 14.6 6 13 6 9a6 6 0 0 1 6-6Z"/><path class="p" d="M9.6 18.4a2.6 2.6 0 0 0 4.8 0Z"/>',
 star:'<path class="s" d="m12 3 2.7 5.6 6.1.8-4.4 4.2 1.1 6.1L12 16.8l-5.5 2.9 1.1-6.1L3.2 9.4l6.1-.8Z"/><path class="p" d="m12 7.2 1.5 3.1 3.4.5-2.5 2.3.6 3.4-3-1.6-3 1.6.6-3.4-2.5-2.3 3.4-.5Z"/>',
 spark:'<path class="s" d="M12 2.6 14 9l6.4 3-6.4 3-2 6.4L10 15 3.6 12 10 9Z"/><path class="p" d="M18.6 3.4l.9 2.5 2.5.9-2.5.9-.9 2.5-.9-2.5-2.5-.9 2.5-.9Z"/>',
 check:'<circle class="s" cx="12" cy="12" r="9.2"/><path class="p" d="m8.2 12.4 2.6 2.6 5-5.4 1.7 1.6-6.7 7.2-4.3-4.3Z"/>',
 phone:'<rect class="s" x="7" y="2.8" width="10" height="18.4" rx="3"/><path class="p" d="M10.6 18.6h2.8v1.9h-2.8Z"/>',
 mail:'<rect class="s" x="3" y="5.5" width="18" height="13" rx="3"/><path class="p" d="m4.6 7.6 7.4 5.4 7.4-5.4 1.3 1.8L12 15.8 3.3 9.4Z"/>',
 pin:'<path class="s" d="M12 21.4S5 15.8 5 9.9a7 7 0 0 1 14 0c0 5.9-7 11.5-7 11.5Z"/><circle class="p" cx="12" cy="10" r="2.7"/>',
 shield:'<path class="s" d="M12 2.8 20 5.6v6.2c0 5-3.4 8.2-8 9.9-4.6-1.7-8-4.9-8-9.9V5.6Z"/><path class="p" d="m8.6 11.8 2.4 2.4 4.4-4.8 1.6 1.5-6 6.5-4-4Z"/>',
 x:'<path class="p" d="M4.2 3.8h3.7l4 5.6 4.7-5.6h3.2l-6.3 7.5 6.8 9.4h-3.7l-4.5-6.2-5.2 6.2H3.7l6.8-8.1Z"/>',
 instagram:'<rect class="s" x="3.5" y="3.5" width="17" height="17" rx="5"/><circle class="p" cx="12" cy="12" r="3.8"/><circle class="p" cx="17.2" cy="6.8" r="1.3"/>',
 linkedin:'<rect class="s" x="3.5" y="3.5" width="17" height="17" rx="4"/><path class="p" d="M7.4 10.4h2.4v6.8H7.4Zm1.2-4a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm3.4 4h2.3v.9h.1c.3-.6 1.1-1.2 2.3-1.2 2.4 0 2.9 1.6 2.9 3.7v3.4h-2.4v-3c0-.7 0-1.7-1-1.7s-1.2.8-1.2 1.6v3.1h-2.4Z"/>',
 youtube:'<rect class="s" x="2.8" y="6" width="18.4" height="12.4" rx="4"/><path class="p" d="m10.4 9.4 5 2.8-5 2.8Z"/>'
};
function ico(name,cls){return '<svg class="ico '+(cls||'')+'" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'+(ICONS[name]||ICONS.spark)+'</svg>';}

function mockRows(rows){return rows.map(function(r){return '<div class="mock-row"><span class="mock-ava" aria-hidden="true">'+esc(r[0])+'</span><span class="mock-row-tx"><b>'+esc(r[1])+'</b><small>'+esc(r[2])+'</small></span><span class="mock-pill '+(r[4]||'')+'">'+esc(r[3])+'</span></div>';}).join('');}
/* Interactive hero product simulation (modern polish 2026-12-28): a real
   clickable mini-app — tabs, order status progression, booking slots,
   add-on toggles recalculating VAT, content publish switches. Behaviour
   lives in modern.js (event delegation); markup is correct without JS.
   Labelled as an illustrative simulation, per anti-slop rule 7. */
function simSwitch(on,label){return '<button type="button" class="sim-switch" role="switch" aria-checked="'+(on?'true':'false')+'" aria-label="'+esc(label)+'"><span aria-hidden="true"></span></button>';}
function heroVisual(t,lang){
  var ar=lang==='ar';
  var L=ar?{sim:'محاكاة تفاعلية توضيحية',tryIt:'جرّب بنفسك',tabs:['الطلبات','الحجوزات','المدفوعات','سمعة قوقل'],
    kpi:[['مبيعات الشهر','48250','ر.س','+18%'],['طلبات جديدة','126','','+9%'],['حجوزات اليوم','14','','']],
    days:['سبت','أحد','اثنين','ثلاثاء','أربعاء','خميس'],chart:'مبيعات آخر ستة أيام',
    order:'طلب #1042 — صفحة نشاط',orderSub:'مدفوع · مدى',steps:['جديد','قيد التنفيذ','مكتمل'],advance:'تقديم الحالة',restart:'إعادة المحاكاة',
    rows:[['ط','طلب #1041 — باقة اشتراك','قبل ساعة','مكتمل',''],['ح','حجز استشارة — اليوم 3:00 م','تأكيد تلقائي','مؤكد','amber']],
    bookTitle:'اختر موعد الاستشارة',bookSub:'الخميس · 45 دقيقة',slots:['9:00 ص','10:30 ص','12:00 م','1:30 م','3:00 م','4:30 م'],booked:'محجوز',
    chosen:'الموعد المختار',confirm:'تأكيد الحجز',confirmed:'تم تأكيد حجزك',
    payBase:'صفحة نشاطك — باقة التشغيل',addons:[['دومين خاص','100',true],['محتوى شهري مجدول','200',false],['تقارير متقدمة','100',false]],
    subtotal:'المجموع قبل الضريبة',vat:'ضريبة القيمة المضافة 15%',total:'الإجمالي',sar:'ر.س',pay:'ادفع الآن',paid:'تم استلام الدفعة',
    review:'تقييم جديد في قوقل — فرع العليا',stars:'★★★★☆',reviewBody:'الخدمة ممتازة، بس الانتظار طال شوي.',
    draftLabel:'مسودة رد جاهزة لاعتمادك',draftBody:'هلا بك، شكرًا لتقييمك. ملاحظتك عن الانتظار وصلت للإدارة وبنشتغل عليها.',
    approve:'اعتماد الرد',approved:'معتمد · جاهز للنشر',repNote:'لا رد يطلع باسمك إلا باعتمادك'}
  :{sim:'Interactive illustrative simulation',tryIt:'Try it yourself',tabs:['Orders','Bookings','Payments','Google reputation'],
    kpi:[['Monthly sales','48250','SAR','+18%'],['New orders','126','','+9%'],['Bookings today','14','','']],
    days:['Sat','Sun','Mon','Tue','Wed','Thu'],chart:'Sales, last six days',
    order:'Order #1042 — Business page',orderSub:'Paid · mada',steps:['New','In progress','Done'],advance:'Advance status',restart:'Restart simulation',
    rows:[['O','Order #1041 — Subscription','1h ago','Done',''],['B','Consultation — today 3:00 PM','Auto-confirmed','Confirmed','amber']],
    bookTitle:'Pick a consultation time',bookSub:'Thursday · 45 min',slots:['9:00 AM','10:30 AM','12:00 PM','1:30 PM','3:00 PM','4:30 PM'],booked:'Booked',
    chosen:'Selected time',confirm:'Confirm booking',confirmed:'Booking confirmed',
    payBase:'Your business page — Launch plan',addons:[['Custom domain','100',true],['Scheduled monthly content','200',false],['Advanced reports','100',false]],
    subtotal:'Subtotal before VAT',vat:'VAT 15%',total:'Total',sar:'SAR',pay:'Pay now',paid:'Payment received',
    review:'New Google review — Olaya branch',stars:'★★★★☆',reviewBody:'Great service, but the wait was a bit long.',
    draftLabel:'Reply draft ready for your approval',draftBody:'Hello, thank you for your review. Your note about the wait reached management and we are on it.',
    approve:'Approve reply',approved:'Approved · ready to publish',repNote:'No reply goes out in your name without your approval'};
  var keys=['orders','bookings','payments','reputation'];
  var tabBtns=keys.map(function(k,i){return '<button type="button" role="tab" id="sim-tab-'+k+'" aria-controls="sim-panel-'+k+'" aria-selected="'+(i===0)+'" tabindex="'+(i===0?0:-1)+'" data-sim-tab="'+k+'">'+esc(L.tabs[i])+'</button>';}).join('');
  var bars=[42,58,48,70,62,88].map(function(h,i){return '<span class="sim-bar'+(i===5?' is-peak':'')+'"><i style="--h:'+h+'%"></i><small>'+esc(L.days[i])+'</small></span>';}).join('');
  var kpis=L.kpi.map(function(k){return '<div class="sim-kpi"><small>'+esc(k[0])+'</small><strong><span data-sim-count="'+k[1]+'">0</span>'+(k[2]?' <em>'+esc(k[2])+'</em>':'')+'</strong>'+(k[3]?'<span class="sim-delta">'+esc(k[3])+'</span>':'')+'</div>';}).join('');
  var steps=L.steps.map(function(st,i){return '<li class="'+(i===0?'is-current':'')+'"><span class="sim-step-dot" aria-hidden="true"></span>'+esc(st)+'</li>';}).join('');
  var orders='<div class="sim-kpis">'+kpis+'</div>'+
    '<div class="sim-chart" role="img" aria-label="'+esc(L.chart)+'">'+bars+'</div>'+
    '<div class="sim-order" data-sim-order data-step="0"><div class="sim-order-head"><span class="mock-ava" aria-hidden="true">'+(ar?'ط':'O')+'</span>'+
    '<span class="mock-row-tx"><b>'+esc(L.order)+'</b><small>'+esc(L.orderSub)+'</small></span>'+
    '<span class="mock-pill amber" data-sim-order-status>'+esc(L.steps[0])+'</span></div>'+
    '<ol class="sim-steps" data-sim-steps>'+steps+'</ol>'+
    '<div class="sim-progress" aria-hidden="true"><i data-sim-progress style="width:8%"></i></div>'+
    '<button type="button" class="sim-btn" data-sim-advance data-advance-label="'+esc(L.advance)+'" data-restart-label="'+esc(L.restart)+'">'+esc(L.advance)+'</button></div>'+
    '<div class="sim-rows">'+mockRows(L.rows)+'</div>';
  var slots=L.slots.map(function(sl,i){
    if(i===2)return '<button type="button" class="sim-slot" disabled aria-disabled="true">'+esc(sl)+'<small>'+esc(L.booked)+'</small></button>';
    return '<button type="button" class="sim-slot" data-sim-slot aria-pressed="'+(i===4)+'">'+esc(sl)+'</button>';}).join('');
  var bookings='<div class="sim-panel-head"><b>'+esc(L.bookTitle)+'</b><small>'+esc(L.bookSub)+'</small></div>'+
    '<div class="sim-slots" role="group" aria-label="'+esc(L.bookTitle)+'">'+slots+'</div>'+
    '<div class="sim-summary"><span>'+esc(L.chosen)+': <b data-sim-slot-summary>'+esc(L.slots[4])+'</b></span>'+
    '<button type="button" class="sim-btn sim-btn--solid" data-sim-book data-confirm-label="'+esc(L.confirm)+'" data-confirmed-label="'+esc(L.confirmed)+'">'+esc(L.confirm)+'</button></div>';
  var addonRows=L.addons.map(function(a){return '<div class="sim-addon"><span class="mock-row-tx"><b>'+esc(a[0])+'</b><small>+'+a[1]+' '+esc(L.sar)+'</small></span>'+
    '<span data-sim-addon data-price="'+a[1]+'">'+simSwitch(a[2],a[0])+'</span></div>';}).join('');
  var payments='<div class="sim-addon sim-addon--base"><span class="mock-row-tx"><b>'+esc(L.payBase)+'</b><small>500 '+esc(L.sar)+'</small></span><span class="mock-pill">'+(ar?'الأساس':'Base')+'</span></div>'+
    addonRows+
    '<dl class="sim-totals"><div><dt>'+esc(L.subtotal)+'</dt><dd><span data-sim-subtotal>600</span> '+esc(L.sar)+'</dd></div>'+
    '<div><dt>'+esc(L.vat)+'</dt><dd><span data-sim-vat>90</span> '+esc(L.sar)+'</dd></div>'+
    '<div class="sim-grand"><dt>'+esc(L.total)+'</dt><dd><span data-sim-total>690</span> '+esc(L.sar)+'</dd></div></dl>'+
    '<button type="button" class="sim-btn sim-btn--solid sim-btn--block" data-sim-pay data-pay-label="'+esc(L.pay)+'" data-paid-label="'+esc(L.paid)+'">'+esc(L.pay)+'</button>';
  var reputation='<div class="sim-panel-head"><b>'+esc(L.review)+'</b><small class="pf-stars" aria-hidden="true">'+esc(L.stars)+'</small></div>'+
    '<div class="sim-order"><p class="sim-review-body">'+esc(L.reviewBody)+'</p>'+
    '<p class="fm-caption">'+esc(L.draftLabel)+'</p><p class="sim-draft-body">'+esc(L.draftBody)+'</p>'+
    '<div class="sim-summary"><span>'+esc(L.repNote)+'</span>'+
    '<button type="button" class="sim-btn sim-btn--solid" data-sim-approve data-approved-label="'+esc(L.approved)+'">'+esc(L.approve)+'</button></div></div>';
  var panels={orders:orders,bookings:bookings,payments:payments,reputation:reputation};
  var panelHtml=keys.map(function(k,i){return '<div role="tabpanel" id="sim-panel-'+k+'" aria-labelledby="sim-tab-'+k+'" tabindex="0" data-sim-panel="'+k+'"'+(i===0?'':' hidden')+'>'+panels[k]+'</div>';}).join('');
  /* Light real-panel chrome (2026-12-31, owner request): the hero example
     reads as an excerpt from the actual light Orbit panel — window bar,
     side navigation, search/notifications, and a rotating activity feed
     of sentences the panel itself would say. Still labelled sample data. */
  var feed=ar?['تم تأكيد حجز الخميس 3:00 م وإرسال التذكير للعميل',
               'وصلت دفعة طلب #1042 عبر مدى — الفاتورة جاهزة',
               'تقييم جديد في قوقل: مسودة الرد بانتظار اعتمادك',
               'اكتمل طلب #1041 وأُغلق تلقائيًا بعد التسليم']
             :['Thursday 3:00 PM booking confirmed, reminder sent to the customer',
               'Order #1042 paid via mada — invoice ready',
               'New Google review: reply draft awaiting your approval',
               'Order #1041 completed and closed automatically after delivery'];
  var sideNav=(ar?['نظرة عامة','الطلبات','الحجوزات','المدفوعات','سمعة قوقل','الإحصائيات']
                 :['Overview','Orders','Bookings','Payments','Google reputation','Analytics'])
    .map(function(x,i){return '<span class="sim-side-item'+(i===1?' is-on':'')+'"><i aria-hidden="true"></i>'+esc(x)+'</span>';}).join('');
  return '<div class="hero-visual pf-hero-visual"><div class="sim pf-sim pf-sim--light" data-sim data-pf-auto data-lang="'+lang+'">'+
    '<div class="sim-window" aria-hidden="true"><span></span><span></span><span></span>'+
    '<span class="sim-url" dir="ltr">orbit.nx.sa/app</span></div>'+
    '<div class="sim-app"><aside class="sim-side" aria-hidden="true">'+
    '<span class="sim-brand">'+orbitMarkSvg('sim-mark')+'<b>NX Orbit</b></span>'+sideNav+
    '<span class="sim-side-foot">'+(ar?'منشأة عينة':'Sample business')+'</span></aside>'+
    '<div class="sim-main">'+
    '<div class="sim-topbar" aria-hidden="true"><span class="sim-search">'+(ar?'ابحث عن طلب أو عميل أو حجز…':'Search orders, customers, bookings…')+'</span>'+
    '<span class="sim-bell"><i>3</i></span><span class="sim-avatar">'+(ar?'و':'W')+'</span></div>'+
    '<div class="sim-tabs" role="tablist" aria-label="'+esc(L.sim)+'">'+tabBtns+'</div>'+
    '<div class="sim-body">'+panelHtml+'</div>'+
    '<div class="sim-feed" aria-hidden="true"><span class="sim-live-dot"></span><span class="sim-feed-lines">'+
    feed.map(function(x){return '<span>'+esc(x)+'</span>';}).join('')+'</span></div>'+
    '<p class="sim-note">'+esc(L.sim)+' · '+esc(L.tryIt)+'</p>'+
    '</div></div>'+
  '</div></div>';
}
/* Tenant hero visual: this business's own offerings only — never the
   platform dashboard simulation or NX Orbit branding. */
function tenantHeroVisual(route) {
  var t = STR[route.lang], ar = route.lang === 'ar';
  var rows = [];
  if (moduleOn('services')) rows.push(['briefcase', t.navServices, ar ? 'خدمات بسعر معلن ومدة واضحة' : 'Published prices, clear delivery']);
  if (moduleOn('products')) rows.push(['bag', t.navProducts, ar ? 'منتجات تصلك بالشحن' : 'Products shipped to you']);
  if (moduleOn('subscriptions')) rows.push(['refresh', t.navSubscriptions, ar ? 'باقات شهرية بمزايا واضحة' : 'Monthly plans, clear features']);
  if (moduleOn('bookings')) rows.push(['calendar', t.navBooking, ar ? 'احجز موعدك بنفسك' : 'Book your appointment yourself']);
  if (moduleOn('blog')) rows.push(['pen', t.navBlog, ar ? 'مقالات وأخبار من فريقنا' : 'Articles and news from our team']);
  if (!rows.length) rows.push(['mail', t.navInquiry, ar ? 'اشرح احتياجك وسنرد عليك' : 'Tell us your need and we will reply']);
  return '<div class="hero-visual"><div class="sim" data-tenant-hero>' +
    '<div class="sim-head"><span class="sim-brand"><b>' + esc(config.site_name || '') + '</b></span>' +
    (tenantTagline(route.lang) ? '<span class="sim-url">' + esc(tenantTagline(route.lang)) + '</span>' : '') + '</div>' +
    '<div class="sim-body"><div class="sim-rows">' + rows.map(function (r) {
      return '<div class="mock-row"><span class="fm-ico" aria-hidden="true">' + ico(r[0]) + '</span>' +
        '<span class="mock-row-tx"><b>' + esc(r[1]) + '</b><small>' + esc(r[2]) + '</small></span></div>';
    }).join('') + '</div></div></div></div>';
}
function serviceCard(item, route) {
  var t = STR[route.lang], lang = route.lang;
  var name = localField(item, 'name', lang);
  var summary = localField(item, 'summary', lang);
  var img = safeUrl(item.image_url);
  var detailHref = prefix(lang) + '/services/' + encodeURIComponent(item.slug);
  var checkoutHref = prefix(lang) + '/checkout/' + encodeURIComponent(item.slug);
  var media = img
    ? '<img src="' + esc(img) + '" alt="' + esc(name) + '" loading="lazy">'
    : orbitMarkSvg('');
  var delivery = item.delivery_days != null && Number(item.delivery_days) > 0 && item.kind !== 'physical'
    ? '<span>' + esc(t.deliveryIn(Number(item.delivery_days))) + '</span>' : '';
  var stock = item.kind === 'physical'
    ? '<span class="stock-note' + (item.in_stock ? '' : ' stock-note--out') + '">' +
      esc(item.in_stock ? t.inStock(item.stock_qty) : t.outOfStock) + '</span>' +
      '<span>' + esc(shippingFeeFor(item) > 0
        ? t.shippingFee + ': ' + money(shippingFeeFor(item), item.currency, lang) : t.freeShipping) + '</span>'
    : '';
  var soldOut = item.kind === 'physical' && !item.in_stock;
  return '<article class="service-card">' +
    '<div class="service-card-media">' + media + '</div>' +
    '<div class="service-card-body">' +
      '<p style="margin:0">' + kindBadge(item.kind, t) + '</p>' +
      '<h3><a href="' + detailHref + '" data-nav>' + esc(name) + '</a></h3>' +
      (summary ? '<p class="service-summary">' + esc(summary) + '</p>' : '<p class="service-summary"></p>') +
      '<div class="service-meta">' + delivery + stock + '</div>' +
      '<div class="service-price-row"><span class="price">' + esc(money(item.price_amount, item.currency, lang)) + '</span>' +
      '<span class="price-note">' + esc(item.vat_included ? t.vatIncluded : t.vatExcluded) + '</span></div>' +
      '<div class="service-card-actions">' +
        (soldOut
          ? '<button type="button" class="btn btn--ghost" disabled>' + esc(t.outOfStock) + '</button>'
          : '<a class="btn btn--gold" href="' + checkoutHref + '" data-nav>' + esc(t.orderNow) + '</a>') +
        '<a class="btn btn--ghost" href="' + detailHref + '" data-nav>' + esc(t.details) + '</a>' +
      '</div>' +
    '</div></article>';
}
function planCard(plan, route) {
  var t = STR[route.lang], lang = route.lang;
  var name = localField(plan, 'name', lang);
  var desc = localField(plan, 'description', lang);
  var features = String(localField(plan, 'features', lang) || '').split('\n')
    .map(function (x) { return x.trim(); }).filter(Boolean);
  return '<article class="service-card plan-card"><div class="service-card-body">' +
    '<p style="margin:0">' + kindBadge('subscription', t) + '</p>' +
    '<h3>' + esc(name) + '</h3>' +
    (desc ? '<p class="service-summary">' + esc(desc) + '</p>' : '') +
    (features.length ? '<ul class="plan-features">' + features.map(function (f) {
      return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>' : '<p class="service-summary"></p>') +
    '<div class="service-price-row"><span class="price">' + esc(money(plan.price_monthly, plan.currency, lang)) +
    '</span><span class="per-month">' + esc(t.perMonth) + '</span>' +
    '<span class="price-note">' + esc(plan.vat_included ? t.vatIncluded : t.vatExcluded) + '</span></div>' +
    '<div class="service-card-actions"><a class="btn btn--gold" href="' + prefix(lang) +
    '/subscribe/' + encodeURIComponent(plan.slug) + '" data-nav>' + esc(t.subscribeNow) + '</a></div>' +
    '</div></article>';
}
/* SaaS business plans (GET /api/saas/plans-public). The section is removed
   entirely when the endpoint is absent or returns no plans.
   Plan cards (owner request 2026-12-31): uniform folded size, top five
   features visible, a More/Less button revealing the rest inside the
   same card. Features are derived only from plan.modules (exactly what
   the plan enables, same registry the admin plan editor toggles) plus
   plan.limits lines; a zero limit is never shown as available and a
   null limit reads as unlimited. Language purity: Arabic lines carry
   no Latin letters and English lines carry no Arabic letters — module
   copy is the descriptive dictionary above, and any registry or plan
   name fallback is stripped of the other script before display. */
var SAAS_FEATURE_ORDER = ['reputation', 'physical', 'affiliate', 'verification',
  'mcp', 'services', 'bookings', 'subscriptions', 'social', 'digital', 'blog',
  'customers', 'analytics', 'design', 'content-calendar', 'media', 'finance',
  'campaigns', 'emails', 'forms', 'integrations', 'tracking', 'commands'];
function saasCleanText(text, lang) {
  var out = String(text == null ? '' : text);
  if (lang === 'ar') out = out.replace(/[A-Za-z]+/g, ' ');
  else out = out.replace(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]+/g, ' ');
  return out.replace(/\(\s*\)/g, ' ').replace(/\s{2,}/g, ' ')
    .replace(/\s+([:،,.])/g, '$1').trim();
}
function saasLimitLine(key, value, lang) {
  if (value === 0) return null; /* zero = not included, never advertised */
  var ar = lang === 'ar';
  var n = value == null ? null : Number(value);
  var num = n == null ? '' : n.toLocaleString(ar ? 'ar-SA-u-nu-latn' : 'en-US');
  var lines = {
    users: ar ? (n == null ? 'أعضاء الفريق بلا حد' : n === 1 ? 'عضو فريق واحد' : 'حتى ' + num + ' من أعضاء الفريق')
      : (n == null ? 'Unlimited team members' : n === 1 ? '1 team member' : 'Up to ' + num + ' team members'),
    products: ar ? (n == null ? 'الخدمات والمنتجات بلا حد' : 'حتى ' + num + ' من الخدمات والمنتجات')
      : (n == null ? 'Unlimited services and products' : 'Up to ' + num + ' services and products'),
    selling_plans: ar ? (n == null ? 'باقات اشتراك للبيع بلا حد' : 'حتى ' + num + ' من باقات الاشتراك للبيع')
      : (n == null ? 'Unlimited subscription plans for sale' : 'Up to ' + num + ' subscription plans for sale'),
    booking_services: ar ? (n == null ? 'خدمات الحجز بلا حد' : 'حتى ' + num + ' من خدمات الحجز')
      : (n == null ? 'Unlimited booking services' : 'Up to ' + num + ' booking services'),
    orders_per_month: ar ? (n == null ? 'طلبات شهرية بلا حد' : 'حتى ' + num + ' طلبًا شهريًا')
      : (n == null ? 'Unlimited orders per month' : 'Up to ' + num + ' orders per month'),
    bookings_per_month: ar ? (n == null ? 'حجوزات شهرية بلا حد' : 'حتى ' + num + ' حجزًا شهريًا')
      : (n == null ? 'Unlimited bookings per month' : 'Up to ' + num + ' bookings per month'),
    content_items: ar ? (n == null ? 'عناصر المحتوى بلا حد' : 'حتى ' + num + ' من عناصر المحتوى')
      : (n == null ? 'Unlimited content items' : 'Up to ' + num + ' content items'),
    media_items: ar ? (n == null ? 'الصور والمقاطع بلا حد' : 'حتى ' + num + ' من الصور والمقاطع')
      : (n == null ? 'Unlimited media items' : 'Up to ' + num + ' media items'),
    affiliate_partners: ar ? (n == null ? 'شركاء التسويق بلا حد' : 'حتى ' + num + ' من شركاء التسويق')
      : (n == null ? 'Unlimited affiliate partners' : 'Up to ' + num + ' affiliate partners'),
    api_tokens: ar ? (n == null ? 'رموز ربط مساعد الذكاء بلا حد' : 'حتى ' + num + ' من رموز ربط مساعد الذكاء')
      : (n == null ? 'Unlimited AI connection tokens' : 'Up to ' + num + ' AI connection tokens'),
    verify_runs_month: ar ? (n == null ? 'تشغيلات تحقق شهرية بلا حد' : 'حتى ' + num + ' من تشغيلات التحقق شهريًا')
      : (n == null ? 'Unlimited verification runs per month' : 'Up to ' + num + ' verification runs per month')
  };
  return lines[key] || null;
}
var SAAS_LIMIT_ORDER = ['users', 'products', 'selling_plans', 'booking_services',
  'orders_per_month', 'bookings_per_month', 'content_items', 'media_items',
  'affiliate_partners', 'api_tokens', 'verify_runs_month'];
function saasPlanFeatures(plan, route, registry) {
  var t = STR[route.lang], lang = route.lang;
  var mods = (plan && plan.modules) || {};
  /* Same rule as entitlementsFor on the server: only === true opens. */
  var enabled = Object.keys(mods).filter(function (k) { return mods[k] === true; });
  enabled.sort(function (a, b) {
    var ia = SAAS_FEATURE_ORDER.indexOf(a), ib = SAAS_FEATURE_ORDER.indexOf(b);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
  });
  var features = enabled.map(function (k) {
    if (t.saasModules[k]) return t.saasModules[k];
    var reg = registry && registry[k];
    var fallback = reg ? (lang === 'ar' ? reg.name_ar : reg.name_en) : '';
    return saasCleanText(fallback, lang);
  }).filter(Boolean);
  var limits = (plan && plan.limits) || {};
  SAAS_LIMIT_ORDER.forEach(function (key) {
    if (!(key in limits)) return;
    var line = saasLimitLine(key, limits[key], lang);
    if (line) features.push(line);
  });
  return features;
}
function saasPlanCard(plan, route, registry) {
  var t = STR[route.lang], lang = route.lang;
  var name = saasCleanText(localField(plan, 'name', lang), lang) ||
    (lang === 'ar' ? 'باقة المنصة' : 'Platform plan');
  var features = saasPlanFeatures(plan, route, registry);
  var top = features.slice(0, 5), rest = features.slice(5);
  var price = plan.price_monthly != null ? plan.price_monthly : plan.price;
  var href = '/app#/register' + (plan.slug ? '?plan=' + encodeURIComponent(plan.slug) : '');
  var uid = 'saas-plan-more-' + String(plan.slug || plan.id || name)
    .replace(/[^a-z0-9-]/gi, '-');
  var li = function (f) { return '<li>' + esc(f) + '</li>'; };
  return '<article class="service-card plan-card saas-plan-card" data-plan-card>' +
    '<div class="service-card-body">' +
    '<p class="saas-plan-badge">' + kindBadge('subscription', t) + '</p>' +
    '<h3>' + esc(name) + '</h3>' +
    (price != null
      ? '<div class="service-price-row saas-plan-price"><span class="price">' +
        esc(money(price, plan.currency, lang)) + '</span>' +
        '<span class="per-month">' + esc(t.perMonth) + '</span></div>' : '') +
    '<ul class="plan-features saas-plan-top">' + top.map(li).join('') + '</ul>' +
    (rest.length
      ? '<div class="saas-plan-more" id="' + uid + '" data-plan-more-region aria-hidden="true">' +
        '<div class="saas-plan-more-inner"><ul class="plan-features saas-plan-rest">' +
        rest.map(li).join('') + '</ul></div></div>' +
        '<button type="button" class="saas-plan-toggle" data-plan-more ' +
        'aria-expanded="false" aria-controls="' + uid + '" ' +
        'data-more-label="' + esc(t.saasMore) + '" data-less-label="' + esc(t.saasLess) + '" ' +
        'aria-label="' + esc((lang === 'ar' ? 'عرض باقي ميزات ' : 'Show the remaining features of ') + name) + '">' +
        '<span data-plan-more-text>' + esc(t.saasMore) + '</span>' +
        '<span class="saas-plan-count">+' + rest.length + '</span>' +
        '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"/></svg>' +
        '</button>'
      : '') +
    '<div class="service-card-actions saas-plan-actions"><a class="btn btn--gold" href="' + href + '">' +
    esc(t.saasCta) + '</a></div>' +
    '</div></article>';
}
/* More/Less inside the plan card only: expanding one card never forces
   its neighbours taller (the plans grid aligns cards to the start). */
document.addEventListener('click', function (e) {
  var btn = e.target.closest ? e.target.closest('[data-plan-more]') : null;
  if (!btn) return;
  var card = btn.closest('[data-plan-card]');
  var region = card ? card.querySelector('[data-plan-more-region]') : null;
  if (!card || !region) return;
  var open = btn.getAttribute('aria-expanded') !== 'true';
  btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  region.setAttribute('aria-hidden', open ? 'false' : 'true');
  card.classList.toggle('is-expanded', open);
  var text = btn.querySelector('[data-plan-more-text]');
  if (text) text.textContent = open ? btn.getAttribute('data-less-label')
    : btn.getAttribute('data-more-label');
});
function bookingCard(svc, route) {
  var t = STR[route.lang], lang = route.lang;
  var name = localField(svc, 'name', lang);
  var desc = localField(svc, 'description', lang);
  return '<article class="service-card"><div class="service-card-body">' +
    '<p style="margin:0">' + kindBadge('booking', t) + '</p>' +
    '<h3>' + esc(name) + '</h3>' +
    (desc ? '<p class="service-summary">' + esc(desc) + '</p>' : '<p class="service-summary"></p>') +
    '<div class="service-meta"><span>' + esc(t.durationMin(svc.duration_min)) + '</span>' +
    '<span>' + esc(t.cancelFree(svc.cancel_free_hours)) + '</span></div>' +
    '<div class="service-price-row"><span class="price">' +
    esc(Number(svc.price_amount) > 0 ? money(svc.price_amount, 'SAR', lang) : t.freeBooking) + '</span></div>' +
    '<div class="service-card-actions"><a class="btn btn--gold" href="' + prefix(lang) +
    '/booking/' + encodeURIComponent(svc.slug) + '" data-nav>' + esc(t.navBooking) + '</a></div>' +
    '</div></article>';
}
function sectionShell(id, eyebrow, title, lead, regionAttr) {
  return '<section class="section" id="' + id + '" aria-labelledby="' + id + '-title">' +
    '<div class="section-head"><span class="eyebrow">' + esc(eyebrow) + '</span>' +
    '<h2 id="' + id + '-title">' + esc(title) + '</h2>' +
    (lead ? '<p class="lead">' + esc(lead) + '</p>' : '') + '</div>' +
    '<div ' + regionAttr + '><div class="skeleton-grid"><div class="skeleton"></div>' +
    '<div class="skeleton"></div><div class="skeleton"></div></div></div></section>';
}
function emptyStateHtml(t, route, body) {
  return '<div class="state-card">' + orbitMarkSvg('state-icon') +
    '<h3>' + esc(t.emptyTitle) + '</h3><p>' + esc(body) + '</p>' +
    '<a class="btn btn--gold" href="' + prefix(route.lang) + '/inquiry" data-nav>' + esc(t.emptyCta) + '</a></div>';
}
function loadInto(region, token, fetcher, renderItems, t, route, emptyBody) {
  if (!region) return;
  fetcher().then(function (data) {
    if (token !== renderToken) return;
    var items = (data && data.items) || [];
    region.innerHTML = items.length ? renderItems(items) : emptyStateHtml(t, route, emptyBody);
  }).catch(function (err) {
    if (token !== renderToken) return;
    region.innerHTML = '<div class="state-card state-card--error">' + orbitMarkSvg('state-icon') +
      '<h3>' + esc(t.loadErrorTitle) + '</h3><p>' + esc(errText(err, t)) + '</p></div>';
  });
}

/* ===== Platform marketing page (radical rebuild, 2026-12-31) =====
   The platform home is a marketing page for establishments and
   entrepreneurs ONLY: hero, problem/solution, sectors, management
   screen, numbered modules (incl. Google reputation), control and
   rules, start steps, labelled estimate calculator, published platform
   plans, management FAQ, start paths. It never renders a tenant
   catalogue section (services/products/subscriptions/booking) — that
   mix-up was the reported defect. pf-* markup is rendered exclusively
   behind !tenantPage() (viewPlatformHome / viewSector), so tenant
   pages never carry it. Selling style inspired by reference
   storytelling pages; Orbit content, modules and identity only. All
   simulation numbers are labelled samples. */
function pfCheck(){return '<span class="pf-check" aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14"><path d="M2.5 8.5 6 12 13.5 4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';}
function pfHead(badge,title,lead,dark){
  return '<div class="pf-head'+(dark?' pf-head--dark':'')+'"><span class="pf-badge">'+esc(badge)+'</span><h2>'+esc(title)+'</h2>'+(lead?'<p class="lead">'+esc(lead)+'</p>':'')+'</div>';
}
/* Platform hero: centred formal opening (badge, one headline for
   establishments and entrepreneurs alike, one primary action), then the
   live labelled simulation below it. */
function pfHero(route){
  var t=STR[route.lang],lang=route.lang,ar=lang==='ar';
  return '<section class="hero pf-hero" aria-label="'+(ar?'منصة NX Orbit':'NX Orbit platform')+'"><div>'+
    '<a class="eyebrow pf-hero-badge" href="#reputation">'+esc(t.heroEyebrow)+'</a>'+
    '<h1>'+esc(t.heroTitleA)+' <span class="accent">'+esc(t.heroTitleB)+'</span> <span class="accent-teal">'+esc(t.heroTitleC)+'</span></h1>'+
    '<p class="lead">'+esc(t.heroLead)+'</p>'+
    '<div class="hero-actions"><a class="btn btn--gold pf-hero-cta" href="/app#/register">'+(ar?'ابدأ مجانًا':'Start free')+'</a>'+
    '<a class="pf-text-link pf-hero-plans" href="#saas-plans">'+(ar?'أو قارن الباقات أولًا':'or compare plans first')+'</a></div>'+
    '<ul class="hero-points pf-hero-points">'+
    [t.heroPoint1,t.heroPoint2,t.heroPoint3].map(function(x){return '<li>'+pfCheck()+esc(x)+'</li>';}).join('')+
    '</ul></div>'+heroVisual(t,lang)+'</section>';
}
/* Problem/solution as management questions (before/after per question). */
function pfPain(lang){
  var ar=lang==='ar';
  var items=ar?[
    ['«وين راحت طلبات أمس؟»','طلبات ضائعة بين الرسائل والمحادثات، وما تدري وش اندفع ووش باقي.','صندوق واحد: كل طلب واستفسار بمكانه وحالة دفعه ومتابعته.'],
    ['«مين أكّد هالموعد؟»','حجوزات تتعارض ومواعيد تُنسى، والتأكيد يعتمد على ذاكرة الموظف.','توفر لحظي وتأكيد تلقائي بلا تعارض، وتذكير يوصل العميل.'],
    ['«ليش تقييمنا نازل؟»','تقييمات قوقل تنزل شوي شوي، والشكوى الخطيرة توصلك متأخرة.','سمعة قوقل: كل تقييم قدامك، ومسودة رد باعتمادك، والخطير أولًا.'],
    ['«كم دخلنا هالشهر؟»','الأرقام متفرقة بين منصات وملفات، وتقرير الإدارة ياخذ أسبوع.','أرقامك واضحة في لوحتك: زيارات وطلبات ودخل، لحظة بلحظة.']]
  :[
    ['“Where did yesterday’s orders go?”','Orders lost between chats, with no clear paid-or-pending picture.','One inbox: every order and inquiry with payment and follow-up status.'],
    ['“Who confirmed this appointment?”','Bookings clash, times get forgotten, confirmation depends on memory.','Live availability, automatic confirmation, reminders to the customer.'],
    ['“Why is our rating dropping?”','Google reviews slide quietly and serious complaints reach you late.','Google reputation: every review in front of you, reply drafts for your approval, critical first.'],
    ['“What did we make this month?”','Numbers scattered across platforms and files; reports take a week.','Clear numbers in your panel: visits, orders and revenue, live.']];
  var cards=items.map(function(x){
    return '<article class="pf-pain-card"><h3>'+esc(x[0])+'</h3>'+
      '<p class="pf-pain-before"><span>'+(ar?'اليوم':'Today')+'</span>'+esc(x[1])+'</p>'+
      '<p class="pf-pain-after"><span>'+(ar?'مع Orbit':'With Orbit')+'</span>'+esc(x[2])+'</p></article>';
  }).join('');
  return '<section class="pf-section pf-pain" aria-label="'+(ar?'المشكلة والحل':'The problem and the fix')+'">'+
    pfHead(ar?'من مكتب الإدارة':'From the manager’s desk',
      ar?'شغلك ما يحتاج خمس منصات':'Your work does not need five platforms',
      ar?'يحتاج مكانًا واحدًا يجمعه ويرتبه عنك — سواء كنت منشأة بفروع أو رائد أعمال تبدأ أول نشاطك.':'It needs one place that gathers and organises it — whether you run branches or are starting your first business.')+
    '<div class="pf-pain-grid">'+cards+'</div></section>';
}
function pfSectors(lang){
  var ar=lang==='ar';
  var data=ar?[
    ['services','الخدمات','طلباتك وحجوزات استشاراتك في صندوق واحد',[['طلب #1042 — صفحة نشاط','مدفوع · مدى','قيد التنفيذ'],['حجز استشارة — اليوم 3:00 م','تأكيد تلقائي','مؤكد'],['استفسار جديد — متجر','بانتظار الرد','جديد']],['سعر معلن قبل الطلب','رابط دفع من الاستفسار','متابعة برقم مرجعي']],
    ['stores','المتاجر','منتجاتك وطلباتك وشحنك منظمة',[['طلب #2210 — منتج رقمي','تم التسليم','مكتمل'],['طلب #2209 — منتج ملموس','قيد الشحن','مشحون'],['تنبيه مخزون','بقيت 3 قطع','يحتاجك']],['مخزون واضح','شحن ومتابعة','دفع بلمسة زر']],
    ['clinics','العيادات والحجوزات','مواعيد بلا تعارض وتأكيد لحاله',[['موعد 9:00 ص — كشف','تأكيد تلقائي','مؤكد'],['موعد 10:30 ص — متابعة','تذكير مرسل','مؤكد'],['موعد 12:00 م','محجوز','ممتلئ']],['توفر لحظي','سعة وفترات عمل','حالات حضور وإلغاء']],
    ['subscriptions','الاشتراكات','باقات تتجدد وعميل يدير اشتراكه',[['باقة النمو','تجدد 1 من كل شهر','نشطة'],['تجديد تلقائي','مهلة دفع 3 أيام','مفعّل'],['فاتورة هذا الشهر','مدفوعة','مكتملة']],['سعر معلن','تجديد ومهلة دفع','سجل فوترة كامل']]]
  :[
    ['services','Services','Orders and consultation bookings in one inbox',[['Order #1042 — Business page','Paid · mada','In progress'],['Consultation — today 3:00 PM','Auto-confirmed','Confirmed'],['New inquiry — Store','Awaiting reply','New']],['Published prices','Inquiry to payment link','Reference tracking']],
    ['stores','Stores','Products, orders and shipping organised',[['Order #2210 — Digital product','Delivered','Done'],['Order #2209 — Physical product','Shipping','Shipped'],['Stock alert','3 left','Needs you']],['Clear stock','Shipping tracking','One-tap payment']],
    ['clinics','Clinics & bookings','Appointments with no clashes',[['9:00 AM — Checkup','Auto-confirmed','Confirmed'],['10:30 AM — Follow-up','Reminder sent','Confirmed'],['12:00 PM','Booked','Full']],['Live availability','Capacity and hours','Attendance states']],
    ['subscriptions','Subscriptions','Renewing plans clients manage themselves',[['Growth plan','Renews on the 1st','Active'],['Auto-renew','3-day grace','On'],['This month invoice','Paid','Done']],['Published prices','Renewal and grace','Full billing record']]];
  var chips=data.map(function(d,i){return '<button type="button" role="tab" id="pf-sec-tab-'+d[0]+'" aria-controls="pf-sec-panel-'+d[0]+'" aria-selected="'+(i===0)+'" tabindex="'+(i===0?0:-1)+'" data-pf-sector="'+d[0]+'">'+esc(d[1])+'</button>';}).join('');
  var panels=data.map(function(d,i){
    var rows=d[3].map(function(r,j){return '<div class="pf-row" style="--i:'+j+'"><span class="pf-row-tx"><b>'+esc(r[0])+'</b><small>'+esc(r[1])+'</small></span><span class="pf-pill'+(r[2]===(ar?'يحتاجك':'Needs you')?' pf-pill--danger':'')+'">'+esc(r[2])+'</span></div>';}).join('');
    var pts=d[4].map(function(x){return '<li>'+pfCheck()+esc(x)+'</li>';}).join('');
    return '<div class="pf-sector-panel" role="tabpanel" id="pf-sec-panel-'+d[0]+'" aria-labelledby="pf-sec-tab-'+d[0]+'" data-pf-sector-panel="'+d[0]+'"'+(i===0?'':' hidden')+'>'+
      '<div class="pf-sector-copy"><h3>'+esc(d[2])+'</h3><ul class="pf-points">'+pts+'</ul>'+
      '<a class="pf-text-link" href="'+(ar?'':'/en')+'/solutions/'+d[0]+'" data-nav>'+(ar?'شوف حلول '+esc(d[1]):'See '+esc(d[1])+' solutions')+' ←</a></div>'+
      '<div class="pf-sim-card pf-sim-card--dark" role="group" aria-label="'+esc(d[1])+' — '+(ar?'محاكاة توضيحية':'Illustrative simulation')+'">'+
      '<div class="pf-sim-head"><span class="pf-live"><i aria-hidden="true"></i>'+(ar?'يعمل':'Live')+'</span><span class="pf-sim-tag">'+(ar?'محاكاة توضيحية · أسماء وأرقام عينة':'Illustrative simulation · sample names & numbers')+'</span></div>'+
      '<div class="pf-rows">'+rows+'</div></div></div>';
  }).join('');
  return '<section class="pf-section pf-dark pf-sectors" id="sectors" data-pf-sectors aria-label="'+(ar?'القطاعات':'Sectors')+'">'+
    pfHead(ar?'قطاعك':'Your sector',ar?'لكل قطاع شغله. وOrbit يعرفه.':'Every sector has its work. Orbit knows it.',
      ar?'اختر قطاعك وشوف شغلك وهو يتحرك قدامك — للمنشآت القائمة ولمن يبدأ نشاطه الأول.':'Pick your sector and watch the work move — for established businesses and first-time founders alike.',true)+
    '<div class="pf-chips" role="tablist" aria-label="'+(ar?'قطاعات Orbit':'Orbit sectors')+'">'+chips+'</div>'+panels+'</section>';
}
function pfDesk(lang){
  var ar=lang==='ar';
  var needs=ar?[['تقييم قوقل جديد بانتظار اعتماد الرد','فرع العليا · قبل 10 دقائق','يحتاجك'],['طلب #1042 بانتظار الدفع','رابط دفع مرسل','اليوم'],['حجز الغد يحتاج تأكيدًا','9:00 ص','اليوم']]
    :[['New Google review awaiting reply approval','Olaya branch · 10 minutes ago','Needs you'],['Order #1042 awaiting payment','Payment link sent','Today'],['Tomorrow booking needs confirmation','9:00 AM','Today']];
  var rows=needs.map(function(r,j){return '<div class="pf-row" style="--i:'+j+'"><span class="pf-row-tx"><b>'+esc(r[0])+'</b><small>'+esc(r[1])+'</small></span><span class="pf-pill'+(r[2]===(ar?'يحتاجك':'Needs you')?' pf-pill--danger':'')+'">'+esc(r[2])+'</span></div>';}).join('');
  var kpis=ar?[['مبيعات الشهر','48250','ر.س'],['طلبات جديدة','126',''],['تقييمك في قوقل','4.6','من 5']]
    :[['Monthly sales','48250','SAR'],['New orders','126',''],['Google rating','4.6','of 5']];
  var kpiHtml=kpis.map(function(k){return '<div class="pf-kpi"><small>'+esc(k[0])+'</small><strong><span data-sim-count="'+k[1]+'">0</span>'+(k[2]?' <em>'+esc(k[2])+'</em>':'')+'</strong></div>';}).join('');
  var typed=ar?'صباح الخير. عندك 3 أشياء تحتاجك اليوم، والباقي ماشي لحاله.':'Good morning. Three things need you today; the rest runs itself.';
  return '<section class="pf-section pf-desk" aria-label="'+(ar?'شاشة الإدارة':'Management screen')+'">'+
    pfHead(ar?'شاشة الإدارة':'The management screen',ar?'كل نشاطك. كل أرقامه. في شاشة وحدة.':'Your whole business. All its numbers. One screen.',
      ar?'تفتح لوحتك الصبح وتعرف وش ممتاز ووش يحتاجك اليوم — فرعًا كان أو نشاطًا واحدًا.':'Open your panel in the morning and see what is thriving and what needs you today — branches or a single business.')+
    '<div class="pf-sim-card" data-pf-desk role="group" aria-label="'+(ar?'محاكاة توضيحية للوحة':'Illustrative panel simulation')+'">'+
    '<div class="pf-sim-head"><span class="pf-live"><i aria-hidden="true"></i>'+(ar?'يعمل':'Live')+'</span><span class="pf-sim-tag">'+(ar?'محاكاة توضيحية · أرقام عينة':'Illustrative simulation · sample numbers')+'</span></div>'+
    '<p class="pf-typed" data-pf-typed data-text="'+esc(typed)+'">'+esc(typed)+'</p>'+
    '<div class="pf-kpis">'+kpiHtml+'</div>'+
    '<h3 class="pf-needs-title">'+(ar?'يحتاجك الآن':'Needs you now')+'</h3><div class="pf-rows">'+rows+'</div>'+
    '<div class="pf-bars" aria-hidden="true">'+[42,58,48,70,62,88].map(function(h,j){return '<span class="pf-bar'+(j===5?' is-peak':'')+'"><i style="--h:'+h+'%"></i></span>';}).join('')+'</div>'+
    '</div></section>';
}
/* Modules: numbered, alternating, one live labelled simulation each.
   Includes the Google reputation module (id=reputation). */
function pfModules(lang){
  var ar=lang==='ar';
  var feats=ar?[
    ['الطلبات والاستفسارات','كل طلب يصلك بمكانه، تعرف دفع أو لا، وتتابعه لين يخلص — بدون ما يضيع بين الرسائل.',['حالة دفع واضحة','تحويل الاستفسار لرابط دفع','متابعة تنفيذ خطوة بخطوة']],
    ['الحجوزات','عميلك يحجز بنفسه، والموعد يتأكد لحاله، وانت ما تشيل هم التعارض.',['توفر لحظي بلا تعارض','فروع وسعة وفترات عمل','عربون وتذكير وسياسة إلغاء']],
    ['الاشتراكات والباقات','بيع اشتراكات شهرية بباقات واضحة وتجديد ومتابعة من لوحتك.',['باقات بسعر معلن','تجديد ومهلة دفع','سجل فوترة كامل']],
    ['سمعة قوقل','تقييمات نشاطك في قوقل قدامك أول بأول: مسودة رد جاهزة باعتمادك، وتحليل شكاوى يوريك وش تصلّح، ومنشورات وملف نشاطك من لوحتك.',['ردود باعتمادك قبل النشر','شكاوى مصنفة والخطير أولًا','منشورات قوقل وملف النشاط']],
    ['المدونة','مقالات تنشر عنك بمواعيدها، وتجيب لك عملاء من البحث وانت نايم.',['نشر مجدول باعتمادك','عربي وإنجليزي','تهيئة لمحركات البحث']],
    ['السوشال ميديا','خطط منشوراتك مرة، وخليها تنزل بوقتها كل يوم.',['تقويم محتوى','جدولة منشورات','مكتبة صور ومقاطع']],
    ['العملاء والمحتملون','كل عميل ومحتمل محفوظ ببياناته وطلباته، بدون تكرار.',['ملف عميل موحد','منع التكرار','متابعة الفرص']],
    ['الإحصائيات','تعرف كم زارك وكم اشترى وكم دخلت — أرقام حقيقية مو تخمين.',['زيارات ومبيعات','قمع تحويل','تقارير دورية']],
    ['شركاء التسويق','روابط تتبع وعمولات للمسوقين تنحسب عند الدفع المؤكد فقط.',['رابط تتبع خاص','عمولة عند التحصيل','محفظة وعقد إلكتروني']],
    ['الدومين الخاص','اربط دومينك الخاص بصفحتك مع تحقق آمن، وخلّ اسمك هو العنوان.',['تحقق DNS آمن','شهادة تلقائية','بريد نشاطك']]]
  :[
    ['Orders & inquiries','Every order and inquiry in one inbox with payment and fulfilment status.',['Clear payment status','Inquiry to payment link','Step-by-step fulfilment']],
    ['Bookings','Live availability with no double-booking, confirmation and attendance.',['Real-time availability','Branches, capacity and hours','Deposit, reminders, cancellation policy']],
    ['Subscriptions','Sell monthly plans with renewal and billing history.',['Published prices','Renewal and grace','Full billing record']],
    ['Google reputation','Your Google reviews in front of you as they land: reply drafts for your approval, complaint analysis showing what to fix, and Google posts and profile from your panel.',['Replies approved by you before publishing','Complaints classified, critical first','Google posts and business profile']],
    ['Blog','Your blog on your page, scheduled posts that grow search visibility.',['Scheduled publishing with your approval','Arabic and English','SEO ready']],
    ['Social media','One content calendar to plan and schedule your posts.',['Content calendar','Post scheduling','Media library']],
    ['Customers & leads','Every customer saved with their orders, deduplicated.',['Unified profile','No duplicates','Opportunity tracking']],
    ['Analytics','Your real numbers: visits, orders, revenue and bookings.',['Visits and sales','Conversion funnel','Periodic reports']],
    ['Affiliates','Tracked links and commissions paid only on collected payment.',['Tracked links','Commission on collection','Wallet and e-contract']],
    ['Custom domain','Connect your own domain with secure verification.',['Secure DNS check','Automatic certificate','Your brand address']]];
  var icons=['receipt','calendar','refresh','star','pen','phone','users','chart','share','globe'];
  function featMock(i){
    var note=ar?'محاكاة توضيحية للواجهة':'Illustrative interface mockup';
    var head='<div class="fm-head"><span class="fm-ico" aria-hidden="true">'+ico(icons[i])+'</span><b>'+esc(feats[i][0])+'</b><span class="fm-live" aria-hidden="true"></span></div>';
    var body='';
    if(i===0){
      body=mockRows(ar?[['ط','طلب #1042 — صفحة نشاط','مدفوع · مدى','قيد التنفيذ','amber'],['ط','طلب #1041 — باقة اشتراك','قبل ساعة','مكتمل',''],['؟','استفسار جديد — متجر','بانتظار الرد','جديد','violet']]
                      :[['O','Order #1042 — Business page','Paid · mada','In progress','amber'],['O','Order #1041 — Subscription','1h ago','Done',''],['?','New inquiry — Store','Awaiting reply','New','violet']])+
        '<div class="fm-progress" aria-hidden="true"><i style="--w:66%"></i></div><p class="fm-caption">'+(ar?'تنفيذ الطلب: خطوتان من ثلاث':'Fulfilment: step 2 of 3')+'</p>';
    }else if(i===1){
      var slots=ar?['9:00 ص','10:30 ص','12:00 م','1:30 م','3:00 م','4:30 م']:['9:00 AM','10:30 AM','12:00 PM','1:30 PM','3:00 PM','4:30 PM'];
      body='<p class="fm-caption fm-caption--top">'+(ar?'الخميس — اختر موعدًا':'Thursday — pick a time')+'</p><div class="fm-slots" role="group" aria-label="'+(ar?'مواعيد توضيحية':'Illustrative times')+'">'+
        slots.map(function(sl,j){return j===2
          ? '<button type="button" class="fm-slot" disabled>'+esc(sl)+'</button>'
          : '<button type="button" class="fm-slot" data-fm-slot aria-pressed="'+(j===4)+'">'+esc(sl)+'</button>';}).join('')+'</div>'+
        mockRows(ar?[['ح','حجز اليوم 3:00 م','تأكيد تلقائي','مؤكد','']]:[['B','Today 3:00 PM','Auto-confirmed','Confirmed','']]);
    }else if(i===2){
      body='<div class="fm-plan"><span class="mock-row-tx"><b>'+(ar?'باقة النمو':'Growth plan')+'</b><small>'+(ar?'تجدد 1 من كل شهر':'Renews on the 1st')+'</small></span><strong class="fm-price">99 '+(ar?'ر.س':'SAR')+'<small>/'+(ar?'شهر':'mo')+'</small></strong></div>'+
        '<div class="fm-plan fm-plan--row"><span class="mock-row-tx"><b>'+(ar?'التجديد التلقائي':'Auto-renew')+'</b><small>'+(ar?'مهلة دفع 3 أيام':'3-day grace period')+'</small></span>'+
        '<span data-fm-switch>'+simSwitch(true,ar?'التجديد التلقائي':'Auto-renew')+'</span></div>'+
        '<div class="fm-progress" aria-hidden="true"><i style="--w:80%"></i></div><p class="fm-caption">'+(ar?'24 يومًا متبقيًا في الدورة':'24 days left in this cycle')+'</p>';
    }else if(i===3){
      body=mockRows(ar?[['★','تقييم جديد — فرع العليا','★★★★☆ · قبل 10 دقائق','يحتاجك','amber'],['ش','أكثر الشكاوى: وقت الانتظار','18 مرة في 30 يومًا','تحليل','violet']]
                      :[['★','New review — Olaya branch','★★★★☆ · 10 minutes ago','Needs you','amber'],['C','Top complaint: waiting time','18 times in 30 days','Analysis','violet']])+
        '<p class="fm-caption">'+(ar?'مسودة الرد جاهزة — ما تنشر إلا باعتمادك':'Reply draft ready — never published without your approval')+'</p>'+
        '<div class="pf-stamp-row pf-stamp-row--mock"><button type="button" class="pf-stamp-btn" data-pf-stamp>'+(ar?'جرّب: اعتمد الرد':'Try it: approve the reply')+'</button>'+
        '<span class="pf-stamp" data-pf-stamp-mark hidden>'+(ar?'معتمد ✓':'Approved ✓')+'</span></div>';
    }else if(i===4){
      body=mockRows(ar?[['م','كيف تزيد طلباتك؟','نُشر الاثنين','منشور',''],['م','دليل الحجوزات الكامل','يُنشر الجمعة','مجدول','violet'],['م','أخطاء صفحات الأعمال','مسودة','مسودة','amber']]
                      :[['A','Grow your orders','Published Monday','Live',''],['A','The complete booking guide','Publishes Friday','Scheduled','violet'],['A','Business page mistakes','Draft','Draft','amber']])+
        '<p class="fm-caption">'+(ar?'عربي وإنجليزي · مهيأ لمحركات البحث':'Arabic + English · SEO ready')+'</p>';
    }else if(i===5){
      var days=ar?['سبت','أحد','اثنين','ثلاثاء','أربعاء','خميس','جمعة']:['Sat','Sun','Mon','Tue','Wed','Thu','Fri'];
      var filled=[1,0,1,1,0,1,0];
      body='<div class="fm-week" role="group" aria-label="'+(ar?'تقويم محتوى توضيحي':'Illustrative content calendar')+'">'+
        days.map(function(d,j){return '<button type="button" class="fm-day'+(filled[j]?' is-on':'')+'" data-fm-day aria-pressed="'+!!filled[j]+'" aria-label="'+esc(d)+'"><small>'+esc(d)+'</small><i aria-hidden="true"></i></button>';}).join('')+'</div>'+
        '<p class="fm-caption" data-fm-week-count>'+(ar?'4 منشورات مجدولة هذا الأسبوع':'4 posts scheduled this week')+'</p>';
    }else if(i===6){
      body='<div class="fm-avatars" aria-hidden="true">'+['س','ن','ع','م','+'].map(function(x){return '<span>'+x+'</span>';}).join('')+
        '<b>'+(ar?'248 عميلًا محفوظًا':'248 saved customers')+'</b></div>'+
        mockRows(ar?[['س','سارة العتيبي','3 طلبات · آخرها اليوم','عميلة',''],['ن','نورة القحطاني','حجز قادم الخميس','محتملة','violet']]
                    :[['S','Sara Alotaibi','3 orders · latest today','Customer',''],['N','Noura Alqahtani','Booking on Thursday','Lead','violet']]);
    }else if(i===7){
      body='<div class="fm-kpis"><div><small>'+(ar?'زيارات':'Visits')+'</small><strong data-sim-count="12480">0</strong></div>'+
        '<div><small>'+(ar?'طلبات':'Orders')+'</small><strong data-sim-count="326">0</strong></div>'+
        '<div><small>'+(ar?'التحويل':'Conversion')+'</small><strong>2.6%</strong></div></div>'+
        '<div class="sim-chart fm-chart" aria-hidden="true">'+[38,52,44,66,58,80,72,94].map(function(h,j){return '<span class="sim-bar'+(j===7?' is-peak':'')+'"><i style="--h:'+h+'%"></i></span>';}).join('')+'</div>';
    }else if(i===8){
      body='<div class="fm-link" dir="ltr"><span>orbit.nx.sa/r/sara</span><span class="mock-pill">'+(ar?'رابط تتبع':'Tracked')+'</span></div>'+
        mockRows(ar?[['ر','عمولات هذا الشهر','عند الدفع المؤكد فقط','1,240 ر.س','']]:[['C','Commission this month','On collected payment only','SAR 1,240','']])+
        '<div class="fm-progress" aria-hidden="true"><i style="--w:72%"></i></div><p class="fm-caption">'+(ar?'15% عمولة · إسناد 90 يومًا':'15% commission · 90-day attribution')+'</p>';
    }else{
      body='<div class="fm-link" dir="ltr"><span>yourbusiness.sa</span><span class="mock-pill">'+(ar?'متصل':'Connected')+'</span></div>'+
        mockRows(ar?[['✓','تحقق DNS','سجل TXT مؤكد','سليم',''],['✓','شهادة الأمان','تجديد تلقائي','سارية','']]
                    :[['✓','DNS verification','TXT record confirmed','OK',''],['✓','Security certificate','Auto-renews','Valid','']]);
    }
    return '<div class="mock fm" role="group" aria-label="'+esc(feats[i][0])+' — '+esc(note)+'">'+head+
      '<div class="fm-body">'+body+'</div><p class="mock-note">'+esc(note)+'</p></div>';
  }
  var h='<section class="pf-section pf-modules" id="modules" aria-label="'+(ar?'الوحدات':'Modules')+'">'+
    pfHead(ar?'الوحدات':'Modules',ar?'كل اللي تحتاجه، جاهز':'Everything you need, ready',
      ar?'وحدات تشغّلها على حجمك: تبدأ بواحدة وتضيف الباقي متى كبرت، وكلها من لوحة واحدة.':'Modules you switch on at your size: start with one, add the rest as you grow, all from one panel.')+
    '<div class="z-features">'+
    feats.map(function(f,i){
      return '<article class="z-feature"'+(i===3?' id="reputation"':'')+'><div class="z-feature-text"><div class="z-num" aria-hidden="true">'+String(i+1).padStart(2,'0')+'</div><h3><span class="z-feat-ico" aria-hidden="true">'+ico(icons[i])+'</span>'+esc(f[0])+'</h3><p>'+esc(f[1])+'</p><ul>'+f[2].map(function(x){return '<li>'+esc(x)+'</li>';}).join('')+'</ul></div>'+featMock(i)+'</article>';
    }).join('')+'</div>'+
    '<div class="z-pay" aria-label="'+(ar?'وسائل الدفع':'Payment methods')+'"><p>'+(ar?'استقبل مدفوعاتك عبر':'Accept payments via')+'</p>'+
    ['Tap','مدى','Visa','Mastercard','Apple Pay','STC Pay'].map(function(x){return '<span>'+esc(x)+'</span>';}).join('')+'</div></section>';
  return h;
}
/* Narrative bridge between story sections: a connected line with a
   sentence, so sections read as one story instead of floating blocks
   separated by dead space (owner note 2026-12-31). */
function pfBridge(lang,arText,enText){
  return '<div class="pf-bridge" aria-hidden="true"><span class="pf-bridge-line"></span>'+
    '<p>'+esc(lang==='ar'?arText:enText)+'</p><span class="pf-bridge-line"></span></div>';
}
function pfControl(lang){
  var ar=lang==='ar';
  var toggles=ar?[['تأكيد الحجوزات تلقائيًا','الموعد يتأكد لحاله فور الحجز',true],['نشر المحتوى المجدول','مدونة وسوشال بمواعيدها وباعتمادك',true],['الرد التلقائي على تقييمات قوقل','موقف افتراضيًا: الرد باعتمادك أولًا',false]]
    :[['Auto-confirm bookings','Confirmed the moment it is booked',true],['Publish scheduled content','Blog and social on schedule, with your approval',true],['Auto-reply to Google reviews','Off by default: your approval comes first',false]];
  var rows=toggles.map(function(x){return '<div class="pf-row"><span class="pf-row-tx"><b>'+esc(x[0])+'</b><small>'+esc(x[1])+'</small></span><span data-pf-toggle>'+simSwitch(x[2],x[0])+'</span></div>';}).join('');
  var pts=ar?['صلاحيات حسب الدور والفرع: كل شخص يشوف شغله بس','كل خطوة محفوظة باسم صاحبها ووقتها','تغيير واحد يطبق على كل فروعك بخطوة وحدة','كل مفتاح بيدك، تشغّله وتوقفه متى بغيت']
    :['Permissions by role and branch: everyone sees only their work','Every step saved with its owner and time','One change applies to all your branches in a single step','Every switch is yours to turn on or off'];
  return '<section class="pf-section pf-dark pf-control" aria-label="'+(ar?'التحكم':'Control')+'">'+
    pfHead(ar?'التحكم':'Control',ar?'الإدارة تحدد القواعد. والشغل يمشي.':'Management sets the rules. The work runs.',
      ar?'الأتمتة تشتغل، والقرار لك. جرّب المفاتيح بنفسك — هذي محاكاة توضيحية.':'Automation runs, the decision is yours. Try the switches — illustrative simulation.',true)+
    '<div class="pf-split"><ul class="pf-points pf-points--dark">'+pts.map(function(x){return '<li>'+pfCheck()+esc(x)+'</li>';}).join('')+'</ul>'+
    '<div class="pf-sim-card pf-sim-card--dark" role="group" aria-label="'+(ar?'محاكاة مفاتيح التحكم':'Control switches simulation')+'">'+
    '<div class="pf-sim-head"><span class="pf-live"><i aria-hidden="true"></i>'+(ar?'يعمل':'Live')+'</span><span class="pf-sim-tag">'+(ar?'محاكاة توضيحية':'Illustrative simulation')+'</span></div>'+
    '<div class="pf-rows">'+rows+'</div><p class="pf-control-note" data-pf-control-note>'+(ar?'مفعّل: 2 من 3':'On: 2 of 3')+'</p></div></div></section>';
}
function pfRules(lang){
  var ar=lang==='ar';
  var rules=ar?[['الاعتماد قبل النشر','المحتوى وردود التقييمات ما تطلع إلا بعد موافقتك'],['الدفع قبل التنفيذ','الطلب ما يبدأ إلا بعد دفع مؤكد'],['العمولة عند التحصيل','عمولة المسوق تنحسب عند الدفع المؤكد فقط']]
    :[['Approval before publishing','Content and review replies go out only after your OK'],['Payment before fulfilment','Work starts only after confirmed payment'],['Commission on collection','Affiliate commission counts on collected payment only']];
  var cards=rules.map(function(r,i){return '<article class="pf-rule"><span class="pf-rule-num" aria-hidden="true">0'+(i+1)+'</span><h3>'+esc(r[0])+'</h3><p>'+esc(r[1])+'</p></article>';}).join('');
  return '<section class="pf-section pf-rules" aria-label="'+(ar?'قواعد واعتماد':'Rules and approval')+'">'+
    pfHead(ar?'قواعد واضحة':'Clear rules',ar?'يتكلم باسم نشاطك، وما يطلع عن قواعدك':'It speaks for your business, never outside your rules',
      ar?'ثلاث قواعد ثابتة في كل وحدة من وحدات Orbit، للمنشأة ولرائد الأعمال على حد سواء.':'Three fixed rules across every Orbit module, for establishments and entrepreneurs alike.')+
    '<div class="pf-rules-grid">'+cards+'</div>'+
    '<div class="pf-stamp-row"><button type="button" class="pf-stamp-btn" data-pf-stamp>'+(ar?'جرّب: اعتمد مسودة':'Try it: approve a draft')+'</button>'+
    '<span class="pf-stamp" data-pf-stamp-mark hidden>'+(ar?'معتمد ✓':'Approved ✓')+'</span>'+
    '<span class="pf-stamp-note">'+(ar?'محاكاة توضيحية لخطوة الاعتماد':'Illustrative approval step')+'</span></div></section>';
}
function pfSteps(lang){
  var ar=lang==='ar';
  var steps=ar?[['edit','سجّل حسابك','بريدك وكلمة مرورك في دقيقة، بدون مشروع تقني.'],['link','اختر اسمك','رابط صفحتك orbit.nx.sa/اسمك، ودومينك الخاص متى بغيت.'],['palette','صمّم واجهتك','ألوانك وشعارك وأقسامك بنفسك، وفعّل وحداتك.'],['rocket','استقبل وشغّل','طلبات وحجوزات ومدفوعات وتقييمات من أول يوم.']]
    :[['edit','Register','Email and password in a minute, no tech project.'],['link','Pick your name','Your page orbit.nx.sa/you, custom domain anytime.'],['palette','Design your page','Your colours, logo and sections; switch modules on.'],['rocket','Take orders and run','Orders, bookings, payments and reviews from day one.']];
  return '<section class="pf-section pf-steps-sec" aria-label="'+(ar?'خطوات البداية':'Getting started')+'">'+
    pfHead(ar?'التشغيل':'Getting started',ar?'نشاطك يشتغل في نفس اليوم':'Your business runs the same day',
      ar?'أربع خطوات، بدون ملفات إكسل وبدون انتظار مبرمج.':'Four steps, no spreadsheets and no waiting on a developer.')+
    '<div class="z-steps">'+steps.map(function(st,i){
      return '<article class="z-step"><div class="pf-step-num" aria-hidden="true">'+(i+1)+'</div><div class="z-ico" aria-hidden="true">'+ico(st[0])+'</div><h3>'+esc(st[1])+'</h3><p>'+esc(st[2])+'</p></article>';
    }).join('')+'</div></section>';
}
function pfCalc(lang){
  var ar=lang==='ar';
  return '<section class="pf-section pf-calc" aria-label="'+(ar?'حاسبة تقديرية':'Estimate calculator')+'">'+
    pfHead(ar?'الأسعار':'Pricing',ar?'احسبها على حجمك قبل ما تسجل':'Size it to your business before you register',
      ar?'حاسبة تقديرية بأرقام عينة توضيحية، ليست عرض سعر. الباقات الفعلية تحتها كما هي معلنة.':'An estimate with illustrative sample numbers, not a quote. Actual published plans follow below.')+
    '<div class="pf-calc-card" data-pf-calc>'+
    '<label class="pf-calc-field"><span>'+(ar?'عدد الفروع أو الصفحات':'Branches or pages')+': <b data-pf-calc-branches-out>1</b></span>'+
    '<input type="range" min="1" max="20" step="1" value="1" data-pf-calc-branches></label>'+
    '<label class="pf-calc-field"><span>'+(ar?'طلبات وحجوزات بالشهر تقريبًا':'Orders & bookings per month')+': <b data-pf-calc-orders-out>50</b></span>'+
    '<input type="range" min="0" max="1000" step="10" value="50" data-pf-calc-orders></label>'+
    '<div class="pf-calc-result"><small>'+(ar?'تقدير عينة شهري':'Sample monthly estimate')+'</small>'+
    '<strong><span data-pf-calc-total>99</span> '+(ar?'ر.س':'SAR')+'</strong>'+
    '<span data-pf-calc-note>'+(ar?'أرقام عينة توضيحية فقط':'Illustrative sample numbers only')+'</span></div>'+
    '<a class="btn btn--gold" href="#saas-plans">'+(ar?'شوف الباقات المعلنة':'See published plans')+'</a>'+
    '</div></section>';
}
/* Platform plans: published demo-labelled plans, loaded live. The section
   is removed gracefully when no plan is published. */
function pfPlans(lang){
  var t=STR[lang];
  return '<section class="pf-section pf-plans-sec" id="saas-plans" aria-labelledby="saas-plans-title">'+
    pfHead(t.saasEyebrow,t.saasTitle,t.saasLead)+
    '<div data-saas-plans-region><div class="skeleton-grid"><div class="skeleton"></div>'+
    '<div class="skeleton"></div><div class="skeleton"></div></div></div></section>';
}
function loadSaasPlans(main,token,route){
  var t=STR[route.lang];
  var region=$('[data-saas-plans-region]',main);
  if(!region)return;
  var drop=function(){
    var sec=document.getElementById('saas-plans');
    if(sec&&sec.parentNode)sec.parentNode.removeChild(sec);
  };
  api('/api/saas/plans-public').then(function(data){
    if(token!==renderToken)return;
    var items=(data&&(data.items||data.plans))||(Array.isArray(data)?data:[]);
    items=items.filter(function(p){return p&&p.status!=='draft'&&p.status!=='archived';});
    if(!items.length){drop();return;}
    region.innerHTML='<div class="cards-grid pf-plans-grid">'+
      items.map(function(p){return saasPlanCard(p,route,data&&data.modules);}).join('')+'</div>'+
      '<p class="saas-login-note"><a href="/app#/login">'+esc(t.saasLogin)+'</a></p>';
  }).catch(function(){if(token===renderToken)drop();});
}
/* Management FAQ. Mirrored in the server JSON-LD (PLATFORM_FAQ in
   backend/src/modules/orbit/public.js) so schema matches the visible
   page; an admin-edited store FAQ overrides both sides together. */
function pfFaqItems(lang){
  var ar=lang==='ar';
  var store=storeCfg();
  var edited=((store.seo&&store.seo.faq)||[])
    .map(function(f){return ar?[f.q_ar,f.a_ar]:[f.q_en,f.a_en];})
    .filter(function(qa){return qa[0]&&qa[1];});
  if(edited.length)return edited;
  return ar?[
    ['أنا رائد أعمال أبدأ أول نشاطي، هل Orbit يناسبني؟','نعم. تبدأ مجانًا بصفحتك وطلباتك من أول يوم، وتفعّل الوحدات على حجمك: حجوزات واشتراكات ومحتوى وسمعة قوقل، بدون برمجة ولا فريق تقني.'],
    ['عندي منشأة بفروع، كيف تُدار من مكان واحد؟','كل فروعك في لوحة واحدة: طلبات وحجوزات وتقييمات قوقل لكل فرع، وصلاحيات حسب الدور والفرع، وتغيير واحد يطبق على الكل بخطوة وحدة.'],
    ['هل يطلع شيء باسم نشاطي بدون موافقتي؟','لا. المحتوى وردود تقييمات قوقل ما تنشر إلا بعد اعتمادك، والرد التلقائي موقف افتراضيًا ولا يشتغل إلا بقاعدة أنت تحددها.'],
    ['كيف تشتغل وحدة سمعة قوقل؟','تربط ملف نشاطك في قوقل مرة واحدة، فتصلك التقييمات في لوحتك مع مسودة رد جاهزة لاعتمادك، وتحليل شكاوى يوريك وش تصلّح، ومنشورات قوقل وملف النشاط من مكان واحد.'],
    ['كم السعر؟ وهل الأسعار المعروضة نهائية؟','الباقات معلنة في قسم الباقات كما هي، والأسعار التجريبية موسومة بوضوح حتى الإطلاق الرسمي. الحاسبة التقديرية أرقام عينة توضيحية وليست عرض سعر.'],
    ['هل أقدر أستخدم دوميني الخاص؟','نعم. صفحتك تبدأ على orbit.nx.sa/اسمك، وتربط دومينك الخاص متى بغيت مع تحقق آمن وشهادة تلقائية.'],
    ['كيف أبدأ؟','سجّل حسابك، اختر اسمك، صمّم واجهتك وفعّل وحداتك — وتستقبل أول طلب أو حجز في نفس اليوم.']]
  :[
    ['I am an entrepreneur starting my first business. Is Orbit for me?','Yes. Start free with your page and orders from day one, and switch modules on at your size: bookings, subscriptions, content and Google reputation, with no code and no tech team.'],
    ['I run an establishment with branches. How is it managed from one place?','All your branches in one panel: orders, bookings and Google reviews per branch, permissions by role and branch, and one change applied to all in a single step.'],
    ['Does anything go out in my business name without my approval?','No. Content and Google review replies publish only after your approval; auto-reply is off by default and runs only under a rule you set.'],
    ['How does the Google reputation module work?','Connect your Google Business Profile once and reviews land in your panel with a reply draft ready for your approval, complaint analysis showing what to fix, plus Google posts and profile management in one place.'],
    ['What does it cost? Are the shown prices final?','Plans are published in the plans section as they are, with demo prices clearly labelled until the official launch. The estimate calculator uses illustrative sample numbers and is not a quote.'],
    ['Can I use my own domain?','Yes. Your page starts at orbit.nx.sa/you, and you can connect your own domain anytime with secure verification and an automatic certificate.'],
    ['How do I start?','Register, pick your name, design your page and switch your modules on — and take your first order or booking the same day.']];
}
function pfFaq(lang){
  var ar=lang==='ar';
  return '<section class="pf-section pf-faq" id="faq" aria-label="'+(ar?'الأسئلة الشائعة':'FAQ')+'">'+
    pfHead(ar?'أسئلة الإدارة':'Management questions',ar?'أسئلة المنشآت ورواد الأعمال':'Questions from establishments and entrepreneurs','')+
    '<div class="faq-list">'+pfFaqItems(lang).map(function(qa){
      return '<details class="faq-item"><summary>'+esc(qa[0])+'</summary>'+
        '<div class="faq-body"><p>'+esc(qa[1])+'</p></div></details>';
    }).join('')+'</div></section>';
}
function pfPaths(lang){
  var ar=lang==='ar';
  var paths=ar?[['رائد أعمال تبدأ','ابدأ مجانًا بصفحتك وطلباتك من أول يوم، وكبّر وحداتك مع نموك.','/app#/register','ابدأ مجانًا'],
    ['منشأة قائمة أو فروع','قارن الباقات المعلنة واختر اللي يناسب حجمك وفروعك.','#saas-plans','شوف الباقات'],
    ['حجم كبير أو احتياج خاص','كلمنا ونرتبها معك على مقاسك قبل أي التزام.','/inquiry','استفسار سريع']]
    :[['Starting entrepreneur','Start free with your page and orders from day one, and grow your modules as you grow.','/app#/register','Start free'],
    ['Established business or branches','Compare the published plans and pick your size and branches.','#saas-plans','See plans'],
    ['Large or special needs','Talk to us and we will size it with you before any commitment.','/en/inquiry','Quick inquiry']];
  return '<section class="pf-section pf-dark pf-paths" aria-label="'+(ar?'ابدأ على حجمك':'Start at your size')+'">'+
    pfHead(ar?'البداية':'Getting started',ar?'اختر طريقك على حجمك':'Pick your path by size',
      ar?'من أول عميل إلى فروع متعددة، نفس اللوحة ونفس القواعد.':'From first customer to many branches, the same panel and the same rules.',true)+
    '<div class="pf-paths-grid">'+paths.map(function(x){
      return '<article class="pf-path"><h3>'+esc(x[0])+'</h3><p>'+esc(x[1])+'</p><a class="btn btn--gold" href="'+esc(x[2])+'"'+(x[2].indexOf('/inquiry')>-1?' data-nav':'')+'>'+esc(x[3])+'</a></article>';
    }).join('')+'</div></section>';
}
/* Sector solution pages reuse the platform story below their hero. */
function zidSections(lang,sectorKey){
  return pfModules(lang)+pfControl(lang)+pfRules(lang)+pfSteps(lang)+pfCalc(lang)+pfFaq(lang);
}

/* Sector solution pages (/solutions/{sector}) — same Zid-style template,
   sector-specific hero/benefits/features/copy. Tenant pages by activity
   use the same presentation language on their own page. */
var SECTORS={
 services:{icon:'briefcase',ar:{name:'الخدمات',title:'خدماتك تنباع وانت مرتاح',lead:'صفحة تعرض خدماتك بأسعار واضحة، وطلبات وحجوزات استشارات تصلك منظمة وتدفع لك مباشرة.'},
   en:{name:'Services',title:'Sell your services with ease',lead:'A page that shows your services with clear prices, organised orders and consultation bookings paid straight to you.'}},
 stores:{icon:'bag',ar:{name:'المتاجر',title:'متجرك يبيع طول اليوم',lead:'منتجاتك ومخزونك وطلباتك وشحنك ومدفوعاتك في لوحة وحدة، وعميلك يطلب ويدفع بلمسة زر.'},
   en:{name:'Stores',title:'Your store sells all day',lead:'Products, stock, orders, shipping and payments in one panel; customers order and pay in one tap.'}},
 clinics:{icon:'heart',ar:{name:'العيادات والحجوزات',title:'مواعيدك منظمة بدون تعارض',lead:'مرضاك وعملاؤك يحجزون بأنفسهم، والتأكيد يوصلهم لحاله، وجدولك واضح قدامك.'},
   en:{name:'Clinics & bookings',title:'Appointments with no clashes',lead:'Patients and clients book themselves, confirmation is automatic, and your schedule stays clear.'}},
 subscriptions:{icon:'refresh',ar:{name:'الاشتراكات',title:'دخل يتجدد كل شهر',lead:'باقات اشتراك بسعر واضح وتجديد ومتابعة دفع، وعميلك يدير اشتراكه بنفسه.'},
   en:{name:'Subscriptions',title:'Income that renews monthly',lead:'Clear subscription plans with renewal and payment tracking; clients manage their own plan.'}}
};
function viewSector(route,main,token){
  var t=STR[route.lang],lang=route.lang,ar=lang==='ar';
  if (tenantPage()) { viewNotFound(route, main); return; } /* platform-only pages */
  var sec=SECTORS[route.slug];
  if(!sec){main.innerHTML='<div class="container"><div class="state-card"><h1>'+esc(t.notFoundTitle||'404')+'</h1><p><a class="btn btn--gold" href="'+homePath(lang)+'" data-nav>'+esc(t.navHome||'Home')+'</a></p></div></div>';return;}
  var c=sec[lang];
  document.title='NX Orbit — '+c.name;
  main.innerHTML='<div class="container">'+
   '<section class="hero pf-hero"><div><span class="eyebrow pf-hero-badge">'+ico(sec.icon)+' '+(ar?'حلول ':'Solutions: ')+esc(c.name)+'</span>'+
   '<h1>'+esc(c.title)+'</h1><p class="lead">'+esc(c.lead)+'</p>'+
   '<div class="hero-actions"><a class="btn btn--gold" href="/app#/register">'+(ar?'ابدأ مجانًا':'Start free')+'</a>'+
   '<a class="pf-text-link pf-hero-plans" href="'+homePath(lang)+'#saas-plans">'+(ar?'أو قارن الباقات أولًا':'or compare plans first')+'</a></div></div>'+
   heroVisual(t,lang)+'</section>'+
   zidSections(lang,route.slug)+
   '<section class="cta-band"><div><h2>'+(ar?'جاهز تبدأ؟':'Ready to start?')+'</h2><p>'+(ar?'سجّل، اختر اسمك، واستقبل أول طلب اليوم.':'Register, pick your name, and take your first order today.')+'</p></div>'+
   '<a class="btn btn--teal" href="/app#/register">'+(ar?'ابدأ مجانًا':'Start free')+'</a></section>'+
  '</div>';
}


/* ---- radical tenant AI design v2 (data, rendered instantly) ----
   Spec additions, all optional/defensive: tokens.font, background,
   hero_media, header, motion, pages{key:{enabled,html,css,scope_class}}.
   Platform pages never carry .tenant-designed, so none of this can
   restyle the platform landing. */
var tdHeaderCfg = null, tdMotionCfg = null, tdHeroMediaCfg = null;
var TD_FONT_STACKS = {
  tajawal: '"Tajawal","Segoe UI",Tahoma,"Noto Sans Arabic",Arial,sans-serif',
  system: 'system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Arabic",Arial,sans-serif',
  serif: '"Amiri","Noto Naskh Arabic",Georgia,"Times New Roman",serif',
  rounded: '"Baloo Bhaijaan 2","Tajawal","Segoe UI",Tahoma,Arial,sans-serif'
};
function tdPick(v, allowed, def) { return allowed.indexOf(v) !== -1 ? v : def; }
function tdNum(v, def, min, max) {
  var n = Number(v); if (!isFinite(n)) n = def;
  return Math.min(max, Math.max(min, n));
}
function tdOpacity(v, def) {
  if (v == null || v === '') return def;
  var n = Number(v); if (!isFinite(n)) return def;
  if (n > 1) n = n / 100; /* accept 0..1 or 0..100 */
  return Math.min(1, Math.max(0, n));
}
function tdColor(v, def) {
  if (typeof v !== 'string') return def || null;
  v = v.trim();
  if (/^#[0-9a-f]{3,8}$/i.test(v)) return v;
  if (/^(rgb|rgba|hsl|hsla)\([\d\s.,%\/]+\)$/i.test(v)) return v;
  return def || null;
}
function tdReducedMotion() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
  catch (e) { return false; }
}
function tenantDesign() {
  var tn = tenantCfg();
  var d = tn && tn.design;
  if (!d || typeof d !== 'object') return null;
  return (d.tokens || d.pages || d.background || d.header || d.motion ||
    d.hero_media || d.sections || d.layout || d.hero) ? d : null;
}
function tdBgLayers(body, bg, tk) {
  var layer = $('[data-td-bg-layer]', body);
  var overlay = $('[data-td-bg-overlay]', body);
  var type = bg ? tdPick(bg.type, ['color', 'gradient', 'image'], 'color') : 'color';
  var img = type === 'image' ? safeUrl(bg.image_url) : null;
  if (type === 'image' && !img) type = 'color';
  body.setAttribute('data-td-bg-type', type);
  if (type === 'color') {
    if (layer) layer.remove();
    if (overlay) overlay.remove();
    body.classList.remove('td-has-bg');
    var c = bg && tdColor(bg.color);
    if (c) body.style.setProperty('--td-bg', c);
    return;
  }
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'td-bg-layer'; layer.setAttribute('data-td-bg-layer', '');
    layer.setAttribute('aria-hidden', 'true');
    body.insertBefore(layer, body.firstChild);
  }
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'td-bg-overlay'; overlay.setAttribute('data-td-bg-overlay', '');
    overlay.setAttribute('aria-hidden', 'true');
    body.insertBefore(overlay, layer.nextSibling);
  }
  body.classList.add('td-has-bg');
  var fixed = !!bg && bg.fixed === true;
  layer.classList.toggle('td-bg-fixed', fixed);
  overlay.classList.toggle('td-bg-fixed', fixed);
  var pos = typeof bg.position === 'string' && /^[\w\s%\-]+$/.test(bg.position)
    ? bg.position : 'center';
  layer.style.backgroundPosition = pos;
  if (type === 'gradient') {
    var from = tdColor(bg.gradient_from, tk.accent || '#0e6b5c');
    var to = tdColor(bg.gradient_to, tk.bg || '#faf6ee');
    var angle = tdNum(bg.gradient_angle, 135, 0, 360);
    layer.style.backgroundImage = 'linear-gradient(' + angle + 'deg,' + from + ',' + to + ')';
  } else {
    layer.style.backgroundImage = 'url("' + img.replace(/"/g, '%22') + '")';
  }
  var blur = tdNum(bg.blur, 0, 0, 40);
  layer.style.filter = blur ? 'blur(' + blur + 'px)' : '';
  layer.style.transform = blur ? 'scale(1.06)' : '';
  overlay.style.background = tdColor(bg.overlay_color, tk.bg || '#faf6ee');
  overlay.style.opacity = String(tdOpacity(bg.overlay_opacity, type === 'image' ? 0.55 : 0));
}
function tdMotionDefaults(preset) {
  return {
    none:     { entrance: 'none', reveal: 'none', marquee: false, counters: false, hover: 'none', parallax: false },
    subtle:   { entrance: 'rise', reveal: 'rise', marquee: true,  counters: true,  hover: 'lift', parallax: false },
    lively:   { entrance: 'rise', reveal: 'rise', marquee: true,  counters: true,  hover: 'lift', parallax: true },
    cinematic:{ entrance: 'zoom', reveal: 'zoom', marquee: true,  counters: true,  hover: 'glow', parallax: true },
    playful:  { entrance: 'pop',  reveal: 'pop',  marquee: true,  counters: true,  hover: 'zoom', parallax: false }
  }[preset];
}
function applyTenantDesign() {
  var d = tenantDesign();
  var body = document.body;
  if (!d) {
    body.classList.remove('tenant-designed', 'td-has-bg');
    tdHeaderCfg = tdMotionCfg = tdHeroMediaCfg = null;
    var l = $('[data-td-bg-layer]', body); if (l) l.remove();
    var o = $('[data-td-bg-overlay]', body); if (o) o.remove();
    return;
  }
  var tk = d.tokens || {}, lay = d.layout || {};
  var hd = (d.header && typeof d.header === 'object') ? d.header : {};
  var mo = (d.motion && typeof d.motion === 'object') ? d.motion : {};
  tdHeaderCfg = hd;
  tdHeroMediaCfg = (d.hero_media && typeof d.hero_media === 'object') ? d.hero_media : null;
  body.classList.add('tenant-designed');
  body.setAttribute('data-td-hero', lay.hero || 'split');
  var navbar = hd.variant || lay.navbar || 'classic';
  body.setAttribute('data-td-navbar', navbar);
  body.setAttribute('data-td-footer', lay.footer || 'classic');
  body.setAttribute('data-td-density', tk.density || 'comfortable');
  body.setAttribute('data-td-shadow', tk.shadow || 'soft');
  body.setAttribute('data-td-mode', tk.mode || 'light');
  /* font stack */
  var fontKey = tdPick(tk.font, Object.keys(TD_FONT_STACKS), 'tajawal');
  body.setAttribute('data-td-font', fontKey);
  var stack = TD_FONT_STACKS[fontKey];
  document.documentElement.style.setProperty('--font', stack);
  document.documentElement.style.setProperty('--font-display', stack);
  /* header system: harmonised button defaults per navbar variant,
     explicit header fields always win. */
  var btnDefaults = { classic: 'solid', floating: 'pill', minimal: 'minimal',
    centered: 'soft', 'dark-bar': 'solid', glass: 'soft', transparent: 'outline' };
  var btnStyle = tdPick(hd.button_style,
    ['solid', 'outline', 'soft', 'pill', 'minimal'], btnDefaults[navbar] || 'solid');
  var btnSize = tdPick(hd.button_size, ['sm', 'md', 'lg'],
    navbar === 'minimal' ? 'sm' : 'md');
  var btnRadius = hd.button_radius != null
    ? tdNum(hd.button_radius, 999, 0, 999)
    : (btnStyle === 'pill' ? 999 : btnStyle === 'minimal' ? 6
      : Math.round((Number(tk.radius) || 18) * 0.75));
  var navAlign = { left: 'start', right: 'end' }[hd.nav_align] || hd.nav_align;
  body.setAttribute('data-td-btn-style', btnStyle);
  body.setAttribute('data-td-btn-size', btnSize);
  body.setAttribute('data-td-nav-align', tdPick(navAlign, ['start', 'center', 'end'], 'start'));
  body.setAttribute('data-td-mobile-menu',
    tdPick(hd.mobile_menu, ['panel', 'fullscreen', 'dropdown'], 'panel'));
  body.setAttribute('data-td-header-sticky', hd.sticky === false ? 'false' : 'true');
  body.setAttribute('data-td-header-transparent', hd.transparent ? 'true' : 'false');
  body.setAttribute('data-td-header-glass',
    (hd.glass || navbar === 'glass') ? 'true' : 'false');
  /* motion system */
  var preset = tdPick(mo.preset || tk.motion,
    ['none', 'subtle', 'lively', 'cinematic', 'playful'], 'subtle');
  var md = tdMotionDefaults(preset);
  var styleVal = function (v, def) {
    if (v === false || v === 'none') return 'none';
    if (v === true) return def === 'none' ? 'rise' : def;
    return tdPick(v, ['none', 'fade', 'rise', 'zoom', 'slide', 'pop', 'stagger'], def);
  };
  var boolVal = function (v, def) { return v == null ? def : !!v; };
  tdMotionCfg = {
    preset: preset,
    entrance: styleVal(mo.hero_entrance, md.entrance),
    reveal: styleVal(mo.reveal, md.reveal),
    marquee: boolVal(mo.marquee, md.marquee),
    counters: boolVal(mo.counters, md.counters),
    parallax: boolVal(mo.parallax, md.parallax),
    hover: mo.hover === false ? 'none'
      : tdPick(mo.hover, ['none', 'lift', 'glow', 'zoom', 'tilt'], md.hover),
    speed: tdNum(mo.speed, preset === 'cinematic' ? 0.8 : 1, 0.25, 3)
  };
  if (preset === 'none') {
    tdMotionCfg.entrance = tdMotionCfg.reveal = tdMotionCfg.hover = 'none';
    tdMotionCfg.marquee = tdMotionCfg.counters = tdMotionCfg.parallax = false;
  }
  body.setAttribute('data-td-motion', preset);
  body.setAttribute('data-td-entrance', tdMotionCfg.entrance);
  body.setAttribute('data-td-reveal', tdMotionCfg.reveal);
  body.setAttribute('data-td-hover', tdMotionCfg.hover);
  body.setAttribute('data-td-marquee', tdMotionCfg.marquee ? 'on' : 'off');
  body.setAttribute('data-td-reduced', tdReducedMotion() ? 'true' : 'false');
  var sizes = { sm: ['8px', '14px', '14px', '40px'], md: ['10px', '20px', '16px', '44px'],
    lg: ['14px', '28px', '18px', '52px'] }[btnSize];
  var vars = { '--td-bg': tdColor(tk.bg), '--td-surface': tdColor(tk.surface),
    '--td-ink': tdColor(tk.ink), '--td-muted': tdColor(tk.muted),
    '--td-accent': tdColor(tk.accent), '--td-accent2': tdColor(tk.accent2),
    '--td-line': tdColor(tk.line), '--td-on-accent': tdColor(tk.onAccent, '#fff'),
    '--td-radius': (Number(tk.radius) || 18) + 'px',
    '--td-scale': tk.typeScale || 1, '--td-heading': tk.headingWeight || 900,
    '--td-body': tk.bodyWeight || 400, '--td-font': stack,
    '--td-logo-size': tdNum(hd.logo_size, 40, 24, 96) + 'px',
    '--td-btn-radius': btnRadius + 'px',
    '--td-btn-pad-y': sizes[0], '--td-btn-pad-x': sizes[1],
    '--td-btn-font': sizes[2], '--td-btn-min-h': sizes[3],
    '--td-motion-speed': tdMotionCfg.speed,
    '--td-dur': (0.7 / tdMotionCfg.speed).toFixed(3) + 's',
    '--td-marquee-dur': (28 / tdMotionCfg.speed).toFixed(1) + 's' };
  Object.keys(vars).forEach(function (k) {
    if (vars[k] != null) body.style.setProperty(k, String(vars[k]));
  });
  tdBgLayers(body, (d.background && typeof d.background === 'object') ? d.background : null, tk);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta && tk.bg) meta.setAttribute('content', tk.bg);
  if (d.preview && !$('[data-design-preview]')) {
    var banner = document.createElement('div');
    banner.className = 'td-preview-banner';
    banner.setAttribute('data-design-preview', '');
    banner.textContent = 'معاينة تصميم غير منشور — هذا الشكل يظهر لك فقط حتى تنشره من لوحتك';
    document.body.insertBefore(banner, document.body.firstChild);
  }
}
function designField(obj, base, lang) {
  return (lang === 'en' ? (obj[base + '_en'] || obj[base + '_ar']) : obj[base + '_ar']) || '';
}
function designSectionHtml(sec, lang) {
  if (!sec || sec.visible === false) return '';
  var ar = lang === 'ar';
  if (sec.type === 'custom') {
    /* html/css were sanitized + CSS-scoped server-side before storage. */
    return '<section class="td-section td-custom ' + esc(sec.scope_class || '') + '" id="' + esc(sec.id) + '">' +
      (sec.css ? '<style>' + sec.css + '</style>' : '') + (sec.html || '') + '</section>';
  }
  var title = designField(sec, 'title', lang);
  var body = designField(sec, 'body', lang);
  var eyebrow = designField(sec, 'eyebrow', lang);
  var items = (sec.items || []).map(function (it) {
    var itTitle = designField(it, 'title', lang);
    var itBody = designField(it, 'body', lang);
    var label = designField(it, 'label', lang);
    return '<article class="td-item">' +
      (it.image_url ? '<img src="' + esc(it.image_url) + '" alt="' + esc(itTitle) + '" loading="lazy">' : '') +
      (it.value ? '<div class="td-stat">' + esc(it.value) + '</div>' : '') +
      (itTitle ? '<h3>' + esc(itTitle) + '</h3>' : '') +
      (label ? '<p>' + esc(label) + '</p>' : '') +
      (itBody ? '<p>' + esc(itBody) + '</p>' : '') +
      (it.href ? '<p><a href="' + esc(it.href) + '">' + esc(ar ? 'المزيد' : 'More') + '</a></p>' : '') +
      '</article>';
  }).join('');
  var cls = 'td-section td-section--' + esc(sec.variant || 'cards') +
    (sec.type === 'cta' ? ' td-cta' : '') + (sec.type === 'gallery' ? ' td-gallery' : '');
  return '<section class="' + cls + '" id="' + esc(sec.id) + '">' +
    '<div class="section-head">' +
    (eyebrow ? '<span class="eyebrow">' + esc(eyebrow) + '</span>' : '') +
    (title ? '<h2>' + esc(title) + '</h2>' : '') +
    (body ? '<p class="lead">' + esc(body) + '</p>' : '') + '</div>' +
    (sec.image_url ? '<img class="hero-img" src="' + esc(sec.image_url) + '" alt="' + esc(title) + '" loading="lazy">' : '') +
    (items ? '<div class="td-grid">' + items + '</div>' : '') +
    (sec.type === 'cta' ? '<p><a class="btn btn--gold" href="' + prefix(lang) + '/inquiry" data-nav>' +
      esc(ar ? 'ابدأ الآن' : 'Start now') + '</a></p>' : '') +
    '</section>';
}

/* ---- full custom pages + motion/hero enhancement (design v2) ---- */
var TD_PAGE_KEYS = { home: 'home', service: 'services', checkout: 'services',
  subscriptions: 'services', subscribe: 'services', products: 'products',
  booking: 'bookings', 'booking-service': 'bookings', blog: 'blog',
  'blog-article': 'blog', inquiry: 'inquiry', login: 'login',
  register: 'login', account: 'login' };
function customPageFor(route) {
  if (!tenantPage()) return null;
  var d = tenantDesign();
  var key = TD_PAGE_KEYS[route.page];
  if (!d || !key || !d.pages || typeof d.pages !== 'object') return null;
  var pg = d.pages[key];
  if (!pg || pg.enabled !== true || typeof pg.html !== 'string' || !pg.html.trim()) return null;
  return { key: key, page: pg };
}
function tdNavHtml(route) {
  var t = STR[route.lang], pfx = prefix(route.lang);
  var links = [[homePath(route.lang), t.navHome]];
  if (moduleOn('services')) links.push([homePath(route.lang) + '#services', t.navServices]);
  if (moduleOn('products')) links.push([pfx + '/products', t.navProducts]);
  if (moduleOn('subscriptions')) links.push([pfx + '/subscriptions', t.navSubscriptions]);
  if (moduleOn('bookings')) links.push([pfx + '/booking', t.navBooking]);
  if (moduleOn('blog')) links.push([pfx + '/blog', t.navBlog]);
  links.push([pfx + '/inquiry', t.navInquiry]);
  return '<nav class="td-ph-nav" aria-label="' + esc(t.navLabel) + '">' + links.map(function (l) {
    return '<a href="' + esc(l[0]) + '" data-nav>' + esc(l[1]) + '</a>';
  }).join('') + '</nav>';
}
function tdAccountButtonsHtml(route) {
  var ar = route.lang === 'ar', pfx = prefix(route.lang), hd = tdHeaderCfg || {};
  if (client || (sessionState && sessionState.client)) {
    return '<span class="td-ph-account"><a class="btn btn--dashboard" href="' + pfx +
      '/account" data-nav>' + esc(ar ? 'حسابي' : 'My account') + '</a></span>';
  }
  return '<span class="td-ph-account">' +
    (hd.show_login === false ? '' : '<a class="btn btn--login" href="' + pfx + '/login" data-nav>' +
      esc(ar ? 'دخول العملاء' : 'Customer sign in') + '</a>') +
    (hd.show_register === false ? '' : '<a class="btn btn--register" href="' + pfx + '/register" data-nav>' +
      esc(ar ? 'حساب عميل جديد' : 'New customer account') + '</a>') + '</span>';
}
function blogCard(a, route) {
  var t = STR[route.lang], lang = route.lang;
  var title = (lang === 'en' && a.title_en) || a.title;
  var excerpt = (lang === 'en' && a.excerpt_en) || a.excerpt_ar || '';
  return '<article class="card">' +
    (a.cover_url ? '<img src="' + esc(a.cover_url) + '" alt="" loading="lazy" style="width:100%;border-radius:12px;margin-bottom:12px">' : '') +
    '<h3><a href="' + prefix(lang) + '/blog/' + encodeURIComponent(a.slug) + '" data-nav>' +
    esc(title) + '</a></h3>' +
    (a.category ? '<p class="muted">' + esc(a.category) + '</p>' : '') +
    '<p>' + esc(excerpt) + '</p>' +
    '<a class="btn btn--ghost" href="' + prefix(lang) + '/blog/' +
    encodeURIComponent(a.slug) + '" data-nav>' + esc(t.details) + '</a></article>';
}
function viewCustomPage(route, main, token, custom) {
  var t = STR[route.lang], lang = route.lang, pg = custom.page;
  var d = tenantDesign() || {};
  var dHero = d.hero || {};
  var st = tenantSettings();
  document.title = config.site_name || t.titleHome;
  var logoUrl = safeUrl((tenantCfg() && tenantCfg().branding && tenantCfg().branding.logo_url) || '');
  var region = function (name) {
    return '<div class="td-region" data-td-region="' + name + '">' +
      '<div class="skeleton-grid"><div class="skeleton"></div><div class="skeleton"></div>' +
      '<div class="skeleton"></div></div></div>';
  };
  var values = {
    services: region('services'), products: region('products'), plans: region('plans'),
    booking_form: region('booking'), blog_posts: region('blog'),
    inquiry_form: '<div class="panel td-ph-inquiry">' + inquiryFormHtml(route, {}) + '</div>',
    tenant_name: esc(config.site_name || ''), tagline: esc(tenantTagline(lang) || ''),
    hero_title: esc(designField(dHero, 'title', lang) || config.site_name || ''),
    contact_email: esc(st.contact_email || config.contact_email || ''),
    contact_phone: esc(st.contact_phone || ''),
    logo: logoUrl
      ? '<img class="td-ph-logo" src="' + esc(logoUrl) + '" alt="' + esc(config.site_name || '') + '">'
      : '<span class="td-ph-logo-text">' + esc(config.site_name || '') + '</span>',
    nav: tdNavHtml(route), account_buttons: tdAccountButtonsHtml(route)
  };
  /* html/css were sanitized + CSS-scoped server-side before storage. */
  var html = String(pg.html).replace(/\{\{\s*([a-z_]+)\s*\}\}/g, function (m, name) {
    return values[name] != null ? values[name] : '';
  });
  var scope = String(pg.scope_class || '').split(/\s+/)
    .filter(function (c) { return /^[a-zA-Z][\w-]*$/.test(c); }).join(' ');
  main.innerHTML = '<div class="td-custom-page ' + esc(scope) + '" data-td-page="' +
    esc(custom.key) + '">' + (pg.css ? '<style>' + pg.css + '</style>' : '') + html + '</div>';
  /* Internal links in custom html navigate in-app like data-nav links. */
  $all('a[href^="/"]', main).forEach(function (a) {
    var href = a.getAttribute('href') || '';
    if (!a.hasAttribute('data-nav') && href.indexOf('/app') !== 0 &&
        href.indexOf('/admin') !== 0 && href.indexOf('/api') !== 0) {
      a.setAttribute('data-nav', '');
    }
  });
  $all('[data-inquiry-form]', main).forEach(function (form) { bindInquiryForm(form, route); });
  var catalogPromise = null;
  var catalog = function () {
    if (!catalogPromise) catalogPromise = api('/api/orbit/catalog');
    return catalogPromise;
  };
  var grid = function (items, card) {
    return '<div class="cards-grid td-region-grid">' + items.map(card).join('') + '</div>';
  };
  $all('[data-td-region]', main).forEach(function (el) {
    var kind = el.getAttribute('data-td-region');
    if (kind === 'services') {
      loadInto(el, token, catalog, function (items) {
        var list = featuredFirst(items.filter(function (i) { return i.kind !== 'physical'; }));
        return list.length ? grid(list, function (i) { return serviceCard(i, route); })
          : emptyStateHtml(t, route, t.emptyBody);
      }, t, route, t.emptyBody);
    } else if (kind === 'products') {
      loadInto(el, token, catalog, function (items) {
        var list = featuredFirst(items.filter(function (i) { return i.kind === 'physical'; }));
        return list.length ? grid(list, function (i) { return serviceCard(i, route); })
          : emptyStateHtml(t, route, t.productsEmpty);
      }, t, route, t.productsEmpty);
    } else if (kind === 'plans') {
      loadInto(el, token, function () { return api('/api/orbit/plans'); }, function (items) {
        return grid(featuredFirst(items), function (pl) { return planCard(pl, route); });
      }, t, route, t.subsEmpty);
    } else if (kind === 'booking') {
      loadInto(el, token, function () { return api('/api/orbit/booking-services'); },
        function (items) {
          return grid(items, function (b) { return bookingCard(b, route); });
        }, t, route, t.bookingEmpty);
    } else if (kind === 'blog') {
      loadInto(el, token, function () { return api('/api/orbit/blog'); }, function (items) {
        return grid(items, function (a) { return blogCard(a, route); });
      }, t, route, lang === 'en' ? 'No articles published yet.' : 'لا مقالات منشورة بعد.');
    }
  });
}
/* Hero media + motion applied to whatever main currently holds (standard
   or custom page, including async-loaded regions via MutationObserver). */
var tdRevealIO = null, tdParallaxBound = false, tdEnhancing = false;
function tdApplyHeroMedia(main) {
  var hm = tdHeroMediaCfg;
  var hero = $('.hero', main) || $('[data-td-hero]', main);
  if (!hero || !hm || hm.show === false) return;
  var img = safeUrl(hm.image_url) || safeUrl(hm.poster_url);
  if (!img || hero.classList.contains('td-hero-media')) return;
  var overlay = tdOpacity(hm.overlay_opacity, 0.45);
  hero.classList.add('td-hero-media');
  hero.setAttribute('data-td-hero-height',
    tdPick(hm.height, ['compact', 'standard', 'tall', 'full'], 'standard'));
  if (overlay >= 0.3) hero.classList.add('td-hero-dark');
  var bg = document.createElement('div');
  bg.className = 'td-hero-bg'; bg.setAttribute('aria-hidden', 'true');
  bg.style.backgroundImage = 'url("' + img.replace(/"/g, '%22') + '")';
  bg.style.backgroundSize = tdPick(hm.fit, ['cover', 'contain', 'fill'], 'cover') === 'fill'
    ? '100% 100%' : tdPick(hm.fit, ['cover', 'contain'], 'cover');
  bg.style.backgroundPosition = tdNum(hm.position_x, 50, 0, 100) + '% ' +
    tdNum(hm.position_y, 50, 0, 100) + '%';
  var shade = document.createElement('div');
  shade.className = 'td-hero-shade'; shade.setAttribute('aria-hidden', 'true');
  shade.style.opacity = String(overlay);
  hero.insertBefore(shade, hero.firstChild);
  hero.insertBefore(bg, hero.firstChild);
}
function tdAnimateCounter(el) {
  if (el.getAttribute('data-td-counted')) return;
  el.setAttribute('data-td-counted', '1');
  var raw = el.getAttribute('data-count') || el.textContent || '';
  var m = String(raw).replace(/,/g, '').match(/-?\d+(\.\d+)?/);
  if (!m) return;
  var target = parseFloat(m[0]);
  var decimals = m[1] ? m[1].length - 1 : 0;
  var prefix = String(raw).slice(0, m.index);
  var suffix = String(raw).slice(m.index + m[0].length);
  var speed = (tdMotionCfg && tdMotionCfg.speed) || 1;
  var dur = 1300 / speed, start = null;
  var fmt = function (v) {
    return prefix + v.toLocaleString('en-US',
      { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix;
  };
  var step = function (ts) {
    if (!start) start = ts;
    var p = Math.min(1, (ts - start) / dur);
    el.textContent = fmt(target * (1 - Math.pow(1 - p, 3)));
    if (p < 1) window.requestAnimationFrame(step); else el.textContent = fmt(target);
  };
  window.requestAnimationFrame(step);
}
function tdEnhance(main) {
  if (!main || tdEnhancing || !tenantDesign()) return;
  tdEnhancing = true;
  try {
    tdApplyHeroMedia(main);
    var mo = tdMotionCfg;
    if (!mo) return;
    var reduced = tdReducedMotion();
    var hero = $('.hero', main);
    if (hero && mo.entrance !== 'none' && !reduced && !hero.classList.contains('td-enter')) {
      hero.classList.add('td-enter');
    }
    var counters = $all('.td-stat, [data-count]', main)
      .filter(function (el) { return !el.getAttribute('data-td-counted'); });
    var revealEls = [];
    if (mo.reveal !== 'none' && !reduced) {
      revealEls = $all('.td-section, .section, .card, .service-card, .td-item, ' +
        '.step-card, .faq-item, .td-custom-page > section', main)
        .filter(function (el) {
          return !el.classList.contains('td-reveal') && !el.classList.contains('hero') &&
            !el.closest('.hero');
        });
      revealEls.forEach(function (el) { el.classList.add('td-reveal'); });
    }
    var watch = revealEls.concat(mo.counters && !reduced ? counters : []);
    if (watch.length && 'IntersectionObserver' in window) {
      if (!tdRevealIO) {
        tdRevealIO = new IntersectionObserver(function (entries) {
          entries.forEach(function (en) {
            if (!en.isIntersecting) return;
            en.target.classList.add('td-in');
            if (en.target.matches('.td-stat, [data-count]')) tdAnimateCounter(en.target);
            tdRevealIO.unobserve(en.target);
          });
        }, { threshold: 0.05, rootMargin: '0px 0px 45% 0px' });
      }
      watch.forEach(function (el) { tdRevealIO.observe(el); });
    } else {
      revealEls.forEach(function (el) { el.classList.add('td-in'); });
      if (mo.counters && !reduced) counters.forEach(tdAnimateCounter);
    }
    if (mo.parallax && !reduced && !tdParallaxBound) {
      tdParallaxBound = true;
      var ticking = false;
      window.addEventListener('scroll', function () {
        if (ticking) return; ticking = true;
        window.requestAnimationFrame(function () {
          ticking = false;
          if (!tdMotionCfg || !tdMotionCfg.parallax) return;
          var bg = $('.td-hero-bg');
          if (bg) bg.style.transform = 'translateY(' +
            Math.min(120, window.scrollY * 0.18) + 'px) scale(1.08)';
        });
      }, { passive: true });
    }
  } finally { tdEnhancing = false; }
}
var tdMainObserver = null;
function tdWatchMain(main) {
  if (!main || tdMainObserver || !('MutationObserver' in window)) return;
  var pending = false;
  tdMainObserver = new MutationObserver(function () {
    if (pending || tdEnhancing) return;
    pending = true;
    window.setTimeout(function () { pending = false; tdEnhance(main); }, 30);
  });
  tdMainObserver.observe(main, { childList: true, subtree: true });
}


/* Platform marketing home: establishments + entrepreneurs only. No tenant
   catalogue section is ever rendered here (guard-tested). */
function viewPlatformHome(route, main, token) {
  var t = STR[route.lang], lang = route.lang;
  document.title = t.titleHome;
  main.innerHTML = '<div class="container">' +
    pfHero(route) +
    pfPain(lang) +
    pfSectors(lang) +
    pfDesk(lang) +
    pfBridge(lang,'الأرقام تورّيك وش صار — والوحدات تشتغل عنك','The numbers show what happened — the modules do the work') +
    pfModules(lang) +
    pfBridge(lang,'كل وحدة تشتغل بقواعدك — وانت تحددها من هنا','Every module runs on your rules — set them here') +
    pfControl(lang) + pfRules(lang) +
    pfSteps(lang) +
    pfCalc(lang) +
    pfPlans(lang) +
    pfFaq(lang) +
    pfPaths(lang) +
  '</div>';
  loadSaasPlans(main, token, route);
  scrollToHashSection();
}
/* Anchor sections (nav/footer/hero links): scroll after render, since the
   SPA renders after the browser's own anchor jump would have happened. */
function scrollToHashSection() {
  var hash = window.location.hash || '';
  if (!/^#(modules|sectors|reputation|saas-plans|faq)$/.test(hash)) return;
  window.setTimeout(function () {
    var el = document.getElementById(hash.slice(1));
    if (el) el.scrollIntoView({ block: 'start' });
  }, 60);
}

/* Tenant home: this business's own catalogue only — services, products,
   subscriptions, booking, how, FAQ and inquiry in the activity preset's
   order. Platform marketing never renders here. */
function viewHome(route, main, token) {
  if (!tenantPage()) { viewPlatformHome(route, main, token); return; }
  var t = STR[route.lang], lang = route.lang;
  var store = storeCfg();
  document.title = config.site_name || t.titleHome;
  var order = (store.sections && store.sections.length ? store.sections
    : ['services', 'products', 'subscriptions', 'booking', 'how', 'faq', 'inquiry']);
  var hidden = {};
  (store.hidden_sections || []).forEach(function (x) { hidden[x] = true; });
  var faqItems = ((store.seo && store.seo.faq) || [])
    .map(function (f) { return lang === 'ar' ? [f.q_ar, f.a_ar] : [f.q_en, f.a_en]; })
    .filter(function (qa) { return qa[0] && qa[1]; });
  if (!faqItems.length) faqItems = t.faq;
  var sections = {
    services: moduleOn('services') && !hidden.services
      ? sectionShell('services', t.servicesEyebrow, t.servicesTitle, t.servicesLead, 'data-services-region') : '',
    products: moduleOn('products') && !hidden.products
      ? sectionShell('products', t.navProducts, t.productsTitle, t.productsLead, 'data-products-region') : '',
    subscriptions: moduleOn('subscriptions') && !hidden.subscriptions
      ? sectionShell('subscriptions', t.navSubscriptions, t.subsTitle, t.subsLead, 'data-plans-region') : '',
    booking: moduleOn('bookings') && !hidden.booking
      ? sectionShell('booking', t.navBooking, t.bookingTitle, t.bookingLead, 'data-booking-region') : '',
    how: !hidden.how
      ? '<section class="section" aria-labelledby="how-title"><div class="section-head">' +
        '<span class="eyebrow">' + esc(t.howEyebrow) + '</span><h2 id="how-title">' + esc(t.howTitle) + '</h2></div>' +
        '<div class="steps-grid">' + [1, 2, 3].map(function (n) {
          return '<article class="step-card"><span class="step-num" aria-hidden="true">' + n + '</span>' +
            '<h3>' + esc(t['step' + n + 'Title']) + '</h3><p>' + esc(t['step' + n + 'Body']) + '</p></article>';
        }).join('') + '</div></section>' : '',
    faq: !hidden.faq
      ? '<section class="section" aria-labelledby="faq-title"><div class="section-head">' +
        '<span class="eyebrow">' + esc(t.faqEyebrow) + '</span><h2 id="faq-title">' + esc(t.faqTitle) + '</h2></div>' +
        '<div class="faq-list">' + faqItems.map(function (qa) {
          return '<details class="faq-item"><summary>' + esc(qa[0]) + '</summary>' +
            '<div class="faq-body"><p>' + esc(qa[1]) + '</p></div></details>';
        }).join('') + '</div></section>' : '',
    inquiry: !hidden.inquiry
      ? '<section class="cta-band" aria-labelledby="cta-title"><div>' +
        '<h2 id="cta-title">' + esc(t.inquiryBandTitle) + '</h2><p>' + esc(t.inquiryBandBody) + '</p></div>' +
        '<a class="btn btn--teal" href="' + prefix(lang) + '/inquiry" data-nav>' + esc(t.inquiryBandCta) + '</a></section>' +
        '<section class="section" aria-labelledby="quick-inquiry-title"><div class="split split--even">' +
        '<div><span class="eyebrow">' + esc(t.navInquiry) + '</span>' +
        '<h2 id="quick-inquiry-title">' + esc(t.quickInquiryTitle) + '</h2>' +
        '<p class="lead">' + esc(t.inquiryBandBody) + '</p></div>' +
        '<div class="panel panel--flat">' + inquiryFormHtml(route, { compact: true }) + '</div>' +
        '</div></section>' : ''
  };
  var design = tenantDesign();
  var dHero = (design && design.hero) || {};
  var dTitle = design ? designField(dHero, 'title', lang) : '';
  var dSub = design ? designField(dHero, 'subtitle', lang) : '';
  var dEyebrow = design ? designField(dHero, 'eyebrow', lang) : '';
  var dCta = design ? designField(dHero, 'cta', lang) : '';
  if (design && Array.isArray(design.sections) && design.sections.length) {
    order = design.sections.map(function (sec) {
      if (sec.visible === false) return null;
      if (sections[sec.type] !== undefined && ['services','products','subscriptions','booking','inquiry'].indexOf(sec.type) !== -1 || ((sec.type==='how'||sec.type==='faq') && !(sec.items||[]).length)) {
        sections[sec.id] = sections[sec.type];
      } else {
        sections[sec.id] = designSectionHtml(sec, lang);
      }
      return sec.id;
    }).filter(Boolean);
  }
  var tenantPoints = lang === 'ar'
    ? ['سعر معلن قبل الطلب', 'متابعة برقم مرجعي لطلبك', 'مدة تسليم محددة لكل خدمة']
    : ['Price published before you order', 'Track with your order reference', 'A set delivery time per service'];
  main.innerHTML = '<div class="container">' +
    '<section class="hero">' +
    (dHero.image_url && !(tdHeroMediaCfg && tdHeroMediaCfg.show !== false &&
      (tdHeroMediaCfg.image_url || tdHeroMediaCfg.poster_url))
      ? '<img class="hero-img" src="' + esc(dHero.image_url) + '" alt="" loading="lazy">' : '') +
    '<div>' +
       '<span class="eyebrow">' + esc(dEyebrow || tenantTagline(lang) || config.site_name || '') + '</span>' +
      '<h1>' + esc(dTitle || config.site_name || '') + '</h1>' +
      '<p class="lead">' + esc(dSub || tenantTagline(lang) || (lang === 'ar'
            ? 'تصفح خدماتنا ومنتجاتنا وحجوزاتنا، واطلب أو استفسر مباشرة — كل شيء بسعر معلن ومتابعة برقم مرجعي.'
            : 'Browse our services, products and bookings, then order or ask us directly — published prices and a reference number for every order.')) + '</p>' +
      '<div class="hero-actions">' +
        '<a class="btn btn--gold" href="' + esc(dHero.cta_href || '#services') + '" data-scroll-services>' + esc(dCta || t.heroCtaServices) + '</a>' +
        '<a class="btn btn--ghost" href="' + prefix(lang) + '/inquiry" data-nav>' + esc(t.heroCtaInquiry) + '</a>' +
      '</div>' +
      '<ul class="hero-points">' +
        tenantPoints.map(function (x) { return '<li><span class="dot"></span>' + esc(x) + '</li>'; }).join('') +
      '</ul>' +
    '</div>' + tenantHeroVisual(route) + '</section>' +
    ((design && !(tdMotionCfg && tdMotionCfg.marquee)) ? '' : (function () {
      var words = [t.navServices, t.navProducts, t.navSubscriptions, t.navBooking, t.navBlog,
        tenantPoints[0], tenantPoints[1]];
      var track = words.concat(words).map(function (w) {
        return '<span class="marquee-item"><span class="dot"></span>' + esc(w) + '</span>';
      }).join('');
      return '<div class="m-marquee hero-marquee" aria-hidden="true"><div class="m-marquee-track">' + track + '</div><div class="m-marquee-track">' + track + '</div></div>';
    })()) +
    order.map(function (key) { return sections[key] || ''; }).join('') +
  '</div>';

  var scrollBtn = $('[data-scroll-services]', main);
  if (scrollBtn) scrollBtn.addEventListener('click', function (e) {
    e.preventDefault();
    var el = $('#services') || $('#products') || $('#subscriptions') || $('#booking');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  bindInquiryForm($('[data-inquiry-form]', main), route);
  var catalogPromise = null;
  function catalog() {
    if (!catalogPromise) catalogPromise = api('/api/orbit/catalog');
    return catalogPromise;
  }
  loadInto($('[data-services-region]', main), token, catalog, function (items) {
    var list = featuredFirst(items.filter(function (i) { return i.kind !== 'physical'; }));
    return list.length ? '<div class="cards-grid">' + list.map(function (i) { return serviceCard(i, route); }).join('') + '</div>'
      : emptyStateHtml(t, route, t.emptyBody);
  }, t, route, t.emptyBody);
  loadInto($('[data-products-region]', main), token, catalog, function (items) {
    var list = featuredFirst(items.filter(function (i) { return i.kind === 'physical'; }));
    return list.length ? '<div class="cards-grid">' + list.map(function (i) { return serviceCard(i, route); }).join('') + '</div>'
      : emptyStateHtml(t, route, t.productsEmpty);
  }, t, route, t.productsEmpty);
  loadInto($('[data-plans-region]', main), token, function () { return api('/api/orbit/plans'); },
    function (items) {
      return '<div class="cards-grid">' + featuredFirst(items).map(function (pl) { return planCard(pl, route); }).join('') + '</div>';
    }, t, route, t.subsEmpty);
  loadInto($('[data-booking-region]', main), token, function () { return api('/api/orbit/booking-services'); },
    function (items) {
      return '<div class="cards-grid">' + items.map(function (b) { return bookingCard(b, route); }).join('') + '</div>';
    }, t, route, t.bookingEmpty);
  if (window.location.hash === '#services') {
    window.setTimeout(function () {
      var el = $('#services');
      if (el) el.scrollIntoView({ block: 'start' });
    }, 60);
  }
}

/* ---------------- inquiry form (shared) ---------------- */
function inquiryFormHtml(route, opts) {
  var t = STR[route.lang];
  opts = opts || {};
  var interest = opts.interest || '';
  return '<form data-inquiry-form novalidate>' +
    '<div data-form-alert></div>' +
    '<div class="form-grid">' +
      fieldHtml({ id: 'inq-name', name: 'name', type: 'text', label: t.name, required: true, autocomplete: 'name' }) +
      fieldHtml({ id: 'inq-email', name: 'email', type: 'email', label: t.email, required: true, autocomplete: 'email', ltr: true, placeholder: 'name@example.com' }) +
      fieldHtml({ id: 'inq-phone', name: 'phone', type: 'tel', label: t.phone, required: true, autocomplete: 'tel', ltr: true, placeholder: '+9665xxxxxxxx' }) +
      fieldHtml({ id: 'inq-company', name: 'company', type: 'text', label: t.company, optionalLabel: t.optional, autocomplete: 'organization' }) +
      (opts.compact ? '' : fieldHtml({ id: 'inq-interest', name: 'interest', type: 'text', label: t.interest, optionalLabel: t.optional, placeholder: t.interestPh, value: interest, full: true })) +
      fieldHtml({ id: 'inq-message', name: 'message', type: 'textarea', label: t.message, required: true, placeholder: t.messagePh, full: true }) +
    '</div>' +
    '<div style="margin-top:24px"><button type="submit" class="btn btn--gold btn--block" data-submit>' +
    esc(t.sendInquiry) + '</button></div></form>';
}
function bindInquiryForm(form, route, presetInterest) {
  if (!form) return;
  var t = STR[route.lang];
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    formAlert(form, 'error', '');
    if (!validateForm(form, t, contactSpec(t, true))) return;
    var btn = $('[data-submit]', form);
    setBusy(btn, true, t.sending, t.sendInquiry);
    var interestInput = form.elements.interest;
    api('/api/orbit/inquiries', {
      method: 'POST',
      body: {
        name: form.elements.name.value.trim(),
        email: form.elements.email.value.trim(),
        phone: form.elements.phone.value.trim(),
        company: form.elements.company.value.trim(),
        message: form.elements.message.value.trim(),
        interest: interestInput ? interestInput.value.trim() : (presetInterest || ''),
        ref: affiliateRef(), lang: route.lang
      }
    }).then(function (data) {
      var ref = data && data.ref;
      form.innerHTML = '<div style="text-align:center">' + orbitMarkSvg('state-icon') +
        '<h3>' + esc(t.inquirySuccessTitle) + '</h3>' +
        '<p class="muted">' + esc(t.inquirySuccessBody) + '</p>' +
        (ref ? '<p>' + esc(t.refLabel) + ': <span class="ref-chip">' + esc(ref) + '</span></p>' : '') +
        '<a class="btn btn--ghost" href="' + homePath(route.lang) + '" data-nav>' + esc(t.backHome) + '</a></div>';
    }).catch(function (err) {
      setBusy(btn, false, t.sending, t.sendInquiry);
      formAlert(form, 'error', errText(err, t));
    });
  });
}
function viewInquiry(route, main) {
  var t = STR[route.lang];
  document.title = t.inquiryTitle + ' — ' + (config.site_name || 'NX Orbit');
  var interest = route.query.get('interest') || '';
  main.innerHTML = '<div class="container">' +
    '<nav class="breadcrumb" aria-label="breadcrumb"><a href="' + homePath(route.lang) + '" data-nav>' + esc(t.home) +
    '</a><span class="sep">/</span><span aria-current="page">' + esc(t.inquiryTitle) + '</span></nav>' +
    '<div class="split"><div><span class="eyebrow">' + esc(t.navInquiry) + '</span>' +
    '<h1>' + esc(t.inquiryTitle) + '</h1><p class="lead">' + esc(t.inquiryLead) + '</p>' +
    '<ul class="hero-points"><li><span class="dot"></span>' + esc(t.heroPoint1) + '</li>' +
    '<li><span class="dot"></span>' + esc(t.heroPoint3) + '</li></ul></div>' +
    '<div class="panel">' + inquiryFormHtml(route, { interest: interest }) + '</div></div></div>';
  bindInquiryForm($('[data-inquiry-form]', main), route);
}

/* ---------------- tenant custom form page ----------------
 * /{username}/forms/{key} (forms parity): renders the tenant's own form
 * definition — every admin field type, options in order, width, help,
 * conditional show_if and consent — and submits into that business only
 * (request + lead in its panel). Another tenant's key, a platform form
 * and an archived form all answer the same not-found state. */
function tenantFormFieldHtml(f) {
  var id = 'tf-' + f.key;
  var req = f.required ? ' <span class="req" aria-hidden="true">*</span>' : '';
  var full = f.width !== 'half';
  var wrap = function (inner) {
    return '<div class="field' + (full ? ' field--full' : '') + '" data-tf-wrap="' + esc(f.key) + '">' +
      inner +
      (f.help ? '<span class="hint">' + esc(f.help) + '</span>' : '') +
      '<span class="field-error" data-error-for="' + id + '" role="alert"></span></div>';
  };
  var label = '<label for="' + id + '">' + esc(f.label) + req + '</label>';
  var opts = Array.isArray(f.options) ? f.options : [];
  if (f.type === 'textarea') {
    return wrap(label + '<textarea id="' + id + '" name="' + esc(f.key) + '" placeholder="' +
      esc(f.placeholder || '') + '"' + (f.max_length ? ' maxlength="' + Number(f.max_length) + '"' : '') +
      (f.required ? ' required' : '') + '></textarea>');
  }
  if (f.type === 'select') {
    return wrap(label + '<select id="' + id + '" name="' + esc(f.key) + '"' +
      (f.required ? ' required' : '') + '><option value="">—</option>' +
      opts.map(function (o) {
        return '<option value="' + esc(o.value) + '">' + esc(o.label) + '</option>';
      }).join('') + '</select>');
  }
  if (f.type === 'radio' || f.type === 'multi_select') {
    var kind = f.type === 'radio' ? 'radio' : 'checkbox';
    return wrap('<span id="' + id + '"><b>' + esc(f.label) + req + '</b></span>' +
      opts.map(function (o) {
        return '<label class="check"><input type="' + kind + '" name="' + esc(f.key) +
          '" value="' + esc(o.value) + '"> ' + esc(o.label) + '</label>';
      }).join(''));
  }
  if (f.type === 'checkbox' || f.type === 'consent') {
    var text = f.type === 'consent' ? (f.consent_text || f.label) : f.label;
    return wrap('<label class="check"><input type="checkbox" id="' + id + '" name="' +
      esc(f.key) + '"' + (f.required ? ' required' : '') + '> ' + esc(text) + req + '</label>');
  }
  var type = { email: 'email', phone: 'tel', number: 'number' }[f.type] || 'text';
  var ltr = type === 'email' || type === 'tel' || type === 'number';
  return wrap(label + '<input type="' + type + '" id="' + id + '" name="' + esc(f.key) +
    '" placeholder="' + esc(f.placeholder || '') + '"' +
    (f.key === 'name' ? ' autocomplete="name"' : f.key === 'email' ? ' autocomplete="email"'
      : f.key === 'phone' ? ' autocomplete="tel"' : f.key === 'company' ? ' autocomplete="organization"' : '') +
    (f.type === 'number' && f.min != null ? ' min="' + Number(f.min) + '"' : '') +
    (f.type === 'number' && f.max != null ? ' max="' + Number(f.max) + '"' : '') +
    (f.max_length ? ' maxlength="' + Number(f.max_length) + '"' : '') +
    (ltr ? ' class="ltr-input" dir="ltr"' : '') +
    (f.required ? ' required' : '') + '>');
}
function viewTenantForm(route, main, token) {
  var t = STR[route.lang];
  main.innerHTML = loadingHtml(t);
  api('/api/orbit/forms/' + encodeURIComponent(route.slug)).then(function (data) {
    if (token !== renderToken) return;
    var form = data && data.item;
    if (!form) throw new Error('not-found');
    document.title = form.name + ' — ' + (config.site_name || 'NX Orbit');
    var st = form.settings || {};
    var started = Date.now();
    var idem = 'tf-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    main.innerHTML = '<div class="container">' +
      '<nav class="breadcrumb" aria-label="breadcrumb"><a href="' + homePath(route.lang) + '" data-nav>' +
      esc(t.home) + '</a><span class="sep">/</span><span aria-current="page">' + esc(form.name) + '</span></nav>' +
      '<div class="split"><div><span class="eyebrow">' + esc(t.navInquiry) + '</span>' +
      '<h1>' + esc(form.name) + '</h1></div>' +
      '<div class="panel"><form data-tenant-form novalidate><div data-form-alert></div>' +
      '<div class="form-grid">' + (form.fields || []).map(tenantFormFieldHtml).join('') + '</div>' +
      '<input type="text" name="_hp" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0">' +
      '<div style="margin-top:24px"><button type="submit" class="btn btn--gold btn--block" data-submit>' +
      esc(st.submit_label || t.sendInquiry) + '</button></div></form></div></div></div>';
    var el = $('[data-tenant-form]', main);
    var valueOf = function (f) {
      var nodes = el.querySelectorAll('[name="' + f.key + '"]');
      if (f.type === 'multi_select') {
        return Array.prototype.filter.call(nodes, function (n) { return n.checked; })
          .map(function (n) { return n.value; });
      }
      if (f.type === 'radio') {
        var on = Array.prototype.filter.call(nodes, function (n) { return n.checked; })[0];
        return on ? on.value : '';
      }
      var n = nodes[0];
      if (!n) return '';
      if (f.type === 'checkbox' || f.type === 'consent') return !!n.checked;
      return n.value;
    };
    var applyShowIf = function () {
      (form.fields || []).forEach(function (f) {
        if (!f.show_if) return;
        var wrapEl = el.querySelector('[data-tf-wrap="' + f.key + '"]');
        if (!wrapEl) return;
        var dep = (form.fields || []).filter(function (x) { return x.key === f.show_if.field; })[0];
        var v = dep ? valueOf(dep) : '';
        wrapEl.style.display = String(v == null ? '' : v) === String(f.show_if.equals) ? '' : 'none';
      });
    };
    el.addEventListener('change', applyShowIf);
    el.addEventListener('input', applyShowIf);
    applyShowIf();
    el.addEventListener('submit', function (e) {
      e.preventDefault();
      formAlert(el, 'error', '');
      var body = { _hp: el.elements._hp ? el.elements._hp.value : '',
        _t: Date.now() - started, _idem: idem, ref: affiliateRef() };
      (form.fields || []).forEach(function (f) { body[f.key] = valueOf(f); });
      var btn = $('[data-submit]', el);
      setBusy(btn, true, t.sending, st.submit_label || t.sendInquiry);
      api('/api/orbit/forms/' + encodeURIComponent(route.slug) + '/submissions',
        { method: 'POST', body: body }).then(function (data) {
        if (data && data.redirect && /^\/(?![/\\])/.test(data.redirect)) {
          window.location.href = tenantPrefix() + data.redirect;
          return;
        }
        el.innerHTML = '<div style="text-align:center">' + orbitMarkSvg('state-icon') +
          '<h3>' + esc(st.success_title || t.inquirySuccessTitle) + '</h3>' +
          '<p class="muted">' + esc((data && data.message) || st.success_message || t.inquirySuccessBody) + '</p>' +
          (data && data.ref ? '<p>' + esc(t.refLabel) + ': <span class="ref-chip">' + esc(data.ref) + '</span></p>' : '') +
          '<a class="btn btn--ghost" href="' + homePath(route.lang) + '" data-nav>' + esc(t.backHome) + '</a></div>';
      }).catch(function (err) {
        setBusy(btn, false, t.sending, st.submit_label || t.sendInquiry);
        var fields = err && err.data && err.data.details && err.data.details.fields;
        if (fields) {
          Object.keys(fields).forEach(function (k) {
            var errEl = $('[data-error-for="tf-' + k + '"]', el);
            if (errEl) { errEl.textContent = fields[k]; errEl.classList.add('show'); }
          });
        }
        formAlert(el, 'error', errText(err, t));
      });
    });
  }).catch(function () {
    if (token !== renderToken) return;
    viewNotFound(route, main);
  });
}

/* ---------------- service page ---------------- */
function loadingHtml(t) {
  return '<div class="container"><div class="state-card"><span class="spinner" aria-hidden="true"></span>' +
    '<p style="margin-top:16px">' + esc(t.loading) + '</p></div></div>';
}
function fetchProduct(slug) {
  return api('/api/orbit/products/' + encodeURIComponent(slug)).then(function (data) {
    return (data && data.item) || null;
  });
}
function viewService(route, main, token) {
  var t = STR[route.lang], lang = route.lang;
  main.innerHTML = loadingHtml(t);
  fetchProduct(route.slug).then(function (item) {
    if (token !== renderToken) return;
    if (!item) throw new Error('not-found');
    var name = localField(item, 'name', lang);
    var summary = localField(item, 'summary', lang);
    var description = localField(item, 'description', lang);
    var requirements = localField(item, 'requirements', lang);
    var img = safeUrl(item.image_url);
    document.title = name + ' — ' + (config.site_name || 'NX Orbit');
    var delivery = item.delivery_days != null && Number(item.delivery_days) > 0 && item.kind !== 'physical'
      ? '<span class="badge badge--neutral">' + esc(t.deliveryIn(Number(item.delivery_days))) + '</span>' : '';
    var kindInfo = '<p style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">' + kindBadge(item.kind, t) +
      (item.kind === 'physical'
        ? '<span class="stock-note' + (item.in_stock ? '' : ' stock-note--out') + '">' +
          esc(item.in_stock ? t.inStock(item.stock_qty) : t.outOfStock) + '</span>' +
          (item.weight_grams ? '<span class="muted">' + esc(t.weight(item.weight_grams)) + '</span>' : '') +
          '<span class="muted">' + esc(shippingFeeFor(item) > 0
            ? t.shippingFee + ': ' + money(shippingFeeFor(item), item.currency, lang) : t.freeShipping) + '</span>'
        : '') + '</p>';
    main.innerHTML = '<div class="container">' +
      '<nav class="breadcrumb" aria-label="breadcrumb"><a href="' + homePath(lang) + '" data-nav>' + esc(t.home) +
      '</a><span class="sep">/</span><a href="' + homePath(lang) + '#services" data-nav>' + esc(t.services) +
      '</a><span class="sep">/</span><span aria-current="page">' + esc(name) + '</span></nav>' +
      '<div class="split"><div>' +
        (img ? '<div class="service-card-media" style="border-radius:var(--radius);border:1px solid var(--line-soft);margin-bottom:24px">' +
          '<img src="' + esc(img) + '" alt="' + esc(name) + '"></div>' : '') +
        kindInfo + '<h1>' + esc(name) + '</h1>' +
        (summary ? '<p class="lead">' + esc(summary) + '</p>' : '') +
        (delivery ? '<p>' + delivery + '</p>' : '') +
        (description ? '<h2 style="margin-top:32px">' + esc(t.aboutService) + '</h2><div class="prose">' + paragraphs(description) + '</div>' : '') +
        (requirements ? '<h2 style="margin-top:32px">' + esc(t.requirementsTitle) + '</h2><div class="prose">' + paragraphs(requirements) + '</div>' : '') +
      '</div>' +
      '<aside class="panel sticky-box" aria-label="' + esc(t.orderSummary) + '">' +
        '<div class="service-price-row" style="border-top:0;padding-top:0;margin-top:0">' +
        '<span class="price">' + esc(money(item.price_amount, item.currency, lang)) + '</span>' +
        '<span class="price-note">' + esc(t.basePrice) + ' — ' + esc(item.vat_included ? t.vatIncluded : t.vatExcluded) + '</span></div>' +
        '<hr class="divider">' +
        '<h3>' + esc(t.addonsTitle) + '</h3><p class="muted small">' + esc(t.addonsHint) + '</p>' +
        '<form data-service-form novalidate>' + addonsHtml(item, [], t, lang, 'svc') +
        '<hr class="divider">' + qtyHtml(1, t) +
        '<hr class="divider"><div data-live-summary></div>' +
        '<div style="display:grid;gap:12px;margin-top:24px">' +
          (item.kind === 'physical' && !item.in_stock
            ? '<button type="button" class="btn btn--ghost btn--block" disabled>' + esc(t.outOfStock) + '</button>'
            : '<button type="submit" class="btn btn--gold btn--block">' + esc(t.orderNow) + '</button>') +
          '<a class="btn btn--ghost btn--block" href="' + prefix(lang) + '/inquiry?interest=' +
            encodeURIComponent(name) + '" data-nav>' + esc(t.askAboutService) + '</a>' +
        '</div></form>' +
      '</aside></div></div>';
    var form = $('[data-service-form]', main);
    var summaryBox = $('[data-live-summary]', main);
    var state = bindQtyAndAddons(form, update);
    function update() {
      summaryBox.innerHTML = summaryHtml(item, state.qty(), state.addonIds(), t, lang, shippingFeeFor(item));
    }
    update();
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var q = new URLSearchParams();
      q.set('qty', String(state.qty()));
      var ids = state.addonIds();
      if (ids.length) q.set('addons', ids.join(','));
      navigate(prefix(lang) + '/checkout/' + encodeURIComponent(item.slug) + '?' + q.toString());
    });
  }).catch(function (err) {
    if (token !== renderToken) return;
    var notFound = err && (err.status === 404 || err.message === 'not-found');
    main.innerHTML = '<div class="container"><div class="state-card' + (notFound ? '' : ' state-card--error') + '">' +
      orbitMarkSvg('state-icon') +
      '<h1 style="font-size:32px">' + esc(notFound ? t.serviceNotFoundTitle : t.loadErrorTitle) + '</h1>' +
      '<p>' + esc(notFound ? t.serviceNotFoundBody : errText(err, t)) + '</p>' +
      '<a class="btn btn--gold" href="' + homePath(lang) + '#services" data-nav>' + esc(t.backToServices) + '</a> ' +
      '<a class="btn btn--ghost" href="' + prefix(lang) + '/inquiry" data-nav>' + esc(t.emptyCta) + '</a>' +
      '</div></div>';
  });
}

/* ---------------- checkout ---------------- */
function viewCheckout(route, main, token) {
  var t = STR[route.lang], lang = route.lang;
  document.title = t.checkoutTitle + ' — ' + (config.site_name || 'NX Orbit');
  main.innerHTML = loadingHtml(t);
  fetchProduct(route.slug).then(function (item) {
    if (token !== renderToken) return;
    if (!item) throw new Error('not-found');
    var name = localField(item, 'name', lang);
    var initialQty = parseInt(route.query.get('qty'), 10);
    if (!isFinite(initialQty) || initialQty < 1) initialQty = 1;
    if (initialQty > 99) initialQty = 99;
    var initialAddons = (route.query.get('addons') || '').split(',').filter(Boolean);
    var paymentOff = configLoaded && config.payment_enabled === false;
    main.innerHTML = '<div class="container">' +
      '<nav class="breadcrumb" aria-label="breadcrumb"><a href="' + homePath(lang) + '" data-nav>' + esc(t.home) +
      '</a><span class="sep">/</span><a href="' + prefix(lang) + '/services/' + encodeURIComponent(item.slug) +
      '" data-nav>' + esc(name) + '</a><span class="sep">/</span><span aria-current="page">' + esc(t.checkoutTitle) + '</span></nav>' +
      '<span class="eyebrow">' + esc(name) + '</span><h1>' + esc(t.checkoutTitle) + '</h1>' +
      '<p class="lead">' + esc(t.checkoutLead) + '</p>' +
      (paymentOff ? '<div data-payment-note>' + alertHtml('warn', t.paymentDisabledNote) + '</div>' : '') +
      '<form data-checkout-form novalidate><div class="split">' +
      '<div class="panel"><h2 style="font-size:20px">' + esc(t.yourDetails) + '</h2>' +
        (client ? '' : '<p class="muted small">' + esc(t.guestNote) + ' <a href="' + prefix(lang) +
          '/login" data-nav>' + esc(t.navLogin) + '</a></p>') +
        '<div data-form-alert></div><div class="form-grid">' +
        fieldHtml({ id: 'co-name', name: 'name', type: 'text', label: t.name, required: true, autocomplete: 'name', value: client ? client.name || '' : '' }) +
        fieldHtml({ id: 'co-email', name: 'email', type: 'email', label: t.email, required: true, autocomplete: 'email', ltr: true, placeholder: 'name@example.com', value: client ? client.email || '' : '' }) +
        fieldHtml({ id: 'co-phone', name: 'phone', type: 'tel', label: t.phone, required: true, autocomplete: 'tel', ltr: true, placeholder: '+9665xxxxxxxx', value: client ? client.phone || '' : '' }) +
        fieldHtml({ id: 'co-company', name: 'company', type: 'text', label: t.company, optionalLabel: t.optional, autocomplete: 'organization' }) +
        fieldHtml({ id: 'co-requirements', name: 'requirements', type: 'textarea', label: t.requirements, optionalLabel: t.optional, hint: t.requirementsHint, placeholder: t.requirementsPh, full: true }) +
        '</div>' +
        (item.kind === 'physical'
          ? '<h2 style="font-size:20px;margin-top:32px">' + esc(t.addressTitle) + '</h2>' +
            '<div class="form-grid address-grid">' +
            fieldHtml({ id: 'co-city', name: 'city', type: 'text', label: t.city, required: true, autocomplete: 'address-level2' }) +
            fieldHtml({ id: 'co-district', name: 'district', type: 'text', label: t.district, required: true }) +
            fieldHtml({ id: 'co-street', name: 'street', type: 'text', label: t.street, required: true, autocomplete: 'street-address' }) +
            fieldHtml({ id: 'co-building', name: 'building', type: 'text', label: t.building, required: true }) +
            fieldHtml({ id: 'co-postal', name: 'postal_code', type: 'text', label: t.postalCode, optionalLabel: t.optional, ltr: true, placeholder: '12345' }) +
            fieldHtml({ id: 'co-addr-notes', name: 'address_notes', type: 'text', label: t.addressNotes, optionalLabel: t.optional }) +
            '</div>'
          : '') +
        '</div>' +
      '<aside class="panel sticky-box"><h2 style="font-size:20px">' + esc(t.orderSummary) + '</h2>' +
        '<h3 style="font-size:16px">' + esc(t.addonsTitle) + '</h3>' +
        addonsHtml(item, initialAddons, t, lang, 'co') +
        '<hr class="divider">' + qtyHtml(initialQty, t) +
        '<hr class="divider"><div data-live-summary></div>' +
        '<div style="margin-top:24px"><button type="submit" class="btn btn--gold btn--block" data-submit>' +
        esc(t.confirmOrder) + '</button></div>' +
        '<p class="summary-note" style="text-align:center">' +
        '<a href="' + prefix(lang) + '/inquiry?interest=' + encodeURIComponent(name) + '" data-nav>' +
        esc(t.askAboutService) + '</a></p>' +
      '</aside></div></form></div>';

    var form = $('[data-checkout-form]', main);
    var summaryBox = $('[data-live-summary]', main);
    var state = bindQtyAndAddons(form, update);
    function update() {
      summaryBox.innerHTML = summaryHtml(item, state.qty(), state.addonIds(), t, lang, shippingFeeFor(item));
    }
    update();
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      formAlert(form, 'error', '');
      if (!validateForm(form, t, contactSpec(t, false))) return;
      if (item.kind === 'physical') {
        var addrSpec = ['city', 'district', 'street', 'building'].map(function (n) {
          return { name: n, required: true, message: t.errAddress };
        });
        addrSpec.push({ name: 'postal_code', required: false, pattern: /^\d{5}$/, message: t.errPostal });
        if (!validateForm(form, t, addrSpec)) return;
      }
      var btn = $('[data-submit]', form);
      setBusy(btn, true, t.sending, t.confirmOrder);
      api('/api/orbit/checkout', {
        method: 'POST',
        body: {
          slug: item.slug,
          qty: state.qty(),
          addon_ids: state.addonIds(),
          name: form.elements.name.value.trim(),
          email: form.elements.email.value.trim(),
          phone: form.elements.phone.value.trim(),
          company: form.elements.company.value.trim(),
          requirements: form.elements.requirements.value.trim(), ref: affiliateRef(),
          delivery_address: item.kind === 'physical' ? {
            city: form.elements.city.value.trim(), district: form.elements.district.value.trim(),
            street: form.elements.street.value.trim(), building: form.elements.building.value.trim(),
            postal_code: form.elements.postal_code.value.trim(),
            notes: form.elements.address_notes.value.trim()
          } : undefined,
          lang: lang
        }
      }).then(function (data) {
        var payUrl = safeUrl(data && data.payment_url);
        if (payUrl) {
          setBusy(btn, true, t.redirecting, t.confirmOrder);
          window.location.assign(payUrl);
          return;
        }
        var ref = (data && data.ref) || '';
        var status = (data && data.payment_status) || 'awaiting_payment';
        if (data && data.payment_error) {
          try { window.sessionStorage.setItem('orbit_flash_' + ref, String(data.payment_error)); } catch (err) { /* ignore */ }
        }
        var q = new URLSearchParams();
        q.set('status', status);
        if (data && data.token) q.set('token', data.token);
        navigate(prefix(lang) + '/thanks/' + encodeURIComponent(ref) + '?' + q.toString());
      }).catch(function (err) {
        setBusy(btn, false, t.sending, t.confirmOrder);
        formAlert(form, 'error', errText(err, t));
      });
    });
  }).catch(function (err) {
    if (token !== renderToken) return;
    var notFound = err && (err.status === 404 || err.message === 'not-found');
    main.innerHTML = '<div class="container"><div class="state-card' + (notFound ? '' : ' state-card--error') + '">' +
      orbitMarkSvg('state-icon') +
      '<h1 style="font-size:32px">' + esc(notFound ? t.serviceNotFoundTitle : t.loadErrorTitle) + '</h1>' +
      '<p>' + esc(notFound ? t.serviceNotFoundBody : errText(err, t)) + '</p>' +
      '<a class="btn btn--gold" href="' + homePath(lang) + '#services" data-nav>' + esc(t.backToServices) + '</a>' +
      '</div></div>';
  });
}

/* ---------------- order status (thanks / pay) ---------------- */
function paymentState(status) {
  var s = String(status || '').toLowerCase();
  if (['paid', 'completed', 'complete', 'success', 'succeeded', 'captured'].indexOf(s) !== -1) return 'paid';
  if (['awaiting_payment', 'unpaid', 'pending_payment', 'pending', 'awaiting', 'new'].indexOf(s) !== -1) return 'awaiting';
  return 'checking';
}
function statusBadge(state, t) {
  if (state === 'paid') return '<span class="badge badge--paid">' + esc(t.statusPaid) + '</span>';
  if (state === 'awaiting') return '<span class="badge badge--awaiting">' + esc(t.statusAwaiting) + '</span>';
  return '<span class="badge badge--checking">' + esc(t.statusChecking) + '</span>';
}
function orderDetailsHtml(order, t, lang) {
  if (!order) return '';
  var rows = '';
  if (order.fulfillment_status) {
    var fkey = String(order.fulfillment_status).toLowerCase();
    var f = (order.item_kind === 'physical' && t.fulfillmentPhysical[fkey]) ||
      t.fulfillment[fkey] || order.fulfillment_status;
    rows += '<div><dt>' + esc(t.fulfillmentStatus) + '</dt><dd>' + esc(f) + '</dd></div>';
  }
  if (order.invoice_ref) {
    rows += '<div><dt>' + esc(t.invoiceRef) + '</dt><dd><span class="ref-chip">' + esc(order.invoice_ref) + '</span></dd></div>';
  }
  var items = (order.items || []).map(function (it) {
    var nm = localField(it, 'name', lang);
    return '<li><span>' + esc(nm) + ' <span class="muted">(' + esc(t.qtyShort) + ': ' + esc(it.qty) + ')</span></span>' +
      '<strong>' + esc(money(it.line_total, order.currency, lang)) + '</strong></li>';
  }).join('');
  return (items ? '<h3 style="margin-top:24px">' + esc(t.orderItems) + '</h3><ul class="summary-lines">' + items + '</ul>' : '') +
    (order.shipping_fee > 0
      ? '<ul class="summary-lines"><li><span>' + esc(t.shippingFee) + '</span><strong>' +
        esc(money(order.shipping_fee, order.currency, lang)) + '</strong></li></ul>' : '') +
    (order.total != null
      ? '<div class="summary-total"><span class="total-label">' + esc(t.total) + '</span>' +
        '<span class="total-value">' + esc(money(order.total, order.currency, lang)) + '</span></div>' : '') +
    (rows ? '<hr class="divider"><dl class="kv">' + rows + '</dl>' : '');
}
function fetchOrder(ref, token) {
  return api('/api/orbit/orders/' + encodeURIComponent(ref) + '?token=' + encodeURIComponent(token));
}
function viewThanks(route, main, token) {
  var t = STR[route.lang], lang = route.lang;
  document.title = t.thanksTitle + ' — ' + (config.site_name || 'NX Orbit');
  var ref = route.ref;
  var orderToken = route.query.get('token') || '';
  var urlStatus = route.query.get('status') || '';
  var flash = null;
  try {
    flash = window.sessionStorage.getItem('orbit_flash_' + ref);
    if (flash) window.sessionStorage.removeItem('orbit_flash_' + ref);
  } catch (e) { /* ignore */ }

  function paint(state, order, note) {
    var body = state === 'paid' ? t.paidBody : state === 'awaiting' ? t.awaitingBody : t.checkingBody;
    main.innerHTML = '<div class="container"><div class="panel" style="max-width:760px;margin-inline:auto;text-align:center">' +
      orbitMarkSvg('state-icon') +
      '<h1 style="font-size:32px">' + esc(t.thanksTitle) + '</h1>' +
      '<p class="lead">' + esc(t.thanksLead) + '</p>' +
      '<p>' + statusBadge(state, t) + '</p>' +
      '<p class="muted">' + esc(body) + '</p>' +
      (flash ? alertHtml('warn', flash) : '') +
      (note ? alertHtml('info', note) : '') +
      '<p>' + esc(t.orderRef) + ': <span class="ref-chip">' + esc(ref) + '</span></p>' +
      '<div style="text-align:start">' + orderDetailsHtml(order, t, lang) + '</div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin-top:32px">' +
        (orderToken ? '<button type="button" class="btn btn--ghost" data-refresh-status>' + esc(t.refreshStatus) + '</button>' : '') +
        '<a class="btn btn--gold" href="' + homePath(lang) + '" data-nav>' + esc(t.backHome) + '</a>' +
        '<a class="btn btn--ghost" href="' + prefix(lang) + '/inquiry" data-nav>' + esc(t.navInquiry) + '</a>' +
      '</div></div></div>';
    var refreshBtn = $('[data-refresh-status]', main);
    if (refreshBtn) refreshBtn.addEventListener('click', function () {
      setBusy(refreshBtn, true, t.refreshing, t.refreshStatus);
      load(true);
    });
  }
  function load(isRefresh) {
    if (!orderToken) { paint(paymentState(urlStatus), null, null); return; }
    if (!isRefresh) main.innerHTML = loadingHtml(t);
    fetchOrder(ref, orderToken).then(function (order) {
      if (token !== renderToken) return;
      paint(paymentState(order && order.payment_status), order, null);
    }).catch(function (err) {
      if (token !== renderToken) return;
      paint(paymentState(urlStatus) === 'paid' ? 'checking' : paymentState(urlStatus), null, errText(err, t));
    });
  }
  load(false);
}
function viewPay(route, main, token) {
  var t = STR[route.lang], lang = route.lang;
  document.title = t.payTitle + ' — ' + (config.site_name || 'NX Orbit');
  var ref = route.ref;
  var orderToken = route.query.get('token') || '';
  if (!orderToken) {
    main.innerHTML = '<div class="container"><div class="state-card state-card--error">' + orbitMarkSvg('state-icon') +
      '<h1 style="font-size:32px">' + esc(t.payTitle) + '</h1><p>' + esc(t.payMissingToken) + '</p>' +
      '<a class="btn btn--gold" href="' + prefix(lang) + '/inquiry" data-nav>' + esc(t.navInquiry) + '</a></div></div>';
    return;
  }
  main.innerHTML = loadingHtml(t);
  fetchOrder(ref, orderToken).then(function (order) {
    if (token !== renderToken) return;
    var state = paymentState(order && order.payment_status);
    main.innerHTML = '<div class="container"><div class="panel" style="max-width:760px;margin-inline:auto">' +
      '<div style="text-align:center">' + orbitMarkSvg('state-icon') +
      '<h1 style="font-size:32px">' + esc(t.payTitle) + '</h1>' +
      '<p class="lead">' + esc(t.payLead) + '</p>' +
      '<p>' + statusBadge(state, t) + '</p>' +
      '<p>' + esc(t.orderRef) + ': <span class="ref-chip">' + esc(ref) + '</span></p></div>' +
      '<div data-form-alert></div>' +
      orderDetailsHtml(order, t, lang) +
      (state === 'paid'
        ? alertHtml('success', t.payAlreadyPaid) +
          '<div style="text-align:center;margin-top:16px"><a class="btn btn--gold" href="' + homePath(lang) +
          '" data-nav>' + esc(t.backHome) + '</a></div>'
        : '<div style="margin-top:32px"><button type="button" class="btn btn--gold btn--block" data-pay-btn>' +
          esc(t.payNow) + '</button></div>') +
      '</div></div>';
    var payBtn = $('[data-pay-btn]', main);
    if (payBtn) payBtn.addEventListener('click', function () {
      var alertBox = $('[data-form-alert]', main);
      if (alertBox) alertBox.innerHTML = '';
      setBusy(payBtn, true, t.redirecting, t.payNow);
      api('/api/orbit/orders/' + encodeURIComponent(ref) + '/pay', {
        method: 'POST', body: { token: orderToken }
      }).then(function (data) {
        var url = safeUrl(data && data.payment_url);
        if (url) { window.location.assign(url); return; }
        throw new Error(t.errGeneric);
      }).catch(function (err) {
        setBusy(payBtn, false, t.redirecting, t.payNow);
        if (alertBox) alertBox.innerHTML = alertHtml('error', errText(err, t));
      });
    });
  }).catch(function (err) {
    if (token !== renderToken) return;
    main.innerHTML = '<div class="container"><div class="state-card state-card--error">' + orbitMarkSvg('state-icon') +
      '<h1 style="font-size:32px">' + esc(t.payTitle) + '</h1>' +
      '<p>' + esc(t.orderLoadError) + '</p><p class="small muted">' + esc(errText(err, t)) + '</p>' +
      '<a class="btn btn--gold" href="' + prefix(lang) + '/inquiry" data-nav>' + esc(t.navInquiry) + '</a></div></div>';
  });
}
function viewNotFound(route, main) {
  var t = STR[route.lang];
  document.title = t.notFoundTitle + ' — ' + (config.site_name || 'NX Orbit');
  main.innerHTML = '<div class="container"><div class="state-card">' + orbitMarkSvg('state-icon') +
    '<h1 style="font-size:32px">' + esc(t.notFoundTitle) + '</h1><p>' + esc(t.notFoundBody) + '</p>' +
    '<a class="btn btn--gold" href="' + homePath(route.lang) + '" data-nav>' + esc(t.backHome) + '</a> ' +
    '<a class="btn btn--ghost" href="' + homePath(route.lang) + '#services" data-nav>' + esc(t.navServices) + '</a>' +
    '</div></div>';
}

/* ---------------- tenant blog ---------------- */
function viewBlog(route, main, token) {
  var t = STR[route.lang], lang = route.lang;
  document.title = t.navBlog + ' — ' + (config.site_name || 'NX Orbit');
  main.innerHTML = '<div class="container"><div class="section-head"><h1>' + esc(t.navBlog) +
    '</h1></div><div data-blog-region><p class="muted">' + esc(t.loading) + '</p></div></div>';
  loadInto($('[data-blog-region]', main), token, function () { return api('/api/orbit/blog'); },
    function (items) {
      return '<div class="cards-grid">' + items.map(function (a) {
        return blogCard(a, route);
      }).join('') + '</div>';
    }, t, route, lang === 'en' ? 'No articles published yet.' : 'لا مقالات منشورة بعد.');
}
function viewBlogArticle(route, main, token) {
  var t = STR[route.lang], lang = route.lang;
  main.innerHTML = '<div class="container"><p class="muted">' + esc(t.loading) + '</p></div>';
  api('/api/orbit/blog/' + encodeURIComponent(route.slug)).then(function (data) {
    if (token !== renderToken) return;
    var a = data.item || {};
    var title = (lang === 'en' && a.title_en) || a.title || '';
    var body = (lang === 'en' && a.body_en) || a.body_ar || '';
    document.title = title + ' — ' + (config.site_name || 'NX Orbit');
    main.innerHTML = '<div class="container"><article class="panel" style="max-width:820px;margin-inline:auto">' +
      '<p><a href="' + prefix(lang) + '/blog" data-nav>← ' + esc(t.navBlog) + '</a></p>' +
      '<h1>' + esc(title) + '</h1>' +
      (a.cover_url ? '<img src="' + esc(a.cover_url) + '" alt="" style="width:100%;border-radius:12px;margin-bottom:16px">' : '') +
      paragraphs(body) + '</article></div>';
  }).catch(function () {
    if (token !== renderToken) return;
    viewNotFound(route, main);
  });
}

/* ---------------- products / subscriptions / booking / account ---------------- */
function listPage(route, main, token, title, lead, regionAttr) {
  var t = STR[route.lang];
  document.title = title + ' — ' + (config.site_name || 'NX Orbit');
  main.innerHTML = '<div class="container">' +
    '<nav class="breadcrumb" aria-label="breadcrumb"><a href="' + homePath(route.lang) + '" data-nav>' +
    esc(t.home) + '</a><span class="sep">/</span><span aria-current="page">' + esc(title) + '</span></nav>' +
    '<h1>' + esc(title) + '</h1><p class="lead">' + esc(lead) + '</p>' +
    '<div ' + regionAttr + ' style="margin-top:32px"><div class="skeleton-grid">' +
    '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div></div></div>';
  return $('[' + regionAttr + ']', main);
}
function viewProducts(route, main, token) {
  var t = STR[route.lang];
  var region = listPage(route, main, token, t.navProducts, t.productsLead, 'data-products-region');
  loadInto(region, token, function () { return api('/api/orbit/catalog'); }, function (items) {
    var list = featuredFirst(items.filter(function (i) { return i.kind === 'physical'; }));
    return list.length ? '<div class="cards-grid">' + list.map(function (i) { return serviceCard(i, route); }).join('') + '</div>'
      : emptyStateHtml(t, route, t.productsEmpty);
  }, t, route, t.productsEmpty);
}
function viewSubscriptions(route, main, token) {
  var t = STR[route.lang];
  var region = listPage(route, main, token, t.subsTitle, t.subsLead, 'data-plans-region');
  loadInto(region, token, function () { return api('/api/orbit/plans'); }, function (items) {
    return '<div class="cards-grid">' + featuredFirst(items).map(function (pl) { return planCard(pl, route); }).join('') + '</div>';
  }, t, route, t.subsEmpty);
}
function contactFieldsHtml(t, idPrefix) {
  return '<div class="form-grid">' +
    fieldHtml({ id: idPrefix + '-name', name: 'name', type: 'text', label: t.name, required: true, autocomplete: 'name', value: client ? client.name || '' : '' }) +
    fieldHtml({ id: idPrefix + '-email', name: 'email', type: 'email', label: t.email, required: true, autocomplete: 'email', ltr: true, placeholder: 'name@example.com', value: client ? client.email || '' : '' }) +
    fieldHtml({ id: idPrefix + '-phone', name: 'phone', type: 'tel', label: t.phone, required: true, autocomplete: 'tel', ltr: true, placeholder: '+9665xxxxxxxx', value: client ? client.phone || '' : '' }) +
    fieldHtml({ id: idPrefix + '-company', name: 'company', type: 'text', label: t.company, optionalLabel: t.optional, autocomplete: 'organization' }) +
    '</div>';
}
function afterOrder(data, route, t) {
  var payUrl = safeUrl(data && data.payment_url);
  if (payUrl) { window.location.assign(payUrl); return; }
  var ref = (data && data.ref) || '';
  if (data && data.payment_error) {
    try { window.sessionStorage.setItem('orbit_flash_' + ref, t.paymentDisabledNote); } catch (e) { /* ignore */ }
  }
  var q = new URLSearchParams();
  q.set('status', (data && data.payment_status) || 'awaiting_payment');
  if (data && data.token) q.set('token', data.token);
  navigate(prefix(route.lang) + '/thanks/' + encodeURIComponent(ref) + '?' + q.toString());
}
function viewSubscribe(route, main, token) {
  var t = STR[route.lang], lang = route.lang;
  document.title = t.subscribeTitle + ' — ' + (config.site_name || 'NX Orbit');
  main.innerHTML = loadingHtml(t);
  api('/api/orbit/plans').then(function (data) {
    if (token !== renderToken) return;
    var plan = ((data && data.items) || []).filter(function (x) { return x.slug === route.slug; })[0];
    if (!plan) throw new Error('not-found');
    var name = localField(plan, 'name', lang);
    var paymentOff = configLoaded && config.payment_enabled === false;
    main.innerHTML = '<div class="container">' +
      '<nav class="breadcrumb" aria-label="breadcrumb"><a href="' + homePath(lang) + '" data-nav>' + esc(t.home) +
      '</a><span class="sep">/</span><a href="' + prefix(lang) + '/subscriptions" data-nav>' + esc(t.navSubscriptions) +
      '</a><span class="sep">/</span><span aria-current="page">' + esc(name) + '</span></nav>' +
      '<span class="eyebrow">' + esc(name) + '</span><h1>' + esc(t.subscribeTitle) + '</h1>' +
      '<p class="lead">' + esc(t.subscribeLead) + '</p>' +
      (paymentOff ? alertHtml('warn', t.paymentDisabledNote) : '') +
      '<form data-subscribe-form novalidate><div class="split">' +
      '<div class="panel"><h2 style="font-size:20px">' + esc(t.yourDetails) + '</h2>' +
        (client ? '' : '<p class="muted small">' + esc(t.guestNote) + ' <a href="' + prefix(lang) +
          '/login" data-nav>' + esc(t.navLogin) + '</a></p>') +
        '<div data-form-alert></div>' + contactFieldsHtml(t, 'sub') +
        '<div style="margin-top:16px">' +
        fieldHtml({ id: 'sub-requirements', name: 'requirements', type: 'textarea', label: t.requirements, optionalLabel: t.optional, hint: t.requirementsHint, full: true }) +
        '</div></div>' +
      '<aside class="panel sticky-box"><h2 style="font-size:20px">' + esc(t.orderSummary) + '</h2>' +
        planCard(plan, route) +
        '<p class="summary-note">' + esc(t.monthlyNote) + '</p>' +
        '<div style="margin-top:24px"><button type="submit" class="btn btn--gold btn--block" data-submit>' +
        esc(t.confirmSubscribe) + '</button></div>' +
      '</aside></div></form></div>';
    var form = $('[data-subscribe-form]', main);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      formAlert(form, 'error', '');
      if (!validateForm(form, t, contactSpec(t, false))) return;
      var btn = $('[data-submit]', form);
      setBusy(btn, true, t.sending, t.confirmSubscribe);
      api('/api/orbit/subscribe', { method: 'POST', body: {
        slug: plan.slug, name: form.elements.name.value.trim(), email: form.elements.email.value.trim(),
        phone: form.elements.phone.value.trim(), company: form.elements.company.value.trim(),
        requirements: form.elements.requirements.value.trim(), ref: affiliateRef(), lang: lang
      } }).then(function (data) { afterOrder(data, route, t); })
      .catch(function (err) { setBusy(btn, false, t.sending, t.confirmSubscribe); formAlert(form, 'error', errText(err, t)); });
    });
  }).catch(function (err) {
    if (token !== renderToken) return;
    main.innerHTML = '<div class="container"><div class="state-card">' + orbitMarkSvg('state-icon') +
      '<h1 style="font-size:32px">' + esc(t.serviceNotFoundTitle) + '</h1><p>' + esc(t.subsEmpty) + '</p>' +
      '<a class="btn btn--gold" href="' + prefix(lang) + '/subscriptions" data-nav>' + esc(t.navSubscriptions) + '</a></div></div>';
  });
}
function viewBooking(route, main, token) {
  var t = STR[route.lang];
  var region = listPage(route, main, token, t.bookingTitle, t.bookingLead, 'data-booking-region');
  loadInto(region, token, function () { return api('/api/orbit/booking-services'); }, function (items) {
    return '<div class="cards-grid">' + items.map(function (b) { return bookingCard(b, route); }).join('') + '</div>';
  }, t, route, t.bookingEmpty);
}
function riyadhTodayStr() {
  return new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
}
function viewBookingService(route, main, token) {
  var t = STR[route.lang], lang = route.lang;
  document.title = t.bookingTitle + ' — ' + (config.site_name || 'NX Orbit');
  main.innerHTML = loadingHtml(t);
  api('/api/orbit/booking-services').then(function (data) {
    if (token !== renderToken) return;
    var svc = ((data && data.items) || []).filter(function (x) { return x.slug === route.slug; })[0];
    if (!svc) throw new Error('not-found');
    var name = localField(svc, 'name', lang);
    var selected = null;
    var allBranches = (data && data.branches) || [];
    var branches = (svc.branch_ids && svc.branch_ids.length)
      ? allBranches.filter(function (b) { return svc.branch_ids.indexOf(b.id) !== -1; })
      : allBranches;
    var policy = (data && data.policy) || {};
    var payMode = svc.payment_mode || (Number(svc.price_amount) > 0 ? 'full' : 'none');
    var payReady = !data || data.payment_configured !== false;
    var finalPrice = svc.vat_included ? Number(svc.price_amount)
      : Math.round(Number(svc.price_amount) * 115) / 100;
    var dueAmount = payMode === 'deposit'
      ? (svc.deposit_amount != null ? Number(svc.deposit_amount)
        : Math.round(finalPrice * (svc.deposit_percent || 30)) / 100)
      : payMode === 'card_hold'
        ? (svc.hold_amount != null ? Number(svc.hold_amount) : finalPrice)
        : finalPrice;
    var payNote = payMode === 'deposit' ? t.payDeposit(money(dueAmount, 'SAR', lang))
      : payMode === 'card_hold' ? t.payHold(money(dueAmount, 'SAR', lang))
      : payMode === 'full' ? t.payFull : t.payNone;
    var payBlocked = payMode !== 'none' && !payReady;
    main.innerHTML = '<div class="container">' +
      '<nav class="breadcrumb" aria-label="breadcrumb"><a href="' + homePath(lang) + '" data-nav>' + esc(t.home) +
      '</a><span class="sep">/</span><a href="' + prefix(lang) + '/booking" data-nav>' + esc(t.navBooking) +
      '</a><span class="sep">/</span><span aria-current="page">' + esc(name) + '</span></nav>' +
      '<p>' + kindBadge('booking', t) + '</p><h1>' + esc(name) + '</h1>' +
      '<p class="lead">' + esc(localField(svc, 'description', lang) || t.bookingLead) + '</p>' +
      '<p class="muted">' + esc(t.durationMin(svc.duration_min)) + ' · ' +
        esc(Number(svc.price_amount) > 0 ? money(svc.price_amount, 'SAR', lang) : t.freeBooking) + ' · ' +
        esc(t.cancelFree(policy.refund_deadline_hours != null ? policy.refund_deadline_hours : svc.cancel_free_hours)) + '</p>' +
      '<p class="muted">' + esc(payNote) + ' · ' +
        esc(t.refundPolicy(policy.refund_deadline_hours ?? svc.cancel_free_hours,
          policy.refund_percent ?? 100, policy.late_refund_percent ?? 0)) + '</p>' +
      (payBlocked ? alertHtml('warn', t.payDisabled) : '') +
      '<form data-booking-form novalidate><div class="split">' +
      '<div class="panel"><div data-form-alert></div>' +
        '<div class="form-grid">' +
        (branches.length
          ? '<div class="field"><label for="bk-branch">' + esc(t.pickBranch) + '</label>' +
            '<select id="bk-branch" name="branch_id" required>' +
            branches.map(function (b) {
              var bn = localField(b, 'name', lang);
              var ba = localField(b, 'address', lang);
              return '<option value="' + esc(b.id) + '">' + esc(bn + (ba ? ' — ' + ba : '')) + '</option>';
            }).join('') + '</select></div>'
          : '') +
        fieldHtml({ id: 'bk-date', name: 'date', type: 'date', label: t.pickDate, required: true, value: riyadhTodayStr() }) +
        '</div>' +
        '<h2 style="font-size:20px;margin-top:24px">' + esc(t.pickTime) + '</h2>' +
        '<div data-slots><p class="muted">' + esc(t.slotsLoading) + '</p></div>' +
      '</div>' +
      '<aside class="panel sticky-box"><h2 style="font-size:20px">' + esc(t.yourDetails) + '</h2>' +
        contactFieldsHtml(t, 'bk') +
        '<div style="margin-top:16px">' +
        fieldHtml({ id: 'bk-notes', name: 'notes', type: 'textarea', label: t.bookingNotes, optionalLabel: t.optional, full: true }) +
        '</div>' +
        '<p class="summary-note">' + esc(data && data.whatsapp_configured ? t.reminderWhatsapp
          : (data && data.mail_configured) || config.mail_configured ? t.reminderEmail : t.reminderNone) + '</p>' +
        '<div style="margin-top:24px"><button type="submit" class="btn btn--gold btn--block" data-submit' +
        (payBlocked ? ' disabled aria-disabled="true" title="' + esc(t.payDisabled) + '"' : '') + '>' +
        esc(t.confirmBooking) + '</button></div>' +
      '</aside></div></form></div>';
    var form = $('[data-booking-form]', main);
    var dateInput = form.elements.date;
    dateInput.min = riyadhTodayStr();
    var slotsBox = $('[data-slots]', main);
    function loadSlots() {
      selected = null;
      slotsBox.innerHTML = '<p class="muted">' + esc(t.slotsLoading) + '</p>';
      var branchSel = form.elements.branch_id;
      api('/api/orbit/booking-services/' + encodeURIComponent(svc.slug) + '/slots?date=' +
        encodeURIComponent(dateInput.value) +
        (branchSel && branchSel.value ? '&branch_id=' + encodeURIComponent(branchSel.value) : '')
      ).then(function (data) {
        if (token !== renderToken) return;
        var slots = (data && data.slots) || [];
        if (!slots.length) { slotsBox.innerHTML = '<p class="muted">' + esc(t.dayClosed) + '</p>'; return; }
        slotsBox.innerHTML = '<div class="slot-grid" role="group" aria-label="' + esc(t.pickTime) + '">' +
          slots.map(function (sl) {
            return '<button type="button" class="slot-btn" data-slot="' + esc(sl.time) + '" aria-pressed="false"' +
              (sl.available ? '' : ' disabled') + '>' + esc(sl.time) +
              '<small>' + esc(sl.available ? t.slotLeft(sl.remaining) : (sl.past ? t.slotPast : t.slotFull)) + '</small></button>';
          }).join('') + '</div>';
        $all('[data-slot]', slotsBox).forEach(function (btn) {
          btn.addEventListener('click', function () {
            selected = btn.getAttribute('data-slot');
            $all('[data-slot]', slotsBox).forEach(function (b) {
              b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
            });
          });
        });
      }).catch(function (err) {
        slotsBox.innerHTML = alertHtml('error', errText(err, t));
      });
    }
    dateInput.addEventListener('change', loadSlots);
    if (form.elements.branch_id) form.elements.branch_id.addEventListener('change', loadSlots);
    loadSlots();
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      formAlert(form, 'error', '');
      if (!validateForm(form, t, contactSpec(t, false))) return;
      if (!selected) { formAlert(form, 'error', t.errSlot); return; }
      var btn = $('[data-submit]', form);
      setBusy(btn, true, t.sending, t.confirmBooking);
      api('/api/orbit/bookings', { method: 'POST', body: {
        slug: svc.slug, date: dateInput.value, time: selected,
        branch_id: form.elements.branch_id ? Number(form.elements.branch_id.value) : undefined,
        name: form.elements.name.value.trim(), email: form.elements.email.value.trim(),
        phone: form.elements.phone.value.trim(), notes: form.elements.notes.value.trim(), ref: affiliateRef(), lang: lang
      } }).then(function (data) {
        if (safeUrl(data && data.payment_url)) { window.location.assign(data.payment_url); return; }
        main.innerHTML = '<div class="container"><div class="panel" style="max-width:760px;margin-inline:auto;text-align:center">' +
          orbitMarkSvg('state-icon') + '<h1 style="font-size:32px">' + esc(t.bookingSuccess) + '</h1>' +
          '<p class="lead">' + esc(name) + '</p>' +
          '<p>' + esc(t.bookingWhen) + ': <strong>' + esc(data.date) + ' ' + esc(data.time) + '</strong></p>' +
          (data.branch ? '<p>' + esc(t.branchLabel) + ': <strong>' +
            esc(localField(data.branch, 'name', lang)) + '</strong></p>' : '') +
          (data.status === 'cancelled' ? alertHtml('warn', t.holdFailed) : '') +
          '<p>' + esc(t.refLabel) + ': <span class="ref-chip">' + esc(data.ref) + '</span></p>' +
          (data.payment_error ? alertHtml('warn', t.paymentDisabledNote) : '') +
          '<p class="muted">' + esc(data.reminder === 'whatsapp' ? t.reminderWhatsapp
            : data.reminder === 'email' ? t.reminderEmail : t.reminderNone) + '</p>' +
          '<div style="display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin-top:24px">' +
          '<a class="btn btn--gold" href="' + homePath(lang) + '" data-nav>' + esc(t.backHome) + '</a>' +
          (client ? '<a class="btn btn--ghost" href="' + prefix(lang) + '/account" data-nav>' + esc(t.navAccount) + '</a>' : '') +
          '</div></div></div>';
        window.scrollTo({ top: 0 });
      }).catch(function (err) {
        setBusy(btn, false, t.sending, t.confirmBooking);
        formAlert(form, 'error', errText(err, t));
        if (err && err.status === 409) loadSlots();
      });
    });
  }).catch(function () {
    if (token !== renderToken) return;
    main.innerHTML = '<div class="container"><div class="state-card">' + orbitMarkSvg('state-icon') +
      '<h1 style="font-size:32px">' + esc(t.serviceNotFoundTitle) + '</h1><p>' + esc(t.bookingEmpty) + '</p>' +
      '<a class="btn btn--gold" href="' + prefix(lang) + '/booking" data-nav>' + esc(t.navBooking) + '</a></div></div>';
  });
}
function viewAuth(route, main, mode) {
  var t = STR[route.lang], lang = route.lang;
  var isRegister = mode === 'register';
  document.title = (isRegister ? t.registerTitle : t.loginTitle) + ' — ' + (config.site_name || 'NX Orbit');
  if (client) { navigate(prefix(lang) + '/account'); return; }
  main.innerHTML = '<div class="container"><div class="panel auth-panel">' +
    '<div style="text-align:center">' + orbitMarkSvg('state-icon') +
    '<h1 style="font-size:32px">' + esc(isRegister ? t.registerTitle : t.loginTitle) + '</h1>' +
    '<p class="muted">' + esc(isRegister ? t.registerLead : t.loginLead) + '</p></div>' +
    '<form data-auth-form novalidate><div data-form-alert></div><div class="form-grid">' +
    (isRegister ? fieldHtml({ id: 'au-name', name: 'name', type: 'text', label: t.name, required: true, autocomplete: 'name', full: true }) : '') +
    fieldHtml({ id: 'au-email', name: 'email', type: 'email', label: t.email, required: true, autocomplete: 'email', ltr: true, placeholder: 'name@example.com', full: true }) +
    (isRegister ? fieldHtml({ id: 'au-phone', name: 'phone', type: 'tel', label: t.phone, optionalLabel: t.optional, autocomplete: 'tel', ltr: true, placeholder: '+9665xxxxxxxx', full: true }) : '') +
    fieldHtml({ id: 'au-password', name: 'password', type: 'password', label: t.password, required: true,
      autocomplete: isRegister ? 'new-password' : 'current-password', hint: isRegister ? t.passwordHint : '', full: true }) +
    '</div><div style="margin-top:24px"><button type="submit" class="btn btn--gold btn--block" data-submit>' +
    esc(isRegister ? t.registerBtn : t.loginBtn) + '</button></div></form>' +
    '<p class="muted" style="text-align:center;margin-top:16px">' +
    esc(isRegister ? t.haveAccount : t.noAccount) + ' <a href="' + prefix(lang) +
    (isRegister ? '/login' : '/register') + '" data-nav>' + esc(isRegister ? t.navLogin : t.navRegister) + '</a></p>' +
    '</div></div>';
  var form = $('[data-auth-form]', main);
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    formAlert(form, 'error', '');
    var spec = [{ name: 'email', required: true, pattern: EMAIL_RE, message: t.errEmail },
      { name: 'password', required: true, message: t.errPassword }];
    if (isRegister) spec.unshift({ name: 'name', required: true, message: t.errName });
    if (!validateForm(form, t, spec)) return;
    if (isRegister && form.elements.password.value.length < 8) {
      formAlert(form, 'error', t.errPassword); return;
    }
    var btn = $('[data-submit]', form);
    setBusy(btn, true, t.sending, isRegister ? t.registerBtn : t.loginBtn);
    var body = { email: form.elements.email.value.trim(), password: form.elements.password.value };
    if (isRegister) { body.name = form.elements.name.value.trim(); body.phone = form.elements.phone.value.trim(); }
    api('/api/orbit/auth/' + (isRegister ? 'register' : 'login'), { method: 'POST', body: body })
      .then(function (data) {
        client = data.client || null;
        renderChrome(parseRoute());
        navigate(prefix(lang) + '/account');
      }).catch(function (err) {
        setBusy(btn, false, t.sending, isRegister ? t.registerBtn : t.loginBtn);
        formAlert(form, 'error', errText(err, t));
      });
  });
}
function fmtDate(v, lang) {
  if (!v) return '';
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-GB',
      { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Riyadh' }).format(new Date(v));
  } catch (e) { return String(v); }
}
function viewAccount(route, main, token) {
  var t = STR[route.lang], lang = route.lang;
  document.title = t.accountTitle + ' — ' + (config.site_name || 'NX Orbit');
  if (!client && !authChecked) { main.innerHTML = loadingHtml(t); return; }
  if (!client) { navigate(prefix(lang) + '/login'); return; }
  main.innerHTML = loadingHtml(t);
  api('/api/orbit/account').then(function (data) {
    if (token !== renderToken) return;
    client = data.client || client;
    var orders = data.orders || [], subs = data.subscriptions || [], bookings = data.bookings || [];
    function orderItem(o) {
      var fkey = String(o.fulfillment_status || '').toLowerCase();
      var flabel = (o.item_kind === 'physical' && t.fulfillmentPhysical[fkey]) || t.fulfillment[fkey] || o.fulfillment_status;
      return '<article class="account-item"><div class="account-item-head">' +
        '<strong>' + esc((lang === 'ar' ? o.names_ar : o.names_en) || o.names_ar || o.ref) + '</strong>' +
        kindBadge(o.item_kind, t) + '</div>' +
        '<p class="muted small">' + esc(t.orderRef) + ': <span class="ref-chip">' + esc(o.ref) + '</span> · ' +
        esc(t.orderedOn) + ' ' + esc(fmtDate(o.created_at, lang)) + '</p>' +
        '<p>' + statusBadge(o.paid ? 'paid' : 'awaiting', t) +
        ' <span class="badge badge--neutral">' + esc(flabel) + '</span></p>' +
        '<p><strong>' + esc(money(o.total, o.currency, lang)) + '</strong>' +
        (o.shipping_fee > 0 ? ' <span class="muted small">(' + esc(t.shippingFee) + ' ' +
          esc(money(o.shipping_fee, o.currency, lang)) + ')</span>' : '') + '</p></article>';
    }
    function subItem(x) {
      return '<article class="account-item"><div class="account-item-head">' +
        '<strong>' + esc((lang === 'ar' ? x.name_ar : x.name_en) || x.name_ar || x.ref) + '</strong>' +
        kindBadge('subscription', t) + '</div>' +
        '<p class="muted small">' + esc(t.orderRef) + ': <span class="ref-chip">' + esc(x.ref) + '</span></p>' +
        '<p><span class="badge ' + (x.status === 'active' ? 'badge--paid' : 'badge--awaiting') + '">' +
        esc(t.subStatus[x.status] || x.status) + '</span></p>' +
        '<p><strong>' + esc(money(x.total, x.currency, lang)) + '</strong> <span class="per-month">' + esc(t.perMonth) + '</span>' +
        (x.current_period_end ? ' <span class="muted small">' + esc(t.periodUntil) + ' ' +
          esc(fmtDate(x.current_period_end, lang)) + '</span>' : '') + '</p></article>';
    }
    function bookingItem(b) {
      return '<article class="account-item"><div class="account-item-head">' +
        '<strong>' + esc((lang === 'ar' ? b.name_ar : b.name_en) || b.name_ar || '') + '</strong>' +
        kindBadge('booking', t) + '</div>' +
        (b.ref ? '<p class="muted small">' + esc(t.refLabel) + ': <span class="ref-chip">' + esc(b.ref) + '</span></p>' : '') +
        '<p>' + esc(t.bookingWhen) + ': <strong>' + esc(fmtDate(b.starts_at, lang)) + '</strong></p>' +
        '<p><span class="badge ' + (b.status === 'confirmed' ? 'badge--paid' : 'badge--neutral') + '">' +
        esc(t.bookingStatus[b.status] || b.status) + '</span></p></article>';
    }
    var nothing = !orders.length && !subs.length && !bookings.length;
    main.innerHTML = '<div class="container">' +
      '<div style="display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:space-between">' +
      '<div><h1>' + esc(t.accountTitle) + '</h1><p class="lead">' + esc(client.name || '') +
      ' · <span dir="ltr">' + esc(client.email) + '</span></p></div>' +
      '<button type="button" class="btn btn--ghost" data-logout>' + esc(t.logout) + '</button></div>' +
      (nothing ? '<div class="state-card">' + orbitMarkSvg('state-icon') + '<p>' + esc(t.accountEmpty) + '</p>' +
        '<a class="btn btn--gold" href="' + homePath(lang) + '" data-nav>' + esc(t.heroCtaServices) + '</a></div>' : '') +
      (orders.length ? '<section class="section"><h2>' + esc(t.accountOrders) + '</h2><div class="account-list">' +
        orders.map(orderItem).join('') + '</div></section>' : '') +
      (subs.length ? '<section class="section"><h2>' + esc(t.accountSubs) + '</h2><div class="account-list">' +
        subs.map(subItem).join('') + '</div></section>' : '') +
      (bookings.length ? '<section class="section"><h2>' + esc(t.accountBookings) + '</h2><div class="account-list">' +
        bookings.map(bookingItem).join('') + '</div></section>' : '') +
      '</div>';
    var logoutBtn = $('[data-logout]', main);
    if (logoutBtn) logoutBtn.addEventListener('click', function () {
      api('/api/orbit/auth/logout', { method: 'POST', body: {} }).catch(function () {}).then(function () {
        client = null; renderChrome(parseRoute()); navigate(homePath(lang));
      });
    });
  }).catch(function (err) {
    if (token !== renderToken) return;
    if (err && err.status === 401) { client = null; navigate(prefix(lang) + '/login'); return; }
    main.innerHTML = '<div class="container"><div class="state-card state-card--error">' +
      orbitMarkSvg('state-icon') + '<h1 style="font-size:32px">' + esc(t.loadErrorTitle) + '</h1>' +
      '<p>' + esc(errText(err, t)) + '</p></div></div>';
  });
}


/* First-party visit beacon: feeds dashboard statistics (visits table).
   Same-origin POST /t/e; server filters bots and honours opt-out/GPC. */
var lastBeaconPath = null;
function sendBeacon() {
  try {
    var path = window.location.pathname;
    if (path === lastBeaconPath) return;
    lastBeaconPath = path;
    var body = JSON.stringify({ type: 'page_view', path: path,
      query: window.location.search.slice(1), referrer: document.referrer || '',
      title: document.title || '' });
    if (navigator.sendBeacon) {
      navigator.sendBeacon('/t/e', new Blob([body], { type: 'application/json' }));
    } else {
      fetch('/t/e', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: body, keepalive: true, credentials: 'same-origin' }).catch(function () {});
    }
    /* Tenant statistics beacon: this store's own visits (panel overview). */
    var visitorId = null;
    try {
      visitorId = window.localStorage.getItem('orbit_visitor');
      if (!visitorId && window.crypto && crypto.randomUUID) {
        visitorId = crypto.randomUUID();
        window.localStorage.setItem('orbit_visitor', visitorId);
      }
    } catch (e) { /* private mode: visit still counts, visitor unknown */ }
    var q = new URLSearchParams(window.location.search);
    api('/api/orbit/visit', { method: 'POST', body: { path: path, visitor_id: visitorId,
      title: document.title || undefined,
      utm_source: q.get('utm_source') || undefined, utm_medium: q.get('utm_medium') || undefined,
      utm_campaign: q.get('utm_campaign') || undefined, utm_content: q.get('utm_content') || undefined,
      utm_term: q.get('utm_term') || undefined } }).catch(function () {});
  } catch (e) { /* tracking must never break the storefront */ }
}

/* ---------------- router / boot ---------------- */
function render() {
  sendBeacon();
  var route = parseRoute();
  var token = ++renderToken;
  renderChrome(route);
  var main = $('#main');
  if (!main) return;
  var custom = null;
  try { custom = customPageFor(route); } catch (e) { custom = null; }
  if (custom) {
    try { viewCustomPage(route, main, token, custom); }
    catch (e) { custom = null; }
  }
  if (custom) { /* rendered above */ }
  else if (route.page === 'home') viewHome(route, main, token);
  else if (route.page === 'sector') viewSector(route, main, token);
  else if (route.page === 'service') viewService(route, main, token);
  else if (route.page === 'checkout') viewCheckout(route, main, token);
  else if (route.page === 'inquiry') viewInquiry(route, main);
  else if (route.page === 'tenant-form') viewTenantForm(route, main, token);
  else if (route.page === 'products') viewProducts(route, main, token);
  else if (route.page === 'subscriptions') viewSubscriptions(route, main, token);
  else if (route.page === 'subscribe') viewSubscribe(route, main, token);
  else if (route.page === 'booking') viewBooking(route, main, token);
  else if (route.page === 'booking-service') viewBookingService(route, main, token);
  else if (route.page === 'login') viewAuth(route, main, 'login');
  else if (route.page === 'register') viewAuth(route, main, 'register');
  else if (route.page === 'account') viewAccount(route, main, token);
  else if (route.page === 'blog') viewBlog(route, main, token);
  else if (route.page === 'blog-article') viewBlogArticle(route, main, token);
  else if (route.page === 'thanks') viewThanks(route, main, token);
  else if (route.page === 'pay') viewPay(route, main, token);
  else viewNotFound(route, main);
  tdWatchMain(main);
  tdEnhance(main);
}
document.addEventListener('click', function (e) {
  var link = e.target.closest ? e.target.closest('a[data-nav]') : null;
  if (!link) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  var href = link.getAttribute('href');
  if (!href || href.charAt(0) !== '/') return;
  e.preventDefault();
  var current = window.location.pathname + window.location.search;
  if (href === current) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  navigate(href);
});
window.addEventListener('popstate', function () { render(); });
/* Platform section anchors (#modules, #sectors, #reputation, #saas-plans,
   #faq): same-page links smooth-scroll and close the mobile menu instead
   of re-rendering the SPA. */
document.addEventListener('click', function (e) {
  var link = e.target.closest ? e.target.closest('a[href*="#"]') : null;
  if (!link) return;
  var href = link.getAttribute('href') || '';
  var m = /#(modules|sectors|reputation|saas-plans|faq)$/.exec(href);
  if (!m) return;
  var nav = $('[data-primary-nav]');
  if (nav) nav.classList.remove('open');
  var toggle = $('[data-menu-toggle]');
  if (toggle) toggle.setAttribute('aria-expanded', 'false');
  var el = document.getElementById(m[1]);
  var samePage = href.charAt(0) === '#' ||
    href.split('#')[0] === window.location.pathname;
  if (el && samePage) {
    e.preventDefault();
    window.history.pushState({}, '', href);
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
});
var menuToggle = $('[data-menu-toggle]');
if (menuToggle) {
  menuToggle.addEventListener('click', function () {
    var nav = $('[data-primary-nav]');
    if (!nav) return;
    var open = nav.classList.toggle('open');
    menuToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
}
function applyBrand() {
  var store = storeCfg();
  var brand = store.brand || {};
  var root = document.documentElement;
  function setVar(name, value) {
    if (value) root.style.setProperty(name, value); else root.style.removeProperty(name);
  }
  setVar('--gold', brand.primary || '');
  setVar('--accent-b', brand.primary || '');
  setVar('--teal', brand.secondary || '');
  setVar('--gold-strong', brand.accent || '');
  var radius = { sm: ['8px', '8px'], md: ['16px', '12px'], lg: ['24px', '16px'] }[brand.radius] || ['16px', '12px'];
  root.style.setProperty('--radius', radius[0]);
  root.style.setProperty('--radius-sm', radius[1]);
  // Tajawal for all typography (Waleed 2026-12-28); legacy brand.font
  // values (system/segoe/tahoma/serif) all resolve to Tajawal.
  root.style.setProperty('--font', '"Tajawal","Segoe UI",Tahoma,"Noto Sans Arabic",Arial,sans-serif');
  root.style.setProperty('--font-display', '"Tajawal","Segoe UI",Tahoma,"Noto Sans Arabic",Arial,sans-serif');
  var site = store.site || {};
  var lang = parseRoute().lang;
  var tn = tenantCfg();
  if (tn) {
    config.site_name = tn.name || config.site_name;
    var tb = tn.branding || {};
    if (tb.primary) { setVar('--gold', tb.primary); setVar('--accent-b', tb.primary); }
    brand = { logo_url: tb.logo_url || '' };
  } else if (!tenantPage()) {
    config.site_name = (lang === 'ar' ? site.name_ar : site.name_en) || site.name_ar || 'NX Orbit';
  }
  var tagline = $('[data-brand-tagline]');
  if (tagline) tagline.textContent = tenantPage() ? tenantTagline(lang)
    : ((lang === 'ar' ? site.tagline_ar : site.tagline_en) || STR[lang].tagline);
  if (brand.logo_url) {
    $all('.brand-mark').forEach(function (svg) {
      var img = document.createElement('img');
      img.src = brand.logo_url; img.alt = config.site_name; img.className = 'brand-mark';
      img.style.objectFit = 'contain';
      svg.parentNode.replaceChild(img, svg);
    });
  }
}
render();
api('/api/session-status').then(function (data) {
  sessionState = data || null;
  renderChrome(parseRoute());
}).catch(function () {});
api('/api/orbit/auth/me').then(function (data) {
  client = (data && data.client) || null;
  authChecked = true;
  renderChrome(parseRoute());
  var page = parseRoute().page;
  if (page === 'account' || page === 'login' || page === 'register') render();
}).catch(function () { authChecked = true; });
api('/api/orbit/config').then(function (data) {
  if (data && typeof data === 'object') {
    if (data.blog_url !== undefined) config.blog_url = data.blog_url;
    if (data.site_name) config.site_name = data.site_name;
    if (data.payment_enabled !== undefined) config.payment_enabled = data.payment_enabled;
    if (data.payment_mode !== undefined) config.payment_mode = data.payment_mode;
    if (data.theme) { config.theme = data.theme; applyTheme(data.theme); }
    if (data.shipping_flat !== undefined) config.shipping_flat = data.shipping_flat;
    if (data.contact_email !== undefined) config.contact_email = data.contact_email;
    if (data.mail_configured !== undefined) config.mail_configured = data.mail_configured;
    if (data.store) config.store = data.store;
    if (data.tenant !== undefined) config.tenant = data.tenant;
    if (tenantCfg()) config.contact_email = tenantSettings().contact_email || null;
  }
  configLoaded = true;
  applyBrand();
  /* Re-render once with the real store settings (modules/sections/hero),
     unless the visitor is mid-form on a checkout-like page. */
  var page = parseRoute().page;
  if (['home', 'products', 'subscriptions', 'booking'].indexOf(page) !== -1 ||
      customPageFor(parseRoute())) render();
  else renderChrome(parseRoute());
  /* Insert the payment-disabled note into an already-rendered checkout
     without re-rendering (which would wipe anything the user typed). */
  var route = parseRoute();
  if (route.page === 'checkout' && config.payment_enabled === false && !$('[data-payment-note]')) {
    var form = $('[data-checkout-form]');
    if (form) {
      var note = document.createElement('div');
      note.setAttribute('data-payment-note', '');
      note.innerHTML = alertHtml('warn', STR[route.lang].paymentDisabledNote);
      form.parentNode.insertBefore(note, form);
    }
  }
}).catch(function () {
  configLoaded = true;
  renderChrome(parseRoute());
});
