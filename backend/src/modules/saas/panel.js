'use strict';
/* Subscriber panel surfaces beyond the catalogue: overview statistics,
 * blog, content calendar, social, media library, customers & leads,
 * finance, affiliate partners, tracking links, campaigns, verification,
 * assistant (MCP) connections, team/domain/billing settings and the
 * tenant audit log. Mounted on the /api/app router from ./routes, which
 * owns session auth; every handler here scopes by req.tenant.id and a
 * foreign id answers 404. Module surfaces assert their entitlement
 * server-side: locked modules are visible in the panel with an upgrade
 * prompt, and the API refuses with 403 upgrade_required.
 *
 * Shared tables are reused with tenant_id (migration 070): content_items
 * for blog/calendar/social, media_assets, hub_leads/customers, invoices,
 * affiliate_profiles/codes, tracking_links, campaigns, visits and the
 * verify_* tables. No divergent copies. */
const crypto = require('crypto');
const { query, tx } = require('../../db/pool');
const S = require('./service');
const B = require('./billing');
const ACC = require('./accounts');

const idOf = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const notFound = (what) => S.fail(404, `${what} not found`, 'not_found');
const gate = (req, module) => S.assertModule(req.ent, module);
const slugOf = (v) => {
  const slug = S.clean(v, 80);
  if (!slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) S.fail(400, 'slug must be lowercase-hyphenated');
  return slug;
};
const httpsUrl = (v, max = 600) => {
  const u = S.clean(v, max);
  if (!u) return null;
  try { const p = new URL(u); return p.protocol === 'https:' ? p.href : null; }
  catch (_) { return null; }
};
// Staff run day-to-day operations; money, team, domain, tokens and store
// payment keys belong to owner/admin.
function requireManager(req) {
  if (!['owner', 'admin'].includes(req.tenantUser.role)) {
    S.fail(403, 'this section is for the business owner and admins', 'forbidden_role');
  }
}
// Audit coverage for panel mutations (migration 091 shape): every basic
// tenant operation in this file lands in saas_audit with entity + channel.
const auditTenant = (req, action, entityType, entityId, detail = {}) =>
  S.auditSaas({ query }, `tenant:${req.tenantUser.email}`, req.tenant.id, action,
    { ...detail, entity_type: entityType, entity_id: entityId });
function requireOwner(req) {
  if (req.tenantUser.role !== 'owner') {
    S.fail(403, 'only the business owner can do this', 'forbidden_role');
  }
}

function mount(app, A) {
  // ---------- overview (super-admin overview, tenant-scoped) ----------
  app.get('/overview', A(async (req) => overview(req)));
  app.get('/analytics', A(async (req) => { gate(req, 'analytics'); return analytics(req); }));

  // ---------- blog ----------
  app.get('/blog', A(async (req) => {
    gate(req, 'blog');
    const rows = (await query(
      `SELECT * FROM content_items WHERE tenant_id=$1 AND stream='blog' AND kind='article'
         AND status <> 'cancelled' ORDER BY COALESCE(publish_at, created_at) DESC LIMIT 200`,
      [req.tenant.id])).rows;
    return { ok: true, items: rows.map(presentArticle),
      blog_url: `${S.storefrontUrl(req.tenant)}/blog` };
  }));
  app.get('/blog/:id', A(async (req) => {
    gate(req, 'blog');
    const row = idOf(req.params.id) && (await query(
      `SELECT * FROM content_items WHERE tenant_id=$1 AND id=$2 AND stream='blog' AND kind='article'`,
      [req.tenant.id, idOf(req.params.id)])).rows[0];
    if (!row) notFound('article');
    return { ok: true, item: presentArticle(row) };
  }));
  app.put('/blog', A(async (req) => {
    gate(req, 'blog');
    const b = req.body || {};
    const title = S.clean(b.title, 300);
    if (!title) S.fail(400, 'title is required');
    const slug = slugOf(b.slug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
    const statusIn = ['draft', 'published', 'scheduled'].includes(b.status) ? b.status : 'draft';
    const publishAt = b.publish_at && !Number.isNaN(Date.parse(b.publish_at))
      ? new Date(b.publish_at) : null;
    if (statusIn === 'scheduled' && !publishAt) S.fail(400, 'scheduled articles need publish_at');
    const status = statusIn === 'draft' ? 'planned' : statusIn;
    const data = { body_ar: S.clean(b.body_ar, 60000) || '', body_en: S.clean(b.body_en, 60000) || '',
      excerpt_ar: S.clean(b.excerpt_ar, 600) || '', excerpt_en: S.clean(b.excerpt_en, 600) || '',
      title_en: S.clean(b.title_en, 300) || '', category: S.clean(b.category, 80) || '',
      cover_url: httpsUrl(b.cover_url) || '' };
    if (status === 'published' && !data.body_ar && !data.body_en) {
      S.fail(400, 'a published article needs a body');
    }
    const wantedId = b.id == null ? null : idOf(b.id);
    if (b.id != null && !wantedId) notFound('article');
    const usage = await S.usageFor(req.tenant.id);
    return tx(async (db) => {
      let row;
      if (wantedId) {
        row = (await db.query(
          `UPDATE content_items SET title=$3, slug=$4, status=$5, publish_at=$6,
             planned_for=COALESCE($7::date, planned_for), text=$8, data=$9, updated_at=now()
            WHERE tenant_id=$1 AND id=$2 AND stream='blog' AND kind='article' RETURNING *`,
          [req.tenant.id, wantedId, title, slug, status,
           status === 'published' ? (publishAt || new Date()) : publishAt,
           /^\d{4}-\d{2}-\d{2}$/.test(String(b.planned_for || '')) ? b.planned_for : null,
           data.excerpt_ar || null, data])).rows[0];
        if (!row) notFound('article');
      } else {
        S.assertLimit(req.ent, usage, 'content_items');
        const clash = (await db.query(
          `SELECT id FROM content_items WHERE tenant_id=$1 AND slug=$2 AND kind='article'
             AND status <> 'cancelled'`, [req.tenant.id, slug])).rows[0];
        if (clash) S.fail(409, 'an article with this slug already exists', 'slug_taken');
        row = (await db.query(
          `INSERT INTO content_items(tenant_id, stream, kind, status, title, slug, publish_at,
             planned_for, text, data, created_by)
           VALUES ($1,'blog','article',$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
          [req.tenant.id, status, title, slug,
           status === 'published' ? (publishAt || new Date()) : publishAt,
           /^\d{4}-\d{2}-\d{2}$/.test(String(b.planned_for || '')) ? b.planned_for : null,
           data.excerpt_ar || null, data, `tenant:${req.tenantUser.email}`])).rows[0];
      }
      await S.auditSaas(db, `tenant:${req.tenantUser.email}`, req.tenant.id,
        wantedId ? 'blog.update' : 'blog.create',
        { entity_type: 'content_item', entity_id: row.id,
          after: { title: row.title, slug: row.slug, status: row.status } });
      return { ok: true, item: presentArticle(row) };
    });
  }));
  app.delete('/blog/:id', A(async (req) => {
    gate(req, 'blog');
    const row = (await query(
      `UPDATE content_items SET status='cancelled', updated_at=now()
        WHERE tenant_id=$1 AND id=$2 AND stream='blog' AND kind='article'
          AND status <> 'cancelled' RETURNING id`,
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!row) notFound('article');
    await auditTenant(req, 'blog.delete', 'content_item', row.id);
    return { ok: true };
  }));

  // ---------- content calendar ----------
  app.get('/calendar', A(async (req) => {
    gate(req, 'content-calendar');
    const rows = (await query(
      `SELECT * FROM content_items WHERE tenant_id=$1 AND status <> 'cancelled'
        ORDER BY COALESCE(planned_for, publish_at::date, created_at::date), id LIMIT 300`,
      [req.tenant.id])).rows;
    const byDay = {};
    for (const r of rows) {
      const day = String(r.planned_for || (r.publish_at && r.publish_at.toISOString().slice(0, 10))
        || r.created_at.toISOString().slice(0, 10)).slice(0, 10);
      (byDay[day] = byDay[day] || []).push(presentContent(r));
    }
    return { ok: true, items: rows.map(presentContent), by_day: byDay };
  }));

  // ---------- social ----------
  app.get('/social', A(async (req) => {
    gate(req, 'social');
    const accounts = (await query(
      'SELECT * FROM saas_tenant_social_accounts WHERE tenant_id=$1 ORDER BY platform, id',
      [req.tenant.id])).rows;
    const posts = (await query(
      `SELECT * FROM content_items WHERE tenant_id=$1 AND stream='social' AND kind='post'
         AND status <> 'cancelled' ORDER BY COALESCE(publish_at, created_at) DESC LIMIT 200`,
      [req.tenant.id])).rows;
    return { ok: true,
      accounts: accounts.map(a => ({ id: Number(a.id), platform: a.platform, handle: a.handle,
        url: a.url, status: a.status })),
      posts: posts.map(presentContent),
      publishing_note_ar: 'المنشورات هنا تُخطَّط وتُجدول داخل لوحتك؛ النشر الفعلي على حساباتك يتم منك أو من أداة النشر التي تربطها، ولا ندّعي نشرًا تلقائيًا غير مربوط.' };
  }));
  app.put('/social/accounts', A(async (req) => {
    gate(req, 'social');
    const b = req.body || {};
    const platformIn = b.platform === 'x' ? 'twitter' : b.platform;
    const platform = ['twitter', 'instagram', 'tiktok', 'snapchat', 'linkedin', 'youtube',
      'facebook', 'threads', 'whatsapp', 'other'].includes(platformIn) ? platformIn : null;
    if (!platform) S.fail(400, 'platform is required');
    const handle = S.clean(b.handle, 80);
    if (!handle) S.fail(400, 'handle is required');
    const row = (await query(
      `INSERT INTO saas_tenant_social_accounts(tenant_id, platform, handle, url, status)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (tenant_id, platform, handle) DO UPDATE SET url=$4, status=$5, updated_at=now()
       RETURNING *`,
      [req.tenant.id, platform, handle, httpsUrl(b.url),
       b.status === 'paused' ? 'paused' : 'active'])).rows[0];
    await auditTenant(req, 'social.account_save', 'social_account', row.id,
      { after: { platform: row.platform, handle: row.handle, status: row.status } });
    return { ok: true, item: { id: Number(row.id), platform: row.platform,
      handle: row.handle, url: row.url, status: row.status } };
  }));
  app.delete('/social/accounts/:id', A(async (req) => {
    gate(req, 'social');
    const row = (await query(
      'DELETE FROM saas_tenant_social_accounts WHERE tenant_id=$1 AND id=$2 RETURNING id',
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!row) notFound('social account');
    await auditTenant(req, 'social.account_delete', 'social_account', row.id);
    return { ok: true };
  }));
  app.put('/social/posts', A(async (req) => {
    gate(req, 'social');
    const b = req.body || {};
    const text = S.clean(b.text, 6000);
    if (!text) S.fail(400, 'post text is required');
    const channel = S.clean(b.channel, 40) || 'x';
    const publishAt = b.publish_at && !Number.isNaN(Date.parse(b.publish_at))
      ? new Date(b.publish_at) : null;
    const status = ['planned', 'scheduled', 'published'].includes(b.status)
      ? b.status : (publishAt ? 'scheduled' : 'planned');
    const wantedId = b.id == null ? null : idOf(b.id);
    if (b.id != null && !wantedId) notFound('post');
    const usage = await S.usageFor(req.tenant.id);
    return tx(async (db) => {
      let row;
      if (wantedId) {
        row = (await db.query(
          `UPDATE content_items SET title=$3, text=$4, channel=$5, status=$6, publish_at=$7,
             planned_for=COALESCE($8::date, planned_for), updated_at=now()
            WHERE tenant_id=$1 AND id=$2 AND stream='social' AND kind='post' RETURNING *`,
          [req.tenant.id, wantedId, text.slice(0, 120), text, channel, status, publishAt,
           /^\d{4}-\d{2}-\d{2}$/.test(String(b.planned_for || '')) ? b.planned_for : null])).rows[0];
        if (!row) notFound('post');
      } else {
        S.assertLimit(req.ent, usage, 'content_items');
        row = (await db.query(
          `INSERT INTO content_items(tenant_id, stream, kind, status, title, text, channel,
             publish_at, planned_for, data, created_by)
           VALUES ($1,'social','post',$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
          [req.tenant.id, status, text.slice(0, 120), text, channel, publishAt,
           /^\d{4}-\d{2}-\d{2}$/.test(String(b.planned_for || '')) ? b.planned_for : null,
           S.sanitizeJsonObject(b.data || {}, { name: 'data' }),
           `tenant:${req.tenantUser.email}`])).rows[0];
      }
      await S.auditSaas(db, `tenant:${req.tenantUser.email}`, req.tenant.id,
        wantedId ? 'social.post_update' : 'social.post_create',
        { entity_type: 'content_item', entity_id: row.id,
          after: { channel: row.channel, status: row.status } });
      return { ok: true, item: presentContent(row) };
    });
  }));
  app.delete('/social/posts/:id', A(async (req) => {
    gate(req, 'social');
    const row = (await query(
      `UPDATE content_items SET status='cancelled', updated_at=now()
        WHERE tenant_id=$1 AND id=$2 AND stream='social' AND kind='post'
          AND status <> 'cancelled' RETURNING id`,
      [req.tenant.id, idOf(req.params.id) || 0])).rows[0];
    if (!row) notFound('post');
    await auditTenant(req, 'social.post_delete', 'content_item', row.id);
    return { ok: true };
  }));

  // ---------- media library ----------
  app.get('/media', A(async (req) => {
    gate(req, 'media');
    const rows = (await query(
      `SELECT * FROM media_assets WHERE tenant_id=$1 AND deleted_at IS NULL
        ORDER BY created_at DESC LIMIT 200`, [req.tenant.id])).rows;
    const storage = await require('../media/storage').isReady().catch(() => false);
    return { ok: true, items: rows.map(presentMedia), upload_ready: !!storage,
      upload_note_ar: storage ? null
        : 'رفع الملفات المباشر غير مهيأ من إدارة المنصة حاليًا؛ يمكنك إضافة الصور والمقاطع برابطها المباشر.' };
  }));
  app.put('/media', A(async (req) => {
    gate(req, 'media');
    const b = req.body || {};
    const usage = await S.usageFor(req.tenant.id);
    if (b.data) { // base64 upload through the shared R2 storage, then re-scope
      S.assertLimit(req.ent, usage, 'media_items');
      const storage = require('../media/storage');
      if (!(await storage.isReady().catch(() => false))) {
        S.fail(503, 'file upload storage is not configured yet; add media by URL instead',
          'storage_not_configured');
      }
      const actor = { label: `tenant:${req.tenantUser.email}`, channel: 'tenant',
        permissions: new Set(['media.write']), roles: [], tenant_id: req.tenant.id };
      const row = await storage.uploadBase64(actor, { data: b.data,
        filename: S.clean(b.filename, 160) || 'upload', content_type: b.content_type,
        alt_ar: S.clean(b.alt_ar, 300), alt_en: S.clean(b.alt_en, 300),
        folder: `tenants/${req.tenant.slug}` });
      const scoped = (await query(
        'UPDATE media_assets SET tenant_id=$2 WHERE id=$1 RETURNING *',
        [row.id, req.tenant.id])).rows[0];
      await auditTenant(req, 'media.upload', 'media_asset', row.id);
      return { ok: true, item: presentMedia(scoped || row) };
    }
    const url = httpsUrl(b.url, 800);
    if (!url) S.fail(400, 'a valid https media URL is required');
    const kind = ['image', 'video', 'document'].includes(b.kind) ? b.kind : 'image';
    const existing = (await query(
      'SELECT * FROM media_assets WHERE tenant_id=$1 AND url=$2', [req.tenant.id, url])).rows[0];
    if (!existing) S.assertLimit(req.ent, usage, 'media_items');
    const row = (await query(
      `INSERT INTO media_assets(tenant_id, url, kind, alt_ar, alt_en, source, created_by, approved)
       VALUES ($1,$2,$3,$4,$5,'tenant-url',$6,true)
       ON CONFLICT (tenant_id, url) DO UPDATE SET alt_ar=COALESCE($4, media_assets.alt_ar),
         alt_en=COALESCE($5, media_assets.alt_en), deleted_at=NULL RETURNING *`,
      [req.tenant.id, url, kind, S.clean(b.alt_ar, 300), S.clean(b.alt_en, 300),
       `tenant:${req.tenantUser.email}`])).rows[0];
    await auditTenant(req, 'media.save', 'media_asset', row.id,
      { after: { kind: row.kind, url: row.url } });
    return { ok: true, item: presentMedia(row) };
  }));
  app.delete('/media/:id', A(async (req) => {
    gate(req, 'media');
    const row = (await query(
      `UPDATE media_assets SET deleted_at=now(), deleted_by=$3
        WHERE tenant_id=$1 AND id=$2 AND deleted_at IS NULL RETURNING id`,
      [req.tenant.id, idOf(req.params.id) || 0, `tenant:${req.tenantUser.email}`])).rows[0];
    if (!row) notFound('media item');
    await auditTenant(req, 'media.delete', 'media_asset', row.id);
    return { ok: true };
  }));

  // ---------- leads (legacy thin list; customers live in
  // ./customers-panel, leads pipeline in ./leads-panel) ----------
  app.get('/leads', A(async (req) => {
    gate(req, 'customers');
    const rows = (await query(
      `SELECT * FROM hub_leads WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 200`,
      [req.tenant.id])).rows;
    const inquiries = (await query(
      `SELECT s.id, s.ref_code, s.status, s.data, s.created_at, f.key AS form_key
         FROM form_submissions s JOIN forms f ON f.id=s.form_id
        WHERE s.tenant_id=$1 AND s.deleted_at IS NULL
        ORDER BY s.created_at DESC LIMIT 200`, [req.tenant.id])).rows;
    return { ok: true, items: rows.map(presentLead),
      requests: inquiries.map(r => ({ id: Number(r.id), ref_code: r.ref_code,
        status: r.status, form_key: r.form_key, name: r.data && r.data.name,
        email: r.data && r.data.email, phone: r.data && r.data.phone,
        interest: r.data && r.data.interest, message: r.data && r.data.message,
        created_at: r.created_at })) };
  }));
  app.put('/leads', A(async (req) => {
    gate(req, 'customers');
    const b = req.body || {};
    const wantedId = b.id == null ? null : idOf(b.id);
    const status = ['new', 'contacted', 'qualified', 'unqualified', 'converted', 'lost', 'spam']
      .includes(b.status) ? b.status : null;
    if (wantedId) {
      const row = (await query(
        `UPDATE hub_leads SET status=COALESCE($3, status), name=COALESCE($4, name),
           email=COALESCE($5, email), phone=COALESCE($6, phone),
           company=COALESCE($7, company), interest=COALESCE($8, interest),
           message=COALESCE($9, message), updated_at=now()
          WHERE tenant_id=$1 AND id=$2 RETURNING *`,
        [req.tenant.id, wantedId, status, S.clean(b.name, 160), S.clean(b.email, 200),
         S.clean(b.phone, 40), S.clean(b.company, 160), S.clean(b.interest, 200),
         S.clean(b.message, 4000)])).rows[0];
      if (!row) notFound('lead');
      await auditTenant(req, 'lead.update', 'lead', row.id,
        { after: { status: row.status } });
      return { ok: true, item: presentLead(row) };
    }
    const name = S.clean(b.name, 160);
    if (!name) S.fail(400, 'name is required');
    const ref = 'ORB-L-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const row = (await query(
      `INSERT INTO hub_leads(tenant_id, ref_code, source, status, name, email, phone,
         company, interest, message, created_by)
       VALUES ($1,$2,'manual',$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [req.tenant.id, ref, status || 'new', name, S.clean(b.email, 200),
       S.clean(b.phone, 40), S.clean(b.company, 160), S.clean(b.interest, 200),
       S.clean(b.message, 4000), `tenant:${req.tenantUser.email}`])).rows[0];
    await auditTenant(req, 'lead.create', 'lead', row.id,
      { after: { ref_code: row.ref_code, status: row.status } });
    return { ok: true, item: presentLead(row) };
  }));
  // Request status + order fulfilment live in ./requests-panel (admin inbox parity).
  const bookingStatus = async (req) => {
    gate(req, 'bookings');
    const status = ['confirmed', 'cancelled', 'attended', 'no_show']
      .includes((req.body || {}).status) ? req.body.status : null;
    if (!status) S.fail(400, 'valid status is required');
    const row = (await query(
      `UPDATE orbit_bookings SET status=$3, updated_at=now()
        WHERE tenant_id=$1 AND id=$2 RETURNING id, status`,
      [req.tenant.id, idOf(req.params.id) || 0, status])).rows[0];
    if (!row) notFound('booking');
    await auditTenant(req, 'booking.status', 'booking', row.id,
      { after: { status: row.status } });
    return { ok: true, id: Number(row.id), status: row.status };
  };
  app.put('/bookings/:id/status', A(bookingStatus));
  app.patch('/bookings/:id', A(bookingStatus));

  // Finance lives in finance-panel.js (admin-shape, tenant-scoped):
  // summary, invoices & entries, payments, commissions, payouts.

  // ---------- affiliate partners ----------
  app.get('/affiliates', A(async (req) => {
    gate(req, 'affiliate');
    const partners = (await query(
      `SELECT p.*, c.code,
         (SELECT count(*)::int FROM saas_tenant_referrals r WHERE r.profile_id=p.id) AS referrals_count,
         (SELECT coalesce(sum(r.commission_amount),0)::float FROM saas_tenant_referrals r
           WHERE r.profile_id=p.id AND r.status IN ('pending','approved')) AS commission_due,
         (SELECT coalesce(sum(r.commission_amount),0)::float FROM saas_tenant_referrals r
           WHERE r.profile_id=p.id AND r.status='paid') AS commission_paid
       FROM affiliate_profiles p
       LEFT JOIN affiliate_codes c ON c.profile_id=p.id AND c.status='active'
       WHERE p.tenant_id=$1 ORDER BY p.created_at DESC LIMIT 200`, [req.tenant.id])).rows;
    const referrals = (await query(
      `SELECT r.*, p.display_name AS partner_name, s.ref_code
         FROM saas_tenant_referrals r
         JOIN affiliate_profiles p ON p.id=r.profile_id
         LEFT JOIN form_submissions s ON s.id=r.submission_id
        WHERE r.tenant_id=$1 ORDER BY r.created_at DESC LIMIT 200`, [req.tenant.id])).rows;
    const settings = (req.tenant.settings || {}).affiliate || {};
    return { ok: true,
      commission_rate: Number(settings.commission_rate || 10),
      partners: partners.map(p => ({ id: Number(p.id), display_name: p.display_name,
        status: p.status, code: p.code,
        link: p.code ? `${S.storefrontUrl(req.tenant)}/?ref=${p.code}` : null,
        referrals_count: p.referrals_count, commission_due: p.commission_due,
        commission_paid: p.commission_paid, created_at: p.created_at })),
      referrals: referrals.map(r => ({ id: Number(r.id), partner_name: r.partner_name,
        code: r.code, ref_code: r.ref_code, order_total: Number(r.order_total),
        commission_rate: Number(r.commission_rate),
        commission_amount: Number(r.commission_amount), status: r.status,
        created_at: r.created_at })) };
  }));
  app.put('/affiliates', A(async (req) => {
    gate(req, 'affiliate'); requireManager(req);
    const b = req.body || {};
    if (b.commission_rate !== undefined && !b.display_name) {
      const rate = Math.min(100, Math.max(0, Number(b.commission_rate) || 0));
      const settings = { ...(req.tenant.settings || {}),
        affiliate: { ...((req.tenant.settings || {}).affiliate || {}), commission_rate: rate } };
      await query('UPDATE saas_tenants SET settings=$2, updated_at=now() WHERE id=$1',
        [req.tenant.id, settings]);
      await auditTenant(req, 'affiliate.commission_rate', 'settings', 'affiliate',
        { after: { commission_rate: rate } });
      return { ok: true, commission_rate: rate };
    }
    const name = S.clean(b.display_name, 160);
    if (!name) S.fail(400, 'display_name is required');
    const wantedId = b.id == null ? null : idOf(b.id);
    const status = ['pending_approval', 'active', 'suspended', 'rejected', 'closed']
      .includes(b.status) ? b.status : 'active';
    const usage = await S.usageFor(req.tenant.id);
    return tx(async (db) => {
      let partner;
      if (wantedId) {
        partner = (await db.query(
          `UPDATE affiliate_profiles SET display_name=$3, status=$4, updated_at=now()
            WHERE tenant_id=$1 AND id=$2 RETURNING *`,
          [req.tenant.id, wantedId, name, status])).rows[0];
        if (!partner) notFound('partner');
      } else {
        S.assertLimit(req.ent, usage, 'affiliate_partners');
        partner = (await db.query(
          `INSERT INTO affiliate_profiles(tenant_id, display_name, status)
           VALUES ($1,$2,$3) RETURNING *`, [req.tenant.id, name, status])).rows[0];
        // Public code: unique platform-wide, unguessable enough, retry on clash.
        for (let i = 0; i < 5; i++) {
          const code = 'ORB' + crypto.randomBytes(3).toString('hex').toUpperCase();
          const ins = await db.query(
            `INSERT INTO affiliate_codes(profile_id, code, status) VALUES ($1,$2,'active')
             ON CONFLICT DO NOTHING RETURNING code`, [partner.id, code]);
          if (ins.rows[0]) { partner.code = code; break; }
        }
      }
      const code = partner.code || ((await db.query(
        `SELECT code FROM affiliate_codes WHERE profile_id=$1 AND status='active'`,
        [partner.id])).rows[0] || {}).code;
      await S.auditSaas(db, `tenant:${req.tenantUser.email}`, req.tenant.id,
        wantedId ? 'affiliate.update' : 'affiliate.create',
        { entity_type: 'affiliate', entity_id: partner.id,
          after: { display_name: partner.display_name, status: partner.status } });
      return { ok: true, item: { id: Number(partner.id), display_name: partner.display_name,
        status: partner.status, code,
        link: code ? `${S.storefrontUrl(req.tenant)}/?ref=${code}` : null } };
    });
  }));
  app.put('/affiliates/referrals/:id/status', A(async (req) => {
    gate(req, 'affiliate'); requireManager(req);
    const status = ['pending', 'approved', 'paid', 'rejected'].includes((req.body || {}).status)
      ? req.body.status : null;
    if (!status) S.fail(400, 'valid status is required');
    const row = (await query(
      `UPDATE saas_tenant_referrals SET status=$3, updated_at=now()
        WHERE tenant_id=$1 AND id=$2 RETURNING id, status`,
      [req.tenant.id, idOf(req.params.id) || 0, status])).rows[0];
    if (!row) notFound('referral');
    await auditTenant(req, 'affiliate.referral_status', 'referral', row.id,
      { after: { status: row.status } });
    return { ok: true, id: Number(row.id), status: row.status };
  }));

  // ---------- tracking links & campaigns ----------
  app.get('/links', A(async (req) => {
    gate(req, 'tracking');
    const rows = (await query(
      `SELECT l.*, (SELECT count(*)::int FROM visits v WHERE v.link_id=l.id) AS clicks
         FROM tracking_links l WHERE l.tenant_id=$1 ORDER BY l.created_at DESC LIMIT 200`,
      [req.tenant.id])).rows;
    return { ok: true, items: rows.map(l => ({ id: Number(l.id), code: l.code, name: l.name,
      destination: l.destination, channel: l.channel, status: l.status, clicks: l.clicks,
      params: l.params || {}, expires_at: l.expires_at,
      short_url: `${S.storefrontUrl(req.tenant).replace(/\/[^/]+$/, '')}/go/${l.code}`,
      created_at: l.created_at })) };
  }));
  app.put('/links', A(async (req) => {
    gate(req, 'tracking');
    const b = req.body || {};
    const name = S.clean(b.name, 160);
    if (!name) S.fail(400, 'name is required');
    let destination = S.clean(b.destination, 500) || '/';
    if (!destination.startsWith('/')) destination = '/' + destination;
    if (destination.startsWith('//')) S.fail(400, 'destination must be a path on your store');
    const wantedId = b.id == null ? null : idOf(b.id);
    const status = ['active', 'paused', 'archived'].includes(b.status) ? b.status : 'active';
    const params = {};
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
      const v = S.clean(b[k], 120); if (v) params[k] = v;
    }
    const expiresAt = b.expires_at && !Number.isNaN(Date.parse(b.expires_at))
      ? new Date(b.expires_at) : null;
    return tx(async (db) => {
      let row;
      if (wantedId) {
        row = (await db.query(
          `UPDATE tracking_links SET name=$3, destination=$4, channel=$5, status=$6,
             params=$7, expires_at=$8, updated_at=now()
           WHERE tenant_id=$1 AND id=$2 RETURNING *`,
          [req.tenant.id, wantedId, name, destination, S.clean(b.channel, 60), status,
           params, expiresAt])).rows[0];
        if (!row) notFound('tracking link');
      } else {
        for (let i = 0; i < 5 && !row; i++) {
          const code = crypto.randomBytes(4).toString('hex');
          const ins = await db.query(
            `INSERT INTO tracking_links(tenant_id, code, name, destination, channel, status,
               params, expires_at, created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (code) DO NOTHING RETURNING *`,
            [req.tenant.id, code, name, destination, S.clean(b.channel, 60), status,
             params, expiresAt, `tenant:${req.tenantUser.email}`]);
          row = ins.rows[0];
        }
        if (!row) S.fail(500, 'could not allocate a link code', 'internal');
      }
      await S.auditSaas(db, `tenant:${req.tenantUser.email}`, req.tenant.id,
        wantedId ? 'tracking_link.update' : 'tracking_link.create',
        { entity_type: 'tracking_link', entity_id: row.id,
          after: { code: row.code, status: row.status } });
      return { ok: true, item: { id: Number(row.id), code: row.code, name: row.name,
        destination: row.destination, channel: row.channel, status: row.status,
        params: row.params || {}, expires_at: row.expires_at } };
    });
  }));
  app.get('/campaigns', A(async (req) => {
    gate(req, 'campaigns');
    const rows = (await query(
      `SELECT * FROM campaigns WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 200`,
      [req.tenant.id])).rows;
    return { ok: true, items: rows.map(presentCampaign) };
  }));
  app.put('/campaigns', A(async (req) => {
    gate(req, 'campaigns');
    const b = req.body || {};
    const name = S.clean(b.name, 200);
    if (!name) S.fail(400, 'name is required');
    const slug = slugOf(b.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
    const status = ['draft', 'active', 'paused', 'ended'].includes(b.status) ? b.status : 'draft';
    const wantedId = b.id == null ? null : idOf(b.id);
    const startsAt = b.starts_at && !Number.isNaN(Date.parse(b.starts_at)) ? new Date(b.starts_at) : null;
    const endsAt = b.ends_at && !Number.isNaN(Date.parse(b.ends_at)) ? new Date(b.ends_at) : null;
    const strategy = { channel: S.clean(b.channel, 80) || '' };
    return tx(async (db) => {
      let row;
      if (wantedId) {
        row = (await db.query(
          `UPDATE campaigns SET name=$3, objective=$4, status=$5,
             cost_amount=$6, starts_at=$7, ends_at=$8, strategy=$9, updated_at=now()
           WHERE tenant_id=$1 AND id=$2 RETURNING *`,
          [req.tenant.id, wantedId, name, S.clean(b.objective, 500), status,
           b.cost_amount === undefined ? null : Math.max(0, S.money(b.cost_amount)),
           startsAt, endsAt, strategy])).rows[0];
        if (!row) notFound('campaign');
      } else {
        row = (await db.query(
          `INSERT INTO campaigns(tenant_id, slug, name, objective, status, cost_amount,
             starts_at, ends_at, strategy, currency)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'SAR')
           ON CONFLICT (tenant_id, slug) DO UPDATE SET name=$3, objective=$4, status=$5,
             cost_amount=$6, starts_at=$7, ends_at=$8, strategy=$9, updated_at=now() RETURNING *`,
          [req.tenant.id, slug, name, S.clean(b.objective, 500), status,
           b.cost_amount === undefined ? null : Math.max(0, S.money(b.cost_amount)),
           startsAt, endsAt, strategy])).rows[0];
      }
      await S.auditSaas(db, `tenant:${req.tenantUser.email}`, req.tenant.id,
        wantedId ? 'campaign.update' : 'campaign.create',
        { entity_type: 'campaign', entity_id: row.id,
          after: { slug: row.slug, status: row.status } });
      return { ok: true, item: presentCampaign(row) };
    });
  }));

  // ---------- verification center (tenant-scoped, free-only) ----------
  app.get('/verification', A(async (req) => {
    gate(req, 'verification');
    const V = require('../verify/service');
    const actor = tenantVerifyActor(req);
    const [catalog, runs] = await Promise.all([
      V.catalog(actor),
      query(`SELECT id, ref, provider, endpoint, platform, grp, operation, status,
               created_at, completed_at, result_id
             FROM verify_runs WHERE tenant_id=$1 ORDER BY id DESC LIMIT 50`, [req.tenant.id]),
    ]);
    const usage = await S.usageFor(req.tenant.id);
    return { ok: true, catalog: catalog.items, runs: runs.rows,
      usage: { verify_runs_month: usage.verify_runs_month,
        limit: req.ent.limits.verify_runs_month },
      note_ar: 'فحوص مجانية فقط من كتالوج المنصة؛ حصتك الشهرية حسب باقتك، ونتائجك لا يراها غيرك.' };
  }));
  app.post('/verification/run', A(async (req) => {
    gate(req, 'verification');
    const usage = await S.usageFor(req.tenant.id);
    S.assertLimit(req.ent, usage, 'verify_runs_month');
    const V = require('../verify/service');
    const b = req.body || {};
    const out = await V.runTool(tenantVerifyActor(req), { provider: b.provider, endpoint: b.endpoint,
      input: S.sanitizeJsonObject(b.input || {}, { name: 'input', maxBytes: 8000 }),
      operation: 'tenant_panel' });
    await auditTenant(req, 'verification.run', 'verify_run',
      out && (out.run_id || out.id), { provider: b.provider, endpoint: b.endpoint });
    return out;
  }));
  app.get('/verification/results/:id', A(async (req) => {
    gate(req, 'verification');
    const row = (await query(
      'SELECT * FROM verify_results WHERE tenant_id=$1 AND (id=$2 OR ref=$3)',
      [req.tenant.id, idOf(req.params.id) || 0, String(req.params.id)])).rows[0];
    if (!row) notFound('result');
    return { ok: true, result: row };
  }));

  // ---------- assistant (MCP) connections ----------
  app.get('/mcp', A(async (req) => {
    gate(req, 'mcp');
    return ACC.listApiTokens(req.tenant);
  }));
  app.get('/mcp/catalog', A(async (req) => {
    gate(req, 'mcp');
    return require('./mcp-tools').catalog(req.ent);
  }));
  app.get('/mcp/actions', A(async (req) => {
    gate(req, 'mcp'); requireManager(req);
    const rows = (await query(
      `SELECT * FROM saas_audit WHERE tenant_id=$1
         AND (channel='tenant-mcp' OR actor LIKE 'mcp:%')
        ORDER BY at DESC, id DESC LIMIT 8`, [req.tenant.id])).rows;
    return { ok: true, items: rows.map(presentAudit) };
  }));
  app.post('/mcp/tokens', A(async (req) => {
    gate(req, 'mcp'); requireManager(req);
    return ACC.createApiToken(req.tenant, req.tenantUser, req.ent, req.body || {});
  }));
  app.post('/mcp/tokens/:id/test', A(async (req) => {
    gate(req, 'mcp'); requireManager(req);
    return ACC.testApiToken(req.tenant, req.params.id);
  }));
  app.post('/mcp/tokens/:id', A(async (req) => {
    gate(req, 'mcp'); requireManager(req);
    return ACC.updateApiToken(req.tenant, req.tenantUser, req.params.id, req.body || {});
  }));
  app.delete('/mcp/tokens/:id', A(async (req) => {
    gate(req, 'mcp'); requireManager(req);
    return ACC.revokeApiToken(req.tenant, req.tenantUser, req.params.id);
  }));

  // ---------- billing ----------
  app.get('/billing', A(async (req) => B.billingOverview(req.tenant)));
  app.post('/billing/subscribe', A(async (req) => {
    requireOwner(req);
    return B.subscribe(req.tenant, req.tenantUser, (req.body || {}).plan_slug || (req.body || {}).plan);
  }));
  app.post('/billing/invoices/:id/pay', A(async (req) => {
    requireOwner(req);
    return B.payInvoice(req.tenant, req.tenantUser, req.params.id);
  }));
  app.put('/billing/auto-renew', A(async (req) => {
    requireOwner(req);
    const on = (req.body || {}).auto_renew !== false;
    await query('UPDATE saas_tenants SET auto_renew=$2, updated_at=now() WHERE id=$1',
      [req.tenant.id, on]);
    await auditTenant(req, 'billing.auto_renew', 'tenant', req.tenant.id,
      { after: { auto_renew: on } });
    return { ok: true, auto_renew: on };
  }));

  // ---------- team, domain, store payments, security ----------
  app.get('/team', A(async (req) => ACC.listTeam(req.tenant)));
  app.post('/team/invites', A(async (req) => {
    requireManager(req);
    return ACC.inviteUser(req.tenant, req.tenantUser, req.ent, req.body || {});
  }));
  app.delete('/team/invites/:id', A(async (req) => {
    requireManager(req);
    return ACC.revokeInvite(req.tenant, req.tenantUser, req.params.id);
  }));
  app.put('/team/members/:id', A(async (req) => {
    requireManager(req); // owner-only guards live in ACC.updateMember
    return ACC.updateMember(req.tenant, req.tenantUser, req.params.id, req.body || {});
  }));
  app.get('/domain', A(async (req) => {
    const fresh = await S.tenantById(req.tenant.id);
    return { ok: true, tenant: S.presentTenant(fresh),
      instructions: ACC.domainInstructions(fresh) };
  }));
  app.put('/domain', A(async (req) => {
    requireManager(req);
    return ACC.setDomain(req.tenant, req.tenantUser, req.body || {});
  }));
  app.post('/domain/verify', A(async (req) => {
    requireManager(req);
    return ACC.verifyDomain(req.tenant, req.tenantUser);
  }));
  app.delete('/domain', A(async (req) => {
    requireManager(req);
    return ACC.removeDomain(req.tenant, req.tenantUser);
  }));
  app.get('/settings/payments', A(async (req) => {
    const fresh = await S.tenantById(req.tenant.id);
    return { ok: true, tap: B.presentTenantTap(fresh),
      note_ar: 'مفاتيح Tap الخاصة بمنشأتك: مدفوعات متجرك تدخل حسابك في Tap مباشرة. بدون مفاتيح يبقى الدفع الإلكتروني في متجرك غير مفعّل، ولا نستخدم مفاتيح المنصة لطلباتك.' };
  }));
  app.put('/settings/payments', A(async (req) => {
    requireManager(req);
    const tap = await B.saveTenantTap(req.tenant, req.body || {});
    await auditTenant(req, 'settings.payments_save', 'settings', 'tap');
    return { ok: true, tap };
  }));
  app.post('/settings/password', A(async (req) =>
    ACC.changePassword(req.tenant, req.tenantUser, req.body || {},
      req.cookies && req.cookies.orbit_tenant)));
  // Account security + two-factor, admin contract shapes
  // (GET /account/security, POST /account/2fa/*, team reset-2fa).
  app.get('/account/security', A(async (req) => {
    const currentHash = req.cookies && req.cookies.orbit_tenant
      ? S.sha256(req.cookies.orbit_tenant) : null;
    const sessions = (await query(
      `SELECT left(token_hash, 12) AS id, token_hash, user_agent AS ua,
         created_at, last_seen_at, expires_at
         FROM saas_tenant_sessions
        WHERE tenant_user_id=$1 AND expires_at > now() AND NOT mfa_pending
        ORDER BY last_seen_at DESC LIMIT 50`, [req.tenantUser.id])).rows
      .map((r) => ({ id: r.id, ua: r.ua, created_at: r.created_at,
        last_seen_at: r.last_seen_at, expires_at: r.expires_at,
        current: !!currentHash && r.token_hash === currentHash }));
    return { ok: true, mfa: await ACC.mfaStatus(req.tenant, req.tenantUser), sessions };
  }));
  app.post('/account/2fa/setup', A(async (req) =>
    ACC.mfaSetup(req.tenant, req.tenantUser)));
  app.post('/account/2fa/enable', A(async (req) =>
    ACC.mfaEnable(req.tenant, req.tenantUser, req.body || {})));
  app.post('/account/2fa/disable', A(async (req) =>
    ACC.mfaDisable(req.tenant, req.tenantUser, req.body || {})));
  app.post('/account/2fa/recovery-codes', A(async (req) =>
    ACC.mfaNewRecoveryCodes(req.tenant, req.tenantUser, req.body || {})));
  app.post('/team/members/:id/reset-2fa', A(async (req) => {
    requireManager(req);
    return ACC.resetMemberMfa(req.tenant, req.tenantUser, req.params.id);
  }));

  // ---------- notifications (admin bell + rules, tenant-scoped) ----------
  // Registered before panel-parity mounts, so these admin-shape handlers
  // shadow its older thin /notifications copy (left in place: that file
  // belongs to another workstream).
  app.get('/notifications', A(async (req) => {
    const rows = (await query(
      `SELECT id, type, title, body, link, read_at, created_at FROM notifications
        WHERE tenant_id=$1 AND tenant_user_id=$2
        ORDER BY created_at DESC, id DESC LIMIT 50`,
      [req.tenant.id, req.tenantUser.id])).rows;
    const unread = (await query(
      `SELECT count(*)::int AS n FROM notifications
        WHERE tenant_id=$1 AND tenant_user_id=$2 AND read_at IS NULL`,
      [req.tenant.id, req.tenantUser.id])).rows[0].n;
    const attention = (await query(`SELECT
      (SELECT count(*)::int FROM form_submissions s JOIN forms f ON f.id=s.form_id
        WHERE s.tenant_id=$1 AND (f.tenant_id=$1 OR f.key='orbit-inquiry') AND s.status='new'
          AND s.deleted_at IS NULL) AS new_inquiries,
      (SELECT count(*)::int FROM orbit_orders WHERE tenant_id=$1
        AND fulfillment_status='awaiting_payment') AS awaiting_payment,
      (SELECT count(*)::int FROM orbit_bookings WHERE tenant_id=$1
        AND status='confirmed' AND starts_at >= now()
        AND starts_at < now() + interval '48 hours') AS bookings_soon,
      (SELECT count(*)::int FROM hub_leads WHERE tenant_id=$1 AND status='new') AS new_leads,
      (SELECT count(*)::int FROM saas_tenant_referrals WHERE tenant_id=$1
        AND status='pending') AS pending_referrals`, [req.tenant.id])).rows[0];
    return { ok: true,
      items: rows.map(r => ({ id: Number(r.id), type: r.type, title: r.title,
        body: r.body, link: r.link, read: !!r.read_at, read_at: r.read_at,
        created_at: r.created_at })),
      unread, attention };
  }));
  const markNotificationsRead = async (req, ids, all) => {
    if (all) {
      await query(`UPDATE notifications SET read_at=now()
        WHERE tenant_id=$1 AND tenant_user_id=$2 AND read_at IS NULL`,
      [req.tenant.id, req.tenantUser.id]);
    } else if (ids.length) {
      await query(`UPDATE notifications SET read_at=now()
        WHERE tenant_id=$1 AND tenant_user_id=$2 AND id = ANY($3::bigint[])
          AND read_at IS NULL`,
      [req.tenant.id, req.tenantUser.id, ids]);
    }
    const unread = (await query(
      `SELECT count(*)::int AS n FROM notifications
        WHERE tenant_id=$1 AND tenant_user_id=$2 AND read_at IS NULL`,
      [req.tenant.id, req.tenantUser.id])).rows[0].n;
    return { ok: true, unread };
  };
  app.post('/notifications/read', A(async (req) => {
    const b = req.body || {};
    const ids = (Array.isArray(b.ids) ? b.ids : []).map(idOf).filter(Boolean);
    return markNotificationsRead(req, ids, !!b.all);
  }));
  app.post('/notifications/read-all', A(async (req) =>
    markNotificationsRead(req, [], true)));
  app.post('/notifications/:id/read', A(async (req) => {
    const row = (await query(
      `UPDATE notifications SET read_at=now()
        WHERE tenant_id=$1 AND tenant_user_id=$2 AND id=$3 RETURNING id`,
      [req.tenant.id, req.tenantUser.id, idOf(req.params.id) || 0])).rows[0];
    if (!row) notFound('notification');
    return markNotificationsRead(req, [], false);
  }));
  app.get('/notification-rules', A(async (req) => {
    requireManager(req);
    return require('../notifications/service').listTenantRules(req.tenant.id);
  }));
  app.put('/notification-rules', A(async (req) => {
    requireManager(req);
    return require('../notifications/service').saveTenantRules(
      req.tenant.id, `tenant:${req.tenantUser.email}`, req.body || {});
  }));
  app.get('/notification-reminder-settings', A(async (req) => {
    requireManager(req);
    const RS = require('../notifications/reminder-settings');
    return { ok: true,
      reminder_settings: await RS.getTenantReminderSettings(req.tenant.id) };
  }));
  app.put('/notification-reminder-settings', A(async (req) => {
    requireManager(req);
    const RS = require('../notifications/reminder-settings');
    const reminderSettings = await RS.saveTenantReminderSettings(
      req.tenant.id, `tenant:${req.tenantUser.email}`, req.body || {});
    return { ok: true, reminder_settings: reminderSettings };
  }));
  app.get('/notification-deliveries', A(async (req) => {
    requireManager(req);
    return require('../notifications/service').listTenantDeliveries(req.tenant.id);
  }));

  // ---------- tenant audit log (admin shape, tenant-scoped) ----------
  app.get('/audit', A(async (req) => {
    requireManager(req);
    const args = [req.tenant.id];
    let where = 'tenant_id=$1';
    const add = (sql, value) => { args.push(value); where += ` AND ${sql}$${args.length}`; };
    if (S.clean(req.query.entity_type, 80)) add('entity_type=', S.clean(req.query.entity_type, 80));
    if (S.clean(req.query.entity_id, 80)) add('entity_id=', S.clean(req.query.entity_id, 80));
    if (S.clean(req.query.channel, 80)) add('channel=', S.clean(req.query.channel, 80));
    const q = S.clean(req.query.q, 80);
    if (q) {
      args.push(`%${q}%`);
      where += ` AND (action ILIKE $${args.length} OR actor ILIKE $${args.length}
        OR entity_type ILIKE $${args.length} OR entity_id ILIKE $${args.length})`;
    }
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 200));
    const rows = (await query(
      `SELECT * FROM saas_audit WHERE ${where}
        ORDER BY at DESC, id DESC LIMIT ${limit}`, args)).rows;
    return { ok: true, items: rows.map(presentAudit) };
  }));

  // Parity surfaces: commands, emails, forms, referrals/program, split
  // finance, notifications, integrations, account, health, details.
  require('./panel-parity').mount(app, A);
}

const presentAudit = (r) => {
  const detail = r.detail || {};
  return { id: Number(r.id), at: r.at, actor: r.actor, actor_label: r.actor,
    channel: r.channel || detail.channel
      || (String(r.actor).startsWith('mcp:') ? 'tenant-mcp' : 'tenant-panel'),
    action: r.action,
    entity_type: r.entity_type || detail.entity_type || null,
    entity_id: r.entity_id || detail.entity_id || null,
    before: r.before !== undefined && r.before !== null ? r.before : (detail.before ?? null),
    after: r.after !== undefined && r.after !== null ? r.after : (detail.after ?? null),
    meta: r.meta && Object.keys(r.meta).length ? r.meta : detail,
    detail };
};
function tenantVerifyActor(req) {
  return { type: 'tenant', id: req.tenant.id, tenant_id: req.tenant.id,
    label: `tenant:${req.tenantUser.email}`, roles: [],
    permissions: new Set(['verify.read', 'verify.run']) };
}
const presentContent = (c) => ({ id: Number(c.id), stream: c.stream, kind: c.kind,
  status: c.status, title: c.title, planned_for: c.planned_for, publish_at: c.publish_at,
  slug: c.slug, channel: c.channel, text: c.text, data: c.data || {},
  media: c.media || [], buffer_id: c.buffer_id || null, url: c.external_url,
  external_url: c.external_url, error: c.error || null, note: c.note || null,
  origin: c.origin || null, run_id: c.run_id == null ? null : Number(c.run_id),
  approved_by: c.approved_by || null, created_by: c.created_by || null,
  created_at: c.created_at, updated_at: c.updated_at });
const presentArticle = (c) => ({ ...presentContent(c),
  status: c.status === 'planned' ? 'draft' : c.status,
  title_en: (c.data || {}).title_en || '', body_ar: (c.data || {}).body_ar || '',
  body_en: (c.data || {}).body_en || '', excerpt_ar: (c.data || {}).excerpt_ar || '',
  excerpt_en: (c.data || {}).excerpt_en || '', category: (c.data || {}).category || '',
  cover_url: (c.data || {}).cover_url || '' });
const presentMedia = (m) => ({ id: Number(m.id), url: m.url, kind: m.kind,
  alt: m.alt_ar || m.alt_en || null, alt_ar: m.alt_ar, alt_en: m.alt_en,
  width: m.width, height: m.height,
  bytes: m.bytes == null ? null : Number(m.bytes), source: m.source,
  lifecycle_status: m.lifecycle_status || 'active', usages: m.usages || [],
  created_at: m.created_at });
const presentLead = (l) => ({ id: Number(l.id), ref_code: l.ref_code, source: l.source,
  status: l.status, name: l.name, email: l.email, phone: l.phone, company: l.company,
  interest: l.interest, message: l.message, created_at: l.created_at, updated_at: l.updated_at });
const presentCampaign = (c) => ({ id: Number(c.id), slug: c.slug, name: c.name,
  objective: c.objective, status: c.status, starts_at: c.starts_at, ends_at: c.ends_at,
  channel: (c.strategy || {}).channel || '',
  cost_amount: c.cost_amount == null ? null : Number(c.cost_amount),
  currency: c.currency, created_at: c.created_at, updated_at: c.updated_at });

async function overview(req) {
  const tid = req.tenant.id;
  const stats = (await query(`SELECT
    (SELECT count(*)::int FROM visits WHERE tenant_id=$1 AND is_bot=false
       AND started_at >= now() - interval '30 days') AS visits_30d,
    (SELECT count(DISTINCT visitor_id)::int FROM visits WHERE tenant_id=$1 AND is_bot=false
       AND started_at >= now() - interval '30 days') AS visitors_30d,
    (SELECT count(*)::int FROM visits WHERE tenant_id=$1 AND is_bot=false
       AND started_at >= now() - interval '60 days'
       AND started_at < now() - interval '30 days') AS visits_prev_30d,
    (SELECT count(*)::int FROM orbit_products WHERE tenant_id=$1 AND status='published') AS products_published,
    (SELECT count(*)::int FROM orbit_orders WHERE tenant_id=$1) AS orders_total,
    (SELECT count(*)::int FROM orbit_orders WHERE tenant_id=$1
       AND created_at >= now() - interval '30 days') AS orders_30d,
    (SELECT count(*)::int FROM orbit_orders WHERE tenant_id=$1 AND fulfillment_status='awaiting_payment') AS orders_awaiting_payment,
    (SELECT coalesce(sum(total),0)::float FROM orbit_orders WHERE tenant_id=$1 AND paid_at IS NOT NULL) AS revenue_paid_total,
    (SELECT coalesce(sum(total),0)::float FROM orbit_orders WHERE tenant_id=$1
       AND paid_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Riyadh') AT TIME ZONE 'Asia/Riyadh') AS revenue_paid_month,
    (SELECT count(*)::int FROM orbit_bookings WHERE tenant_id=$1 AND status='confirmed' AND starts_at >= now()) AS bookings_upcoming,
    (SELECT count(*)::int FROM orbit_client_subscriptions WHERE tenant_id=$1 AND status='active') AS subscriptions_active,
    (SELECT count(*)::int FROM form_submissions s JOIN forms f ON f.id=s.form_id
       WHERE s.tenant_id=$1 AND f.key='orbit-inquiry' AND s.deleted_at IS NULL) AS inquiries_total,
    (SELECT count(*)::int FROM form_submissions s JOIN forms f ON f.id=s.form_id
       WHERE s.tenant_id=$1 AND f.key='orbit-inquiry' AND s.deleted_at IS NULL
       AND s.created_at >= now() - interval '30 days') AS inquiries_30d,
    (SELECT count(*)::int FROM hub_leads WHERE tenant_id=$1) AS leads_total,
    (SELECT count(*)::int FROM hub_leads WHERE tenant_id=$1 AND status='new') AS leads_new,
    (SELECT count(*)::int FROM orbit_clients WHERE tenant_id=$1) AS clients_total,
    (SELECT count(*)::int FROM content_items WHERE tenant_id=$1 AND status='published') AS content_published,
    (SELECT count(*)::int FROM affiliate_profiles WHERE tenant_id=$1 AND status='active') AS affiliates_active`,
  [tid])).rows[0];
  const series = (await query(
    `SELECT d::date AS day,
       (SELECT count(*)::int FROM visits v WHERE v.tenant_id=$1 AND v.is_bot=false
          AND v.started_at::date=d::date) AS visits,
       (SELECT count(*)::int FROM orbit_orders o WHERE o.tenant_id=$1
          AND o.created_at::date=d::date) AS orders,
       (SELECT coalesce(sum(o.total),0)::float FROM orbit_orders o WHERE o.tenant_id=$1
          AND o.paid_at::date=d::date) AS revenue,
       (SELECT count(*)::int FROM hub_leads l WHERE l.tenant_id=$1
          AND l.created_at::date=d::date) AS leads,
       (SELECT count(*)::int FROM form_submissions s JOIN forms f ON f.id=s.form_id
          WHERE s.tenant_id=$1 AND f.key='orbit-inquiry' AND s.deleted_at IS NULL
          AND s.created_at::date=d::date) AS inquiries
     FROM generate_series(current_date - 13, current_date, interval '1 day') d ORDER BY d`,
    [tid])).rows.map(r => ({ day: String(r.day).slice(0, 10), visits: r.visits,
      orders: r.orders, revenue: r.revenue, inquiries: r.inquiries, leads: r.leads }));
  const recentOrders = (await query(
    `SELECT o.submission_id AS id, s.ref_code, o.kind, o.item_kind, o.fulfillment_status,
            o.total::float AS total, o.currency, o.paid_at, o.created_at,
            s.data->>'name' AS customer_name
       FROM orbit_orders o JOIN form_submissions s ON s.id=o.submission_id
      WHERE o.tenant_id=$1 ORDER BY o.created_at DESC LIMIT 10`, [tid])).rows;
  const upcoming = (await query(
    `SELECT id, stream, kind, status, title, planned_for, publish_at, channel
       FROM content_items WHERE tenant_id=$1 AND status IN ('planned','scheduled','approved')
      ORDER BY COALESCE(planned_for, publish_at::date, created_at::date) LIMIT 10`,
    [tid])).rows;
  const funnel = { visits: stats.visits_30d, inquiries: stats.inquiries_30d,
    orders: stats.orders_30d,
    paid: (await query(`SELECT count(*)::int AS n FROM orbit_orders
      WHERE tenant_id=$1 AND paid_at >= now() - interval '30 days'`, [tid])).rows[0].n };
  // Admin-overview-shaped blocks, tenant-scoped (panel parity): the client
  // overview renders the same KPI cards/charts/panels in the same order.
  const extra = (await query(`SELECT
    (SELECT count(*)::int FROM hub_leads WHERE tenant_id=$1
       AND created_at >= now() - interval '30 days') AS leads_month,
    (SELECT count(*)::int FROM hub_leads WHERE tenant_id=$1
       AND created_at >= now() - interval '60 days'
       AND created_at < now() - interval '30 days') AS leads_prev,
    (SELECT count(*)::int FROM hub_leads WHERE tenant_id=$1 AND status='qualified') AS leads_qualified,
    (SELECT count(*)::int FROM hub_leads WHERE tenant_id=$1 AND status='converted') AS leads_converted,
    (SELECT count(*)::int FROM affiliate_profiles WHERE tenant_id=$1 AND status='pending_approval') AS affiliates_pending,
    (SELECT count(*)::int FROM affiliate_profiles WHERE tenant_id=$1 AND status='suspended') AS affiliates_suspended,
    (SELECT count(*)::int FROM saas_tenant_referrals WHERE tenant_id=$1 AND status='pending') AS referrals_open,
    (SELECT count(*)::int FROM saas_tenant_referrals WHERE tenant_id=$1 AND status IN ('approved','paid')) AS referrals_successful,
    (SELECT coalesce(sum(commission_amount),0)::float FROM saas_tenant_referrals WHERE tenant_id=$1 AND status='approved') AS commission_payable,
    (SELECT coalesce(sum(commission_amount),0)::float FROM saas_tenant_referrals WHERE tenant_id=$1 AND status='pending') AS commission_pending,
    (SELECT coalesce(sum(commission_amount),0)::float FROM saas_tenant_referrals WHERE tenant_id=$1 AND status='paid') AS commission_paid,
    (SELECT count(*)::int FROM orbit_orders WHERE tenant_id=$1 AND paid_at IS NOT NULL
       AND paid_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Riyadh') AT TIME ZONE 'Asia/Riyadh') AS paid_month_n,
    (SELECT count(*)::int FROM orbit_plans WHERE tenant_id=$1 AND status='published') AS plans_published,
    (SELECT count(*)::int FROM visits WHERE tenant_id=$1 AND is_bot=false
       AND started_at >= now() - interval '30 days' AND landing_path IS NOT NULL) AS visits_landing,
    (SELECT count(*)::int FROM visits WHERE tenant_id=$1 AND is_bot=false
       AND started_at >= now() - interval '30 days'
       AND (utm_source IS NOT NULL OR link_id IS NOT NULL OR click_ids <> '{}'::jsonb)) AS visits_campaign,
    (SELECT count(*)::int FROM hub_leads WHERE tenant_id=$1 AND status='new'
       AND assigned_tenant_user_id IS NULL AND deleted_at IS NULL
       AND merged_into_id IS NULL AND archived_at IS NULL) AS leads_unassigned,
    (SELECT count(*)::int FROM knowledge_entries WHERE tenant_id=$1
       AND status='needs_confirmation') AS knowledge_pending`,
  [tid])).rows[0];
  const contentByStatus = (await query(
    `SELECT status, count(*)::int AS n FROM content_items WHERE tenant_id=$1
      GROUP BY status`, [tid])).rows;
  const recentLeads = (await query(
    `SELECT id, ref_code, name, company, interest, status, source, created_at
       FROM hub_leads WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 8`, [tid])).rows;
  const recentActivity = (await query(
    `SELECT id, actor, action, detail, at FROM saas_audit WHERE tenant_id=$1
      ORDER BY at DESC LIMIT 10`, [tid])).rows;
  // Finance KPI exactly as admin overview computes it, tenant-scoped:
  // confirmed payment_records this Riyadh month (gross vs after refunds),
  // pending payments with their real amount, commission amounts by status.
  const finMonth = (await query(
    `SELECT currency, count(*)::int AS n, sum(amount)::text AS gross,
        (sum(amount) - coalesce(sum((SELECT sum(r.amount) FROM refund_records r
          WHERE r.payment_id = p.id)), 0))::text AS collected
       FROM payment_records p
      WHERE p.tenant_id=$1 AND p.status IN ('confirmed','partially_refunded','refunded')
        AND p.paid_at >= (date_trunc('month', now() AT TIME ZONE 'Asia/Riyadh')
          AT TIME ZONE 'Asia/Riyadh')::date
      GROUP BY currency ORDER BY count(*) DESC`, [tid])).rows;
  const finPending = (await query(
    `SELECT count(*)::int AS n, coalesce(sum(amount), 0)::text AS amount
       FROM payment_records WHERE tenant_id=$1 AND status='pending'`, [tid])).rows[0];
  const finCommissions = (await query(
    `SELECT count(*) FILTER (WHERE status='under_review')::int AS under_review,
        count(*) FILTER (WHERE status='pending')::int AS pending
       FROM commission_records WHERE tenant_id=$1`, [tid])).rows[0];
  const commissionAmounts = Object.fromEntries((await query(
    `SELECT status, coalesce(sum(amount), 0)::text AS amount
       FROM commission_records WHERE tenant_id=$1
        AND status IN ('pending','under_review','approved','payable','paid')
      GROUP BY status`, [tid])).rows.map((r) => [r.status, r.amount]));
  return { ok: true, tenant: S.presentTenant(req.tenant), stats, series, funnel,
    usage: await S.usageFor(tid), limits: req.ent.limits, plan: req.ent.plan,
    modules: req.ent.modules, recent_orders: recentOrders,
    upcoming_content: upcoming.map(presentContent),
    traffic: { visits: stats.visits_30d, prev: stats.visits_prev_30d,
      visitors: stats.visitors_30d, landing: extra.visits_landing,
      campaign: extra.visits_campaign },
    orbit: { orders_30d: stats.orders_30d, orders_awaiting: stats.orders_awaiting_payment,
      inquiries_30d: stats.inquiries_30d, collected_month: stats.revenue_paid_month,
      bookings_upcoming: stats.bookings_upcoming,
      subscriptions_active: stats.subscriptions_active,
      catalogue_published: stats.products_published,
      plans_published: extra.plans_published },
    leads: { month: extra.leads_month, prev: extra.leads_prev, new: stats.leads_new,
      unassigned: extra.leads_unassigned, qualified: extra.leads_qualified,
      converted: extra.leads_converted },
    knowledge_pending: extra.knowledge_pending,
    finance: { month: finMonth,
      payments: { pending: finPending.n }, pending_amount: finPending.amount,
      commissions: finCommissions, commission_amounts: commissionAmounts },
    affiliates: { active: stats.affiliates_active, pending: extra.affiliates_pending,
      suspended: extra.affiliates_suspended,
      referrals: { open: extra.referrals_open, successful: extra.referrals_successful } },
    content_by_status: contentByStatus,
    recent_leads: recentLeads, recent_activity: recentActivity };
}
async function analytics(req) {
  const o = await overview(req);
  const tid = req.tenant.id;
  const [sources, pages, orderStatus] = await Promise.all([
    query(`SELECT coalesce(utm_source, referrer_host, 'مباشر') AS source, count(*)::int AS visits
             FROM visits WHERE tenant_id=$1 AND is_bot=false
               AND started_at >= now() - interval '30 days'
             GROUP BY 1 ORDER BY visits DESC LIMIT 10`, [tid]),
    query(`SELECT coalesce(landing_path,'/') AS path, count(*)::int AS visits
             FROM visits WHERE tenant_id=$1 AND is_bot=false
               AND started_at >= now() - interval '30 days'
             GROUP BY 1 ORDER BY visits DESC LIMIT 10`, [tid]),
    query(`SELECT fulfillment_status AS status, count(*)::int AS n,
             coalesce(sum(total),0)::float AS total
             FROM orbit_orders WHERE tenant_id=$1 GROUP BY 1 ORDER BY n DESC`, [tid]),
  ]);
  return { ...o, sources: sources.rows, top_pages: pages.rows,
    orders_by_status: orderStatus.rows };
}

module.exports = { mount, overview, analytics, requireManager, requireOwner,
  presentArticle, presentContent };
