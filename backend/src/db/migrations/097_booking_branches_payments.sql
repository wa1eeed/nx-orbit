-- Booking completion (2026-12-30): multi-branch, card hold / deposit,
-- policy-driven automatic refund and WhatsApp reminders, identical in the
-- platform admin panel and every tenant panel. Money honesty is unchanged:
-- a Tap row is an attempt; only a verified live CAPTURED/AUTHORIZED answer
-- from the business's own Tap keys counts, and a refund is only claimed
-- when Tap accepted it. WhatsApp uses the business's own Cloud API
-- credentials (sealed); unconfigured means an honest skipped state plus
-- the existing email/panel fallback, never a platform-number send.
-- Idempotent throughout.

CREATE TABLE IF NOT EXISTS orbit_booking_branches (
  id              BIGSERIAL PRIMARY KEY,
  tenant_id       BIGINT NOT NULL REFERENCES saas_tenants(id) ON DELETE CASCADE,
  slug            TEXT NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_ar         TEXT NOT NULL,
  name_en         TEXT,
  address_ar      TEXT,
  address_en      TEXT,
  phone           TEXT,
  working_days    JSONB NOT NULL DEFAULT '[0,1,2,3,4]'::jsonb,
  start_time      TEXT NOT NULL DEFAULT '09:00' CHECK (start_time ~ '^[0-2][0-9]:[0-5][0-9]$'),
  end_time        TEXT NOT NULL DEFAULT '17:00' CHECK (end_time ~ '^[0-2][0-9]:[0-5][0-9]$'),
  blackout_dates  JSONB NOT NULL DEFAULT '[]'::jsonb,
  status          TEXT NOT NULL DEFAULT 'published'
    CHECK (status IN ('draft','published','archived')),
  sort            INT NOT NULL DEFAULT 0,
  created_by      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS orbit_booking_branches_tenant_slug
  ON orbit_booking_branches(tenant_id, slug);
CREATE INDEX IF NOT EXISTS orbit_booking_branches_tenant_status
  ON orbit_booking_branches(tenant_id, status, sort, id);

-- Which services a branch offers. No rows for a service = offered at every
-- published branch of the business (the pre-branch behaviour); once rows
-- exist the service is offered only at those branches.
CREATE TABLE IF NOT EXISTS orbit_booking_service_branches (
  service_id BIGINT NOT NULL REFERENCES orbit_booking_services(id) ON DELETE CASCADE,
  branch_id  BIGINT NOT NULL REFERENCES orbit_booking_branches(id) ON DELETE CASCADE,
  PRIMARY KEY (service_id, branch_id)
);
CREATE INDEX IF NOT EXISTS orbit_booking_service_branches_branch
  ON orbit_booking_service_branches(branch_id, service_id);

-- Per-business booking policy + reminder integration. One row per tenant
-- (the platform tenant included, so admin and tenant panels share shape).
CREATE TABLE IF NOT EXISTS orbit_booking_settings (
  tenant_id             BIGINT PRIMARY KEY REFERENCES saas_tenants(id) ON DELETE CASCADE,
  refund_deadline_hours INT NOT NULL DEFAULT 24 CHECK (refund_deadline_hours BETWEEN 0 AND 8760),
  refund_percent        INT NOT NULL DEFAULT 100 CHECK (refund_percent BETWEEN 0 AND 100),
  late_refund_percent   INT NOT NULL DEFAULT 0 CHECK (late_refund_percent BETWEEN 0 AND 100),
  reminder_hours_before INT NOT NULL DEFAULT 24 CHECK (reminder_hours_before BETWEEN 0 AND 720),
  reminder_enabled      BOOLEAN NOT NULL DEFAULT true,
  whatsapp_enabled      BOOLEAN NOT NULL DEFAULT false,
  whatsapp_phone_number_id TEXT,
  whatsapp_token_sealed TEXT,
  whatsapp_template     TEXT,
  whatsapp_language     TEXT NOT NULL DEFAULT 'ar',
  updated_by            TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- How a booking service takes money: none (pay at the venue / free),
-- full (whole price online), deposit (part now), card_hold (Tap authorize
-- only, captured later or voided). Deposit/hold amounts are fixed SAR
-- when set, else the percent of the price.
ALTER TABLE orbit_booking_services ADD COLUMN IF NOT EXISTS payment_mode TEXT NOT NULL DEFAULT 'full';
ALTER TABLE orbit_booking_services ADD COLUMN IF NOT EXISTS deposit_percent INT NOT NULL DEFAULT 30;
ALTER TABLE orbit_booking_services ADD COLUMN IF NOT EXISTS deposit_amount NUMERIC(12,2);
ALTER TABLE orbit_booking_services ADD COLUMN IF NOT EXISTS hold_amount NUMERIC(12,2);
DO $$ BEGIN
  ALTER TABLE orbit_booking_services ADD CONSTRAINT orbit_booking_services_payment_mode_check
    CHECK (payment_mode IN ('none','full','deposit','card_hold'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE orbit_booking_services ADD CONSTRAINT orbit_booking_services_deposit_percent_check
    CHECK (deposit_percent BETWEEN 1 AND 100);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
-- Legacy priced services keep charging the full price; free ones stay free.
UPDATE orbit_booking_services SET payment_mode='none'
  WHERE price_amount = 0 AND payment_mode='full';

ALTER TABLE orbit_bookings ADD COLUMN IF NOT EXISTS branch_id BIGINT
  REFERENCES orbit_booking_branches(id) ON DELETE SET NULL;
ALTER TABLE orbit_bookings ADD COLUMN IF NOT EXISTS payment_mode TEXT NOT NULL DEFAULT 'none';
ALTER TABLE orbit_bookings ADD COLUMN IF NOT EXISTS due_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE orbit_bookings ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE orbit_bookings ADD COLUMN IF NOT EXISTS hold_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE orbit_bookings ADD COLUMN IF NOT EXISTS hold_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE orbit_bookings ADD COLUMN IF NOT EXISTS refund_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE orbit_bookings ADD COLUMN IF NOT EXISTS refund_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE orbit_bookings ADD COLUMN IF NOT EXISTS refund_reason TEXT;
ALTER TABLE orbit_bookings ADD COLUMN IF NOT EXISTS policy_snapshot JSONB;
ALTER TABLE orbit_bookings ADD COLUMN IF NOT EXISTS reminder_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE orbit_bookings ADD COLUMN IF NOT EXISTS reminder_channel TEXT;
ALTER TABLE orbit_bookings ADD COLUMN IF NOT EXISTS reminder_scheduled_at TIMESTAMPTZ;
ALTER TABLE orbit_bookings ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ;
ALTER TABLE orbit_bookings ADD COLUMN IF NOT EXISTS reminder_error TEXT;
ALTER TABLE orbit_bookings ADD COLUMN IF NOT EXISTS whatsapp_message_id TEXT;
DO $$ BEGIN
  ALTER TABLE orbit_bookings ADD CONSTRAINT orbit_bookings_payment_mode_check
    CHECK (payment_mode IN ('none','full','deposit','card_hold'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS orbit_bookings_branch_slot
  ON orbit_bookings(branch_id, service_id, starts_at, status);
CREATE INDEX IF NOT EXISTS orbit_bookings_reminder_due
  ON orbit_bookings(reminder_scheduled_at)
  WHERE reminder_status IN ('scheduled','failed');

-- Tap attempts gain their kind so authorize (card hold), capture, void and
-- refund rows sit beside charges with their own gateway ids.
ALTER TABLE orbit_order_payments ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'charge';
ALTER TABLE orbit_order_payments ADD COLUMN IF NOT EXISTS authorize_id TEXT;
ALTER TABLE orbit_order_payments ADD COLUMN IF NOT EXISTS refund_id TEXT;
CREATE INDEX IF NOT EXISTS orbit_payments_authorize
  ON orbit_order_payments(authorize_id) WHERE authorize_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS orbit_payments_refund
  ON orbit_order_payments(refund_id) WHERE refund_id IS NOT NULL;
