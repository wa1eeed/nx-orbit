# NX Orbit Blog

The NX Orbit blog at **https://orbit.nx.sa/ar/blog/** and
**https://orbit.nx.sa/en/blog/**. There is no admin panel and no database in
this app: articles are written, edited and published from an AI assistant chat
through an MCP connector. The blog starts empty: no articles, no social
accounts and no analytics are bundled.

```
AI assistant ──MCP──▶ blog.orbit.nx.sa/mcp/<token>   (this app, own Coolify resource)
                              │  saves the article to R2 (private bucket orbit-blog-content)
                              │  keeps every previous version in history/
                              │  rebuilds the static pages (under a second): live at once
                              │  stores images/video/PDF on R2 (public bucket orbit-media)
                              ▼
visitor ──▶ orbit.nx.sa/ar/blog/... ──(site proxy)──▶ this app's static pages
media   ──▶ <R2_PUBLIC_URL>/blog/...                 (R2, never this server)
```

- **Domains:** the main site is `https://orbit.nx.sa` (`SITE_URL`); this app
  answers directly on `blog.orbit.nx.sa` (`APP_HOST`), where the MCP endpoint
  lives. Direct visits to the app domain redirect to the same page on the main
  site. These are the existing variable names, kept as they were.
- **Storage:** articles live in a **private** R2 bucket
  (`orbit-blog-content`, no public domain, so drafts stay private); media in
  the public bucket (`orbit-media`, served from `R2_PUBLIC_URL`). The server
  only keeps a working copy, restored from R2 on every start, so a redeploy or
  a new server loses nothing. Nothing is committed to GitHub.
- **Pages:** generated from Markdown with the main site's own design
  (`/assets/css/orbit.css`), header and footer, read from
  `orbit.nx.sa/{ar,en}/contact/` every few minutes, so nav changes on the site
  show up here automatically (`shell/` holds a bundled, self-contained NX Orbit
  fallback copy with no analytics and no social links).
- **SEO:** canonical + hreflang (AR/EN pairs share a slug), BlogPosting,
  BreadcrumbList and FAQPage JSON-LD, Open Graph/Twitter cards, RSS per
  language, sitemap at `/ar/blog/sitemap.xml` (listed in `robots.txt`).
- **Drafts:** new articles are drafts with a private, unguessable, `noindex`
  preview link (`/{lang}/blog/_preview/<key>/<slug>/`).
- **Scheduling:** `publish_post` with a future `publishAt`; the app checks
  every `SYNC_MINUTES` (default 10).
- **History:** every save keeps the previous version; `list_versions` and
  `restore_version` bring any of them back, including deleted articles.
- **Dashboard (Hub) contract:** the NX Orbit dashboard on `SITE_URL` may serve
  `/api/hub/content/blog-guide`, `/api/hub/content/blog-key/verify` and
  `/api/hub/redirects/*`; this app calls them with its own `MCP_TOKEN`.
  Per-assistant keys issued there use the `orb_` prefix. Without the dashboard
  the bundled `src/guide.md` is used and only the env token works.

## MCP tools

`get_blog_guide` (editorial guide, categories, brand) · `list_site_pages` ·
`list_posts` · `get_post` · `create_post` (draft) · `update_post` (fields, full
body, or find/replace edits) · `publish_post` (now or scheduled) ·
`unpublish_post` · `delete_post` · `render_image` (HTML → PNG/JPEG on R2) ·
`get_media_upload_url` (one-time R2 upload link) · `import_media_from_url` ·
`upload_media_base64` (small files) · `list_media` · `list_versions` ·
`get_version` · `restore_version` · `preview_post` (shows unsaved text) ·
`blog_status`.

The editorial guide the assistant follows is `src/guide.md`. Edit it to change
the voice, structure or rules; it is served by `get_blog_guide`.

---

## Go-live

### 1) Cloudflare R2 (two buckets)

1. Cloudflare dashboard → **R2** → **Create bucket** → `orbit-media` (images,
   video, PDF).
2. Give `orbit-media` a public URL: either a custom domain under
   **Settings → Custom Domains**, or the bucket's **Public Development URL**
   (`https://pub-….r2.dev`) to start. Use that URL as `R2_PUBLIC_URL`; there is
   no bundled default. When you later move to a custom domain, set
   `R2_PUBLIC_URL=<new URL>` and `R2_OLD_PUBLIC_URLS=<the r2.dev URL>`: links
   in existing articles are rewritten automatically.
3. **Create bucket** → `orbit-blog-content` (the articles). Leave it
   **private**: no custom domain, no public URL.
4. R2 → **Manage API tokens → Create API token** → permission **Object Read &
   Write**, applied to **both** buckets. Keep the **Access Key ID**, the
   **Secret Access Key** (shown once) and your **Account ID**.

### 2) (no GitHub token needed)

Articles are stored on R2, so the app never writes to GitHub.

### 3) Coolify resource

1. Coolify → **+ New → Application** → this repository, branch `main`.
2. **Build pack: Dockerfile**, **Base directory: `/blog`**, port **3000**.
3. Domain: `https://blog.orbit.nx.sa` (DNS `A`/`CNAME` for
   `blog.orbit.nx.sa` → the server).
4. **Watch paths** (Configuration → General → Build), so only blog code
   changes redeploy the blog:
   ```
   blog/**
   ```
5. Environment variables:
   ```
   MCP_TOKEN=<long random secret>
   R2_ACCOUNT_ID=<account id>
   R2_ACCESS_KEY_ID=<access key id>
   R2_SECRET_ACCESS_KEY=<secret access key>
   R2_BUCKET=orbit-media
   R2_CONTENT_BUCKET=orbit-blog-content
   R2_PUBLIC_URL=<public URL of the orbit-media bucket>
   ```
   Optional: `SITE_URL` (default `https://orbit.nx.sa`),
   `APP_HOST` (default `blog.orbit.nx.sa`), `SYNC_MINUTES` (default `10`),
   `PREVIEW_SECRET` (defaults to `MCP_TOKEN`), `R2_PREFIX` (default `blog`),
   `R2_OLD_PUBLIC_URLS`, `R2_ENDPOINT`, `INDEXNOW_KEY`, `PORT` (default
   `3000`), `CONTENT_DIR`, `CACHE_DIR`, `DIST_DIR`, `LOCAL_REPO_ROOT`,
   `CHROMIUM_PATH`, `BLOG_DEV`, `NODE_ENV` (set to `production` by the Dockerfile).

   Article audio (optional): a natural-voice MP3 is made with Azure AI Speech
   when an article is published or its text changes, stored on R2 and shown as
   a player. Create a Speech resource in the Azure portal and add:
   ```
   AZURE_SPEECH_KEY=<key 1 of the Speech resource>
   AZURE_SPEECH_REGION=<its region>
   ```
   Optional voices: `TTS_VOICE_AR` (default `ar-SA-HamedNeural`) and
   `TTS_VOICE_EN` (default `en-US-AndrewNeural`). Without these the article
   shows no listen button.
6. No persistent storage is needed: articles are restored from R2 on start.
7. Deploy. Check `https://blog.orbit.nx.sa/healthz` → `{"ok":true,...}`.

### 4) The main website (orbit.nx.sa)

The main site must:
- Proxy `/ar/blog` and `/en/blog` to `https://blog.orbit.nx.sa`, adding the
  header `x-orbit-proxy: 1` so the app knows the request came through the
  site (direct visits to the app domain redirect to the main site instead).
- List the blog sitemap in `robots.txt` and disallow the preview paths.
- Serve the shared assets the pages reference: `/assets/css/orbit.css`,
  `/assets/js/orbit.js`, `/assets/images/logo.png`,
  `/assets/images/og-cover.png`, `/assets/images/favicon.png` (or provide
  `{ar,en}/contact/` pages with a `<nav class="bar">` and `<footer>`, from
  which the app picks up the site's own stylesheet and script names).
- Link Blog / المدونة from the footer or navigation.

### 5) Connect an AI assistant

Add a custom MCP connector named `NX Orbit Blog` with the URL
`https://blog.orbit.nx.sa/mcp/<MCP_TOKEN>` (authentication: none; the token is
in the URL, so treat the URL like a password). To rotate it, change
`MCP_TOKEN` in Coolify and update the connector URL.

**Uploading files from an assistant workspace** (`get_media_upload_url`): if
the assistant's sandbox only reaches allowed domains, allow
`<R2_ACCOUNT_ID>.r2.cloudflarestorage.com` there. `render_image` and
`import_media_from_url` need nothing extra, because the server does the
upload.

---

## Local development

```bash
cd blog && npm install
BLOG_DEV=1 MCP_TOKEN=dev CHROMIUM_PATH="$(which chromium || which google-chrome)" npm start
# http://localhost:3000/ar/blog/
# MCP: http://localhost:3000/mcp/dev
```

Without R2 credentials the app works on the local `blog/content/` folder only
(git-ignored, starts empty), and reads the header/footer and sitemap from
`LOCAL_REPO_ROOT` (default: the parent of this folder).

## Content format

`posts/<slug>/<lang>.md` in the content bucket (and in the local working copy):

```markdown
---
title: ...
description: ...
category: digital-services
tags: [خدمات رقمية, نمو الأعمال]
cover: <R2_PUBLIC_URL>/blog/2026/12/cover-ab12cd.png
coverAlt: ...
status: draft | published
date: 2026-12-14T06:00:00Z
updated: ...
faq:
  - q: ...
    a: ...
cta: { title: ..., text: ..., label: ..., href: /ar/ }
---

Lead paragraph...

## Section
```

Categories (fixed, see `src/config.js`): digital-services, business-growth,
automation, ecommerce, marketing, customer-experience, guides, tech-news.
