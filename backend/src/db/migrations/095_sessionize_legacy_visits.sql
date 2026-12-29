-- 095: sessionize legacy per-page-view visit rows (2026-12-29).
-- Tenant storefront recording used to insert one visits row per page view
-- with no tracking_events, inflating visit counts and duplicating the
-- journey/feed. Merge consecutive rows of the same visitor+tenant with the
-- same source attributes inside a 30-minute window into the first row,
-- materialize one page_view event per merged row, repoint references and
-- delete the merged rows. Rows referenced by append-only
-- attribution_touchpoints are left untouched. Idempotent: merged visits
-- gain page_view events, so a re-run finds no candidates.
DO $$
BEGIN
  CREATE TEMP TABLE _legacy_groups ON COMMIT DROP AS
  WITH cand AS (
    SELECT v.*,
      lag(v.started_at) OVER w AS prev_at,
      lag(COALESCE(v.utm_source,'') || '|' || COALESCE(v.utm_medium,'') || '|' ||
          COALESCE(v.utm_campaign,'') || '|' || COALESCE(v.referrer_host,'')) OVER w AS prev_src
    FROM visits v
    WHERE v.visitor_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM tracking_events e WHERE e.visit_id = v.id)
      AND NOT EXISTS (SELECT 1 FROM attribution_touchpoints t WHERE t.visit_id = v.id)
    WINDOW w AS (PARTITION BY v.tenant_id, v.visitor_id ORDER BY v.started_at, v.id)
  ), marked AS (
    SELECT *,
      CASE WHEN prev_at IS NULL
             OR started_at - prev_at > interval '30 minutes'
             OR prev_src <> (COALESCE(utm_source,'') || '|' || COALESCE(utm_medium,'') || '|' ||
                             COALESCE(utm_campaign,'') || '|' || COALESCE(referrer_host,''))
           THEN 1 ELSE 0 END AS is_new
    FROM cand
  ), grouped AS (
    SELECT *,
      sum(is_new) OVER (PARTITION BY tenant_id, visitor_id ORDER BY started_at, id) AS grp
    FROM marked
  )
  SELECT id, tenant_id, visitor_id, landing_path, started_at, last_activity_at, is_bot,
         first_value(id) OVER (PARTITION BY tenant_id, visitor_id, grp ORDER BY started_at, id) AS keep_id
  FROM grouped;

  -- one page_view event per legacy row, attached to the kept session row
  INSERT INTO tracking_events(at, type, visitor_id, visit_id, path, data, is_bot)
  SELECT started_at, 'page_view', visitor_id, keep_id, landing_path,
         '{"legacy_sessionized":true}'::jsonb, is_bot
  FROM _legacy_groups
  WHERE landing_path IS NOT NULL;

  UPDATE visits v SET last_activity_at = g.max_activity
  FROM (SELECT keep_id, max(last_activity_at) AS max_activity
        FROM _legacy_groups GROUP BY keep_id) g
  WHERE v.id = g.keep_id AND v.last_activity_at < g.max_activity;

  UPDATE hub_leads l SET visit_id = g.keep_id
  FROM _legacy_groups g WHERE l.visit_id = g.id AND g.id <> g.keep_id;
  UPDATE form_submissions s SET visit_id = g.keep_id
  FROM _legacy_groups g WHERE s.visit_id = g.id AND g.id <> g.keep_id;
  UPDATE interaction_refs r SET visit_id = g.keep_id
  FROM _legacy_groups g WHERE r.visit_id = g.id AND g.id <> g.keep_id;
  UPDATE affiliate_attributions a SET visit_id = g.keep_id
  FROM _legacy_groups g WHERE a.visit_id = g.id AND g.id <> g.keep_id;

  DELETE FROM visits v USING _legacy_groups g
  WHERE v.id = g.id AND g.id <> g.keep_id;
END $$;
