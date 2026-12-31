'use strict';
/* Reputation HTTP surfaces — identical shapes in both panels:
 *   tenant:  /api/app/reputation/*   (module-gated, session tenant)
 *   admin:   /api/hub/reputation/*   (platform tenant, reputation perms)
 * Same handler table drives both, so buttons/workflow cannot drift. */
const express = require('express');
const { query } = require('../../db/pool');
const { asyncH } = require('../../lib/http');
const R = require('./service');
const G = require('./google');

const { clean, idOf, fail } = R;

function handlers(ctx) {
  // ctx(req) -> {tenantId, actor, businessName, canManage}
  const wrap = (fn, manage = false) => async (req) => {
    const c = await ctx(req);
    if (manage && !c.canManage) fail(403, 'صلاحيتك للقراءة فقط في وحدة السمعة', 'forbidden');
    return fn(c, req);
  };
  const list = (sql, params) => query(sql, params).then(r => ({ ok: true, items: r.rows }));
  return [
    ['get', '/overview', wrap(c => R.overview(c.tenantId))],
    ['get', '/connection', wrap(async c => ({
      ok: true, connection: R.presentConnection(await R.connectionFor(c.tenantId)),
      google_configured: G.configured(),
      connect_steps: [
        'اضغط «اربط قوقل بخطوة واحدة» وسجّل دخولك بحساب قوقل صاحب المنشأة.',
        'اختر منشأتك من قائمة حسابك — بلا أي معرفات أو أكواد.',
        'نربط الفروع بفروع Orbit تلقائيًا بالمطابقة، وتأكدها بنقرة.',
        'أول مزامنة تجلب التقييمات والصور والمنشورات والساعات تلقائيًا.',
      ],
    }))],
    ['post', '/connection/connect-url', wrap(c => ({ ok: true, ...R.connectUrl(c.tenantId, c.actor) }), true)],
    ['post', '/connection/disconnect', wrap(c => R.disconnect(c.tenantId, c.actor), true)],
    ['post', '/connection/review-link', wrap((c, req) =>
      R.setReviewLink(c.tenantId, c.actor, (req.body || {}).review_link), true)],
    ['post', '/sync', wrap(c => R.syncGoogle(c.tenantId, c.actor), true)],
    ['get', '/locations', wrap(c => list(
      `SELECT l.*, b.name_ar AS branch_name FROM rep_locations l
       LEFT JOIN orbit_booking_branches b ON b.id=l.branch_id
       WHERE l.tenant_id=$1 ORDER BY l.id`, [c.tenantId]))],
    ['post', '/locations', wrap(async (c, req) => {
      const b = req.body || {};
      const name = clean(b.name, 200);
      if (!name) fail(400, 'اسم الفرع مطلوب');
      const row = (await query(`INSERT INTO rep_locations
        (tenant_id, name, address, phone, website, description, hours, source)
        VALUES ($1,$2,$3,$4,$5,$6,$7,'manual') RETURNING *`,
      [c.tenantId, name, clean(b.address, 400), clean(b.phone, 40),
        clean(b.website, 500), clean(b.description, 2000),
        JSON.stringify(b.hours || {})])).rows[0];
      await R.suggestBranchMatches(c.tenantId);
      await R.audit(c.tenantId, c.actor, 'location_created', 'location', row.id);
      return { ok: true, item: row };
    }, true)],
    ['patch', '/locations/:id', wrap(async (c, req) => {
      const id = idOf(req.params.id);
      const cur = (await query('SELECT * FROM rep_locations WHERE tenant_id=$1 AND id=$2',
        [c.tenantId, id || -1])).rows[0];
      if (!cur) fail(404, 'الفرع غير موجود', 'not_found');
      const b = req.body || {};
      const applyAll = !!b.apply_all_locations;
      const fields = {
        name: clean(b.name, 200) || cur.name,
        address: b.address !== undefined ? clean(b.address, 400) : cur.address,
        phone: b.phone !== undefined ? clean(b.phone, 40) : cur.phone,
        website: b.website !== undefined ? clean(b.website, 500) : cur.website,
        description: b.description !== undefined ? clean(b.description, 2000) : cur.description,
        hours: b.hours !== undefined ? b.hours : cur.hours,
        photos: b.photos !== undefined ? b.photos : cur.photos,
      };
      const syncStatus = G.configured() && cur.google_location_id ? 'pending_google' : 'local_only';
      if (applyAll) {
        await query(`UPDATE rep_locations SET phone=$2, website=$3, description=$4,
          hours=$5, google_sync_status=$6, updated_at=now() WHERE tenant_id=$1`,
        [c.tenantId, fields.phone, fields.website, fields.description,
          JSON.stringify(fields.hours || {}), syncStatus]);
      }
      const row = (await query(`UPDATE rep_locations SET name=$2, address=$3, phone=$4,
        website=$5, description=$6, hours=$7, photos=$8, google_sync_status=$9,
        updated_at=now() WHERE tenant_id=$1 AND id=$10 RETURNING *`,
      [c.tenantId, fields.name, fields.address, fields.phone, fields.website,
        fields.description, JSON.stringify(fields.hours || {}),
        JSON.stringify(fields.photos || []), syncStatus, id])).rows[0];
      await R.audit(c.tenantId, c.actor, 'location_updated', 'location', id, { apply_all: applyAll });
      return { ok: true, item: row,
        note: syncStatus === 'pending_google'
          ? 'حُفظ محليًا وبانتظار الدفع إلى قوقل عند اكتمال الربط الحي.'
          : 'حُفظ محليًا. الدفع إلى قوقل يحتاج ربطًا حيًا مكتملًا.' };
    }, true)],
    ['post', '/locations/:id/match', wrap(async (c, req) => {
      const id = idOf(req.params.id);
      const branchId = idOf((req.body || {}).branch_id);
      const loc = (await query('SELECT id FROM rep_locations WHERE tenant_id=$1 AND id=$2',
        [c.tenantId, id || -1])).rows[0];
      if (!loc) fail(404, 'الفرع غير موجود', 'not_found');
      if (branchId) {
        const br = (await query(
          'SELECT id FROM orbit_booking_branches WHERE tenant_id=$1 AND id=$2',
          [c.tenantId, branchId])).rows[0];
        if (!br) fail(404, 'فرع Orbit غير موجود', 'not_found');
      }
      const row = (await query(`UPDATE rep_locations SET branch_id=$2,
        match_status=$3, updated_at=now() WHERE tenant_id=$1 AND id=$4 RETURNING *`,
      [c.tenantId, branchId, branchId ? 'confirmed' : 'unmatched', id])).rows[0];
      await R.audit(c.tenantId, c.actor, 'location_matched', 'location', id, { branch_id: branchId });
      return { ok: true, item: row };
    }, true)],
    ['get', '/branches', wrap(c => list(
      'SELECT id, name_ar AS name, address_ar AS address FROM orbit_booking_branches WHERE tenant_id=$1 ORDER BY sort, id',
      [c.tenantId]))],
    ['get', '/reviews', wrap((c, req) => {
      const q = req.query || {};
      const where = ['r.tenant_id=$1']; const params = [c.tenantId];
      if (q.status) { params.push(String(q.status)); where.push(`r.reply_status=$${params.length}`); }
      if (q.severity) { params.push(String(q.severity)); where.push(`r.severity=$${params.length}`); }
      if (q.rating) { params.push(Number(q.rating)); where.push(`r.rating=$${params.length}`); }
      if (q.location_id) { params.push(idOf(q.location_id) || -1); where.push(`r.location_id=$${params.length}`); }
      if (q.q) { params.push(`%${String(q.q).slice(0, 100)}%`); where.push(`(r.text ILIKE $${params.length} OR r.author_name ILIKE $${params.length})`); }
      return list(`SELECT r.*, l.name AS location_name FROM rep_reviews r
        LEFT JOIN rep_locations l ON l.id=r.location_id
        WHERE ${where.join(' AND ')} ORDER BY r.reviewed_at DESC, r.id DESC LIMIT 200`, params);
    })],
    ['post', '/reviews/import', wrap((c, req) => {
      const b = req.body || {};
      const items = Array.isArray(b.items) ? b.items
        : (b.csv ? R.parseCsv(b.csv) : [b]);
      return R.importReviews(c.tenantId, c.actor,
        items.map(i => ({ ...i, location_id: i.location_id || b.location_id })),
        b.csv ? 'csv' : 'manual', c.businessName);
    }, true)],
    ['patch', '/reviews/:id/reply', wrap((c, req) =>
      R.saveReplyDraft(c.tenantId, c.actor, req.params.id, req.body || {}), true)],
    ['post', '/reviews/:id/regenerate', wrap((c, req) =>
      R.regenerateDraft(c.tenantId, c.actor, req.params.id, c.businessName), true)],
    ['post', '/reviews/:id/approve', wrap((c, req) =>
      R.approveReply(c.tenantId, c.actor, req.params.id), true)],
    ['get', '/settings', wrap(async c => ({ ok: true, settings: await R.settingsFor(c.tenantId) }))],
    ['put', '/settings', wrap(async (c, req) => {
      const b = req.body || {};
      const cur = await R.settingsFor(c.tenantId);
      const tone = ['warm', 'formal', 'brief', 'apologetic'].includes(b.tone) ? b.tone : cur.tone;
      const dialect = ['saudi', 'fusha', 'en'].includes(b.dialect) ? b.dialect : cur.dialect;
      const row = (await query(`INSERT INTO rep_reply_settings
        (tenant_id, tone, dialect, signature, auto_reply_enabled, band_rules, notify)
        VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (tenant_id) DO UPDATE SET tone=EXCLUDED.tone, dialect=EXCLUDED.dialect,
          signature=EXCLUDED.signature, auto_reply_enabled=EXCLUDED.auto_reply_enabled,
          band_rules=EXCLUDED.band_rules, notify=EXCLUDED.notify, updated_at=now()
        RETURNING *`,
      [c.tenantId, tone, dialect,
        b.signature !== undefined ? clean(b.signature, 200) : cur.signature,
        b.auto_reply_enabled !== undefined ? !!b.auto_reply_enabled : !!cur.auto_reply_enabled,
        JSON.stringify(b.band_rules || cur.band_rules || {}),
        JSON.stringify(b.notify || cur.notify || {})])).rows[0];
      await R.audit(c.tenantId, c.actor, 'reply_settings_updated', 'settings', null,
        { auto_reply: row.auto_reply_enabled });
      return { ok: true, settings: row };
    }, true)],
    ['get', '/templates', wrap(c => list(
      'SELECT * FROM rep_templates WHERE tenant_id=$1 ORDER BY id', [c.tenantId]))],
    ['post', '/templates', wrap(async (c, req) => {
      const b = req.body || {};
      if (!clean(b.name, 120) || !clean(b.body, 2000)) fail(400, 'اسم القالب ونصه مطلوبان');
      const row = (await query(`INSERT INTO rep_templates
        (tenant_id, name, star_min, star_max, tone, body) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [c.tenantId, clean(b.name, 120),
        Math.min(5, Math.max(1, Number(b.star_min) || 1)),
        Math.min(5, Math.max(1, Number(b.star_max) || 5)),
        clean(b.tone, 30) || 'warm', clean(b.body, 2000)])).rows[0];
      await R.audit(c.tenantId, c.actor, 'template_created', 'template', row.id);
      return { ok: true, item: row };
    }, true)],
    ['patch', '/templates/:id', wrap(async (c, req) => {
      const b = req.body || {};
      const row = (await query(`UPDATE rep_templates SET
        name=COALESCE($3,name), star_min=COALESCE($4,star_min),
        star_max=COALESCE($5,star_max), tone=COALESCE($6,tone),
        body=COALESCE($7,body), active=COALESCE($8,active), updated_at=now()
        WHERE tenant_id=$1 AND id=$2 RETURNING *`,
      [c.tenantId, idOf(req.params.id) || -1, clean(b.name, 120),
        b.star_min ? Math.min(5, Math.max(1, Number(b.star_min))) : null,
        b.star_max ? Math.min(5, Math.max(1, Number(b.star_max))) : null,
        clean(b.tone, 30), clean(b.body, 2000),
        b.active === undefined ? null : !!b.active])).rows[0];
      if (!row) fail(404, 'القالب غير موجود', 'not_found');
      await R.audit(c.tenantId, c.actor, 'template_updated', 'template', row.id);
      return { ok: true, item: row };
    }, true)],
    ['get', '/posts', wrap(c => list(
      `SELECT p.*, l.name AS location_name FROM rep_posts p
       LEFT JOIN rep_locations l ON l.id=p.location_id
       WHERE p.tenant_id=$1 ORDER BY p.created_at DESC LIMIT 200`, [c.tenantId]))],
    ['post', '/posts', wrap(async (c, req) => {
      const b = req.body || {};
      if (!clean(b.body, 3000)) fail(400, 'نص المنشور مطلوب');
      const status = ['draft', 'pending_approval', 'scheduled'].includes(b.status)
        ? b.status : 'draft';
      const row = (await query(`INSERT INTO rep_posts
        (tenant_id, location_id, apply_all_locations, title, body, photo_url,
         cta_type, cta_url, status, scheduled_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [c.tenantId, idOf(b.location_id), !!b.apply_all_locations,
        clean(b.title, 200), clean(b.body, 3000), clean(b.photo_url, 800),
        ['learn_more', 'call', 'book', 'order', 'shop', 'sign_up'].includes(b.cta_type) ? b.cta_type : null,
        clean(b.cta_url, 800), status,
        b.scheduled_at ? new Date(b.scheduled_at) : null])).rows[0];
      await R.audit(c.tenantId, c.actor, 'post_created', 'post', row.id, { status });
      return { ok: true, item: row };
    }, true)],
    ['post', '/posts/:id/approve', wrap(async (c, req) => {
      const id = idOf(req.params.id);
      const post = (await query('SELECT * FROM rep_posts WHERE tenant_id=$1 AND id=$2',
        [c.tenantId, id || -1])).rows[0];
      if (!post) fail(404, 'المنشور غير موجود', 'not_found');
      const due = !post.scheduled_at || new Date(post.scheduled_at) <= new Date();
      let published = false; let note = null;
      if (due) {
        const conn = await R.connectionFor(c.tenantId);
        if (G.configured() && conn.status === 'connected' && (post.location_id || post.apply_all_locations)) {
          published = true; // per-location Google call below
          const locs = post.apply_all_locations
            ? (await query('SELECT * FROM rep_locations WHERE tenant_id=$1 AND google_location_id IS NOT NULL', [c.tenantId])).rows
            : [(await query('SELECT * FROM rep_locations WHERE tenant_id=$1 AND id=$2', [c.tenantId, post.location_id])).rows[0]].filter(Boolean);
          const { token } = await R.accessToken(c.tenantId).catch(() => ({ token: null }));
          if (!token) { published = false; note = 'المنشور معتمد وبانتظار اكتمال الربط الحي مع قوقل.'; }
          else {
            for (const loc of locs) {
              await G.createPost(token, conn.google_account_id, loc.google_location_id, {
                languageCode: 'ar', summary: post.body,
                ...(post.photo_url ? { media: [{ mediaFormat: 'PHOTO', sourceUrl: post.photo_url }] } : {}),
                ...(post.cta_type ? { callToAction: { actionType: post.cta_type.toUpperCase(), url: post.cta_url } } : {}),
              });
            }
          }
        } else {
          note = 'المنشور معتمد ومجدول محليًا. النشر على قوقل يحتاج ربطًا حيًا مكتملًا؛ لم يُنشر بعد.';
        }
      }
      const row = (await query(`UPDATE rep_posts SET
        status=$2, publish_status=$3, published_at=CASE WHEN $3='published' THEN now() ELSE published_at END,
        updated_at=now() WHERE tenant_id=$1 AND id=$4 RETURNING *`,
      [c.tenantId, published ? 'published' : (due ? 'scheduled' : 'scheduled'),
        published ? 'published' : 'pending_google', id])).rows[0];
      await R.audit(c.tenantId, c.actor, 'post_approved', 'post', id, { published });
      return { ok: true, item: row, published, note };
    }, true)],
    ['get', '/alerts', wrap(c => list(
      'SELECT * FROM rep_alerts WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 100',
      [c.tenantId]))],
    ['post', '/alerts/read', wrap(async (c, req) => {
      const id = idOf((req.body || {}).id);
      if (id) {
        await query('UPDATE rep_alerts SET read_at=now() WHERE tenant_id=$1 AND id=$2 AND read_at IS NULL',
          [c.tenantId, id]);
      } else {
        await query('UPDATE rep_alerts SET read_at=now() WHERE tenant_id=$1 AND read_at IS NULL',
          [c.tenantId]);
      }
      return { ok: true };
    }, true)],
    ['get', '/qa', wrap(c => list(
      `SELECT q.*, l.name AS location_name FROM rep_qa q
       LEFT JOIN rep_locations l ON l.id=q.location_id
       WHERE q.tenant_id=$1 ORDER BY q.created_at DESC LIMIT 200`, [c.tenantId]))],
    ['post', '/qa', wrap(async (c, req) => {
      const b = req.body || {};
      if (!clean(b.question, 1000)) fail(400, 'السؤال مطلوب');
      const row = (await query(`INSERT INTO rep_qa(tenant_id, location_id, question, answer, status)
        VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [c.tenantId, idOf(b.location_id), clean(b.question, 1000),
        clean(b.answer, 2000) || null,
        b.answer ? 'pending_approval' : 'unanswered'])).rows[0];
      await R.audit(c.tenantId, c.actor, 'qa_created', 'qa', row.id);
      return { ok: true, item: row };
    }, true)],
    ['patch', '/qa/:id', wrap(async (c, req) => {
      const b = req.body || {};
      const approve = !!b.approve;
      const row = (await query(`UPDATE rep_qa SET
        answer=COALESCE($3,answer),
        status=CASE WHEN $4 THEN 'answered' WHEN $3 IS NOT NULL THEN 'pending_approval' ELSE status END,
        publish_status=CASE WHEN $4 THEN 'pending_google' ELSE publish_status END,
        updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING *`,
      [c.tenantId, idOf(req.params.id) || -1, clean(b.answer, 2000), approve])).rows[0];
      if (!row) fail(404, 'السؤال غير موجود', 'not_found');
      await R.audit(c.tenantId, c.actor, approve ? 'qa_approved' : 'qa_answered', 'qa', row.id);
      return { ok: true, item: row,
        note: approve ? 'الإجابة معتمدة محليًا؛ نشرها على قوقل يحتاج ربطًا حيًا مكتملًا.' : null };
    }, true)],
    ['get', '/audit', wrap(c => list(
      'SELECT * FROM rep_audit WHERE tenant_id=$1 ORDER BY created_at DESC, id DESC LIMIT 200',
      [c.tenantId]))],
    ['get', '/report', wrap(async c => ({ ok: true, csv: await R.reportCsv(c.tenantId) }))],
    ['get', '/review-qr', wrap(async c => {
      const conn = await R.connectionFor(c.tenantId);
      if (!conn.review_link) return { ok: true, qr: null, review_link: null };
      const QR = require('qrcode');
      const qr = await QR.toDataURL(conn.review_link, { width: 320, margin: 2 });
      return { ok: true, qr, review_link: conn.review_link };
    })],
  ];
}

/* Read-only sample preview for tenants whose plan does not include
 * reputation (starter/trial): every tab browsable with labelled sample
 * data, no connection and no real action — those stay module-gated. */
const PREVIEW = {
  preview: true,
  note_ar: 'معاينة ببيانات عينة — سمعة قوقل تبدأ من الباقة المتوسطة. رقِّ باقتك لربط منشأتك وإدارة تقييماتك فعليًا.',
  totals: { avg_rating: 4.6, reviews: 128, awaiting_approval: 3, critical: 1, wont_return: 2 },
  tabs: [
    ['overview', 'نظرة عامة', 'متوسط التقييم واتجاهه، مسودات بانتظار اعتمادك، والحوادث التي تحتاج تدخلك.'],
    ['reviews', 'التقييمات والردود', 'تقييمات قوقل في صندوق واحد، ومسودة رد جاهزة لكل تقييم تنتظر اعتمادك قبل النشر.'],
    ['analysis', 'الشكاوى والتحليل', 'أسباب الشكاوى، الحوادث الخطيرة، من قالوا لن يعودوا، والموظفون المذكورون بالاسم.'],
    ['posts', 'منشورات قوقل', 'منشورات مجدولة لملف منشأتك بصور وأزرار، باعتمادك قبل النشر.'],
    ['profile', 'ملف المنشأة والفروع', 'ساعات العمل والهاتف والروابط والصور لكل فرع من مكان واحد.'],
    ['qa', 'الأسئلة والأجوبة', 'أسئلة العملاء على قوقل وإجابات باعتمادك.'],
    ['alerts', 'التنبيهات', 'تنبيه فوري عند تقييم جديد أو حادثة خطيرة.'],
    ['settings', 'إعدادات الرد والقوالب', 'نبرة الرد وقوالبه وقواعد الاعتماد لكل فئة نجوم.'],
    ['reports', 'التقارير والتدقيق', 'تقارير سمعة دورية ومقارنة فروع وتصدير.'],
  ].map(([key, label, desc]) => ({ key, label, desc })),
  sample_reviews: [
    { author: 'سارة (عينة)', rating: 5, text: 'خدمة ممتازة وتعامل راقٍ، أنصح فيهم.', draft: 'شكرًا سارة، سعيدين بخدمتك وننتظرك دائمًا.' },
    { author: 'محمد (عينة)', rating: 2, text: 'انتظار طويل يوم الجمعة.', draft: 'نعتذر عن الانتظار يا محمد، زدنا فريق نهاية الأسبوع ونعوضك في زيارتك القادمة.' },
  ],
};
function mountTenant(app, A, assertModule) {
  const router = express.Router();
  router.get('/preview', A(async (req) => ({ ok: true, ...PREVIEW,
    entitled: !!(req.ent && req.ent.modules.reputation && req.ent.modules.reputation.enabled) })));
  const ctx = async (req) => {
    assertModule(req.ent, 'reputation');
    return { tenantId: req.tenant.id,
      actor: `tenant:${req.tenantUser.email}`,
      businessName: req.tenant.name || '',
      canManage: ['owner', 'admin', 'manager'].includes(req.tenantUser.role) };
  };
  for (const [method, path, fn] of handlers(ctx)) {
    router[method](path, A(async (req) => fn(req)));
  }
  app.use('/reputation', router);
  // OAuth callback: Google redirects the owner's browser here; the
  // signed state binds it to the tenant, then back to the panel.
  app.get('/reputation/google/callback', asyncH(async (req, res) => {
    try {
      await R.connectCallback(req.query.code, req.query.state, 'google-oauth');
      res.redirect('/app#/reputation?connected=1');
    } catch (e) {
      res.redirect(`/app#/reputation?connect_error=${encodeURIComponent(e.code || 'failed')}`);
    }
  }));
}
function mountAdmin(router, A, requirePerm, platformTenant) {
  const sub = express.Router();
  const ctx = async (req) => {
    requirePerm(req.actor, 'reputation.read');
    const t = await platformTenant();
    return { tenantId: t.id, actor: req.actor.label, businessName: t.name || '',
      canManage: req.actor.permissions.has('*') || req.actor.permissions.has('reputation.manage')
        || req.actor.roles.includes('super_admin') };
  };
  for (const [method, path, fn] of handlers(ctx)) {
    sub[method](path, A(async (_actor, req) => fn(req)));
  }
  router.use('/reputation', sub);
}
module.exports = { mountTenant, mountAdmin, handlers };
