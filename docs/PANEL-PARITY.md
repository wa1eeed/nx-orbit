# Panel parity — admin `/admin` vs client `/app` (2026-12-29)

Owner rule: «اللي سويناه في لوحة الادمن هو تماماً نفس الامكانيات نبغاها في
لوحة العميل» — walk every admin page one by one and apply the same in the
client panel: same capabilities, same workflow (steps, statuses, approvals,
scheduling, notifications, state transitions), and the same design (layout,
sidebar, header, cards, tables, spacing, typography, colours, light/dark),
scoped to the tenant's own data and plan entitlements. Locked modules stay
visible with an upgrade prompt; the API refuses with
`403 {code:'upgrade_required'}`. A foreign id always answers 404.

Server: `backend/src/modules/saas/panel.js` (existing surfaces) +
`panel-parity.js` (the pages below marked ✚), migration
`073_panel_parity.sql` (tenant_id on emails/forms/webhooks/notifications/
command runs/payment records). Client: `frontend/subscriber.js` +
`subscriber.css` (parity layer copying admin.css layout values).
Tests: `backend/test/panel-parity-static.test.js` (page/workflow/design
mirror, no DB) and `panel-parity.test.js` (isolation + workflow transitions,
needs PostgreSQL). Screenshots: `screenshots/panel-parity-2026-12-29/`
(admin vs client, same fixture data, side by side).

## Page-by-page checklist

| Admin page | Client page | Capabilities matched | Workflow matched | Notes |
|---|---|---|---|---|
| نظرة عامة `#/` | نظرة عامة `#/` | KPI cards, 4 charts, funnel, usage vs limits, module cards, recent orders, upcoming content, attention strip ✚ | attention → section | tenant-scoped numbers |
| الأوامر `#/commands` ✚ | الأوامر `#/commands` | new command (kind/text/schedule), list, report, cancel | queued → claimed → done/failed, cancel while queued | executed by the tenant's linked assistant (MCP) on tenant data only |
| الإشعارات (bell) ✚ | الإشعارات `#/notifications` + bell | unread badge, attention counts, mark read / read-all | new inquiry/payment/booking/referral attention | per tenant user |
| تقويم المحتوى `#/content/calendar` | تقويم المحتوى `#/calendar` | month/week/list ✚, search, stream/status filters ✚, add on day, item detail, reschedule endpoint | planned → in_progress → review → approved → scheduled → published (+return/cancel/retry) | drag-move is admin-only polish; reschedule via item actions |
| المدونة `#/content/blog` | المدونة `#/blog` | create/edit ar+en, slug, category, cover, schedule, publish, delete, workflow buttons ✚ | draft → review → approve → schedule → publish | |
| السوشال ميديا `#/content/social` | السوشال ميديا `#/social` | accounts CRUD, posts CRUD, publishing queue ✚, duplicate ✚, Buffer channels ✚, verification link | planned → review → approved → scheduled → published/failed → retry | actual platform publishing needs the tenant's Buffer key linked by platform admin; UI says so honestly, never claims auto-publish |
| مركز التحقق والرصد | مركز التحقق والرصد الذكي `#/verification` | tool catalog, run, results, quota | run → result saved | free tools only, plan quota |
| مكتبة الصور والمقاطع `#/media` | مكتبة الصور والمقاطع `#/media` | upload, add by URL, search/kind filter ✚, edit alt ✚, copy link, delete | — | storage-not-configured state is honest |
| الطلبات `#/requests` + detail | الطلبات والاستفسارات `#/orders` + `#/orders/:id` ✚ | orders + inquiries, fulfilment editor, detail: data, order, messages, events, internal note ✚, email reply ✚ | awaiting_payment → in_progress → waiting_customer → shipped → delivered / cancelled / refunded; reply moves inquiry to waiting_customer | unpaid fulfilment needs explicit confirm, as admin |
| الخدمات الرقمية / المنتجات / الاشتراكات / الحجوزات | نفسها `#/services` `#/products` `#/plans` `#/bookings` | catalogue CRUD, stock/shipping, booking services + bookings | draft → published → archived; booking confirmed → attended/no_show/cancelled | |
| إدارة العملاء المحتملين `#/leads` + detail | نفسها `#/leads` + `#/leads/:id` ✚ | pipeline statuses, create/edit, notes ✚, archive ✚, convert to customer ✚ | new → contacted → qualified → converted / lost / spam | |
| المراسلات `#/emails` ✚ | المراسلات `#/emails` | overview 7/30/90d, campaigns, messages, compose single/segment/all | compose → campaign sending → sent/failed, per-message status | recipients only from the tenant's own leads/customers/accounts (anti-spam); mail-not-configured recorded `skipped`, honestly labelled |
| العملاء `#/customers` + detail | العملاء `#/customers` + `#/customers/:id` ✚ | accounts, buyers, manual customers, detail with orders + invoices ✚ | lead conversion creates the customer | |
| النماذج `#/forms` ✚ | النماذج `#/forms` + `#/forms/:id` ✚ | custom forms with fields, archive, submissions list; storefront inquiry form card | active → archived, version bumps on edit | tenant form keys are server-prefixed, never collide with platform forms |
| روابط التتبع `#/links` + detail | روابط التتبع `#/links` + `#/links/:id` ✚ | CRUD, clicks, 30-day click chart ✚, visitors ✚ | active → paused → archived | |
| الحملات `#/campaigns` + detail | الحملات `#/campaigns` + `#/campaigns/:id` ✚ | CRUD, cost, utm performance ✚ | draft → active → paused → ended | |
| التحليلات `#/analytics` | التحليلات والإحصاءات `#/analytics` | range 7/14/30/90 ✚, 4 charts, funnel, devices ✚, sources, top pages, orders by status | — | |
| أداء صفحات الهبوط `#/landing-performance` ✚ | أداء الصفحات `#/landing-performance` | pages table, conversion, campaign visits, range | — | tenant pages instead of landing pages |
| المسوقون `#/affiliates` + detail | المسوقون `#/affiliates` + `#/affiliates/:id` ✚ | partners, codes/links, detail with referrals + totals ✚ | pending_approval → active → suspended/closed | |
| الإحالات `#/referrals` ✚ | الإحالات `#/referrals` | status tabs, approve/reject/mark paid | pending → approved → paid / rejected | commission only on a paid order |
| برنامج التسويق بالعمولة `#/affiliate-program` ✚ | نفسها `#/affiliate-program` | enable, rate, attribution days, min payout, terms ar/en, stats | rules feed referral commission + payout readiness | |
| الفواتير والقيود `#/invoices` + detail | نفسها `#/invoices` + `#/invoices/:id` ✚ | order invoices + manual invoices tabs, detail, record instalment ✚ | issued → partially_paid → paid; void terminal; paid refuses more payments (409) | |
| المدفوعات `#/payments` + detail | نفسها `#/payments` + `#/payments/:id` ✚ | list + search, detail, link to order | gateway status as recorded | tenant's own Tap keys |
| العمولات `#/commissions` | العمولات `#/commissions` | totals by state, approve/reject/pay per commission | pending → approved → paid | |
| الصرف والسحب `#/payouts` ✚ | الصرف والسحب `#/payouts` | per-partner approved due, min-payout readiness, batch pay | approved commissions → paid in one batch | money transfer itself is done by the tenant; panel records it, says so |
| ملخص المالية (client) | ملخص المالية `#/finance` | totals, order invoices, payments, manual invoice create, Tap status | — | kept as the finance home |
| الذكاء الاصطناعي والربط `#/ai` | الذكاء الاصطناعي والربط `#/mcp` + تصميم الصفحة `#/design` | assistant tokens, design studio | token create/revoke | |
| التكاملات والبكسلات (settings) ✚ | التكاملات والبكسلات `#/integrations` | webhooks CRUD + one-time secret + deliveries endpoint, pixels (GA4/GTM/Meta/TikTok/Snap/X/LinkedIn), attribution days, Buffer channels | webhook active/paused | webhook delivery engine is platform-side; endpoints/deliveries are tenant-scoped |
| حالة المنصة `#/health` | حالة صفحتي `#/health` ✚ | page/domain/Tap/catalogue/billing checks | — | **adapted**: platform infrastructure health is super-admin-only; tenant sees own page health |
| الإعدادات `#/settings` (grouped) | الإعدادات `#/settings` grouped ✚ | side menu groups like admin: identity, notifications, email, leads intake, tracking; links to design/domain/integrations/MCP/team/account/billing/audit; legacy pane keeps business data + Tap keys + password | — | |
| حسابي والأمان `#/account` ✚ | حسابي والأمان `#/account` | name edit, active sessions list + revoke, password via settings | session revoke ends that login | |
| الفريق والأدوار (settings/users) | الفريق والأدوار `#/team` | invites, roles owner/admin/staff | invite → accept → role change | |
| الدومين (client) | الدومين وصفحة المنشأة `#/domain` | set/verify/remove custom domain | none → pending → verified/failed | |
| سجل التدقيق `#/audit` | سجل التدقيق `#/audit` | search/filter ✚, actor, detail, time | — | manager-only, as admin audit is permissioned |
| المشتركون والباقات `#/saas` | فوترة الاشتراك والباقة `#/billing` + الباقة والوحدات `#/plan` | own plan, invoices, pay, upgrade/downgrade, module locks with upgrade | trial → active → past_due → suspended → recover | **excluded**: administering other tenants/plans is super-admin-only; tenant manages only own subscription |
| صفحات الهبوط/الموقع/المعرفة (admin-only surfaces) | تصميم الصفحة `#/design` + الدومين | tenant page design/publish/rollback | draft → publish → rollback | platform landing-page engine stays super-admin; tenant equivalent is the design studio |

## Workflow parity (same steps, statuses, transitions)

- **Content**: `planned → in_progress → review → approved → scheduled →
  published`, `review/approved → changes` (return), any open state →
  `cancelled`, `scheduled/sending → failed → scheduled` (retry). Illegal
  transitions answer `409 bad_transition`. Scheduling requires a time.
  Endpoint: `POST /api/app/content/:id/transition`.
- **Social queue**: same content flow; queue lists review/approved/scheduled
  ordered by publish time; duplicate returns a post to `planned`.
- **Orders**: `awaiting_payment → in_progress → waiting_customer → shipped →
  delivered`, `cancelled`, `refunded` (paid only); fulfilling an unpaid
  order needs explicit `allow_unpaid`, as admin.
- **Inquiries**: `new → in_progress → waiting_customer → done/closed/spam`;
  an email reply records the message + event and moves it to
  `waiting_customer`.
- **Leads**: `new → contacted → qualified → converted` (creates/links the
  customer + activity), `unqualified/lost/spam`, archive = lost.
- **Bookings**: `confirmed → attended / no_show / cancelled` (capacity freed
  on cancel, server-side as before).
- **Affiliate**: referral `pending → approved → paid` or `rejected`;
  payout batch pays all approved commissions of one partner; program rules
  (rate/attribution/min payout) govern readiness.
- **Invoices/payments**: manual invoice `issued → partially_paid → paid`
  by recorded instalments (`payment_records`, tenant-scoped), `void`
  terminal; order payments mirror gateway status.
- **Verification**: run → saved result, free catalog only, monthly quota.
- **Commands**: `queued → claimed → done/failed`, cancel while queued/fired.
- **Notifications**: attention counts (new inquiries, awaiting payment,
  near bookings, new leads, pending referrals) + stored notifications with
  read/read-all; bell badge in the topbar like admin.

## Design parity

`subscriber.css` parity layer copies admin.css values: 264px navy-gradient
sidebar with the same nav groups/order, 60px sticky topbar with quick
search + bell + theme toggle, 1480px main, 1.5rem page title, 14px cards,
same table/button/badge radii and spacing, Tajawal, light + dark. The
warm-paper identity layer (`identity.css`/`anti-slop.css`) loads on both
panels, so both render the same identity. One deliberate deviation:
muted text stays darker than admin's `#6B7888` to keep the ≥7:1 contrast
rule. Verified side by side in `screenshots/panel-parity-2026-12-29/`
(overview, calendar, social, analytics, media, finance, settings).

## Honest limits

- Social auto-publishing and webhook delivery engines are platform-side;
  the tenant panel holds the queue, accounts, Buffer channels and webhook
  endpoints/deliveries, and labels the missing link instead of claiming
  sends that did not happen. Same for email when the platform mailer is
  unconfigured (`skipped`, labelled).
- Commands are queued for the tenant's linked assistant; there is no
  separate tenant executor process yet.
- Calendar drag-to-move is not ported; reschedule happens from the item.
