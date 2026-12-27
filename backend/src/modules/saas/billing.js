'use strict';
/* NX Orbit SaaS subscription billing.
 *
 * A tenant subscribes to a saas_plan; the platform issues an invoice
 * (plan price + 15% VAT, shown as its own line) and collects it through
 * Tap using the PLATFORM Tap keys (dashboard → Settings → Payments).
 * Money honesty mirrors the storefront: a charge row is an attempt, never
 * proof. Only a signature-verified webhook whose re-read charge is a live
 * CAPTURED for the exact invoice total marks the invoice paid and moves
 * the subscription. Test-mode captures are recorded and confirm nothing.
 * With no platform keys the invoice is still issued and the panel says
 * payment is not enabled yet — nothing pretends to be paid.
 *
 * Lifecycle: trial (14d) -> invoice -> active for one month -> renewal
 * invoice at period end -> past_due with a 7-day grace -> suspended.
 * Upgrades are prorated over the remaining period and apply on payment;
 * downgrades are scheduled for the next period (pending_plan_id).
 * Auto-renew: the existing Tap module does not save cards, so renewal is
 * an invoice + hosted pay link (emailed when mail is configured); the
 * tenant's auto_renew flag controls whether that invoice is issued
 * automatically at period end or only when they ask. No silent charging.
 *
 * Tenant store money is separate: each tenant may save their OWN Tap keys
 * (sealed at rest, below); their storefront checkout uses those keys so
 * revenue lands in their Tap account, never the platform's. */
const crypto = require('crypto');
const { query, tx } = require('../../db/pool');
const S = require('./service');
const { seal, open, describe } = require('../../core/secrets');

const VAT_RATE = 15;
const GRACE_DAYS = 7;
const siteUrl = () => (process.env.SITE_URL || process.env.PUBLIC_ORIGIN || 'https://orbit.nx.sa').replace(/\/$/, '');
const addMonths = (d, n) => { const x = new Date(d); x.setMonth(x.getMonth() + n); return x; };
const totalsFor = (price) => {
  const subtotal = S.money(price);
  const vat = S.money(subtotal * VAT_RATE / 100);
  return { subtotal, vat_amount: vat, total: S.money(subtotal + vat) };
};

// ---------- Tap state: platform (billing) and per-tenant (store) ----------
async function platformTap() {
  const TAP = require('../finance/tap');
  const s = await TAP.raw().catch(() => ({}));
  const mode = s.mode === 'live' ? 'live' : 'test';
  const secret = TAP.secretOf(s, mode);
  return { TAP, mode, enabled: !!s.enabled, secret, ready: !!(s.enabled && secret) };
}
const TAP_KEY_RE = {
  test: { public_key: /^pk_test_[A-Za-z0-9]{8,120}$/, secret_key: /^sk_test_[A-Za-z0-9]{8,120}$/ },
  live: { public_key: /^pk_live_[A-Za-z0-9]{8,120}$/, secret_key: /^sk_live_[A-Za-z0-9]{8,120}$/ },
};
function presentTenantTap(t) {
  if (!t) return null;
  const side = (m) => ({ public_key: t[`tap_${m}_public_key`] || '',
    secret_key: describe(t[`tap_${m}_secret_sealed`]) });
  const ready = (m) => !!(t[`tap_${m}_public_key`] && open(t[`tap_${m}_secret_sealed`]));
  return { enabled: !!t.tap_enabled, mode: t.tap_mode === 'live' ? 'live' : 'test',
    test: side('test'), live: side('live'), ready: { test: ready('test'), live: ready('live') },
    webhook_url: `${siteUrl()}/api/orbit/payments/webhooks/tap` };
}
/** The Tap credentials a tenant's storefront checkout must use. Platform
 *  tenant -> platform settings; any other tenant -> only their own keys. */
async function storeTapFor(tenantRow) {
  const TAP = require('../finance/tap');
  if (!tenantRow || S.isPlatform(tenantRow)) {
    const p = await platformTap();
    return { TAP, mode: p.mode, enabled: p.enabled, secret: p.secret, source: 'platform' };
  }
  const mode = tenantRow.tap_mode === 'live' ? 'live' : 'test';
  const secret = open(tenantRow[`tap_${mode}_secret_sealed`]);
  return { TAP, mode, enabled: !!tenantRow.tap_enabled, secret, source: 'tenant' };
}
async function saveTenantTap(tenant, input = {}) {
  const cur = (await query('SELECT * FROM saas_tenants WHERE id=$1', [tenant.id])).rows[0];
  if (!cur) S.fail(404, 'tenant not found', 'not_found');
  const next = { tap_enabled: input.enabled === undefined ? !!cur.tap_enabled : !!input.enabled,
    tap_mode: input.mode === undefined ? cur.tap_mode : input.mode,
    tap_test_public_key: cur.tap_test_public_key, tap_test_secret_sealed: cur.tap_test_secret_sealed,
    tap_live_public_key: cur.tap_live_public_key, tap_live_secret_sealed: cur.tap_live_secret_sealed };
  if (!['test', 'live'].includes(next.tap_mode)) S.fail(400, 'mode must be test or live');
  for (const m of ['test', 'live']) {
    const v = input[m] || {};
    if (v.public_key !== undefined) {
      const k = String(v.public_key || '').trim();
      if (k && !TAP_KEY_RE[m].public_key.test(k)) S.fail(400, `${m} public key must start with pk_${m}_`);
      next[`tap_${m}_public_key`] = k || null;
    }
    if (v.secret_key !== undefined && v.secret_key !== '') {
      const k = String(v.secret_key).trim();
      if (!TAP_KEY_RE[m].secret_key.test(k)) S.fail(400, `${m} secret key must start with sk_${m}_`);
      next[`tap_${m}_secret_sealed`] = seal(k);
    }
    if (v.clear_secret) next[`tap_${m}_secret_sealed`] = null;
  }
  if (next.tap_enabled) {
    const m = next.tap_mode;
    if (!next[`tap_${m}_public_key`] || !open(next[`tap_${m}_secret_sealed`])) {
      S.fail(400, `add the ${m} keys before enabling payments in ${m} mode`);
    }
  }
  const row = (await query(
    `UPDATE saas_tenants SET tap_enabled=$2, tap_mode=$3, tap_test_public_key=$4,
       tap_test_secret_sealed=$5, tap_live_public_key=$6, tap_live_secret_sealed=$7,
       updated_at=now() WHERE id=$1 RETURNING *`,
    [tenant.id, next.tap_enabled, next.tap_mode, next.tap_test_public_key,
     next.tap_test_secret_sealed, next.tap_live_public_key, next.tap_live_secret_sealed])).rows[0];
  await S.auditSaas({ query }, `tenant:${tenant.slug}`, tenant.id, 'tenant.tap_settings',
    { enabled: next.tap_enabled, mode: next.tap_mode });
  return presentTenantTap(row);
}

// ---------- invoices ----------
const presentInvoice = (i) => i ? { id: Number(i.id), ref: i.ref,
  tenant_id: Number(i.tenant_id), plan_id: i.plan_id ? Number(i.plan_id) : null,
  plan_slug: i.plan_slug || null, plan_name_ar: i.plan_name_ar || null,
  tenant_slug: i.tenant_slug || null, tenant_name: i.tenant_name || null,
  kind: i.kind, status: i.status, subtotal: Number(i.subtotal),
  vat_amount: Number(i.vat_amount), total: Number(i.total), currency: i.currency,
  period_start: i.period_start, period_end: i.period_end, due_at: i.due_at,
  paid_at: i.paid_at, paid_via: i.paid_via, note: i.note,
  created_at: i.created_at, updated_at: i.updated_at } : null;
const invoiceSelect = `SELECT i.*, p.slug AS plan_slug, p.name_ar AS plan_name_ar,
    t.slug AS tenant_slug, t.name AS tenant_name
  FROM saas_billing_invoices i
  LEFT JOIN saas_plans p ON p.id=i.plan_id
  JOIN saas_tenants t ON t.id=i.tenant_id`;

async function createInvoice(db, tenant, plan, { kind, amount, periodStart, periodEnd, note, createdBy }) {
  const t = totalsFor(amount);
  const ref = 'ORB-SUB-' + crypto.randomBytes(3).toString('hex').toUpperCase();
  const row = (await db.query(
    `INSERT INTO saas_billing_invoices(ref, tenant_id, plan_id, kind, status, subtotal,
       vat_amount, total, currency, period_start, period_end, due_at, note, created_by)
     VALUES ($1,$2,$3,$4,'issued',$5,$6,$7,'SAR',$8,$9, now() + make_interval(days => $10),$11,$12)
     RETURNING *`,
    [ref, tenant.id, plan ? plan.id : null, kind, t.subtotal, t.vat_amount, t.total,
     periodStart, periodEnd, GRACE_DAYS, note || null, createdBy || null])).rows[0];
  return row;
}
/** A paid invoice moves the subscription. Shared by Tap webhook, manual
 *  super-admin marking and free plans — one place, one behaviour. */
async function applyPaidInvoice(db, invoice, via) {
  const inv = (await db.query(
    `UPDATE saas_billing_invoices SET status='paid', paid_at=COALESCE(paid_at, now()),
       paid_via=$2, updated_at=now() WHERE id=$1 RETURNING *`, [invoice.id, via])).rows[0];
  const tenant = (await db.query('SELECT * FROM saas_tenants WHERE id=$1 FOR UPDATE',
    [inv.tenant_id])).rows[0];
  const keepStart = inv.kind === 'upgrade' && tenant.current_period_start;
  await db.query(
    `UPDATE saas_tenants SET plan_id=COALESCE($2, plan_id), status='active',
       trial_ends_at=NULL, grace_ends_at=NULL,
       current_period_start=CASE WHEN $5 THEN current_period_start ELSE $3 END,
       current_period_end=$4,
       pending_plan_id=CASE WHEN pending_plan_id=$2 THEN NULL ELSE pending_plan_id END,
       updated_at=now() WHERE id=$1`,
    [tenant.id, inv.plan_id, inv.period_start, inv.period_end, !!keepStart]);
  await S.auditSaas(db, via === 'tap' ? 'webhook:tap' : via, tenant.id, 'billing.invoice_paid',
    { ref: inv.ref, kind: inv.kind, total: Number(inv.total), via });
  return inv;
}
async function createCharge(invoice, tenant, createdBy) {
  const { TAP, mode, ready, secret } = await platformTap();
  if (!ready) {
    S.fail(503, 'platform Tap payments are not enabled yet; the invoice is issued and can be paid once Tap keys are configured',
      'payment_not_configured');
  }
  const email = tenant.owner_email;
  if (!email) S.fail(400, 'the tenant owner email is required for a Tap payment link');
  const [first, ...rest] = String(tenant.name || 'Tenant').trim().split(/\s+/);
  const body = { amount: Number(invoice.total), currency: invoice.currency, threeDSecure: true,
    save_card: false,
    description: `NX Orbit subscription ${invoice.ref}`.slice(0, 200),
    customer: { first_name: first.slice(0, 60), last_name: rest.join(' ').slice(0, 60) || undefined, email },
    source: { id: 'src_all' },
    reference: { transaction: invoice.ref, order: invoice.ref },
    metadata: { saas_invoice_ref: invoice.ref, tenant_slug: tenant.slug, hub: 'nx-orbit' },
    redirect: { url: `${siteUrl()}/app/#/billing` },
    post: { url: `${siteUrl()}/api/saas/billing/webhooks/tap` } };
  const ch = await TAP.tapFetch(secret, 'POST', '/charges', body);
  if (!ch.id || !ch.transaction || !ch.transaction.url) {
    S.fail(502, 'Tap did not return a payment link', 'gateway_error');
  }
  const pay = (await query(
    `INSERT INTO saas_billing_payments(invoice_id, tenant_id, provider, mode, charge_id,
       status, amount, currency, payment_url, last_payload, created_by)
     VALUES ($1,$2,'tap',$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [invoice.id, tenant.id, mode, ch.id, ch.status || 'INITIATED', String(invoice.total),
     invoice.currency, ch.transaction.url, ch, createdBy || null])).rows[0];
  return { payment_url: pay.payment_url, charge_id: pay.charge_id, mode };
}
/** Apply the gateway's re-read charge to a billing payment attempt. */
async function applyCharge(payRow, ch) {
  const status = String(ch.status || '').toUpperCase();
  await query('UPDATE saas_billing_payments SET status=$2, last_payload=$3, updated_at=now() WHERE id=$1',
    [payRow.id, status, ch]);
  const invoice = (await query('SELECT * FROM saas_billing_invoices WHERE id=$1',
    [payRow.invoice_id])).rows[0];
  if (!invoice) return 'no_invoice';
  if (status === 'CAPTURED') {
    if (payRow.mode !== 'live') return 'test_captured'; // recorded, confirms nothing
    if (invoice.status === 'paid') return 'already_paid';
    const { fmtAmount } = require('../finance/tap');
    if (fmtAmount(ch.amount, ch.currency) !== fmtAmount(invoice.total, invoice.currency)
        || String(ch.currency).toUpperCase() !== invoice.currency) return 'amount_mismatch';
    await tx((db) => applyPaidInvoice(db, invoice, 'tap'));
    return 'paid';
  }
  if (['FAILED', 'DECLINED', 'CANCELLED', 'ABANDONED', 'VOID', 'TIMEDOUT', 'RESTRICTED',
       'UNKNOWN', 'REVERSED'].includes(status)) return 'failed';
  return 'status_' + status.toLowerCase();
}

// ---------- subscribe / upgrade / downgrade / renew ----------
async function planBySlugOrId(ref) {
  const plan = ref && (await query(
    `SELECT * FROM saas_plans WHERE status='active' AND (slug=$1 OR id::text=$1) LIMIT 1`,
    [String(ref)])).rows[0];
  if (!plan) S.fail(400, 'plan_slug of an active plan is required', 'plan_not_found');
  return plan;
}
async function subscribe(tenant, user, planRef) {
  if (S.isPlatform(tenant)) S.fail(409, 'the platform tenant has no subscription', 'platform_tenant');
  const plan = await planBySlugOrId(planRef);
  const fresh = await S.tenantById(tenant.id);
  const current = fresh.plan_id
    ? (await query('SELECT * FROM saas_plans WHERE id=$1', [fresh.plan_id])).rows[0] : null;
  const now = new Date();
  const inTrial = fresh.status === 'trial' && fresh.trial_ends_at && new Date(fresh.trial_ends_at) > now;
  const periodLive = fresh.current_period_end && new Date(fresh.current_period_end) > now
    && ['active', 'past_due'].includes(fresh.status);

  // Downgrade while a paid period runs: schedule it, no invoice, no refund
  // arithmetic invented — the note says exactly what happens.
  if (periodLive && current && Number(plan.price_monthly) < Number(current.price_monthly)) {
    await tx(async (db) => {
      await db.query('UPDATE saas_tenants SET pending_plan_id=$2, updated_at=now() WHERE id=$1',
        [fresh.id, plan.id]);
      await S.auditSaas(db, `tenant:${user.email}`, fresh.id, 'billing.downgrade_scheduled',
        { from: current.slug, to: plan.slug, effective: fresh.current_period_end });
    });
    return { ok: true, scheduled: true, plan: S.presentPlan(plan),
      note_ar: `سيبدأ التخفيض إلى «${plan.name_ar}» من نهاية فترتك الحالية (${new Date(fresh.current_period_end).toISOString().slice(0, 10)})، وتبقى مزايا باقتك الحالية حتى ذلك التاريخ. لا يُسترد فرق الفترة الحالية.`,
      note: 'Downgrade scheduled for the end of the current period; no refund for the current period.' };
  }
  if (periodLive && current && plan.id === current.id && fresh.status === 'active') {
    S.fail(409, 'this plan is already active for the current period', 'already_subscribed');
  }

  let kind; let amount; let periodStart; let periodEnd; let note;
  if (inTrial) {
    kind = 'subscription'; amount = Number(plan.price_monthly);
    periodStart = new Date(fresh.trial_ends_at); periodEnd = addMonths(periodStart, 1);
    note = 'Trial conversion: the paid month starts when the trial ends.';
  } else if (periodLive && current && Number(plan.price_monthly) > Number(current.price_monthly)) {
    const daysLeft = Math.max(1, Math.ceil((new Date(fresh.current_period_end) - now) / 864e5));
    kind = 'upgrade';
    amount = S.money((Number(plan.price_monthly) - Number(current.price_monthly)) * daysLeft / 30);
    periodStart = now; periodEnd = new Date(fresh.current_period_end);
    note = `Prorated upgrade: difference for ${daysLeft} remaining day(s) of the current period.`;
  } else {
    kind = fresh.current_period_end ? 'renewal' : 'subscription';
    amount = Number(plan.price_monthly);
    periodStart = now; periodEnd = addMonths(now, 1);
    note = null;
  }

  const invoice = await tx(async (db) => {
    // Choosing a plan during the trial applies its entitlements immediately.
    if (inTrial && fresh.plan_id !== plan.id) {
      await db.query('UPDATE saas_tenants SET plan_id=$2, updated_at=now() WHERE id=$1',
        [fresh.id, plan.id]);
    }
    const inv = await createInvoice(db, fresh, plan,
      { kind, amount, periodStart, periodEnd, note, createdBy: `tenant:${user.email}` });
    await S.auditSaas(db, `tenant:${user.email}`, fresh.id, 'billing.invoice_issued',
      { ref: inv.ref, kind, plan: plan.slug, total: Number(inv.total) });
    return inv;
  });

  if (Number(invoice.total) <= 0) {
    const paid = await tx((db) => applyPaidInvoice(db, invoice, 'free'));
    return { ok: true, invoice: presentInvoice(paid), plan: S.presentPlan(plan),
      payment_status: 'paid', note_ar: 'باقة مجانية: فُعّلت فورًا دون دفع.' };
  }
  let paymentUrl = null; let paymentError = null; let mode = null;
  try {
    const c = await createCharge(invoice, fresh, `tenant:${user.email}`);
    paymentUrl = c.payment_url; mode = c.mode;
  } catch (e) {
    paymentError = e.code === 'payment_not_configured' ? 'payment_not_configured' : 'payment_unavailable';
  }
  return { ok: true, invoice: presentInvoice(invoice), plan: S.presentPlan(plan),
    payment_status: 'awaiting_payment', payment_url: paymentUrl,
    payment_error: paymentError, payment_mode: mode,
    note_ar: paymentError === 'payment_not_configured'
      ? 'أُصدرت فاتورة الاشتراك، لكن الدفع الإلكتروني غير مفعّل بعد من إدارة المنصة. ستبقى الفاتورة بانتظار الدفع ولن يُخصم منك شيء.'
      : 'أُصدرت فاتورة الاشتراك. أكمل الدفع من رابط Tap الآمن لتفعيل الباقة.' };
}
async function payInvoice(tenant, user, invoiceId) {
  const invoice = (await query(
    'SELECT * FROM saas_billing_invoices WHERE tenant_id=$1 AND id=$2',
    [tenant.id, Number(invoiceId) || 0])).rows[0];
  if (!invoice) S.fail(404, 'invoice not found', 'not_found');
  if (invoice.status === 'paid') return { ok: true, already_paid: true, invoice: presentInvoice(invoice) };
  if (invoice.status === 'void') S.fail(409, 'this invoice is void', 'invoice_void');
  const fresh = await S.tenantById(tenant.id);
  const c = await createCharge(invoice, fresh, `tenant:${user.email}`);
  return { ok: true, invoice: presentInvoice(invoice), ...c };
}

// ---------- lifecycle cycle: trial end, renewal, grace, suspension ----------
async function openInvoiceFor(db, tenantId) {
  return (await db.query(
    `SELECT * FROM saas_billing_invoices WHERE tenant_id=$1
       AND status IN ('issued','past_due') ORDER BY id DESC LIMIT 1`, [tenantId])).rows[0] || null;
}
async function issueRenewal(db, tenant, plan, periodStart, kind) {
  const existing = await openInvoiceFor(db, tenant.id);
  if (existing) return existing;
  const inv = await createInvoice(db, tenant, plan, { kind,
    amount: Number(plan.price_monthly), periodStart, periodEnd: addMonths(periodStart, 1),
    note: 'Automatic renewal invoice. Pay from the panel billing page; no card is charged automatically.',
    createdBy: 'system:billing-cycle' });
  await S.auditSaas(db, 'system:billing-cycle', tenant.id, 'billing.invoice_issued',
    { ref: inv.ref, kind, plan: plan.slug, total: Number(inv.total), automatic: true });
  return inv;
}
async function mailRenewal(tenant, invoice) {
  if (!tenant.owner_email || !invoice) return;
  try {
    const mailer = require('../../services/mailer');
    if (!mailer.status().configured) return;
    await mailer.send({ to: tenant.owner_email,
      subject: `فاتورة تجديد اشتراك NX Orbit ${invoice.ref}`,
      text: `أُصدرت فاتورة تجديد اشتراك منشأتك «${tenant.name}» بمبلغ ${Number(invoice.total)} ر.س شامل الضريبة. ادفعها من لوحة المشترك ← الفوترة والاشتراك قبل انتهاء فترة السماح حتى لا تتوقف منشأتك: ${siteUrl()}/app/#/billing` });
  } catch (_) { /* mail is best-effort; the invoice is in the panel either way */ }
}
/** Advance one tenant's lifecycle to `now`. Idempotent; safe to call on
 *  every billing read and from the super-admin cycle endpoint. */
async function cycleTenant(tenantId, now = new Date()) {
  return tx(async (db) => {
    const t = (await db.query('SELECT * FROM saas_tenants WHERE id=$1 FOR UPDATE',
      [tenantId])).rows[0];
    if (!t || S.isPlatform(t)) return { tenant_id: Number(tenantId), action: 'none' };
    const plan = t.plan_id
      ? (await db.query('SELECT * FROM saas_plans WHERE id=$1', [t.plan_id])).rows[0] : null;
    const graceEnd = (from) => new Date(new Date(from).getTime() + GRACE_DAYS * 864e5);

    if (t.status === 'trial' && t.trial_ends_at && new Date(t.trial_ends_at) <= now) {
      if (!plan || Number(plan.price_monthly) <= 0) {
        await db.query(`UPDATE saas_tenants SET status='active', trial_ends_at=NULL,
          current_period_start=$2, current_period_end=$3, updated_at=now() WHERE id=$1`,
        [t.id, now, addMonths(now, 1)]);
        return { tenant_id: Number(t.id), action: 'trial_to_free_active' };
      }
      const inv = await issueRenewal(db, t, plan, new Date(t.trial_ends_at), 'subscription');
      await db.query(`UPDATE saas_tenants SET status='past_due', grace_ends_at=$2,
        updated_at=now() WHERE id=$1`, [t.id, graceEnd(t.trial_ends_at)]);
      await S.auditSaas(db, 'system:billing-cycle', t.id, 'billing.trial_ended',
        { invoice: inv.ref, grace_ends_at: graceEnd(t.trial_ends_at) });
      setImmediate(() => mailRenewal(t, inv));
      return { tenant_id: Number(t.id), action: 'trial_ended_past_due', invoice: inv.ref };
    }
    if (t.status === 'active' && t.current_period_end && new Date(t.current_period_end) <= now) {
      let effectivePlan = plan;
      if (t.pending_plan_id) {
        effectivePlan = (await db.query('SELECT * FROM saas_plans WHERE id=$1',
          [t.pending_plan_id])).rows[0] || plan;
        await db.query('UPDATE saas_tenants SET plan_id=$2, pending_plan_id=NULL WHERE id=$1',
          [t.id, effectivePlan.id]);
        await S.auditSaas(db, 'system:billing-cycle', t.id, 'billing.downgrade_applied',
          { plan: effectivePlan.slug });
      }
      if (!effectivePlan || Number(effectivePlan.price_monthly) <= 0) {
        await db.query(`UPDATE saas_tenants SET current_period_start=$2, current_period_end=$3,
          updated_at=now() WHERE id=$1`, [t.id, t.current_period_end, addMonths(t.current_period_end, 1)]);
        return { tenant_id: Number(t.id), action: 'free_period_rolled' };
      }
      const inv = t.auto_renew
        ? await issueRenewal(db, t, effectivePlan, new Date(t.current_period_end), 'renewal')
        : null;
      await db.query(`UPDATE saas_tenants SET status='past_due', grace_ends_at=$2,
        updated_at=now() WHERE id=$1`, [t.id, graceEnd(t.current_period_end)]);
      await S.auditSaas(db, 'system:billing-cycle', t.id, 'billing.period_ended',
        { invoice: inv ? inv.ref : null, auto_renew: !!t.auto_renew });
      if (inv) setImmediate(() => mailRenewal(t, inv));
      return { tenant_id: Number(t.id), action: 'period_ended_past_due', invoice: inv && inv.ref };
    }
    if (t.status === 'past_due' && t.grace_ends_at && new Date(t.grace_ends_at) <= now) {
      await db.query(`UPDATE saas_tenants SET status='suspended', updated_at=now() WHERE id=$1`,
        [t.id]);
      await db.query(`UPDATE saas_billing_invoices SET status='past_due', updated_at=now()
        WHERE tenant_id=$1 AND status='issued'`, [t.id]);
      await S.auditSaas(db, 'system:billing-cycle', t.id, 'billing.suspended_nonpayment', {});
      return { tenant_id: Number(t.id), action: 'suspended_nonpayment' };
    }
    return { tenant_id: Number(t.id), action: 'none' };
  });
}
async function runBillingCycle(now = new Date()) {
  const rows = (await query(
    `SELECT id FROM saas_tenants WHERE slug <> 'orbit' AND status IN ('trial','active','past_due')
       AND (trial_ends_at <= $1 OR current_period_end <= $1 OR grace_ends_at <= $1)`,
    [now])).rows;
  const results = [];
  for (const r of rows) results.push(await cycleTenant(r.id, now));
  return { ok: true, checked: rows.length, results };
}

// ---------- views ----------
async function billingOverview(tenant) {
  await cycleTenant(tenant.id).catch(() => null);
  const fresh = await S.tenantById(tenant.id);
  const ent = await S.entitlementsFor(fresh);
  const invoices = (await query(
    `${invoiceSelect} WHERE i.tenant_id=$1 ORDER BY i.created_at DESC LIMIT 50`,
    [tenant.id])).rows;
  const payments = (await query(
    `SELECT p.*, i.ref AS invoice_ref FROM saas_billing_payments p
       JOIN saas_billing_invoices i ON i.id=p.invoice_id
      WHERE p.tenant_id=$1 ORDER BY p.created_at DESC LIMIT 50`, [tenant.id])).rows;
  const tap = await platformTap();
  const plans = (await query(
    "SELECT * FROM saas_plans WHERE status='active' ORDER BY sort, id")).rows;
  const pendingPlan = fresh.pending_plan_id
    ? plans.find(p => Number(p.id) === Number(fresh.pending_plan_id)) : null;
  return { ok: true, tenant: S.presentTenant(fresh), plan: ent.plan,
    subscription: { status: fresh.status, trial_ends_at: fresh.trial_ends_at,
      current_period_start: fresh.current_period_start,
      current_period_end: fresh.current_period_end, grace_ends_at: fresh.grace_ends_at,
      auto_renew: fresh.auto_renew !== false,
      pending_plan_id: fresh.pending_plan_id ? Number(fresh.pending_plan_id) : null,
      pending_plan_name: pendingPlan ? pendingPlan.name_ar : null },
    payment_enabled: tap.ready, payment_mode: tap.mode,
    auto_charge_supported: false,
    auto_charge_note_ar: 'لا تُحفظ بطاقتك ولا يُخصم منها تلقائيًا؛ عند التجديد تصلك فاتورة ورابط دفع آمن تدفعه بنفسك.',
    invoices: invoices.map(presentInvoice),
    payments: payments.map(p => ({ id: Number(p.id), invoice_ref: p.invoice_ref,
      provider: p.provider, mode: p.mode, charge_id: p.charge_id, status: p.status,
      amount: Number(p.amount), currency: p.currency, created_at: p.created_at })),
    plans: plans.map(S.presentPlan) };
}
async function superAdminBilling() {
  const tenants = (await query(
    `SELECT t.*, p.slug AS plan_slug, p.name_ar AS plan_name_ar, p.price_monthly,
       (SELECT count(*)::int FROM saas_billing_invoices i
         WHERE i.tenant_id=t.id AND i.status IN ('issued','past_due')) AS open_invoices,
       (SELECT coalesce(sum(i.total),0)::float FROM saas_billing_invoices i
         WHERE i.tenant_id=t.id AND i.status='paid') AS paid_total
     FROM saas_tenants t LEFT JOIN saas_plans p ON p.id=t.plan_id
     WHERE t.slug <> 'orbit' ORDER BY t.id`)).rows;
  const invoices = (await query(
    `${invoiceSelect} ORDER BY i.created_at DESC LIMIT 100`)).rows;
  const totals = (await query(`SELECT
    (SELECT coalesce(sum(total),0)::float FROM saas_billing_invoices WHERE status='paid') AS collected,
    (SELECT coalesce(sum(total),0)::float FROM saas_billing_invoices WHERE status IN ('issued','past_due')) AS outstanding,
    (SELECT count(*)::int FROM saas_tenants WHERE status='past_due') AS past_due_tenants,
    (SELECT count(*)::int FROM saas_tenants WHERE status='suspended') AS suspended_tenants,
    (SELECT count(*)::int FROM saas_tenants WHERE status='trial') AS trial_tenants`)).rows[0];
  const tap = await platformTap();
  return { ok: true, totals, payment_enabled: tap.ready, payment_mode: tap.mode,
    tenants: tenants.map(t => ({ ...S.presentTenant(t), plan_slug: t.plan_slug,
      plan_name_ar: t.plan_name_ar,
      price_monthly: t.price_monthly == null ? null : Number(t.price_monthly),
      open_invoices: t.open_invoices, paid_total: t.paid_total })),
    invoices: invoices.map(presentInvoice) };
}
async function markInvoicePaid(invoiceId, actorLabel) {
  const invoice = (await query('SELECT * FROM saas_billing_invoices WHERE id=$1',
    [Number(invoiceId) || 0])).rows[0];
  if (!invoice) S.fail(404, 'invoice not found', 'not_found');
  if (invoice.status === 'paid') return { ok: true, already_paid: true, invoice: presentInvoice(invoice) };
  if (invoice.status === 'void') S.fail(409, 'this invoice is void', 'invoice_void');
  const paid = await tx(async (db) => {
    const inv = await applyPaidInvoice(db, invoice, 'manual');
    await S.auditSaas(db, actorLabel, invoice.tenant_id, 'billing.invoice_marked_paid',
      { ref: invoice.ref });
    return inv;
  });
  return { ok: true, invoice: presentInvoice(paid) };
}
async function voidInvoice(invoiceId, actorLabel) {
  const invoice = (await query('SELECT * FROM saas_billing_invoices WHERE id=$1',
    [Number(invoiceId) || 0])).rows[0];
  if (!invoice) S.fail(404, 'invoice not found', 'not_found');
  if (invoice.status === 'paid') S.fail(409, 'a paid invoice cannot be voided', 'invoice_paid');
  const row = (await query(
    `UPDATE saas_billing_invoices SET status='void', updated_at=now() WHERE id=$1 RETURNING *`,
    [invoice.id])).rows[0];
  await S.auditSaas({ query }, actorLabel, invoice.tenant_id, 'billing.invoice_voided',
    { ref: invoice.ref });
  return { ok: true, invoice: presentInvoice(row) };
}

module.exports = { VAT_RATE, GRACE_DAYS, totalsFor, platformTap, presentTenantTap,
  storeTapFor, saveTenantTap, presentInvoice, subscribe, payInvoice, createCharge,
  applyCharge, cycleTenant, runBillingCycle, billingOverview, superAdminBilling,
  markInvoicePaid, voidInvoice };
