# Changelog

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
