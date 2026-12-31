# Panel parity — admin panel vs client (tenant) panel

Updated 2026-12-29 (final sweep; settings/integrations/AI-linking, marketing & finance, emails/customers/forms, orders & leads and content passes before it). Owner
standard is exact match — same design, mechanism, workflow, button
places, tabs and order, page layout and element order; the only allowed
differences are tenant data/plan and named super-admin-only surfaces.

## Root cause found and fixed

The client panel was a separate, smaller copy. It did **not** load the
admin design system at all: no Tabler, no `admin.css`. It carried a
hand-copied CSS layer whose values drifted, plus a "modern polish"
override layer with different colours, and its `h()` helper lacked the
admin class mapping (`mapCls`), so identical markup rendered
differently. The fix is structural, so it cannot drift the same way
again:

- `frontend/subscriber.html` loads the **same stylesheets in the same
  order** as admin: fonts → Tabler RTL → `/admin/_a/admin.css` →
  `subscriber.css` (tenant-only components only) → identity → anti-slop.
- `subscriber.css` was rewritten (~380 lines): only tenant-only
  components (auth/onboarding, plan/module locks, usage, funnel,
  calendar grid, palette, design studio, chat). The copied admin layer
  and the override layer are deleted. A regression test fails if copied
  admin tokens (`--side-w`, `max-width:1480px`, sidebar gradient)
  reappear in `subscriber.css`.
- `h()`/`mapCls` in the client are now equivalent in behaviour to admin
  (short names → Tabler/admin classes, `card` → `card-body`, form
  controls, tables). Shared components were ported with identical
  markup/classes: `kpi()`, `donutChart`, `emptyState`, `filterChips`,
  bar chart dimensions.
- Sidebar groups/titles/icons/order, topbar (quick search Ctrl K, theme
  toggle, bell with unread-only badge, user menu), hero treatment
  (bold sections, group pretitle, no lead), document title and scroll
  restoration mirror admin. Client-only pages (notifications,
  integrations, account, team, domain, design, finance summary, landing
  performance) stay reachable via settings nav / user menu / palette —
  deliberately **not** extra sidebar items.

## Page-by-page inventory

Status key: **match** = same structure/elements/workflow with tenant
data; **adapted** = same page, tenant-scoped equivalent where admin is
platform-wide; **gap** = known remaining difference, named honestly.

| Admin page | Client page | Status | Notes |
|---|---|---|---|
| Overview | Overview | match | Admin order incl. knowledge-approval strip, since-last-visit summary, decision inbox with filter chips, next-publish tiles, KPI grid, charts, donuts, recent lists, last activity (8, hidden on mobile, audit link manager-only). Former invented numbers now computed from tenant tables. Named adaptation: content card + recent orders instead of landing pages. |
| Commands | Commands | match | Admin command form (kind, channels, media type, Riyadh time, article) and request log with results. |
| Content calendar | Calendar | match | Admin page copied element-for-element: header add menu, countdown room, how-it-works, week default + URL state, Buffer channel filter, drag reschedule with min-gap confirm, unscheduled topics, free slots, Riyadh time. Tenant streams/executor/Buffer. |
| Blog | Blog | match | Header actions + executor chooser, countdown tiles, KPI strip, in-page tabs with counters (articles/share/guides/runs/settings), review cards, topic plan, share tab, guides with versions/diff, run log, stream settings, full article editor (blocks, both languages, cover picker, SEO preview, readiness, versions, publish dialog, withdraw). |
| Social media | Social | match | Header actions, channel countdown tiles, KPI strip, in-page tabs with counters, topic plan + dialog, post dialog (media/thread/concept/sound), failed retry, channel/time filters. Tenant Buffer; no local publish claim. |
| Media library | Media | match | Header upload/register dialogs (25MB, alt ar/en), displayed/orphan tabs, kind chips, usage tags, video preview, orphan select/delete/keep under tenant policy. |
| Orders (requests) | Orders | match | Near-verbatim copy of the admin requests inbox: kind/status chips, search/filters, bulk actions, CSV export, pagination, rich detail (visit journey, convert inquiry to order, tenant Tap payment link with honest unconfigured state, email reply recorded `skipped` when mail is unconfigured). Final sweep closed: daily reminder engine per tenant (incl. requests with no linked lead), CSV button exports all leads unfiltered exactly like admin, visit-journey totals from the tenant's own visits/events, email/invoice deep links. |
| Digital services | Services | match | `catalogueView` restored (it was missing — services/products/plans pages crashed). |
| Products | Products | match | Same catalogue workflow. |
| Subscriptions (plans sold) | Plans | match | Same catalogue workflow. |
| Bookings | Bookings | match | Same four tabs in both panels (الحجوزات / خدمات الحجز / الفروع / السياسة والتذكير), same buttons/workflow (097): branches with own hours/services/capacity, deposit/full/card-hold (Tap authorize/capture/void) on the business's own Tap keys only (unconfigured = disabled + Arabic explanation + server 503), cancellation policy (deadline + percent + late percent) snapshotted per booking and auto-refunded through Tap on cancel (outside policy = late percent, reason shown; hold voided instead), WhatsApp reminders on the business's own Cloud API integration with honest email/panel fallback. Foreign branch/booking ids 404. |
| Leads CRM | Leads | match | Admin pipeline copied: drag board with the seven admin stages, funnel, list chips/search/filters, rich detail (follow-up/reminders, duplicate merge, convert to customer + opportunity, linked customer detail). Intake isolation: same email at two tenants = two leads; admin reads platform tenant only. Final sweep closed: one-click WhatsApp reference generation, real marketer attribution, email/invoice deep links. |
| Emails | Emails | match | Near-verbatim admin email center: 12-metric hero, ranges, chart, messages/campaigns tabs with counters, state chips, campaign/message detail with tracking + preview, compose single/segment/all with audience filters + draft review, send error beside the send button. Recipients only from tenant leads; sender identity from tenant settings; honest sent/failed/skipped. Named difference: From address is the platform verified address with tenant name/reply-to (tenant-domain From needs own verified domain). |
| Customers | Customers | match | Admin list (status chips + counts, trash, search, same sortable columns) + named tenant-only manual-create button; admin-order detail, full edit, opportunities, linked records, delete/restore under admin rules. Invoice button prefills the customer (finance pass); marketer column usually «—». |
| Forms | Forms | match | Admin list/create dialog/editor (all ten field types, options, ordering), expected_version + 409 dialog, archive/activate, preview, submissions. Named additions after the admin editor: activate, live preview + public link, submissions list. Excluded: landing lead_form standard and shared orbit-inquiry form. Public page `/{username}/forms/{key}` intakes into that tenant only. |
| Tracking links | Links | match | Near-verbatim admin list/detail/dialog: destination picker over the tenant's own storefront pages/products/plans/bookings/blog/forms, preset channels, marketer binding, live URL preview, human/bot click split, 90-day stats, change log. Named difference: destinations are tenant storefront paths, never platform sections; short-link clicks record visits under the link's tenant. |
| Campaigns | Campaigns | match | Admin list/detail/dialog with tenant page/product pickers (migration 080 `campaign_tenant_*`), slug fixed on edit, ROI funnel from real cost + collected store orders. Campaign visits match `utm_campaign` = slug. |
| Analytics | Analytics | match | Admin six tabs in admin order, drill-down filters, CSV export, visitor journey, heatmap, funnel/breakdown. Money is collected store orders by `paid_at`; unattributable breakdown money is null, never estimated. Landing performance mirrors admin on tenant pages (zero-data pages shown honestly). |
| Verification center | Verification | match | Admin center copied: intent templates, plan/cost preview (plan-only consumes nothing), watchlists, visual evidence cards. Free tools only, charged against the plan `verify_runs_month` quota before execution. Excluded super-admin: Monid key entry, catalog sync, platform quota allocation, agent/MCP card. |
| Marketers | Marketers | match | Admin application/approval/suspension/closure workflow with mandatory reasons, code issued on activation, code change retires the old code to alias, alias retirement, groups, versioned terms. Named addition: manual marketer creation with optional portal email. Finance balances only in detail; ledger/withdrawals belong to the finance pass. Marketer detail carries the portal account card (2026-12-30): state, one-time activation/reset link, end sessions, two-factor reset, unlock; suspension cuts portal access immediately. |
| Referrals | Referrals | match | Admin review dialog with mandatory reason; richer review stage beside the money status (pending/approved/paid/rejected). Approval is payment-driven only — an unpaid referral cannot be approved or paid manually. Paid chip added. |
| Affiliate program | Program | match | Admin program page: approval policy, public-page texts (ar/en), versioned terms + electronic contract (`tenant_affiliate_terms`, old versions never rewritten), marketer groups with tenant-scoped keys. Final sweep: tenant public program page at `/{username}/affiliate` (+en/terms) with versioned terms and application intake into that tenant only. Marketer portal (2026-12-30, migration 096): the tenant's marketer signs in at `/{username}/affiliate/portal` (+en) to their own link, referrals, commissions and payout state only — the tenant twin of the admin/NX marketer portal, governed by the tenant's approval/suspension. |
| Invoices & ledger | Invoices | match | Tabs الفواتير / القيود المحاسبية like admin, status chips, instant search, combined order+manual list, ledger from payment records, detail with payments/collected/outstanding + instalments. |
| Payments | Payments | match | Near-verbatim admin copy: manual recording, confirm/fail, refund, reverse with reason, Tap payment links from the tenant's own keys (unconfigured = disabled button + explanation, server `409 tap_not_configured`; test captures never confirm, live webhook confirms). Order payments merge read-only. Tenant payment may confirm without an opportunity (no commission then); platform keeps the 422. |
| Commissions | Commissions | match | Near-verbatim admin copy: approve, hold/release payout, adjust, reverse with reason, recalculate, frozen rule snapshot, append-only ledger, detail with payment/invoice links. Commission only on confirmed collected payment; no active rule = under review with no invented amount. Order commissions: every branch (scoped rule, group rate, program rate) now runs on the admin net (ex-VAT) base for commissions created from now on; existing ones stay frozen. Pending projected referral amounts no longer appear as commissions. |
| Payouts | Payouts | match | Near-verbatim admin copy: withdrawal requests (reserve payable, approve/reject, pay only with bank reference + date; the panel records the tenant's own transfer, never claims to send it), payout history/detail, marketer statements, payout-details dialog (named addition so a tenant can record a marketer's bank details; IBAN sealed/masked). Legacy paid commissions keep `payout_id` null — no bank reference was fabricated; shown honestly as paid before the current payout system. |
| Finance summary | Finance | adapted | Tenant-only page (admin has no summary page): admin hero/KPI components over the same finance overview, recent invoices/payments/commissions tables in admin shape, honest Tap state. Not a sidebar item. |
| Commission rules (settings) | Settings | match | Admin multiple scoped rules copied into the settings pane: marketer/group/catalogue-item/campaign scopes, specificity, active-rule immutability. Named differences: campaign select replaces admin's landing-page/site-offer scopes (platform-only); product scope is the tenant catalogue. Campaign scope has no page context on manual payments. |
| SaaS tenants & plans | Billing + Plan | excluded (super-admin) | Managing other tenants/plans is platform-only. Client equivalent: own subscription, invoices, upgrade/downgrade, locked modules visible with upgrade, usage vs limits. |
| AI & linking (MCP) | MCP | match | Status from tenant content status; connections with client types, permission presets, edit/test/rotate, connector URL, executor/pass registry, catalog, last assistant actions; blog & social with honest local-blog card. Super-admin tabs (public tech assistant, Claude API) excluded and named. |
| Platform health | My page health | adapted | Admin health frame (refresh, summary, four-state checks, last runs, recent errors) over tenant page/domain/Tap/Buffer/content checks. Infrastructure health excluded. |
| Settings | Settings | match | All 17 sections near-verbatim admin copies with live tenant contracts (storefront, general, storage adapted, activity, SEO, payments, commission rules, email, notifications matrix, leads intake, MCP, tokens, knowledge approval/versions, tracking, integrations, users, security). Tenant 2FA matched (see Account); R2 keys and platform Resend key super-admin. |
| Google Business reputation | Reputation | match | Same page/place (marketing, after verification), tabs, buttons and workflow; one shared handler table (`modules/reputation/routes.js`) for `/api/hub/reputation` (platform tenant) and `/api/app/reputation` (module-gated). Only data/plan and admin permissions differ. Plan gate (owner, 2026-12-31, migration 099): middle (demo-growth) and pro (demo-pro) plans include it; starter/trial tenants get a read-only labelled sample preview of all nine tabs (`GET /api/app/reputation/preview`, upgrade CTA) with every real action still module-gated. Live Google needs API approval + env keys; manual/CSV import and review link/QR work before that, nothing claimed published. |
| Audit log | Audit | match | Admin audit copy: channel chips with counts, entity filter, Arabic labels, expandable before/after/meta, append-only tenant audit (migration 091). |
| Account | Account | match | Admin order: 2FA card first (TOTP QR + manual key, hashed single-use recovery codes, regenerate/disable with password + code), password (ends other sessions), sessions, tenant profile card last (named). Pending-MFA login step; five wrong codes kill the pending session (admin attempt-count rollback fixed too). Named difference: no tenant-wide 2FA enforcement policy. |
| Notifications | Notifications | match | Admin timeline list; per-tenant rules matrix + reminders govern delivery (migration 091). |

## Isolation and entitlements

- Every parity endpoint is tenant-scoped; a foreign tenant id returns
  404 (static test asserts tenant filtering in SQL; DB suite proves it).
- Locked modules stay visible with an upgrade path; API returns
  `403 upgrade_required`.
- Unconfigured services (Tap, Resend, Buffer/social publishing) show
  their real state. Nothing claims a send/payment that did not happen.

## Tests

- `panel-parity-static.test.js` (7 tests): nav mirror, detail routes
  (incl. commissions), workflow transitions, tenant-scoped SQL, same
  stylesheets as admin + no copied CSS layer, catalogue/commission/
  verification/ledger regressions, admin calendar crash guard.
- DB suites (isolated throwaway PostgreSQL, external services stubbed):
  `panel-parity`, `hub-saas`, `hub-saas-parity`, `tenant-separation` +
  static = **45/45 pass** (2026-12-29).
- `admin-static.test.js` has 5 pre-existing failures unrelated to this
  pass (stale version pins, missing `assets/css/nx.css`, KPI headline
  assertion); not introduced here.

## Booking completion (2026-12-30)

The deferred bookings gap is closed (migration
`097_booking_branches_payments`): admin and tenant booking pages share
one core and one payload shape (`booking-page`), four identical tabs,
branch-isolated slots/capacity, deposit/card-hold/capture/void and
policy auto-refund through the business's own Tap keys only, and
WhatsApp reminders through the business's own Meta Cloud API
integration with honest email/panel fallback. Named honest limits:
unconfigured Tap/WhatsApp shows disabled with an Arabic explanation
and the server refuses; test-mode Tap confirms nothing; the email
fallback keeps the existing platform sender address (tenant-domain
From is a separate item). Tests: `booking-completion` 10/10 +
static 2/2 isolated PostgreSQL (fake Tap/WhatsApp); related
hub-orbit/hub-saas/tenant-separation/panel-parity-static 35/35.
Screenshots: `screenshots/booking-completion-2026-12-30/` (admin vs
tenant bookings/branches/policy + public branch choice, 1440 + 390,
labelled demo data, zero console errors, zero horizontal overflow).


## Screenshots

`screenshots/panel-parity-2026-12-29-v2/` — every page, admin vs
client, desktop 1440 and mobile 390, same labelled demo data, plus
side-by-side sheets. Zero horizontal overflow on client pages; admin
settings mobile overflow (48px) pre-exists.

## Known remaining gaps (not claimed as parity)

Final sweep (2026-12-29) closed the previously named gaps: tenant
request reminder engine (incl. lead-less requests), deep links,
WhatsApp reference generation, admin-identical CSV, visit-journey
totals, campaign webhook events, tenant public affiliate program page,
group commission rate in the math, unified net commission base, real
marketer attribution, catalogue/bookings/overview/account/team/design/
billing/health rebuilt to admin, tenant 2FA, admin MFA attempt-count
rollback. Remaining, named honestly: `last_touch` attribution is
refused by admin itself (`400 not_supported`) and by the tenant
identically — enabling it needs an owner decision on both sides; From
address is the platform verified address with tenant name/reply-to
(tenant-domain From needs the tenant's domain verified with the mail
provider; no such flow exists in admin either); no tenant-wide 2FA
enforcement policy; webhook event names Arabic at tenant vs raw English at
admin (dialog shows both); finance summary and manual marketer/customer
creation are named tenant additions.

## Content pass (2026-12-29)

Audit found tenant content leaking into platform admin/engine/Buffer and
tenant media under platform orphan policy; migration
`074_content_tenant_parity.sql` tenant-scopes streams/guides/knowledge/
runs/connections/article versions, and every content/media/knowledge
query is tenant-scoped (foreign id 404, tenant `data.command` refused).
Tenant API mirrors admin shapes under `/api/app/content/*`,
`/api/app/commands`, `/api/app/media*`; tenant Buffer is the tenant's own
sealed key with 2,400-call budget and 12h 429 breaker; no post is marked
published without real delivery. Content engine tick is enabled; streams
stay OFF until their owner enables them. Tests (re-run 2026-12-29 on isolated PostgreSQL): content-tenant-parity,
panel-parity, hub-saas, hub-saas-parity, tenant-separation, hub-content,
hub-knowledge, hub-media-lifecycle = 92/92; static parity suites 14/14;
`admin-static` keeps 5 pre-existing failures. Visual review done:
64 screenshots in `screenshots/content-parity-2026-12-29/` (calendar,
blog + share/guides/runs/settings tabs, social + guides/runs/settings,
media + orphans, commands, AI status + blog & social tab, add/upload
dialogs; admin vs tenant, 1440 + 390, identical labelled demo data,
plus side-by-side sheets), zero console errors, zero horizontal
overflow. Only visible differences: tenant trial banner (plan), tenant
identity in sidebar/topbar, and the named super-admin exclusions
(public tech-assistant + Claude API tabs, blog-keys empty/refused,
storage/Claude status rows). Honest limits: blog-keys and Claude link
are platform infrastructure; youtube/snapchat/whatsapp are social
accounts, not Buffer publishing channels; no post is marked published
without the tenant's own Buffer delivery.

## Orders & leads pass (2026-12-29)

Tenant orders/inquiries and leads CRM are near-verbatim copies of the
admin requests inbox and CRM pipeline (chips, search/filters, bulk
actions, CSV, pagination, drag board with the seven admin stages,
funnel, rich order/inquiry and lead details, convert inquiry to order,
convert lead to customer + opportunity, duplicate merge, reminders).
Backend `requests-panel.js` / `leads-panel.js` mirror admin shapes
under `/api/app/requests*`, `/api/app/leads*`, `/api/app/customers/:id`,
tenant-scoped (foreign id 404); migrations `075_requests_tenant_parity`
and `076_leads_tenant_parity` add tenant-team assignees (never platform
hub users), the `skipped` request-message status, and `tenant_id` on
opportunities/WhatsApp interaction references. Intake isolation: the
same email at two tenants is two separate leads; platform admin reads
only the platform tenant (leads and requests alike — admin list/stats/
detail/bulk/attention/reminders/inbound are platform-scoped). Honest states: tenant Tap payment link shows
unconfigured when Tap is not set up; email replies are recorded
`skipped` when mail is unconfigured — nothing claims a send/payment
that did not happen. Tests on isolated PostgreSQL: requests DB 11/11 +
structural 9/9, leads DB 8/8 + structural 8/8. Screenshots:
`screenshots/orders-leads-parity-2026-12-29/` (orders list, leads drag
board, order/inquiry detail, lead detail, a main dialog from each page;
admin vs tenant, 1440 + 390, identical labelled demo data, side-by-side
sheets). Remaining named differences are listed in the inventory rows
and Known remaining gaps above.

## Emails, customers & forms pass (2026-12-29)

Tenant emails/customers/forms are near-verbatim copies of the admin pages
(same tabs, counters, button places, dialogs, element order), consuming
admin-shaped tenant APIs (`emails-panel.js`, `customers-panel.js`,
`forms-panel.js`; migrations `077_emails_tenant_parity`,
`078_customers_tenant_parity`, `079_forms_tenant_parity`), tenant-scoped
with foreign id 404 and locked module 403 `upgrade_required`. Email
recipients come only from the tenant's own leads, sender identity from the
tenant's settings, opt-out is per tenant, and every message state is honest
(sent / failed with the real provider reason beside the send button /
skipped when unconfigured); platform admin email/customers/forms read
platform data only. Forms carry a clean per-tenant key, versioned saves,
and a public tenant page whose submissions land only in that tenant's
requests/leads with tenant-scoped notification. Screenshots:
`screenshots/emails-customers-forms-parity-2026-12-29/` (admin vs tenant,
1440 + 390, identical labelled demo data). Remaining named differences are
in the inventory rows above.

## Marketing pass (2026-12-29)

Tracking links, campaigns, analytics, landing performance, verification
center, marketers, referrals and the affiliate program are near-verbatim
admin copies on tenant data (`marketing-panel.js`, migration
`080_marketing_tenant_parity`). Platform-admin tracking/campaigns/
analytics/affiliates/verify services now read platform-tenant data only;
tenant short-link clicks record visits under the link's tenant. Tests:
`marketing-panel-parity` (10 DB) + `marketing-panel-parity-static` (8)
on isolated PostgreSQL. Screenshots (marketing + finance, after merge):
`screenshots/marketing-finance-parity-2026-12-29/` — 86 screenshots
(every marketing/finance page, a detail/dialog from each group, admin vs
tenant, 1440 + 390, identical labelled demo data on isolated PostgreSQL)
plus 44 side-by-side sheets, reviewed image by image. Result: button
places, tabs/order and layout match; remaining visible differences are
the named ones above (tenant storefront destinations, manual marketer
creation, referral paid chip, no platform `/affiliate` copy or terms
preview buttons, super-admin Monid/catalog/quota/agent cards, tenant-only
finance summary, statements + withdrawal-on-behalf additions, marketer
column usually «—», store-order invoices/payments merged read-only).
Zero horizontal overflow and zero app console errors on tenant pages
(measured). The review found and fixed three breaks: tenant panel was
missing admin `labelTables()` (mobile tables overflowed 390px by up to
554px), admin tracking destinations returned 500 (missing `WHERE`), and
admin CSP blocked the inline bar/gradient styles its own views set.

## Settings, integrations & AI-linking pass (2026-12-29)

All 17 settings sections, integrations/pixels, AI & linking, audit,
notifications and page health are near-verbatim admin copies on tenant
data (`settings-panel.js`, `integrations-panel.js`, migrations 091/092).
Fixed cross-tenant webhook delivery/admin visibility and sealed webhook
secrets; pixels/verification codes inject into the tenant public page
behind consent; MCP gains types/presets/edit/test/rotate/connector URL/
catalog/filtered tools/executor registry/last actions; audit gains
channel/entity/before-after + append-only; notification rules/reminders
are per tenant and govern delivery; dead settings (activity, SEO,
leads intake, tracking, security, notifications) are consumed for real.
Named remaining differences: tenant 2FA unavailable; storage adapted
(no R2 keys); platform Resend key and Claude API/public-assistant tabs
super-admin; blog keys platform-only with honest local-blog card;
`last_touch` was refused honestly then; superseded 2026-12-30 (analytical reading, see below);
campaign webhook events not in the tenant event list yet.
Tests: settings-integrations 14/14, mcp-audit-notifications 7/7,
structural 12/12, related suites 195 pass on isolated PostgreSQL.
Screenshots: `screenshots/settings-integrations-parity-2026-12-29/`
(132 screenshots + 66 side-by-side, admin vs tenant, 1440 + 390,
zero console errors and zero horizontal overflow on tenant pages).

## Final sweep (2026-12-29)

Every page re-audited against admin. Catalogue (services/products/plans)
and bookings were thinner than admin despite earlier claims — rebuilt as
near-verbatim admin copies with module gates on reads (foreign id 404
before the gate). Overview gained the decision inbox/since-last-visit/
knowledge strip and real numbers. Billing/Plan crashed on an undefined
`planCard` — fixed. Health rendered empty labels from wrong field
names — fixed. Tenant 2FA matched to admin (migration 093); admin MFA
attempt counting fixed to commit on failure. Sales gaps closed:
per-tenant request reminders incl. lead-less requests, deep links,
WhatsApp reference generation, admin-identical leads CSV, visit-journey
totals, campaign webhook events; `last_touch` refused identically to admin then; superseded 2026-12-30 (analytical reading, see below). Marketing/finance gaps closed: tenant public affiliate page
`/{username}/affiliate` (migration 094), group rate in commission math
(rule > group > program), unified net base, honest legacy paid display,
real marketer attribution, campaign ROI on proven attribution,
analytics mobile filter padding root-caused and fixed. Tests:
final-sweep suites (catalogue 19, sales 8, marketing 7) plus related
parity/saas/isolation suites on isolated PostgreSQL; static suites
114/119 with the 5 pre-existing `admin-static` failures. Screenshots:
`screenshots/final-sweep-2026-12-29/` — every page, admin vs client,
1440 + 390.

## Analytics journey + tabs (2026-12-29)

Visitor journey is one shared read model (`modules/analytics/journey.js`)
for admin and tenant: grouped sessions (legacy per-page-view rows merge),
collapsed repeat pages, null duration when unmeasured, Riyadh-day
counters (total/today/7/30/90), summary card, pagination, strict tenant
isolation. Tenant storefront recording sessionizes through the shared
tracking engine. All six analytics tabs were audited in both panels and
the misleading-number fixes (unified page views, measured-only average
duration, period-bounded lead attribution, real share denominators,
truncation flags, panel-specific notes) applied identically to both.
Known honest limits: language is only known from an `/ar` or `/en` path;
country/city only when local geo recorded them; historical legacy rows are merged by migration 095 (rows referenced by
append-only attribution touchpoints stay as their own session); sender address remains the platform
verified address with the tenant name until the tenant domain is verified.

## Last source before purchase + journey prominence (2026-12-30)

Owner decision: commission stays with the first referral exactly as
before (first valid touch, 90-day window); «آخر مصدر قبل الشراء» is an
analytical reading only. Both panels show the identical card in the
identical place (analytics → sources & campaigns, between
channels/referrers and the detailed source tree): first-referral
purchases/collected/recorded commission beside last-source
(source/campaign/last marketer touch) purchases/collected, plain
Arabic explanation that the last source changes no one's commission.
One shared read model (`modules/analytics/attribution-reading.js`)
serves `attribution_reading` on both overview endpoints; recorded
rows only, explicit not-recorded bucket, period-only, strict tenant
isolation (foreign visitor 404, platform admin platform-only).
`model: 'last_touch'` on both policy endpoints no longer refuses: it
returns the current first-touch policy unchanged
(`analytical_only: true`), creates no version, changes no window; the
tracking-policy page in both panels explains and links to the
reading. The «رحلة الزائر» button on every visit card with a visitor
id is primary-styled in both panels (overview «آخر الزيارات» with a
hint line, live visits tab), opening the same journey dialog.
Tests: `attribution-last-touch` 4/4 isolated PostgreSQL. Screenshots:
`screenshots/last-touch-analytical-2026-12-30/` (admin vs tenant,
overview/sources/visits, 1440 + 390, labelled demo data, zero
horizontal overflow).

## Tenant marketer portal (2026-12-30)

The named gap "no marketer portal/login for tenants" is closed
(migration 096, `modules/saas/marketer-portal.js`). The marketer of a
tenant business signs in at `/{username}/affiliate/portal` (+ `/en`)
with the password set on the application form (or a one-time
activation/reset link the tenant issues from the marketer's page and
copies to them), and sees their own referral link/code, clicks,
referrals, commissions, wallet balances, payout details, withdrawal
requests and tracking links — the tenant twin of the admin/NX marketer
portal on the same design system. Referral rows carry reference,
interest, stage and money only; customer name/phone/email/message
never leave the tenant. Approval and suspension stay with the tenant:
a pending/suspended/rejected/closed marketer cannot sign in, and
leaving active deletes portal sessions in the same transaction.
Security mirrors tenant accounts: bcrypt hash, hashed session tokens
(httpOnly SameSite=Strict `orbit_marketer`), failed-login lockout
under the tenant security policy, optional TOTP two-factor (sealed
secret, replay protection, hashed single-use recovery codes,
10-minute pending session). Isolation is structural — the account
carries tenant + profile, every read is keyed by that pair, naming
another business answers 404, foreign commission/withdrawal ids
answer 404, and platform admin reads platform marketers only.
Commission money is unchanged: confirmed collected payment only,
through the finance engine. Named honest limits: forgot-password
email uses the existing platform mailer as-is (tenant-domain sender
is a separate item); when mail is unconfigured the tenant issues the
link from its panel. Tests: `marketer-portal` 9/9 isolated
PostgreSQL; related marketing/finance parity, final-sweep marketing
and tenant separation 32/32. Screenshots:
`screenshots/marketer-portal-2026-12-30/` (portal login/dashboard and
tenant marketer detail, 1440 + 390, labelled demo data, zero console
errors and zero horizontal overflow).
