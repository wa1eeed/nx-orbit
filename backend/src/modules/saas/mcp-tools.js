'use strict';
/* Tenant MCP tool catalogue: the single source for the tenant assistant
 * connector (routes.js), the panel catalogue (GET /api/app/mcp/catalog)
 * and tools/list filtering. Every tool carries the token scope it needs
 * (read | content.write | design.write — the preset scopes in accounts.js)
 * and the plan modules it belongs to (any one of them unlocks it; empty =
 * always available with the MCP module). tools/list shows a token only
 * what its scope and the tenant plan actually allow, and tools/call
 * enforces the same table server-side. */
const DESIGN = require('./design');
const CONTENT_MODULES = ['blog', 'content-calendar', 'social'];
const TOOL_META = {
  get_overview: { scope: 'read', modules: [] },
  list_products: { scope: 'read', modules: ['services', 'digital', 'physical'] },
  list_orders: { scope: 'read', modules: ['services', 'digital', 'physical', 'subscriptions', 'bookings'] },
  list_bookings: { scope: 'read', modules: ['bookings'] },
  list_blog_articles: { scope: 'read', modules: ['blog'] },
  list_leads: { scope: 'read', modules: ['customers'] },
  get_billing: { scope: 'read', modules: [] },
  create_blog_draft: { scope: 'content.write', modules: ['blog'] },
  get_design_guide: { scope: 'read', modules: ['design'] },
  get_design: { scope: 'read', modules: ['design'] },
  list_design_options: { scope: 'read', modules: ['design'] },
  apply_design: { scope: 'design.write', modules: ['design'] },
  create_custom_section: { scope: 'design.write', modules: ['design'] },
  preview_design: { scope: 'design.write', modules: ['design'] },
  publish_design: { scope: 'design.write', modules: ['design'] },
  rollback_design: { scope: 'design.write', modules: ['design'] },
  get_page_design: { scope: 'read', modules: ['design'] },
  set_page_design: { scope: 'design.write', modules: ['design'] },
  set_background: { scope: 'design.write', modules: ['design'] },
  set_hero_media: { scope: 'design.write', modules: ['design'] },
  set_header_design: { scope: 'design.write', modules: ['design'] },
  set_motion: { scope: 'design.write', modules: ['design'] },
  list_placeholders: { scope: 'read', modules: ['design'] },
  get_content_overview: { scope: 'read', modules: CONTENT_MODULES },
  list_content_items: { scope: 'read', modules: CONTENT_MODULES },
  get_executor_status: { scope: 'read', modules: CONTENT_MODULES },
  register_executor_pass: { scope: 'content.write', modules: CONTENT_MODULES },
  claim_content_run: { scope: 'content.write', modules: CONTENT_MODULES },
  get_content_instructions: { scope: 'read', modules: CONTENT_MODULES },
  propose_content_instructions: { scope: 'content.write', modules: CONTENT_MODULES },
  submit_blog_article: { scope: 'content.write', modules: ['blog'] },
  submit_social_posts: { scope: 'content.write', modules: ['social'] },
  submit_article_edit: { scope: 'content.write', modules: ['blog'] },
  complete_content_run: { scope: 'content.write', modules: CONTENT_MODULES },
  approve_content_item: { scope: 'content.write', modules: CONTENT_MODULES },
  get_marketing_knowledge: { scope: 'read', modules: CONTENT_MODULES },
  propose_knowledge_entry: { scope: 'content.write', modules: CONTENT_MODULES },
};
const TENANT_MCP_TOOLS = [
  { name: 'get_overview', description: 'Business overview: visits, orders, revenue, bookings, inquiries, usage vs plan limits (last 30 days + 14-day series).', inputSchema: { type: 'object', properties: {} } },
  { name: 'list_products', description: 'List the business catalogue (services, digital and physical products) with prices and status.', inputSchema: { type: 'object', properties: {} } },
  { name: 'list_orders', description: 'List recent customer orders with payment and fulfilment status.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } } } },
  { name: 'list_bookings', description: 'List recent bookings with customer and status.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } } } },
  { name: 'list_blog_articles', description: 'List blog articles (draft, scheduled, published). Requires the blog module.', inputSchema: { type: 'object', properties: {} } },
  { name: 'list_leads', description: 'List leads/customers who contacted the business. Requires the customers module.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } } } },
  { name: 'get_billing', description: 'Subscription plan, period, grace and billing invoices for this business.', inputSchema: { type: 'object', properties: {} } },
  { name: 'create_blog_draft', description: 'Create a blog article draft (never published automatically). Requires the blog module and a content.write token.', inputSchema: { type: 'object', required: ['title'], properties: { title: { type: 'string' }, slug: { type: 'string' }, body_ar: { type: 'string' }, excerpt_ar: { type: 'string' } } } },
  { name: 'get_design_guide', description: 'How to design this page radically with AI, including inspiration-based design: translate a screenshot/link/description of a liked site into an original design spec (style only, never copy text/images/logo/assets). Call first.', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_design', description: 'Current page design: draft + published spec (tokens, layout, hero, ordered sections), versions. Requires the design module.', inputSchema: { type: 'object', properties: {} } },
  { name: 'list_design_options', description: 'Everything designable: starter templates per activity, hero/navbar/footer variants, section types/variants, token schema, limits and custom-section safety rules. Call this before designing.', inputSchema: { type: 'object', properties: {} } },
  { name: 'apply_design', description: 'Apply a full or partial design spec as a DRAFT (tokens/layout/hero/sections; template key optional). Set publish:true only when the owner asked to go live. Requires design.write scope.', inputSchema: { type: 'object', properties: { design: { type: 'object' }, template: { type: 'string' }, publish: { type: 'boolean' }, note: { type: 'string' } } } },
  { name: 'create_custom_section', description: 'Add a radical custom HTML/CSS section to the draft. Sanitized: no scripts/iframes/forms/handlers/external URLs; CSS auto-scoped. Requires design.write scope.', inputSchema: { type: 'object', required: ['html'], properties: { id: { type: 'string' }, title_ar: { type: 'string' }, html: { type: 'string' }, css: { type: 'string' }, position: { type: 'integer' }, publish: { type: 'boolean' } } } },
  { name: 'preview_design', description: 'Create a private 2-hour preview link showing the current draft design on the real page.', inputSchema: { type: 'object', properties: {} } },
  { name: 'publish_design', description: 'Publish the current draft design live immediately (no deploy). Requires design.write scope.', inputSchema: { type: 'object', properties: { note: { type: 'string' } } } },
  { name: 'rollback_design', description: 'Roll the live design back to an earlier published version (omit version for the previous one). Requires design.write scope.', inputSchema: { type: 'object', properties: { version: { type: 'integer' } } } },
  { name: 'get_page_design', description: 'One full custom page from the draft (home/services/products/bookings/blog/inquiry/login): enabled, html, css, scope_class, placeholders. Requires the design module.', inputSchema: { type: 'object', required: ['page'], properties: { page: { type: 'string', enum: DESIGN.PAGE_KEYS } } } },
  { name: 'set_page_design', description: 'Replace a FULL page with custom HTML/CSS as a DRAFT (radical redesign). CSS auto-scoped, @keyframes allowed; commerce MUST use placeholders ({{products}}, {{booking_form}}, ...). publish:true only when the owner asked to go live. Requires design.write scope.', inputSchema: { type: 'object', required: ['page'], properties: { page: { type: 'string', enum: DESIGN.PAGE_KEYS }, html: { type: 'string' }, css: { type: 'string' }, enabled: { type: 'boolean' }, publish: { type: 'boolean' } } } },
  { name: 'set_background', description: 'Set the page background block (color/gradient/image + overlay/blur/position/fixed) on the draft. Requires design.write scope.', inputSchema: { type: 'object', properties: { background: { type: 'object' }, publish: { type: 'boolean' } } } },
  { name: 'set_hero_media', description: 'Set the hero media block (image/poster, fit, focal position, overlay, height, show) on the draft. Requires design.write scope.', inputSchema: { type: 'object', properties: { hero_media: { type: 'object' }, publish: { type: 'boolean' } } } },
  { name: 'set_header_design', description: 'Set the header block (variant synced with layout.navbar, logo size, nav align, button style/size/radius harmonized per variant, sticky/transparent/glass, mobile menu, login/register/language, CTA) on the draft. Requires design.write scope.', inputSchema: { type: 'object', properties: { header: { type: 'object' }, publish: { type: 'boolean' } } } },
  { name: 'set_motion', description: 'Set the motion block (preset none/subtle/lively/cinematic/playful, hero entrance, reveal, marquee, counters, hover, parallax, speed 0.5-2) on the draft. Requires design.write scope.', inputSchema: { type: 'object', properties: { motion: { type: 'object' }, publish: { type: 'boolean' } } } },
  { name: 'list_placeholders', description: 'Placeholder tokens for custom pages/sections ({{products}}, {{booking_form}}, ...) with what each renders. Call before writing a custom page.', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_content_overview', description: 'Blog and social at a glance for THIS business: each section on/off, timing, next/last run, waiting counts, missing setup.', inputSchema: { type: 'object', properties: { stream: { type: 'string', enum: ['blog', 'blog_social', 'social'] } } } },
  { name: 'list_content_items', description: 'Content plan/calendar of this business: articles and social posts with status, time, channel and link.', inputSchema: { type: 'object', properties: { stream: { type: 'string' }, kind: { type: 'string', enum: ['article', 'post'] }, status: { type: 'string' }, channel: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, q: { type: 'string' }, limit: { type: 'integer' } } } },
  { name: 'get_executor_status', description: 'CALL FIRST at every scheduled pass: pinned executor, your mode (active/standby), pass/standby times, due runs, STOP/START order. Standby: stop at once, read nothing.', inputSchema: { type: 'object', properties: {} } },
  { name: 'register_executor_pass', description: 'Register how YOU pass: method scheduled|instant|standby with pass_times/standby_times HH:MM Asia/Riyadh. Only your own connection.', inputSchema: { type: 'object', required: ['method'], properties: { method: { type: 'string', enum: ['scheduled', 'instant', 'standby'] }, pass_times: { type: 'array', items: { type: 'string' } }, standby_times: { type: 'array', items: { type: 'string' } } } } },
  { name: 'claim_content_run', description: 'Take ONE waiting run of this business. Returns work, rules, guides and exact steps plus run_id and claim. claimed:false means stop.', inputSchema: { type: 'object', properties: { run_id: { type: 'integer' }, stream: { type: 'string', enum: ['blog', 'blog_social', 'social', 'command'] } } } },
  { name: 'get_content_instructions', description: 'Read this business live instructions one part at a time: blog-guide, blog-run, blog-social-run, social-playbook, social-run. Inside a run pass run_id and claim and read EVERY part.', inputSchema: { type: 'object', required: ['key'], properties: { key: { type: 'string', enum: ['blog-guide', 'blog-run', 'blog-social-run', 'social-playbook', 'social-run'] }, part: { type: 'integer', minimum: 1 }, run_id: { type: 'integer' }, claim: { type: 'string' } } } },
  { name: 'propose_content_instructions', description: 'Propose new full text for one instruction. Waits for the owner in the panel; live text unchanged.', inputSchema: { type: 'object', required: ['key', 'body'], properties: { key: { type: 'string' }, body: { type: 'string' }, note: { type: 'string' } } } },
  { name: 'submit_blog_article', description: 'Hand over the finished article of your run: BOTH languages under ONE slug as langs.ar/langs.en {fields, body}. Checked, then published at its time or sent for approval.', inputSchema: { type: 'object', required: ['run_id', 'claim', 'slug'], properties: { run_id: { type: 'integer' }, claim: { type: 'string' }, slug: { type: 'string' }, langs: { type: 'object' } } } },
  { name: 'submit_social_posts', description: 'Hand over finished posts of your run. Checked, then scheduled through this business Buffer account or sent for approval. All or nothing.', inputSchema: { type: 'object', required: ['run_id', 'claim', 'posts'], properties: { run_id: { type: 'integer' }, claim: { type: 'string' }, posts: { type: 'array', items: { type: 'object' } } } } },
  { name: 'submit_article_edit', description: 'Hand over an article edit a person asked for. Saved as a proposal; nothing changes until accepted in the panel.', inputSchema: { type: 'object', required: ['run_id', 'claim', 'edits'], properties: { run_id: { type: 'integer' }, claim: { type: 'string' }, edits: { type: 'array', items: { type: 'object' } } } } },
  { name: 'complete_content_run', description: 'Close your run with a short Arabic report. status failed with the reason when it could not be finished.', inputSchema: { type: 'object', required: ['run_id', 'claim', 'status', 'report'], properties: { run_id: { type: 'integer' }, claim: { type: 'string' }, status: { type: 'string', enum: ['done', 'failed'] }, report: { type: 'string' } } } },
  { name: 'approve_content_item', description: 'Pass on the owner explicit approval of a review item. Only when chat approval is on for the section and never for your own open run.', inputSchema: { type: 'object', required: ['item'], properties: { item: { type: 'integer' } } } },
  { name: 'get_marketing_knowledge', description: 'This business knowledge base. Only status=approved entries are facts.', inputSchema: { type: 'object', properties: { kind: { type: 'string' }, status: { type: 'string' }, lang: { type: 'string' }, q: { type: 'string' }, key: { type: 'string' } } } },
  { name: 'propose_knowledge_entry', description: 'Add/edit a knowledge entry of this business. Saved as needs_confirmation until a person approves it.', inputSchema: { type: 'object', required: ['key', 'kind', 'title'], properties: { key: { type: 'string' }, kind: { type: 'string' }, lang: { type: 'string' }, title: { type: 'string' }, body: { type: 'string' }, data: { type: 'object' }, source: { type: 'string' } } } },
];
const metaOf = (name) => TOOL_META[name] || null;
const moduleEnabled = (ent, modules) => !modules.length
  || modules.some((m) => ent && ent.modules[m] && ent.modules[m].enabled);
/** Tools a token may see/call: its scope covers the tool and the plan
 *  includes one of the tool modules. */
function visibleTools(scopes, ent) {
  const have = new Set(scopes || []);
  return TENANT_MCP_TOOLS.filter((t) => {
    const meta = metaOf(t.name);
    return meta && have.has(meta.scope) && moduleEnabled(ent, meta.modules);
  });
}
/** Panel catalogue (admin /mcp-catalog shape, tenant tools): every tool
 *  with its permission, modules and whether this plan unlocks it, plus the
 *  same list grouped by permission. */
function catalog(ent) {
  const items = TENANT_MCP_TOOLS.map((t) => {
    const meta = metaOf(t.name);
    return { name: t.name, description: t.description, scope: meta.scope,
      permission: meta.scope, modules: meta.modules,
      module: meta.modules[0] || null, enabled: moduleEnabled(ent, meta.modules),
      inputSchema: t.inputSchema };
  });
  const groups = [...new Set(items.map((i) => i.scope))].map((scope) => ({
    permission: scope, scope,
    tools: items.filter((i) => i.scope === scope)
      .map((i) => ({ name: i.name, description: i.description.split('. ')[0].slice(0, 200),
        modules: i.modules, enabled: i.enabled })),
  }));
  return { ok: true, tool_count: items.length, items, groups };
}
module.exports = { TENANT_MCP_TOOLS, TOOL_META, CONTENT_MODULES, metaOf, moduleEnabled, visibleTools, catalog };
