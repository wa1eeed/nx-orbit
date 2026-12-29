'use strict';
/* First-referral vs last-source-before-purchase reading (owner decision
 * 2026-12-30), shared verbatim by the super-admin panel (/admin) and the
 * tenant panel (/app) so both read identically on their own data.
 *
 * Commission rule is UNCHANGED: the first valid referral (first touch,
 * 90-day policy) owns the commission. This module is a read-only analytical
 * view over already-recorded rows; it writes nothing and feeds no
 * commission, referral or attribution calculation.
 *
 * - "First referral" = the marketer locked on the purchase (platform:
 *   payment_records.referral_id / the lead's locked affiliate; tenant:
 *   saas_tenant_referrals for the order's submission).
 * - "Last source before purchase" = the visitor's latest recorded
 *   non-bot visit for this tenant before the purchase moment (platform
 *   payments store a date only, so the bound is the end of the payment
 *   date, Riyadh; tenant orders store the exact paid_at). Its
 *   utm_source/referrer, medium and campaign are shown, plus the latest
 *   recorded marketer touch before the purchase when one exists.
 * - Purchases with no recorded visitor/visit, or no locked referral, are
 *   counted in an explicit "not recorded / no referral" bucket. Nothing
 *   is estimated or backfilled.
 * - Money is SAR collected value, matching the analytics overview KPI
 *   (platform: confirmed payments minus refunds by payment date; tenant:
 *   paid store orders by paid_at). Period-only: visit drill-down filters
 *   do not apply, and the API says so (filters_applied: false). */
const { query } = require('../../db/pool');

const TZ = 'Asia/Riyadh';
const D0 = `($2::date::timestamp AT TIME ZONE '${TZ}')`;
const D1 = `(($3::date + 1)::timestamp AT TIME ZONE '${TZ}')`;

// One purchase row per panel kind, same column shape:
// id, bound (exclusive upper bound for "before purchase"), value,
// visitor_id, first_profile_id, commission (recorded, may be null).
function purchasesSql(platform, showCommission) {
  if (platform) {
    return `SELECT pr.id::text AS id,
        ((pr.paid_at + 1)::timestamp AT TIME ZONE '${TZ}') AS bound,
        (pr.amount - (SELECT COALESCE(sum(x.amount),0) FROM refund_records x
                       WHERE x.payment_id = pr.id)) AS value,
        l.visitor_id,
        CASE WHEN ap.id IS NOT NULL THEN ap.id END AS first_profile_id,
        ${showCommission ? `(SELECT COALESCE(sum(c.amount),0) FROM commission_records c
                       WHERE c.payment_id = pr.id AND c.status <> 'reversed')` : 'NULL::numeric'} AS commission
      FROM payment_records pr
      LEFT JOIN opportunities o ON o.id = pr.opportunity_id
      LEFT JOIN referrals r ON r.id = pr.referral_id
      LEFT JOIN hub_leads l ON l.id = COALESCE(pr.lead_id, o.lead_id, r.lead_id)
        AND l.tenant_id = $1
      LEFT JOIN affiliate_profiles ap
        ON ap.id = COALESCE(r.profile_id, l.affiliate_profile_id)
       AND ap.tenant_id = $1
      WHERE pr.currency = 'SAR'
        AND pr.status IN ('confirmed','partially_refunded','refunded','reversed')
        AND pr.paid_at BETWEEN $2::date AND $3::date
        AND (l.id IS NULL OR l.tenant_id = $1)`;
  }
  return `SELECT o.submission_id::text AS id,
      o.paid_at AS bound,
      o.total AS value,
      l.visitor_id,
      CASE WHEN ap.id IS NOT NULL THEN ap.id END AS first_profile_id,
      ${showCommission ? `CASE WHEN tr.status IN ('approved','paid')
                            THEN tr.commission_amount ELSE NULL END` : 'NULL::numeric'} AS commission
    FROM orbit_orders o
    JOIN form_submissions s ON s.id = o.submission_id AND s.tenant_id = $1
    LEFT JOIN hub_leads l ON l.id = s.lead_id AND l.tenant_id = $1
    LEFT JOIN saas_tenant_referrals tr
      ON tr.tenant_id = $1 AND tr.submission_id = o.submission_id
    LEFT JOIN affiliate_profiles ap
      ON ap.id = tr.profile_id AND ap.tenant_id = $1
    WHERE o.tenant_id = $1 AND o.paid_at IS NOT NULL
      AND o.paid_at >= ${D0} AND o.paid_at < ${D1}`;
}

/**
 * @param {object} opts
 * @param {number} opts.tenantId  platform tenant id for /admin, own tenant for /app
 * @param {boolean} opts.platform true for the super-admin (platform) reading
 * @param {string} opts.from YYYY-MM-DD (Riyadh)
 * @param {string} opts.to YYYY-MM-DD (Riyadh)
 * @param {boolean} [opts.showCommission] include recorded commission totals
 */
async function attributionReading({ tenantId, platform, from, to, showCommission = true }) {
  const a = [tenantId, from, to];
  const base = `WITH purchases AS (${purchasesSql(platform, showCommission)}),
    enriched AS (
      SELECT p.*,
        lv.source AS last_source, lv.medium AS last_medium,
        lv.campaign AS last_campaign, lv.started_at AS last_visit_at,
        lt.profile_id AS last_profile_id
      FROM purchases p
      LEFT JOIN LATERAL (
        SELECT lower(COALESCE(NULLIF(v.utm_source,''), NULLIF(v.referrer_host,''), 'direct')) AS source,
               NULLIF(lower(v.utm_medium),'') AS medium,
               NULLIF(v.utm_campaign,'') AS campaign,
               v.started_at
          FROM visits v
         WHERE v.tenant_id = $1 AND p.visitor_id IS NOT NULL
           AND v.visitor_id = p.visitor_id AND NOT v.is_bot
           AND v.started_at < p.bound
         ORDER BY v.started_at DESC, v.id DESC LIMIT 1
      ) lv ON true
      LEFT JOIN LATERAL (
        SELECT t.profile_id
          FROM attribution_touchpoints t
          JOIN affiliate_profiles tp ON tp.id = t.profile_id AND tp.tenant_id = $1
         WHERE p.visitor_id IS NOT NULL AND t.visitor_id = p.visitor_id
           AND t.at < p.bound
           AND t.outcome IN ('attributed','repeat','kept_existing')
         ORDER BY t.at DESC, t.id DESC LIMIT 1
      ) lt ON true
    )`;
  const [totals, first, last] = await Promise.all([
    query(`${base}
      SELECT count(*)::int AS purchases,
             COALESCE(sum(value),0) AS collected,
             count(*) FILTER (WHERE first_profile_id IS NOT NULL)::int AS with_first_referral,
             count(*) FILTER (WHERE last_source IS NOT NULL)::int AS with_last_source,
             count(*) FILTER (WHERE first_profile_id IS NOT NULL
                                AND last_profile_id IS NOT NULL
                                AND last_profile_id <> first_profile_id)::int
               AS last_marketer_differs
        FROM enriched`, a),
    query(`${base}
      SELECT e.first_profile_id AS profile_id, ap.display_name AS label,
             count(*)::int AS purchases, COALESCE(sum(e.value),0) AS collected,
             CASE WHEN bool_or(e.commission IS NOT NULL)
                  THEN COALESCE(sum(e.commission),0) END AS commissions
        FROM enriched e
        LEFT JOIN affiliate_profiles ap
          ON ap.id = e.first_profile_id AND ap.tenant_id = $1
       GROUP BY e.first_profile_id, ap.display_name
       ORDER BY purchases DESC, collected DESC LIMIT 50`, a),
    query(`${base}
      SELECT e.last_source AS source, e.last_medium AS medium,
             e.last_campaign AS campaign, e.last_profile_id AS last_profile_id,
             ap.display_name AS last_marketer,
             count(*)::int AS purchases, COALESCE(sum(e.value),0) AS collected
        FROM enriched e
        LEFT JOIN affiliate_profiles ap
          ON ap.id = e.last_profile_id AND ap.tenant_id = $1
       GROUP BY e.last_source, e.last_medium, e.last_campaign,
                e.last_profile_id, ap.display_name
       ORDER BY purchases DESC, collected DESC LIMIT 50`, a),
  ]);
  const t = totals.rows[0];
  return {
    basis: 'purchases',
    currency: 'SAR',
    commission_model: 'first_valid_touch',
    last_touch_analytical_only: true,
    filters_applied: false,
    totals: {
      purchases: t.purchases,
      collected: String(t.collected),
      with_first_referral: t.with_first_referral,
      with_last_source: t.with_last_source,
      last_marketer_differs: t.last_marketer_differs,
    },
    first_referral: first.rows.map(r => ({
      profile_id: r.profile_id == null ? null : Number(r.profile_id),
      label: r.label || null,
      purchases: r.purchases,
      collected: String(r.collected),
      commissions: r.commissions == null ? null : String(r.commissions),
    })),
    last_touch: last.rows.map(r => ({
      source: r.source || null,
      medium: r.medium || null,
      campaign: r.campaign || null,
      last_profile_id: r.last_profile_id == null ? null : Number(r.last_profile_id),
      last_marketer: r.last_marketer || null,
      purchases: r.purchases,
      collected: String(r.collected),
    })),
    notes: [
      'العمولة تُحسب لأول إحالة صحيحة خلال مدة الإسناد، كما هي تمامًا. «آخر مصدر قبل الشراء» قراءة للتحليل فقط ولا يغيّر عمولة أحد ولا ينقل الإسناد.',
      'آخر مصدر هو آخر زيارة مسجلة للزائر نفسه قبل الشراء؛ الشراء الذي لا زيارة مسجلة قبله يظهر «غير مسجل» ولا يُقدَّر له مصدر.',
    ],
  };
}

module.exports = { attributionReading };
