# Design audit — anti-AI-slop pass (2026-12-28)

Sources consulted (principles only, no code/assets copied): pbakaus/impeccable
(Apache-2.0), Leonxlnx/taste-skill (MIT), emilkowalski/skills (MIT),
anthropics/skills frontend-design, Nutlope/hallmark, LeoStehlik/no-slop-ui,
nextlevelbuilder/ui-ux-pro-max-skill, plus moodboard-first and component-library
repos shared by Waleed.

## Findings (severity) and fixes

| # | Tell | Surface | Sev | Fix |
|---|------|---------|-----|-----|
| 1 | Violet/lavender palette + purple gradients everywhere — the canonical AI default | all | P0 | Identity evolved: warm paper `#faf6ee`, deep ink-navy `#17233b`, brass gold `#a8740a`, petrol teal `#0e6b5c`. Solid buttons, no gradient fills. |
| 2 | Gradient buttons/cards/CTA/footer glow + glass | landing, footer | P0 | Flat solid surfaces, hairline borders, one restrained shadow level. |
| 3 | Rounded-square icon tile above every heading, identical rhythm | benefits, steps, features | P1 | Tiles removed; icon sits on a hairline rule, colours rotate gold/teal/navy; feature icons inline. |
| 4 | Pill eyebrow badges + pill hero points | hero, sections | P1 | Editorial label with brass rule; hero points are a plain checked list. |
| 5 | Cards nested in cards in product mockups | hero/features | P1 | Mock internals flattened to hairline rows; chrome dots muted. |
| 6 | Motion without purpose: infinite float, glow pulse, 700ms reveals | landing | P1 | Emil rules: ease-out `cubic-bezier(.23,1,.32,1)`, 160–450ms, interruptible, no loops; reduced-motion respected. |
| 7 | Grey/lavender muted text on tinted backgrounds | all | P2 | Muted ink `#44506b` on paper/white (contrast >8:1); body >14:1. |
| 8 | Audience cards = gradient + giant icon | landing | P2 | Solid ink/teal/brass panels with orbit-ring motif (ownable, ties to name). |
| 9 | Dashboard decoration over density | /app, /admin | P2 | Flat cards, tabular numerals, dashed empty states, 8–12px radii, solid sidebar. |
| 10 | Generic typography risk | all | — | Kept Tajawal (brand font, Waleed's choice); Black/ExtraBold hierarchy used distinctively. |

Kept deliberately: Zid-like clean structure and copy register Waleed approved,
numbered features, rich footer, navbar auth pattern, Iconly-style original icons.

## Palette decision
Purple read as generic-AI despite harmony. New identity is ownable and Saudi in
feel (paper, ink, brass, petrol) while keeping the clean light SaaS rhythm.
Dark theme: ink-navy surfaces, brass/teal accents.

Implementation: `frontend/anti-slop.css` loaded last on landing, tenant,
/app, /admin, auth; appended to blog identity; tokens remapped in
identity/creativity/landing/blog CSS; asset versions bumped.
