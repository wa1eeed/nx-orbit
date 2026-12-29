# Panel parity — admin panel vs client (tenant) panel

Updated 2026-12-29 (emails/customers/forms pass; orders & leads and content passes before it). Owner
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
| Overview | Overview | match | Rebuilt in admin order: greeting, attention bar, next-publish tiles, KPI grid (same titles/order), daily charts, donuts, recent lists, activity. Extra client banner/cards removed; usage/modules live on Plan page. |
| Commands | Commands | match | Admin command form (kind, channels, media type, Riyadh time, article) and request log with results. |
| Content calendar | Calendar | match | Admin page copied element-for-element: header add menu, countdown room, how-it-works, week default + URL state, Buffer channel filter, drag reschedule with min-gap confirm, unscheduled topics, free slots, Riyadh time. Tenant streams/executor/Buffer. |
| Blog | Blog | match | Header actions + executor chooser, countdown tiles, KPI strip, in-page tabs with counters (articles/share/guides/runs/settings), review cards, topic plan, share tab, guides with versions/diff, run log, stream settings, full article editor (blocks, both languages, cover picker, SEO preview, readiness, versions, publish dialog, withdraw). |
| Social media | Social | match | Header actions, channel countdown tiles, KPI strip, in-page tabs with counters, topic plan + dialog, post dialog (media/thread/concept/sound), failed retry, channel/time filters. Tenant Buffer; no local publish claim. |
| Media library | Media | match | Header upload/register dialogs (25MB, alt ar/en), displayed/orphan tabs, kind chips, usage tags, video preview, orphan select/delete/keep under tenant policy. |
| Orders (requests) | Orders | match | Near-verbatim copy of the admin requests inbox: kind/status chips, search/filters, bulk actions, CSV export, pagination, rich detail (visit journey, convert inquiry to order, tenant Tap payment link with honest unconfigured state, email reply recorded `skipped` when mail is unconfigured). Remaining named differences: no daily reminder engine for tenant requests; CSV exports the filtered set; visit-journey totals cover tenant orders only; email/invoice buttons open their pages without a deep link. |
| Digital services | Services | match | `catalogueView` restored (it was missing — services/products/plans pages crashed). |
| Products | Products | match | Same catalogue workflow. |
| Subscriptions (plans sold) | Plans | match | Same catalogue workflow. |
| Bookings | Bookings | adapted | Booking services + bookings. Card hold/deposit/auto-refund/WhatsApp reminders/multi-branch remain deferred by owner decision. |
| Leads CRM | Leads | match | Admin pipeline copied: drag board with the seven admin stages, funnel, list chips/search/filters, rich detail (follow-up/reminders, duplicate merge, convert to customer + opportunity, linked customer detail). Intake isolation: same email at two tenants = two leads; admin reads platform tenant only. Remaining named differences: WhatsApp reference lookup-only (no one-click generation); marketer column usually «بدون مسوق»; email/invoice buttons open their pages without a deep link. |
| Emails | Emails | match | Near-verbatim admin email center: 12-metric hero, ranges, chart, messages/campaigns tabs with counters, state chips, campaign/message detail with tracking + preview, compose single/segment/all with audience filters + draft review, send error beside the send button. Recipients only from tenant leads; sender identity from tenant settings; honest sent/failed/skipped. Named difference: From address is the platform verified address with tenant name/reply-to (tenant-domain From needs own verified domain). |
| Customers | Customers | match | Admin list (status chips + counts, trash, search, same sortable columns) + named tenant-only manual-create button; admin-order detail, full edit, opportunities, linked records, delete/restore under admin rules. Invoice button opens invoices without prefill; marketer column usually «—». |
| Forms | Forms | match | Admin list/create dialog/editor (all ten field types, options, ordering), expected_version + 409 dialog, archive/activate, preview, submissions. Named additions after the admin editor: activate, live preview + public link, submissions list. Excluded: landing lead_form standard and shared orbit-inquiry form. Public page `/{username}/forms/{key}` intakes into that tenant only. |
| Tracking links | Links | adapted | Channel + 5 UTM fields + expiry in form/API/detail; name links to detail. Admin destination picker, preset channels, marketer binding, live URL preview, human/bot click split, 90-day stats, change log not mirrored (gap). |
| Campaigns | Campaigns | adapted | Objective/channel/start/end in form/API/table/detail; slug fixed on edit. Admin landing/product pickers + ROI funnel not mirrored (gap). |
| Analytics | Analytics | adapted | Admin tab names (overview/pages/sources/visits/audience/conversion), ranges, KPIs, charts, funnel, devices/sources/pages. Admin drill-down filters, CSV, visitor journey, heatmap not mirrored (gap). |
| Verification center | Verification | adapted | Typed input fields from tool schema (raw JSON in advanced details), readable result card with images/links (raw JSON collapsed), run history. Admin intent templates, plan/cost preview, watchlists, visual evidence cards not mirrored (gap). Free tools only. |
| Marketers | Marketers | adapted | CRUD, name links to detail, referrals table with linked marketer/commission. Admin application/approval pipeline, terms versions, code retirement not mirrored (gap). |
| Referrals | Referrals | adapted | Status tabs + approve/reject/pay. Admin review dialog with mandatory reason + richer statuses not mirrored (gap). |
| Affiliate program | Program | adapted | Enable/rate/cookie/min payout/terms + KPIs. Admin public page texts, versioned contract, marketer groups not mirrored (gap). |
| Invoices & ledger | Invoices | match | Tabs الفواتير / القيود المحاسبية like admin, status chips, instant search, combined order+manual list, ledger from payment records, detail with payments/collected/outstanding + instalments. |
| Payments | Payments | adapted | List + detail (gateway attempts). Admin manual recording, confirm/refund/reverse, Tap payment links not mirrored (gap). Tap unconfigured: shown honestly. |
| Commissions | Commissions | adapted | List + new detail page (approve/reject, marketer link, payout route). Admin hold/release, adjust, reverse with reason, frozen rule snapshot, ledger not mirrored (gap). |
| Payouts | Payouts | adapted | Due per partner, pay-all with confirmation, honest transfer note. Admin withdrawal-request workflow with bank reference/date not mirrored (gap). |
| SaaS tenants & plans | Billing + Plan | excluded (super-admin) | Managing other tenants/plans is platform-only. Client equivalent: own subscription, invoices, upgrade/downgrade, locked modules visible with upgrade, usage vs limits. |
| AI & linking (MCP) | MCP | match (content tabs) | Tabs in admin order: status, MCP connections, blog & social (executor/pass card, Buffer, blog keys). Super-admin tabs (public tech assistant, Claude API) excluded and named; blog-keys platform-only, empty/refused for tenants. |
| Platform health | My page health | adapted | Tenant page status instead of infrastructure health (excluded). |
| Settings | Settings | match | Same frame/groups/keys/titles/icons/descriptions as admin, each pane a real form or honest link card. Grouped settings API extended (SEO, activity, security policy, knowledge, commission rules, finance rules, tracking policy). Admin storefront template/colour form is richer than client link cards (gap). |
| Audit log | Audit | match | Filtered tenant audit. |
| Account | Account | match | Profile/security/sessions via user menu. |
| Notifications | Notifications | match | Bell + list; badge counts unread only, like admin. |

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

## Screenshots

`screenshots/panel-parity-2026-12-29-v2/` — every page, admin vs
client, desktop 1440 and mobile 390, same labelled demo data, plus
side-by-side sheets. Zero horizontal overflow on client pages; admin
settings mobile overflow (48px) pre-exists.

## Known remaining gaps (not claimed as parity)

No daily reminder engine for tenant requests; tenant
orders CSV exports the filtered set; visit-journey totals cover tenant
orders only; lead WhatsApp reference is lookup-only (no one-click
generation); lead marketer column usually reads «بدون مسوق»; email/
invoice buttons open their pages without a deep link; links destination
picker/presets/marketer binding/
preview/click split; campaigns pickers/ROI funnel; analytics
drill-down/CSV/journey/heatmap; verification templates/plan preview/
watchlists; marketer application pipeline/terms/groups; referral
review-reason workflow; commission hold/adjust/reverse/ledger;
payments manual record/refund/reverse/Tap links; payout withdrawal
requests with bank reference; settings storefront template form;
commission rules are a single rule set, not admin's multiple scoped
rules.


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
