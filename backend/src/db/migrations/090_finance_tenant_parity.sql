-- NX Orbit finance panel parity (2026-12-29): the tenant finance pages
-- (summary, invoices & ledger, payments, commissions, payouts/withdrawals,
-- commission rules in settings) run the super-admin finance engine
-- (modules/finance/service) tenant-scoped, exactly like the earlier parity
-- migrations (069/070/073/075-079). tenant_id lands on every finance table
-- that lacked it, backfilled/defaulted to the platform tenant, so platform
-- admin reads platform money only and a foreign tenant id answers 404.
-- Idempotent throughout: safe to re-run by hand.

-- ---------- tenant_id on the finance tables ----------
DO $$
DECLARE
  platform_id BIGINT;
  t TEXT;
BEGIN
  SELECT id INTO platform_id FROM saas_tenants WHERE slug = 'orbit';
  FOREACH t IN ARRAY ARRAY[
    'payment_records','commission_rules','commission_records',
    'commission_ledger','payout_records','withdrawal_requests',
    'accounting_entries','gateway_charges','affiliate_groups','referrals'
  ] LOOP
    IF to_regclass(t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS tenant_id BIGINT REFERENCES saas_tenants(id)', t);
    EXECUTE format('UPDATE %I SET tenant_id = $1 WHERE tenant_id IS NULL', t) USING platform_id;
    EXECUTE format('ALTER TABLE %I ALTER COLUMN tenant_id SET DEFAULT %s', t, platform_id);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN tenant_id SET NOT NULL', t);
    IF t NOT IN ('commission_ledger','accounting_entries','affiliate_groups') THEN
      EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I(tenant_id, created_at DESC)', t || '_tenant_created', t);
    END IF;
  END LOOP;
END $$;

-- Referrals belong to the marketer's tenant (tenant marketers' rows were
-- backfilled to the platform above; correct them from the profile).
UPDATE referrals r SET tenant_id = ap.tenant_id
  FROM affiliate_profiles ap
 WHERE ap.id = r.profile_id AND r.tenant_id <> ap.tenant_id;
CREATE INDEX IF NOT EXISTS referrals_tenant ON referrals(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS commission_ledger_tenant ON commission_ledger(tenant_id, at DESC);
CREATE INDEX IF NOT EXISTS accounting_entries_tenant ON accounting_entries(tenant_id, entry_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS affiliate_groups_tenant ON affiliate_groups(tenant_id);

-- Uniqueness becomes per-tenant where the value is tenant-owned: two
-- businesses may record the same bank reference, and each may keep a
-- marketer group with the same key.
DROP INDEX IF EXISTS payment_records_external;
CREATE UNIQUE INDEX IF NOT EXISTS payment_records_tenant_external
  ON payment_records(tenant_id, provider, external_reference)
  WHERE external_reference IS NOT NULL;
ALTER TABLE affiliate_groups DROP CONSTRAINT IF EXISTS affiliate_groups_key_key;
CREATE UNIQUE INDEX IF NOT EXISTS affiliate_groups_tenant_key
  ON affiliate_groups(tenant_id, key);

-- ---------- tenant catalogue products in payments and rules ----------
-- Admin payments/rules scope to platform `products`; a tenant scopes to
-- their own catalogue (`orbit_products`) instead. One column each, never
-- both meaningful for the same row.
ALTER TABLE payment_records
  ADD COLUMN IF NOT EXISTS orbit_product_id BIGINT REFERENCES orbit_products(id) ON DELETE SET NULL;
ALTER TABLE commission_rules
  ADD COLUMN IF NOT EXISTS orbit_product_id BIGINT REFERENCES orbit_products(id) ON DELETE SET NULL;
ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS orbit_product_id BIGINT REFERENCES orbit_products(id) ON DELETE SET NULL;

-- ---------- order commissions join the commission ledger ----------
-- A tenant order paid through Tap earns its commission in the same
-- commission_records/ledger workflow as a confirmed manual payment. Such
-- a commission has no payment_records row (the money is an orbit order)
-- and no platform referral; it links to the tenant referral instead.
ALTER TABLE commission_records ALTER COLUMN referral_id DROP NOT NULL;
ALTER TABLE commission_records ALTER COLUMN payment_id DROP NOT NULL;
ALTER TABLE commission_records
  ADD COLUMN IF NOT EXISTS tenant_referral_id BIGINT REFERENCES saas_tenant_referrals(id) ON DELETE SET NULL;
-- One order commission per tenant referral; manual/invoice instalment
-- commissions for the same referral are separate rows (one per payment).
CREATE UNIQUE INDEX IF NOT EXISTS commission_records_tenant_referral
  ON commission_records(tenant_referral_id)
  WHERE tenant_referral_id IS NOT NULL AND payment_id IS NULL;
CREATE INDEX IF NOT EXISTS commission_records_tenant_status
  ON commission_records(tenant_id, status, created_at DESC);

-- Backfill: tenant referrals already approved (order paid, commission due)
-- or paid under the old thin payouts page become real commission records
-- with ledger entries, so balances, holds, adjustments, reversals and
-- withdrawals work on them. The frozen snapshot is the program rate that
-- was actually applied to the order; no amount is invented. Paid rows keep
-- payout_id NULL: the old page recorded no bank reference or date, and
-- none is fabricated here.
DO $$
DECLARE
  r RECORD;
  cid BIGINT;
  snap JSONB;
BEGIN
  FOR r IN
    SELECT tr.* FROM saas_tenant_referrals tr
     WHERE tr.status IN ('approved','paid') AND tr.commission_amount > 0
       AND NOT EXISTS (SELECT 1 FROM commission_records c
                        WHERE c.tenant_referral_id = tr.id)
     ORDER BY tr.id
  LOOP
    snap := jsonb_build_object(
      'id', NULL, 'name', 'قاعدة برنامج التسويق بالعمولة', 'kind', 'percentage',
      'rate', r.commission_rate, 'fixed_amount', NULL, 'currency', 'SAR',
      'applies_to', 'all_payments', 'min_payment', '0.00', 'holding_days', 0,
      'approval', 'manual', 'scope', jsonb_build_object(
        'profile_id', NULL, 'group_id', NULL, 'product_id', NULL, 'orbit_product_id', NULL,
        'page_id', NULL, 'site_offer_id', NULL, 'campaign_id', NULL),
      'effective_from', r.created_at::date, 'effective_until', NULL,
      'source', 'tenant_program_rate');
    INSERT INTO commission_records(tenant_id, ref, profile_id, referral_id,
        tenant_referral_id, payment_id, rule_id, rule_snapshot, base_amount,
        amount, currency, status, status_reason, hold_until, approved_by,
        approved_at, created_at, updated_at)
      VALUES (r.tenant_id, 'COM-T' || lpad(r.id::text, 6, '0'), r.profile_id,
        NULL, r.id, NULL, NULL, snap, r.order_total, r.commission_amount,
        'SAR', CASE WHEN r.status = 'paid' THEN 'paid' ELSE 'payable' END,
        'migrated from tenant referral commission (090)', NULL,
        'system:migration-090', r.updated_at, r.created_at, r.updated_at)
      RETURNING id INTO cid;
    INSERT INTO commission_ledger(tenant_id, profile_id, commission_id,
        entry_type, pending_delta, approved_delta, payable_delta, paid_delta,
        reversed_delta, currency, reason, actor_label, at)
      VALUES (r.tenant_id, r.profile_id, cid, 'earned', r.commission_amount,
        0, 0, 0, 0, 'SAR', 'tenant order paid (migrated 090)',
        'system:migration-090', r.created_at);
    INSERT INTO commission_ledger(tenant_id, profile_id, commission_id,
        entry_type, pending_delta, approved_delta, payable_delta, paid_delta,
        reversed_delta, currency, reason, actor_label, at)
      VALUES (r.tenant_id, r.profile_id, cid, 'approved', -r.commission_amount,
        r.commission_amount, 0, 0, 0, 'SAR', 'approved (migrated 090)',
        'system:migration-090', r.updated_at);
    INSERT INTO commission_ledger(tenant_id, profile_id, commission_id,
        entry_type, pending_delta, approved_delta, payable_delta, paid_delta,
        reversed_delta, currency, reason, actor_label, at)
      VALUES (r.tenant_id, r.profile_id, cid, 'payable', 0,
        -r.commission_amount, r.commission_amount, 0, 0, 'SAR',
        'payable (migrated 090)', 'system:migration-090', r.updated_at);
    IF r.status = 'paid' THEN
      INSERT INTO commission_ledger(tenant_id, profile_id, commission_id,
          entry_type, pending_delta, approved_delta, payable_delta, paid_delta,
          reversed_delta, currency, reason, actor_label, at)
        VALUES (r.tenant_id, r.profile_id, cid, 'paid', 0, 0,
          -r.commission_amount, r.commission_amount, 0, 'SAR',
          'paid under the previous payouts page; no bank reference was recorded (migrated 090)',
          'system:migration-090', r.updated_at);
    END IF;
  END LOOP;
END $$;
