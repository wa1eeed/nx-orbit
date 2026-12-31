# Changelog

## [Unreleased] — 2026-12-31 (uniform plan cards, More button, language purity, unified NX footer)

- Plan cards on the platform home are one folded size (three equal
  columns, shared min-height, grid aligned to the start so expanding
  one card never stretches its neighbours; one column on mobile).
  Each card shows the plan name, monthly price and its top five
  features; «المزيد»/More (with the remaining count) reveals every
  other feature inside the same card and «أقل»/Less folds it back,
  with `aria-expanded`/`aria-controls`, a smooth height transition
  and reduced-motion support.
- Features are derived only from `plan.modules` — exactly what the
  plan enables, the same 23-module registry the admin plan editor
  toggles (only `=== true` opens, matching server entitlements) —
  plus `plan.limits` lines. A zero limit is never advertised and a
  null limit reads as unlimited («بلا حد» / "Unlimited …"). Live
  distribution unchanged: Starter 5 modules (10 lines with limits),
  Growth 19 incl. سمعة قوقل (27 lines), Pro all 23 (34 lines);
  prices unchanged (0/99/249 SAR, demo-labelled).
- No Arabic/English mixing in plan names or features: the feature
  dictionary now covers all 23 modules descriptively in each
  language (Arabic lines carry no Latin letters — the AI connection
  reads «ربط مساعد الذكاء»; English lines carry no Arabic), registry
  Arabic name for that module is Latin-free, fallbacks are stripped
  of the other script, and migration
  `100_plan_name_language_purity` fixes the demo plans' English
  names (`Demo plan: … (demo)`) where they still carry the seeded
  Arabic word — name only, idempotent.
- Unified NX footer on the platform marketing page, quoted from the
  live nx.sa footer: same structure (CTA band, brand + contact +
  framework seals, Services/Solutions/Company columns, bottom bar),
  order, copy and styling values, including the original NX logo
  and VAT logo files referenced directly from nx.sa (the same
  original files, never redrawn) with the VAT
  logo in its nx.sa position beside the copyright/CR line. Links
  stay on nx.sa for NX services/solutions/affiliate/legal pages
  (the old Orbit legal links were dead 404s); only logo home,
  sectors, blog and contact point at their real Orbit pages.
  Tenant storefront footers are untouched.
- SEO/AEO/GEO + llms in the same batch: platform JSON-LD
  SoftwareApplication now carries an Offer per published plan
  (monthly price, demo-labelled description, page-language name)
  and a featureList from the full module registry; llms/llms-full
  list the published plans with prices and module counts.
- Assets: app.js v16, modern.css v5. Guard test
  `orbit-plans-footer-static`; screenshots + measurements in
  `screenshots/orbit-plans-2026-12-31/`.

## [Unreleased] — 2026-12-31 (landing creative pass: dead blank + light panel simulation)

- Dead blank fixed at the root: the reveal observer used a 0.2 visibility
  ratio, which the several-screens-tall modules section can never reach,
  so it stayed `opacity:0` — the empty stretch the owner saw between
  «كل نشاطك. كل أرقامه. في شاشة وحدة.» and the control section. Reveal
  now fires on any intersection (`threshold:0` + rootMargin) with a
  fail-safe timer; content can never stay hidden behind an animation.
  Story rhythm tightened (section margin 96→72px, mobile 64→52px) and
  narrative bridges connect desk → modules → control with a sentence
  and line, so sections read as one story.
- Hero simulation is now light, styled as an excerpt from the actual
  Orbit panel: window bar, side navigation, search/notifications/avatar
  top bar, module tabs (orders/bookings/payments/Google reputation),
  and a rotating activity feed of panel-voice sentences («تم تأكيد حجز
  الخميس 3:00 م وإرسال التذكير للعميل» …). Still labelled illustrative
  sample data; auto-cycles, stops on interaction/off-screen, honours
  reduced motion. Formal business palette and tenant separation kept.
- Assets: app.js v15, modern.css v4, modern.js v4. Guard test in
  `platform-story-static`. Screenshots + motion in
  `screenshots/orbit-landing-creative-2026-12-31/`. Visible copy, plans
  and FAQ unchanged, so llms/SEO/AEO/GEO surfaces stay in sync.

## [Unreleased] — 2026-12-31 (platform marketing home radical rebuild)

- Separation fix: the platform home mixed the marketing story with the
  tenant catalogue (`viewHome` rendered services/products/subscriptions/
  booking sections and tenant nav on orbit.nx.sa, so «حجز موعد» and demo
  cards appeared). The home is now two render paths:
  `viewPlatformHome` (marketing only) and the unchanged tenant catalogue
  home. Platform nav is الرئيسية/الوحدات/القطاعات/سمعة قوقل/الباقات/
  الأسئلة الشائعة with section anchors; tenant pages keep their full
  catalogue nav, sections and design. Guard tests in
  `platform-story-static` + `tenant-separation`.
- New marketing structure addressing establishments and entrepreneurs
  together: centred formal hero with Google-reputation badge, management
  questions (today / with Orbit), sector tabs with labelled simulation,
  management screen with KPIs and «يحتاجك الآن», ten numbered alternating
  modules («كل اللي تحتاجه، جاهز», incl. سمعة قوقل with approval stamp),
  control & permissions, approval rules, four start steps, labelled
  sample estimate calculator, published platform plans (demo prices
  labelled as-is), management FAQ, three closing paths. Style and
  selling rhythm inspired by repma.io/ar; all copy and visuals original.
- Formal business palette for the platform page only
  (`body.platform-page` in modern.css): deep institutional navy
  `#0b1f3a`, white, blue-grey mist `#f2f5f9`, official petrol green
  `#0c5c46`, disciplined gold `#7a5a10`/`#d9b45c` accents. Every text
  pair contrast-tested ≥4.5:1 (body ≥7:1); Tajawal throughout. Tenant
  pages keep the warm identity untouched.
- SEO/AEO/GEO + llms in the same batch: platform title/description
  address establishments and entrepreneurs; platform JSON-LD is
  Organization/WebSite/SoftwareApplication/FAQPage (FAQ mirrors the
  visible page; admin-edited FAQ overrides both); platform sitemap and
  llms/llms-full/.well-known describe modules, sectors, reputation,
  plans and FAQ with no tenant catalogue. Tenant surfaces unchanged.
- Assets: app.js v14, modern.css v3, modern.js v3. Screenshots
  (before/after, 1440 + 390, home + tenant + sector, motion frames) in
  `screenshots/orbit-landing-radical-2026-12-31/`.

## [Unreleased] — 2026-12-31 (reputation plan gate + sample preview)

- Fix: migration 098 never added `reputation` to any plan, so every
  tenant hit the upgrade gate. Owner decision: سمعة قوقل starts at
  the middle plan — migration `099_reputation_plan_gate` adds it to
  demo-growth and demo-pro only. Starter/trial tenants now browse a
  read-only labelled sample preview of all nine tabs
  (`GET /api/app/reputation/preview`) with a clear upgrade CTA; every
  real action and connection stays module-gated (403
  `upgrade_required`).
- Billing/plan pages: the plan a trial sits on is marked current
  («أنت في الفترة التجريبية», disabled) instead of offering to
  activate a trial the tenant is already in. subscriber.js v24.
- Orbit Admin plan editor now lists every module (reputation, emails,
  forms, integrations, commands, design were missing — saving a plan
  could silently strip them); toggling a module on a plan applies to
  its tenants immediately. Per-tenant exception dialog shows the
  plan value and the effective result per module, overrides beat the
  plan, and plan/override changes are audit-logged. Super-admin only;
  tenants cannot edit their own entitlements. admin.js v72.

## [Unreleased] — 2026-12-31 (Google Business reputation module: سمعة قوقل)

- New module `reputation` (migration `098_reputation`), identical page,
  place (marketing group, after verification), buttons, tabs and
  workflow in Orbit Admin (`#/reputation`, platform tenant,
  `reputation.read/manage` permissions) and every tenant panel
  (`#/reputation`, module-gated per plan/override, locked view with
  upgrade path). One shared handler table drives
  `/api/hub/reputation/*` and `/api/app/reputation/*`; strict tenant
  isolation (foreign id = 404). Assets: admin.js v71, subscriber.js v23.
- Features: review inbox with star-band reply settings (tone, Saudi
  dialect/fusha/English, signature), templates, generated drafts,
  editor, owner approval before any publish (full auto-reply only by
  explicit owner setting + per-band rules); complaint analysis
  (areas, critical incidents, wont-return, staff by name, branch
  comparison); Google posts (schedule, approval, photo, CTA buttons,
  all-locations); profile management (hours, phone, links,
  description, photos, apply-to-all, verification status); alerts;
  reports + CSV export; Q&A (Orbit addition beyond the reference);
  team permissions + audit log.
- Smarter connect: one step — sign in with Google, pick the business
  from the account list (no ids), locations discovered and matched to
  Orbit branches by name/address similarity for one-tap confirmation,
  first sync imports reviews/photos/posts/hours/questions, Pub/Sub
  notifications when approved else quota-aware polling, clear
  connection state and one-step reconnect on expiry. Works from day
  one before Google API approval: manual/CSV import and a
  review-request link + QR.
- Honest limits: live Google needs Business Profile API approval for
  the platform project + OAuth keys in Coolify env only
  (`GOOGLE_OAUTH_CLIENT_ID/SECRET`, optional `GBP_PUBSUB_TOPIC`).
  Unconfigured/unconnected external actions refuse or stay
  `pending_google`/`local_only` — never claimed published. No
  scraping. Tokens sealed, never returned to any UI.
- Tests: `backend/test/reputation.test.js` (fake Google: connect,
  first sync, match, publish; isolation; gate; approval honesty) and
  `reputation-static.test.js` (panel parity guard).

## [Unreleased] — 2026-12-31 (platform story redesign: pf-* sections, llms-full)

- Platform home and `/solutions/*` pages rebuilt as a calm storytelling
  page in Orbit identity (warm paper, ink-navy, brass, petrol; danger
  red only for "needs you"): centred hero (badge, large title, one
  primary button, two reassurance checks) with the interactive
  simulation below it auto-cycling its tabs until first interaction,
  a moving strip (pauses on hover), a dark sector section with chips
  rotating every 4.2s and stopping permanently at first touch, a
  before/after pain section, a management-screen simulation (typed
  greeting, big counters, "needs you" list, expanding bars), the
  approved benefits and nine modules developed with unified checks,
  a dark control section with working switches, clear rules with an
  approval stamp, four start steps, an illustrative estimate
  calculator (sample numbers, not a quote; published plans unchanged
  below it) and start paths by business size. All `pf-*` classes,
  rendered only behind `!tenantPage()`; tenant pages, both panels and
  `design.css` untouched. Simulations labelled with sample names and
  numbers; reduced-motion shows final states; simulations pause
  off-screen (IntersectionObserver). Assets: app.js v13, modern.css
  v2, modern.js v2.
- SEO/llms in the same batch: new `/llms-full.txt` (complete index,
  linked from `llms.txt`), `/.well-known/llms.txt` mirror, sector
  solution pages (ar+en) added to sitemap and llms (platform only),
  robots points agents at both llms files. Guard:
  `backend/test/platform-story-static.test.js` (gate, labels,
  behaviour hooks, llms surfaces, computed contrast pairs).

## [Unreleased] — 2026-12-30 (booking completion: branches, card hold, deposit, auto-refund, WhatsApp reminders)

- Bookings are complete and identical in the platform admin panel and
  every tenant panel (same tabs — الحجوزات / خدمات الحجز / الفروع /
  السياسة والتذكير — same place, buttons and workflow; only business
  data and plan permissions differ), closing the named deferred gap
  "card hold/deposit/auto-refund/WhatsApp reminders/multi-branch"
  (migration `097_booking_branches_payments`, shared core in
  `modules/orbit/service.js`, admin.js v70, subscriber.js v22,
  storefront app.js v12).
- Multi-branch: each branch has its own working days/hours/blackouts,
  address and services (service↔branch assignment; unassigned = every
  published branch); capacity is counted per branch, the public booking
  page asks for the branch first and shows that branch's slots only,
  and a branch/booking id of another business answers 404.
- Money, honest limits: a booking service takes no payment, full
  payment, a deposit (fixed or percent) or a card hold (Tap authorize,
  capture/void from the bookings list). Deposit/hold/capture/void/
  refund run only on the business's own Tap keys (platform admin on the
  platform keys); unconfigured shows disabled with an Arabic
  explanation in both panels and on the public page, and the server
  refuses (503 `payment_not_configured`). A hold is never a payment,
  test-mode authorizes/captures confirm nothing, and a failed hold
  cancels the booking and frees the slot.
- Cancellation policy per business (deadline hours + refund percent +
  late percent), snapshotted onto each booking and applied for real on
  cancel: inside the policy the paid deposit/full amount is refunded
  automatically through Tap, outside it the late percent applies
  (0 = no automatic refund, reason shown on the booking); an authorized
  hold is voided instead. Nothing is claimed refunded unless Tap
  accepted it (`REFUNDED` vs `refund_pending` are distinct states).
- WhatsApp reminders run only on the business's own Meta Cloud API
  integration (phone-number id + sealed token + approved template,
  configured in the policy tab of both panels; token never returned).
  Unconfigured or failed WhatsApp falls back to the existing email
  sender and always lands a panel notice; the stored reminder status
  says exactly what happened (`sent` whatsapp/email,
  `skipped_not_configured`, `failed`) and nothing is sent from a
  platform number. The existing mail sender address is unchanged
  (tenant-domain From remains a separate item).
- API: admin `/api/hub/orbit/booking-page|booking-branches|
  booking-settings|bookings/{id}` (+ `capture-hold|void-hold|refund|
  remind`), tenant twins under `/api/app/booking-page|booking-branches|
  booking-settings|bookings/{id}` (+ same actions, owner/admin for
  money/settings), public `GET /api/orbit/booking-branches`, slots take
  `branch_id`, booking create takes `branch_id`, and the Tap webhook
  also verifies/re-reads `auth_…` authorize events. Docs: API.md,
  openapi.json, DATABASE.md, PANEL-PARITY.md and the generated
  references updated in the same batch.
- Tests: `booking-completion` 10/10 + `booking-completion-static` 2/2
  on isolated PostgreSQL with fake Tap and fake WhatsApp (branch
  hours/capacity/isolation, unconfigured-Tap refusal, deposit paid →
  inside-policy auto-refund, outside-policy no refund with reason,
  card hold authorize→capture, failed hold frees slot, void on cancel,
  WhatsApp reminder sent through the tenant fake only, unconfigured
  reminder honest skipped + panel notice, admin/tenant payload shape).
  Related suites: hub-orbit + hub-saas + tenant-separation +
  panel-parity-static 35/35. Screenshots:
  `screenshots/booking-completion-2026-12-30/` (admin vs tenant
  bookings/branches/policy + public branch choice, 1440 + 390,
  labelled demo data, zero console errors and zero horizontal
  overflow).

## [Unreleased] — 2026-12-30 (tenant marketer portal)

- A tenant's marketer now has their own sign-in at
  `/{username}/affiliate/portal` (+ `/en`), closing the named parity gap
  "no marketer portal/login for tenants". They see their own referral
  link and code, clicks, referrals (reference, interest, stage and money
  only — never customer name/phone/email/message), commissions, wallet
  balances, payout details, withdrawal requests and tracking links.
  Money still moves only through the finance engine on confirmed
  collected payments; nothing is estimated and no payout is claimed sent.
- Account lifecycle stays with the tenant: the application form sets the
  portal password, approval/suspension in the tenant panel govern access,
  suspension/rejection/closure deletes portal sessions in the same
  transaction, and the marketer page in the panel issues the one-time
  activation/reset link (shown once to copy), ends sessions, resets
  two-factor and unlocks. Manual marketer creation accepts an email.
- Security mirrors tenant accounts (migration
  `096_tenant_marketer_portal`): bcrypt password hash, hashed session
  tokens in an httpOnly SameSite=Strict cookie (`orbit_marketer`),
  failed-login lockout under the tenant security policy, optional TOTP
  two-factor with sealed secret, replay protection, hashed single-use
  recovery codes and a 10-minute pending-MFA session. Isolation is
  structural: the account carries tenant + profile, every read is keyed
  by that pair, naming another business answers 404, and platform admin
  still reads platform marketers only.
- API: `/api/orbit/marketer/*` (login, mfa, logout, forgot, set-password,
  me, referrals, commissions, wallet, payout-details, withdrawals
  + cancel, password, mfa setup/enable/disable/recovery-codes) and
  tenant-panel `/api/app/affiliates/{id}/portal` (+ link, sessions/end,
  mfa-reset, unlock). Docs: API.md, openapi.json, DATABASE.md,
  PANEL-PARITY.md and the generated references updated in the same batch.
- Tests: `marketer-portal` 9/9 on isolated PostgreSQL (apply → blocked
  before approval → approve → sign in; cross-business/cross-marketer
  404s and no customer-identity leak; pending referral pays nothing and
  cannot be marked paid; payout details/withdrawal/cancel inside his own
  money; suspension kills the live session; lockout + tenant unlock;
  one-time activation link; TOTP + recovery code single use; password
  change ends other sessions). Related suites: marketing/finance parity,
  final-sweep marketing and tenant separation 32/32. Screenshots:
  `screenshots/marketer-portal-2026-12-30/` (portal login/dashboard and
  tenant marketer detail/marketers, 1440 + 390, labelled demo data,
  zero console errors and zero horizontal overflow; the round also
  fixed the portal CSP blocking embedded fonts and a stray "null"
  beside the commissions button on the tenant marketer page).

## [Unreleased] — 2026-12-30 (last source before purchase, analytical only)

- Owner decision: commission stays with the first referral exactly as
  before (first valid touch, 90-day window, no logic/window/attribution
  change). Analytics → sources & campaigns in BOTH panels (/admin and
  /app, same card, same place) now additionally reads «آخر مصدر قبل
  الشراء» beside «أول إحالة — عليها العمولة»: purchases and collected
  SAR value per first marketer (with recorded commission) and per last
  recorded source/campaign/marketer touch before the purchase, from
  recorded rows only; purchases with no recorded visit/referral sit in
  an explicit not-recorded bucket. Shared read model
  `backend/src/modules/analytics/attribution-reading.js`, served as
  `attribution_reading` on both analytics overview endpoints,
  period-only (`filters_applied: false`), strict tenant isolation
  (tenant reads own data, platform admin platform data, foreign
  visitor 404).
- `model: 'last_touch'` on the attribution policy endpoint (admin and
  tenant, previously refused `not_supported` on both) is now the
  analytical reading: it returns the current first-touch policy
  unchanged with `analytical_only: true`, creates no policy version and
  changes no window. The tracking-policy page in both panels explains
  this in plain Arabic and links to the reading.
- Visitor journey prominence (owner 2026-12-30): the «رحلة الزائر»
  button on every visit card with a visitor id is now primary-styled in
  both panels — overview tab «آخر الزيارات» (with a one-line hint),
  live visits tab, same place/shape, opening the same journey dialog.
- Tests: `attribution-last-touch` 4/4 on isolated PostgreSQL (first
  marketer → return via second source/marketer → purchase: attribution
  and commission stay with the first, 90-day window intact, analytical
  reading shows both, isolation, policy request changes nothing,
  platform reading platform-only, commission withheld without
  `commissions.read`). Related suites: visitor-journey 5/5,
  marketing-panel-parity 10/10, final-sweep-sales 8/8,
  settings-integrations-parity 14/14; pre-existing failures unchanged
  (hub-analytics 5/7 pixels/launch-title, hub-tracking 1/12 stale
  nx.sa landing assumptions). Screenshots:
  `screenshots/last-touch-analytical-2026-12-30/` (admin vs tenant,
  overview/sources/visits, 1440 + 390, labelled demo data, zero
  horizontal overflow).

## [Unreleased] — 2026-12-29 (visitor journey + analytics tabs audit)

- Root cause of the duplicated journey rows: tenant storefront recording
  inserted one `visits` row per page view with no `page_view` events
  (historical legacy rows merged by migration
  `095_sessionize_legacy_visits`).
  `recordVisit` now goes through the shared tracking engine (one 30-minute
  session + one `page_view` event per page, bot filter, geo, full UTM);
  the storefront beacon also sends title/`utm_content`/`utm_term`.
- New shared read model `backend/src/modules/analytics/journey.js` serves
  both panels identically: legacy duplicate rows group into sessions
  (30-minute window, new marketing source starts a new session), repeat
  pages collapse with ×N, duration is `null` (shown «—») when unmeasured,
  Riyadh-day counters (total / today / last 7 / 30 / 90 days, page views,
  active days), summary (latest source/channel/campaign, device/browser/OS,
  country/city only when recorded, language only from `/ar`/`/en` path,
  lead/customer links), session pagination, strict tenant isolation
  (foreign visitor = 404; platform admin reads platform visitors only).
  Journey dialog rebuilt in both panels: summary card with total-visits
  rectangle and small breakdown counters, info grid, grouped sessions.
- Analytics tabs audited end to end (overview, pages, sources, visits,
  audience, conversion) in both panels; fixes: unified page-view definition
  (KPI = daily series = sources; entry view counted once per visit with no
  `page_view` event), average duration over measured sessions only (`null`
  when none, never «0 ث»), visitor→lead counts only leads with a visit,
  channel/page/entry/source lead counts bounded to the period, engagement
  total includes form submits, collected card gets previous-period trend,
  share percentages use real totals with `<1%`/one-decimal display,
  duplicate channel/device donuts removed from overview, empty-period
  guidance card, page path not duplicated when it equals the label,
  «أعلى 200/100/300» truncation flags instead of silent caps, UTM tree
  collapses empty `(none)` levels and every level can filter, referrers no
  longer drill into a source filter that excludes campaign visits, Arabic
  CSV headers/values, panel-specific Arabic notes served by the API and
  rendered (tenant no longer shows platform notes), tenant visits-feed
  route registered (`/api/app/analytics/visits` was missing), tenant
  language split ar/en/other like admin.
- Tests: `visitor-journey` 5/5 on isolated PostgreSQL (sessionization,
  legacy grouping + counter boundaries, isolation, KPI definition unity);
  related suites 22/24 with 2 pre-existing failures (pixels consent,
  NX Launch title). Screenshots: `screenshots/analytics-journey-2026-12-29/`
  (28 files, every tab + journey, admin vs tenant, 1440 + 390, zero console
  errors, zero horizontal overflow).
- The same fixes were prepared locally in NX Admin Hub (`nx-website`,
  admin only) pending owner approval before any push/deploy there.

## [Unreleased] — 2026-12-29 (final panel-parity sweep: every page)

- Catalogue/bookings/overview/account/team/design/billing/health rebuilt
  to admin (catalogue and bookings were thinner than claimed; Billing/Plan
  crashed on undefined `planCard`; health labels were empty). Tenant 2FA
  matched to admin (TOTP, recovery codes, pending-MFA login; migration
  `093_tenant_two_factor.sql`); admin MFA attempt counting now commits on failure. Module gates
  on catalogue/bookings reads, foreign id 404 before the gate.
- Sales gaps closed: per-tenant request reminder engine incl. lead-less
  requests, email/invoice deep links, one-click WhatsApp reference,
  admin-identical leads CSV, visit-journey totals, campaign webhook
  events; `last_touch` refused identically to admin.
- Marketing/finance gaps closed: tenant public affiliate page
  `/{username}/affiliate` (migration `094_marketing_final_sweep.sql`), group commission rate in the
  math (rule > group > program), unified net commission base, honest
  legacy-paid display, real marketer attribution, campaign ROI on proven
  attribution, analytics mobile filter padding fixed.
- Tests: final-sweep catalogue 19, sales 8, marketing 7, plus related
  parity/saas/isolation suites on isolated PostgreSQL; static 114/119
  (5 pre-existing `admin-static`). Screenshots:
  `screenshots/final-sweep-2026-12-29/` (every page, admin vs client,
  1440 + 390). Remaining named gaps in `docs/PANEL-PARITY.md`.

## [Unreleased] — 2026-12-29 (settings, integrations & AI-linking parity)

- Settings (all 17 sections), integrations/pixels, AI & linking (MCP),
  commands, audit, notifications and page health are near-verbatim admin
  copies on tenant data. Dead settings are live: storefront template/
  colours/shipping, general contact/WhatsApp, activity/sections/hero,
  SEO injection + per-tenant sitemap/robots/llms, email status/events/
  inbound replies, leads intake, tracking policy versions, security
  policy (idle session + login lockout; tenant 2FA still unavailable and
  named). Knowledge base gets admin approval/versions UI on the existing
  tenant API. Migrations `091_mcp_audit_notifications_parity.sql` (audit channel/entity/before-after +
  append-only, per-tenant notification rules/reminders) and `092_settings_integrations_parity.sql` (sealed
  webhook secrets, login lockout, session device).
- Integrations: webhook tenant isolation in delivery and admin lists
  (was cross-tenant), real tenant events with validation, SSRF URL
  checks, sent/failed counters, test + delivery log + secret rotation,
  sealed secrets shown once. Nine pixel/verification fields with format
  validation, injected into the tenant's own public page behind visitor
  consent with a matching CSP.
- MCP: client types, permission presets, edit/test/rotate, connector
  URL path (`/mcp/tenant/<token>`), tool catalog, scope+module filtered
  `tools/list`, executor/pass registry, last assistant actions. Audit
  mirrors admin (channel chips, entity filter, before/after). Notification
  rules matrix + reminders are per tenant and actually govern delivery.
  Secret reveal fixed for Tap/Buffer/blog ids (password + audit + limit).
- Tests: settings-integrations 14/14, mcp-audit-notifications 7/7,
  structural 12/12; related suites 195 pass on isolated PostgreSQL.
  Screenshots: `screenshots/settings-integrations-parity-2026-12-29/`
  (132 + 66 side-by-side, zero console errors/overflow on tenant pages).

## [Unreleased] — 2026-12-29 (marketing & finance parity screenshots)

- Visual review: 86 screenshots + 44 side-by-side sheets in
  `screenshots/marketing-finance-parity-2026-12-29/` (admin vs tenant,
  1440 + 390, identical labelled demo data); zero tenant horizontal
  overflow and zero app console errors measured. Fixes from the review:
  tenant panel now runs admin `labelTables()` (mobile tables stack as
  cards instead of overflowing), admin tracking destinations no longer
  500 (missing `WHERE`), admin CSP allows the inline styles its views set.

## [Unreleased] — 2026-12-29 (marketing panel parity: exact admin copy)

- Tracking links, campaigns, analytics (six admin tabs, drill-down,
  CSV, visitor journey, heatmap), landing performance, verification
  center (intent templates, plan preview, watchlists, visual evidence
  cards; free tools only under the plan `verify_runs_month` quota),
  marketers (application/approval/suspension/closure, code alias +
  retirement, groups, versioned terms), referrals (mandatory-reason
  review, richer stage; approval only on confirmed collected payment)
  and the affiliate program (public-page texts, versioned contract,
  groups) are near-verbatim admin copies on tenant data. Backend
  `marketing-panel.js` mirrors admin shapes under `/api/app/...`
  (foreign id 404, locked module 403 `upgrade_required`); migration
  `080_marketing_tenant_parity` adds tenant group keys,
  `tenant_affiliate_terms`, referral stage/review fields and
  `campaign_tenant_*` pickers. Platform-admin marketing services read
  platform data only; tenant short-link clicks record visits under the
  link's tenant. Super-admin exclusions: Monid key, catalog sync,
  platform quota allocation, agent/MCP card. Named additions: manual
  marketer creation, referral paid chip.
## [Unreleased] — 2026-12-29 (finance panel parity: exact admin copy)

- Finance summary, invoices & accounting entries, payments, commissions,
  payouts/withdrawals and commission rules in settings are now
  near-verbatim copies of the admin pages (same components, classes,
  button places, tabs and element order), running the super-admin finance
  engine (`modules/finance/service`) tenant-scoped through the new
  `modules/saas/finance-panel.js` under `/api/app/finance/*` (admin
  shapes; foreign tenant id = 404 on every endpoint; locked finance /
  affiliate modules visible with upgrade and `403 upgrade_required`;
  writes manager-only, staff read-only).
- Migration `090_finance_tenant_parity` adds `tenant_id` (backfilled and
  defaulted to the platform tenant) to payment_records, commission_rules,
  commission_records, commission_ledger, payout_records,
  withdrawal_requests, accounting_entries, gateway_charges,
  affiliate_groups and referrals, makes payment external references and
  affiliate group keys unique per tenant, adds tenant catalogue product
  scope (`orbit_product_id`) to payments/rules/invoices, and lets an
  order commission link to a tenant referral. Platform admin finance now
  reads platform money only. Approved/paid legacy tenant referral
  commissions are backfilled into commission_records + ledger with the
  frozen program-rate snapshot; paid rows keep `payout_id` null (no bank
  reference fabricated).
- Full admin workflow for tenants: invoice issued / partially paid /
  paid / void with instalments and accounting entries; manual payment
  record / confirm / fail / refund / reverse with audit history; Tap
  payment links from the tenant's own keys (unconfigured = disabled with
  explanation and server `409 tap_not_configured`; test captures never
  confirm, the verified live webhook confirms); commission only on a
  confirmed collected payment, with hold/release, adjust, reverse with
  reason, recalculate, frozen rule snapshot and append-only ledger;
  withdrawal requests that reserve payable balance and pay only with a
  bank reference and date (the panel records the tenant's own transfer).
  Store order invoices/payments merge into the admin-shaped lists
  read-only; a paid store order earns its commission in the same ledger
  (active scoped rule on the net base, else the tenant program rate on
  the order total). Commission rules are admin's multiple scoped rules
  (marketer/group/catalogue item/campaign); the customer invoice button
  prefills the customer. Named differences are listed in
  `docs/PANEL-PARITY.md`.

## [Unreleased] — 2026-12-29 (emails, customers & forms panel parity: exact admin copy)

- Emails: the tenant page is now a near-verbatim copy of the admin email
  center (12-metric hero, 7/30/90-day ranges, 14-day chart, messages /
  bulk-campaign tabs with counters, delivery-state chips, campaign and
  message details with tracking tiles and preview iframe, compose
  single/segment/all with audience filters, recipient count, live preview
  and the admin draft-review dialog; send errors render beside the send
  button with the real reason). Backend `emails-panel.js` mirrors admin
  shapes under `/api/app/emails*`, tenant-scoped (foreign id 404, locked
  module 403 `upgrade_required`), recipients only from the tenant's own
  leads, sender identity from the tenant's own settings, honest
  sent/failed/skipped states. Migration `077_emails_tenant_parity` adds
  `tenant_id` to `email_events`/`email_optouts` (opt-out is per tenant)
  and the campaign `skipped` state; platform admin email reads platform
  data only. The From address stays the platform's verified address with
  the tenant's name and reply-to (tenant-domain From needs the tenant's
  own verified domain — named exclusion).
- Customers: the tenant list is the admin list (status chips with counts,
  trash chip, search, same sortable table/columns) plus a named tenant-only
  manual-create header button; detail matches admin element order with
  full edit, opportunities, linked requests/payments/messages/leads, and
  delete/restore under admin rules. Backend `customers-panel.js` owns
  `/api/app/customers*` tenant-scoped; migration
  `078_customers_tenant_parity` adds tenant indexes only.
- Forms: the tenant page is the admin page (`#/forms`, `#/forms/:key`,
  same create dialog, seven-column table, full schematic field editor with
  all ten field types and options, `expected_version` saves with a clear
  409 conflict dialog, archive/activate, live preview, submissions with
  request/lead links). Backend `forms-panel.js` mirrors admin shapes;
  migration `079_forms_tenant_parity` adds the clean per-tenant
  `tenant_key` (stored key stays tenant-prefixed, same slug at two tenants
  is two forms, foreign/archived/platform = 404). Public tenant form page
  `/{username}/forms/{key}` submits through the single intake into that
  tenant's requests/leads only, with tenant-scoped bell/email notification
  (unconfigured mail recorded `skipped`).
- Visual side-by-side review: `screenshots/emails-customers-forms-parity-2026-12-29/`
  (emails list/campaign/message/compose, customers list/detail, forms
  list/editor/preview/submissions; admin vs tenant, 1440 + 390, identical
  labelled demo data).

## [Unreleased] — 2026-12-29 (orders & leads panel parity: exact admin copy)

- Orders/inquiries: the tenant page is now a near-verbatim copy of the
  super-admin requests inbox (kind/status chips, search and filters,
  bulk actions, CSV export, pagination) with the rich detail (visit
  journey, convert inquiry to order from the tenant's own catalogue,
  tenant Tap payment link with an honest unconfigured state, email reply
  recorded `skipped` when mail is unconfigured). Backend
  `backend/src/modules/saas/requests-panel.js` mirrors admin shapes
  under `/api/app/requests*`, tenant-scoped (foreign id 404, joins only
  inside the tenant); migration `075_requests_tenant_parity` adds
  `assigned_tenant_user_id` (tenant team, never a platform hub user) and
  the `skipped` request-message status. Tests: DB 11/11 + structural
  9/9 on isolated PostgreSQL.
- Leads CRM: the tenant page is now the admin pipeline — drag board
  with the seven admin stages, funnel metrics, list with chips/search/
  filters, rich detail (follow-up, reminders, duplicate merge, convert
  to customer + opportunity and the linked customer detail). Backend
  `backend/src/modules/saas/leads-panel.js` mirrors admin shapes under
  `/api/app/leads*` and `/api/app/customers/:id`, tenant-scoped;
  migration `076_leads_tenant_parity` adds the tenant assignee column
  and `tenant_id` on opportunities/WhatsApp interaction references.
  Intake isolation fixed: the same email at two tenants is two separate
  leads, and platform admin reads only the platform tenant's leads.
  Tests: DB 8/8 + structural 8/8 on isolated PostgreSQL.
- Visual review fixes (same pass): the super-admin requests inbox now
  reads the platform tenant only (list/stats/detail/bulk/attention/
  reminders/inbound matching — tenant orders no longer appear in admin);
  tenant leads/customer header actions restored (shell arity), orders
  KPI card matches admin, order money no longer renders «ليس رقمًا»,
  lead proposal/negotiation statuses are Arabic in the request hero,
  and the tenant detail grid no longer blows out past 390px on mobile.
- Honest remaining differences (named in `docs/PANEL-PARITY.md`): no
  daily reminder engine for tenant requests; tenant orders CSV exports
  the filtered set; visit-journey totals cover tenant orders only; the
  WhatsApp reference is lookup-only (no one-click generation); the lead
  marketer column usually reads «بدون مسوق» (no marketer); email/invoice
  buttons open their pages without a deep link. Visual side-by-side
  review: `screenshots/orders-leads-parity-2026-12-29/` (orders, leads
  board, order/inquiry detail, lead detail and a main dialog from each
  page; admin vs tenant, 1440 + 390, identical labelled demo data).

## [Unreleased] — 2026-12-29 (content parity frontend: exact admin copy)

- Tenant calendar/blog/social/media/commands and the blog & social tab of
  AI & linking are now the admin pages element-for-element (same order,
  header buttons, tabs with counters, dialogs, classes), consuming admin
  API shapes under `/api/app/content/*`. Tenant-only extras deleted
  (extra toolbars/search, accounts table, publishing queue table, manual
  post form, publish-now claim, permanent media forms, prompt dialogs).
  Structural regression test `content-panel-parity-static` pins tab/button
  order and forbids the extras returning. Visual side-by-side review done
  2026-12-29: 64 screenshots (every content page/tab/dialog, admin vs
  tenant, 1440 + 390, identical labelled demo data) in
  `screenshots/content-parity-2026-12-29/`, zero console errors and zero
  horizontal overflow; the only visible difference is the tenant trial
  banner (plan) and tenant identity. Tests: content/panel/SaaS/isolation
  DB suites 92/92 on isolated PostgreSQL, static parity 14/14;
  `admin-static` keeps its 5 pre-existing failures.

## [Unreleased] — 2026-12-29 (content parity backend: tenant content engine)

- Migration `074_content_tenant_parity.sql`: `tenant_id` (composite keys)
  on content streams/guides/guide versions/knowledge/revisions/runs,
  per-tenant run slot/open-run uniqueness, `assigned_tenant_token_id`,
  `tenant_content_connections` (pinned executor, pass times, sealed
  Buffer key, channels/queue/sync, 2,400-call budget + 12h 429 breaker,
  media policy), `tenant_article_versions`, executor pass/instant fields
  on tenant API tokens, `x` → `twitter` conversion, streams/guides seeded
  OFF/empty for every tenant, `commands` module granted to Growth/Pro
  demo plans (no plan granted it before). Platform rows stay platform's;
  rolling-deploy safe (defaults backfill to the platform tenant).
- Strict isolation: every content/articles/engine/connections/knowledge/
  media query is tenant-scoped; platform admin sees platform only, a
  foreign id answers 404, tenant-supplied `data.command` is refused,
  media lifecycle runs per tenant with its own policy/notification and
  usage sources (design/logo/products/blog/social), tenant soft-delete
  hides files from admin.
- Tenant API mirrors admin shapes/fields/transitions under
  `/api/app/content/*`, `/api/app/commands`, `/api/app/media*` (overview,
  calendar, items, topics, approve/return/cancel/retry/shared, streams
  run/stop, sync, status, guides, articles both languages with conflict
  check/preview/versions/publish/withdraw/proposals, own-Buffer
  connections, instant-starts, knowledge, media upload/orphans).
  Secret reveal `POST /api/app/content/connections/secrets/reveal
  {id, password}` (`buffer` | `instant:{token_id}`). Blog-keys stay
  platform-only (empty/refused; tenant blog is local). Default stream
  times match admin (05:37/08:00, sharing 10:55).
- Engine: per-tenant scheduling/runs/watchdog/delivery/sync; `tick()` is
  now called by the server — streams stay OFF until enabled, so nothing
  starts implicitly, but already-enabled streams and approved command
  posts now actually run/deliver. A post is delivered only through its
  owner's Buffer account; with no Buffer nothing is ever marked
  `published` locally (legacy transition/PUT paths fixed, slug locked
  after publication, article save preserves data/excerpt_en/review,
  scheduled articles publish at their time, retry never lands in the
  past, image upload accepts `alt`).
- Tenant MCP gains the content contract (`get_executor_status`,
  `claim_content_run`, instructions, submit article/posts/edit, complete,
  propose guide, knowledge) scoped to the tenant; notifications/audit for
  review/problem/command.done/executor.changed land in the tenant panel.
- Tests: new `content-tenant-parity` suite (isolation, Buffer owner,
  no-false-publish, executor scope, orphan policy, 429 breaker, gates)
  plus content/knowledge/media/SaaS/parity suites on isolated
  PostgreSQL.

## [Unreleased] — 2026-12-29 (panel parity second pass: one shared design system)

- Root cause of the mismatch: the client panel never loaded Tabler or
  `admin.css`; it carried a copied CSS layer that drifted plus an
  override layer, and lacked the admin `mapCls` class mapping. The
  client now loads the same stylesheets as admin in the same order;
  `subscriber.css` keeps tenant-only components only, and a regression
  test forbids copied admin tokens from returning.
- Sidebar/topbar/hero mirror admin exactly (groups, titles, icons,
  order, quick search, bell unread-only, user menu); client-only pages
  move to settings nav / user menu / palette. Overview rebuilt in admin
  order; settings rebuilt on the admin frame with real panes and an
  extended grouped-settings API (SEO, activity, security, knowledge,
  commission/finance rules, tracking policy).
- Capabilities completed: tracking links channel/UTM/expiry, campaigns
  objective/channel/dates, invoices ledger tab + chips + search +
  detail payments/collected/outstanding, commission detail page,
  verification typed fields + readable results, blog/social stat
  strips + tabs, orders KPI strip, analytics admin tabs, marketer and
  commission names link to details.
- Bugs fixed: admin calendar `reading 'map'` crash (shape guards),
  missing `catalogueView` crashing services/products/plans, emails
  `mailer.status().catch` 500, bell badge double-counting.
- Honest remaining gaps are listed in `docs/PANEL-PARITY.md` (calendar
  countdown room, analytics drill-down, payments refund/reverse, payout
  withdrawal requests, marketer pipeline, scoped commission rules, …).
  Tests: parity + SaaS + isolation suites 45/45 on isolated PostgreSQL.
  Screenshots: `screenshots/panel-parity-2026-12-29-v2/`.

## [Unreleased] — 2026-12-29 (panel parity: client panel mirrors admin page by page, workflow and design, migration 073_panel_parity)

- Every super-admin page now has a tenant equivalent in `/app` with the
  same capabilities, workflow (statuses/approvals/scheduling/transitions)
  and design (sidebar/header/cards/tables/spacing/typography/colours,
  light+dark), tenant-scoped with entitlement locks visible + upgrade.
  New pages: commands, notifications (+bell), emails, forms, referrals,
  affiliate program, split finance (invoices/payments/commissions/
  payouts), integrations (webhooks/pixels/Buffer), account/sessions,
  page health, landing performance, and detail views (order/request,
  lead, customer, affiliate, link, campaign, invoice, payment).
  Enriched: calendar month/week/list + filters, analytics ranges +
  devices + funnel, social publishing queue, media search/edit,
  grouped settings like admin, audit search, overview attention strip.
  Workflow transitions endpoint for content
  (planned→review→approved→scheduled→published, 409 on illegal),
  lead→customer conversion, request email reply, invoice instalments
  (issued→partially_paid→paid), payout batch. Super-admin-only stays
  out: SaaS tenant/plan administration and platform infrastructure
  health (adapted to tenant page health + own billing/plan).
  Checklist: `docs/PANEL-PARITY.md`. Screenshots:
  `screenshots/panel-parity-2026-12-29/`.

## [Unreleased] — 2026-12-29 (AI design v2: full-page radical design + design chat, migration 072_tenant_design_v2)

- Full-page radical design per tenant per page (home, services, products,
  bookings, blog, inquiry, client login): custom HTML/CSS stored as data,
  sanitized and CSS-scoped server-side (scripts/handlers/iframes/forms
  stripped; @keyframes renamed scoped, @media/@supports, gradients,
  transforms, transitions, background images and video posters from tenant
  media or https allowed). Dynamic placeholders (`{{services}}`,
  `{{products}}`, `{{plans}}`, `{{booking_form}}`, `{{inquiry_form}}`,
  `{{blog_posts}}`, `{{tenant_name}}`, `{{logo}}`, `{{nav}}`,
  `{{account_buttons}}`, contact fields) keep commerce/booking/inquiry
  working inside any radical design; standard design is the fallback.
  Draft/preview/publish/versions/rollback as before, now per page too.
- Background control (color/gradient/image, overlay, blur, position,
  fixed), hero media control (image/poster, fit, focal position, overlay,
  height), header system (variants with harmonized button size/style/
  radius derived automatically, logo size, nav alignment, sticky/
  transparent/glass, mobile menu styles, login/register/language toggles,
  custom CTA), motion system (presets, hero entrance, reveal, marquee,
  counters, hover, parallax-lite, speed; reduced-motion respected), and
  allowed font stacks (Tajawal/system/serif/rounded).
- Smart design chat inside the editor: the client connects their own AI
  key (OpenAI / Anthropic / OpenAI-compatible, sealed at rest, never
  returned; SSRF-guarded base URL) and designs conversationally
  («خلي الخلفية داكنة وحرك الهيرو»); replies apply as a draft with live
  preview, publish stays the owner's click. Cost is on the client's key.
  External assistants keep working over tenant MCP, expanded with
  `get_page_design`, `set_page_design`, `set_background`,
  `set_hero_media`, `set_header_design`, `set_motion`,
  `list_placeholders`; the design guide now teaches full-page radical
  design with mandatory commerce placeholders and inspiration-by-style.
- Panel API: `POST /api/app/design/page|background|hero-media|header|motion`,
  `PUT|DELETE /api/app/design/ai-key`, `POST /api/app/design/chat`
  (rate-limited). Migration 072 adds sealed AI-key columns to
  `tenant_designs`. Templates store/clinic/subscriptions now ship radically
  different custom home pages with backgrounds and motion.
- Screenshots: `screenshots/ai-design-v2-2026-12-29/` (dark cinematic
  store, editorial clinic, playful subscriptions, editor + chat,
  desktop + mobile, demo data).

## [Unreleased] — 2026-12-29 (radical per-tenant AI design, migration 071_tenant_ai_design)

- Each business can now design its page radically with AI, as data —
  no deploy per client. Design spec = tokens (palette, type scale and
  weights, radius, density, shadow, motion, light/dark), layout variants
  (6 heroes, 5 navbars, 5 footers), hero copy, and an ordered section
  library (features, gallery, testimonials, pricing, FAQ, stats, CTA,
  plus the live commerce sections) with variants and visibility.
- Radical escape hatch: custom HTML/CSS sections stored in the spec,
  sanitized server-side (scripts, iframes, forms, event handlers, inline
  styles and external URLs stripped; images same-origin tenant media
  only) and CSS auto-scoped to the section wrapper (@media allowed,
  other at-rules dropped, fixed positioning neutralized). Size limits:
  30 sections, 60KB HTML + 60KB CSS per custom section, 180KB per spec.
- Draft vs published with immutable version history, private 2-hour
  preview links, publish and one-click rollback from /app#/design;
  every mutation audit-logged. New `design` entitlement module (enabled
  on demo plans by migration 071); writes need manager role in the panel
  or a `design.write` assistant token over MCP.
- Tenant MCP gains `get_design_guide`, `get_design`,
  `list_design_options`, `apply_design`, `create_custom_section`,
  `preview_design`, `publish_design`, `rollback_design`. The guide
  teaches inspiration-based design: the owner gives their assistant a
  screenshot, link or description of a site they like and the assistant
  translates its style (layout, palette, typography, hero composition,
  section rhythm) into an original spec — never copying another site's
  text, images, logo or assets. Arabic example prompts live in the
  editor («صمم صفحتي بروح هذا الموقع...»).
- Four starter templates that are demonstrably unlike each other
  (calm clinic, bold dark store, editorial services, modern
  subscriptions). Public config serves the published design (draft only
  behind a preview token); platform landing is never restyled.
- Screenshots: `screenshots/ai-design-2026-12-29/` (editor + clinic /
  store / services designs, desktop + mobile, demo data).

## [Unreleased] — 2026-12-29 (tenant/platform separation)

- Tenant storefronts (username path, tenant subdomain, custom domain)
  no longer show platform marketing: the SaaS business-plans section
  («باقات المنشآت»), the start-free CTA banner, sector pages, and the
  platform footer (platform/solutions/company columns, subscriber
  login, business-account signup, platform socials/legal) are
  platform-landing only. Tenant pages render their own hero, offerings,
  footer identity/contact (tenant settings), and customer-account
  access («دخول العملاء» / «حساب عميل جديد») scoped to that tenant.
- Tenant detection now uses username slug, host, and
  `config.tenant.is_platform`; tenant module visibility follows the
  tenant's entitlements, and tenant tagline/contact/branding come from
  tenant settings instead of platform store settings.

## [Unreleased] — 2026-12-28 (modern polish + Tajawal CSP fix)

- Root-caused the landing still rendering the old font: the storefront CSP
  in `backend/src/modules/orbit/public.js` had no `font-src`, so the
  data-URI Tajawal faces in `/admin/_a/vendor/fonts.css` were blocked by
  `default-src 'self'` and browsers fell back. Added
  `font-src 'self' data:` (also affiliates public pages). Verified in
  Chromium: Tajawal 400/900 load, computed h1 56px/900 desktop.
- Replaced flat hero/feature mockups with a modern interactive product
  simulation (orders status flow, booking slots, payment add-ons with
  live VAT total, content publishing switches; ar+en, keyboard tabs,
  reduced-motion safe) and nine distinct per-module feature visuals,
  labelled illustrative. New `frontend/modern.css`/`modern.js` loaded last.
- Elegant navbar: 72px translucent paper blur, 16px/500 links with brass
  underline, 44px auth pills, preserved auth states, refined mobile menu.
- Type scale per NX design system across landing/sectors/tenant, /app,
  /admin, auth and blog; purged remaining violet/lavender tokens and
  gradients from identity/subscriber/admin/blog sheets; dashboards and
  blog polished (hairlines, tabular numerals, dashed empty states,
  article measure, dark navy). Copy unchanged.
- Screenshots: `screenshots/modern-polish-2026-12-28/` (desktop/mobile,
  light/dark, ar/en).

## [Unreleased] — 2026-12-28 (blog proxy internal route)

- Fixed live blog 502: the main app proxied `/ar/blog` and `/en/blog` to
  `https://blog.orbit.nx.sa`, whose Traefik/TLS path was broken, and the
  proxy always used the `https` module even for an internal `http` URL.
  The proxy now honours the URL protocol, prefers `BLOG_INTERNAL_URL`
  (internal Docker-network address of the blog container, set in Coolify
  to the blog app's custom network alias on port 3000), falls back to
  `BLOG_URL` on connection failure, and times out after 10s. Blog pages
  no longer depend on the public certificate path.

## [Unreleased] — 2026-12-28 (anti-AI-slop design pass)

- Audited Orbit against the anti-slop repos Waleed shared (impeccable,
  taste-skill, hallmark, emilkowalski/skills, anthropics frontend-design,
  no-slop-ui); findings and fixes in `docs/DESIGN-AUDIT.md`.
- Identity evolved from generic violet/lavender to ownable warm paper,
  deep ink-navy, brass gold and petrol teal; solid buttons, no gradient
  fills/glow/glass, icon tiles removed in favour of hairline-rule icons,
  editorial eyebrow labels, flattened product mockups, purposeful
  ease-out motion (160-450ms, no infinite loops), dashboard density pass.
  `frontend/anti-slop.css` loads last on landing/tenant/app/admin/auth
  and is appended to blog identity; asset versions bumped.

## [Unreleased] — 2026-12-28 (Tajawal everywhere)

- All Orbit typography converted to Tajawal at Waleed's direction
  («حول الخط ل Tajawal»), including headings/display — the
  Thmanyah-first display stack is removed everywhere (landing, sector
  pages, tenant storefronts, `/app`, `/admin`, auth, blog, campaign
  landing pages). Weights: Black 900 headlines, ExtraBold 800
  subheads, Bold 700 small heads, Regular/Medium body.
- Tajawal Black (900) Arabic+Latin woff2 subsets added to the
  self-hosted data-URI `fonts.css` (OFL, from Waleed's Tajawal.zip);
  blog now loads the same self-hosted file instead of relying on the
  borrowed shell's Google Fonts. Asset versions bumped for cache.
- Font visibility fix: Tajawal was already the platform font, so the
  conversion was barely perceptible and stale asset versions
  (`fonts.css?v=2`, unversioned `styles.css`) let browsers keep old
  files. All asset versions bumped again (fonts v3, identity v4,
  landing v5, creativity v2, styles v2, app/subscriber/admin/blog),
  `fonts.css` preloaded, hero headline strengthened to Tajawal Black
  900 at clamp(38px,5.4vw,64px). Verified computed Tajawal 900 +
  `document.fonts.check` true for 400/800/900.

## [Unreleased] — 2026-12-28 (creativity raise: motion, icons, navbar auth, rich footer)

- Tasteful premium motion restored (not cinematic): scroll-reveal
  stagger, hero mockup floating payment/booking chips + glow + tilt-lite,
  animated KPI counters and chart bars, card/icon hover physics, navbar
  glass-shrink on scroll, FAQ accordion animation, skeleton shimmer.
  `frontend/creativity.css` + `frontend/creativity.js`; reduced-motion
  safe, content visible without JS, transform/opacity only.
- Colour harmony: one token palette (violet family + green accent) across
  tiles, badges, charts, mockups, audience gradients and footer; clashing
  coral/amber/orange removed.
- Creative icons: original rounded two-tone SVG set in Iconly bulk style
  (react-iconly is MIT but Iconly art itself is UI8-licensed, so paths are
  drawn in-house) replacing all emoji on landing/sector pages and footer.
- Navbar auth pattern (global platforms): duplicate login removed from the
  main menu; signed-in visitors see a single «الدخول للوحة» button,
  guests see «تسجيل الدخول» + «حساب جديد» (mobile: full-width auth row).
  New `GET /api/session-status` returns booleans only (subscriber/admin/
  tenant client), no personal data, `Cache-Control: no-store`.
- Rich footer rivalling nx.sa: CTA band, brand + contact + social icons,
  columns (المنصة / الحلول والقطاعات / الشركة والدعم), trust chips,
  payment marks, legal links (privacy/terms/refunds/SLA), copyright and
  back-to-top; blog shell footer aligned. Journey audit fixes: strong
  focus-visible rings, Escape closes mobile menu with focus return,
  44px targets, no horizontal overflow at 390px.

## [Unreleased] — 2026-12-28 (Zid-style identity, sector pages, motion removed)

- Full identity/style change at Waleed's direction: clean light
  professional SaaS look modelled on Zid's solutions-page rhythm —
  white/lavender surfaces, deep violet ink, violet primary `#5b2cb4`,
  fresh green accent — applied consistently to landing, tenant pages,
  `/app`, `/admin`, auth and blog via `frontend/identity.css`
  (tokens in `docs/design/IDENTITY.md`). Tenant theme preset keys kept.
- Landing rebuilt to that structure: light hero with product mockup,
  4 benefits + wide illustrative visual, payment strip, numbered
  features 01–09 with alternating illustrative UI mockups drawn in
  code, 4 start steps, catalogue, demo SaaS plans, sector cards, FAQ.
  Copy rewritten short, benefit-led, plain Saudi tone (original wording).
- Sector solution pages `/solutions/{services,stores,clinics,
  subscriptions}` (ar/en) reuse the template with sector hero/copy;
  audience cards link to them.
- Cinematic motion layer removed everywhere (GSAP/ScrollTrigger/Lenis
  and `motion.js` no longer loaded); subtle hover transitions only.

## [Unreleased] — 2026-12-28 (cinematic motion, maximum level)

- Award-site scroll storytelling on the platform landing and every
  tenant storefront/landing (same engine, tenant identity): pinned hero
  scene scrubbed by scroll (headline scales, orbit visual zooms/rotates,
  glass cards fly out, scene blurs away), word-assembled headline
  (Arabic-safe word splitting), aurora backdrop morphing across the
  page, kinetic outline typography bands moving against each other,
  a pinned crossfading module scene with progress dots, scrubbed
  section-head sweeps and card-grid fan-outs, velocity-reactive
  marquee, morphing cursor follower (fine pointers only), brief
  skippable first-visit preloader, and a desktop section indicator.
- Dashboards keep fast micro-interactions plus blur/scale view
  transitions; auth gains a light orbiting-particle canvas backdrop.
- Typography: Tajawal body/UI everywhere (storefront now loads it);
  headings on a display stack headed by Thmanyah Serif Display with
  Tajawal fallback — font files not embedded pending thmanyah written
  webfont permission (licence forbids redistribution/extraction).
- `prefers-reduced-motion` renders everything static and complete
  (cinematic scenes removed); mobile 390 verified zero overflow, no
  cursor effects on touch; content visible if libraries fail.
  See `docs/MOTION.md`.

## [Unreleased] — 2026-12-28 (interactive motion layer + landing redesign)

- Exceptional interactive UX across storefront/tenant landing pages,
  subscriber panel, super-admin, auth/onboarding and blog: GSAP +
  ScrollTrigger + Lenis (vendored locally in `frontend/vendor/`, no CDN)
  on marketing surfaces, lightweight CSS/WAAPI micro-interactions in
  dashboards, IntersectionObserver fallback so content never stays hidden.
- Landing presentation redesigned (content/offers unchanged): bolder
  hero with gradient accents, floating glass cards, marquee strip,
  section rhythm, card depth; navbar shrink/glass with smart hide/show,
  scroll progress, parallax, tilt/shine cards, magnetic buttons, ripple,
  animated counters, chart draw-in, sliding sidebar pill, tab ink glide,
  direction-aware onboarding step transitions.
- `prefers-reduced-motion` fully respected; transform/opacity only;
  RTL + English; mobile verified with zero horizontal overflow.
  See `docs/MOTION.md` for tokens and rules.

## [Unreleased] — 2026-12-28 (auth + onboarding redesign)

- Subscriber login/register are now a centered card on a branded orbit
  backdrop (light default, dark toggle respected) instead of a form
  pushed to one side with empty space opposite; links (forgot password,
  sign in, create account) use colour + weight with no underline, in the
  subscriber panel and the super-admin login alike.
- Onboarding steps redesigned: numbered progress with labels and a
  progress bar, per-step title + helper text, polished selectable
  activity/plan cards with an obvious selected state, prominent
  `orbit.nx.sa/` username preview, consistent back/next buttons.
  All existing behaviour kept (live availability, domain note,
  remember-me, show/hide password, strength meter, validation).
- Subscriber asset version bumped to `?v=3`.

## [1.1.0] — 2026-12-27 (SaaS parity, billing, username pages)

- Subscriber panel parity: overview statistics with 14-day charts and
  conversion funnel, blog management (tenant blog served on the tenant
  page), content calendar, social accounts/posts, tenant media library,
  customers/leads, finance with manual invoices, affiliate partners with
  referral commissions, analytics, tracking links, campaigns,
  verification center (free-only, tenant-scoped), assistant (MCP)
  connections with named revocable tokens, team invites/roles, custom
  domain DNS-TXT verification, settings sections, tenant audit log.
  17 entitlement modules; locked modules stay visible with an upgrade
  prompt and are enforced server-side (`403 upgrade_required`).
- Subscription billing: plan subscribe → invoice (+15% VAT) → Tap hosted
  payment on platform keys (honest `payment_not_configured` until keys
  exist), trial conversion, prorated upgrade, scheduled downgrade,
  renewal invoice + pay link (no saved cards, no silent charging),
  7-day grace, suspension with billing-only recovery, billing history in
  the panel, super-admin billing view (totals, run cycle, mark paid,
  void). Only signature-verified live exact-amount captures pay.
- Per-tenant store Tap keys (sealed at rest) drive each tenant's
  storefront checkout and webhook verification; never platform keys.
- Username pages: every subscriber gets `orbit.nx.sa/{username}`
  (subdomain and verified custom domain also resolve). Multi-step
  onboarding (account → username/page with live URL preview and
  availability → activity → plan/trial → done with page link), login
  with remember-me and show/hide password, forgot/reset password,
  invite acceptance; RTL, light/dark, mobile and desktop.
- Tenant storefront client accounts isolated per store; affiliate
  `?ref=` capture with commission approval on verified payment;
  first-party visit statistics feeding the panel.
- `/api/v1/*` alias for every API route; documentation is first-class:
  `docs/` (architecture, database, API, decisions), `docs/openapi.json`
  (OpenAPI 3.0, validated by test), generated admin references.
- Migration `070_orbit_saas_parity`: billing invoices/payments, invites,
  password resets, API tokens, social accounts, referrals, domain
  verification, per-tenant Tap keys, `tenant_id` on media, customers,
  leads, manual invoices, visits, tracking links, campaigns, affiliate
  profiles and verification tables; new modules/limits on demo plans.
- Tests: `hub-saas-parity` suite (username/storefront resolution,
  per-surface tenant isolation, entitlement gates, billing lifecycle
  with a local fake Tap, invite/reset expiry, domain verification,
  client-account isolation, `/api/v1`, OpenAPI parse).

## Migration index

Every migration in `backend/src/db/migrations/` (docs-sync enforced):

- `001_hub_core`
- `002_landing_engine`
- `003_tracking`
- `004_leads`
- `005_affiliates`
- `006_payments_commissions`
- `007_analytics_integrations`
- `008_site_forms`
- `009_retire_legacy_partners`
- `010_payment_gateways`
- `011_ai_jobs`
- `012_security`
- `013_ai_agent_scope`
- `014_affiliate_city`
- `015_site_pages`
- `016_site_requests`
- `017_media_public_url`
- `018_requests`
- `019_request_context`
- `020_request_replies`
- `021_email_events`
- `022_email_center`
- `023_landing_guide`
- `024_analytics_360`
- `025_knowledge_revisions`
- `026_pricing`
- `027_content_engine`
- `028_commands`
- `029_article_edits`
- `030_mcp_connections`
- `031_blog_keys`
- `032_muse_client_type`
- `033_blog_key_values_claude_type`
- `034_run_assigned_executor`
- `035_instant_start`
- `036_request_source`
- `037_request_followup`
- `039_db_backups`
- `040_executor_pass_registry`
- `041_crm_lifecycle`
- `042_crm_pipeline`
- `043_lead_archive`
- `044_lead_email_replies`
- `045_media_lifecycle`
- `046_media_library_tabs`
- `047_affiliate_wallet`
- `048_affiliate_terms_v2`
- `049_invoices_accounting`
- `050_affiliate_contracts`
- `051_affiliate_contract_text`
- `052_affiliate_registration_email`
- `053_smoke_gap_fixes`
- `054_lead_contacted_sync`
- `055_tracking_link_root_destination`
- `056_deleted_request_lead_visibility`
- `057_notification_detail_level`
- `058_landing_service_name`
- `059_site_offers`
- `060_page_redirects`
- `061_remove_work_section`
- `062_touchpoint_page_unlink`
- `063_social_intelligence`
- `064_service_names`
- `065_public_mcp`
- `066_orbit`
- `067_orbit_settings`
- `068_orbit_storefront`
- `069_orbit_saas`
- `070_orbit_saas_parity`


## 1.0.0 — 2026-12-27 (storefront upgrade)

- Storefront header: mobile menu at inline-start (right in Arabic RTL),
  logo centred, language switch at inline-end; mirrored in English.
  Professional footer (CTA, brand/contact, store/account/more columns,
  trust row, copyright) in Orbit identity.
- «إعدادات الواجهة» dashboard page: four theme presets (orbital dark,
  light clean, deep teal, warm sand; body contrast >= 14.8:1), brand
  colours with a 4.5:1 contrast guard, card radius, font set, logo
  upload/URL (storefront + dashboard), site name/tagline ar/en.
- Any-activity store: activity presets (general/services/store/clinic/
  subscriptions) reorder homepage sections and menu emphasis; module
  toggles (services/products/subscriptions/bookings/blog), section
  order/show-hide, featured items, hero title/subtitle/CTA ar/en.
- Four sellable kinds plus booking: services, digital products
  (kind-labelled), physical products (stock, weight, per-product or flat
  shipping, delivery address at checkout, stock decremented only when
  paid/confirmed), monthly subscription plans (admin CRUD, subscribe via
  the same order inbox/Tap, activation only on verified payment), and
  appointments (bookable services, working days/hours, duration/interval/
  buffer, capacity, blackout dates, server-computed slots, atomic
  capacity, cancel frees the slot, attended/no-show statuses).
- Client accounts: register/login (hashed passwords, own httpOnly
  session, rate-limited), profile with own orders/subscriptions/bookings;
  guest checkout still works; orders link by account or matching email.
- SEO/AEO/GEO: server-injected meta/canonical/hreflang/OG/robots and
  JSON-LD (Organization, WebSite, ItemList Product/Service, FAQPage),
  editable FAQ, generated `/sitemap.xml`, `/robots.txt`, `/llms.txt`.
- Settings regrouped into one hub: الواجهة والهوية، النشاط والوحدات،
  SEO/AEO/GEO، المالية، البريد والإشعارات، الربط MCP، الفريق والأمان —
  existing settings relocated, none lost.
- Migration `068_orbit_storefront` (idempotent). Demo seed adds two
  physical products, two plans and one booking service, all labelled
  تجريبي, under the same `ORBIT_DEMO_SEED` switch.
- Tests: Orbit suite extended to 12 tests (settings/contrast/activity,
  plans, client accounts, physical stock/shipping, booking capacity,
  SEO endpoints).

## 1.0.0 — 2026-12-27

Initial NX Orbit build: an independent copy of the NX Admin Hub (dashboard
and blog only, not the NX website) at `orbit.nx.sa`, with a new
digital-services storefront.

- New storefront frontend (Arabic RTL first, English mirror): catalogue,
  service page, checkout, inquiry, order confirmation, customer payment
  link page; blog in the main menu via `BLOG_URL`. Catalogue starts empty
  with an elegant empty state — no placeholder services or prices.
- Digital-services catalogue managed in the dashboard (الخدمات الرقمية):
  add/edit, price, VAT handling, delivery days, draft/published/archived,
  optional add-ons.
- One requests inbox, two kinds: inquiries show as before; purchase
  orders carry their product/service module inside the request (snapshot
  items, requirements, Tap payment status/reference, independent
  fulfilment status, delivery, invoice). All/purchase/inquiry filters and
  a paid badge. Inquiries convert to purchase orders in place with a
  hashed-token payment link. Unpaid orders wait quietly.
- Tap payments through the existing finance module settings: hosted-page
  charges, signature-verified webhook with gateway re-read, live-only
  confirmation for the exact amount, test-mode captures recorded but
  never confirming, graceful behaviour with no keys configured.
- Fresh empty database: no customers, orders, keys or NX content copied;
  NX-site defaults seeded by older migrations are cleaned by migration
  `066_orbit`; admin seeded from `ADMIN_EMAIL`/`ADMIN_PASSWORD`.
- NX-website-only surfaces unmounted (landing offers, site pages,
  affiliate portal pages, public MCP) and scheduled content disabled;
  dashboard rebranded to NX Orbit, reference codes now `ORB-R-`/`ORB-L-`.
- Blog app rebranded to NX Orbit Blog, empty content, neutral categories.
- Root `Dockerfile` for the Coolify app resource, local
  `docker-compose.yaml`, English documentation.
- Tests: new Orbit suite (6 tests) against a throwaway database and a
  local fake Tap.
