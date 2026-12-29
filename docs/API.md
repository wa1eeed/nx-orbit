# API reference

Machine-readable spec: [openapi.json](openapi.json) (OpenAPI 3.0, 101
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
publish). Token management: `GET /api/app/mcp`,
`POST /api/app/mcp/tokens {name, scopes, expires_days}` (token shown
once), `DELETE /api/app/mcp/tokens/{id}`.

## Endpoint groups

Full list with summaries in [openapi.json](openapi.json):

- **Storefront** `/api/orbit/*` — config, catalog, products, plans,
  booking services + slots, tenant blog, inquiries, checkout, subscribe,
  bookings, visit beacon, order status/pay, Tap webhook.
- **Client** `/api/orbit/auth/*`, `/api/orbit/account`.
- **Tenant auth** `/api/saas/*` — plans-public, username-available,
  register, login, logout, me, forgot/reset password, invite accept,
  resolve, billing webhook.
- **Tenant panel** `/api/app/*` — dashboard/overview, analytics,
  entitlements, products, plans, booking-services, orders, bookings,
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
  `POST /api/app/leads/{id}/convert`, `POST /api/app/requests/{id}/reply`,
  `POST /api/app/finance/invoices/{id}/payments`. All tenant-scoped
  (foreign id = 404), module-gated (`403 upgrade_required`).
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
