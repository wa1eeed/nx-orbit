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
