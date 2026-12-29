'use strict';
/* Finance panel parity (2026-12-29): the tenant finance pages — summary,
 * invoices & accounting entries, payments, commissions, payouts &
 * withdrawals, and commission rules in settings — are the super-admin
 * ones (modules/finance/service + admin viewInvoices / viewInvoice /
 * viewPayments / viewPayment / viewCommissions / viewCommission /
 * viewPayouts / viewRules / settingsPayments), tenant-scoped under
 * /api/app/finance*. Same shapes, same workflow: a manual payment starts
 * pending and earns nothing until finance confirms it collected; a
 * commission exists only on a confirmed collected payment, frozen rule
 * snapshot and append-only ledger included; hold/release, adjust and
 * reverse carry a reason; a withdrawal reserves payable commissions,
 * is approved, then the tenant transfers from their own bank and records
 * the bank reference and date here — the panel never claims it moved
 * money. Tap links issue from the tenant's own keys; unconfigured Tap
 * answers 409 tap_not_configured and the UI disables the button with
 * the reason. Nothing invents a number and no button is dead.
 *
 * Isolation: the synthetic actor carries tenant_id, so every finance
 * service query is tenant-scoped (migration 090) and a foreign id
 * answers 404 on every endpoint. Platform admin likewise reads platform
 * money only. Locked modules stay visible in the UI and answer
 * 403 upgrade_required here. Writes are owner/admin (manager); staff
 * read, like the admin finance_viewer role.
 *
 * Store money joins the same lists instead of vanishing: orbit order
 * invoices/payments merge into the admin-shaped lists with kind:'order'
 * and o{id} detail ids (the old split pages collided manual and order
 * ids). Order rows are read-only — no instalment/void/refund actions —
 * and link back to the order; totals include order money. A paid order
 * with a partner code earns its commission in the same ledger workflow
 * (orbit applyCharge -> finance createOrderCommission).
 *
 * Named tenant differences/additions (docs/PANEL-PARITY.md): the finance
 * summary page itself (admin has none; built from the same components),
 * order rows read-only, commission-rule page/site-offer scopes empty
 * (platform pages), product scope = the tenant catalogue, a customer
 * invoice auto-links an opportunity, payout bank details can be recorded
 * for a marketer from the payouts page (admin marketer portal owns them
 * on the platform), and the program-rate fallback for order commissions
 * when no scoped rule exists. */
const { query } = require('../../db/pool');
const S = require('./service');
const FN = require('../finance/service');
const TAP = require('../finance/tap');
const B = require('./billing');

const gateFin = (req) => S.assertModule(req.ent, 'finance');
const gateAff = (req) => S.assertModule(req.ent, 'affiliate');
const isManager = (req) => ['owner', 'admin'].includes(req.tenantUser.role);
const manager = (req) => {
  if (!isManager(req)) S.fail(403, 'this section is for the business owner and admins', 'forbidden_role');
};
const notFound = (what) => S.fail(404, `${what} not found`, 'not_found');
const tidOf = (req) => {
  const n = Number(req.tenant && req.tenant.id);
  if (!Number.isInteger(n) || n <= 0) S.fail(401, 'sign in required', 'unauthorized');
  return n;
};
/* Synthetic finance actor: manager gets the full admin finance
 * permission set, staff the read set. tenantAudit mirrors every action
 * into the tenant's own audit log (core/audit). */
const actorOf = (req) => ({
  type: 'user', id: `tenant-user:${req.tenantUser.id}`,
  tenant_id: tidOf(req), tenantAudit: true, channel: 'tenant-panel',
  label: `tenant:${req.tenantUser.email}`, roles: [],
  permissions: new Set(isManager(req)
    ? ['payments.read', 'payments.record', 'payments.confirm',
       'commissions.read', 'commissions.approve', 'commissions.pay',
       'commissions.manage', 'settings.manage', 'affiliates.read', 'affiliates.manage']
    : ['payments.read', 'commissions.read', 'affiliates.read']),
});
const d10 = (v) => (v instanceof Date ? v.toISOString().slice(0, 10)
  : v ? String(v).slice(0, 10) : null);
const money2 = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);

/* Tap state for the UI: enabled/mode/ready from the tenant's own keys.
 * The platform tenant reads platform settings, like its storefront. */
async function tapState(req) {
  const row = await S.tenantById(tidOf(req));
  const st = await B.storeTapFor(row).catch(() => ({ enabled: false, mode: 'test', secret: null }));
  return { enabled: !!st.enabled, mode: st.mode, ready: !!(st.enabled && st.secret),
    source: st.source || 'tenant' };
}

/* ---- store order money, admin-shaped ---- */
async function orderInvoices(tid) {
  const { rows } = await query(
    `SELECT o.submission_id, s.ref_code, o.invoice_ref, o.subtotal, o.vat_amount,
            o.total, o.currency, o.paid_at, o.invoice_issued_at, o.created_at,
            o.fulfillment_status, s.data->>'name' AS customer_name,
            s.data->>'email' AS customer_email,
            (SELECT ap.display_name FROM saas_tenant_referrals tr
               JOIN affiliate_profiles ap ON ap.id=tr.profile_id
              WHERE tr.submission_id=o.submission_id AND tr.tenant_id=o.tenant_id
              LIMIT 1) AS affiliate_name
       FROM orbit_orders o JOIN form_submissions s ON s.id=o.submission_id
      WHERE o.tenant_id=$1 ORDER BY o.created_at DESC LIMIT 300`, [tid]);
  return rows.map((o) => ({
    id: `o${o.submission_id}`, kind: 'order', submission_id: Number(o.submission_id),
    ref: o.invoice_ref || o.ref_code, number: o.invoice_ref || null,
    order_ref: o.ref_code, customer_id: null,
    customer_name: o.customer_name || '—', customer_email: o.customer_email || null,
    company_name: null, opportunity_id: null, opportunity_title: null,
    lead_id: null, lead_ref: o.ref_code, product_id: null, product_name: null,
    subtotal: money2(o.subtotal), vat_amount: money2(o.vat_amount),
    total: money2(o.total), currency: o.currency,
    collected: o.paid_at ? money2(o.total) : '0.00',
    outstanding: o.paid_at ? '0.00' : money2(o.total),
    issued_at: d10(o.invoice_issued_at || o.created_at), due_at: null,
    status: o.paid_at ? 'paid' : 'issued', notes: null,
    affiliate_name: o.affiliate_name || null,
    payments_count: o.paid_at ? 1 : 0,
    created_by: null, voided_by: null, voided_at: null, void_reason: null,
    created_at: o.created_at, updated_at: o.created_at,
  }));
}
async function orderPayments(tid) {
  const { rows } = await query(
    `SELECT p.id, p.submission_id, p.mode, p.charge_id, p.status, p.amount,
            p.currency, p.payment_url, p.created_at, p.updated_at,
            s.ref_code, s.data->>'name' AS customer_name,
            o.subtotal, o.vat_amount, o.total, o.paid_at, o.invoice_ref,
            (SELECT ap.display_name FROM saas_tenant_referrals tr
               JOIN affiliate_profiles ap ON ap.id=tr.profile_id
              WHERE tr.submission_id=p.submission_id AND tr.tenant_id=o.tenant_id
              LIMIT 1) AS affiliate_name
       FROM orbit_order_payments p
       JOIN orbit_orders o ON o.submission_id=p.submission_id
       JOIN form_submissions s ON s.id=o.submission_id
      WHERE o.tenant_id=$1 ORDER BY p.created_at DESC LIMIT 300`, [tid]);
  return rows.map((p) => {
    const captured = String(p.status).toUpperCase() === 'CAPTURED';
    const failed = ['FAILED', 'DECLINED', 'CANCELLED', 'ABANDONED', 'VOID',
      'TIMEDOUT', 'RESTRICTED', 'UNKNOWN', 'REVERSED'].includes(String(p.status).toUpperCase());
    return {
      id: `o${p.id}`, kind: 'order', submission_id: Number(p.submission_id),
      ref: p.ref_code, customer_id: null, customer_name: p.customer_name || '—',
      company_name: null, opportunity_id: null, opportunity_title: null,
      lead_id: null, referral_id: null, referral_status: null,
      affiliate_id: null, affiliate_name: p.affiliate_name || null,
      product_id: null, orbit_product_id: null, product_name: null,
      invoice_ref: p.invoice_ref || null, invoice_id: null,
      invoice_platform_ref: null, invoice_number: p.invoice_ref || null,
      invoice_status: p.paid_at ? 'paid' : 'issued',
      provider: 'tap', external_reference: p.charge_id,
      amount: money2(p.amount), tax_amount: money2(p.vat_amount),
      eligible_net_amount: money2(p.subtotal),
      refunded_amount: '0.00', net_after_refunds: money2(p.subtotal),
      currency: p.currency, method: 'payment_gateway',
      paid_at: d10(p.paid_at || p.created_at),
      status: captured && p.mode === 'live' && p.paid_at ? 'confirmed'
        : failed ? 'failed' : 'pending',
      gateway_status: p.status, gateway_mode: p.mode,
      verification_status: captured && p.mode === 'live' ? 'verified' : 'unverified',
      recorded_by: null, verified_by: null, verified_at: p.paid_at || null,
      notes: p.mode === 'test' ? 'دفعة تجريبية عبر Tap — لا تؤكد دفعًا' : null,
      created_at: p.created_at, updated_at: p.updated_at,
    };
  });
}
const byDateDesc = (a, b) => String(b.created_at || b.issued_at || '')
  .localeCompare(String(a.created_at || a.issued_at || ''));

function mount(app, A) {
  /* ---------- summary + overview + settings ---------- */
  app.get('/finance', A(async (req) => {
    gateFin(req);
    const a = actorOf(req); const tid = tidOf(req);
    const [overview, invoices, payments, commissions, tap] = await Promise.all([
      FN.financeOverview(a),
      FN.listInvoices(a, {}).then(async (r) => {
        const orders = await orderInvoices(tid);
        return { items: [...r.items.map((i) => ({ ...i, kind: 'manual' })), ...orders]
          .sort(byDateDesc).slice(0, 8), totals: r.totals };
      }),
      FN.listPayments(a, {}).then(async (r) => {
        const orders = await orderPayments(tid);
        return { items: [...r.items.map((i) => ({ ...i, kind: 'manual' })), ...orders]
          .sort(byDateDesc).slice(0, 8), totals: r.totals };
      }),
      req.ent.modules.affiliate && req.ent.modules.affiliate.enabled
        ? FN.listCommissions(a, {}).then((r) => ({ items: r.items.slice(0, 8) }))
        : Promise.resolve({ items: [] }),
      tapState(req),
    ]);
    return { ok: true, overview, invoices, payments, commissions, tap };
  }));
  app.get('/finance/overview', A(async (req) => {
    gateFin(req);
    return { ok: true, ...(await FN.financeOverview(actorOf(req))), tap: await tapState(req) };
  }));
  app.get('/finance/settings', A(async (req) => {
    gateFin(req);
    return { ok: true, ...(await FN.getFinanceSettings(actorOf(req))) };
  }));
  app.put('/finance/settings', A(async (req) => {
    gateFin(req); manager(req);
    return { ok: true, ...(await FN.updateFinanceSettings(actorOf(req), req.body || {})) };
  }));
  app.get('/finance/tap', A(async (req) => {
    gateFin(req); manager(req);
    const row = await S.tenantById(tidOf(req));
    return { ok: true, ...B.presentTenantTap(row) };
  }));
  app.put('/finance/tap', A(async (req) => {
    gateFin(req); manager(req);
    const row = await S.tenantById(tidOf(req));
    if (S.isPlatform(row)) {
      // Platform tenant edits platform Tap settings, same as admin.
      return { ok: true, ...(await TAP.saveConfig(actorOf(req), req.body || {})) };
    }
    return { ok: true, ...(await B.saveTenantTap(row, req.body || {})) };
  }));

  /* ---------- invoices & accounting entries ---------- */
  app.get('/finance/invoices', A(async (req) => {
    gateFin(req);
    const a = actorOf(req); const tid = tidOf(req);
    const r = await FN.listInvoices(a, req.query);
    let orders = await orderInvoices(tid);
    if (req.query.status) orders = orders.filter((o) => o.status === req.query.status);
    if (req.query.q) {
      const q = String(req.query.q).toLowerCase();
      orders = orders.filter((o) => [o.ref, o.number, o.customer_name, o.order_ref]
        .some((v) => v && String(v).toLowerCase().includes(q)));
    }
    const items = [...r.items.map((i) => ({ ...i, kind: 'manual' })), ...orders]
      .sort(byDateDesc);
    // Totals include order money, per currency, like the list does.
    const totals = r.totals.map((t) => ({ ...t }));
    for (const o of await orderInvoices(tid)) {
      let t = totals.find((x) => x.currency === o.currency);
      if (!t) {
        t = { currency: o.currency, n: 0, invoiced: '0.00', invoiced_net: '0.00',
          vat: '0.00', collected: '0.00', outstanding: '0.00' };
        totals.push(t);
      }
      t.n += 1;
      t.invoiced = money2(Number(t.invoiced) + Number(o.total));
      t.invoiced_net = money2(Number(t.invoiced_net) + Number(o.subtotal));
      t.vat = money2(Number(t.vat) + Number(o.vat_amount));
      t.collected = money2(Number(t.collected) + Number(o.collected));
      t.outstanding = money2(Math.max(0, Number(t.invoiced) - Number(t.collected)));
    }
    return { ok: true, items, totals };
  }));
  app.post('/finance/invoices', A(async (req) => {
    gateFin(req); manager(req);
    return { ok: true, ...(await FN.createInvoice(actorOf(req), req.body || {})) };
  }));
  app.get('/finance/invoices/:id', A(async (req) => {
    gateFin(req);
    const tid = tidOf(req);
    if (/^o\d+$/.test(req.params.id)) {
      const subId = Number(req.params.id.slice(1));
      const orders = await orderInvoices(tid);
      const inv = orders.find((o) => o.submission_id === subId);
      if (!inv) notFound('invoice');
      const payments = (await orderPayments(tid))
        .filter((p) => p.submission_id === subId);
      const commissions = req.ent.modules.affiliate
        && req.ent.modules.affiliate.enabled
        ? (await FN.listCommissions(actorOf(req), {})).items
          .filter((c) => c.payment_ref === inv.order_ref)
        : [];
      return { ok: true, ...inv, payments, accounting_entries: [], commissions };
    }
    const inv = await FN.getInvoice(actorOf(req), req.params.id);
    return { ok: true, ...inv, kind: 'manual' };
  }));
  app.post('/finance/invoices/:id/payments', A(async (req) => {
    gateFin(req); manager(req);
    if (/^o\d+$/.test(req.params.id)) {
      S.fail(409, 'order invoices are collected through the order payment link, not instalments', 'conflict');
    }
    const r = await FN.recordInvoicePayment(actorOf(req), req.params.id, req.body || {});
    return { ok: true, ...r };
  }));
  app.post('/finance/invoices/:id/void', A(async (req) => {
    gateFin(req); manager(req);
    if (/^o\d+$/.test(req.params.id)) {
      S.fail(409, 'order invoices cannot be voided here; cancel the order instead', 'conflict');
    }
    return { ok: true, ...(await FN.voidInvoice(actorOf(req), req.params.id, req.body || {})) };
  }));
  app.get('/finance/accounting-entries', A(async (req) => {
    gateFin(req);
    return { ok: true, ...(await FN.listAccountingEntries(actorOf(req), req.query)) };
  }));

  /* ---------- payments ---------- */
  app.get('/finance/payments', A(async (req) => {
    gateFin(req);
    const a = actorOf(req); const tid = tidOf(req);
    const r = await FN.listPayments(a, req.query);
    let orders = await orderPayments(tid);
    if (req.query.status) orders = orders.filter((o) => o.status === req.query.status);
    if (req.query.q) {
      const q = String(req.query.q).toLowerCase();
      orders = orders.filter((o) => [o.ref, o.customer_name, o.external_reference]
        .some((v) => v && String(v).toLowerCase().includes(q)));
    }
    const items = [...r.items.map((i) => ({ ...i, kind: 'manual' })), ...orders]
      .sort(byDateDesc);
    return { ok: true, items, totals: r.totals, tap: await tapState(req) };
  }));
  app.post('/finance/payments', A(async (req) => {
    gateFin(req); manager(req);
    return { ok: true, ...(await FN.createPayment(actorOf(req), req.body || {})) };
  }));
  app.get('/finance/payments/customer-lookup', A(async (req) => {
    gateFin(req); manager(req);
    const tid = tidOf(req);
    const q = `%${String(req.query.q || '').slice(0, 80)}%`;
    const { rows } = await query(
      `SELECT c.id, c.name, c.company_name,
         (SELECT json_agg(json_build_object('id', o.id, 'title', o.title,
                   'status', o.status, 'lead_id', o.lead_id) ORDER BY o.id DESC)
            FROM opportunities o WHERE o.customer_id=c.id AND o.tenant_id=$2)
           AS opportunities
         FROM customers c
        WHERE c.tenant_id=$2 AND c.deleted_at IS NULL
          AND (c.name ILIKE $1 OR c.company_name ILIKE $1 OR c.email ILIKE $1)
        ORDER BY c.id DESC LIMIT 20`, [q, tid]);
    return { ok: true, items: rows.map((c) => ({ id: Number(c.id), name: c.name,
      company_name: c.company_name, opportunities: c.opportunities || [] })) };
  }));
  app.get('/finance/payments/:id', A(async (req) => {
    gateFin(req);
    const tid = tidOf(req);
    if (/^o\d+$/.test(req.params.id)) {
      const pid = Number(req.params.id.slice(1));
      const orders = await orderPayments(tid);
      const pay = orders.find((p) => Number(String(p.id).slice(1)) === pid);
      if (!pay) notFound('payment');
      const events = (await query(
        `SELECT kind, body, data, actor_label, created_at FROM request_events
          WHERE submission_id=$1 ORDER BY id`, [pay.submission_id])).rows;
      const commission = req.ent.modules.affiliate
        && req.ent.modules.affiliate.enabled
        ? (await FN.listCommissions(actorOf(req), {})).items
          .find((c) => c.payment_ref === pay.ref) || null
        : null;
      return { ok: true, ...pay, refunds: [], commission,
        history: events.map((e) => ({ action: e.kind, detail: { body: e.body, ...(e.data || {}) },
          actor_label: e.actor_label, created_at: e.created_at })),
        tap: await tapState(req) };
    }
    const pay = await FN.getPayment(actorOf(req), req.params.id);
    return { ok: true, ...pay, kind: 'manual', tap: await tapState(req) };
  }));
  app.patch('/finance/payments/:id', A(async (req) => {
    gateFin(req); manager(req);
    return { ok: true, ...(await FN.updatePayment(actorOf(req), req.params.id, req.body || {})) };
  }));
  app.post('/finance/payments/:id/confirm', A(async (req) => {
    gateFin(req); manager(req);
    return { ok: true, ...(await FN.confirmPayment(actorOf(req), req.params.id, req.body || {})) };
  }));
  app.post('/finance/payments/:id/fail', A(async (req) => {
    gateFin(req); manager(req);
    return { ok: true, ...(await FN.failPayment(actorOf(req), req.params.id, req.body || {})) };
  }));
  app.post('/finance/payments/:id/refund', A(async (req) => {
    gateFin(req); manager(req);
    return { ok: true, ...(await FN.refundPayment(actorOf(req), req.params.id, req.body || {})) };
  }));
  app.get('/finance/payments/:id/gateway-charges', A(async (req) => {
    gateFin(req);
    if (/^o\d+$/.test(req.params.id)) return { ok: true, items: [] };
    return { ok: true, ...(await TAP.listCharges(actorOf(req), req.params.id)) };
  }));
  app.post('/finance/payments/:id/tap-charge', A(async (req) => {
    gateFin(req); manager(req);
    const row = await S.tenantById(tidOf(req));
    const st = await B.storeTapFor(row);
    const charge = await TAP.createCharge(actorOf(req), req.params.id, {
      lang: (req.body || {}).lang,
      tap: { enabled: st.enabled, mode: st.mode, secret: st.secret,
        webhookPath: '/api/orbit/payments/webhooks/tap' },
    });
    return { ok: true, ...charge };
  }));

  /* ---------- commission rules (settings) ---------- */
  app.get('/finance/commission-rules', A(async (req) => {
    gateAff(req);
    return { ok: true, ...(await FN.listRules(actorOf(req), req.query)) };
  }));
  app.get('/finance/commission-rules/context', A(async (req) => {
    gateAff(req);
    const tid = tidOf(req);
    const [affiliates, groups, products, campaigns] = await Promise.all([
      query(`SELECT id, display_name, status FROM affiliate_profiles
              WHERE tenant_id=$1 AND status='active' ORDER BY display_name`, [tid]),
      query(`SELECT g.id, g.key, g.name,
               array_remove(array_agg(m.profile_id ORDER BY m.profile_id), NULL) AS members
               FROM affiliate_groups g
               LEFT JOIN affiliate_group_members m ON m.group_id=g.id
              WHERE g.tenant_id=$1 GROUP BY g.id ORDER BY g.name`, [tid]),
      query(`SELECT id, slug, name_ar, name_en, kind FROM orbit_products
              WHERE tenant_id=$1 AND status <> 'archived' ORDER BY sort, id`, [tid]),
      query(`SELECT id, slug, name, status FROM campaigns
              WHERE tenant_id=$1 ORDER BY id DESC LIMIT 200`, [tid])
        .catch(() => ({ rows: [] })),
    ]);
    return { ok: true,
      affiliates: affiliates.rows.map((r) => ({ id: Number(r.id),
        display_name: r.display_name, status: r.status })),
      groups: groups.rows.map((g) => ({ id: Number(g.id), key: g.key, name: g.name,
        members: (g.members || []).map(Number) })),
      products: products.rows.map((p) => ({ id: Number(p.id), slug: p.slug,
        name_ar: p.name_ar, name_en: p.name_en, kind: p.kind })),
      campaigns: campaigns.rows.map((c) => ({ id: Number(c.id), slug: c.slug,
        name: c.name, status: c.status })),
      pages: [] };
  }));
  app.post('/finance/commission-rules', A(async (req) => {
    gateAff(req); manager(req);
    return { ok: true, ...(await FN.saveRule(actorOf(req), null, req.body || {})) };
  }));
  app.patch('/finance/commission-rules/:id', A(async (req) => {
    gateAff(req); manager(req);
    return { ok: true, ...(await FN.saveRule(actorOf(req), req.params.id, req.body || {})) };
  }));
  app.post('/finance/commission-rules/:id/status', A(async (req) => {
    gateAff(req); manager(req);
    return { ok: true, ...(await FN.setRuleStatus(actorOf(req), req.params.id, (req.body || {}).status)) };
  }));

  /* ---------- commissions ---------- */
  app.get('/finance/commissions', A(async (req) => {
    gateAff(req);
    return { ok: true, ...(await FN.listCommissions(actorOf(req), req.query)) };
  }));
  app.get('/finance/commissions/:id', A(async (req) => {
    gateAff(req);
    return { ok: true, ...(await FN.getCommission(actorOf(req), req.params.id)) };
  }));
  for (const [path, fn] of [
    ['approve', FN.approveCommission], ['reverse', FN.reverseCommission],
    ['adjust', FN.adjustCommission], ['recalculate', FN.recalculateCommission],
    ['hold', FN.holdCommission], ['release', FN.releaseCommissionHold],
  ]) {
    app.post(`/finance/commissions/:id/${path}`, A(async (req) => {
      gateAff(req); manager(req);
      return { ok: true, ...(await fn(actorOf(req), req.params.id, req.body || {})) };
    }));
  }

  /* ---------- withdrawals, payouts, statements ---------- */
  app.get('/finance/withdrawals', A(async (req) => {
    gateAff(req);
    return { ok: true, ...(await FN.listWithdrawals(actorOf(req), req.query)) };
  }));
  app.get('/finance/withdrawals/:id', A(async (req) => {
    gateAff(req);
    return { ok: true, ...(await FN.getWithdrawal(actorOf(req), req.params.id)) };
  }));
  app.post('/finance/withdrawals/:id/approve', A(async (req) => {
    gateAff(req); manager(req);
    return { ok: true, ...(await FN.reviewWithdrawal(actorOf(req), req.params.id, 'approved', req.body || {})) };
  }));
  app.post('/finance/withdrawals/:id/reject', A(async (req) => {
    gateAff(req); manager(req);
    return { ok: true, ...(await FN.reviewWithdrawal(actorOf(req), req.params.id, 'rejected', req.body || {})) };
  }));
  app.post('/finance/withdrawals/:id/pay', A(async (req) => {
    gateAff(req); manager(req);
    return { ok: true, ...(await FN.payWithdrawal(actorOf(req), req.params.id, req.body || {})) };
  }));
  app.post('/finance/affiliates/:id/withdrawals', A(async (req) => {
    gateAff(req); manager(req);
    return { ok: true, ...(await FN.createWithdrawalForAdmin(actorOf(req), req.params.id, req.body || {})) };
  }));
  app.get('/finance/affiliates/:id/payout-details', A(async (req) => {
    gateAff(req); manager(req);
    const tid = tidOf(req);
    const prof = (await query(
      'SELECT id FROM affiliate_profiles WHERE id=$1 AND tenant_id=$2',
      [Number(req.params.id) || 0, tid])).rows[0];
    if (!prof) notFound('affiliate');
    const row = await FN.payoutDetailsRow({ query }, prof.id);
    return { ok: true, payout_details: FN.presentPayoutDetails(row),
      payout_details_set: !!row };
  }));
  app.put('/finance/affiliates/:id/payout-details', A(async (req) => {
    gateAff(req); manager(req);
    const details = await FN.savePayoutDetails(actorOf(req),
      Number(req.params.id) || 0, req.body || {});
    return { ok: true, payout_details: details, payout_details_set: true };
  }));
  app.get('/finance/affiliate-statements', A(async (req) => {
    gateAff(req);
    return { ok: true, ...(await FN.affiliateStatements(actorOf(req), req.query)) };
  }));
  app.get('/finance/payouts', A(async (req) => {
    gateAff(req);
    const out = await FN.listPayouts(actorOf(req), req.query);
    /* Legacy paid commissions (pre-workflow, migration 090): shown
     * honestly as paid with no payout reference — none was recorded
     * and none is invented here. */
    const legacy = (await query(
      `SELECT c.id, c.ref, c.amount, c.currency, c.created_at,
              ap.display_name AS affiliate_name, c.profile_id
         FROM commission_records c
         JOIN affiliate_profiles ap ON ap.id = c.profile_id
        WHERE c.tenant_id = $1 AND c.status = 'paid' AND c.payout_id IS NULL
        ORDER BY c.created_at DESC LIMIT 500`, [tidOf(req)])).rows;
    return { ok: true, ...out,
      legacy_paid: legacy.map((c) => ({ id: Number(c.id), ref: c.ref,
        amount: c.amount, currency: c.currency,
        affiliate_id: Number(c.profile_id),
        affiliate_name: c.affiliate_name, created_at: c.created_at,
        payout_ref: null, legacy_paid_no_reference: true })) };
  }));
  app.post('/finance/payouts', A(async (req) => {
    gateAff(req); manager(req);
    return { ok: true, ...(await FN.createPayout(actorOf(req), req.body || {})) };
  }));
  app.get('/finance/payouts/:id', A(async (req) => {
    gateAff(req);
    return { ok: true, ...(await FN.getPayout(actorOf(req), req.params.id)) };
  }));
  app.get('/finance/affiliates/:id/finance', A(async (req) => {
    gateAff(req);
    return { ok: true, ...(await FN.affiliateFinance(actorOf(req), req.params.id)) };
  }));
  app.get('/finance/products', A(async (req) => {
    gateFin(req);
    const { rows } = await query(
      `SELECT id, slug, name_ar, name_en, kind FROM orbit_products
        WHERE tenant_id=$1 AND status <> 'archived' ORDER BY sort, id`, [tidOf(req)]);
    return { ok: true, items: rows.map((p) => ({ ...p, id: Number(p.id) })) };
  }));
}

module.exports = { mount };
