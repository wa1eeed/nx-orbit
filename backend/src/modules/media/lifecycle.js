'use strict';
/* R2 media lifecycle (owner decisions 6.99 and 6.100).
 *
 * Rule: R2 keeps only files that are displayed or approved. While a page is
 * being developed, trial uploads are shown in drafts for approval; once the
 * owner approves/publishes, anything no live document references any more is
 * an orphan and is deleted, so unapproved trials never accumulate in R2.
 *
 * How it works:
 *  - References are collected from live documents only: landing page working
 *    copies + published snapshots, site pages (working + live), the landing
 *    hub, content items (blog/social), and approved knowledge entries.
 *    Old landing revisions are deliberately NOT references: keeping every
 *    revision's media would keep every trial forever. A rollback to an old
 *    revision can therefore point at a deleted file; the orphan grace period,
 *    the advance notice and the keep exemption below are the safeguard.
 *  - refresh() marks registered files orphaned when unreferenced and active
 *    again when referenced. It runs after landing page updates/publishes
 *    (replacement cleanup + approval cleanup) and on demand from /admin.
 *  - Deletion is manual or scheduled (owner 6.100): an owner
 *    (settings.manage) can confirm an immediate delete in /admin, and an
 *    orphan still unreferenced after AUTO_DELETE_DAYS is deleted
 *    automatically by tick(), with the owner notified NOTICE_DAYS before and
 *    able to keep (exempt) the file instead. Either way references are
 *    re-checked at delete time, recent uploads are protected by a grace
 *    period, the R2 object is removed, the registry row is kept as deleted,
 *    and every deletion is audited. Referenced files are never deleted.
 *  - Objects in R2 under the Hub prefix that were never registered (e.g. a
 *    signed upload that was never completed into the library) are reported
 *    as unregistered orphans and can be deleted or kept the same way. Blog
 *    files live under blog/ in the same bucket and are out of scope here;
 *    they are owned by the blog app. */
const { query, tx } = require('../../db/pool');
const { requirePerm } = require('../../core/actor');
const { audit } = require('../../core/audit');
const { HttpError } = require('../../lib/http');
const MU = require('../../core/media-url');
const SC = require('../content/scope');

const GRACE_HOURS = 24; // a fresh upload may not be placed in a document yet
const AUTO_DELETE_DAYS = 30; // orphaned this long -> scheduled deletion (owner 6.100)
const NOTICE_DAYS = 7;
const STATIC_SHARE_IMAGES = [
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/commerce/2026/12/commerce-offer-ar-v2-1200x630-77d48033.jpg', '/ar/solutions/commerce/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/commerce/2026/12/commerce-offer-en-v2-1200x630-6103489d.jpg', '/en/solutions/commerce/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/fintech/2026/12/fintech-offer-ar-v2-1200x630-ab302113.jpg', '/ar/sectors/fintech/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/fintech/2026/12/fintech-offer-en-v2-1200x630-b65d81c9.jpg', '/en/sectors/fintech/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/landing/booking/2026/12/booking-offer-ar-v3-1200x630-60ce4fc6.jpg', '/ar/sectors/booking/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/landing/booking/2026/12/booking-offer-en-v3-1200x630-97d76021.jpg', '/en/sectors/booking/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/landing/insurtech/2026/12/insurtech-offer-ar-v2-1200x630-35b46322.jpg', '/ar/sectors/insurtech/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/landing/insurtech/2026/12/insurtech-offer-en-v2-1200x630-214c7fce.jpg', '/en/sectors/insurtech/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/landing/healthtech/2026/12/healthtech-offer-ar-v2-1200x630-00635035.jpg', '/ar/sectors/healthtech/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/landing/healthtech/2026/12/healthtech-offer-en-v2-1200x630-61b53726.jpg', '/en/sectors/healthtech/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/proptech/2026/12/proptech-offer-ar-1200x630-38a3d97b.jpg', '/ar/sectors/proptech/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/proptech/2026/12/proptech-offer-en-1200x630-b1032b00.jpg', '/en/sectors/proptech/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/ecommerce/2026/12/ecommerce-offer-ar-v2-1200x630-9a7e356c.jpg', '/ar/sectors/ecommerce/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/ecommerce/2026/12/ecommerce-offer-en-v2-1200x630-23a1ed4f.jpg', '/en/sectors/ecommerce/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/sectors/2026/12/sectors-offer-ar-1200x630-86f547b1.jpg', '/ar/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/sectors/2026/12/sectors-offer-en-1200x630-08e6d8e5.jpg', '/en/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/logistics/2026/12/logistics-offer-ar-1200x630-d83c0793.jpg', '/ar/sectors/logistics/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/logistics/2026/12/logistics-offer-en-1200x630-1f8b4bcb.jpg', '/en/sectors/logistics/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/on-demand/2026/12/on-demand-offer-ar-1200x630-7acc4453.jpg', '/ar/sectors/on-demand/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/on-demand/2026/12/on-demand-offer-en-1200x630-de6d7656.jpg', '/en/sectors/on-demand/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/blockchain/2026/12/blockchain-offer-ar-v2-1200x630-20a948dd.jpg', '/ar/sectors/blockchain/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/blockchain/2026/12/blockchain-offer-en-v2-1200x630-0d056dee.jpg', '/en/sectors/blockchain/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/business-systems/2026/12/business-systems-offer-ar-1200x630-982f521f.jpg', '/ar/sectors/business-systems/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/business-systems/2026/12/business-systems-offer-en-1200x630-27fc2279.jpg', '/en/sectors/business-systems/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/launch/2026/12/launch-offer-ar-v4-1200x630-f58196db.jpg', '/ar/services/launch/'],
  ['https://pub-c9deab024d154a8e802f9651f954ec00.r2.dev/hub/site/launch/2026/12/launch-offer-en-v4-1200x630-621dac73.jpg', '/en/services/launch/'],
];
 // owner is notified this many days before scheduled deletion
const fail = (m, s = 400) => { throw new HttpError(s, m, s === 400 ? 'bad_request' : 'conflict'); };

/** Every media-bucket URL inside a JSON/text value, canonicalised. */
function extractUrls(value, out = new Set()) {
  if (value == null) return out;
  if (typeof value === 'string') {
    for (const base of [MU.publicUrl(), ...MU.oldUrls()]) {
      let i = value.indexOf(base + '/');
      while (i !== -1) {
        const m = /^[^\s"'<>)\\\]]+/.exec(value.slice(i));
        if (m) out.add(MU.canonical(m[0].replace(/[.,;]+$/, '')));
        i = value.indexOf(base + '/', i + base.length);
      }
    }
    return out;
  }
  if (Array.isArray(value)) { for (const v of value) extractUrls(v, out); return out; }
  if (typeof value === 'object') { for (const v of Object.values(value)) extractUrls(v, out); }
  return out;
}

/** Where each referenced URL is displayed: Map<url, [{type,label,ref}]>.
 * Types: landing | site | article | social | knowledge | offers. The admin
 * media library renders these as usage tags on every file card. */
async function policyFor(db, tid) {
  if (await SC.isPlatformScope(tid, db))
    return { auto_delete_days: AUTO_DELETE_DAYS, notice_days: NOTICE_DAYS, grace_hours: GRACE_HOURS };
  const r = (await db.query(`SELECT media_auto_delete_days, media_notice_days, media_grace_hours
    FROM tenant_content_connections WHERE tenant_id=$1`, [tid])).rows[0];
  return r ? { auto_delete_days: r.media_auto_delete_days, notice_days: r.media_notice_days, grace_hours: r.media_grace_hours }
    : { auto_delete_days: AUTO_DELETE_DAYS, notice_days: NOTICE_DAYS, grace_hours: GRACE_HOURS };
}
async function collectUsage(db = { query }, tenantId = null) {
  const tid = tenantId || await SC.platformTenantId(db);
  const platform = await SC.isPlatformScope(tid, db);
  const usage = new Map();
  const add = (value, tag) => {
    for (const url of extractUrls(value)) {
      const list = usage.get(url) || [];
      if (!list.some(t => t.type === tag.type && t.ref === tag.ref)) list.push(tag);
      usage.set(url, list);
    }
  };
  if (platform) {
    for (const r of (await db.query('SELECT slug, internal_name, status, doc, published_snapshot FROM landing_pages')).rows) {
      const tag = { type: 'landing', label: r.internal_name || r.slug, ref: r.slug, status: r.status };
      add(r.doc, tag); add(r.published_snapshot, tag);
    }
    for (const r of (await db.query('SELECT content FROM landing_hub')).rows)
      add(r.content, { type: 'offers', label: 'Offers hub', ref: '/landing' });
    for (const r of (await db.query('SELECT path, name, doc, live_doc FROM site_pages')).rows) {
      const tag = { type: 'site', label: r.name || r.path, ref: r.path };
      add(r.doc, tag); add(r.live_doc, tag);
    }
  } else {
    // Tenant sources: design draft+published, branding/settings (logo),
    // products. Plans and booking services carry no image field today.
    for (const r of (await db.query('SELECT draft, published FROM tenant_designs WHERE tenant_id=$1', [tid])).rows) {
      add(r.draft, { type: 'design', label: 'Design draft', ref: 'design' });
      add(r.published, { type: 'design', label: 'Published design', ref: 'design' });
    }
    for (const r of (await db.query('SELECT branding, settings FROM saas_tenants WHERE id=$1', [tid])).rows) {
      add(r.branding, { type: 'logo', label: 'Branding / logo', ref: 'branding' });
      add(r.settings, { type: 'settings', label: 'Store settings', ref: 'settings' });
    }
    for (const r of (await db.query('SELECT slug, name_ar, image_url, description_ar, description_en FROM orbit_products WHERE tenant_id=$1', [tid])).rows)
      add([r.image_url, r.description_ar, r.description_en],
        { type: 'product', label: r.name_ar || r.slug, ref: r.slug });
  }
  for (const r of (await db.query("SELECT stream, kind, status, title, slug, channel, text, media, data FROM content_items WHERE tenant_id=$1 AND status <> 'cancelled'", [tid])).rows) {
    const isArticle = r.kind === 'article';
    const tag = { type: isArticle ? 'article' : 'social',
      label: r.title || r.slug || r.channel || r.stream, ref: r.slug || r.channel || String(r.stream), status: r.status };
    add(r.text, tag); add(r.media, tag); add(r.data, tag);
  }
  // Site offers (owner 6.152) display their image on the offers hub and in
  // the marketer portal; count it as usage so it is never orphaned.
  if (platform) {
    for (const r of (await db.query('SELECT path, service_name, image_url FROM site_offers')).rows)
      add(r.image_url, { type: 'offers', label: r.service_name || r.path, ref: r.path });
    for (const [url, ref] of STATIC_SHARE_IMAGES)
      add(url, { type: 'site', label: ref, ref });
  }
  for (const r of (await db.query("SELECT key, title, data, body FROM knowledge_entries WHERE tenant_id=$1 AND status = 'approved'", [tid])).rows) {
    const tag = { type: 'knowledge', label: r.title || r.key, ref: r.key };
    add(r.data, tag); add(r.body, tag);
  }
  return usage;
}

/** URLs referenced by live documents (see header for what counts). */
async function collectReferences(db = { query }, tenantId = null) {
  return new Set((await collectUsage(db, tenantId)).keys());
}

/** Mark registered files orphaned/active from current references. Returns counts. */
async function refresh(db = { query }, reason = 'unreferenced', tenantId = null) {
  const tid = tenantId || await SC.platformTenantId(db);
  const refs = await collectReferences(db, tid);
  const rows = (await db.query("SELECT id, url, lifecycle_status FROM media_assets WHERE tenant_id=$1 AND lifecycle_status <> 'deleted' AND deleted_at IS NULL", [tid])).rows;
  let orphaned = 0, reactivated = 0;
  for (const r of rows) {
    const referenced = refs.has(MU.canonical(r.url));
    if (!referenced && r.lifecycle_status === 'active') {
      await db.query("UPDATE media_assets SET lifecycle_status='orphaned', orphaned_at=now(), orphan_reason=$3 WHERE tenant_id=$1 AND id=$2", [tid, r.id, reason]);
      orphaned++;
    } else if (referenced && r.lifecycle_status === 'orphaned') {
      await db.query("UPDATE media_assets SET lifecycle_status='active', orphaned_at=NULL, orphan_reason=NULL, retained_at=NULL, retained_by=NULL, expiry_notified_at=NULL WHERE tenant_id=$1 AND id=$2", [tid, r.id]);
      reactivated++;
    }
  }
  return { referenced: refs.size, registered: rows.length, orphaned, reactivated };
}

/** Fire-and-forget refresh after a landing change; never breaks the change itself. */
function refreshSoon(reason, tenantId = null) {
  setImmediate(() => refresh({ query }, reason, tenantId).catch(() => { /* surfaced by the next scan */ }));
}

/**
 * Orphan report for /admin: registered orphans plus unregistered R2 objects
 * under the Hub prefix. Each entry says whether it is past the grace period
 * and therefore deletable.
 */
async function report(actor) {
  requirePerm(actor, 'settings.manage');
  const tid = await SC.scopeOf(actor);
  const platform = await SC.isPlatformScope(tid);
  const policy = await policyFor({ query }, tid);
  const S = require('./storage');
  const summary = await refresh({ query }, 'admin scan', tid);
  const usage = await collectUsage({ query }, tid);
  const refs = new Set(usage.keys());
  const graceMs = policy.grace_hours * 3600e3;
  const now = Date.now();
  const schedule = (orphanedAt, retainedAt) => {
    if (!orphanedAt || retainedAt) return { auto_delete_at: null, days_left: null };
    const at = new Date(orphanedAt).getTime() + policy.auto_delete_days * 86400e3;
    return { auto_delete_at: new Date(at).toISOString(), days_left: Math.max(0, Math.ceil((at - now) / 86400e3)) };
  };
  // Objects actually present in R2 under the Hub prefix (when configured):
  // a registered file absent here is missing/deleted and belongs in the
  // orphan tab, not as an empty card in the displayed tab.
  let objects = null, storageReady = false, listError = null, prefix = 'hub', publicUrl = MU.publicUrl();
  try {
    const c = await S.effective();
    prefix = c.prefix; publicUrl = c.publicUrl;
    storageReady = !!(c.accessKeyId && c.secretAccessKey && (c.accountId || c.endpoint));
    if (storageReady) {
      const slug = platform ? null
        : (await query('SELECT slug FROM saas_tenants WHERE id=$1', [tid])).rows[0].slug;
      const scopePrefix = platform ? c.prefix + '/' : `${c.prefix}/tenants/${slug}/`;
      objects = (await S.listObjects(scopePrefix))
        .filter(o => platform ? !o.key.startsWith(`${c.prefix}/tenants/`) : true);
    }
  } catch (e) { listError = e.message; }
  const present = objects ? new Set(objects.map(o => MU.canonical(`${publicUrl}/${o.key}`))) : null;
  const rows = (await query(
    `SELECT id, url, kind, bytes, source, created_by, created_at, lifecycle_status,
            orphaned_at, orphan_reason, retained_at, deleted_at, deleted_by, page_id
       FROM media_assets WHERE tenant_id=$1 ORDER BY created_at`, [tid])).rows;
  const registered = [];
  for (const r of rows) {
    const url = MU.canonical(r.url);
    const onBucket = url.startsWith(publicUrl + '/' + prefix + '/');
    const missing = !!(present && onBucket && !present.has(url) && r.lifecycle_status !== 'deleted');
    const referenced = refs.has(url);
    if (r.lifecycle_status === 'active' && !missing) continue; // displayed tab
    registered.push({ ...r, url, registered: true, missing,
      deleted: r.lifecycle_status === 'deleted',
      referenced, usages: usage.get(url) || [],
      age_hours: Math.floor((now - new Date(r.created_at)) / 3600e3),
      // Missing/deleted records are registry cleanup: always deletable.
      // Referenced-but-missing is flagged for repair, never auto-deleted.
      deletable: r.lifecycle_status === 'deleted' || missing ? !referenced
        : now - new Date(r.created_at) > graceMs,
      ...schedule(r.orphaned_at, r.retained_at) });
  }
  let unregistered = [];
  if (objects) {
    const known = new Set(rows.map(r => MU.canonical(r.url)));
    unregistered = objects
      .map(o => ({ key: o.key, url: `${publicUrl}/${o.key}`, bytes: o.bytes, created_at: o.lastModified,
        registered: false, missing: false, deleted: false, referenced: false, usages: [],
        age_hours: Math.floor((now - new Date(o.lastModified)) / 3600e3),
        deletable: now - new Date(o.lastModified) > graceMs,
        auto_delete_at: null, days_left: null }))
      .filter(o => !known.has(MU.canonical(o.url)) && !refs.has(MU.canonical(o.url)));
  }
  const all = [...registered, ...unregistered];
  return { summary, grace_hours: policy.grace_hours, auto_delete_days: policy.auto_delete_days, notice_days: policy.notice_days,
    storage_ready: storageReady, list_error: listError,
    orphans: all, total_bytes: all.reduce((n, o) => n + Number(o.bytes || 0), 0),
    deletable: all.filter(o => o.deletable).length };
}

/**
 * Delete confirmed orphans from R2. Owner-only, explicit confirmation and a
 * reason are required, references are re-checked immediately before each
 * deletion, and the grace period is enforced unless the owner forces it with
 * the same confirmation (recorded in the audit log).
 */
async function deleteOrphans(actor, x = {}) {
  requirePerm(actor, 'settings.manage');
  const tid = await SC.scopeOf(actor);
  const platform = await SC.isPlatformScope(tid);
  const policy = await policyFor({ query }, tid);
  if (x.confirm !== true) fail('deletion needs explicit confirmation');
  const reason = String(x.reason || '').trim().slice(0, 300);
  if (!reason) fail('deletion needs a reason');
  const ids = [...new Set((x.ids || []).map(Number).filter(Number.isInteger))].slice(0, 200);
  const keys = [...new Set((x.keys || []).map(String))].slice(0, 200);
  if (!ids.length && !keys.length) fail('nothing selected');
  const S = require('./storage');
  const c = await S.effective();
  if (!(c.accessKeyId && c.secretAccessKey && (c.accountId || c.endpoint))) fail('storage is not configured', 503);
  const refs = await collectReferences({ query }, tid);
  const graceMs = policy.grace_hours * 3600e3;
  const deleted = [], skipped = [];
  const targets = [];
  if (ids.length) {
    const rows = (await query('SELECT * FROM media_assets WHERE tenant_id=$1 AND id = ANY($2)', [tid, ids])).rows;
    for (const r of rows) targets.push({ id: r.id, url: r.url, created_at: r.created_at, status: r.lifecycle_status, retained: !!r.retained_at });
    for (const id of ids) if (!rows.some(r => Number(r.id) === id)) skipped.push({ id, why: 'not found' });
  }
  for (const key of keys) targets.push({ key, url: `${c.publicUrl}/${key}`, created_at: null, status: 'unregistered' });
  for (const t of targets) {
    const url = MU.canonical(t.url);
    // Safety re-check at delete time: a file referenced by any live document
    // is never deleted, whatever the earlier report said.
    if (refs.has(url)) { skipped.push({ url, why: 'referenced by a live document' }); continue; }
    if (t.status === 'deleted') {
      // Registry cleanup for an already-deleted file (empty card): purge the row.
      await tx(async (db) => {
        await db.query('DELETE FROM media_assets WHERE tenant_id=$1 AND id=$2', [tid, t.id]);
        await audit(db, actor, 'media.purge_deleted_record', { entityType: 'media_asset', entityId: t.id,
          before: { url }, meta: { reason } });
      });
      deleted.push(url); continue;
    }
    if (t.created_at && Date.now() - new Date(t.created_at) <= graceMs && x.force !== true) {
      skipped.push({ url, why: `inside the ${policy.grace_hours}h grace period` }); continue;
    }
    const key = t.key || url.slice(c.publicUrl.length + 1);
    const slug = platform ? null
      : (await query('SELECT slug FROM saas_tenants WHERE id=$1', [tid])).rows[0].slug;
    const inScope = platform
      ? key.startsWith(c.prefix + '/') && !key.startsWith(`${c.prefix}/tenants/`)
      : key.startsWith(`${c.prefix}/tenants/${slug}/`);
    if (!inScope || key.includes('..')) { skipped.push({ url, why: platform ? 'outside the Hub folder' : 'outside your media folder' }); continue; }
    await S.deleteObject(key).catch(e => { if (!/404|NoSuchKey/i.test(e.message)) throw e; }); // missing object: registry cleanup
    await tx(async (db) => {
      if (t.id) await db.query("UPDATE media_assets SET lifecycle_status='deleted', deleted_at=now(), deleted_by=$3 WHERE tenant_id=$1 AND id=$2", [tid, t.id, actor.label]);
      await audit(db, actor, 'media.delete_orphan', { entityType: 'media_asset', entityId: t.id || key,
        before: { url, registered: !!t.id }, meta: { reason, forced: x.force === true } });
    });
    deleted.push(url);
  }
  return { deleted, skipped };
}


/** Owner keeps an orphan: exempt from scheduled deletion until re-referenced
 * or manually deleted. Unregistered objects are registered as retained. */
async function keepOrphans(actor, x = {}) {
  requirePerm(actor, 'settings.manage');
  const tid = await SC.scopeOf(actor);
  const platform = await SC.isPlatformScope(tid);
  const ids = [...new Set((x.ids || []).map(Number).filter(Number.isInteger))].slice(0, 200);
  const keys = [...new Set((x.keys || []).map(String))].slice(0, 200);
  if (!ids.length && !keys.length) fail('nothing selected');
  const S = require('./storage'); const c = await S.effective();
  const kept = [];
  await tx(async (db) => {
    for (const id of ids) {
      const r = (await db.query(
        `UPDATE media_assets SET retained_at=now(), retained_by=$3, expiry_notified_at=NULL
          WHERE tenant_id=$1 AND id=$2 AND lifecycle_status='orphaned' RETURNING url`, [tid, id, actor.label])).rows[0];
      if (r) { kept.push(r.url); await audit(db, actor, 'media.keep_orphan', { entityType: 'media_asset', entityId: id, after: { url: r.url } }); }
    }
    const slug = platform ? null
      : (await db.query('SELECT slug FROM saas_tenants WHERE id=$1', [tid])).rows[0].slug;
    for (const key of keys) {
      const inScope = platform
        ? key.startsWith(c.prefix + '/') && !key.startsWith(`${c.prefix}/tenants/`)
        : key.startsWith(`${c.prefix}/tenants/${slug}/`);
      if (!inScope || key.includes('..')) continue;
      const url = `${c.publicUrl}/${key}`;
      const kind = /\.(mp4|webm)$/i.test(key) ? 'video' : /\.pdf$/i.test(key) ? 'document' : 'image';
      const r = (await db.query(
        `INSERT INTO media_assets(tenant_id, url, kind, source, created_by, lifecycle_status, orphaned_at, orphan_reason, retained_at, retained_by)
         VALUES ($1,$2,$3,'orphan-report',$4,'orphaned',now(),'unregistered object retained by owner',now(),$4)
         ON CONFLICT (tenant_id, url) DO UPDATE SET retained_at=now(), retained_by=$4, expiry_notified_at=NULL RETURNING id`,
        [tid, url, kind, actor.label])).rows[0];
      kept.push(url);
      await audit(db, actor, 'media.keep_orphan', { entityType: 'media_asset', entityId: r.id, after: { url } });
    }
  });
  return { kept };
}

let lastTick = 0;
/**
 * Scheduled cleanup (owner 6.100), per tenant: an orphan unreferenced for
 * that tenant's auto-delete days is deleted automatically, unless retained.
 * The owner (platform admin, or the tenant's owner/admins) is notified
 * notice-days before. Referenced and recent files are never touched;
 * references are re-checked immediately before deletion. Throttled to 6h.
 * A tenant orphan is only ever judged by the tenant's own policy and usage
 * sources; the platform policy cannot delete it.
 */
async function tick(now = new Date(), force = false) {
  if (!force && Date.now() - lastTick < 6 * 3600e3 && lastTick) return { ran: false };
  lastTick = Date.now();
  const { emit } = require('../../core/events');
  const { systemActor } = require('../../core/actor');
  const platform = await SC.platformTenantId();
  const scopes = [platform, ...(await query(
    `SELECT DISTINCT tenant_id FROM media_assets
      WHERE lifecycle_status='orphaned' AND tenant_id <> $1`, [platform])).rows.map(r => Number(r.tenant_id))];
  let notified = 0, deleted = 0;
  for (const tid of scopes) {
    const policy = await policyFor({ query }, tid);
    await refresh({ query }, 'scheduled scan', tid);
    const refs = await collectReferences({ query }, tid);
    const rows = (await query(
      `SELECT * FROM media_assets WHERE tenant_id=$1 AND lifecycle_status='orphaned'
         AND retained_at IS NULL AND orphaned_at IS NOT NULL AND deleted_at IS NULL
       ORDER BY orphaned_at`, [tid])).rows;
    for (const r of rows) {
      const url = MU.canonical(r.url);
      if (refs.has(url)) continue;
      const ageDays = (now - new Date(r.orphaned_at)) / 86400e3;
      if (ageDays >= policy.auto_delete_days - policy.notice_days
          && ageDays < policy.auto_delete_days && !r.expiry_notified_at) {
        await tx(async (db) => {
          await emit(db, 'media.orphan_expiring', { aggregateType: 'media_asset', aggregateId: r.id,
            payload: { media_id: Number(r.id), url, tenant_id: tid,
              days_left: Math.ceil(policy.auto_delete_days - ageDays) },
            idempotencyKey: `media.orphan_expiring:${r.id}:${new Date(r.orphaned_at).toISOString()}` });
          await db.query('UPDATE media_assets SET expiry_notified_at=now() WHERE tenant_id=$1 AND id=$2', [tid, r.id]);
        });
        notified++;
      }
      if (ageDays >= policy.auto_delete_days
          && now - new Date(r.created_at) > policy.grace_hours * 3600e3) {
        const sys = tid === platform ? systemActor('media-lifecycle')
          : { ...systemActor('media-lifecycle'), tenant_id: tid, tenantAudit: true };
        const res = await deleteOrphans(sys,
          { confirm: true, force: true,
            reason: `scheduled cleanup: orphaned ${policy.auto_delete_days} days without retention`,
            ids: [r.id] }).catch(() => ({ deleted: [] }));
        deleted += res.deleted.length;
      }
    }
  }
  return { ran: true, notified, deleted };
}

module.exports = { extractUrls, collectReferences, refresh, refreshSoon, report, deleteOrphans, keepOrphans, tick, collectUsage, policyFor, GRACE_HOURS, AUTO_DELETE_DAYS, NOTICE_DAYS };
