'use strict';
/* Article editor (owner 6.77): a person reads, writes, previews, publishes and withdraws blog articles from /admin,
 * without any AI. The blog app stays the only store: every call goes through its own tools, which keep the previous
 * version of each save. Two people (or a person and Claude) never overwrite each other: a save names the text it
 * started from. Claude may only PROPOSE an edit (kind `edit` of the Commands); a person accepts it here. */
const crypto = require('crypto');
const { query, tx } = require('../../db/pool');
const { requirePerm, can } = require('../../core/actor');
const { audit } = require('../../core/audit');
const { HttpError } = require('../../lib/http');
const MU = require('../../core/media-url');
const C = require('./connections');
const S = require('./service');
const SC = require('./scope');

const LANGS = ['ar', 'en'];
const CATS = ['digital-transformation', 'fintech', 'government-integration', 'compliance', 'ecommerce', 'automation', 'customer-experience', 'logistics', 'business-growth', 'tech-news'];
const bad = (m, c = 'bad_request', d) => { const e = new HttpError(400, m, c); if (d) e.details = d; return e; };
const person = (a) => { if (a.type !== 'user') throw new HttpError(403, 'articles are edited by a signed-in person in the panel', 'forbidden'); };
const langOf = (l) => { if (!LANGS.includes(l)) throw bad('lang must be ar or en'); return l; };
const slugOf = (s) => { const v = String(s || ''); if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v) || v.length > 80) throw bad('the link must be English words joined by hyphens, e.g. payment-gateway-guide', 'bad_slug'); return v; };
async function blog(tool, args) {
  try { return await C.blog(tool, args); } catch (e) {
    if (/Unknown tool/i.test(e.message)) throw new HttpError(409, 'the blog app needs its update first (deploy the blog)', 'blog_outdated');
    throw new HttpError(502, e.message, 'upstream');
  }
}

// ---------------- text safety ----------------
// The blog turns Markdown into HTML and keeps raw HTML, on the same domain as /admin. So a saved text may hold no HTML of
// its own (only a few plain tags) and links only to web, mail, phone or page addresses. HTML that the article already
// has stays allowed, letter for letter.
const PLAIN = /^<\/?(br|sub|sup|kbd|mark|u|s)\s*\/?>$/i; const AUTOLINK = /^<(https?:\/\/|mailto:)[^\s<>"']+>$/i;
const goodLink = (u) => /^(https?:\/\/[^\s"'<>\\]+|\/(?!\/)[^\s"'<>\\]*|#[^\s"'<>\\]*|mailto:[^\s"'<>\\]+|tel:[+0-9-]+)$/i.test(u) && !/&(#|[a-z]+;)|%0[0-9a-f]/i.test(u.replace(/&amp;|&(?=[\w-]+=)/g, ''));
function unsafe(text, before = '') {
  const t = String(text || '');
  for (const m of t.matchAll(/<[a-zA-Z/!?][^>]*>?/g)) if (!PLAIN.test(m[0]) && !AUTOLINK.test(m[0]) && !(before && m[0].endsWith('>') && before.includes(m[0]))) return `HTML is not allowed in the text: ${m[0].slice(0, 60)}`;
  if (/(java|vb)script\s*:|data\s*:\s*text/i.test(t.replace(/[\u0000- ]+/g, ' ')) && !/(java|vb)script\s*:|data\s*:\s*text/i.test(before)) return 'script links are not allowed';
  for (const m of t.matchAll(/\]\(\s*([^)\s]*)|^\s{0,3}\[[^\]]+\]:\s*(\S+)/gm)) { const u = (m[1] || m[2] || '').replace(/^<|>$/g, ''); if (u && !goodLink(u) && !before.includes(u)) return `this link is not allowed: ${u.slice(0, 80)}`; }
  return null;
}
const TEXT = { title: 200, description: 400, summary: 1200, coverAlt: 400 };
function cleanFields(f = {}, cur = {}) {
  const out = {}; const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
  for (const [k, n] of Object.entries(TEXT)) if (f[k] !== undefined) out[k] = str(f[k], n);
  if (f.title !== undefined && !out.title) throw bad('the title is empty');
  if (f.category !== undefined) { if (!CATS.includes(f.category)) throw bad('choose a category'); out.category = f.category; }
  if (f.takeaways !== undefined) out.takeaways = (Array.isArray(f.takeaways) ? f.takeaways : []).map(x => str(x, 400)).filter(Boolean).slice(0, 8);
  if (f.tags !== undefined) out.tags = (Array.isArray(f.tags) ? f.tags : []).map(x => str(x, 60)).filter(Boolean).slice(0, 12);
  if (f.faq !== undefined) out.faq = (Array.isArray(f.faq) ? f.faq : []).map(x => ({ q: str(x && x.q, 300), a: String((x && x.a) || '').trim().slice(0, 2000) })).filter(x => x.q && x.a).slice(0, 12);
  if (f.cta !== undefined) { const c = f.cta || {}; const v = { title: str(c.title, 200), text: str(c.text, 400), label: str(c.label, 60), href: str(c.href, 300) }; if (v.href && !goodLink(v.href)) throw bad('the button link is not allowed'); const o = Object.fromEntries(Object.entries(v).filter(e => e[1])); out.cta = Object.keys(o).length ? o : null; }
  if (f.cover !== undefined) { const u = MU.canonical(f.cover); if (u && u !== cur.cover && !(u.startsWith(MU.publicUrl() + '/') && goodLink(u))) throw bad('choose the cover from the media library'); out.cover = u || null; }
  return out;
}

// ---------------- read ----------------
const KEYS = ['title', 'description', 'summary', 'takeaways', 'category', 'tags', 'cover', 'coverAlt', 'faq', 'cta'];
const hash = (p) => crypto.createHash('sha256').update(JSON.stringify([KEYS.map(k => (p.fields || {})[k] || null), String(p.body || '').trim()])).digest('hex').slice(0, 24);
async function read(slug, lang) {
  let p; try { p = await C.blog('get_post', { slug, lang }); } catch (e) { if (/^No( |$)/i.test(e.message)) return null; throw new HttpError(502, e.message, 'upstream'); }
  return p;
}
const itemOf = async (slug, db = { query }, lock, tenantId = null) => {
  const tid = tenantId || await SC.platformTenantId(db);
  return (await db.query(`SELECT * FROM content_items WHERE tenant_id=$1 AND kind='article' AND slug=$2${lock ? ' FOR UPDATE' : ''}`, [tid, slug])).rows[0] || null;
};
const show = (p) => p && { fields: Object.fromEntries(KEYS.map(k => [k, (p.fields || {})[k] == null ? null : p.fields[k]])), body: String(p.body || ''), base: hash(p), status: p.status, live: !!p.live, date: p.date || null, updated: p.updated || null, url: p.url, preview_url: p.previewUrl };
async function proposalOf(slug, tenantId = null) {
  const tid = tenantId || await SC.platformTenantId();
  const r = (await query(`SELECT id, request, result, report, finished_at FROM content_runs WHERE tenant_id=$1 AND stream='command' AND status='done' AND request->>'kind'='edit' AND result->>'slug'=$2 AND result->>'decided' IS NULL AND jsonb_array_length(coalesce(result->'edits','[]'::jsonb)) > 0 ORDER BY id DESC LIMIT 1`, [tid, slug])).rows[0];
  return r ? { run_id: Number(r.id), asked: r.request.text, report: r.report, at: r.finished_at, edits: r.result.edits } : null;
}
async function get(actor, slug) {
  requirePerm(actor, 'content.read'); slugOf(slug);
  const tid = await SC.scopeOf(actor);
  if (await C.isTenantScope(tid)) return tenantGet(actor, tid, slug);
  const [ar, en, it] = await Promise.all([read(slug, 'ar'), read(slug, 'en'), itemOf(slug, { query }, false, tid)]);
  if (!ar && !en) throw new HttpError(404, 'no article with this link', 'not_found');
  const open = (await query(`SELECT id, status FROM content_runs WHERE tenant_id=$1 AND stream='command' AND request->>'kind'='edit' AND request->>'slug'=$2 AND status = ANY($3) ORDER BY id DESC LIMIT 1`, [tid, slug, S.OPEN_RUN])).rows[0];
  const s = (await S.stream('blog', { query }, tid)).settings;
  return { slug, langs: { ar: show(ar), en: show(en) }, item: it ? { id: Number(it.id), status: it.status, publish_at: it.publish_at, note: it.note } : null, busy: !!(it && it.status === 'in_progress'), proposal: await proposalOf(slug, tid), asking: open ? Number(open.id) : null,
    can_write: can(actor, 'content.write'), can_publish: can(actor, 'content.approve'), can_upload: can(actor, 'media.write'), rules: { min_words: s.min_words, min_sources: s.min_sources, forbidden_words: s.forbidden_words, publish_time: s.publish_time }, media_url: MU.publicUrl() };
}

// ---------------- tenant article store ----------------
/* A tenant's blog lives on its own storefront, so its articles are stored
 * here (content_items.data.article + tenant_article_versions) instead of
 * the platform blog app. The API shape is the admin editor's exactly:
 * {fields, body, base, status, live, date, updated, url, preview_url} per
 * language, optimistic-concurrency base, version history, proposals.
 * Legacy panel fields (body_ar, excerpt_en, cover_url...) stay in sync so
 * the storefront blog and the old panel keep reading the same article. */
const emptyLang = () => ({ fields: {}, body: '', status: 'draft', date: null, updated: null });
function tenantLangs(it) {
  const d = (it && it.data) || {};
  const out = { ar: null, en: null };
  for (const lang of LANGS) {
    const a = d.article && d.article[lang];
    if (a) { out[lang] = { fields: a.fields || {}, body: a.body || '',
      status: a.status === 'published' ? 'published' : 'draft',
      date: a.date || null, updated: a.updated || null }; continue; }
    const body = d[`body_${lang}`];
    const title = lang === 'ar' ? it.title : d.title_en;
    if (body || title) out[lang] = { fields: { title: title || '',
        description: d[`excerpt_${lang}`] || '', summary: d[`summary_${lang}`] || '',
        category: d.category || '', cover: d.cover || d.cover_url || null,
        coverAlt: d.cover_alt || '', takeaways: d.takeaways || [], tags: d.tags || [],
        faq: d.faq || [], cta: d.cta || null },
      body: body || '', status: it.status === 'published' || it.status === 'scheduled' ? 'published' : 'draft',
      date: it.publish_at ? new Date(it.publish_at).toISOString() : null,
      updated: it.updated_at ? new Date(it.updated_at).toISOString() : null };
  }
  return out;
}
const langLive = (l) => !!l && l.status === 'published' && (!l.date || new Date(l.date) <= new Date());
async function tenantShow(tid, slug, l) {
  if (!l) return null;
  const url = await S.articleUrl(tid, slug);
  const p = { fields: l.fields, body: l.body };
  return { fields: Object.fromEntries(KEYS.map(k => [k, l.fields[k] == null ? null : l.fields[k]])),
    body: l.body, base: hash(p), status: l.status, live: langLive(l),
    date: l.date, updated: l.updated, url, preview_url: `${url}?preview=1` };
}
function syncLegacy(data, langs, it) {
  const out = { ...data, article: langs, langs: LANGS.filter(l => langs[l]) };
  for (const lang of LANGS) {
    const l = langs[lang]; if (!l) continue;
    out[`body_${lang}`] = l.body;
    out[`excerpt_${lang}`] = l.fields.description || out[`excerpt_${lang}`] || '';
    out[`summary_${lang}`] = l.fields.summary || '';
  }
  const main = langs.ar || langs.en;
  if (main) { out.category = main.fields.category || out.category || '';
    out.cover = main.fields.cover || null; out.cover_url = main.fields.cover || '';
    out.cover_alt = main.fields.coverAlt || ''; }
  if (langs.en) out.title_en = langs.en.fields.title || '';
  out.preview = { ar: null, en: null };
  return out;
}
async function addTenantVersion(db, tid, it, lang, l, actor) {
  const v = (await db.query(
    `INSERT INTO tenant_article_versions(tenant_id, item_id, slug, lang, version, fields, body, created_by)
     VALUES ($1,$2,$3,$4, COALESCE((SELECT max(version) FROM tenant_article_versions
       WHERE tenant_id=$1 AND item_id=$2 AND lang=$4),0)+1, $5,$6,$7)
     RETURNING version, created_at`,
    [tid, it.id, it.slug, lang, l.fields, l.body, actor.label])).rows[0];
  return v;
}
const versionLabel = (v) => new Date(v.created_at).toISOString().replace(/\.\d+Z$/, 'Z').replace(/:/g, '-') + `-${v.version}`;
async function tenantGet(actor, tid, slug) {
  const it = await itemOf(slug, { query }, false, tid);
  if (!it) throw new HttpError(404, 'no article with this link', 'not_found');
  const langs = tenantLangs(it);
  const open = (await query(`SELECT id, status FROM content_runs WHERE tenant_id=$1 AND stream='command' AND request->>'kind'='edit' AND request->>'slug'=$2 AND status = ANY($3) ORDER BY id DESC LIMIT 1`, [tid, slug, S.OPEN_RUN])).rows[0];
  const s = (await S.stream('blog', { query }, tid)).settings;
  return { slug, langs: { ar: await tenantShow(tid, slug, langs.ar), en: await tenantShow(tid, slug, langs.en) },
    item: { id: Number(it.id), status: it.status, publish_at: it.publish_at, note: it.note },
    busy: it.status === 'in_progress', proposal: await proposalOf(slug, tid),
    asking: open ? Number(open.id) : null,
    can_write: can(actor, 'content.write'), can_publish: can(actor, 'content.approve'),
    can_upload: can(actor, 'media.write'),
    rules: { min_words: s.min_words, min_sources: s.min_sources, forbidden_words: s.forbidden_words, publish_time: s.publish_time },
    media_url: MU.publicUrl() };
}
async function tenantTrack(db, actor, tid, it, langs, info = {}) {
  const live = LANGS.some(l => langLive(langs[l]));
  const scheduled = LANGS.some(l => langs[l] && langs[l].status === 'published' && !langLive(langs[l]));
  const status = live ? 'published' : scheduled ? 'scheduled' : 'review';
  const main = langs.ar || langs.en;
  const date = status === 'review' ? (it.status === 'review' ? it.publish_at : null)
    : (main && main.date) || it.publish_at || new Date();
  const url = await S.articleUrl(tid, it.slug);
  const r = (await db.query(
    `UPDATE content_items SET status=$3, title=$4, publish_at=$5, data=$6, external_url=$7,
       error=NULL, updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING *`,
    [tid, it.id, status, (main && main.fields.title) || it.title, date,
     syncLegacy(it.data || {}, langs, it), url])).rows[0];
  if (info.action) await audit(db, actor, info.action,
    { entityType: 'content_item', entityId: it.id, after: { slug: it.slug, ...info.after } });
  return r;
}
async function tenantCreate(actor, tid, b) {
  const slug = slugOf(b.slug); const lang = langOf(b.lang || 'ar');
  if (await itemOf(slug, { query }, false, tid)) throw bad('this link is already used; choose another', 'slug_used');
  const f = cleanFields({ title: b.title, category: b.category });
  const u = unsafe(f.title); if (u) throw bad(u, 'unsafe');
  if (!f.title || !f.category) throw bad('write a title and choose a category');
  await tx(async (db) => {
    await SC.ensureTenantContent(db, tid);
    const langs = { ar: null, en: null };
    langs[lang] = { fields: f, body: '', status: 'draft', date: null, updated: new Date().toISOString() };
    const it = (await db.query(
      `INSERT INTO content_items(tenant_id, stream, kind, status, title, slug, data, external_url, created_by)
       VALUES ($1,'blog','article','review',$2,$3,$4,$5,$6) RETURNING *`,
      [tid, f.title, slug, syncLegacy({ manual: true }, langs, { title: f.title }),
       await S.articleUrl(tid, slug), actor.label])).rows[0];
    await addTenantVersion(db, tid, it, lang, langs[lang], actor);
    await audit(db, actor, 'content.article_create',
      { entityType: 'content_item', entityId: it.id, after: { slug, lang } });
  });
  return tenantGet(actor, tid, slug);
}
async function tenantSave(actor, tid, slug, lang, b) {
  const it0 = await itemOf(slug, { query }, false, tid);
  if (!it0) throw new HttpError(404, 'no article with this link', 'not_found');
  if (it0.status === 'in_progress') throw new HttpError(409, 'An assistant is writing this article now; try again when it is done', 'busy');
  const langs0 = tenantLangs(it0); const cur = langs0[lang];
  if (cur && cur.status === 'published') requirePerm(actor, 'content.approve');
  if (cur && b.base !== hash({ fields: cur.fields, body: cur.body }))
    throw new HttpError(409, 'the article changed since you opened it', 'version_conflict');
  const f = cleanFields(b.fields, cur ? cur.fields : {});
  const body = b.body === undefined ? undefined : String(b.body).replace(/\r\n/g, '\n').slice(0, 200000);
  const was = cur ? `${cur.body}\n${JSON.stringify(cur.fields)}` : '';
  const u = unsafe([body || '', ...(f.faq || []).flatMap(x => [x.q, x.a]), ...(f.takeaways || []), f.title, f.description, f.summary].join('\n\n'), was);
  if (u) throw bad(u, 'unsafe');
  await tx(async (db) => {
    const it = await itemOf(slug, db, true, tid);
    const langs = tenantLangs(it);
    const before = langs[lang];
    if (before && b.base !== hash({ fields: before.fields, body: before.body }))
      throw new HttpError(409, 'the article changed since you opened it', 'version_conflict');
    if (!before && !f.title) throw bad('write a title');
    const other = langs[lang === 'ar' ? 'en' : 'ar'];
    langs[lang] = { fields: { ...(before ? before.fields : {}), ...(other && !before ? { category: other.fields.category, cover: other.fields.cover, coverAlt: other.fields.coverAlt } : {}), ...f },
      body: body === undefined ? (before ? before.body : '') : body,
      status: before ? before.status : 'draft', date: before ? before.date : null,
      updated: new Date().toISOString() };
    await addTenantVersion(db, tid, it, lang, langs[lang], actor);
    await tenantTrack(db, actor, tid, it, langs,
      { action: 'content.article_save', after: { lang, live: langLive(langs[lang]) } });
  });
  return tenantGet(actor, tid, slug);
}
async function tenantPublish(actor, tid, slug, b = {}) {
  let when = null;
  if (b.publish_at) { when = new Date(b.publish_at);
    if (Number.isNaN(+when) || when < new Date() || when > new Date(Date.now() + 365 * 864e5))
      throw bad('choose a time in the coming year'); }
  const it0 = await itemOf(slug, { query }, false, tid);
  if (!it0) throw new HttpError(404, 'no article with this link', 'not_found');
  if (it0.status === 'in_progress') throw new HttpError(409, 'An assistant is writing this article now; try again when it is done', 'busy');
  const langs0 = tenantLangs(it0);
  const todo = LANGS.filter(l => langs0[l] && !langLive(langs0[l]));
  if (!todo.length) throw bad('it is already published');
  for (const l of todo) { const f = langs0[l].fields || {};
    const no = [!f.description && 'description', !f.summary && 'summary', !f.cover && 'cover',
      !String(langs0[l].body || '').trim() && 'text'].filter(Boolean);
    if (no.length) throw bad(`${l}: missing ${no.join(', ')}`, 'incomplete', no.map(x => `${l}.${x}`)); }
  await tx(async (db) => {
    const it = await itemOf(slug, db, true, tid);
    const langs = tenantLangs(it);
    for (const l of todo) langs[l] = { ...langs[l], status: 'published',
      date: (when || new Date()).toISOString(), updated: new Date().toISOString() };
    await tenantTrack(db, actor, tid, it, langs,
      { action: 'content.article_publish', after: { langs: todo, publish_at: when } });
  });
  return tenantGet(actor, tid, slug);
}
async function tenantWithdraw(actor, tid, slug) {
  const it0 = await itemOf(slug, { query }, false, tid);
  if (!it0) throw new HttpError(404, 'no article with this link', 'not_found');
  if (it0.status === 'in_progress') throw new HttpError(409, 'An assistant is writing this article now; try again when it is done', 'busy');
  await tx(async (db) => {
    const it = await itemOf(slug, db, true, tid);
    const langs = tenantLangs(it);
    for (const l of LANGS) if (langs[l]) langs[l] = { ...langs[l], status: 'draft', date: null, updated: new Date().toISOString() };
    await tenantTrack(db, actor, tid, it, langs, { action: 'content.article_withdraw', after: {} });
  });
  return tenantGet(actor, tid, slug);
}

// ---------------- write ----------------
async function track(db, actor, slug, posts) { // keep the plan in step with the blog
  const main = posts.ar || posts.en; const langs = LANGS.filter(l => posts[l]); const it = await itemOf(slug, db, true); const status = langs.some(l => posts[l].live) ? 'published' : langs.some(l => posts[l].status === 'published') ? 'scheduled' : 'review';
  const data = { langs, category: main.fields.category, cover: main.fields.cover || null, title_en: posts.en ? posts.en.fields.title : undefined, preview: Object.fromEntries(langs.map(l => [l, posts[l].previewUrl])) };
  const at = status === 'review' ? (it && it.status === 'review' ? it.publish_at : null) : main.date || null;
  const tid = await SC.platformTenantId(db);
  if (it) return (await db.query(`UPDATE content_items SET status=$3, title=$4, publish_at=$5, data=data || $6, external_url=$7, error=NULL, updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING *`, [tid, it.id, status, main.fields.title, at, data, main.url])).rows[0];
  return (await db.query(`INSERT INTO content_items(tenant_id, stream, kind, status, title, slug, publish_at, data, external_url, created_by) VALUES ($1,'blog','article',$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [tid, status, main.fields.title, slug, at, { ...data, manual: true }, main.url, actor.label])).rows[0];
}
async function after(actor, slug, action, info) {
  const posts = { ar: await read(slug, 'ar'), en: await read(slug, 'en') };
  await tx(async (db) => { const it = await track(db, actor, slug, posts); await audit(db, actor, action, { entityType: 'content_item', entityId: it.id, after: { slug, ...info } }); });
  return get(actor, slug);
}
async function free(slug) { const it = await itemOf(slug); if (it && it.status === 'in_progress') throw new HttpError(409, 'An assistant is writing this article now; try again when it is done', 'busy'); return it; }

async function create(actor, b = {}) {
  person(actor); requirePerm(actor, 'content.write');
  const tid = await SC.scopeOf(actor);
  if (await C.isTenantScope(tid)) return tenantCreate(actor, tid, b);
  const slug = slugOf(b.slug); const lang = langOf(b.lang || 'ar');
  if (await read(slug, 'ar') || await read(slug, 'en') || await itemOf(slug)) throw bad('this link is already used; choose another', 'slug_used');
  const f = cleanFields({ title: b.title, category: b.category }); const u = unsafe(f.title); if (u) throw bad(u, 'unsafe');
  if (!f.title || !f.category) throw bad('write a title and choose a category');
  await blog('create_post', { slug, lang, ...f, description: '', summary: '', body: '' });
  return after(actor, slug, 'content.article_create', { lang });
}
async function save(actor, slug, lang, b = {}) {
  person(actor); requirePerm(actor, 'content.write'); slugOf(slug); langOf(lang);
  const tid = await SC.scopeOf(actor);
  if (await C.isTenantScope(tid)) return tenantSave(actor, tid, slug, lang, b);
  await free(slug);
  const cur = await read(slug, lang);
  if (cur && cur.status === 'published') requirePerm(actor, 'content.approve'); // it changes what visitors see, or will see
  if (cur && b.base !== hash(cur)) throw new HttpError(409, 'the article changed since you opened it', 'version_conflict');
  if (!cur && !(await read(slug, lang === 'ar' ? 'en' : 'ar'))) throw new HttpError(404, 'no article with this link', 'not_found');
  const f = cleanFields(b.fields, cur ? cur.fields : {}); const body = b.body === undefined ? undefined : String(b.body).replace(/\r\n/g, '\n').slice(0, 200000);
  const was = cur ? `${cur.body}\n${JSON.stringify(cur.fields)}` : '';
  const u = unsafe([body || '', ...(f.faq || []).flatMap(x => [x.q, x.a]), ...(f.takeaways || []), f.title, f.description, f.summary].join('\n\n'), was); if (u) throw bad(u, 'unsafe');
  if (cur) await blog('update_post', { slug, lang, ...f, ...(body === undefined ? {} : { body }) });
  else { if (!f.title) throw bad('write a title'); const o = await read(slug, lang === 'ar' ? 'en' : 'ar'); await blog('create_post', { slug, lang, category: o.fields.category, cover: o.fields.cover, description: '', summary: '', ...f, body: body || '' }); }
  return after(actor, slug, 'content.article_save', { lang, live: !!(cur && cur.live) });
}
async function preview(actor, slug, lang, b = {}) {
  person(actor); requirePerm(actor, 'content.write'); slugOf(slug); langOf(lang);
  const tid = await SC.scopeOf(actor);
  if (await C.isTenantScope(tid)) {
    const it = await itemOf(slug, { query }, false, tid);
    if (!it) throw new HttpError(404, 'no article with this link', 'not_found');
    const cur = tenantLangs(it)[lang];
    const f = cleanFields(b.fields, cur ? cur.fields : {});
    const u = unsafe([b.body || '', f.title, f.description, f.summary, ...(f.takeaways || [])].join('\n\n'), cur ? `${cur.body}\n${JSON.stringify(cur.fields)}` : '');
    if (u) throw bad(u, 'unsafe');
    const token = crypto.randomBytes(18).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    await tx(async (db) => {
      const row = await itemOf(slug, db, true, tid);
      const data = { ...(row.data || {}), preview_draft: { lang,
        fields: { ...(cur ? cur.fields : {}), ...f }, body: String(b.body || ''),
        token_hash: tokenHash, expires_at: new Date(Date.now() + 2 * 3600e3).toISOString() } };
      await db.query('UPDATE content_items SET data=$3, updated_at=now() WHERE tenant_id=$1 AND id=$2', [tid, row.id, data]);
    });
    return { url: `${await S.articleUrl(tid, slug)}?preview_token=${token}` };
  }
  const cur = await read(slug, lang); const f = cleanFields(b.fields, cur ? cur.fields : {});
  const u = unsafe([b.body || '', JSON.stringify(f.faq || '').replace(/\\"/g, '"'), f.title, f.description, f.summary, ...(f.takeaways || [])].join('\n\n'), cur ? `${cur.body}\n${JSON.stringify(cur.fields)}` : ''); if (u) throw bad(u, 'unsafe');
  return { url: (await blog('preview_post', { slug, lang, ...f, body: String(b.body || '') })).previewUrl };
}
async function publish(actor, slug, b = {}) {
  person(actor); requirePerm(actor, 'content.approve'); slugOf(slug);
  const tid = await SC.scopeOf(actor);
  if (await C.isTenantScope(tid)) return tenantPublish(actor, tid, slug, b);
  await free(slug);
  let when = null; if (b.publish_at) { when = new Date(b.publish_at); if (Number.isNaN(+when) || when < new Date() || when > new Date(Date.now() + 365 * 864e5)) throw bad('choose a time in the coming year'); }
  const posts = { ar: await read(slug, 'ar'), en: await read(slug, 'en') }; const todo = LANGS.filter(l => posts[l] && !posts[l].live); if (!todo.length) throw bad('it is already published');
  for (const l of todo) { const f = posts[l].fields || {}; const no = [!f.description && 'description', !f.summary && 'summary', !f.cover && 'cover', !String(posts[l].body || '').trim() && 'text'].filter(Boolean); if (no.length) throw bad(`${l}: missing ${no.join(', ')}`, 'incomplete', no.map(x => `${l}.${x}`)); }
  for (const l of todo) await blog('publish_post', { slug, lang: l, ...(when ? { publishAt: when.toISOString() } : posts[l].status === 'published' ? { publishAt: new Date().toISOString() } : {}) });
  return after(actor, slug, 'content.article_publish', { langs: todo, publish_at: when });
}
async function withdraw(actor, slug) {
  person(actor); requirePerm(actor, 'content.approve'); slugOf(slug);
  const tid = await SC.scopeOf(actor);
  if (await C.isTenantScope(tid)) return tenantWithdraw(actor, tid, slug);
  await free(slug);
  for (const l of LANGS) { const p = await read(slug, l); if (p && p.status === 'published') await blog('unpublish_post', { slug, lang: l }); }
  return after(actor, slug, 'content.article_withdraw', {});
}
async function versions(actor, slug, lang) {
  requirePerm(actor, 'content.read'); slugOf(slug); langOf(lang);
  const tid = await SC.scopeOf(actor);
  if (await C.isTenantScope(tid)) {
    const it = await itemOf(slug, { query }, false, tid);
    if (!it) throw new HttpError(404, 'no article with this link', 'not_found');
    const rows = (await query(`SELECT version, created_at, created_by FROM tenant_article_versions
      WHERE tenant_id=$1 AND item_id=$2 AND lang=$3 ORDER BY version DESC LIMIT 60`, [tid, it.id, lang])).rows;
    return { items: rows.map(v => ({ version: versionLabel(v), created_at: v.created_at, created_by: v.created_by })) };
  }
  return { items: ((await blog('list_versions', { slug, lang })).versions || []).slice(0, 60) };
}
async function version(actor, slug, lang, id) {
  requirePerm(actor, 'content.read'); slugOf(slug); langOf(lang);
  const tid = await SC.scopeOf(actor);
  if (await C.isTenantScope(tid)) {
    const it = await itemOf(slug, { query }, false, tid);
    if (!it) throw new HttpError(404, 'no article with this link', 'not_found');
    const rows = (await query(`SELECT * FROM tenant_article_versions
      WHERE tenant_id=$1 AND item_id=$2 AND lang=$3 ORDER BY version DESC LIMIT 200`, [tid, it.id, lang])).rows;
    const v = rows.find(x => versionLabel(x) === String(id) || String(x.version) === String(id));
    if (!v) throw bad('unknown version');
    return { fields: Object.fromEntries(KEYS.map(k => [k, (v.fields || {})[k] == null ? null : v.fields[k]])), body: String(v.body || '') };
  }
  if (!/^[0-9TZ-]+(-deleted)?$/.test(String(id))) throw bad('unknown version');
  const p = await blog('get_version', { slug: slugOf(slug), lang: langOf(lang), version: id }); return { fields: show({ ...p, fields: p.fields }).fields, body: String(p.body || '') };
}

// ---------------- an edit proposed by Claude ----------------
/** What Claude gets to work on, and the state it started from. */
async function workFor(run) {
  const q = run.request; const tid = Number(run.tenant_id);
  if (await C.isTenantScope(tid)) {
    const it = await itemOf(q.slug, { query }, false, tid);
    if (!it) throw new Error('the article is gone');
    const langs = tenantLangs(it);
    if (!langs.ar && !langs.en) throw new Error('the article is gone');
    await query('UPDATE content_runs SET result=$2 WHERE tenant_id=$3 AND id=$1',
      [run.id, { slug: q.slug, bases: Object.fromEntries(LANGS.map(l => [l, langs[l] ? hash({ fields: langs[l].fields, body: langs[l].body }) : null])), edits: [] }, tid]);
    const article = {};
    for (const l of LANGS) if (langs[l]) article[l] = {
      fields: Object.fromEntries(KEYS.map(k => [k, langs[l].fields[k] == null ? null : langs[l].fields[k]])),
      body: langs[l].body, live: langLive(langs[l]) };
    return { request: q.text, asked_by: q.by, slug: q.slug, langs: q.langs, article };
  }
  const posts = { ar: await read(q.slug, 'ar'), en: await read(q.slug, 'en') }; if (!posts.ar && !posts.en) throw new Error('the article is gone');
  await query('UPDATE content_runs SET result=$2 WHERE tenant_id=$3 AND id=$1', [run.id, { slug: q.slug, bases: Object.fromEntries(LANGS.map(l => [l, posts[l] ? hash(posts[l]) : null])), edits: [] }, tid]);
  return { request: q.text, asked_by: q.by, slug: q.slug, langs: q.langs, article: Object.fromEntries(LANGS.filter(l => posts[l]).map(l => [l, { fields: show(posts[l]).fields, body: posts[l].body, live: !!posts[l].live }])) };
}
async function propose(actor, run, edits) {
  if (!Array.isArray(edits) || !edits.length || edits.length > 2) throw bad('send one entry for each language you changed'); const out = [];
  for (const e of edits) {
    const l = langOf(e && e.lang); if (!run.request.langs.includes(l) || out.some(x => x.lang === l)) throw bad(`this request is about: ${run.request.langs.join(', ')}`);
    const tid = Number(run.tenant_id);
    let cur;
    if (await C.isTenantScope(tid)) { const it = await itemOf(run.request.slug, { query }, false, tid); cur = it ? tenantLangs(it)[l] : null; }
    else cur = await read(run.request.slug, l);
    const f = cleanFields(e.fields || {}, cur ? cur.fields : {}); const body = e.body === undefined ? (cur ? cur.body : '') : String(e.body).replace(/\r\n/g, '\n').slice(0, 200000);
    const u = unsafe([body, ...(f.faq || []).flatMap(x => [x.q, x.a])].join('\n\n'), cur ? cur.body : ''); if (u) throw bad(u, 'unsafe');
    if (!cur && !(f.title && f.description && f.summary && body.trim())) throw bad(`${l} does not exist yet: send title, description, summary and the full body`);
    out.push({ lang: l, fields: f, body, summary: String(e.summary || '').trim().slice(0, 600), base: (run.result.bases || {})[l] || null });
  }
  await query('UPDATE content_runs SET result=$2 WHERE tenant_id=$3 AND id=$1', [run.id, { ...run.result, edits: out }, run.tenant_id]);
  await audit({ query }, actor, 'content.edit_propose', { entityType: 'content_run', entityId: run.id, after: { slug: run.request.slug, langs: out.map(x => x.lang) } });
  return { ok: true, message: 'Saved as a proposal. A person compares and accepts it in the panel. Now complete_content_run.' };
}
async function decide(actor, slug, runId, b = {}) {
  person(actor); requirePerm(actor, 'content.write');
  const tid = await SC.scopeOf(actor);
  const r = (await query(`UPDATE content_runs SET result = result || $4 WHERE tenant_id=$1 AND id=$2 AND result->>'slug'=$3 AND result->>'decided' IS NULL RETURNING id`, [tid, Number(runId) || 0, slugOf(slug), { decided: b.accept ? 'accepted' : 'rejected', decided_by: actor.label }])).rows[0];
  if (!r) throw bad('this proposal is already decided'); await audit({ query }, actor, 'content.edit_decide', { entityType: 'content_run', entityId: r.id, after: { slug, accept: !!b.accept } });
  return { ok: true };
}
module.exports = { LANGS, get, create, save, preview, publish, withdraw, versions, version, workFor, propose, decide, unsafe, cleanFields, hash, tenantLangs, langLive, tenantTrack, addTenantVersion, syncLegacy, itemOf };
