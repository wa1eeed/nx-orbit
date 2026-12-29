'use strict';
/* Customers panel parity (2026-12-29): the tenant customers page is the
 * super-admin customers page (modules/customers/service + admin
 * viewCustomers/viewCustomer), tenant-scoped. Same shapes under
 * /api/app/customers*: status chips with counts, trash (owner/admin
 * only, exactly like admin settings.manage), search, the admin table
 * columns (customer, status, contact, opportunities/requests,
 * marketer, added), full detail (edit, opportunities with status
 * moves, payments, request history, mail thread via the linked lead,
 * linked leads), delete/restore under the admin money guards.
 *
 * Named adaptations: admin has no manual create (a customer exists
 * only after lead conversion); the tenant panel keeps its manual
 * customer create (needed for manual invoices) as POST /customers,
 * with the legacy PUT upsert kept for existing callers. The list
 * response also carries `manual` (the same live rows, thin shape) for
 * the finance manual-invoice picker; the old accounts/buyers sections
 * are gone from the page and the API. Payments in the detail answer
 * only when the finance module is enabled (admin: payments.read),
 * otherwise null and the section hides, exactly like admin. The
 * marketer column reads the platform referrals table tenant-joined,
 * so it usually shows «—» for tenants (tenant partner referrals live
 * in saas_tenant_referrals and are not customer-linked).
 *
 * Isolation: every query carries tenant_id; a foreign id answers 404.
 * The customers module gates the surface: locked modules stay visible
 * with an upgrade path and the API refuses with 403 upgrade_required. */
const { query, tx } = require('../../db/pool');
const S = require('./service');
const LD = require('../leads/service');
const { FORMATS } = require('../../core/schema');

const STATUSES = ['active', 'inactive', 'blocked'];
const cleanText = LD.cleanText;
const normPhone = LD.normPhone;
const moneyOrNull = LD.moneyOrNull;
const idOf = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const notFound = (what) => S.fail(404, `${what} not found`, 'not_found');
const gate = (req) => S.assertModule(req.ent, 'customers');
const isManager = (req) => ['owner', 'admin'].includes(req.tenantUser.role);
const manager = (req) => {
  if (!isManager(req)) {
    S.fail(403, 'this section is for the business owner and admins', 'forbidden_role');
  }
};
const actorOf = (req) => `tenant:${req.tenantUser.email}`;
const audit = (db, req, action, detail) =>
  S.auditSaas(db, actorOf(req), req.tenant.id, action, detail);

const present = (c) => ({
  id: Number(c.id), kind: c.kind, name: c.name,
  company_name: c.company_name, email: c.email, phone: c.phone,
  status: c.status || 'active', notes: c.notes || null,
  created_at: c.created_at, updated_at: c.updated_at || null,
  deleted_at: c.deleted_at || null, deleted_by: c.deleted_by || null,
  delete_reason: c.delete_reason || null,
});

/* Admin listCustomers, tenant-scoped: status filter, search over
 * name/company/email/phone, trash only for owner/admin, live counts
 * per status for the chips. */
async function listCustomers(req, { q, status, deleted } = {}) {
  gate(req);
  if (deleted === '1') manager(req); // the trash is owner/admin only
  const args = [req.tenant.id];
  const where = ['c.tenant_id=$1',
    deleted === '1' ? 'c.deleted_at IS NOT NULL' : 'c.deleted_at IS NULL'];
  if (status && STATUSES.includes(status)) {
    args.push(status); where.push(`c.status=$${args.length}`);
  }
  if (q) {
    const like = `%${String(q).slice(0, 80).replace(/[\\%_]/g, '\\$&')}%`;
    args.push(like);
    where.push(`(c.name ILIKE $${args.length} ESCAPE '\\'
      OR c.company_name ILIKE $${args.length} ESCAPE '\\'
      OR c.email ILIKE $${args.length} ESCAPE '\\'
      OR c.phone ILIKE $${args.length} ESCAPE '\\')`);
  }
  const { rows } = await query(
    `SELECT c.*,
       (SELECT count(*)::int FROM opportunities o
         WHERE o.customer_id=c.id AND o.tenant_id=c.tenant_id)
         AS opportunities,
       (SELECT count(*)::int FROM opportunities o
         WHERE o.customer_id=c.id AND o.tenant_id=c.tenant_id
           AND o.status='open') AS open_opportunities,
       (SELECT count(*)::int FROM form_submissions s
         JOIN hub_leads l ON l.id=s.lead_id AND l.tenant_id=s.tenant_id
         WHERE l.customer_id=c.id AND s.tenant_id=c.tenant_id
           AND s.deleted_at IS NULL) AS requests,
       COALESCE(
         (SELECT ap.display_name FROM saas_tenant_referrals tr
            JOIN affiliate_profiles ap
              ON ap.id=tr.profile_id AND ap.tenant_id=c.tenant_id
            JOIN form_submissions fs ON fs.id=tr.submission_id
            JOIN hub_leads hl ON hl.id=fs.lead_id AND hl.tenant_id=c.tenant_id
           WHERE tr.tenant_id=c.tenant_id AND hl.customer_id=c.id
             AND tr.status <> 'rejected'
           ORDER BY tr.id LIMIT 1),
         (SELECT ap.display_name FROM referrals r
            JOIN affiliate_profiles ap
              ON ap.id=r.profile_id AND ap.tenant_id=c.tenant_id
           WHERE r.customer_id=c.id ORDER BY r.id LIMIT 1))
         AS affiliate_name
     FROM customers c WHERE ${where.join(' AND ')}
     ORDER BY c.created_at DESC LIMIT 300`, args);
  const counts = (await query(
    `SELECT status, count(*)::int AS n FROM customers
      WHERE tenant_id=$1 AND deleted_at IS NULL GROUP BY status`,
    [req.tenant.id])).rows;
  const items = rows.map((c) => ({ ...present(c),
    opportunities: c.opportunities,
    open_opportunities: c.open_opportunities,
    requests: c.requests, affiliate_name: c.affiliate_name }));
  return { ok: true, items,
    counts: Object.fromEntries(counts.map((x) => [x.status, x.n])),
    // Finance manual-invoice picker compat: the same live rows in the
    // old thin shape (only meaningful on the unfiltered live list).
    manual: deleted === '1' ? [] : items.map((c) => ({
      id: c.id, kind: c.kind, name: c.name,
      company_name: c.company_name, email: c.email, phone: c.phone,
      created_at: c.created_at })) };
}

function cleanInput(input = {}, { partial = false } = {}) {
  const changes = {};
  if (!partial || input.name !== undefined) {
    const v = cleanText(input.name, 160);
    if (!v) S.fail(400, 'name is required');
    changes.name = v;
  }
  if (!partial || input.company_name !== undefined) {
    changes.company_name = cleanText(input.company_name, 160);
  }
  if (!partial || input.kind !== undefined) {
    const kind = input.kind === undefined ? 'person' : input.kind;
    if (!['person', 'company'].includes(kind)) {
      S.fail(400, 'kind must be person or company');
    }
    changes.kind = kind;
  }
  if (input.status !== undefined) {
    if (!STATUSES.includes(input.status)) {
      S.fail(400, `status must be one of ${STATUSES.join(', ')}`);
    }
    changes.status = input.status;
  }
  if (input.notes !== undefined) changes.notes = cleanText(input.notes, 4000);
  if (!partial || input.email !== undefined) {
    const e = input.email ? String(input.email).trim().toLowerCase() : null;
    if (e && !FORMATS.email(e)) S.fail(400, 'invalid email');
    changes.email = e;
  }
  if (!partial || input.phone !== undefined) {
    const p = input.phone ? normPhone(input.phone) : null;
    if (input.phone && !p) S.fail(400, 'invalid phone');
    changes.phone = p;
  }
  return changes;
}

/* Manual create (tenant-only surface, see header) + legacy PUT upsert.
 * The upsert never resurrects or edits a deleted customer: a deleted
 * or foreign id answers 404, like every other surface. */
async function createCustomer(req, input = {}) {
  gate(req);
  const changes = cleanInput(input);
  return tx(async (db) => {
    const row = (await db.query(
      `INSERT INTO customers(tenant_id, kind, name, company_name, email,
         phone, status, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [req.tenant.id, changes.kind, changes.name, changes.company_name,
        changes.email, changes.phone, changes.status || 'active',
        changes.notes || null, actorOf(req)])).rows[0];
    await audit(db, req, 'customer.create',
      { entity_id: Number(row.id), after: changes });
    return { ok: true, ...present(row), item: present(row) };
  });
}

async function upsertCustomer(req, input = {}) {
  gate(req);
  const wantedId = input.id == null ? null : idOf(input.id);
  if (input.id != null && !wantedId) notFound('customer');
  if (!wantedId) return createCustomer(req, input);
  const changes = cleanInput(input);
  return tx(async (db) => {
    const keys = Object.keys(changes);
    const row = (await db.query(
      `UPDATE customers SET ${keys.map((k, i) => `${k}=$${i + 3}`).join(', ')},
         updated_at=now()
       WHERE tenant_id=$1 AND id=$2 AND deleted_at IS NULL RETURNING *`,
      [req.tenant.id, wantedId, ...keys.map((k) => changes[k])])).rows[0];
    if (!row) notFound('customer');
    await audit(db, req, 'customer.update',
      { entity_id: Number(row.id), after: changes });
    return { ok: true, ...present(row), item: present(row) };
  });
}

async function customerRow(db, req, id, { allowDeleted = false } = {}) {
  const c = (await db.query(
    'SELECT * FROM customers WHERE tenant_id=$1 AND id=$2',
    [req.tenant.id, idOf(id) || 0])).rows[0];
  if (!c || (c.deleted_at && !allowDeleted)) notFound('customer');
  return c;
}

async function getCustomer(req, id) {
  gate(req);
  const c = await customerRow({ query }, req, id,
    { allowDeleted: isManager(req) });
  const tid = req.tenant.id;
  const opps = (await query(
    `SELECT o.*, l.ref_code AS lead_ref,
       COALESCE(r.id, tr.id) AS referral_id,
       COALESCE(r.status, tr.status) AS referral_status,
       COALESCE(ap.display_name, tap.display_name) AS affiliate_name,
       COALESCE(ap.id, tap.id) AS affiliate_id
       FROM opportunities o
       LEFT JOIN hub_leads l ON l.id=o.lead_id AND l.tenant_id=o.tenant_id
       LEFT JOIN referrals r ON r.opportunity_id=o.id
       LEFT JOIN affiliate_profiles ap
         ON ap.id=r.profile_id AND ap.tenant_id=o.tenant_id
       LEFT JOIN LATERAL (
         SELECT tr2.* FROM saas_tenant_referrals tr2
           JOIN form_submissions fs ON fs.id=tr2.submission_id
          WHERE tr2.tenant_id=o.tenant_id AND fs.lead_id=o.lead_id
            AND tr2.status <> 'rejected'
          ORDER BY tr2.id LIMIT 1) tr ON true
       LEFT JOIN affiliate_profiles tap
         ON tap.id=tr.profile_id AND tap.tenant_id=o.tenant_id
      WHERE o.customer_id=$1 AND o.tenant_id=$2 ORDER BY o.id DESC`,
    [c.id, tid])).rows;
  const leads = (await query(
    `SELECT id, ref_code, source, status, created_at, deleted_at,
       merged_into_id FROM hub_leads
      WHERE customer_id=$1 AND tenant_id=$2 ORDER BY id DESC`,
    [c.id, tid])).rows;
  // Request history through every linked lead, including a deleted
  // lead's requests (admin wording on the page says exactly this).
  const requests = (await query(
    `SELECT s.id, s.ref_code, s.status, s.created_at, s.duplicate,
       f.name AS form_name, l.id AS lead_id, l.ref_code AS lead_ref,
       l.deleted_at AS lead_deleted_at
       FROM form_submissions s JOIN forms f ON f.id=s.form_id
       JOIN hub_leads l ON l.id=s.lead_id AND l.tenant_id=s.tenant_id
      WHERE l.customer_id=$1 AND s.tenant_id=$2 AND s.deleted_at IS NULL
      ORDER BY s.created_at DESC LIMIT 100`, [c.id, tid])).rows;
  // Admin shows payments only with payments.read; the tenant analogue
  // is the finance module. Locked finance = null, section hides.
  const financeOn = !!(req.ent.modules.finance
    && req.ent.modules.finance.enabled);
  const payments = financeOn ? (await query(
    `SELECT id, ref, amount, currency, status, paid_at, opportunity_id
       FROM payment_records WHERE customer_id=$1 AND tenant_id=$2
      ORDER BY id DESC`, [c.id, tid])).rows : null;
  return { ok: true, ...present(c),
    opportunities: opps.map((o) => ({ id: Number(o.id), title: o.title,
      interest: o.interest, status: o.status, value: moneyOrNull(o.value),
      lead_id: o.lead_id && Number(o.lead_id), lead_ref: o.lead_ref,
      referral_id: o.referral_id && Number(o.referral_id),
      referral_status: o.referral_status,
      affiliate_name: o.affiliate_name,
      affiliate_id: o.affiliate_id && Number(o.affiliate_id),
      created_at: o.created_at })),
    leads: leads.map((l) => ({ id: Number(l.id), ref_code: l.ref_code,
      source: l.source, status: l.status, created_at: l.created_at,
      deleted: !!l.deleted_at, merged: !!l.merged_into_id })),
    requests: requests.map((r) => ({ id: Number(r.id),
      ref_code: r.ref_code, status: r.status, created_at: r.created_at,
      form_name: r.form_name,
      lead_id: Number(r.lead_id), lead_ref: r.lead_ref,
      lead_deleted: !!r.lead_deleted_at })),
    payments: payments && payments.map((p) => ({ ...p, id: Number(p.id),
      opportunity_id: p.opportunity_id && Number(p.opportunity_id) })) };
}

async function updateCustomer(req, id, input = {}) {
  gate(req);
  await tx(async (db) => {
    const c = await customerRow(db, req, id);
    const changes = cleanInput(input, { partial: true });
    if (!Object.keys(changes).length) return;
    const keys = Object.keys(changes);
    await db.query(
      `UPDATE customers SET ${keys.map((k, i) => `${k}=$${i + 3}`).join(', ')},
         updated_at=now() WHERE tenant_id=$1 AND id=$2`,
      [req.tenant.id, c.id, ...keys.map((k) => changes[k])]);
    await audit(db, req, 'customer.update', { entity_id: Number(c.id),
      before: Object.fromEntries(keys.map((k) => [k, c[k]])),
      after: changes });
  });
  return getCustomer(req, id);
}

/* Admin delete conditions, verbatim: owner/admin only (admin
 * settings.manage), reason required, blocked by open opportunities,
 * live payments, outstanding invoices or open commissions; leads and
 * requests are never deleted with the customer. */
async function deleteCustomer(req, id, x = {}) {
  gate(req);
  manager(req);
  const reason = cleanText(x.reason, 500);
  if (!reason) S.fail(400, 'delete reason is required');
  await tx(async (db) => {
    const c = await customerRow(db, req, id, { allowDeleted: true });
    if (c.deleted_at) S.fail(409, 'customer is already deleted', 'conflict');
    const one = async (sql, args) =>
      Number((await db.query(sql, args)).rows[0].count);
    const open = await one(
      `SELECT count(*) FROM opportunities
        WHERE customer_id=$1 AND tenant_id=$2 AND status='open'`,
      [c.id, req.tenant.id]);
    const live = await one(
      `SELECT count(*) FROM payment_records WHERE customer_id=$1
         AND tenant_id=$2
         AND status IN ('pending','confirmed','partially_refunded')`,
      [c.id, req.tenant.id]);
    const inv = await one(
      `SELECT count(*) FROM invoices WHERE customer_id=$1 AND tenant_id=$2
         AND status IN ('issued','partially_paid')`,
      [c.id, req.tenant.id]);
    const com = await one(
      `SELECT count(*) FROM commission_records c
         JOIN referrals r ON r.id=c.referral_id
        WHERE r.customer_id=$1
          AND c.status IN ('pending','under_review','approved','payable')`,
      [c.id]);
    if (open || live || inv || com) {
      S.fail(409, `cannot delete: ${open} open opportunities, ${live} live payments, ${inv} outstanding invoices and ${com} open commissions. Close or settle them first.`, 'money_attached');
    }
    await db.query(
      `UPDATE customers SET deleted_at=now(), deleted_by=$3,
         delete_reason=$4, updated_at=now()
        WHERE tenant_id=$1 AND id=$2`,
      [req.tenant.id, c.id, actorOf(req), reason]);
    await audit(db, req, 'customer.delete', { entity_id: Number(c.id),
      before: { name: c.name, status: c.status },
      after: { deleted: true, reason } });
  });
  return { ok: true };
}

async function restoreCustomer(req, id) {
  gate(req);
  manager(req);
  await tx(async (db) => {
    const c = await customerRow(db, req, id, { allowDeleted: true });
    if (!c.deleted_at) S.fail(409, 'customer is not deleted', 'conflict');
    if (c.purged_at) {
      S.fail(409, 'this record was purged after 90 days in the trash and can no longer be restored', 'purged');
    }
    const clash = (await db.query(
      `SELECT id FROM customers
        WHERE tenant_id=$4 AND id<>$1 AND deleted_at IS NULL
          AND (($2::text IS NOT NULL AND lower(email)=lower($2))
            OR ($3::text IS NOT NULL AND phone=$3)) LIMIT 1`,
      [c.id, c.email, c.phone, req.tenant.id])).rows[0];
    if (clash) {
      S.fail(409, `a live customer #${clash.id} already carries this email/phone; restoring would duplicate it`, 'duplicate');
    }
    await db.query(
      `UPDATE customers SET deleted_at=NULL, deleted_by=NULL,
         delete_reason=NULL, updated_at=now()
        WHERE tenant_id=$1 AND id=$2`, [req.tenant.id, c.id]);
    await audit(db, req, 'customer.restore', { entity_id: Number(c.id),
      after: { deleted: false } });
  });
  return getCustomer(req, id);
}

/* Won/lost is a sales outcome; it never makes a referral successful
 * (only a confirmed payment does) — admin rule, same wording on page. */
async function setOpportunityStatus(req, id, status) {
  gate(req);
  if (!['open', 'won', 'lost'].includes(status)) {
    S.fail(400, 'status must be open, won or lost');
  }
  return tx(async (db) => {
    const o = (await db.query(
      `SELECT * FROM opportunities WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,
      [req.tenant.id, idOf(id) || 0])).rows[0];
    if (!o) notFound('opportunity');
    await db.query(
      'UPDATE opportunities SET status=$2, updated_at=now() WHERE id=$1',
      [o.id, status]);
    await audit(db, req, 'opportunity.status', { entity_id: Number(o.id),
      before: { status: o.status }, after: { status } });
    return { ok: true, id: Number(o.id), status };
  });
}

function mount(app, A) {
  app.get('/customers', A(async (req) => listCustomers(req, req.query)));
  app.post('/customers', A(async (req) => createCustomer(req, req.body || {})));
  app.put('/customers', A(async (req) => upsertCustomer(req, req.body || {})));
  app.get('/customers/:id', A(async (req) => getCustomer(req, req.params.id)));
  app.patch('/customers/:id',
    A(async (req) => updateCustomer(req, req.params.id, req.body || {})));
  app.post('/customers/:id/delete',
    A(async (req) => deleteCustomer(req, req.params.id, req.body || {})));
  app.post('/customers/:id/restore',
    A(async (req) => restoreCustomer(req, req.params.id)));
  app.post('/opportunities/:id/status',
    A(async (req) => setOpportunityStatus(
      req, req.params.id, (req.body || {}).status)));
}

module.exports = { mount, listCustomers, createCustomer, upsertCustomer,
  getCustomer, updateCustomer, deleteCustomer, restoreCustomer,
  setOpportunityStatus, present, STATUSES };
