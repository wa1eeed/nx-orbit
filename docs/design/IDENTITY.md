# NX Orbit visual identity (2026-12-28)

Clean light professional SaaS style, modelled on the rhythm of Zid's
solutions pages at Waleed's direction: white/lavender surfaces, deep
violet ink, violet primary, fresh green accent, coral sparingly.
Original Orbit copy and visuals; no third-party assets or text.

## Tokens (`frontend/identity.css`, loaded last on every surface)

| Token | Value | Use |
|---|---|---|
| `--id-primary` | `#5b2cb4` | primary buttons, links, active states (white text >7:1) |
| `--id-primary-2` | `#7c4dff` | gradients, decorative accents |
| `--id-deep` | `#241047` | footer, sidebar base |
| `--id-accent` | `#00875a` | success/secondary actions, focus |
| `--id-accent-bright` | `#00c853` | decorative dots/highlights only |
| `--id-coral` | `#e8501e` | sparing highlights |
| `--id-bg` / `--id-bg2` | `#fbfaff` / `#f3efff` | page background |
| `--id-ink` / `--id-muted` | `#22113f` / `#453a63` | body text (>14:1 / >8:1 on bg) |
| `--id-line` | `#ddd3f5` | borders |

Dark theme: deep plum (`#170b33` bg, `#261453` surface, `#f6f1ff` ink).
Tenant theme presets keep their keys (`orbital`/`light` = new light
identity, `teal` = deep plum dark, `sand` = warm cream + violet) so
saved tenant settings keep working.

## Typography

Tajawal for body/UI everywhere; display stack headed by Thmanyah Serif
Display with Tajawal fallback (font files not embedded pending written
webfont permission from thmanyah).

## Shape & components

Radius 20px cards / 14px buttons & inputs / pill chips; soft violet
shadows; sidebar deep violet gradient with green active indicator;
empty states and auth cards on white with lavender backdrop.

## Landing / sector template

Platform landing and `/solutions/{services,stores,clinics,subscriptions}`
share one template: light hero with product mockup, 4 benefits + wide
illustrative visual, payment-method strip (names only), numbered
features 01–09 with alternating illustrative UI mockups drawn in code,
4 start steps, catalogue, SaaS plans (demo labelled), sector audience
cards linking to sector pages, FAQ, inquiry, footer. Copy style: short
benefit-led Saudi Arabic headlines, one-line explanations, concrete
outcomes. Motion: subtle hover transitions only — the cinematic motion
layer was removed at Waleed's direction (2026-12-28); GSAP/Lenis are no
longer loaded.
