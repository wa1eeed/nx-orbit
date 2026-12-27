# Changelog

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
