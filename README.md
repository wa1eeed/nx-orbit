# NX Orbit

NX Orbit is an independent digital-services storefront with its own admin
hub, copied from the NX Admin Hub codebase and then separated: the original
hub is untouched, and Orbit runs as its own project, database and domain
(`orbit.nx.sa`). Only the dashboard and the blog were copied — the NX
website frontend was not. The storefront frontend is new.

## What it does

- **Storefront** (Arabic RTL first, English mirror at `/en/`): services
  catalogue, service page, checkout, inquiry form, order confirmation.
  The blog is in the main menu (`BLOG_URL`, default
  `https://blog.orbit.nx.sa`). The catalogue starts empty; until a service
  is published with a price, the storefront shows an elegant empty state
  with the inquiry form. No placeholder services or invented prices.
- **Catalogue** managed in the dashboard under **الخدمات الرقمية**
  (add/edit, price, VAT included or not, delivery days, draft/published/
  archived, optional add-ons). Every item carries a kind — **service**,
  **digital product** or **physical product** (المنتجات: stock, weight,
  per-product shipping fee or the store flat fee, delivery address at
  checkout, stock decremented only when paid/confirmed, never on an
  unpaid abandoned checkout; oversell is refused at checkout).
- **Subscriptions** (الاشتراكات): monthly plans with features, subscribed
  through the same checkout/order inbox and Tap flow (kind
  `subscription`, snapshot line); a subscription activates only on
  verified payment. Renewal is by agreement — no automatic charging yet.
- **Bookings** (الحجوزات): bookable services/resources with working
  days/hours, duration, slot interval, buffer, capacity and blackout
  dates; slots are computed server-side (Asia/Riyadh), capacity is
  enforced atomically so a slot cannot double-book, cancelling frees
  capacity, statuses confirmed/cancelled/attended/no-show. Free or priced
  (priced bookings ride the order module + Tap). Email reminders only
  when mail is configured — the storefront says so honestly.
- **Client accounts**: register/login with hashed passwords and a
  separate httpOnly session; the profile lists the client's orders,
  subscriptions and bookings. Guest checkout still works; orders link by
  account, or by matching email for guest orders (no email verification
  in this MVP).
- **«إعدادات الواجهة»** (dashboard → الإعدادات): Orbit runs any activity.
  Four theme presets (orbital dark default, light clean, deep teal, warm
  sand), brand colours with a 4.5:1 contrast guard, card radius, font
  set, logo upload/URL, site name/tagline ar/en; activity presets
  (general/services/store/clinic/subscriptions) reorder homepage
  sections and menu emphasis, with module toggles, section order/
  show-hide, featured items and hero copy as owner overrides; and an
  SEO/AEO/GEO section (meta ar/en, OG image, canonical, robots toggle,
  editable FAQ) with server-injected meta/JSON-LD and generated
  `/sitemap.xml`, `/robots.txt`, `/llms.txt`.
- **One requests inbox, two kinds.** An inquiry is a plain form submission
  and shows exactly as before. A purchase order opens inside the same
  request with its product/service module: snapshot name and price at
  purchase time, quantity and add-ons, customer requirements, payment
  status and amount with the Tap charge reference, an independent
  fulfilment status (awaiting payment / in progress / waiting on customer /
  delivered / cancelled / refunded), delivery note and link, and the
  invoice reference. Filters: all / purchase orders / inquiries, with a
  paid badge. An inquiry converts to a purchase order in place — same
  record, same conversation — and produces a customer payment link
  (`/pay-order/<ref>?token=…`, 30-day expiry, token stored hashed).
  Unpaid orders sit quietly as awaiting payment.
- **Payments (Tap)** reuse the hub finance module's Tap settings
  (dashboard → Settings → Payments; test and live keys sealed at rest,
  entered by the owner, never in code — this repository is public).
  Checkout creates a Tap hosted-page charge; the webhook
  `POST /api/orbit/payments/webhooks/tap` verifies the signature and
  re-reads the charge from Tap. Only a verified **live** `CAPTURED` charge
  for the exact amount marks an order paid, issues the invoice reference
  and starts fulfilment. Test-mode captures are recorded on the timeline
  and confirm nothing. With no keys configured, orders are still created
  and the customer is told payment is not enabled yet.
- **Dashboard** is the copied Admin Hub (requests, leads, customers,
  forms, finance, affiliates, media, blog management, MCP, settings),
  rebranded to NX Orbit. NX-website-only surfaces are not mounted:
  landing offers, site pages, affiliate portal pages and the public MCP
  are disabled, scheduled content stays off, and their nav entries are
  removed. The rest of the dashboard works as copied.
- **Blog** is a separate app in `blog/` (own resource, own domain),
  rebranded, starting with empty content.

## Layout

```
frontend/          storefront (static, served by the app at /orbit-assets)
backend/           hub API + admin UI + Orbit module (src/modules/orbit)
blog/              blog app (separate Coolify resource)
Dockerfile         app resource image (repository root as base directory)
docker-compose.yaml  local stack (app + PostgreSQL)
```

The request row (`form_submissions`) stays the parent of every order.
Orbit adds its own tables (migrations `066_orbit`, `068_orbit_storefront`): `orbit_products`, `orbit_plans`, `orbit_clients`, `orbit_booking_services`, `orbit_bookings`,
`orbit_product_addons`, `orbit_orders`, `orbit_order_items` (snapshots),
`orbit_order_payments` (Tap attempts). Money and items never live in the
form JSON.

## Run locally

```sh
# PostgreSQL 16 available, then:
cd backend && npm ci
DATABASE_URL=postgres://orbit:orbitdev@localhost:5432/nx_orbit \
ADMIN_EMAIL=owner@example.com ADMIN_PASSWORD='change-me-123' \
SITE_URL=http://localhost:4000 PORT=4000 node src/server.js
# storefront http://localhost:4000/   dashboard http://localhost:4000/admin/
```

Migrations run on boot. `ADMIN_EMAIL` + `ADMIN_PASSWORD` (10+ chars)
create the first super admin; remove the password from the environment
after first boot. Or use `docker compose up` with the variables below.

## Environment variables (names only)

App resource:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Orbit's own PostgreSQL (separate database) |
| `SESSION_SECRET`, `IP_SALT`, `WEBHOOK_SECRET` | strong random values; production refuses dev defaults |
| `PUBLIC_ORIGIN`, `SITE_URL` | `https://orbit.nx.sa` |
| `BLOG_URL` | blog link in the storefront menu (default `https://blog.orbit.nx.sa`) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | first super admin seed |
| `MCP_TOKEN` | optional hub MCP identity |
| `RESEND_API_KEY`, `MAIL_FROM`, `MAIL_REPLY_TO`, `MAIL_ADMIN` | transactional email (optional; without it, in-app notices only) |
| `COOKIE_DOMAIN`, `TRUST_PROXY`, `HUB_PROXY_SECRET` | proxy/cookie behaviour behind Traefik |
| `PORT` | default `4000` |

Tap keys are **not** environment variables: the owner enters them in the
dashboard (Settings → Payments), sealed at rest. `TAP_API_BASE` exists for
tests only.

Blog resource: see `blog/README.md` (`MCP_TOKEN`, `R2_*`, `SITE_URL`,
`APP_HOST`, …).

## Deploy on Coolify

One project, three resources, nothing shared with the NX website project:

1. **Database**: PostgreSQL 16 resource, its own database and credentials.
   Enable scheduled backups to object storage before launch.
2. **App**: from this repository, base directory `/` (root `Dockerfile`),
   domain `orbit.nx.sa`, port `4000`, environment as above with
   `DATABASE_URL` pointing at the database resource. Migrations run on
   boot; the first deploy seeds the admin from `ADMIN_*`.
3. **Blog**: from this repository, base directory `/blog`, domain
   `blog.orbit.nx.sa`, persistent volumes for `/data/content`,
   `/data/cache`, `/data/dist`, environment per `blog/README.md`.

DNS for `orbit.nx.sa` and `blog.orbit.nx.sa` must point at the server;
Coolify/Traefik then routes and issues HTTPS. After the first deploy:
sign in to `/admin/`, remove `ADMIN_PASSWORD` from the environment,
enter Tap keys (test first), create and publish the first service under
الخدمات الرقمية, and run one test checkout end to end before switching
Tap to live.

## Tests

```sh
cd backend
TEST_ADMIN_DATABASE_URL=postgres://orbit@localhost:5432/postgres \
  node --test --test-concurrency=1 test/hub-orbit.test.js
```

The Orbit suite (catalogue, inquiry vs purchase, snapshots, conversion,
Tap test/live honesty, amount mismatch, public API) runs against a
throwaway database and a local fake Tap — never a live service. The copied
legacy suite still contains tests that assert NX-website behaviour
(landing offers, site forms, affiliate referral flow); those fail by
design in Orbit and are reported, not hidden.
