'use strict';
/* NX Orbit storefront: digital-services catalogue, checkout and the purchase
 * module inside the requests inbox. One inbox, two kinds — an inquiry is a
 * plain form submission and shows as-is; a purchase order adds an
 * orbit_orders row (snapshot items, Tap payment attempts, fulfilment,
 * invoice) beside the same request. An inquiry converts to a purchase order
 * in place: same record, same conversation, a payment link goes to the
 * customer. Unpaid orders sit quietly as awaiting_payment.
 *
 * Money honesty: a Tap charge row is an attempt, never proof. Only a
 * verified live CAPTURED webhook for the exact amount marks an order paid.
 * Test-mode captures are recorded on the timeline and confirm nothing. With
 * no Tap keys the order is still created and the customer is told payment is
 * not enabled yet — nothing pretends to be paid. */
const crypto = require('crypto');
const { query, tx } = require('../../db/pool');
const { requirePerm } = require('../../core/actor');
const { audit } = require('../../core/audit');
const { HttpError } = require('../../lib/http');

const fail = (s, m, c = 'bad_request') => { throw new HttpError(s, m, c); };
const clean = (v, max) => { if (v == null) return null; const s = String(v).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim(); return s ? s.slice(0, max) : null; };
const money = (n) => Math.round((Number(n) || 0) * 100) / 100;
const siteUrl = () => (process.env.SITE_URL || process.env.PUBLIC_ORIGIN || 'https://orbit.nx.sa').replace(/\/$/, '');
const blogUrl = () => (process.env.BLOG_URL || 'https://blog.orbit.nx.sa').replace(/\/$/, '');
const VAT_RATE = 15;
const FULFILLMENT = ['awaiting_payment', 'in_progress', 'waiting_customer', 'delivered', 'cancelled', 'refunded'];
const FULFILLMENT_AR = { awaiting_payment: 'بانتظار الدفع', in_progress: 'قيد التنفيذ', waiting_customer: 'بانتظار العميل', delivered: 'تم التسليم', cancelled: 'ملغي', refunded: 'مسترجع' };

// ---------- catalogue ----------
const presentAddon = (a) => ({ id: Number(a.id), name_ar: a.name_ar, name_en: a.name_en, price_amount: Number(a.price_amount) });
function presentProduct(p, addons = []) {
  return { id: Number(p.id), slug: p.slug, name_ar: p.name_ar, name_en: p.name_en,
    summary_ar: p.summary_ar, summary_en: p.summary_en,
    description_ar: p.description_ar, description_en: p.description_en,
    requirements_ar: p.requirements_ar, requirements_en: p.requirements_en,
    price_amount: Number(p.price_amount), currency: p.currency, vat_included: !!p.vat_included,
    delivery_days: p.delivery_days, image_url: p.image_url, status: p.status, sort: p.sort,
    addons: addons.map(presentAddon), created_at: p.created_at, updated_at: p.updated_at };
}
async function addonsFor(ids) {
  if (!ids.length) return new Map();
  const rows = (await query('SELECT * FROM orbit_product_addons WHERE product_id = ANY($1::bigint[]) ORDER BY sort, id', [ids])).rows;
  const m = new Map();
  for (const a of rows) { if (!m.has(String(a.product_id))) m.set(String(a.product_id), []); m.get(String(a.product_id)).push(a); }
  return m;
}
async function catalog() {
  const rows = (await query(`SELECT * FROM orbit_products WHERE status='published' ORDER BY sort, id`)).rows;
  const m = await addonsFor(rows.map(r => r.id));
  return { items: rows.map(p => presentProduct(p, m.get(String(p.id)) || [])) };
}
async function productBySlug(slug, { publishedOnly = true } = {}) {
  const p = (await query(`SELECT * FROM orbit_products WHERE slug=$1 ${publishedOnly ? "AND status='published'" : ''}`, [String(slug || '')])).rows[0];
  if (!p) fail(404, 'service not found', 'not_found');
  const m = await addonsFor([p.id]);
  return { item: presentProduct(p, m.get(String(p.id)) || []) };
}
async function listProducts(actor) {
  requirePerm(actor, 'pricing.read');
  const rows = (await query('SELECT * FROM orbit_products ORDER BY sort, id')).rows;
  const m = await addonsFor(rows.map(r => r.id));
  return { items: rows.map(p => presentProduct(p, m.get(String(p.id)) || [])) };
}
async function saveProduct(actor, input = {}) {
  requirePerm(actor, 'pricing.write');
  const slug = clean(input.slug, 80);
  if (!slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) fail(400, 'slug must be lowercase-hyphenated');
  const nameAr = clean(input.name_ar, 160);
  if (!nameAr) fail(400, 'name_ar is required');
  const price = money(input.price_amount);
  if (!(price >= 0)) fail(400, 'price_amount must be zero or more');
  const status = ['draft', 'published', 'archived'].includes(input.status) ? input.status : 'draft';
  if (status === 'published' && price <= 0) fail(400, 'a published service needs a price above zero');
  const addons = (Array.isArray(input.addons) ? input.addons : []).slice(0, 20)
    .map(a => ({ name_ar: clean(a.name_ar, 160), name_en: clean(a.name_en, 160), price_amount: money(a.price_amount) }))
    .filter(a => a.name_ar && a.price_amount >= 0);
  return tx(async (db) => {
    const before = (await db.query('SELECT * FROM orbit_products WHERE slug=$1 FOR UPDATE', [slug])).rows[0];
    const p = (await db.query(`INSERT INTO orbit_products(slug, name_ar, name_en, summary_ar, summary_en, description_ar, description_en,
        requirements_ar, requirements_en, price_amount, currency, vat_included, delivery_days, image_url, status, sort, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'SAR',$11,$12,$13,$14,$15,$16)
      ON CONFLICT (slug) DO UPDATE SET name_ar=$2, name_en=$3, summary_ar=$4, summary_en=$5, description_ar=$6, description_en=$7,
        requirements_ar=$8, requirements_en=$9, price_amount=$10, vat_included=$11, delivery_days=$12, image_url=$13,
        status=$14, sort=$15, updated_at=now()
      RETURNING *`,
    [slug, nameAr, clean(input.name_en, 160), clean(input.summary_ar, 400), clean(input.summary_en, 400),
      clean(input.description_ar, 6000), clean(input.description_en, 6000), clean(input.requirements_ar, 2000),
      clean(input.requirements_en, 2000), price, input.vat_included !== false,
      Number.isInteger(input.delivery_days) && input.delivery_days > 0 ? input.delivery_days : null,
      clean(input.image_url, 500), status, Number.isInteger(input.sort) ? input.sort : 0, actor.label])).rows[0];
    // Addons are replaced wholesale; sold orders keep their snapshots, and
    // order items pointing at removed addons fall back to NULL, never break.
    await db.query('DELETE FROM orbit_product_addons WHERE product_id=$1', [p.id]);
    for (let i = 0; i < addons.length; i++) {
      await db.query('INSERT INTO orbit_product_addons(product_id, name_ar, name_en, price_amount, sort) VALUES ($1,$2,$3,$4,$5)',
        [p.id, addons[i].name_ar, addons[i].name_en, addons[i].price_amount, i]);
    }
    await audit(db, actor, before ? 'orbit.product_update' : 'orbit.product_create',
      { entityType: 'orbit_product', entityId: p.id, before: before ? { slug: before.slug, price_amount: before.price_amount, status: before.status } : null,
        after: { slug, price_amount: price, status } });
    const rows = (await db.query('SELECT * FROM orbit_product_addons WHERE product_id=$1 ORDER BY sort, id', [p.id])).rows;
    return presentProduct(p, rows);
  });
}

// ---------- totals ----------
function totalsFor(lines, vatIncluded) {
  const listed = money(lines.reduce((s, l) => s + l.line_total, 0));
  if (vatIncluded) {
    const vat = money(listed - listed / (1 + VAT_RATE / 100));
    return { subtotal: money(listed - vat), vat_amount: vat, total: listed, vat_rate: VAT_RATE };
  }
  const vat = money(listed * VAT_RATE / 100);
  return { subtotal: listed, vat_amount: vat, total: money(listed + vat), vat_rate: VAT_RATE };
}
const newToken = () => crypto.randomBytes(24).toString('hex');
const hashToken = (t) => crypto.createHash('sha256').update(String(t || '')).digest('hex');

// ---------- order presentation ----------
function presentOrder(o, items = [], payments = []) {
  if (!o) return null;
  const latest = payments[0] || null;
  return { kind: 'purchase',
    fulfillment_status: o.fulfillment_status,
    fulfillment_label: FULFILLMENT_AR[o.fulfillment_status] || o.fulfillment_status,
    payment_status: o.paid_at ? 'paid' : 'awaiting_payment',
    paid: !!o.paid_at, paid_at: o.paid_at,
    subtotal: Number(o.subtotal), vat_amount: Number(o.vat_amount), total: Number(o.total),
    currency: o.currency, vat_rate: Number(o.vat_rate),
    requirements: o.requirements, delivery_note: o.delivery_note, delivery_url: o.delivery_url,
    invoice_ref: o.invoice_ref, invoice_issued_at: o.invoice_issued_at,
    converted: !!o.converted, created_at: o.created_at, updated_at: o.updated_at,
    items: items.map(i => ({ id: Number(i.id), kind: i.kind, name_ar: i.name_ar, name_en: i.name_en,
      unit_price: Number(i.unit_price), qty: i.qty, line_total: Number(i.line_total) })),
    payments: payments.map(p => ({ id: Number(p.id), provider: p.provider, mode: p.mode, charge_id: p.charge_id,
      status: p.status, amount: Number(p.amount), currency: p.currency, payment_url: p.payment_url, created_at: p.created_at })),
    latest_charge: latest ? { charge_id: latest.charge_id, status: latest.status, mode: latest.mode } : null };
}
async function orderBundle(submissionId) {
  const o = (await query('SELECT * FROM orbit_orders WHERE submission_id=$1', [submissionId])).rows[0];
  if (!o) return null;
  const items = (await query('SELECT * FROM orbit_order_items WHERE submission_id=$1 ORDER BY id', [submissionId])).rows;
  const payments = (await query('SELECT * FROM orbit_order_payments WHERE submission_id=$1 ORDER BY id DESC', [submissionId])).rows;
  return presentOrder(o, items, payments);
}
/** Compact order summary for inbox list rows, keyed by submission id. */
async function orderSummaries(ids) {
  if (!ids.length) return new Map();
  const rows = (await query(`SELECT o.submission_id, o.fulfillment_status, o.total, o.currency, o.paid_at, o.invoice_ref,
      (SELECT string_agg(i.name_ar, '، ' ORDER BY i.id) FROM orbit_order_items i WHERE i.submission_id=o.submission_id AND i.kind='product') AS product_names
    FROM orbit_orders o WHERE o.submission_id = ANY($1::bigint[])`, [ids])).rows;
  return new Map(rows.map(r => [String(r.submission_id), { kind: 'purchase', fulfillment_status: r.fulfillment_status,
    fulfillment_label: FULFILLMENT_AR[r.fulfillment_status] || r.fulfillment_status,
    paid: !!r.paid_at, payment_status: r.paid_at ? 'paid' : 'awaiting_payment',
    total: Number(r.total), currency: r.currency, invoice_ref: r.invoice_ref, product_names: r.product_names }]));
}

// ---------- creating orders ----------
async function buildLines(product, qty, addonIds) {
  const q = Math.min(Math.max(parseInt(qty, 10) || 1, 1), 20);
  const lines = [{ product_id: product.id, addon_id: null, kind: 'product', name_ar: product.name_ar,
    name_en: product.name_en, unit_price: money(product.price_amount), qty: q,
    line_total: money(product.price_amount * q) }];
  const wanted = [...new Set((Array.isArray(addonIds) ? addonIds : []).map(Number).filter(Number.isInteger))].slice(0, 20);
  if (wanted.length) {
    const addons = (await query('SELECT * FROM orbit_product_addons WHERE product_id=$1 AND id = ANY($2::bigint[]) ORDER BY sort, id',
      [product.id, wanted])).rows;
    if (addons.length !== wanted.length) fail(400, 'one of the selected addons does not belong to this service');
    for (const a of addons) lines.push({ product_id: product.id, addon_id: a.id, kind: 'addon', name_ar: a.name_ar,
      name_en: a.name_en, unit_price: money(a.price_amount), qty: 1, line_total: money(a.price_amount) });
  }
  return lines;
}
async function insertOrder(db, submissionId, lines, totals, { requirements, converted, actorLabel }) {
  const token = newToken();
  await db.query(`INSERT INTO orbit_orders(submission_id, subtotal, vat_amount, total, currency, vat_rate, requirements, converted, pay_token_hash, pay_token_expires)
    VALUES ($1,$2,$3,$4,'SAR',$5,$6,$7,$8, now() + interval '30 days')`,
  [submissionId, totals.subtotal, totals.vat_amount, totals.total, totals.vat_rate, clean(requirements, 4000), !!converted, hashToken(token)]);
  for (const l of lines) {
    await db.query(`INSERT INTO orbit_order_items(submission_id, product_id, addon_id, kind, name_ar, name_en, unit_price, qty, line_total)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [submissionId, l.product_id, l.addon_id, l.kind, l.name_ar, l.name_en, l.unit_price, l.qty, l.line_total]);
  }
  await db.query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data) VALUES ($1,$2,'order',$3,$4)`,
    [submissionId, actorLabel, converted ? 'حُوّل الاستفسار إلى طلب شراء وأُنشئ رابط دفع للعميل.' : 'طلب شراء جديد بانتظار الدفع.',
      { total: totals.total, currency: 'SAR', converted: !!converted }]);
  return token;
}
const contactOf = (input) => ({ name: clean(input.name, 160), email: clean(input.email, 160), phone: clean(input.phone, 40),
  company: clean(input.company, 160) });
function requireContact(c) {
  if (!c.name) fail(400, 'name is required');
  if (!c.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email)) fail(400, 'a valid email is required');
  if (!c.phone) fail(400, 'phone is required');
}
async function submitToInbox(formKey, data, meta, path) {
  const LD = require('../leads/service');
  const out = await LD.submitForm({ key: formKey, body: data, ip: meta.ip, ua: meta.ua,
    acceptLanguage: meta.acceptLanguage, path, query: meta.query || {}, referrer: meta.referrer, ownHost: meta.ownHost });
  if (!out.ref) fail(400, 'the submission was not accepted');
  const sub = (await query('SELECT id, ref_code, lead_id, data FROM form_submissions WHERE ref_code=$1', [out.ref])).rows[0];
  if (!sub) fail(500, 'submission stored without a reference', 'internal');
  return sub;
}
async function inquiry(input = {}, meta = {}) {
  const c = contactOf(input); requireContact(c);
  const message = clean(input.message, 4000);
  if (!message) fail(400, 'message is required');
  const sub = await submitToInbox('orbit-inquiry',
    { ...c, interest: clean(input.interest, 160) || 'استفسار', message }, meta, input.lang === 'en' ? '/en/inquiry' : '/inquiry');
  return { ok: true, ref: sub.ref_code, kind: 'inquiry' };
}
async function checkout(input = {}, meta = {}) {
  const c = contactOf(input); requireContact(c);
  const product = (await query(`SELECT * FROM orbit_products WHERE slug=$1 AND status='published'`, [String(input.slug || '')])).rows[0];
  if (!product) fail(404, 'service not found or not published', 'not_found');
  const lines = await buildLines(product, input.qty, input.addon_ids);
  const totals = totalsFor(lines, !!product.vat_included);
  if (totals.total <= 0) fail(400, 'this service has no payable price yet');
  const requirements = clean(input.requirements, 4000);
  const sub = await submitToInbox('orbit-order',
    { ...c, interest: product.name_ar, message: requirements || `طلب شراء: ${product.name_ar}` },
    meta, `/checkout/${product.slug}`);
  const existing = await orderBundle(sub.id);
  let token = null;
  if (!existing) token = await tx((db) => insertOrder(db, sub.id, lines, totals, { requirements, converted: false, actorLabel: 'public:checkout' }));
  let paymentUrl = null; let paymentError = null;
  try { paymentUrl = (await createCharge(sub.id, input.lang)).payment_url; }
  catch (e) { paymentError = e.code === 'payment_not_configured' ? 'payment_not_configured' : 'payment_unavailable'; }
  return { ok: true, ref: sub.ref_code, kind: 'purchase', total: totals.total, currency: 'SAR',
    payment_status: 'awaiting_payment', payment_url: paymentUrl, payment_error: paymentError, token };
}

// ---------- Tap payment ----------
async function tapState() {
  const TAP = require('../finance/tap');
  const s = await TAP.raw();
  const mode = s.mode === 'live' ? 'live' : 'test';
  return { TAP, s, mode, enabled: !!s.enabled, secret: TAP.secretOf(s, mode) };
}
async function publicConfig() {
  const t = await tapState().catch(() => ({ enabled: false, mode: 'test', secret: null }));
  return { site_name: 'NX Orbit', blog_url: blogUrl(), payment_enabled: !!(t.enabled && t.secret), payment_mode: t.mode };
}
async function createCharge(submissionId, lang) {
  const { TAP, mode, enabled, secret } = await tapState();
  if (!enabled || !secret) fail(503, 'Tap payments are not enabled yet', 'payment_not_configured');
  const row = (await query(`SELECT o.*, s.ref_code, s.data FROM orbit_orders o JOIN form_submissions s ON s.id=o.submission_id WHERE o.submission_id=$1`,
    [submissionId])).rows[0];
  if (!row) fail(404, 'order not found', 'not_found');
  if (row.paid_at) fail(409, 'this order is already paid', 'already_paid');
  if (['cancelled', 'refunded'].includes(row.fulfillment_status)) fail(409, 'this order is closed', 'conflict');
  const d = row.data || {};
  if (!d.email) fail(400, 'the customer needs an email address for a Tap payment link');
  const [first, ...rest] = String(d.name || 'Customer').trim().split(/\s+/);
  const phone = String(d.phone || '').replace(/\D/g, '');
  const sa = /^(?:966|0)?(5\d{8})$/.exec(phone);
  const body = { amount: Number(row.total), currency: row.currency, threeDSecure: true, save_card: false,
    description: `NX Orbit ${row.ref_code}`.slice(0, 200),
    customer: { first_name: first.slice(0, 60), last_name: rest.join(' ').slice(0, 60) || undefined, email: d.email,
      ...(sa ? { phone: { country_code: '966', number: sa[1] } } : {}) },
    source: { id: 'src_all' },
    reference: { transaction: row.ref_code, order: row.ref_code },
    metadata: { orbit_ref: row.ref_code, hub: 'nx-orbit' },
    redirect: { url: `${siteUrl()}${lang === 'en' ? '/en' : ''}/thanks/${row.ref_code}` },
    post: { url: `${siteUrl()}/api/orbit/payments/webhooks/tap` } };
  const ch = await TAP.tapFetch(secret, 'POST', '/charges', body);
  if (!ch.id || !ch.transaction || !ch.transaction.url) fail(502, 'Tap did not return a payment link', 'gateway_error');
  const pay = (await query(`INSERT INTO orbit_order_payments(submission_id, provider, mode, charge_id, status, amount, currency, payment_url, last_payload, created_by)
    VALUES ($1,'tap',$2,$3,$4,$5,$6,$7,$8,'orbit') RETURNING *`,
  [submissionId, mode, ch.id, ch.status || 'INITIATED', String(row.total), row.currency, ch.transaction.url, ch])).rows[0];
  await query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data) VALUES ($1,'system','payment',$2,$3)`,
    [submissionId, mode === 'test' ? 'أُنشئ رابط دفع تجريبي عبر Tap (لا يؤكد دفعًا).' : 'أُنشئ رابط دفع عبر Tap وبانتظار إتمام العميل.',
      { charge_id: ch.id, mode, amount: Number(row.total) }]);
  return { payment_url: pay.payment_url, charge_id: pay.charge_id, mode };
}
/** Apply the gateway's re-read charge. Returns an outcome string. */
async function applyCharge(payRow, ch) {
  const status = String(ch.status || '').toUpperCase();
  await query('UPDATE orbit_order_payments SET status=$2, last_payload=$3, updated_at=now() WHERE id=$1', [payRow.id, status, ch]);
  const o = (await query('SELECT * FROM orbit_orders WHERE submission_id=$1', [payRow.submission_id])).rows[0];
  if (!o) return 'no_order';
  const note = (body, data) => query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data) VALUES ($1,'webhook:tap','payment',$2,$3)`,
    [payRow.submission_id, body, data]);
  if (status === 'CAPTURED') {
    if (payRow.mode !== 'live') { await note('دفعة تجريبية عبر Tap سُجلت فقط، ولم تؤكد دفع الطلب.', { charge_id: payRow.charge_id, mode: 'test' }); return 'test_captured'; }
    if (o.paid_at) return 'already_paid';
    const { fmtAmount } = require('../finance/tap');
    if (fmtAmount(ch.amount, ch.currency) !== fmtAmount(o.total, o.currency) || String(ch.currency).toUpperCase() !== o.currency) {
      await note('وصل تأكيد دفع بمبلغ لا يطابق إجمالي الطلب، فلم يُعتمد. راجع العملية في Tap.', { charge_id: payRow.charge_id, charged: `${ch.amount} ${ch.currency}`, expected: `${o.total} ${o.currency}` });
      return 'amount_mismatch';
    }
    const invoiceRef = 'ORB-INV-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    await tx(async (db) => {
      await db.query(`UPDATE orbit_orders SET paid_at=now(), invoice_ref=COALESCE(invoice_ref,$2), invoice_issued_at=COALESCE(invoice_issued_at, now()),
          fulfillment_status=CASE WHEN fulfillment_status='awaiting_payment' THEN 'in_progress' ELSE fulfillment_status END, updated_at=now()
        WHERE submission_id=$1 AND paid_at IS NULL`, [payRow.submission_id, invoiceRef]);
      await db.query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data) VALUES ($1,'webhook:tap','payment',$2,$3)`,
        [payRow.submission_id, `تم الدفع عبر Tap (${payRow.charge_id}) وأصبح الطلب قيد التنفيذ.`, { charge_id: payRow.charge_id, amount: Number(o.total), invoice_ref: invoiceRef }]);
      await db.query(`UPDATE form_submissions SET status=CASE WHEN status='new' THEN 'in_progress' ELSE status END, updated_at=now() WHERE id=$1`, [payRow.submission_id]);
    });
    return 'paid';
  }
  if (['FAILED', 'DECLINED', 'CANCELLED', 'ABANDONED', 'VOID', 'TIMEDOUT', 'RESTRICTED', 'UNKNOWN', 'REVERSED'].includes(status)) {
    await note(`لم تكتمل عملية الدفع عبر Tap (${status}). يبقى الطلب بانتظار الدفع ويمكن إرسال رابط جديد.`, { charge_id: payRow.charge_id, status });
    return 'failed';
  }
  return 'status_' + status.toLowerCase();
}

// ---------- customer payment link (converted inquiries, retries) ----------
async function orderRowByRef(ref) {
  return (await query(`SELECT s.id, s.ref_code, s.data, o.* FROM form_submissions s
    LEFT JOIN orbit_orders o ON o.submission_id=s.id WHERE s.ref_code=upper($1) AND s.deleted_at IS NULL`, [String(ref || '')])).rows[0];
}
function checkToken(row, token) {
  if (!row || !row.submission_id) fail(404, 'order not found', 'not_found');
  if (!token || !row.pay_token_hash || hashToken(token) !== row.pay_token_hash) fail(403, 'invalid payment link', 'bad_token');
  if (row.pay_token_expires && new Date(row.pay_token_expires) <= new Date()) fail(410, 'this payment link has expired', 'link_expired');
}
async function orderByToken(ref, token) {
  const row = await orderRowByRef(ref);
  checkToken(row, token);
  const bundle = await orderBundle(row.id);
  return { ok: true, ref: row.ref_code, ...bundle };
}
async function payWithToken(ref, token, lang) {
  const row = await orderRowByRef(ref);
  checkToken(row, token);
  if (row.paid_at) return { ok: true, already_paid: true, ref: row.ref_code };
  const charge = await createCharge(row.id, lang);
  return { ok: true, ref: row.ref_code, ...charge };
}

// ---------- admin order operations ----------
async function convertInquiry(actor, ref, input = {}) {
  requirePerm(actor, 'leads.write');
  const row = await orderRowByRef(ref);
  if (!row) fail(404, 'request not found', 'not_found');
  if (row.submission_id) fail(409, 'this request is already a purchase order', 'already_order');
  const product = (await query('SELECT * FROM orbit_products WHERE slug=$1', [String(input.product_slug || input.slug || '')])).rows[0];
  if (!product) fail(404, 'service not found', 'not_found');
  const lines = await buildLines(product, input.qty, input.addon_ids);
  const totals = totalsFor(lines, !!product.vat_included);
  if (totals.total <= 0) fail(400, 'this service has no payable price yet');
  const token = await tx(async (db) => {
    const t = await insertOrder(db, row.id, lines, totals, { requirements: clean(input.requirements, 4000), converted: true, actorLabel: actor.label });
    await audit(db, actor, 'orbit.order_convert', { entityType: 'request', entityId: row.id, after: { product: product.slug, total: totals.total } });
    return t;
  });
  return { ok: true, ref: row.ref_code, total: totals.total, currency: 'SAR',
    pay_url: `${siteUrl()}/pay-order/${row.ref_code}?token=${token}`,
    order: await orderBundle(row.id) };
}
async function newPaymentLink(actor, ref) {
  requirePerm(actor, 'leads.write');
  const row = await orderRowByRef(ref);
  if (!row || !row.submission_id) fail(404, 'purchase order not found', 'not_found');
  if (row.paid_at) fail(409, 'this order is already paid', 'already_paid');
  const token = newToken();
  await query(`UPDATE orbit_orders SET pay_token_hash=$2, pay_token_expires=now() + interval '30 days', updated_at=now() WHERE submission_id=$1`,
    [row.id, hashToken(token)]);
  await query(`INSERT INTO request_events(submission_id, actor_label, kind, body) VALUES ($1,$2,'payment','أُنشئ رابط دفع جديد للعميل.')`, [row.id, actor.label]);
  return { ok: true, ref: row.ref_code, pay_url: `${siteUrl()}/pay-order/${row.ref_code}?token=${token}` };
}
async function updateOrder(actor, ref, input = {}) {
  requirePerm(actor, 'leads.write');
  const row = await orderRowByRef(ref);
  if (!row || !row.submission_id) fail(404, 'purchase order not found', 'not_found');
  const next = input.fulfillment_status;
  if (next !== undefined && !FULFILLMENT.includes(next)) fail(400, `fulfillment_status must be one of ${FULFILLMENT.join(', ')}`);
  if (next === 'refunded' && !row.paid_at) fail(400, 'only a paid order can be marked refunded');
  if (next === 'in_progress' && !row.paid_at && row.fulfillment_status === 'awaiting_payment' && !input.allow_unpaid) {
    fail(400, 'this order is not paid yet; confirm payment first or pass allow_unpaid');
  }
  await tx(async (db) => {
    await db.query(`UPDATE orbit_orders SET fulfillment_status=COALESCE($2, fulfillment_status),
        delivery_note=CASE WHEN $3::text IS NULL THEN delivery_note ELSE $3 END,
        delivery_url=CASE WHEN $4::text IS NULL THEN delivery_url ELSE $4 END, updated_at=now()
      WHERE submission_id=$1`,
    [row.id, next || null, input.delivery_note === undefined ? null : clean(input.delivery_note, 2000) || '',
      input.delivery_url === undefined ? null : clean(input.delivery_url, 500) || '']);
    if (next && next !== row.fulfillment_status) {
      await db.query(`INSERT INTO request_events(submission_id, actor_label, kind, body, data) VALUES ($1,$2,'order',$3,$4)`,
        [row.id, actor.label, `حالة تنفيذ الطلب: ${FULFILLMENT_AR[next] || next}.`, { from: row.fulfillment_status, to: next }]);
    }
    await audit(db, actor, 'orbit.order_update', { entityType: 'request', entityId: row.id,
      before: { fulfillment_status: row.fulfillment_status }, after: { fulfillment_status: next || row.fulfillment_status } });
  });
  return orderBundle(row.id);
}

module.exports = { FULFILLMENT, FULFILLMENT_AR, publicConfig, catalog, productBySlug, listProducts, saveProduct,
  inquiry, checkout, createCharge, applyCharge, orderByToken, payWithToken, convertInquiry, newPaymentLink,
  updateOrder, orderBundle, orderSummaries, totalsFor, siteUrl, blogUrl };
