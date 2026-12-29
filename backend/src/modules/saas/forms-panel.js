'use strict';
/* Forms panel parity (2026-12-29): the tenant forms page is the super-admin
 * forms page (modules/forms/service + admin viewForms/viewForm), tenant-
 * scoped. Same shapes under /api/app/forms*: list with field_types /
 * lead_keys / field_schema / settings_schema, create (POST), read and
 * versioned save by key (PUT with expected_version -> 409 version_conflict,
 * exactly like admin), archive. Named tenant additions the admin page does
 * not need: activate (admin reactivates by saving), preview, the replies
 * list, and public_url — the form's page on the tenant's own storefront
 * (/{username}/forms/{key}), whose submissions land as a request + lead
 * inside this tenant only (leads/service submitForm with tenantId).
 *
 * Key isolation: the tenant sees and shares a plain slug (tenant_key,
 * migration 079); the stored forms.key is prefixed t<tenant>-<slug>, so a
 * tenant key can never collide with a platform form or another tenant's
 * form, and the same slug at two tenants is two separate forms. Every
 * query carries tenant_id; a foreign key/id answers 404. The forms module
 * gates the surface: locked modules stay visible with an upgrade path and
 * the API refuses with 403 upgrade_required. Writing is owner/admin, like
 * the old tenant surface; staff read.
 *
 * Named super-admin exclusions: the landing-page form standard
 * (landing_standard) and lead_form section binding are platform landing
 * machinery; a tenant form binds to the tenant's page by its public_url.
 * The shared orbit-inquiry form is platform-owned and is not listed or
 * editable here; its replies live in the requests inbox. */
const { query, tx } = require('../../db/pool');
const S = require('./service');
const FM = require('../forms/service');
const { FORMATS } = require('../../core/schema');

const notFound = () => S.fail(404, 'form not found', 'not_found');
const gate = (req) => S.assertModule(req.ent, 'forms');
const manager = (req) => {
  if (!['owner', 'admin'].includes(req.tenantUser.role)) {
    S.fail(403, 'this section is for the business owner and admins', 'forbidden_role');
  }
};
const actorOf = (req) => `tenant:${req.tenantUser.email}`;
const internalKey = (tenantId, slug) => `t${tenantId}-${slug}`;
const slugOfRow = (f) => f.tenant_key
  || String(f.key).replace(new RegExp(`^t${f.tenant_id}-`), '');

/* Forms saved by the pre-parity thin editor stored select options as plain
 * strings; present them in the admin option shape ({value,label}) so the
 * schema editor round-trips them instead of dropping them on save. */
function normalizeFields(fields) {
  return (Array.isArray(fields) ? fields : []).map((f) => {
    if (!f || typeof f !== 'object') return f;
    const out = { ...f };
    if (Array.isArray(f.options)) {
      out.options = f.options.map((o, i) => (o && typeof o === 'object'
        ? o
        : { value: `option_${i + 1}`, label: String(o) }));
    }
    return out;
  });
}

function present(req, f) {
  const key = slugOfRow(f);
  return { id: Number(f.id), key, name: f.name, lang: f.lang,
    fields: normalizeFields(f.fields), settings: f.settings || {},
    status: f.status, version: f.version, updated_at: f.updated_at,
    ...(f.submissions != null ? { submissions: Number(f.submissions) } : {}),
    public_url: `${S.storefrontUrl(req.tenant)}/forms/${key}` };
}

/* Resolve :key inside this tenant only. A purely numeric segment that is
 * not one of the tenant's slugs falls back to the tenant's own form id, so
 * pre-parity #/forms/<id> reply links keep working; a slug always wins. */
async function rowByKey(db, req, key, { forUpdate = false } = {}) {
  const slug = String(key || '');
  let row = (await db.query(
    `SELECT * FROM forms WHERE tenant_id=$1 AND tenant_key=$2${forUpdate ? ' FOR UPDATE' : ''}`,
    [req.tenant.id, slug])).rows[0];
  if (!row && /^\d+$/.test(slug)) {
    row = (await db.query(
      `SELECT * FROM forms WHERE tenant_id=$1 AND id=$2${forUpdate ? ' FOR UPDATE' : ''}`,
      [req.tenant.id, Number(slug)])).rows[0];
  }
  if (!row) notFound();
  return row;
}

async function list(req) {
  const { rows } = await query(
    `SELECT f.*, (SELECT count(*) FROM form_submissions s
                    WHERE s.form_id=f.id AND s.tenant_id=$1
                      AND NOT s.is_spam AND s.deleted_at IS NULL) AS submissions
       FROM forms f WHERE f.tenant_id=$1 ORDER BY f.updated_at DESC`,
    [req.tenant.id]);
  return { ok: true, items: rows.map((f) => present(req, f)),
    field_types: FM.TYPES, lead_keys: FM.LEAD_KEYS,
    field_schema: FM.FIELD, settings_schema: FM.SETTINGS };
}

/* Admin saveForm semantics, tenant-scoped: POST creates (or re-saves the
 * tenant's own form with that slug, new version, back to active); PUT by
 * key does the same with expected_version guarding the version the editor
 * loaded. Validation is the admin checkDefinition, unchanged. */
async function save(req, input = {}, keyParam) {
  const key = keyParam != null ? String(keyParam) : input.key;
  const { name, lang = 'ar', fields, settings = {} } = input;
  if (!FORMATS.slug(key || '')) {
    S.fail(400, 'key must be lowercase-hyphenated, e.g. demo-request', 'bad_request');
  }
  if (!name) S.fail(400, 'name is required', 'bad_request');
  if (!['ar', 'en'].includes(lang)) S.fail(400, 'lang must be ar or en', 'bad_request');
  FM.checkDefinition(fields, settings);
  return tx(async (db) => {
    const before = (await db.query(
      'SELECT * FROM forms WHERE tenant_id=$1 AND tenant_key=$2 FOR UPDATE',
      [req.tenant.id, key])).rows[0];
    if (before && input.expected_version != null
        && Number(input.expected_version) !== before.version) {
      S.fail(409, `version conflict: form is at version ${before.version}`,
        'version_conflict');
    }
    let row;
    if (before) {
      row = (await db.query(
        `UPDATE forms SET name=$3, lang=$4, fields=$5, settings=$6,
           status='active', version=version+1, updated_at=now()
          WHERE tenant_id=$1 AND id=$2 RETURNING *`,
        [req.tenant.id, before.id, String(name).slice(0, 120), lang,
         JSON.stringify(fields), settings])).rows[0];
    } else {
      /* The internal key is prefixed with this tenant's id, so the only
       * possible clash is a platform form literally named t<id>-<slug>;
       * never overwrite it — the slug is refused honestly instead. */
      row = (await db.query(
        `INSERT INTO forms(tenant_id, tenant_key, key, name, lang, fields,
           settings, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (key) DO NOTHING RETURNING *`,
        [req.tenant.id, key, internalKey(req.tenant.id, key),
         String(name).slice(0, 120), lang, JSON.stringify(fields), settings,
         actorOf(req)])).rows[0];
      if (!row) S.fail(409, 'a form with this key already exists', 'slug_taken');
    }
    await S.auditSaas(db, actorOf(req), req.tenant.id,
      before ? 'form.update' : 'form.create',
      { form_id: Number(row.id), key, version: row.version });
    return { ok: true, ...present(req, row) };
  });
}

async function setStatus(req, key, status) {
  return tx(async (db) => {
    const before = await rowByKey(db, req, key, { forUpdate: true });
    const row = (await db.query(
      `UPDATE forms SET status=$3, updated_at=now()
        WHERE tenant_id=$1 AND id=$2 RETURNING *`,
      [req.tenant.id, before.id, status])).rows[0];
    await S.auditSaas(db, actorOf(req), req.tenant.id,
      status === 'archived' ? 'form.archive' : 'form.activate',
      { form_id: Number(row.id), key: slugOfRow(row) });
    return { ok: true, ...present(req, row) };
  });
}

async function submissions(req, key) {
  const form = await rowByKey({ query }, req, key);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 200);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  const total = Number((await query(
    `SELECT count(*) FROM form_submissions
      WHERE tenant_id=$1 AND form_id=$2 AND deleted_at IS NULL`,
    [req.tenant.id, form.id])).rows[0].count);
  const rows = (await query(
    `SELECT s.id, s.ref_code, s.status, s.form_version, s.data, s.consent,
            s.is_spam, s.lead_id, l.ref_code AS lead_ref, s.source_path,
            s.created_at
       FROM form_submissions s
       LEFT JOIN hub_leads l ON l.id=s.lead_id AND l.tenant_id=s.tenant_id
      WHERE s.tenant_id=$1 AND s.form_id=$2 AND s.deleted_at IS NULL
      ORDER BY s.created_at DESC LIMIT $3 OFFSET $4`,
    [req.tenant.id, form.id, limit, offset])).rows;
  return { ok: true, form: present(req, form), total,
    items: rows.map((r) => ({ id: Number(r.id), ref_code: r.ref_code,
      status: r.status, form_version: r.form_version, data: r.data || {},
      consent: r.consent || {}, is_spam: !!r.is_spam,
      lead_id: r.lead_id && Number(r.lead_id), lead_ref: r.lead_ref || null,
      source_path: r.source_path, created_at: r.created_at })) };
}

function mount(app, A) {
  app.get('/forms', A(async (req) => { gate(req); return list(req); }));
  app.post('/forms', A(async (req) => {
    gate(req); manager(req); return save(req, req.body || {});
  }));
  app.get('/forms/:key', A(async (req) => {
    gate(req);
    const row = await rowByKey({ query }, req, req.params.key);
    return { ok: true, ...present(req, row) };
  }));
  app.put('/forms/:key', A(async (req) => {
    gate(req); manager(req);
    return save(req, req.body || {}, req.params.key);
  }));
  app.post('/forms/:key/archive', A(async (req) => {
    gate(req); manager(req);
    return setStatus(req, req.params.key, 'archived');
  }));
  app.post('/forms/:key/activate', A(async (req) => {
    gate(req); manager(req);
    return setStatus(req, req.params.key, 'active');
  }));
  app.get('/forms/:key/submissions', A(async (req) => {
    gate(req); return submissions(req, req.params.key);
  }));
  /* Preview definition: exactly what the tenant's public page renders,
   * plus the shareable URL. The panel renders it in place; the public
   * page serves the same definition to visitors. */
  app.get('/forms/:key/preview', A(async (req) => {
    gate(req);
    const row = await rowByKey({ query }, req, req.params.key);
    const item = present(req, row);
    return { ok: true, item, public_url: item.public_url };
  }));
}

/* ---------- public tenant form (the tenant's own page) ---------- */
/* Resolve a visitor-facing form: this tenant's active form by slug only.
 * Platform/shared forms and other tenants' forms answer 404 here, and an
 * archived form disappears from the page exactly like admin archive. */
async function publicForm(tenant, key) {
  if (!tenant || S.isPlatform(tenant)) notFound();
  const row = (await query(
    `SELECT * FROM forms WHERE tenant_id=$1 AND tenant_key=$2 AND status='active'`,
    [tenant.id, String(key || '')])).rows[0];
  if (!row) notFound();
  const settings = row.settings || {};
  return { row, item: { key: slugOfRow(row), name: row.name, lang: row.lang,
    fields: normalizeFields(row.fields),
    settings: { submit_label: settings.submit_label || null,
      success_title: settings.success_title || null,
      success_message: settings.success_message || null } } };
}

/* A visitor submission goes through the one intake (leads/service
 * submitForm): validated against the form definition, stored first, then
 * a request + lead inside this tenant only — dedupe/customer match never
 * sees another business. Spam/idempotency/consent behave as admin forms. */
async function submitPublicForm(tenant, key, body, meta = {}) {
  const { row } = await publicForm(tenant, key);
  const LD = require('../leads/service');
  const out = await LD.submitForm({ key: row.key, body: body || {},
    ip: meta.ip, ua: meta.ua, tenantId: tenant.id,
    acceptLanguage: meta.acceptLanguage,
    path: `/${tenant.slug}/forms/${slugOfRow(row)}`,
    query: meta.query || {}, referrer: meta.referrer, ownHost: meta.ownHost,
    idempotencyKey: meta.idempotencyKey || null });
  if (out.ref && meta.ref) {
    const sub = (await query(
      'SELECT id FROM form_submissions WHERE ref_code=$1 AND tenant_id=$2',
      [out.ref, tenant.id])).rows[0];
    if (sub) {
      await require('../orbit/service').recordReferral(
        tenant.id, sub.id, meta.ref, 0).catch(() => null);
    }
  }
  return { ok: true, ref: out.ref || null, message: out.message,
    redirect: out.redirect || null };
}

module.exports = { mount, publicForm, submitPublicForm, present, normalizeFields };
