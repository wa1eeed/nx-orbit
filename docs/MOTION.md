> **Current (2026-12-31, radical rebuild):** the platform home is
> marketing-only (`viewPlatformHome`); `pf-*` sections run hero → pain
> questions → sectors → desk → modules → control → rules → steps →
> calculator → plans → FAQ → paths, with a Google-reputation hero tab
> and approval interaction. Formal palette scoped under
> `body.platform-page`; tenant pages carry no `pf-*` markup and keep
> their own identity. Motion rules below unchanged.
>
> **Current (2026-12-31, platform story):** `pf-*` layer in
> `frontend/modern.css` + `frontend/modern.js` — self-running labelled
> simulations (hero tabs auto-cycle, sector chips rotate 4.2s and stop
> permanently at first touch, typed greeting, expanding bars, approval
> stamp), IntersectionObserver pauses off-screen, reveal settle
> cubic-bezier(.2,1,.3,1), reduced-motion = final state. Platform and
> `/solutions/*` only; tenant pages carry no `pf-*` markup.
>
> **Current (2026-12-28, creativity raise):** tasteful premium motion via
> `frontend/creativity.css` + `frontend/creativity.js` — scroll-reveal
> stagger, hero floating chips/tilt-lite, counters, navbar glass-shrink,
> hover physics. Cinematic GSAP/Lenis layer stays removed per Waleed.
> Reduced-motion safe; content visible without JS. History below.

# Motion & interactive UX system

One cohesive motion layer across the platform storefront, tenant
storefronts/landing pages, the subscriber panel (`/app`), the super-admin
(`/admin`), auth/onboarding, and the blog. Original code in NX identity;
no third-party design assets are copied.

## Stack

- **Storefront / landing / blog:** GSAP 3.13 + ScrollTrigger (free incl.
  plugins) for hero choreography and scroll-scrubbed parallax, Lenis for
  smooth scrolling on marketing surfaces only. Libraries are vendored
  locally in `frontend/vendor/` — no runtime CDN dependency.
- **Dashboards (`/app`, `/admin`):** lightweight CSS/WAAPI
  micro-interactions only (`frontend/motion.css` + `frontend/motion.js`
  with `data-motion="dashboard"`); no smooth-scroll hijacking, so daily
  work stays fast.
- **Fallback:** an IntersectionObserver reveal system runs regardless of
  the libraries. Initial hidden states are applied by JavaScript only, so
  content is fully visible if any script fails; a safety timer reveals
  anything an observer missed after SPA re-renders.

## Tokens

| Token | Value | Use |
|---|---|---|
| `--m-fast` | 150ms | press, hover, list rows |
| `--m-base` | 250ms | buttons, cards, tabs |
| `--m-slow` | 350ms | view transitions, navbar, modals |
| `--m-hero` | 600ms | hero/section reveals |
| `--m-ease` | cubic-bezier(.22,1,.36,1) | default settle |
| `--m-ease-spring` | cubic-bezier(.34,1.56,.64,1) | gentle overshoot (pills, picks) |
| `--m-ease-inout` | cubic-bezier(.65,0,.35,1) | loops (float, marquee) |

Dashboard motion stays within 150–350ms and never blocks work.

## What moves where

- **Landing/storefront:** hero entrance choreography, gradient accent
  headline, floating glass hero cards, pointer-parallax orbit visual,
  marquee strip, staggered scroll reveals, image reveal masks, card
  tilt + cursor shine, magnetic primary buttons, ripple press, animated
  counters, navbar shrink/glass on scroll with smart hide/show, scroll
  progress hairline, section rhythm and glass depth (landing redesign
  layer in `frontend/landing.css`; content/offers unchanged).
- **Dashboards:** view transitions, card entrance stagger, animated KPI
  counters, chart draw-in, sliding sidebar active pill, tab ink glide,
  modal/drawer spring entrances, toast slide-ins, skeleton shimmer,
  switch physics, list hover lift.
- **Auth/onboarding:** centered card kept, links without underlines,
  tasteful entrance, direction-aware step transitions, animated progress.

## Performance & accessibility rules

- Transform/opacity only; no layout thrash; scroll handlers are
  rAF-throttled and passive; below-fold work is observer-lazy.
- `prefers-reduced-motion` disables/reduces everything: reveals settle
  instantly, loops stop, smooth scroll and parallax are off.
- RTL Arabic and English both handled (direction-aware transforms,
  progress origin, marquee direction, tilt sign).
- Mobile 390px verified with zero horizontal overflow; touch targets and
  contrast follow the NX Design System.

## Cinematic layer (2026-12-28, maximum level)

On top of the base layer, storefront/landing surfaces (platform and
tenant alike) run a scroll-storytelling film:

- **Pinned hero scene** (~1.3 viewport heights of scroll): points,
  actions and lead exit upward, the headline scales up, the orbit
  visual zooms/rotates in 3D, glass cards fly out sideways, then the
  whole scene blurs and fades into the next act.
- **Word-assembled headline**: split by words only (Arabic letter
  joining is never broken), each word rises with rotateX stagger.
- **Aurora backdrop**: three blurred gradient orbs morph position,
  scale and rotation scrubbed across the full page scroll.
- **Kinetic typography**: two huge outline-text bands translating in
  opposite directions, scrubbed.
- **Pinned module scene**: glass cards crossfade/scale/rotateX through
  the store's modules with a rotating orbit ring and progress dots.
- **Scrubbed section heads + card fan-outs**, velocity-reactive
  marquee speed, morphing cursor follower (desktop fine pointers),
  brief skippable first-visit preloader, section indicator dots.
- Dashboards: blur/scale view transitions; auth: orbiting-particle
  canvas. Daily work is never slowed.

Degradation: `prefers-reduced-motion` removes cinematic scenes and
renders complete static content; touch devices get no cursor and
shorter pinned distances; if GSAP fails, the IntersectionObserver
fallback still reveals everything. Verified with recorded scroll
journeys (desktop + mobile) in `screenshots/motion-max-2026-12-28/`.

## Typography (2026-12-28)

All typography is Tajawal (Waleed, 2026-12-28): Black (900) headlines, ExtraBold (800) subheads, Bold (700) small heads, Regular/Medium body — self-hosted data-URI woff2 subsets in `fonts.css` (OFL), loaded by storefront, tenant pages, /app, /admin, auth and blog.
