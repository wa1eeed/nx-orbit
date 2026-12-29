# Panel parity — admin panel vs client (tenant) panel

Updated 2026-12-29 (second pass, after the owner reported the first pass
still did not match: "the pages, all their elements and parts in the
client panel do not match the admin panel at all, and there are missing
capabilities").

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
| Commands | Commands | match | Queue/cancel workflow. |
| Content calendar | Calendar | adapted | Month/week/list + filters + workflow transitions. Admin countdown room + drag scheduling not fully mirrored (gap). Admin crash `Cannot read properties of undefined (reading 'map')` fixed (shape guards in calendar/blog/social + content service). |
| Blog | Blog | adapted | Stat strip, how-it-works, tabs (articles/social/guide/log/settings), CRUD + workflow. Admin topic-plan executor queue is platform-only. |
| Social media | Social | adapted | Stat strip, how-it-works, tabs, accounts + posts CRUD. Actual platform publishing stays honest: not configured until accounts/publisher are linked. |
| Media library | Media | adapted | Search/type filter, upload by file or URL. Admin orphan/displayed tabs are platform storage policy (excluded). Admin title aligned to «مكتبة الصور والمقاطع». |
| Orders (requests) | Orders | adapted | How-it-works, KPI strip, orders + inquiries tables, fulfilment editor, status workflow, detail page. Admin CSV export + bulk actions not mirrored (gap). |
| Digital services | Services | match | `catalogueView` restored (it was missing — services/products/plans pages crashed). |
| Products | Products | match | Same catalogue workflow. |
| Subscriptions (plans sold) | Plans | match | Same catalogue workflow. |
| Bookings | Bookings | adapted | Booking services + bookings. Card hold/deposit/auto-refund/WhatsApp reminders/multi-branch remain deferred by owner decision. |
| Leads CRM | Leads | adapted | List/detail/convert/notes/archive. Admin pipeline/funnel depth not fully mirrored (gap). |
| Emails | Emails | adapted | Compose to own contacts only, campaigns, honest skipped state when mailer unconfigured. Fixed `mailer.status().catch is not a function` 500. |
| Customers | Customers | match | List + detail. |
| Forms | Forms | match | Forms + submissions. |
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
| AI & linking (MCP) | MCP | adapted | Tenant MCP tokens/instructions. |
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

Calendar countdown room/drag scheduling; orders CSV/bulk; leads
pipeline depth; links destination picker/presets/marketer binding/
preview/click split; campaigns pickers/ROI funnel; analytics
drill-down/CSV/journey/heatmap; verification templates/plan preview/
watchlists; marketer application pipeline/terms/groups; referral
review-reason workflow; commission hold/adjust/reverse/ledger;
payments manual record/refund/reverse/Tap links; payout withdrawal
requests with bank reference; settings storefront template form;
commission rules are a single rule set, not admin's multiple scoped
rules.
