'use strict';
/* NX Orbit storefront — vanilla JS, client-side routing, API per contract.
   Routes: /  /en/  /services/:slug  /en/services/:slug  /checkout/:slug
   /en/checkout/:slug  /inquiry  /en/inquiry  /thanks/:ref  /en/thanks/:ref
   /pay-order/:ref?token=  (also accepted under /en/) */

var VAT_RATE = 0.15; /* Saudi VAT, used only for the live estimate; server total is authoritative. */
var config = { blog_url: null, site_name: 'NX Orbit', payment_enabled: null, payment_mode: null };
var configLoaded = false;
var renderToken = 0;

/* ---------------- i18n ---------------- */
var STR = {
  ar: {
    dir: 'rtl', langName: 'English', otherLang: 'en',
    skip: 'تخطَّ إلى المحتوى', menu: 'القائمة', admin: 'دخول اللوحة',
    tagline: 'متجر الخدمات الرقمية', navLabel: 'التنقل الرئيسي',
    navHome: 'الرئيسية', navServices: 'الخدمات', navBlog: 'المدونة', navInquiry: 'استفسار',
    titleHome: 'NX Orbit — متجر الخدمات الرقمية',
    heroEyebrow: 'خدمات رقمية بسعر واضح من البداية',
    heroTitleA: 'خدمتك الرقمية…', heroTitleB: 'في مدارٍ', heroTitleC: 'واضح',
    heroLead: 'اختر الخدمة، راجع سعرها وإضافاتها ومدة تسليمها، ثم اطلب وادفع وتابع طلبك خطوة بخطوة — بدون غموض وبدون مفاجآت.',
    heroCtaServices: 'تصفح الخدمات', heroCtaInquiry: 'عندك احتياج خاص؟ استفسر',
    heroPoint1: 'سعر معلن قبل الطلب', heroPoint2: 'مدة تسليم محددة لكل خدمة', heroPoint3: 'متابعة برقم مرجعي لطلبك',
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
    fulfillment: {
      new: 'جديد', pending: 'بانتظار البدء', in_progress: 'قيد التنفيذ', processing: 'قيد التنفيذ',
      delivered: 'تم التسليم', completed: 'مكتمل', cancelled: 'ملغي', canceled: 'ملغي'
    }
  },
  en: {
    dir: 'ltr', langName: 'العربية', otherLang: 'ar',
    skip: 'Skip to content', menu: 'Menu', admin: 'Dashboard login',
    tagline: 'Digital services store', navLabel: 'Primary navigation',
    navHome: 'Home', navServices: 'Services', navBlog: 'Blog', navInquiry: 'Inquiry',
    titleHome: 'NX Orbit — Digital Services Store',
    heroEyebrow: 'Digital services with clear pricing from the start',
    heroTitleA: 'Your digital service…', heroTitleB: 'in a clear', heroTitleC: 'orbit',
    heroLead: 'Pick a service, review its price, add-ons and delivery time, then order, pay and track your request step by step — no ambiguity, no surprises.',
    heroCtaServices: 'Browse services', heroCtaInquiry: 'Have a custom need? Ask us',
    heroPoint1: 'Price published before you order', heroPoint2: 'A set delivery time per service', heroPoint3: 'Track with your order reference',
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
    fulfillment: {
      new: 'New', pending: 'Pending start', in_progress: 'In progress', processing: 'In progress',
      delivered: 'Delivered', completed: 'Completed', cancelled: 'Cancelled', canceled: 'Cancelled'
    }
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
  if (seg.length === 1 && seg[0] === 'inquiry') return { lang: lang, page: 'inquiry', query: query };
  if (seg.length === 2 && seg[0] === 'thanks') return { lang: lang, page: 'thanks', ref: seg[1], query: query };
  if (seg.length === 2 && seg[0] === 'pay-order') return { lang: lang, page: 'pay', ref: seg[1], query: query };
  return { lang: lang, page: 'notfound', query: query };
}
function prefix(lang) { return lang === 'en' ? '/en' : ''; }
function homePath(lang) { return lang === 'en' ? '/en/' : '/'; }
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
  if (route.lang === 'en') {
    var stripped = path.slice(3) || '/';
    return stripped + search;
  }
  return '/en' + (path === '/' ? '/' : path) + search;
}
function renderChrome(route) {
  var t = STR[route.lang];
  document.documentElement.lang = route.lang;
  document.documentElement.dir = t.dir;
  var skip = $('[data-i18n-skip]'); if (skip) skip.textContent = t.skip;
  var menuLabel = $('[data-menu-label]'); if (menuLabel) menuLabel.textContent = t.menu;
  var tagline = $('[data-brand-tagline]'); if (tagline) tagline.textContent = t.tagline;
  var siteName = $('[data-site-name]'); if (siteName) siteName.textContent = config.site_name || 'NX Orbit';
  var brand = $('[data-brand-link]'); if (brand) brand.setAttribute('href', homePath(route.lang));
  var admin = $('[data-admin-link]'); if (admin) admin.textContent = t.admin;
  var langSwitch = $('[data-lang-switch]');
  if (langSwitch) {
    langSwitch.textContent = t.langName;
    langSwitch.setAttribute('href', otherLangPath(route));
    langSwitch.setAttribute('hreflang', t.otherLang);
    langSwitch.setAttribute('lang', t.otherLang);
  }
  var nav = $('[data-primary-nav]');
  if (nav) {
    nav.setAttribute('aria-label', t.navLabel);
    var blog = safeUrl(config.blog_url); if (blog && route.lang === 'en') blog = blog.replace('/ar/blog', '/en/blog');
    var items = [
      { href: homePath(route.lang), label: t.navHome, current: route.page === 'home', nav: true },
      { href: homePath(route.lang) + '#services', label: t.navServices, current: route.page === 'service' || route.page === 'checkout', nav: true }
    ];
    if (blog) items.push({ href: blog, label: t.navBlog, current: false, external: true });
    items.push({ href: prefix(route.lang) + '/inquiry', label: t.navInquiry, current: route.page === 'inquiry', nav: true });
    nav.innerHTML = items.map(function (i) {
      return '<a href="' + esc(i.href) + '"' + (i.nav ? ' data-nav' : '') +
        (i.external ? ' target="_blank" rel="noopener"' : '') +
        (i.current ? ' aria-current="page"' : '') + '>' + esc(i.label) + '</a>';
    }).join('');
    nav.classList.remove('open');
    var toggle = $('[data-menu-toggle]');
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
  }
  var footer = $('[data-site-footer]');
  if (footer) {
    var blogUrl = safeUrl(config.blog_url); if (blogUrl && route.lang === 'en') blogUrl = blogUrl.replace('/ar/blog', '/en/blog');
    var year = new Date().getFullYear();
    footer.innerHTML =
      '<div class="container footer-inner">' +
        '<div class="footer-brand"><strong>' + esc(config.site_name || 'NX Orbit') + '</strong>' +
        '<p>' + esc(t.footerAbout) + '</p></div>' +
        '<div class="footer-col"><h3>' + esc(t.footerStore) + '</h3><ul>' +
          '<li><a href="' + homePath(route.lang) + '" data-nav>' + esc(t.navHome) + '</a></li>' +
          '<li><a href="' + homePath(route.lang) + '#services" data-nav>' + esc(t.navServices) + '</a></li>' +
          '<li><a href="' + prefix(route.lang) + '/inquiry" data-nav>' + esc(t.navInquiry) + '</a></li>' +
        '</ul></div>' +
        '<div class="footer-col"><h3>' + esc(t.footerMore) + '</h3><ul>' +
          (blogUrl ? '<li><a href="' + esc(blogUrl) + '" target="_blank" rel="noopener">' + esc(t.navBlog) + '</a></li>' : '') +
          '<li><a href="/admin">' + esc(t.admin) + '</a></li>' +
          '<li><a href="' + esc(otherLangPath(route)) + '" data-nav lang="' + t.otherLang + '">' + esc(t.langName) + '</a></li>' +
        '</ul></div>' +
      '</div>' +
      '<div class="container footer-bottom"><span>' + esc(t.footerRights(year, config.site_name || 'NX Orbit')) + '</span>' +
      '<span>' + esc(t.footerNote) + '</span></div>';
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
function computeTotals(item, qty, addonIds) {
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
  return { unit: unit, addons: addons, addonsUnit: addonsUnit, subtotal: subtotal, vat: vat, total: total };
}
function summaryHtml(item, qty, addonIds, t, lang) {
  var c = computeTotals(item, qty, addonIds);
  var cur = item.currency || 'SAR';
  var lines = '<li><span>' + esc(localField(item, 'name', lang)) + ' × ' + qty + '</span><strong>' +
    esc(money(c.unit * qty, cur, lang)) + '</strong></li>';
  c.addons.forEach(function (a) {
    lines += '<li><span>+ ' + esc(localField(a, 'name', lang)) + ' × ' + qty + '</span><strong>' +
      esc(money((Number(a.price_amount) || 0) * qty, cur, lang)) + '</strong></li>';
  });
  lines += '<li><span>' + esc(t.subtotal) + '</span><strong>' + esc(money(c.subtotal, cur, lang)) + '</strong></li>';
  lines += '<li><span>' + esc(t.vat) + '</span><strong>' + esc(money(c.vat, cur, lang)) + '</strong></li>';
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
function heroVisual(t) {
  return '<div class="hero-visual" aria-hidden="true"><div class="orbit-stage">' +
    '<svg class="orbit-svg" viewBox="0 0 440 440" focusable="false">' +
    '<defs><radialGradient id="coreGrad" cx="38%" cy="34%" r="80%">' +
    '<stop offset="0%" stop-color="#ffe9b0"></stop><stop offset="55%" stop-color="#e9c46a"></stop>' +
    '<stop offset="100%" stop-color="#b98a2e"></stop></radialGradient></defs>' +
    '<circle class="orbit-ring orbit-ring--dash" cx="220" cy="220" r="196"></circle>' +
    '<g class="orbit-spin"><ellipse class="orbit-ring" cx="220" cy="220" rx="196" ry="82" transform="rotate(-24 220 220)"></ellipse>' +
    '<circle class="orbit-node" cx="392" cy="146" r="8"></circle></g>' +
    '<g class="orbit-spin orbit-spin--rev"><ellipse class="orbit-ring orbit-ring--gold" cx="220" cy="220" rx="158" ry="66" transform="rotate(38 220 220)"></ellipse>' +
    '<circle class="orbit-node orbit-node--gold" cx="96" cy="300" r="7"></circle></g>' +
    '<circle class="orbit-ring" cx="220" cy="220" r="104"></circle>' +
    '<circle class="orbit-node orbit-node--white" cx="220" cy="116" r="5"></circle>' +
    '<circle class="orbit-core" cx="220" cy="220" r="42"></circle>' +
    '</svg>' +
    '<div class="hero-card hero-card--a"><span class="tag">' + esc(t.heroCardATag) + '</span><strong>' +
    esc(t.heroCardATitle) + '</strong><span>' + esc(t.heroCardABody) + '</span></div>' +
    '<div class="hero-card hero-card--b"><span class="tag">' + esc(t.heroCardBTag) + '</span><strong>' +
    esc(t.heroCardBTitle) + '</strong><span>' + esc(t.heroCardBBody) + '</span></div>' +
    '</div></div>';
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
  var delivery = item.delivery_days != null && Number(item.delivery_days) > 0
    ? '<span>' + esc(t.deliveryIn(Number(item.delivery_days))) + '</span>' : '';
  return '<article class="service-card">' +
    '<div class="service-card-media">' + media + '</div>' +
    '<div class="service-card-body">' +
      '<h3><a href="' + detailHref + '" data-nav>' + esc(name) + '</a></h3>' +
      (summary ? '<p class="service-summary">' + esc(summary) + '</p>' : '<p class="service-summary"></p>') +
      '<div class="service-meta">' + delivery + '</div>' +
      '<div class="service-price-row"><span class="price">' + esc(money(item.price_amount, item.currency, lang)) + '</span>' +
      '<span class="price-note">' + esc(item.vat_included ? t.vatIncluded : t.vatExcluded) + '</span></div>' +
      '<div class="service-card-actions">' +
        '<a class="btn btn--gold" href="' + checkoutHref + '" data-nav>' + esc(t.orderNow) + '</a>' +
        '<a class="btn btn--ghost" href="' + detailHref + '" data-nav>' + esc(t.details) + '</a>' +
      '</div>' +
    '</div></article>';
}
function viewHome(route, main, token) {
  var t = STR[route.lang], lang = route.lang;
  document.title = t.titleHome;
  main.innerHTML = '<div class="container">' +
    '<section class="hero"><div>' +
      '<span class="eyebrow">' + esc(t.heroEyebrow) + '</span>' +
      '<h1>' + esc(t.heroTitleA) + '<br><span class="accent">' + esc(t.heroTitleB) + '</span> ' +
      '<span class="accent-teal">' + esc(t.heroTitleC) + '</span></h1>' +
      '<p class="lead">' + esc(t.heroLead) + '</p>' +
      '<div class="hero-actions">' +
        '<a class="btn btn--gold" href="#services" data-scroll-services>' + esc(t.heroCtaServices) + '</a>' +
        '<a class="btn btn--ghost" href="' + prefix(lang) + '/inquiry" data-nav>' + esc(t.heroCtaInquiry) + '</a>' +
      '</div>' +
      '<ul class="hero-points">' +
        '<li><span class="dot"></span>' + esc(t.heroPoint1) + '</li>' +
        '<li><span class="dot"></span>' + esc(t.heroPoint2) + '</li>' +
        '<li><span class="dot"></span>' + esc(t.heroPoint3) + '</li>' +
      '</ul>' +
    '</div>' + heroVisual(t) + '</section>' +

    '<section class="section" id="services" aria-labelledby="services-title">' +
      '<div class="section-head"><span class="eyebrow">' + esc(t.servicesEyebrow) + '</span>' +
      '<h2 id="services-title">' + esc(t.servicesTitle) + '</h2>' +
      '<p class="lead">' + esc(t.servicesLead) + '</p></div>' +
      '<div data-services-region><div class="skeleton-grid" aria-label="' + esc(t.loadingServices) + '">' +
      '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div></div>' +
    '</section>' +

    '<section class="section" aria-labelledby="how-title">' +
      '<div class="section-head"><span class="eyebrow">' + esc(t.howEyebrow) + '</span>' +
      '<h2 id="how-title">' + esc(t.howTitle) + '</h2></div>' +
      '<div class="steps-grid">' +
        [1, 2, 3].map(function (n) {
          return '<article class="step-card"><span class="step-num" aria-hidden="true">' + n + '</span>' +
            '<h3>' + esc(t['step' + n + 'Title']) + '</h3><p>' + esc(t['step' + n + 'Body']) + '</p></article>';
        }).join('') +
      '</div></section>' +

    '<section class="section" aria-labelledby="faq-title">' +
      '<div class="section-head"><span class="eyebrow">' + esc(t.faqEyebrow) + '</span>' +
      '<h2 id="faq-title">' + esc(t.faqTitle) + '</h2></div>' +
      '<div class="faq-list">' + t.faq.map(function (qa) {
        return '<details class="faq-item"><summary>' + esc(qa[0]) + '</summary>' +
          '<div class="faq-body"><p>' + esc(qa[1]) + '</p></div></details>';
      }).join('') + '</div></section>' +

    '<section class="cta-band" aria-labelledby="cta-title"><div>' +
      '<h2 id="cta-title">' + esc(t.inquiryBandTitle) + '</h2><p>' + esc(t.inquiryBandBody) + '</p></div>' +
      '<a class="btn btn--teal" href="' + prefix(lang) + '/inquiry" data-nav>' + esc(t.inquiryBandCta) + '</a>' +
    '</section>' +

    '<section class="section" aria-labelledby="quick-inquiry-title"><div class="split split--even">' +
      '<div><span class="eyebrow">' + esc(t.navInquiry) + '</span>' +
      '<h2 id="quick-inquiry-title">' + esc(t.quickInquiryTitle) + '</h2>' +
      '<p class="lead">' + esc(t.inquiryBandBody) + '</p></div>' +
      '<div class="panel panel--flat">' + inquiryFormHtml(route, { compact: true }) + '</div>' +
    '</div></section>' +
  '</div>';

  var scrollBtn = $('[data-scroll-services]', main);
  if (scrollBtn) scrollBtn.addEventListener('click', function (e) {
    e.preventDefault();
    var el = $('#services');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (window.history && window.history.replaceState) {
      window.history.replaceState({}, '', homePath(lang) + '#services');
    }
  });
  bindInquiryForm($('[data-inquiry-form]', main), route);

  var region = $('[data-services-region]', main);
  function loadCatalog() {
    region.innerHTML = '<div class="skeleton-grid" aria-label="' + esc(t.loadingServices) + '">' +
      '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>';
    api('/api/orbit/catalog').then(function (data) {
      if (token !== renderToken) return;
      var items = (data && data.items) || [];
      if (!items.length) {
        region.innerHTML = '<div class="state-card">' + orbitMarkSvg('state-icon') +
          '<h3>' + esc(t.emptyTitle) + '</h3><p>' + esc(t.emptyBody) + '</p>' +
          '<a class="btn btn--gold" href="' + prefix(lang) + '/inquiry" data-nav>' + esc(t.emptyCta) + '</a></div>';
        return;
      }
      region.innerHTML = '<div class="cards-grid">' + items.map(function (item) {
        return serviceCard(item, route);
      }).join('') + '</div>';
    }).catch(function (err) {
      if (token !== renderToken) return;
      region.innerHTML = '<div class="state-card state-card--error">' + orbitMarkSvg('state-icon') +
        '<h3>' + esc(t.loadErrorTitle) + '</h3><p>' + esc(t.loadErrorBody) + '</p>' +
        '<p class="small muted">' + esc(errText(err, t)) + '</p>' +
        '<button type="button" class="btn btn--gold" data-retry-catalog>' + esc(t.retry) + '</button></div>';
      var retryBtn = $('[data-retry-catalog]', region);
      if (retryBtn) retryBtn.addEventListener('click', loadCatalog);
    });
  }
  loadCatalog();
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
    '<div style="margin-top:1.3rem"><button type="submit" class="btn btn--gold btn--block" data-submit>' +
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
        lang: route.lang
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

/* ---------------- service page ---------------- */
function loadingHtml(t) {
  return '<div class="container"><div class="state-card"><span class="spinner" aria-hidden="true"></span>' +
    '<p style="margin-top:1rem">' + esc(t.loading) + '</p></div></div>';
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
    var delivery = item.delivery_days != null && Number(item.delivery_days) > 0
      ? '<span class="badge badge--neutral">' + esc(t.deliveryIn(Number(item.delivery_days))) + '</span>' : '';
    main.innerHTML = '<div class="container">' +
      '<nav class="breadcrumb" aria-label="breadcrumb"><a href="' + homePath(lang) + '" data-nav>' + esc(t.home) +
      '</a><span class="sep">/</span><a href="' + homePath(lang) + '#services" data-nav>' + esc(t.services) +
      '</a><span class="sep">/</span><span aria-current="page">' + esc(name) + '</span></nav>' +
      '<div class="split"><div>' +
        (img ? '<div class="service-card-media" style="border-radius:var(--radius);border:1px solid var(--line-soft);margin-bottom:1.6rem">' +
          '<img src="' + esc(img) + '" alt="' + esc(name) + '"></div>' : '') +
        '<h1>' + esc(name) + '</h1>' +
        (summary ? '<p class="lead">' + esc(summary) + '</p>' : '') +
        (delivery ? '<p>' + delivery + '</p>' : '') +
        (description ? '<h2 style="margin-top:2rem">' + esc(t.aboutService) + '</h2><div class="prose">' + paragraphs(description) + '</div>' : '') +
        (requirements ? '<h2 style="margin-top:2rem">' + esc(t.requirementsTitle) + '</h2><div class="prose">' + paragraphs(requirements) + '</div>' : '') +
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
        '<div style="display:grid;gap:.7rem;margin-top:1.3rem">' +
          '<button type="submit" class="btn btn--gold btn--block">' + esc(t.orderNow) + '</button>' +
          '<a class="btn btn--ghost btn--block" href="' + prefix(lang) + '/inquiry?interest=' +
            encodeURIComponent(name) + '" data-nav>' + esc(t.askAboutService) + '</a>' +
        '</div></form>' +
      '</aside></div></div>';
    var form = $('[data-service-form]', main);
    var summaryBox = $('[data-live-summary]', main);
    var state = bindQtyAndAddons(form, update);
    function update() {
      summaryBox.innerHTML = summaryHtml(item, state.qty(), state.addonIds(), t, lang);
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
      '<h1 style="font-size:1.7rem">' + esc(notFound ? t.serviceNotFoundTitle : t.loadErrorTitle) + '</h1>' +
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
      '<div class="panel"><h2 style="font-size:1.35rem">' + esc(t.yourDetails) + '</h2>' +
        '<div data-form-alert></div><div class="form-grid">' +
        fieldHtml({ id: 'co-name', name: 'name', type: 'text', label: t.name, required: true, autocomplete: 'name' }) +
        fieldHtml({ id: 'co-email', name: 'email', type: 'email', label: t.email, required: true, autocomplete: 'email', ltr: true, placeholder: 'name@example.com' }) +
        fieldHtml({ id: 'co-phone', name: 'phone', type: 'tel', label: t.phone, required: true, autocomplete: 'tel', ltr: true, placeholder: '+9665xxxxxxxx' }) +
        fieldHtml({ id: 'co-company', name: 'company', type: 'text', label: t.company, optionalLabel: t.optional, autocomplete: 'organization' }) +
        fieldHtml({ id: 'co-requirements', name: 'requirements', type: 'textarea', label: t.requirements, optionalLabel: t.optional, hint: t.requirementsHint, placeholder: t.requirementsPh, full: true }) +
        '</div></div>' +
      '<aside class="panel sticky-box"><h2 style="font-size:1.35rem">' + esc(t.orderSummary) + '</h2>' +
        '<h3 style="font-size:1.05rem">' + esc(t.addonsTitle) + '</h3>' +
        addonsHtml(item, initialAddons, t, lang, 'co') +
        '<hr class="divider">' + qtyHtml(initialQty, t) +
        '<hr class="divider"><div data-live-summary></div>' +
        '<div style="margin-top:1.3rem"><button type="submit" class="btn btn--gold btn--block" data-submit>' +
        esc(t.confirmOrder) + '</button></div>' +
        '<p class="summary-note" style="text-align:center">' +
        '<a href="' + prefix(lang) + '/inquiry?interest=' + encodeURIComponent(name) + '" data-nav>' +
        esc(t.askAboutService) + '</a></p>' +
      '</aside></div></form></div>';

    var form = $('[data-checkout-form]', main);
    var summaryBox = $('[data-live-summary]', main);
    var state = bindQtyAndAddons(form, update);
    function update() {
      summaryBox.innerHTML = summaryHtml(item, state.qty(), state.addonIds(), t, lang);
    }
    update();
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      formAlert(form, 'error', '');
      if (!validateForm(form, t, contactSpec(t, false))) return;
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
          requirements: form.elements.requirements.value.trim(),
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
      '<h1 style="font-size:1.7rem">' + esc(notFound ? t.serviceNotFoundTitle : t.loadErrorTitle) + '</h1>' +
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
    var f = t.fulfillment[String(order.fulfillment_status).toLowerCase()] || order.fulfillment_status;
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
  return (items ? '<h3 style="margin-top:1.6rem">' + esc(t.orderItems) + '</h3><ul class="summary-lines">' + items + '</ul>' : '') +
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
      '<h1 style="font-size:2rem">' + esc(t.thanksTitle) + '</h1>' +
      '<p class="lead">' + esc(t.thanksLead) + '</p>' +
      '<p>' + statusBadge(state, t) + '</p>' +
      '<p class="muted">' + esc(body) + '</p>' +
      (flash ? alertHtml('warn', flash) : '') +
      (note ? alertHtml('info', note) : '') +
      '<p>' + esc(t.orderRef) + ': <span class="ref-chip">' + esc(ref) + '</span></p>' +
      '<div style="text-align:start">' + orderDetailsHtml(order, t, lang) + '</div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:.7rem;justify-content:center;margin-top:1.8rem">' +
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
      '<h1 style="font-size:1.7rem">' + esc(t.payTitle) + '</h1><p>' + esc(t.payMissingToken) + '</p>' +
      '<a class="btn btn--gold" href="' + prefix(lang) + '/inquiry" data-nav>' + esc(t.navInquiry) + '</a></div></div>';
    return;
  }
  main.innerHTML = loadingHtml(t);
  fetchOrder(ref, orderToken).then(function (order) {
    if (token !== renderToken) return;
    var state = paymentState(order && order.payment_status);
    main.innerHTML = '<div class="container"><div class="panel" style="max-width:760px;margin-inline:auto">' +
      '<div style="text-align:center">' + orbitMarkSvg('state-icon') +
      '<h1 style="font-size:2rem">' + esc(t.payTitle) + '</h1>' +
      '<p class="lead">' + esc(t.payLead) + '</p>' +
      '<p>' + statusBadge(state, t) + '</p>' +
      '<p>' + esc(t.orderRef) + ': <span class="ref-chip">' + esc(ref) + '</span></p></div>' +
      '<div data-form-alert></div>' +
      orderDetailsHtml(order, t, lang) +
      (state === 'paid'
        ? alertHtml('success', t.payAlreadyPaid) +
          '<div style="text-align:center;margin-top:1.2rem"><a class="btn btn--gold" href="' + homePath(lang) +
          '" data-nav>' + esc(t.backHome) + '</a></div>'
        : '<div style="margin-top:1.8rem"><button type="button" class="btn btn--gold btn--block" data-pay-btn>' +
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
      '<h1 style="font-size:1.7rem">' + esc(t.payTitle) + '</h1>' +
      '<p>' + esc(t.orderLoadError) + '</p><p class="small muted">' + esc(errText(err, t)) + '</p>' +
      '<a class="btn btn--gold" href="' + prefix(lang) + '/inquiry" data-nav>' + esc(t.navInquiry) + '</a></div></div>';
  });
}
function viewNotFound(route, main) {
  var t = STR[route.lang];
  document.title = t.notFoundTitle + ' — ' + (config.site_name || 'NX Orbit');
  main.innerHTML = '<div class="container"><div class="state-card">' + orbitMarkSvg('state-icon') +
    '<h1 style="font-size:1.8rem">' + esc(t.notFoundTitle) + '</h1><p>' + esc(t.notFoundBody) + '</p>' +
    '<a class="btn btn--gold" href="' + homePath(route.lang) + '" data-nav>' + esc(t.backHome) + '</a> ' +
    '<a class="btn btn--ghost" href="' + homePath(route.lang) + '#services" data-nav>' + esc(t.navServices) + '</a>' +
    '</div></div>';
}

/* ---------------- router / boot ---------------- */
function render() {
  var route = parseRoute();
  var token = ++renderToken;
  renderChrome(route);
  var main = $('#main');
  if (!main) return;
  if (route.page === 'home') viewHome(route, main, token);
  else if (route.page === 'service') viewService(route, main, token);
  else if (route.page === 'checkout') viewCheckout(route, main, token);
  else if (route.page === 'inquiry') viewInquiry(route, main);
  else if (route.page === 'thanks') viewThanks(route, main, token);
  else if (route.page === 'pay') viewPay(route, main, token);
  else viewNotFound(route, main);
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
var menuToggle = $('[data-menu-toggle]');
if (menuToggle) {
  menuToggle.addEventListener('click', function () {
    var nav = $('[data-primary-nav]');
    if (!nav) return;
    var open = nav.classList.toggle('open');
    menuToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
}
render();
api('/api/orbit/config').then(function (data) {
  if (data && typeof data === 'object') {
    if (data.blog_url !== undefined) config.blog_url = data.blog_url;
    if (data.site_name) config.site_name = data.site_name;
    if (data.payment_enabled !== undefined) config.payment_enabled = data.payment_enabled;
    if (data.payment_mode !== undefined) config.payment_mode = data.payment_mode;
  }
  configLoaded = true;
  renderChrome(parseRoute());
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
