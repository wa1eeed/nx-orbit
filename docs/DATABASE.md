# Database

PostgreSQL, one database per deployment. Migrations in
`backend/src/db/migrations/` run on boot in filename order and are
idempotent. The generated column-level reference is
`docs/admin/reference/DATA_MODEL.md` (`npm run docs` in `backend/`).

## Tenant isolation model

`saas_tenants` is the root: one row per business, `slug` = username.
Every business table carries `tenant_id BIGINT NOT NULL` referencing it
(platform tenant `orbit` is the backfill/default for pre-SaaS rows).
Application code always filters by the session tenant; foreign ids return
404. Uniqueness that used to be global is per tenant where the business
owns the namespace: products/plans/booking services `(tenant_id, slug)`,
media `(tenant_id, url)`, campaigns `(tenant_id, slug)`, manual invoice
number `(tenant_id, number)`, blog article slug per tenant, client email
per tenant (the same email may hold accounts at several stores). Tenant
forms (079): the slug a business shares is `forms.tenant_key`, unique
per tenant `(tenant_id, tenant_key)`; the stored `forms.key` stays
globally unique and prefixed `t<tenant>-<slug>`, so it can never collide
with a platform form or another tenant's. Platform/shared forms keep
`tenant_id`/`tenant_key` NULL. Public
codes that appear in URLs platform-wide stay globally unique (affiliate
codes, tracking-link codes, order/invoice references).

## SaaS tables (migrations 069–072)

| Table | Purpose |
|---|---|
| `saas_plans` | Plans: price ex-VAT, modules JSON, limits JSON, status, sort. Demo plans are labelled تجريبي until real pricing is set. |
| `saas_tenants` | Business: slug/username, activity, status (`trial`/`active`/`past_due`/`suspended`), plan, trial/period/grace dates, `auto_renew`, `pending_plan_id`, custom domain + verification token/status, branding/settings JSON, per-tenant Tap keys (public plain, secret sealed). |
| `saas_tenant_users` | Team members: email, hashed password, role (`owner`/`admin`/`staff`), status. |
| `saas_tenant_sessions` | Hashed session tokens with expiry (remember-me = longer). |
| `saas_billing_invoices` | Subscription invoices: ref `ORB-SUB-…`, kind (`subscription`/`renewal`/`upgrade`), subtotal/VAT/total, period, due date, status (`issued`/`paid`/`void`), paid via. |
| `saas_billing_payments` | Tap charge attempts per invoice: mode, charge id, amount, status. Only verified live capture pays an invoice. |
| `saas_tenant_invites` | Team invites: hashed token, role, 7-day expiry, accepted/revoked stamps. |
| `saas_password_resets` | Reset tokens: hashed, 1-hour expiry, single use. |
| `saas_tenant_api_tokens` | Named assistant (MCP) tokens: hashed, scopes, expiry, last use, revoked stamp. |
| `saas_tenant_social_accounts` | Tenant social accounts (platform, handle, URL, status). |
| `saas_tenant_referrals` | Affiliate referrals: partner, code, order link, totals, commission snapshot, status (`pending`/`approved`/`paid`/`rejected`). |
| `tenant_marketer_accounts` | Marketer portal sign-in per business (096): tenant + profile, email unique per tenant, bcrypt password hash (null until set), failed-login lockout, sealed TOTP secret + replay step. |
| `tenant_marketer_sessions` | Portal sessions: hashed token, expiry, pending-MFA flag/attempts, idle tracking. Deleted on suspension/password reset/MFA reset. |
| `tenant_marketer_recovery_codes` | Hashed single-use two-factor recovery codes per portal account. |
| `tenant_marketer_tokens` | One-time set-password links (tenant-issued activation 7 days, forgot-password email 1 hour): hashed, single use. |
| `orbit_booking_branches` | Booking branches per business (097): slug unique per tenant, own working days/hours/blackouts, address, status. |
| `orbit_booking_service_branches` | Service↔branch assignment (097); no rows = offered at every published branch. |
| `orbit_booking_settings` | Per-business booking policy (097): refund deadline/percent/late percent, reminder timing, own WhatsApp Cloud API config (token sealed, never returned). Platform tenant row included so admin/tenant share shape. |
| `saas_audit` | Tenant-scoped audit log (actor, action, detail, at). |
| `tenant_designs` | Radical AI design per tenant: draft + published JSON spec, draft/published versions, hashed preview token + expiry (071); sealed client AI-key columns for the design chat (072). |
| `tenant_design_versions` | Immutable published design versions for rollback: version, spec JSON, source (`panel`/`mcp`), actor, note (071). |

## Business tables carrying `tenant_id`

Storefront: `orbit_products`, `orbit_product_addons` (via product),
`orbit_plans`, `orbit_booking_services` (+ `payment_mode`
none/full/deposit/card_hold, deposit/hold amounts), `orbit_bookings`
(+ branch, due/paid/hold/refund amounts and statuses, policy snapshot,
reminder schedule/status/channel), `orbit_booking_branches`,
`orbit_booking_settings`, `orbit_orders`
(+ items/payments via submission), `orbit_clients`,
`orbit_client_subscriptions`, `form_submissions` (inquiries + orders,
one inbox two kinds). Panel parity (070): `content_items` (blog articles
and social posts), `media_assets`, `customers` (manual), `hub_leads`,
`invoices` (manual), `visits`, `tracking_links`, `campaigns`,
`affiliate_profiles` (+ codes), `verify_runs`, `verify_results`,
`verify_investigations`, `verify_watchlists`.

## Migrations

Numbered SQL files `001_…` to `072_tenant_design_v2.sql`. The hub-era
migrations (001–065) build the copied admin platform; Orbit-specific ones:

- `066_orbit` — Orbit separation: fresh empty database, admin seed,
  NX-website defaults removed.
- `067_orbit_settings` — storefront settings/branding.
- `068_orbit_storefront` — catalogue kinds, subscriptions, bookings,
  client accounts.
- `069_orbit_saas` — tenants, plans, users, sessions, entitlements,
  `tenant_id` on the first 9 business tables, demo plans.
- `070_orbit_saas_parity` — billing invoices/payments, invites, resets,
  API tokens, social accounts, referrals, custom-domain verification,
  per-tenant Tap keys, `tenant_id` on media/customers/leads/invoices/
  visits/links/campaigns/affiliates/verification, new modules and limits
  on demo plans.

The full migration list is indexed in `CHANGELOG.md`; the docs-sync test
fails if a migration or the package version is missing there.
- `071_tenant_ai_design` — tenant design draft/published + versions, `design` module on plans.
- `072_tenant_design_v2` — sealed client AI-key columns on `tenant_designs` for the in-editor design chat.
- `097_booking_branches_payments` — booking branches + service↔branch
  assignment, per-business booking policy/WhatsApp settings, service
  payment mode (deposit/card hold), booking branch/money/refund/
  reminder columns, Tap payment kinds (charge/card_hold/capture/refund
  with authorize/refund ids).

- `098_reputation` — Google Business reputation: `rep_connections`
  (sealed OAuth tokens, status, review link), `rep_locations`
  (profile, hours, photos, verification, Orbit-branch match),
  `rep_reviews` (analysis areas/severity/wont-return/staff, reply
  draft/approval/publish states), `rep_reply_settings`,
  `rep_templates`, `rep_posts`, `rep_alerts`, `rep_qa`, `rep_audit`.
  Every table tenant-scoped; foreign ids answer 404.