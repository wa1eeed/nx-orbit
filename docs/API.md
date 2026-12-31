# API reference

Machine-readable spec: [openapi.json](openapi.json) (OpenAPI 3.0, 310
paths). This page explains auth, conventions and the flows; the spec
lists every operation.

## Conventions

- Base: `https://orbit.nx.sa`. JSON in/out. Success bodies carry
  `ok: true`. Errors are `{ ok: false, error: "…", code: "…" }` with a
  matching HTTP status.
- **Versioning:** every `/api/*` route is also reachable as `/api/v1/*`
  (rewritten to the same handlers). New integrations should use
  `/api/v1`; breaking changes will land under a new version prefix, never
  by changing v1 semantics.
- **Tenant context (storefront):** username path (`/{username}/…`),
  subdomain, verified custom domain, or `?tenant={username}` on API
  calls. Without any of these the platform store answers.
- **Foreign ids are 404.** A tenant can never observe another tenant's
  rows; locked modules answer `403 {code:"upgrade_required", module}`.
- Panel writes are mostly **upserts**: `PUT` with `id` updates, without
  creates (products, plans, booking services, blog, social, media,
  customers, leads, links, campaigns, affiliates, manual invoices).
- Money is SAR, two decimals. Plan prices are ex-VAT; invoices show
  subtotal, VAT (15%) and total separately.

## Auth

| Surface | Credential |
|---|---|
| Public storefront | none (order access by `ref` + `token`) |
| Client account | cookie `nx_orbit_client`, valid only for its tenant |
| Marketer portal `/api/orbit/marketer` | cookie `orbit_marketer`, valid only for its business and only while the marketer is active |
| Subscriber panel `/api/app` | cookie `orbit_tenant` (login/register/invite-accept set it) |
| Super admin `/api/hub` | cookie `nx_hub` |
| MCP `/mcp/tenant` | `Authorization: Bearer orb_tenant_…` |
| Tap webhooks | `hashstring` HMAC header, verified + gateway re-read |

Roles inside a tenant: `owner` (billing, member roles), `admin`
(settings, team invites, domain, tokens, store payment keys), `staff`
(operations). Role failures are `403 {code:"forbidden_role"}`.

## Flows worth knowing

**Onboarding.** `GET /api/saas/username-available?username=shop` →
`{available, reason, url:"https://orbit.nx.sa/shop"}`. Then
`POST /api/saas/register {business_name, slug, email, password,
owner_name, activity, plan_slug, remember}` → 201 + session cookie + me
payload; the page is live at `orbit.nx.sa/{slug}` immediately and the
trial runs on the chosen plan.

**Subscribe / pay.** `POST /api/app/billing/subscribe {plan_slug}` →
`{invoice, payment_status, payment_url, payment_error, note_ar}`.
`payment_error:"payment_not_configured"` means platform Tap keys are not
set yet — the invoice exists and can be paid later via
`POST /api/app/billing/invoices/{id}/pay`. Downgrade returns
`{scheduled:true, note_ar}`. Only the Tap webhook
(`POST /api/saas/billing/webhooks/tap`) can mark an invoice paid, after
signature verification and a live exact-amount capture re-read.

**Store checkout.** `POST /api/orbit/checkout?tenant={username}
{slug, name, email, phone, ref?}` → 201 `{ref, total, payment_url,
payment_error, token}`. `payment_url` uses the tenant's own Tap keys;
without keys it is `null` with an honest `payment_error`, and the order
is saved as awaiting payment. `ref` is an affiliate code; commission is
approved when the order's payment verifies.

**Invite / reset.** `POST /api/app/team/invites {email, role}` returns
`{invite_link, mail_configured, mail_sent, note_ar}` — always show the
link to copy. Accept: `POST /api/saas/invite/accept {token, preview:true}`
then `{token, name, password}`. Reset: `POST /api/saas/forgot-password`
(generic answer, link by email only), `POST /api/saas/reset-password
{token, password}` (kills existing sessions).

**Custom domain.** `PUT /api/app/domain {domain}` →
`{tenant, instructions:{txt:{host,value}, point:{type:"CNAME",value,
note_ar}, wildcard_note_ar}}`; `POST /api/app/domain/verify` checks the
TXT record. Only verified domains resolve.

**MCP.** `POST /mcp/tenant` JSON-RPC 2.0. `tools/list` advertises
`get_overview`, `list_products`, `list_orders`, `list_bookings`,
`list_blog_articles`, `list_leads`, `get_billing`, `create_blog_draft`
(the last needs scope `content.write` + blog module; drafts never
publish), the design tools below, and the content-engine tools with the
same names/contract as the platform MCP: `get_content_overview`,
`list_content_items`, `get_executor_status`, `register_executor_pass`,
`claim_content_run`, `get_content_instructions`,
`propose_content_instructions`, `submit_blog_article` (both languages as
`langs.ar`/`langs.en {fields, body}` — the tenant blog is local),
`submit_social_posts`, `submit_article_edit`, `complete_content_run`,
`approve_content_item` (chat approval only, never own open run),
`get_marketing_knowledge`, `propose_knowledge_entry`. Content writes
need scope `content.write` plus the matching module; every call is
tenant-scoped (a foreign run/item/guide is not found). Token
management: `GET /api/app/mcp`,
`POST /api/app/mcp/tokens {name, scopes, expires_days}` (token shown
once), `DELETE /api/app/mcp/tokens/{id}`.

**Tenant content engine (admin parity, 2026-12-29).** The tenant panel
runs the same content engine as `/admin`, inside the tenant scope:
`/api/app/content/*` mirrors `/api/hub/content/*` shapes and fields
literally (`overview` with `claude{linked,pass_times}`, `executors`,
`worker`, `next_pass`, `next_share`, `sync_error`, `synced_at`; `next`;
`calendar?from&to` with `items[].day/expected_at`, `loose`, `free`,
`min_gap_minutes`; `items` + filters; `topics`, `social-topics`;
`PATCH items/{id}`; `items/{id}/approve|return` (note mandatory)
`|cancel|retry|shared`; `streams/{key}` PUT + `streams/{key}/run
{token_id}`; `runs`, `runs/{id}/stop`; `sync`; `status` in admin shape;
`guides` get/put/`{key}/decide|versions|restore`; `articles` create,
read both languages, `PUT articles/{slug}/{lang}` with base-hash
conflict check, `{lang}/preview|versions`, `publish` now/scheduled,
`withdraw`, `proposals/{run}/decide`; `connections` GET/PUT +
`connections/{what}/test`; `instant-starts/{id}` POST/test/delete;
`knowledge*` same endpoints as admin) and `/api/app/commands` mirrors
the admin Commands page (`can_free/can_send/setup/channels/articles/
executor/starts_now/next_pass`, `items[].request/results/report/
session_url/fire_error`, POST same fields, `POST {id}/cancel`).
Default stream times are the admin defaults (blog run 05:37, publish
08:00; article sharing 10:55/18:55; social 23:10); streams are seeded
OFF for every tenant. Buffer is the tenant's own account: key sealed
(never returned), channel discovery, queue limit, sync times
(08:00/14:00/19:30/23:40), a 2,400-call/30-day budget and a 12-hour
429 circuit breaker per account. Secret reveal:
`POST /api/app/content/connections/secrets/reveal {id, password}` with
`id` = `buffer` or `instant:{token_id}`, manager-only, password
re-entry, audited; returns `{id, value, secret}`. Platform-only
surfaces keep their shape but stay empty/refused: `blog-keys` (tenant
blog is local; blog keys belong to the platform blog app) and the
Claude start link / blog token in connections. No Buffer account means
no post is ever marked `published` locally — approval waits for
delivery + sync to report the truth, including through the legacy
`PUT /api/app/social/posts`, `PUT /api/app/calendar/{id}` and
`POST /api/app/content/{id}/transition` paths; tenant-supplied
`data.command` is refused. Channels are the admin/Buffer set
(`twitter`, `instagram`, `tiktok`, `linkedin`, `facebook`, `threads`;
legacy `x` converts to `twitter`). Media: `GET /api/app/media?kind&tab`
with `usages`, `POST /api/app/media` (validated bucket URL),
`POST /api/app/media/upload` raw body up to 25 MB
(`?filename&alt&alt_ar&alt_en&folder`, images need alt),
`GET /api/app/media/orphans`, `POST .../orphans/delete` (reason +
confirm) and `.../orphans/keep`, all tenant-scoped with the tenant's
own lifecycle policy and usage sources (design, logo/branding,
products, blog, social). Roles: owner everything; admin
read/write/approve/manage; staff read/write. Module gates answer
`403 upgrade_required` (blog / content-calendar / social / commands /
media / mcp by surface; knowledge needs any content module).

## Endpoint groups

Full list with summaries in [openapi.json](openapi.json):

- **Storefront** `/api/orbit/*` — config, catalog, products, plans,
  booking services + branches + slots (`branch_id` picks the branch;
  slots/capacity are per branch), tenant blog, inquiries, checkout,
  subscribe, bookings (`branch_id` required when branches exist;
  deposit/full/card-hold return a Tap `payment_url`, unconfigured Tap
  refuses 503 with an Arabic explanation), visit beacon, order
  status/pay, Tap webhook (charges and `auth_…` card-hold authorizes,
  signature-verified and re-read).
- **Client** `/api/orbit/auth/*`, `/api/orbit/account`.
- **Marketer portal** `/api/orbit/marketer/*?tenant={username}` (page at
  `/{username}/affiliate/portal`, + `/en`): login (+ `mfa` second step),
  logout, forgot, set-password (one-time link token), me (link, stats,
  referrals, commissions, wallet, tracking links), referrals,
  commissions, wallet, payout-details (PUT, IBAN sealed/masked),
  withdrawals (+ `{id}/cancel`), password, mfa status/setup/enable/
  disable/recovery-codes. The account is scoped to one business and one
  marketer profile; naming another business answers 404, a suspended/
  pending marketer cannot sign in, and referral rows never carry
  customer name/phone/email/message. The tenant manages the account
  from `/api/app/affiliates/{id}/portal` (+ `link` one-time activation/
  reset link shown once, `sessions/end`, `mfa-reset`, `unlock`).
- **Tenant auth** `/api/saas/*` — plans-public (published plans with
  `modules`/`limits` plus the 23-module registry; the platform plan
  cards derive their feature lines from exactly these fields),
  username-available,
  register, login, logout, me, forgot/reset password, invite accept,
  resolve, billing webhook.
- **Tenant panel** `/api/app/*` — dashboard/overview, analytics,
  entitlements, products, plans, booking-services, orders, bookings,
  booking-page/booking-branches/booking-settings + booking actions
  (`capture-hold|void-hold|refund|remind`, admin twins under
  `/api/hub/orbit/…`; money runs on the business's own Tap keys,
  WhatsApp reminders on its own Cloud API integration, foreign
  branch/booking ids 404),
  blog, calendar, content, social, media, customers, leads, requests,
  finance + manual invoices, affiliates + referrals, links, campaigns,
  verification, mcp tokens, billing, team, domain, settings + payments +
  password, audit. Panel parity (2026-12-29, see
  [PANEL-PARITY.md](PANEL-PARITY.md)) adds the admin-mirror surfaces:
  commands, notifications, emails, forms, referrals, affiliate-program,
  split finance (invoices/payments/commissions/payouts), integrations
  (webhooks/pixels/Buffer), account/sessions, health, landing-performance,
  analytics/range, grouped settings, detail views, and the workflow
  transitions `POST /api/app/content/{id}/transition`,
  `POST /api/app/leads/{id}/convert`, `POST /api/app/requests/{id}/reply`.
  Finance parity (2026-12-29) mirrors the admin finance API under
  `/api/app/finance/*` in admin shapes: summary/overview/settings/tap,
  invoices (+ instalments `POST .../invoices/{id}/payments`, void),
  accounting-entries, payments (manual record, confirm, fail, refund,
  gateway-charges, tap-charge from the tenant's own keys),
  commission-rules (+ context), commissions (approve, reverse, adjust,
  recalculate, hold, release), withdrawals (create for a marketer,
  approve, reject, pay with bank reference/date), payouts,
  affiliate-statements and marketer payout-details. Store order rows
  merge read-only with `o{id}` detail ids. All tenant-scoped
  (foreign id = 404), module-gated (`403 upgrade_required`), writes
  manager-only.
  Analytics overview (`GET /api/app/analytics/overview`, admin mirror
  `GET /api/hub/analytics/overview`) carries `attribution_reading`
  (2026-12-30): first referral (commission model
  `first_valid_touch`, unchanged) beside last source before purchase
  (`last_touch_analytical_only: true`) — purchases/collected SAR per
  first marketer and per last recorded source/campaign, recorded rows
  only, period-only. `POST .../tracking/policy` with
  `model: 'last_touch'` returns the current policy unchanged with
  `analytical_only: true` and creates no version.
- **Super admin** `/api/hub/saas/*` — tenants, suspend/activate, plan,
  overrides, plans, billing (+ run-cycle, mark-paid, void), audit. The
  wider hub API is generated in `docs/admin/reference/HTTP_ROUTES.md`.

## Radical AI design

Panel (manager role, `design` module): `GET /api/app/design` (draft +
published + versions + options), `PUT /api/app/design {design}` saves a
draft, `POST /api/app/design/publish`, `POST /api/app/design/rollback
{version}`, `POST /api/app/design/preview` (private 2-hour preview URL),
`POST /api/app/design/custom-section {id,title_ar,html,css,position,publish}`,
`POST /api/app/design/page {page,html,css,enabled,publish}` (full-page
radical design for home/services/products/bookings/blog/inquiry/login),
`POST /api/app/design/background|hero-media|header|motion`,
`PUT|DELETE /api/app/design/ai-key` (client's own AI key, sealed, never
returned), `POST /api/app/design/chat {message,page,history}` (design
chat on the client's key; applies a draft, returns preview URL).

Tenant MCP tools: `get_design_guide`, `get_design`,
`list_design_options`, `apply_design {design|template,publish,note}`,
`create_custom_section`, `preview_design`, `publish_design`,
`rollback_design`, `get_page_design`, `set_page_design`,
`set_background`, `set_hero_media`, `set_header_design`, `set_motion`,
`list_placeholders`. Writes require a `design.write` token scope
(`content.write` also accepted). Inspiration-based design is supported:
translate a reference screenshot/link/description into style only —
never copy another site's text, images, logo or assets. Custom sections and full pages are sanitized and CSS-scoped server-side
(@keyframes renamed scoped; placeholders like `{{services}}`/
`{{booking_form}}` keep commerce working); see the guide tool for limits.
