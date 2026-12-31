# Architecture

## Shape

One Node/Express application (`backend/`) serves everything; PostgreSQL is
the only datastore; migrations run on boot. Three surfaces share the code:

- **Super admin** `/admin` + `/api/hub/*` — platform operator. SaaS section:
  tenants, plans, per-tenant module overrides, subscription billing, audit.
- **Subscriber panel** `/app` + `/api/app/*` — the tenant's own business
  panel, mirroring the super-admin dashboard scoped to one tenant:
  overview statistics, blog, content calendar, social, media library,
  orders/inquiries, services, products, selling plans, bookings, leads,
  customers, analytics, tracking links, campaigns, verification center,
  affiliate partners, finance, subscription billing, assistant (MCP)
  connections, team, custom domain, settings, audit log.
- **Storefront** — platform store at `/` and one page per subscriber at
  `/{username}` (Arabic RTL first, English mirror `/{username}/en/...`),
  plus `{username}.orbit.nx.sa` and verified custom domains. The blog app
  is a separate resource served under `/ar/blog/` (platform) while each
  tenant blog lives on the tenant page at `/{username}/blog`.

The frontend is vanilla JS with no build step (`frontend/app.js`
storefront, `frontend/subscriber.js` panel). DOM is built with
`createElement`/`textContent`; user data is never parsed as HTML.

## Tenancy

- A tenant row (`saas_tenants`) is one business. **Username = tenant slug**:
  3–31 chars, lowercase letters/digits/hyphens, no leading/trailing/double
  hyphen, reserved platform segments blocked (`admin`, `app`, `api`,
  `blog`, storefront and panel segments, …). Availability is checked live
  during onboarding (`GET /api/saas/username-available`).
- Tenant resolution order for storefront requests: verified custom domain
  (Host), subdomain `{slug}.orbit.nx.sa` (Host), username path prefix,
  `?tenant={slug}`. The platform tenant (`orbit`, full entitlements, never
  suspended) owns the root storefront.
- **Isolation rule:** every tenant query filters by the session's
  `tenant_id`; a foreign id answers **404**, never 403, so existence does
  not leak. `tenant_id` is `NOT NULL` with the platform tenant as backfill
  on every business table (see DATABASE.md). Tests prove cross-tenant
  denial for every panel surface.
- Sessions: subscriber cookie `orbit_tenant` (httpOnly, SameSite=Strict,
  14 days, 60 with remember-me), storefront client cookie
  `nx_orbit_client` (valid only for its own tenant), super-admin `nx_hub`.
- Team roles: `owner` (billing, roles), `admin` (everything except
  billing), `staff` (day-to-day operations). Invites are hashed,
  single-use, 7-day tokens; the invite link is always shown to the inviter
  to copy, and emailed only when mail is configured. Password reset is a
  hashed 1-hour single-use token delivered by email only; the endpoint
  answers generically and never returns the link.

## Entitlements

17 modules: `services`, `digital`, `physical`, `subscriptions`,
`bookings`, `blog`, `content-calendar`, `social`, `media`, `customers`,
`analytics`, `tracking`, `campaigns`, `affiliate`, `finance`,
`verification`, `mcp`. A plan (`saas_plans`) grants modules and numeric
limits (`products`, `selling_plans`, `booking_services`,
`orders_per_month`, `bookings_per_month`, `users`, `content_items`,
`media_items`, `affiliate_partners`, `api_tokens`, `verify_runs_month`;
`null` = unlimited). Super-admin per-tenant overrides win over the plan.
Locked modules stay **visible** in the panel with a lock and upgrade
prompt (features are selling points); the server enforces the same gate
with `403 {code:"upgrade_required", module}`. Adding a feature = one
module key + one gated route group + one nav entry.

## Subscription billing

- Plan price is ex-VAT; invoices add 15% VAT (`ORB-SUB-XXXXXX`).
- Platform Tap keys (super-admin Settings → Payments, sealed at rest)
  collect SaaS payments. A charge row is only an attempt: an invoice is
  paid only after a signature-verified webhook **and** a gateway re-read
  showing live `CAPTURED` for the exact amount/currency. Test-mode
  captures are recorded and confirm nothing. With no platform keys the
  invoice is still issued and the API/UI say `payment_not_configured` —
  nothing pretends to be paid.
- Trial: chosen plan's entitlements apply immediately; the paid month
  starts at trial end. Upgrade mid-period: prorated difference over
  remaining days/30, applies on payment. Downgrade: scheduled
  (`pending_plan_id`), applies at period end, no invented refund. Free
  plan activates immediately. Super admin can mark an invoice paid
  (offline payment) or void it.
- Renewal: cards are **not** saved (`save_card:false`), so there is no
  silent auto-charge. `auto_renew` controls automatic renewal-invoice
  issuance; the tenant pays the hosted Tap link. Period end →
  `past_due` with a 7-day grace period → `suspended`. A suspended
  tenant's storefront closes and `/api/app` blocks everything except
  billing/entitlements/read-only settings+domain (the recovery paths).
  The billing cycle advances lazily on panel requests and via
  `POST /api/hub/saas/billing/run-cycle`.
- **Tenant store payments are separate money:** each tenant saves its own
  Tap test/live keys in panel Settings (secret keys sealed AES-256-GCM,
  UI sees only set/last4). Storefront checkout uses only that tenant's
  keys — never the platform's — and the webhook verifies with the order
  tenant's secret. Without keys the customer sees an honest
  payment-not-enabled note and the order is still saved.

## Custom domains and wildcard subdomains

- Custom domain: tenant sets the domain, adds TXT
  `_orbit-verify.{domain}` = `orbit-verify={token}` and CNAME
  `{domain}` → `orbit.nx.sa` (apex: ALIAS/ANAME or www + redirect). Only
  `domain_status='verified'` domains resolve. The domain must also be
  added to the Coolify app resource for routing/TLS.
- Username pages (`orbit.nx.sa/{username}`) work with no DNS work.
  Subdomain pages (`{username}.orbit.nx.sa`) are code-ready and need, once,
  by the platform owner:
  1. DNS: wildcard record `*.orbit.nx.sa` → CNAME `orbit.nx.sa`
     (or A record to the server IP if the DNS provider forbids wildcard
     CNAME).
  2. Coolify: add `*.orbit.nx.sa` to the app resource domains.
  3. TLS: wildcard certificates require a DNS-01 challenge (HTTP-01
     cannot issue wildcards) — configure the DNS provider credentials in
     the proxy/Coolify accordingly.

## Assistant (MCP) connections

`POST /mcp/tenant` is JSON-RPC 2.0 over HTTP with a named bearer token
(`orb_tenant_...`, hashed at rest, optional expiry, scopes `read` /
`content.write`). Tools: `get_overview`, `list_products`, `list_orders`,
`list_bookings`, `list_blog_articles`, `list_leads`, `get_billing`, and
`create_blog_draft` (draft only, never publishes). The `mcp` entitlement
is checked on every call, so dropping the module disables tokens
immediately; suspended tenants are refused.

## Verification center

Reuses the platform's free-only verification catalog. Tenant actors get
`verify.read`/`verify.run` only (people tools stay platform-only), runs
and results are tenant-scoped, cache/idempotency are per tenant, and the
monthly run limit comes from the plan. Paid endpoints are never used.

## Security notes

- Secrets (Tap keys, provider keys) are sealed AES-256-GCM at rest; UIs
  only ever see set/last4. Tokens (invite/reset/API) are stored hashed.
- Webhooks: HMAC signature check + gateway re-read + exact amount/currency
  + idempotency record before any state change.
- Rate limits on auth, registration, username availability, MCP and
  public POSTs. JSON body caps (32 KB public, 6 MB panel for small media
  uploads). Tests never touch live payments, mail, or customer systems —
  Tap is a local fake, mail is unconfigured.
- Affiliate referral capture (`?ref=CODE`) never blocks a customer order;
  commission is snapshotted at capture and approved only on verified
  payment. Visit statistics are first-party (random visitor UUID, hashed
  IP, no fingerprinting, bots filtered).


## Tenant/platform presentation boundary

The storefront shell serves both the platform landing (`orbit.nx.sa/`)
and tenant storefronts (`orbit.nx.sa/{username}`, tenant subdomains,
custom domains). Presentation is separated in `frontend/app.js`
(`tenantPage()`): platform marketing — SaaS plans, start-free CTA,
sector solution pages, platform footer/auth framing — renders only on
the platform landing. The platform footer is the unified NX footer
quoted from nx.sa (`.sft` structure/styling, original NX + VAT logo
files referenced from nx.sa; NX service/legal links stay on nx.sa, only
logo/sectors/blog/contact point at Orbit pages). Tenant pages show only that business's hero,
catalogue, bookings, subscriptions it sells, blog, inquiry, footer
identity/contact from tenant settings, and tenant-scoped customer
account access. Module visibility on tenant pages follows the tenant's
entitlements (`config.tenant.modules_enabled`).

## Radical per-tenant AI design

Tenant design is data, not code: `modules/saas/design.js` validates and
sanitizes a spec (tokens, layout variants, hero, ordered sections,
custom HTML/CSS sections) stored in `tenant_designs` (draft + published)
with immutable `tenant_design_versions` for rollback. The storefront
renders the published spec from the public config instantly — no deploy
per client; a hashed, expiring preview token swaps in the draft. Custom
sections are sanitized (no scripts/iframes/forms/handlers/external
URLs; same-origin tenant media only) and their CSS is auto-scoped to the
section wrapper. Panel editor at `/app#/design`; tenant MCP tools
(`get_design_guide` … `rollback_design`) let the owner's own assistant
design by conversation, including inspiration from a reference
screenshot/link translated into original style only. Gated by the
`design` entitlement module; writes are manager-only in the panel and
`design.write`-scoped over MCP; every mutation is audit-logged.
