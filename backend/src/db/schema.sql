-- NX Orbit Hub — baseline applied on every migrate run (idempotent).
-- The tables the Hub shares are created here; everything else lives in migrations/.

CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  JSONB NOT NULL
);

-- What NX sells (used by payments, campaigns and commission rules). Edited by admins;
-- the seed below only adds missing rows and never overwrites an edit.
CREATE TABLE IF NOT EXISTS products (
  id       SERIAL PRIMARY KEY,
  slug     TEXT UNIQUE NOT NULL,
  name_ar  TEXT,
  name_en  TEXT,
  kind     TEXT,            -- service | solution | platform
  path     TEXT,            -- site path, e.g. /services/grow/
  sort     INT NOT NULL DEFAULT 0
);

-- Orbit starts with an empty catalogue: services are created in the
-- dashboard (الخدمات الرقمية) and stored in orbit_products.
