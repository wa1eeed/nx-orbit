'use strict';
/* Tenant content panel API (2026-12-29 parity): the super-admin content
 * contract, literally, under /api/app/content/*, /api/app/commands and
 * /api/app/media*. Same shapes, fields and transitions as /api/hub/content
 * (admin), scoped to the session tenant: a foreign id answers 404.
 * Differences are only the tenant's own data, its plan modules
 * (403 upgrade_required) and its role:
 *   owner        everything
 *   admin        read / write / approve / manage (manager)
 *   staff        read / write
 * Platform-only surfaces keep their shape but stay empty/refused and are
 * named as such: blog-keys (the tenant blog is local, no external key).
 * Instant starts are real for tenant executors (own trigger link per key).
 * Secret reveal: POST /content/connections/secrets/reveal {id, password}
 * with id 'buffer' or 'instant:<token_id>', password re-entry required.
 * Mounted before ./panel so these routes win over the legacy thin ones. */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { query, tx } = require('../../db/pool');
const { HttpError } = require('../../lib/http');
const { verifyPassword } = require('../../lib/auth');
const S = require('./service');
const CT = require('../content/service');
const CTC = require('../content/connections');
const CTE = require('../content/engine');
const ART = require('../content/articles');
const CMD = require('../content/commands');
const K = require('../knowledge/service');
const SC = require('../content/scope');

const CONTENT_MODULES = ['blog', 'content-calendar', 'social'];
const STREAM_MODULE = { blog: 'blog', social: 'social', blog_social: 'social' };

function actorOf(req) {
  const role = req.tenantUser.role;
  const manager = ['owner', 'admin'].includes(role);
  const perms = ['content.read', 'content.write', 'knowledge.read', 'knowledge.write',
    'media.read', 'media.write', 'landing.read'];
  if (manager) perms.push('content.approve', 'content.manage', 'knowledge.approve',
    'settings.manage', 'commands.send', 'landing.write');
  return { type: 'user', id: `tenant-user:${req.tenantUser.id}`,
    label: `tenant:${req.tenantUser.email}`, channel: 'tenant-panel',
    roles: [role], permissions: new Set(perms),
    tenant_id: Number(req.tenant.id), tenantUserId: Number(req.tenantUser.id),
    tenantAudit: true };
}
const has = (req, m) => !!(req.ent.modules[m] && req.ent.modules[m].enabled);
function gateAny(req, modules) {
  if (!modules.some(m => has(req, m))) S.assertModule(req.ent, modules[0]);
}
function gateStream(req, key) {
  const m = STREAM_MODULE[key];
  if (m) S.assertModule(req.ent, m);
  else gateAny(req, CONTENT_MODULES);
}
const manager = (req) => {
  if (!['owner', 'admin'].includes(req.tenantUser.role)) {
    S.fail(403, 'this section is for the business owner and admins', 'forbidden_role');
  }
};

function mount(app, A) {
  const revealLimit = rateLimit({ windowMs: 15 * 60e3, max: 10,
    standardHeaders: true, legacyHeaders: false });
  const raw = (fn) => A(async (req) => {
    await SC.ensureTenantContent({ query }, req.tenant.id);
    return fn(req, actorOf(req));
  });

  // ---------- overview / next / calendar / items ----------
  app.get('/content/overview', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES);
    if (req.query.stream) gateStream(req, req.query.stream);
    return CT.overview(a, req.query.stream);
  }));
  app.get('/content/next', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES);
    return CT.nextUp(a);
  }));
  app.get('/content/calendar', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES);
    return CT.calendar(a, req.query);
  }));
  app.get('/content/items', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES);
    if (req.query.stream) gateStream(req, String(req.query.stream).split(',')[0]);
    return CT.listItems(a, req.query);
  }));
  app.post('/content/topics', raw(async (req, a) => {
    S.assertModule(req.ent, 'blog');
    return CT.addTopics(a, (req.body || {}).items || [req.body || {}]);
  }));
  app.post('/content/social-topics', raw(async (req, a) => {
    S.assertModule(req.ent, 'social');
    return CT.addSocialTopics(a, (req.body || {}).items || [req.body || {}]);
  }));
  app.patch('/content/items/:id', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES);
    return CT.updateItem(a, req.params.id, req.body || {});
  }));
  for (const [path, fn] of [
    ['approve', (a, r) => CT.approveItem(a, r.params.id)],
    ['return', (a, r) => CT.returnItem(a, r.params.id, r.body || {})],
    ['cancel', (a, r) => CT.cancelItem(a, r.params.id)],
    ['retry', (a, r) => CT.retryItem(a, r.params.id)],
    ['shared', (a, r) => CT.setShared(a, r.params.id, r.body || {})],
  ]) {
    app.post(`/content/items/:id/${path}`, raw(async (req, a) => {
      gateAny(req, CONTENT_MODULES);
      if (path !== 'shared') manager(req);
      return fn(a, req);
    }));
  }

  // ---------- streams / runs / sync / status ----------
  app.put('/content/streams/:key', raw(async (req, a) => {
    gateStream(req, req.params.key); manager(req);
    return CT.updateStream(a, req.params.key, req.body || {});
  }));
  app.post('/content/streams/:key/run', raw(async (req, a) => {
    gateStream(req, req.params.key);
    return CT.runNow(a, req.params.key,
      req.body && req.body.token_id != null ? Number(req.body.token_id) : null);
  }));
  app.get('/content/runs', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES);
    return CT.listRuns(a, req.query);
  }));
  app.post('/content/runs/:id/stop', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES);
    return CT.stopRun(a, req.params.id);
  }));
  app.post('/content/sync', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES);
    return CTE.syncNow(a);
  }));
  app.get('/content/status', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES); manager(req);
    return require('../content/status').get(a);
  }));

  // ---------- guides ----------
  app.get('/content/guides', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES);
    return CT.listGuides(a, req.query.stream);
  }));
  app.put('/content/guides/:key', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES); manager(req);
    return CT.saveGuide(a, req.params.key, req.body || {});
  }));
  app.post('/content/guides/:key/decide', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES); manager(req);
    return CT.decideGuide(a, req.params.key, req.body || {});
  }));
  app.get('/content/guides/:key/versions', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES);
    return CT.guideVersions(a, req.params.key);
  }));
  app.post('/content/guides/:key/restore', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES); manager(req);
    return CT.restoreGuide(a, req.params.key, (req.body || {}).version);
  }));

  // ---------- articles (tenant local blog, admin editor shape) ----------
  app.post('/content/articles', raw(async (req, a) => {
    S.assertModule(req.ent, 'blog');
    return ART.create(a, req.body || {});
  }));
  app.get('/content/articles/:slug', raw(async (req, a) => {
    S.assertModule(req.ent, 'blog');
    return ART.get(a, req.params.slug);
  }));
  app.post('/content/articles/:slug/publish', raw(async (req, a) => {
    S.assertModule(req.ent, 'blog'); manager(req);
    return ART.publish(a, req.params.slug, req.body || {});
  }));
  app.post('/content/articles/:slug/withdraw', raw(async (req, a) => {
    S.assertModule(req.ent, 'blog'); manager(req);
    return ART.withdraw(a, req.params.slug);
  }));
  app.post('/content/articles/:slug/proposals/:run/decide', raw(async (req, a) => {
    S.assertModule(req.ent, 'blog');
    return ART.decide(a, req.params.slug, req.params.run, req.body || {});
  }));
  app.put('/content/articles/:slug/:lang', raw(async (req, a) => {
    S.assertModule(req.ent, 'blog');
    return ART.save(a, req.params.slug, req.params.lang, req.body || {});
  }));
  app.post('/content/articles/:slug/:lang/preview', raw(async (req, a) => {
    S.assertModule(req.ent, 'blog');
    return ART.preview(a, req.params.slug, req.params.lang, req.body || {});
  }));
  app.get('/content/articles/:slug/:lang/versions', raw(async (req, a) => {
    S.assertModule(req.ent, 'blog');
    return ART.versions(a, req.params.slug, req.params.lang);
  }));
  app.get('/content/articles/:slug/:lang/versions/:version', raw(async (req, a) => {
    S.assertModule(req.ent, 'blog');
    return ART.version(a, req.params.slug, req.params.lang, req.params.version);
  }));

  // ---------- commands (admin shape) ----------
  app.get('/commands', raw(async (req, a) => {
    S.assertModule(req.ent, 'commands');
    return CMD.list(a);
  }));
  app.post('/commands', raw(async (req, a) => {
    S.assertModule(req.ent, 'commands');
    const kind = (req.body || {}).kind;
    if (kind === 'article' || kind === 'blog' || kind === 'edit') S.assertModule(req.ent, 'blog');
    if (kind === 'social' || kind === 'share') S.assertModule(req.ent, 'social');
    return CMD.create(a, req.body || {});
  }));
  app.post('/commands/:id/cancel', raw(async (req, a) => {
    S.assertModule(req.ent, 'commands');
    return CMD.cancel(a, req.params.id);
  }));

  // ---------- connections / instant starts / blog keys / reveal ----------
  app.get('/content/connections', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES); manager(req);
    return CTC.get(a);
  }));
  app.put('/content/connections', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES); manager(req);
    return CTC.save(a, req.body || {});
  }));
  app.post('/content/connections/:what/test', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES); manager(req);
    return CTC.test(a, req.params.what);
  }));
  app.post('/content/connections/secrets/reveal', revealLimit, raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES); manager(req);
    const b = req.body || {};
    const row = (await query('SELECT password_hash FROM saas_tenant_users WHERE id=$1 AND tenant_id=$2',
      [req.tenantUser.id, req.tenant.id])).rows[0];
    const ok = row && await verifyPassword(String(b.password || ''), row.password_hash).catch(() => false);
    if (!ok) throw new HttpError(401, 'password is incorrect', 'bad_credentials');
    return CTC.revealTenantSecret(a, b.id);
  }));
  app.get('/content/instant-starts', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES); manager(req);
    return CTC.instantStarts(a);
  }));
  app.post('/content/instant-starts/:id/test', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES); manager(req);
    return CTC.testInstantStart(a, req.params.id);
  }));
  app.post('/content/instant-starts/:id/remove', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES); manager(req);
    return CTC.removeInstantStart(a, req.params.id);
  }));
  app.delete('/content/instant-starts/:id', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES); manager(req);
    return CTC.removeInstantStart(a, req.params.id);
  }));
  app.post('/content/instant-starts/:id', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES); manager(req);
    return CTC.saveInstantStart(a, req.params.id, req.body || {});
  }));
  // Blog keys belong to the platform blog app; the tenant blog is local.
  // Same shape, empty list, mutations refused (named deviation).
  app.get('/content/blog-keys', raw(async (req, a) => {
    S.assertModule(req.ent, 'blog'); manager(req);
    return CTC.blogKeys(a);
  }));
  app.post('/content/blog-keys', raw(async (req, a) => {
    S.assertModule(req.ent, 'blog'); manager(req);
    return CTC.createBlogKey(a, req.body || {});
  }));
  app.post('/content/blog-keys/:id/revoke', raw(async (req, a) => {
    S.assertModule(req.ent, 'blog'); manager(req);
    return CTC.revokeBlogKey(a, req.params.id);
  }));
  app.post('/content/blog-keys/:id/test', raw(async (req, a) => {
    S.assertModule(req.ent, 'blog'); manager(req);
    return CTC.testBlogKey(a, req.params.id);
  }));
  app.post('/content/blog-keys/:id/reveal', revealLimit, raw(async (req, a) => {
    S.assertModule(req.ent, 'blog'); manager(req);
    return CTC.revealBlogKey(a, req.params.id, req.body || {});
  }));
  app.post('/content/blog-keys/:id', raw(async (req, a) => {
    S.assertModule(req.ent, 'blog'); manager(req);
    return CTC.updateBlogKey(a, req.params.id, req.body || {});
  }));

  // ---------- knowledge (admin endpoints, tenant scope) ----------
  app.get('/content/knowledge-meta', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES);
    return { kinds: K.KINDS, data_schemas: K.DATA_SCHEMAS, counts: await K.summary(a) };
  }));
  app.get('/content/knowledge', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES);
    return K.list(a, req.query);
  }));
  app.post('/content/knowledge', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES);
    return K.upsert(a, req.body || {});
  }));
  app.post('/content/knowledge-bulk/status', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES); manager(req);
    return K.bulkStatus(a, req.body || {});
  }));
  app.get('/content/knowledge/:key', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES);
    return K.get(a, req.params.key);
  }));
  app.post('/content/knowledge/:key/status', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES); manager(req);
    return K.setStatus(a, req.params.key, (req.body || {}).status);
  }));
  app.get('/content/knowledge/:key/history', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES);
    return K.history(a, req.params.key);
  }));
  app.post('/content/knowledge/:key/revisions/:rev/restore', raw(async (req, a) => {
    gateAny(req, CONTENT_MODULES);
    return K.restore(a, req.params.key, req.params.rev);
  }));

  // ---------- media (admin shape + usages + orphans) ----------
  const presentMedia = (r) => ({ ...r, id: Number(r.id),
    alt: r.alt_ar || r.alt_en || null, url: r.url });
  app.get('/media', raw(async (req, a) => {
    S.assertModule(req.ent, 'media');
    const out = await require('../media/service').list(a,
      { kind: req.query.kind, tab: req.query.tab, lifecycle: req.query.lifecycle,
        limit: req.query.limit || 200 });
    const storage = await require('../media/storage').isReady().catch(() => false);
    return { items: out.items.map(presentMedia), upload_ready: !!storage,
      upload_note_ar: storage ? null
        : 'رفع الملفات المباشر غير مهيأ من إدارة المنصة حاليًا؛ يمكنك إضافة الصور والمقاطع برابطها المباشر.' };
  }));
  app.post('/media', raw(async (req, a) => {
    S.assertModule(req.ent, 'media');
    const usage = await S.usageFor(req.tenant.id);
    S.assertLimit(req.ent, usage, 'media_items');
    const row = await require('../media/service').register(a, req.body || {}, 'tenant-panel');
    return presentMedia(row);
  }));
  app.post('/media/upload',
    express.raw({ type: () => true, limit: '26mb' }),
    raw(async (req, a) => {
      S.assertModule(req.ent, 'media');
      const usage = await S.usageFor(req.tenant.id);
      S.assertLimit(req.ent, usage, 'media_items');
      const q = req.query || {};
      const row = await require('../media/storage').upload(a, req.body, {
        filename: q.filename || 'upload',
        type: req.get('content-type'),
        alt: q.alt, alt_ar: q.alt_ar || q.alt, alt_en: q.alt_en || q.alt,
        folder: q.folder,
      });
      return presentMedia(row);
    }));
  app.get('/media/orphans', raw(async (req, a) => {
    S.assertModule(req.ent, 'media'); manager(req);
    return require('../media/lifecycle').report(a);
  }));
  app.post('/media/orphans/delete', raw(async (req, a) => {
    S.assertModule(req.ent, 'media'); manager(req);
    return require('../media/lifecycle').deleteOrphans(a, req.body || {});
  }));
  app.post('/media/orphans/keep', raw(async (req, a) => {
    S.assertModule(req.ent, 'media'); manager(req);
    return require('../media/lifecycle').keepOrphans(a, req.body || {});
  }));
  // ---------- legacy thin routes, honest transitions ----------
  // Registered before ./panel and ./panel-parity, so these replace the old
  // handlers that flipped statuses locally or overwrote article data.
  const idOf = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
  const itemRow = async (req, id, extra = '') => {
    const row = idOf(id) && (await query(
      `SELECT * FROM content_items WHERE tenant_id=$1 AND id=$2 ${extra}`,
      [req.tenant.id, idOf(id)])).rows[0];
    if (!row) S.fail(404, 'content item not found', 'not_found');
    return row;
  };
  app.put('/blog', raw(async (req, a) => {
    S.assertModule(req.ent, 'blog');
    const b = req.body || {};
    if (b.data && b.data.command) S.fail(400, 'data.command is not accepted', 'bad_request');
    const title = S.clean(b.title, 300);
    if (!title) S.fail(400, 'title is required');
    const statusIn = ['draft', 'published', 'scheduled'].includes(b.status) ? b.status : 'draft';
    const publishAt = b.publish_at && !Number.isNaN(Date.parse(b.publish_at))
      ? new Date(b.publish_at) : null;
    if (statusIn === 'scheduled' && !publishAt) S.fail(400, 'scheduled articles need publish_at');
    if (statusIn !== 'draft') manager(req);
    const wantedId = b.id == null ? null : idOf(b.id);
    if (b.id != null && !wantedId) S.fail(404, 'article not found', 'not_found');
    const usage = await S.usageFor(req.tenant.id);
    const row = await tx(async (db) => {
      await SC.ensureTenantContent(db, req.tenant.id);
      let cur = null;
      if (wantedId) {
        cur = (await db.query(
          `SELECT * FROM content_items WHERE tenant_id=$1 AND id=$2 AND stream='blog'
             AND kind='article' FOR UPDATE`, [req.tenant.id, wantedId])).rows[0];
        if (!cur) S.fail(404, 'article not found', 'not_found');
      }
      const slugIn = b.slug ? String(b.slug).trim().toLowerCase() : null;
      if (slugIn && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slugIn)) S.fail(400, 'slug must be lowercase-hyphenated');
      if (cur && slugIn && slugIn !== cur.slug
          && ['published', 'scheduled'].includes(cur.status)) {
        S.fail(409, 'the slug cannot change after scheduling or publishing', 'slug_locked');
      }
      const slug = slugIn || (cur && cur.slug)
        || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      if (!slug) S.fail(400, 'slug is required');
      const clash = (await db.query(
        `SELECT id FROM content_items WHERE tenant_id=$1 AND slug=$2 AND kind='article'
           AND status <> 'cancelled' AND ($3::bigint IS NULL OR id <> $3)`,
        [req.tenant.id, slug, cur ? cur.id : null])).rows[0];
      if (clash) S.fail(409, 'an article with this slug already exists', 'slug_taken');
      // Merge, never overwrite: unrelated data keys, the other language and
      // excerpt_en survive a save that does not mention them.
      const data = { ...((cur && cur.data) || {}) };
      const set = (k, v, max) => { if (v !== undefined) data[k] = S.clean(v, max) || ''; };
      set('body_ar', b.body_ar, 60000); set('body_en', b.body_en, 60000);
      set('excerpt_ar', b.excerpt_ar, 600); set('excerpt_en', b.excerpt_en, 600);
      set('title_en', b.title_en, 300); set('category', b.category, 80);
      if (b.cover_url !== undefined) data.cover_url = S.clean(b.cover_url, 600) || '';
      if (b.data && typeof b.data === 'object') {
        for (const [k, v] of Object.entries(b.data)) if (k !== 'command') data[k] = v;
      }
      const langs = ART.tenantLangs(cur || { title, data, status: 'planned' });
      for (const lang of ['ar', 'en']) {
        const body = data[`body_${lang}`];
        if (!body && !langs[lang]) continue;
        const base = langs[lang] || { fields: {}, body: '', status: 'draft', date: null };
        langs[lang] = { ...base, body: body || base.body,
          fields: { ...base.fields,
            title: lang === 'ar' ? title : (data.title_en || base.fields.title || ''),
            description: data[`excerpt_${lang}`] || base.fields.description || '',
            category: data.category || base.fields.category || '',
            cover: data.cover_url || base.fields.cover || null },
          status: statusIn === 'draft' ? base.status : 'published',
          date: statusIn === 'draft' ? base.date
            : (publishAt || new Date()).toISOString(),
          updated: new Date().toISOString() };
      }
      if (statusIn === 'published' && !data.body_ar && !data.body_en) {
        S.fail(400, 'a published article needs a body');
      }
      const merged = ART.syncLegacy(data, langs, cur || { title });
      // A draft save never resets review/scheduled/published back to draft.
      const status = statusIn === 'published' ? 'published'
        : statusIn === 'scheduled' ? 'scheduled'
        : cur && ['review', 'changes', 'scheduled', 'published'].includes(cur.status)
          ? cur.status : 'planned';
      const when = statusIn === 'draft' ? (cur ? cur.publish_at : publishAt)
        : (publishAt || new Date());
      if (!cur) S.assertLimit(req.ent, usage, 'content_items');
      const url = await CT.articleUrl(req.tenant.id, slug);
      const out = cur
        ? (await db.query(
            `UPDATE content_items SET title=$3, slug=$4, status=$5, publish_at=$6,
               planned_for=COALESCE($7::date, planned_for), text=$8, data=$9,
               external_url=$10, updated_at=now()
              WHERE tenant_id=$1 AND id=$2 RETURNING *`,
            [req.tenant.id, cur.id, title, slug, status, when,
             /^\d{4}-\d{2}-\d{2}$/.test(String(b.planned_for || '')) ? b.planned_for : null,
             data.excerpt_ar || null, merged, url])).rows[0]
        : (await db.query(
            `INSERT INTO content_items(tenant_id, stream, kind, status, title, slug,
               publish_at, planned_for, text, data, external_url, created_by)
             VALUES ($1,'blog','article',$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
            [req.tenant.id, status, title, slug, when,
             /^\d{4}-\d{2}-\d{2}$/.test(String(b.planned_for || '')) ? b.planned_for : null,
             data.excerpt_ar || null, merged, url, a.label])).rows[0];
      for (const lang of ['ar', 'en']) {
        if (langs[lang]) await ART.addTenantVersion(db, req.tenant.id, out, lang, langs[lang], a);
      }
      return out;
    });
    return { ok: true, item: { ...CT.present(row),
      status: row.status === 'planned' ? 'draft' : row.status,
      title_en: (row.data || {}).title_en || '', body_ar: (row.data || {}).body_ar || '',
      body_en: (row.data || {}).body_en || '', excerpt_ar: (row.data || {}).excerpt_ar || '',
      excerpt_en: (row.data || {}).excerpt_en || '', category: (row.data || {}).category || '',
      cover_url: (row.data || {}).cover_url || '' } };
  }));
  app.put('/social/posts', raw(async (req, a) => {
    S.assertModule(req.ent, 'social');
    const b = req.body || {};
    if (b.data && b.data.command) S.fail(400, 'data.command is not accepted', 'bad_request');
    const text = S.clean(b.text, 6000);
    if (!text) S.fail(400, 'post text is required');
    const channel = (S.clean(b.channel, 40) || 'twitter') === 'x' ? 'twitter'
      : S.clean(b.channel, 40);
    if (!CTC.CHANNELS.includes(channel)) {
      S.fail(400, `channel must be one of ${CTC.CHANNELS.join(', ')} for publishing; other accounts can be listed as handles only`);
    }
    const publishAt = b.publish_at && !Number.isNaN(Date.parse(b.publish_at))
      ? new Date(b.publish_at) : null;
    // No local published claim: scheduled/published input becomes approved,
    // waiting for this tenant's Buffer; the engine/sync decide the rest.
    const status = ['scheduled', 'published', 'approved'].includes(b.status)
      ? 'approved' : b.status === 'review' ? 'review' : 'planned';
    if (status === 'approved') manager(req);
    const wantedId = b.id == null ? null : idOf(b.id);
    if (b.id != null && !wantedId) S.fail(404, 'post not found', 'not_found');
    const usage = await S.usageFor(req.tenant.id);
    const media = Array.isArray(b.media) ? b.media.slice(0, 35).map(m => ({
      type: m && m.type === 'video' ? 'video' : 'image', url: S.clean(m && m.url, 800),
      ...(m && (m.alt || m.alt_ar) ? { alt: S.clean(m.alt || m.alt_ar, 1000) } : {}),
      ...(m && m.thumbnail ? { thumbnail: S.clean(m.thumbnail, 800) } : {}),
    })).filter(m => m.url) : undefined;
    const row = await tx(async (db) => {
      await SC.ensureTenantContent(db, req.tenant.id);
      if (wantedId) {
        const cur = (await db.query(
          `SELECT * FROM content_items WHERE tenant_id=$1 AND id=$2 AND stream='social'
             AND kind='post' FOR UPDATE`, [req.tenant.id, wantedId])).rows[0];
        if (!cur) S.fail(404, 'post not found', 'not_found');
        if (['published', 'sending'].includes(cur.status)) {
          S.fail(409, 'this post already went out; it cannot be edited here', 'bad_transition');
        }
        const data = { ...(cur.data || {}) };
        if (b.data && typeof b.data === 'object') {
          for (const [k, v] of Object.entries(b.data)) if (k !== 'command') data[k] = v;
        }
        return (await db.query(
          `UPDATE content_items SET title=$3, text=$4, channel=$5, status=$6, publish_at=$7,
             planned_for=COALESCE($8::date, planned_for), media=COALESCE($9, media),
             data=$10, updated_at=now()
            WHERE tenant_id=$1 AND id=$2 RETURNING *`,
          [req.tenant.id, cur.id, text.slice(0, 120), text, channel, status,
           publishAt || cur.publish_at,
           /^\d{4}-\d{2}-\d{2}$/.test(String(b.planned_for || '')) ? b.planned_for : null,
           media ? JSON.stringify(media) : null, data])).rows[0];
      }
      S.assertLimit(req.ent, usage, 'content_items');
      const data = {};
      if (b.data && typeof b.data === 'object') {
        for (const [k, v] of Object.entries(b.data)) if (k !== 'command') data[k] = v;
      }
      return (await db.query(
        `INSERT INTO content_items(tenant_id, stream, kind, status, title, text, channel,
           publish_at, planned_for, media, data, created_by)
         VALUES ($1,'social','post',$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [req.tenant.id, status, text.slice(0, 120), text, channel, publishAt,
         /^\d{4}-\d{2}-\d{2}$/.test(String(b.planned_for || '')) ? b.planned_for : null,
         JSON.stringify(media || []), data, a.label])).rows[0];
    });
    return { ok: true, item: CT.present(row) };
  }));
  app.put('/calendar/:id', raw(async (req) => {
    gateAny(req, CONTENT_MODULES);
    const b = req.body || {};
    const cur = await itemRow(req, req.params.id);
    if (b.status && b.status !== cur.status) {
      S.fail(400, 'the calendar moves times only; use approve/return/cancel for status', 'bad_transition');
    }
    const publishAt = b.publish_at && !Number.isNaN(Date.parse(b.publish_at))
      ? new Date(b.publish_at) : null;
    const plannedFor = /^\d{4}-\d{2}-\d{2}$/.test(String(b.planned_for || ''))
      ? b.planned_for : null;
    const row = await tx(async (db) => {
      let data = cur.data || {};
      if (cur.kind === 'article' && publishAt && cur.status === 'scheduled') {
        const langs = ART.tenantLangs(cur);
        for (const lang of ['ar', 'en']) {
          if (langs[lang]) langs[lang] = { ...langs[lang], date: publishAt.toISOString() };
        }
        data = ART.syncLegacy(data, langs, cur);
      }
      return (await db.query(
        `UPDATE content_items SET publish_at=COALESCE($3, publish_at),
           planned_for=COALESCE($4::date, planned_for), data=$5, updated_at=now()
          WHERE tenant_id=$1 AND id=$2 AND status <> 'cancelled' RETURNING *`,
        [req.tenant.id, cur.id, publishAt, plannedFor, data])).rows[0];
    });
    return { ok: true, id: Number(row.id), status: row.status, publish_at: row.publish_at };
  }));
  app.post('/social/posts/:id/duplicate', raw(async (req, a) => {
    S.assertModule(req.ent, 'social');
    const src = await itemRow(req, req.params.id, "AND stream='social' AND kind='post' AND status <> 'cancelled'");
    const data = { ...(src.data || {}) };
    delete data.command; delete data.assets; delete data.thread;
    const row = (await query(
      `INSERT INTO content_items(tenant_id, stream, kind, status, title, text, channel,
         media, data, created_by)
       VALUES ($1,'social','post','planned',$2,$3,$4,$5,$6,$7) RETURNING *`,
      [req.tenant.id, src.title, src.text, src.channel,
       JSON.stringify(src.media || []), data, a.label])).rows[0];
    return { ok: true, id: Number(row.id), status: row.status, item: CT.present(row) };
  }));
  app.put('/social/buffer', raw(async (req, a) => {
    S.assertModule(req.ent, 'social'); manager(req);
    const b = req.body || {};
    if (b.api_key || b.enabled || b.queue_limit !== undefined || b.organization_id) {
      const saved = await CTC.save(a, { buffer: b });
      return { ok: true, buffer: saved.buffer };
    }
    const cur = await CTC.get(a);
    return { ok: true, buffer: cur.buffer,
      note_ar: 'اربط مفتاح Buffer الخاص بمنشأتك من تبويب الاتصالات؛ النشر يتم بحسابك أنت فقط.' };
  }));
  // Legacy simple-blog publish: title + body is enough here (the owner
  // explicitly pressed publish); the admin-shape article publish keeps
  // the full completeness checks. Languages present go live at `when`.
  const legacyArticlePublish = async (req, a, item, when) => {
    const langs = ART.tenantLangs(item);
    const present = ['ar', 'en'].filter(l => langs[l]
      && (langs[l].body || (langs[l].fields && langs[l].fields.title)));
    if (!present.length) S.fail(400, 'the article has no text yet', 'incomplete');
    for (const l of present) {
      langs[l] = { ...langs[l], status: 'published', date: when.toISOString(),
        updated: new Date().toISOString() };
    }
    const data = ART.syncLegacy(item.data || {}, langs, item);
    await query(`UPDATE content_items SET status=$3, publish_at=$4, data=$5,
        external_url=COALESCE(external_url, $6), updated_at=now()
      WHERE tenant_id=$1 AND id=$2`,
      [req.tenant.id, item.id, when > new Date() ? 'scheduled' : 'published',
       when, data, await CT.articleUrl(req.tenant.id, item.slug)]);
  };
  app.post('/content/:id(\\d+)/transition', raw(async (req, a) => {
    const b = req.body || {};
    const item = await itemRow(req, req.params.id);
    gateStream(req, item.stream === 'command' ? 'social' : item.stream);
    const publishAt = b.publish_at && !Number.isNaN(Date.parse(b.publish_at))
      ? new Date(b.publish_at) : null;
    let out;
    switch (b.action) {
      case 'start':
        if (!['planned', 'changes'].includes(item.status)) S.fail(409, `cannot start from ${item.status}`, 'bad_transition');
        out = (await query(`UPDATE content_items SET status='in_progress', updated_at=now()
          WHERE tenant_id=$1 AND id=$2 RETURNING *`, [req.tenant.id, item.id])).rows[0];
        break;
      case 'submit':
        if (!['planned', 'in_progress', 'changes'].includes(item.status)) S.fail(409, `cannot submit from ${item.status}`, 'bad_transition');
        out = (await query(`UPDATE content_items SET status='review', updated_at=now()
          WHERE tenant_id=$1 AND id=$2 RETURNING *`, [req.tenant.id, item.id])).rows[0];
        break;
      case 'approve':
        manager(req);
        if (item.kind === 'article') {
          // Legacy workflow keeps approved distinct from published; the
          // admin-shape approve (items/:id/approve) publishes per stream.
          if (item.status !== 'review') S.fail(409, `cannot approve from ${item.status}`, 'bad_transition');
          out = (await query(`UPDATE content_items SET status='approved',
              approved_by=$3, approved_at=now(), updated_at=now()
            WHERE tenant_id=$1 AND id=$2 RETURNING *`,
            [req.tenant.id, item.id, a.label])).rows[0];
        } else out = await CT.approveItem(a, item.id);
        break;
      case 'return':
        manager(req); out = await CT.returnItem(a, item.id, { note: b.note }); break;
      case 'cancel':
        manager(req); out = await CT.cancelItem(a, item.id); break;
      case 'retry':
        manager(req); out = await CT.retryItem(a, item.id); break;
      case 'schedule':
        manager(req);
        if (!publishAt && !item.publish_at) S.fail(400, 'scheduling needs publish_at');
        if (item.kind === 'article') {
          if (!['review', 'approved', 'scheduled'].includes(item.status)) {
            S.fail(409, `cannot schedule from ${item.status}`, 'bad_transition');
          }
          const when = publishAt || item.publish_at;
          await legacyArticlePublish(req, a, item, when);
          return { ok: true, id: Number(item.id),
            status: when > new Date() ? 'scheduled' : 'published',
            publish_at: when, from: item.status };
        }
        if (item.status !== 'review') S.fail(409, `cannot schedule from ${item.status}`, 'bad_transition');
        if (publishAt) await CT.updateItem(a, item.id, { publish_at: publishAt.toISOString() });
        out = await CT.approveItem(a, item.id);
        break;
      case 'publish':
        manager(req);
        if (!['review', 'approved', 'scheduled'].includes(item.status)) {
          S.fail(409, `cannot publish from ${item.status}`, 'bad_transition');
        }
        if (item.kind === 'article') {
          await legacyArticlePublish(req, a, item,
            publishAt && publishAt > new Date() ? publishAt : new Date());
          const row = await itemRow(req, item.id);
          return { ok: true, id: Number(row.id), status: row.status, publish_at: row.publish_at, from: item.status };
        }
        // A post is published by Buffer, never by flipping a local status:
        // approve it (due now) and let delivery + sync report the truth.
        if (!item.publish_at || item.publish_at > new Date()) {
          await CT.updateItem(a, item.id, { publish_at: new Date().toISOString() });
        }
        out = await CT.approveItem(a, item.id);
        break;
      case 'fail':
        S.fail(400, 'a post fails only when Buffer reports it; cancel it instead', 'bad_transition');
        break;
      default:
        S.fail(400, 'unknown workflow action');
    }
    const row = out && out.id ? out : await itemRow(req, item.id);
    return { ok: true, id: Number(row.id), status: row.status,
      publish_at: row.publish_at, from: item.status };
  }));
  app.put('/media', raw(async (req, a) => {
    S.assertModule(req.ent, 'media');
    const b = req.body || {};
    const usage = await S.usageFor(req.tenant.id);
    if (b.data) {
      S.assertLimit(req.ent, usage, 'media_items');
      const storage = require('../media/storage');
      if (!(await storage.isReady().catch(() => false))) {
        S.fail(503, 'file upload storage is not configured yet; add media by URL instead',
          'storage_not_configured');
      }
      const row = await storage.uploadBase64(a, { data: b.data,
        filename: S.clean(b.filename, 160) || 'upload', content_type: b.content_type,
        alt: b.alt, alt_ar: b.alt_ar || b.alt, alt_en: b.alt_en || b.alt });
      return { ok: true, item: presentMedia(row) };
    }
    S.assertLimit(req.ent, usage, 'media_items');
    let row;
    try {
      row = await require('../media/service').register(a, b, 'tenant-panel');
    } catch (e) {
      // Legacy PUT registered any external URL; keep that working (the
      // admin-shape POST /media stays bucket-validated). Tenant-scoped,
      // alt required, never deletable by the orphan lifecycle (no key).
      const url = S.clean(b.url, 1000);
      const alt = S.clean(b.alt_ar || b.alt || b.alt_en, 300);
      if (!/^https:\/\//.test(url || '') || !alt) throw e;
      row = (await query(
        `INSERT INTO media_assets(tenant_id, url, kind, alt_ar, alt_en, source, created_by)
         VALUES ($1,$2,$3,$4,$5,'tenant-panel',$6)
         ON CONFLICT (tenant_id, url) DO UPDATE SET alt_ar=EXCLUDED.alt_ar,
           alt_en=EXCLUDED.alt_en, deleted_at=NULL, deleted_by=NULL,
           lifecycle_status='active' RETURNING *`,
        [req.tenant.id, url, /\.(mp4|webm|mov)(\?|$)/i.test(url) ? 'video' : 'image',
         S.clean(b.alt_ar || b.alt, 300) || alt, S.clean(b.alt_en || b.alt, 300) || alt,
         a.label])).rows[0];
    }
    return { ok: true, item: presentMedia(row) };
  }));
  app.put('/media/:id', raw(async (req) => {
    S.assertModule(req.ent, 'media');
    const b = req.body || {};
    const row = (await query(
      `UPDATE media_assets SET alt_ar=COALESCE($3, alt_ar), alt_en=COALESCE($4, alt_en)
        WHERE tenant_id=$1 AND id=$2 AND deleted_at IS NULL RETURNING *`,
      [req.tenant.id, idOf(req.params.id) || 0,
       (b.alt_ar ?? b.alt) === undefined ? null : S.clean(b.alt_ar ?? b.alt, 300),
       (b.alt_en ?? b.alt) === undefined ? null : S.clean(b.alt_en ?? b.alt, 300)])).rows[0];
    if (!row) S.fail(404, 'media item not found', 'not_found');
    return { ok: true, item: presentMedia(row) };
  }));
  app.delete('/media/:id', raw(async (req, a) => {
    S.assertModule(req.ent, 'media');
    const row = (await query(
      `UPDATE media_assets SET deleted_at=now(), deleted_by=$3,
         lifecycle_status='deleted'
        WHERE tenant_id=$1 AND id=$2 AND deleted_at IS NULL RETURNING id`,
      [req.tenant.id, idOf(req.params.id) || 0, a.label])).rows[0];
    if (!row) S.fail(404, 'media item not found', 'not_found');
    return { ok: true };
  }));

}

module.exports = { mount, actorOf };
