-- NX Orbit storefront upgrade (2026-12-27): four sellable kinds — services,
-- digital products, subscriptions, physical products — plus client accounts
-- and a selectable storefront theme. Idempotent throughout.
--
-- Shipping model (documented): a physical product may carry its own
-- shipping_fee; when it is NULL the store-wide flat fee applies
-- (settings key orbit_store.shipping_flat, default 0). The fee charged is
-- snapshotted on the order (orbit_orders.shipping_fee) and added to the
-- VAT-inclusive goods total; stock is decremented only when an order is
-- paid (verified live Tap capture) or confirmed into fulfilment by the
-- admin — never for an unpaid abandoned checkout. Checkout still guards
-- oversell by refusing quantities above the stock on hand.

-- Catalogue kinds + physical fields.
ALTER TABLE orbit_products ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'service';
ALTER TABLE orbit_products ADD COLUMN IF NOT EXISTS stock_qty INT;
ALTER TABLE orbit_products ADD COLUMN IF NOT EXISTS weight_grams INT;
ALTER TABLE orbit_products ADD COLUMN IF NOT EXISTS shipping_fee NUMERIC(12,2);
DO $$ BEGIN
  ALTER TABLE orbit_products ADD CONSTRAINT orbit_products_kind_check
    CHECK (kind IN ('service','digital','physical'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE orbit_products ADD CONSTRAINT orbit_products_stock_check
    CHECK (stock_qty IS NULL OR stock_qty >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS orbit_products_kind ON orbit_products(kind, status, sort, id);

-- Monthly subscription plans (admin «الاشتراكات»), catalogue-like CRUD.
CREATE TABLE IF NOT EXISTS orbit_plans (
  id            BIGSERIAL PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_ar       TEXT NOT NULL,
  name_en       TEXT,
  description_ar TEXT,
  description_en TEXT,
  features_ar   TEXT,  -- one feature per line
  features_en   TEXT,
  price_monthly NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (price_monthly >= 0),
  currency      TEXT NOT NULL DEFAULT 'SAR',
  vat_included  BOOLEAN NOT NULL DEFAULT true,
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  sort          INT NOT NULL DEFAULT 0,
  created_by    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orbit_plans_status ON orbit_plans(status, sort, id);

-- Client accounts: separate from dashboard users, own hashed-password table
-- and own httpOnly session cookie (nx_orbit_client). Sessions store only a
-- hash of the token, like the admin sessions.
CREATE TABLE IF NOT EXISTS orbit_clients (
  id            BIGSERIAL PRIMARY KEY,
  email         TEXT NOT NULL,
  name          TEXT,
  phone         TEXT,
  password_hash TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS orbit_clients_email ON orbit_clients(lower(email));
CREATE TABLE IF NOT EXISTS orbit_client_sessions (
  token_hash TEXT PRIMARY KEY,
  client_id  BIGINT NOT NULL REFERENCES orbit_clients(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orbit_client_sessions_client ON orbit_client_sessions(client_id);

-- Orders gain their kind and the physical/subscription snapshot fields.
-- kind: purchase | subscription (inquiry = no orbit_orders row, as before).
-- item_kind: which of the four sellable kinds the order is for.
ALTER TABLE orbit_orders ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'purchase';
ALTER TABLE orbit_orders ADD COLUMN IF NOT EXISTS item_kind TEXT NOT NULL DEFAULT 'service';
ALTER TABLE orbit_orders ADD COLUMN IF NOT EXISTS client_id BIGINT REFERENCES orbit_clients(id) ON DELETE SET NULL;
ALTER TABLE orbit_orders ADD COLUMN IF NOT EXISTS plan_id BIGINT REFERENCES orbit_plans(id) ON DELETE SET NULL;
ALTER TABLE orbit_orders ADD COLUMN IF NOT EXISTS shipping_fee NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE orbit_orders ADD COLUMN IF NOT EXISTS delivery_address JSONB;
ALTER TABLE orbit_orders ADD COLUMN IF NOT EXISTS stock_decremented BOOLEAN NOT NULL DEFAULT false;
DO $$ BEGIN
  ALTER TABLE orbit_orders ADD CONSTRAINT orbit_orders_kind_check
    CHECK (kind IN ('purchase','subscription'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE orbit_orders ADD CONSTRAINT orbit_orders_item_kind_check
    CHECK (item_kind IN ('service','digital','physical','subscription'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS orbit_orders_client ON orbit_orders(client_id, created_at DESC);
-- Physical fulfilment reuses the existing statuses plus 'shipped'
-- (قيد التجهيز = in_progress, تم الشحن = shipped, تم التسليم = delivered).
ALTER TABLE orbit_orders DROP CONSTRAINT IF EXISTS orbit_orders_fulfillment_status_check;
ALTER TABLE orbit_orders ADD CONSTRAINT orbit_orders_fulfillment_status_check
  CHECK (fulfillment_status IN ('awaiting_payment','in_progress','waiting_customer','shipped','delivered','cancelled','refunded'));

-- Snapshot lines may now be a subscription plan line.
ALTER TABLE orbit_order_items ADD COLUMN IF NOT EXISTS plan_id BIGINT REFERENCES orbit_plans(id) ON DELETE SET NULL;
ALTER TABLE orbit_order_items DROP CONSTRAINT IF EXISTS orbit_order_items_kind_check;
ALTER TABLE orbit_order_items ADD CONSTRAINT orbit_order_items_kind_check
  CHECK (kind IN ('product','addon','subscription'));

-- One client subscription record per subscription order. Status starts
-- awaiting_payment and becomes active only on verified payment (or an
-- admin confirmation into fulfilment); the monthly period is recorded then.
CREATE TABLE IF NOT EXISTS orbit_client_subscriptions (
  submission_id       BIGINT PRIMARY KEY REFERENCES orbit_orders(submission_id) ON DELETE CASCADE,
  client_id           BIGINT REFERENCES orbit_clients(id) ON DELETE SET NULL,
  plan_id             BIGINT REFERENCES orbit_plans(id) ON DELETE SET NULL,
  status              TEXT NOT NULL DEFAULT 'awaiting_payment'
    CHECK (status IN ('awaiting_payment','active','cancelled','expired')),
  current_period_start TIMESTAMPTZ,
  current_period_end   TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orbit_subs_client ON orbit_client_subscriptions(client_id, created_at DESC);

-- Storefront settings: theme preset + flat shipping fee. The dashboard
-- «هوية المتجر» card writes this; /api/orbit/config exposes it.
INSERT INTO settings(key, value) VALUES ('orbit_store', '{"theme":"orbital","shipping_flat":0}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- Bookings/appointments: bookable services/resources selling time (clinics,
-- salons, courts, chalets — the NX smart-booking sectors). Slots are computed
-- server-side from working days/hours, duration, interval and buffer;
-- capacity is enforced atomically at confirm time (advisory lock + recount
-- inside the transaction), so a slot can never be double-booked past its
-- capacity. Times are Asia/Riyadh wall time (UTC+3, no DST).
CREATE TABLE IF NOT EXISTS orbit_booking_services (
  id              BIGSERIAL PRIMARY KEY,
  slug            TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_ar         TEXT NOT NULL,
  name_en         TEXT,
  description_ar  TEXT,
  description_en  TEXT,
  duration_min    INT NOT NULL DEFAULT 30 CHECK (duration_min BETWEEN 5 AND 1440),
  slot_interval_min INT NOT NULL DEFAULT 30 CHECK (slot_interval_min BETWEEN 5 AND 1440),
  buffer_min      INT NOT NULL DEFAULT 0 CHECK (buffer_min BETWEEN 0 AND 720),
  capacity        INT NOT NULL DEFAULT 1 CHECK (capacity BETWEEN 1 AND 500),
  working_days    JSONB NOT NULL DEFAULT '[0,1,2,3,4]'::jsonb, -- 0=Sunday .. 6=Saturday
  start_time      TEXT NOT NULL DEFAULT '09:00' CHECK (start_time ~ '^[0-2][0-9]:[0-5][0-9]$'),
  end_time        TEXT NOT NULL DEFAULT '17:00' CHECK (end_time ~ '^[0-2][0-9]:[0-5][0-9]$'),
  blackout_dates  JSONB NOT NULL DEFAULT '[]'::jsonb, -- ["2026-12-31", ...] Riyadh dates
  price_amount    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (price_amount >= 0), -- 0 = free booking
  vat_included    BOOLEAN NOT NULL DEFAULT true,
  cancel_free_hours INT NOT NULL DEFAULT 24 CHECK (cancel_free_hours >= 0),
  status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  sort            INT NOT NULL DEFAULT 0,
  created_by      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS orbit_bookings (
  id              BIGSERIAL PRIMARY KEY,
  submission_id   BIGINT REFERENCES form_submissions(id) ON DELETE SET NULL,
  service_id      BIGINT NOT NULL REFERENCES orbit_booking_services(id) ON DELETE CASCADE,
  client_id       BIGINT REFERENCES orbit_clients(id) ON DELETE SET NULL,
  starts_at       TIMESTAMPTZ NOT NULL,
  ends_at         TIMESTAMPTZ NOT NULL,
  status          TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('confirmed','cancelled','attended','no_show')),
  customer_name   TEXT NOT NULL,
  customer_email  TEXT NOT NULL,
  customer_phone  TEXT NOT NULL,
  notes           TEXT,
  price_amount    NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orbit_bookings_slot ON orbit_bookings(service_id, starts_at, status);
CREATE INDEX IF NOT EXISTS orbit_bookings_client ON orbit_bookings(client_id, starts_at DESC);
-- A paid booking rides the same order module (snapshot + Tap) as item_kind.
ALTER TABLE orbit_orders DROP CONSTRAINT IF EXISTS orbit_orders_item_kind_check;
ALTER TABLE orbit_orders ADD CONSTRAINT orbit_orders_item_kind_check
  CHECK (item_kind IN ('service','digital','physical','subscription','booking'));
INSERT INTO forms(key, name, lang, fields, settings, created_by) VALUES
  ('orbit-booking', 'حجز موعد NX Orbit', 'ar',
   '[{"key":"name","type":"text","label":"الاسم","required":true},
     {"key":"email","type":"email","label":"البريد الإلكتروني","required":true},
     {"key":"phone","type":"phone","label":"رقم الجوال","required":true},
     {"key":"interest","type":"text","label":"خدمة الحجز"},
     {"key":"message","type":"textarea","label":"ملاحظات الحجز","max_length":4000}]'::jsonb,
   '{"interest":"حجز موعد"}'::jsonb, 'system')
ON CONFLICT (key) DO NOTHING;
