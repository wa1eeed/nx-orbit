'use strict';
/* Google Business Profile client (reputation module).
 * Honest limits: the GBP APIs need Google approval for the platform
 * project (Business Profile APIs access request) plus OAuth consent per
 * business. Platform keys live ONLY in Coolify env:
 *   GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET,
 *   GOOGLE_OAUTH_REDIRECT_URI (default {SITE_URL}/api/app/reputation/google/callback)
 *   GBP_PUBSUB_TOPIC (optional; without it sync is smart polling)
 *   GBP_API_BASE / GOOGLE_OAUTH_BASE (test fakes only)
 * No scraping, ever. When unconfigured every call refuses 503
 * google_not_configured so the UI can show the real state. */
const { HttpError } = require('../../lib/http');

const env = (k) => String(process.env[k] || '').trim();
const configured = () => !!(env('GOOGLE_OAUTH_CLIENT_ID') && env('GOOGLE_OAUTH_CLIENT_SECRET'));
const apiBase = () => (env('GBP_API_BASE') || 'https://mybusinessbusinessinformation.googleapis.com').replace(/\/$/, '');
const oauthBase = () => (env('GOOGLE_OAUTH_BASE') || 'https://oauth2.googleapis.com').replace(/\/$/, '');
const accountsBase = () => (env('GBP_ACCOUNTS_BASE') || 'https://mybusinessaccountmanagement.googleapis.com').replace(/\/$/, '');
const reviewsBase = () => (env('GBP_REVIEWS_BASE') || 'https://mybusiness.googleapis.com').replace(/\/$/, '');
const redirectUri = () => env('GOOGLE_OAUTH_REDIRECT_URI')
  || `${(env('SITE_URL') || 'https://orbit.nx.sa').replace(/\/$/, '')}/api/app/reputation/google/callback`;
const SCOPES = ['https://www.googleapis.com/auth/business.manage'];

function requireConfigured() {
  if (!configured()) {
    throw new HttpError(503,
      'ربط قوقل الحي غير مهيأ بعد: يحتاج موافقة Google على مشروع المنصة ومفاتيح OAuth في إعدادات الخادم. الاستيراد اليدوي ورابط طلب التقييم يعملان الآن.',
      'google_not_configured');
  }
}
/* One-step connect: the owner signs in with Google and picks their own
 * business from their account list — no ids to type, ever. */
function authUrl(state) {
  requireConfigured();
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.searchParams.set('client_id', env('GOOGLE_OAUTH_CLIENT_ID'));
  u.searchParams.set('redirect_uri', redirectUri());
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', SCOPES.join(' '));
  u.searchParams.set('access_type', 'offline');
  u.searchParams.set('prompt', 'consent');
  u.searchParams.set('state', state);
  return u.toString();
}
async function tokenRequest(body) {
  requireConfigured();
  const res = await fetch(`${oauthBase()}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env('GOOGLE_OAUTH_CLIENT_ID'),
      client_secret: env('GOOGLE_OAUTH_CLIENT_SECRET'),
      ...body,
    }).toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new HttpError(502, `Google OAuth failed (${res.status})`, 'google_oauth_failed');
  }
  return data; // {access_token, refresh_token?, expires_in, scope}
}
const exchangeCode = (code) => tokenRequest({
  code, grant_type: 'authorization_code', redirect_uri: redirectUri(),
});
const refreshToken = (refresh) => tokenRequest({
  refresh_token: refresh, grant_type: 'refresh_token',
});
async function api(accessToken, method, url, body) {
  requireConfigured();
  const res = await fetch(url, {
    method,
    headers: {
      authorization: `Bearer ${accessToken}`,
      'content-type': 'application/json',
    },
    body: body == null ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    throw new HttpError(401, 'انتهت صلاحية ربط قوقل؛ أعد الربط بخطوة واحدة.', 'google_token_expired');
  }
  if (!res.ok) {
    throw new HttpError(502, `Google Business API failed (${res.status})`, 'google_api_failed');
  }
  return data;
}
const listAccounts = (t) => api(t, 'GET', `${accountsBase()}/v1/accounts`);
const listLocations = (t, accountId) => api(t, 'GET',
  `${apiBase()}/v1/${accountId}/locations?readMask=name,title,storefrontAddress,phoneNumbers,websiteUri,regularHours,profile,categories,metadata&pageSize=100`);
const listReviews = (t, accountId, locationId) => api(t, 'GET',
  `${reviewsBase()}/v4/${accountId}/${locationId}/reviews?pageSize=50`);
const replyReview = (t, accountId, locationId, reviewId, comment) => api(t, 'PUT',
  `${reviewsBase()}/v4/${accountId}/${locationId}/reviews/${reviewId}/reply`, { comment });
const createPost = (t, accountId, locationId, post) => api(t, 'POST',
  `${reviewsBase()}/v4/${accountId}/${locationId}/localPosts`, post);
const patchLocation = (t, locationId, fields, mask) => api(t, 'PATCH',
  `${apiBase()}/v1/${locationId}?updateMask=${encodeURIComponent(mask)}`, fields);
const listQuestions = (t, locationId) => api(t, 'GET',
  `${apiBase()}/v1/${locationId}/questions?pageSize=50`);
const answerQuestion = (t, questionName, text) => api(t, 'PUT',
  `${apiBase()}/v1/${questionName}/answers:upsert`, { answer: { text } });
/* Pub/Sub push notifications when Google approved the topic; otherwise
 * the caller falls back to quota-aware polling. Never claimed live
 * unless Google accepted the registration. */
async function registerNotifications(t, accountId) {
  const topic = env('GBP_PUBSUB_TOPIC');
  if (!topic) return { mode: 'polling', reason: 'no_pubsub_topic' };
  await api(t, 'PATCH', `${accountsBase()}/v1/${accountId}/notifications`,
    { pubsubTopic: topic, notificationTypes: ['NEW_REVIEW', 'UPDATED_REVIEW', 'NEW_QUESTION'] });
  return { mode: 'pubsub', topic };
}
module.exports = {
  configured, authUrl, exchangeCode, refreshToken, listAccounts,
  listLocations, listReviews, replyReview, createPost, patchLocation,
  listQuestions, answerQuestion, registerNotifications, redirectUri, SCOPES,
};
