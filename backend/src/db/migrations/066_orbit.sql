-- NX Orbit (2026-12-27): independent copy of the Admin Hub selling digital
-- services. One requests inbox, two kinds: an inquiry is a plain form
-- submission; a purchase order carries its product/service module inside the
-- same request (snapshot items, payment link, fulfilment). The request row
-- (form_submissions) stays the parent; money and items live in their own
-- tables, never stuffed into the form JSON.

CREATE TABLE IF NOT EXISTS orbit_products (
  id              BIGSERIAL PRIMARY KEY,
  slug            TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_ar         TEXT NOT NULL,
  name_en         TEXT,
  summary_ar      TEXT,
  summary_en      TEXT,
  description_ar  TEXT,
  description_en  TEXT,
  requirements_ar TEXT,
  requirements_en TEXT,
  price_amount    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (price_amount >= 0),
  currency        TEXT NOT NULL DEFAULT 'SAR',
  vat_included    BOOLEAN NOT NULL DEFAULT true,
  delivery_days   INT CHECK (delivery_days IS NULL OR delivery_days > 0),
  image_url       TEXT,
  status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  sort            INT NOT NULL DEFAULT 0,
  created_by      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orbit_products_status ON orbit_products(status, sort, id);

CREATE TABLE IF NOT EXISTS orbit_product_addons (
  id           BIGSERIAL PRIMARY KEY,
  product_id   BIGINT NOT NULL REFERENCES orbit_products(id) ON DELETE CASCADE,
  name_ar      TEXT NOT NULL,
  name_en      TEXT,
  price_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (price_amount >= 0),
  sort         INT NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orbit_addons_product ON orbit_product_addons(product_id, sort, id);

-- One row per purchase order, keyed by its request. Absence of a row = inquiry.
CREATE TABLE IF NOT EXISTS orbit_orders (
  submission_id      BIGINT PRIMARY KEY REFERENCES form_submissions(id) ON DELETE CASCADE,
  fulfillment_status TEXT NOT NULL DEFAULT 'awaiting_payment'
    CHECK (fulfillment_status IN ('awaiting_payment','in_progress','waiting_customer','delivered','cancelled','refunded')),
  subtotal           NUMERIC(12,2) NOT NULL DEFAULT 0,
  vat_amount         NUMERIC(12,2) NOT NULL DEFAULT 0,
  total              NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency           TEXT NOT NULL DEFAULT 'SAR',
  vat_rate           NUMERIC(5,2) NOT NULL DEFAULT 15,
  requirements       TEXT,
  delivery_note      TEXT,
  delivery_url       TEXT,
  invoice_ref        TEXT UNIQUE,
  invoice_issued_at  TIMESTAMPTZ,
  paid_at            TIMESTAMPTZ,
  converted          BOOLEAN NOT NULL DEFAULT false, -- began life as an inquiry
  pay_token_hash     TEXT,
  pay_token_expires  TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orbit_orders_status ON orbit_orders(fulfillment_status, created_at DESC);

-- Snapshot lines: name and price as they were at purchase time. Editing the
-- catalogue later never rewrites a sold order.
CREATE TABLE IF NOT EXISTS orbit_order_items (
  id            BIGSERIAL PRIMARY KEY,
  submission_id BIGINT NOT NULL REFERENCES orbit_orders(submission_id) ON DELETE CASCADE,
  product_id    BIGINT REFERENCES orbit_products(id) ON DELETE SET NULL,
  addon_id      BIGINT REFERENCES orbit_product_addons(id) ON DELETE SET NULL,
  kind          TEXT NOT NULL DEFAULT 'product' CHECK (kind IN ('product','addon')),
  name_ar       TEXT NOT NULL,
  name_en       TEXT,
  unit_price    NUMERIC(12,2) NOT NULL,
  qty           INT NOT NULL DEFAULT 1 CHECK (qty > 0),
  line_total    NUMERIC(12,2) NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orbit_items_submission ON orbit_order_items(submission_id, id);

-- Payment attempts for an order (Tap hosted page). A charge row is evidence
-- of an attempt, never proof of payment: only a verified live CAPTURED
-- webhook for the exact amount marks the order paid.
CREATE TABLE IF NOT EXISTS orbit_order_payments (
  id            BIGSERIAL PRIMARY KEY,
  submission_id BIGINT NOT NULL REFERENCES orbit_orders(submission_id) ON DELETE CASCADE,
  provider      TEXT NOT NULL DEFAULT 'tap',
  mode          TEXT NOT NULL DEFAULT 'test' CHECK (mode IN ('test','live')),
  charge_id     TEXT UNIQUE,
  status        TEXT NOT NULL DEFAULT 'INITIATED',
  amount        NUMERIC(12,2) NOT NULL,
  currency      TEXT NOT NULL DEFAULT 'SAR',
  payment_url   TEXT,
  last_payload  JSONB,
  created_by    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orbit_payments_submission ON orbit_order_payments(submission_id, id DESC);

ALTER TABLE request_events DROP CONSTRAINT IF EXISTS request_events_kind_check;
ALTER TABLE request_events ADD CONSTRAINT request_events_kind_check
  CHECK (kind IN ('received','note','status','assign','email_out','email_in','crm','email_event','reminder','follow_up','delete','restore','order','payment'));

-- Orbit storefront forms. The inquiry form is a plain form (shows as-is in
-- the inbox); the order form carries the customer's contact + requirements,
-- and the orbit_orders row adds the product module beside it.
INSERT INTO forms(key, name, lang, fields, settings, created_by) VALUES
  ('orbit-inquiry', 'استفسار NX Orbit', 'ar',
   '[{"key":"name","type":"text","label":"الاسم","required":true},
     {"key":"email","type":"email","label":"البريد الإلكتروني","required":true},
     {"key":"phone","type":"phone","label":"رقم الجوال","required":true},
     {"key":"company","type":"text","label":"الشركة"},
     {"key":"interest","type":"text","label":"الخدمة محل الاستفسار"},
     {"key":"message","type":"textarea","label":"رسالتك","required":true,"max_length":4000}]'::jsonb,
   '{"interest":"استفسار"}'::jsonb, 'system'),
  ('orbit-order', 'طلب شراء NX Orbit', 'ar',
   '[{"key":"name","type":"text","label":"الاسم","required":true},
     {"key":"email","type":"email","label":"البريد الإلكتروني","required":true},
     {"key":"phone","type":"phone","label":"رقم الجوال","required":true},
     {"key":"company","type":"text","label":"الشركة"},
     {"key":"interest","type":"text","label":"الخدمة المطلوبة"},
     {"key":"message","type":"textarea","label":"متطلباتك","max_length":4000}]'::jsonb,
   '{"interest":"طلب شراء"}'::jsonb, 'system')
ON CONFLICT (key) DO NOTHING;

-- Fresh-start cleanup: Orbit begins empty. Nothing below carries customers,
-- orders or keys; these are NX-site defaults seeded by earlier migrations.
DELETE FROM forms WHERE key IN ('site-request', 'mcp-request')
  AND NOT EXISTS (SELECT 1 FROM form_submissions s WHERE s.form_id = forms.id);
DELETE FROM pricing_revisions;
DELETE FROM pricing_services;
DELETE FROM products;
UPDATE landing_hub SET content = jsonb_build_object(
  'eyebrow', 'NX Orbit', 'title', 'خدمات رقمية جاهزة للطلب',
  'intro', 'اختر الخدمة، اطلب وادفع، وتابع التنفيذ والتسليم من مكان واحد.',
  'seo_title', 'NX Orbit — خدمات رقمية',
  'seo_description', 'خدمات رقمية من NX Orbit: اطلب وادفع وتابع التسليم.',
  'per_page', 12) WHERE lang = 'ar';
UPDATE landing_hub SET content = jsonb_build_object(
  'eyebrow', 'NX Orbit', 'title', 'Digital services, ready to order',
  'intro', 'Pick a service, order and pay, and follow delivery in one place.',
  'seo_title', 'NX Orbit — Digital services',
  'seo_description', 'Digital services from NX Orbit: order, pay and follow delivery.',
  'per_page', 12) WHERE lang = 'en';
UPDATE affiliate_terms
   SET lang_ar = replace(lang_ar, 'NX Solutions', 'NX Orbit'),
       lang_en = replace(replace(lang_en, 'NX Solutions', 'NX Orbit'), '(“NX”, “we”)', '(“NX Orbit”, “we”)')
 WHERE lang_ar LIKE '%NX Solutions%' OR lang_en LIKE '%NX Solutions%';
UPDATE content_streams SET enabled = false WHERE enabled;
