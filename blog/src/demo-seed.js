// Demo articles seed (owner request 2026-12-27): clearly-labelled test
// articles so the blog design can be judged complete.
// Enable:  BLOG_DEMO_SEED=1       (idempotent; existing slugs untouched)
// Remove:  BLOG_DEMO_SEED=remove and redeploy, or delete via the blog MCP.
//          Then unset the variable.
import { readPost, writePost, deletePost } from './content.js';

const COVER = 'https://orbit.nx.sa/assets/images/og-cover.png';
const DATE = '2026-12-27T16:00:00Z';

const POSTS = [
  {
    slug: 'demo-clear-pricing', category: 'digital-services',
    ar: {
      title: 'مقال تجريبي: لماذا يبيع السعر الواضح أكثر؟',
      description: 'مقال تجريبي لعرض تصميم المدونة فقط. كيف يختصر السعر المعلن دورة القرار عند العميل ويقلل الاستفسارات المتكررة.',
      summary: 'هذا مقال تجريبي لعرض تصميم المدونة مكتملًا. فكرته: حين يرى العميل السعر والإضافات ومدة التسليم قبل الطلب، يقرر أسرع ويثق أكثر، وتقل الأسئلة المتكررة على فريقك.',
      takeaways: ['السعر المعلن يختصر دورة القرار', 'الإضافات الواضحة ترفع قيمة الطلب', 'مدة التسليم المعلنة تبني الثقة'],
      tags: ['تجريبي', 'تسعير', 'خدمات رقمية'],
      body: `هذا مقال تجريبي أُضيف لعرض تصميم مدونة NX Orbit مكتملًا، وليس محتوى تحريريًا نهائيًا.

## المشكلة: سعر مخفي يعني قرارًا مؤجلًا

حين لا يجد العميل السعر، لا يطلب؛ بل يرسل استفسارًا وينتظر. وكل انتظار فرصة ليتجه لمنافس أوضح. الاستفسارات المتكررة عن السعر تستهلك وقت الفريق ولا تضيف قيمة.

## ما الذي يجعل السعر واضحًا فعلًا؟

ثلاثة عناصر تعمل معًا: السعر الأساسي شاملًا الضريبة، والإضافات الاختيارية بأسعارها، ومدة تسليم محددة. بهذه الثلاثة يستطيع العميل حساب إجماليه بنفسه قبل أن يضغط زر الطلب.

### الإضافات ليست تفصيلًا صغيرًا

الإضافة المعلنة بسعرها تحوّل «هل عندكم كذا؟» إلى اختيار بضغطة واحدة، وترفع متوسط قيمة الطلب دون أي ضغط بيعي.

## الخلاصة

الوضوح ليس تنازلًا عن التفاوض؛ هو تصفية للعملاء الجادين وتسريع لقرارهم. جرّب أن تعلن سعر خدمة واحدة وإضافاتها ومدة تسليمها، وراقب الفرق في جودة الطلبات الواصلة.`,
    },
    en: {
      title: 'Demo article: Why clear pricing sells more',
      description: 'Demo article to preview the blog design only. How a published price shortens the customer decision and cuts repetitive inquiries.',
      summary: 'This is a demo article to preview the complete blog design. Its point: when customers see the price, add-ons and delivery time before ordering, they decide faster and trust more.',
      takeaways: ['A published price shortens decisions', 'Clear add-ons raise order value', 'A stated delivery time builds trust'],
      tags: ['demo', 'pricing', 'digital services'],
      body: `This is a demo article added to preview the complete NX Orbit blog design; it is not final editorial content.

## The problem: a hidden price means a postponed decision

When customers cannot find the price, they do not order; they ask and wait. Every wait is a chance to choose a clearer competitor, and repetitive price questions drain the team.

## What makes pricing truly clear?

Three elements together: the base price including tax, optional add-ons with their prices, and a defined delivery time. With those, customers compute their own total before pressing order.

### Add-ons are not a small detail

A priced add-on turns "do you offer X?" into a one-tap choice and raises average order value without sales pressure.

## Conclusion

Clarity is not giving up negotiation; it filters for serious buyers and speeds their decision. Publish one service with its add-ons and delivery time, and watch the quality of incoming orders change.`,
    },
  },
  {
    slug: 'demo-automation-first-steps', category: 'automation',
    ar: {
      title: 'مقال تجريبي: أول ثلاث خطوات لأتمتة عملياتك',
      description: 'مقال تجريبي لعرض تصميم المدونة فقط. من أين تبدأ أتمتة الطلبات والتنبيهات والمتابعة دون تعقيد أو مشاريع ضخمة.',
      summary: 'هذا مقال تجريبي لعرض تصميم المدونة مكتملًا. فكرته: ابدأ الأتمتة من نقطة استقبال الطلب، ثم التنبيه الفوري، ثم لوحة متابعة واحدة — ثلاث خطوات تصنع فرقًا قبل أي مشروع كبير.',
      takeaways: ['ابدأ من استقبال الطلب لا من التقارير', 'التنبيه الفوري يمنع ضياع الطلبات', 'لوحة واحدة لكل الحالات'],
      tags: ['تجريبي', 'أتمتة', 'عمليات'],
      body: `هذا مقال تجريبي أُضيف لعرض تصميم مدونة NX Orbit مكتملًا، وليس محتوى تحريريًا نهائيًا.

## لماذا تفشل مشاريع الأتمتة الكبيرة؟

لأنها تبدأ من الأداة لا من الألم. المنشأة الصغيرة لا تحتاج نظامًا شاملًا؛ تحتاج أن لا يضيع طلب، وأن يعرف كل فرد ما عليه اليوم.

## الخطوة الأولى: نقطة استقبال واحدة

اجمع الطلبات من الموقع والواتساب والبريد في صندوق واحد برقم مرجعي لكل طلب. مجرد التجميع يلغي نصف الفوضى.

## الخطوة الثانية: تنبيه فوري لا يعتمد على الذاكرة

كل طلب جديد يصل تنبيهه للمسؤول عنه لحظة وصوله، مع رابط مباشر لفتحه. لا جداول يدوية ولا «نسيت أرد».

### ماذا عن الاستفسارات؟

عامل الاستفسار كطلب بلا دفع: نفس الصندوق، وحالة مختلفة. حين يتحول لشراء، يتحول من نفس السجل برابط دفع، دون إعادة إدخال.

## الخطوة الثالثة: لوحة متابعة بالحالات

قيد التنفيذ، بانتظار العميل، تم التسليم. ثلاث حالات واضحة تكفي ليعرف الفريق أين يقف كل طلب دون اجتماعات متابعة طويلة.

## الخلاصة

الأتمتة الناجحة صغيرة ومتتابعة: استقبال واحد، تنبيه فوري، لوحة حالات. بعدها فقط فكّر في التقارير والتكاملات الأوسع.`,
    },
    en: {
      title: 'Demo article: First three steps to automate operations',
      description: 'Demo article to preview the blog design only. Where to start automating orders, alerts and follow-up without a giant project.',
      summary: 'This is a demo article to preview the complete blog design. Its point: start automation at order intake, then instant alerts, then one follow-up board — three steps that matter before any big project.',
      takeaways: ['Start at intake, not reports', 'Instant alerts stop lost orders', 'One board for every status'],
      tags: ['demo', 'automation', 'operations'],
      body: `This is a demo article added to preview the complete NX Orbit blog design; it is not final editorial content.

## Why do big automation projects fail?

Because they start from the tool, not the pain. A small business does not need a total system; it needs no lost orders and a clear view of today's work.

## Step one: a single intake point

Collect orders from web, WhatsApp and email into one inbox with a reference number per order. Aggregation alone removes half the chaos.

## Step two: instant alerts, not memory

Every new order alerts its owner the moment it arrives, with a direct link to open it. No manual sheets, no forgotten replies.

### What about inquiries?

Treat an inquiry as an unpaid order: same inbox, different status. When it converts, it converts from the same record with a payment link — no re-entry.

## Step three: a status board

In progress, waiting on customer, delivered. Three clear statuses tell the team where every order stands without long follow-up meetings.

## Conclusion

Good automation is small and sequential: one intake, instant alerts, a status board. Only then think about reports and wider integrations.`,
    },
  },
  {
    slug: 'demo-customer-follow-up', category: 'customer-experience',
    ar: {
      title: 'مقال تجريبي: متابعة العميل بعد الطلب تصنع الفرق',
      description: 'مقال تجريبي لعرض تصميم المدونة فقط. كيف تحوّل تحديثات الحالة البسيطة تجربة الشراء إلى ثقة وتكرار طلب.',
      summary: 'هذا مقال تجريبي لعرض تصميم المدونة مكتملًا. فكرته: العميل لا يحتاج وعودًا كبيرة بعد الطلب؛ يحتاج أن يعرف أين وصل طلبه ومتى يستلمه، بتحديثات قصيرة في وقتها.',
      takeaways: ['الصمت بعد الدفع أخطر لحظة', 'تحديث حالة قصير يكفي', 'التسليم الموثق يغلق التجربة بثقة'],
      tags: ['تجريبي', 'تجربة عميل', 'متابعة'],
      body: `هذا مقال تجريبي أُضيف لعرض تصميم مدونة NX Orbit مكتملًا، وليس محتوى تحريريًا نهائيًا.

## أخطر لحظة في تجربة الشراء

ليست لحظة الدفع، بل الصمت الذي بعدها. دفع العميل واختفى كل شيء: لا تأكيد واضح، لا موعد، لا اسم مسؤول. هنا تولد الشكوك والرسائل القلقة.

## ثلاثة تحديثات تكفي

تأكيد استلام برقم مرجعي، ثم إشعار بدء التنفيذ، ثم إشعار التسليم مع رابط أو ملخص ما تم. كل تحديث سطران، لكنه يلغي أغلب أسئلة «وش صار على طلبي؟».

### حين يتأخر شيء

أخبر العميل قبل أن يسأل، بسبب مختصر وموعد جديد. التأخير المعلن يُغتفر؛ الصمت لا يُغتفر.

## التسليم الموثق

اختم التجربة بملخص مكتوب: ما تم تسليمه، وأين يجده، وكيف يطلب تعديلًا إن احتاج. هذا الملخص هو ما يتذكره العميل حين يقرر الطلب مرة أخرى.

## الخلاصة

المتابعة ليست خدمة عملاء إضافية؛ هي نصف المنتج. ثلاث رسائل قصيرة في وقتها تصنع ثقة لا تصنعها الإعلانات.`,
    },
    en: {
      title: 'Demo article: Follow-up after the order makes the difference',
      description: 'Demo article to preview the blog design only. How simple status updates turn a purchase into trust and repeat orders.',
      summary: 'This is a demo article to preview the complete blog design. Its point: after ordering, customers need to know where their order stands and when it arrives, through short, timely updates.',
      takeaways: ['Silence after payment is the danger moment', 'A short status update is enough', 'Documented delivery closes with trust'],
      tags: ['demo', 'customer experience', 'follow-up'],
      body: `This is a demo article added to preview the complete NX Orbit blog design; it is not final editorial content.

## The most dangerous moment in buying

It is not payment; it is the silence after it. The customer paid and everything vanished: no clear confirmation, no date, no owner. That is where doubt and anxious messages are born.

## Three updates are enough

A receipt confirmation with a reference number, a work-started notice, and a delivery notice with a link or summary. Two lines each, yet they erase most "where is my order?" questions.

### When something slips

Tell the customer before they ask, with a brief reason and a new date. Announced delays are forgiven; silence is not.

## Documented delivery

Close with a written summary: what was delivered, where to find it, and how to request a change. That summary is what customers remember when deciding to order again.

## Conclusion

Follow-up is not extra customer service; it is half the product. Three short, timely messages build trust advertising cannot.`,
    },
  },
];

export function ensureDemoArticles() {
  const mode = String(process.env.BLOG_DEMO_SEED || '').trim();
  if (mode === 'remove') {
    let n = 0;
    for (const p of POSTS) for (const lang of ['ar', 'en']) if (deletePost(p.slug, lang)) n++;
    return n ? `removed ${n} demo article(s)` : null;
  }
  if (mode !== '1') return null;
  let created = 0;
  for (const p of POSTS) {
    for (const lang of ['ar', 'en']) {
      if (readPost(p.slug, lang)) continue;
      const d = p[lang];
      writePost(p.slug, lang, {
        title: d.title, description: d.description, summary: d.summary, takeaways: d.takeaways,
        category: p.category, tags: d.tags, cover: COVER,
        coverAlt: lang === 'ar' ? 'غلاف مقال تجريبي بهوية NX Orbit' : 'Demo article cover in NX Orbit identity',
        status: 'published', date: DATE, author: lang === 'ar' ? 'فريق NX Orbit' : 'NX Orbit Team',
      }, d.body);
      created++;
    }
  }
  return created ? `seeded ${created} demo article(s)` : null;
}
