// Google Analytics 4 Data API client for /admin/analytics.
// Authenticates as a service account (GA_CLIENT_EMAIL + GA_PRIVATE_KEY) with read-only access
// to the property in GA_PROPERTY_ID. Ported from the Totally Gone Bananas admin.
const { createSign } = require('node:crypto');

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';

const stripQuotes = s => s.trim().replace(/^(['"])([\s\S]*)\1$/, '$2').trim();

// Accepts the key however it was pasted: the bare value, the value wrapped in quotes,
// the whole service-account JSON file, literal "\n" sequences, or line breaks flattened to spaces.
function normalizePrivateKey(raw) {
  let key = stripQuotes(raw || '');
  if (key.startsWith('{')) {
    try { key = JSON.parse(key).private_key || ''; } catch (e) { /* not JSON after all */ }
  }
  key = key.replace(/\\n/g, '\n').replace(/\r/g, '').trim();
  const m = key.match(/-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/);
  if (!m) return key;
  const body = m[2].replace(/\s+/g, '');
  return `-----BEGIN ${m[1]}-----\n${body.match(/.{1,64}/g).join('\n')}\n-----END ${m[1]}-----\n`;
}

function clientEmailFrom(raw, keyRaw) {
  const email = stripQuotes(raw || '');
  if (email) return email;
  try { return JSON.parse(stripQuotes(keyRaw || '')).client_email || ''; } catch (e) { return ''; }
}

function gaConfig() {
  const propertyId = stripQuotes(process.env.GA_PROPERTY_ID || '').replace(/^properties\//, '');
  const clientEmail = clientEmailFrom(process.env.GA_CLIENT_EMAIL, process.env.GA_PRIVATE_KEY);
  const privateKey = normalizePrivateKey(process.env.GA_PRIVATE_KEY);
  if (!propertyId || !clientEmail || !privateKey) return null;
  return { propertyId, clientEmail, privateKey };
}

let cachedToken = null;

async function accessToken(config) {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60000) return cachedToken.token;

  const now = Math.floor(Date.now() / 1000);
  const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
    iss: config.clientEmail, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600,
  })}`;
  let signature;
  try {
    signature = createSign('RSA-SHA256').update(unsigned).sign(config.privateKey, 'base64url');
  } catch (e) {
    // Describe the shape of the value only; never echo any of the key itself.
    const raw = process.env.GA_PRIVATE_KEY || '';
    const k = config.privateKey;
    const shape = `saved value is ${raw.length} characters; BEGIN line ${/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(k) ? 'found' : 'missing'}; END line ${/-----END [A-Z ]*PRIVATE KEY-----/.test(k) ? 'found' : 'missing'}`;
    throw new Error(`GA_PRIVATE_KEY couldn’t be read (${shape}). Paste the private_key value from the service account’s JSON key file, starting with -----BEGIN PRIVATE KEY----- and ending with -----END PRIVATE KEY-----. A full key is about 1,700 characters.`);
  }

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }),
  });
  const json = await res.json();
  if (!res.ok || !json.access_token) throw new Error(json.error_description || 'Could not authenticate with Google');

  cachedToken = { token: json.access_token, expiresAt: Date.now() + (json.expires_in || 3600) * 1000 };
  return json.access_token;
}

async function batchRunReports(config, range, requests) {
  const token = await accessToken(config);
  const dateRanges = [{ startDate: range.start, endDate: range.end }];
  const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${config.propertyId}:batchRunReports`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ requests: requests.map(r => ({ ...r, dateRanges })) }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error((json.error && json.error.message) || `Google Analytics request failed (${res.status})`);
  return json.reports || [];
}

async function runRealtimeReport(config, request) {
  const token = await accessToken(config);
  const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${config.propertyId}:runRealtimeReport`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(request),
  });
  const json = await res.json();
  if (!res.ok) throw new Error((json.error && json.error.message) || `Google Analytics realtime request failed (${res.status})`);
  return json;
}

const num = v => Number(v == null ? 0 : v) || 0;

function toRows(report) {
  return ((report && report.rows) || []).map(r => ({
    label: (r.dimensionValues && r.dimensionValues[0] && r.dimensionValues[0].value) || '(not set)',
    value: num(r.metricValues && r.metricValues[0] && r.metricValues[0].value),
    secondary: num(r.metricValues && r.metricValues[1] && r.metricValues[1].value),
  }));
}

// Join the first dimension with an optional second one (source / intent) when it's set.
function toComboRows(report) {
  return ((report && report.rows) || []).map(r => {
    const dims = r.dimensionValues || [];
    const primary = (dims[0] && dims[0].value) || '(not set)';
    const second = dims[1] && dims[1].value;
    const detail = second && second !== '(not set)' && second !== '(other)' ? ` · ${second}` : '';
    return {
      label: `${primary}${detail}`,
      value: num(r.metricValues && r.metricValues[0] && r.metricValues[0].value),
      secondary: num(r.metricValues && r.metricValues[1] && r.metricValues[1].value),
    };
  });
}

const byMetricDesc = name => [{ metric: { metricName: name }, desc: true }];
const eventIs = name => ({ filter: { fieldName: 'eventName', stringFilter: { matchType: 'EXACT', value: name } } });
const eventIn = names => ({ filter: { fieldName: 'eventName', inListFilter: { values: names } } });

// customEvent:* dimensions only work once registered in GA4 Admin → Custom definitions,
// so these reports come back empty instead of failing the whole page.
async function customEventReport(config, range, request) {
  try {
    const [report] = await batchRunReports(config, range, [request]);
    return report;
  } catch (e) {
    return undefined;
  }
}

const FUNNEL_EVENTS = ['signup_gate', 'sign_up_start', 'login_complete', 'form_fill', 'newsletter_signup', 'save_recipe', 'cook_log'];

async function fetchDashboard(range) {
  const config = gaConfig();
  if (!config) throw new Error('Google Analytics is not configured');

  const [core, formsByPageReports, formNameReport, newsletterSourceReport, signupIntentReport, buttonReport, funnelReports, realtimeUsers, realtimeEvents] = await Promise.all([
    batchRunReports(config, range, [
      { metrics: [{ name: 'activeUsers' }, { name: 'newUsers' }, { name: 'sessions' }, { name: 'screenPageViews' }, { name: 'eventCount' }, { name: 'userEngagementDuration' }] },
      { dimensions: [{ name: 'date' }], metrics: [{ name: 'screenPageViews' }, { name: 'activeUsers' }], orderBys: [{ dimension: { dimensionName: 'date' } }], keepEmptyRows: true, limit: 400 },
      { dimensions: [{ name: 'pagePath' }], metrics: [{ name: 'screenPageViews' }, { name: 'activeUsers' }], orderBys: byMetricDesc('screenPageViews'), limit: 15 },
      { dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }], orderBys: byMetricDesc('eventCount'), limit: 25 },
      { dimensions: [{ name: 'sessionSource' }], metrics: [{ name: 'sessions' }, { name: 'activeUsers' }], orderBys: byMetricDesc('sessions'), limit: 10 },
    ]),
    batchRunReports(config, range, [
      { dimensions: [{ name: 'pagePath' }], metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }], dimensionFilter: eventIs('form_fill'), orderBys: byMetricDesc('eventCount'), limit: 15 },
    ]),
    // Prefer form_name + source; fall back to form_name alone if source isn't registered yet.
    customEventReport(config, range, {
      dimensions: [{ name: 'customEvent:form_name' }, { name: 'customEvent:source' }],
      metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }], dimensionFilter: eventIs('form_fill'), orderBys: byMetricDesc('eventCount'), limit: 25,
    }).then(combo => combo || customEventReport(config, range, {
      dimensions: [{ name: 'customEvent:form_name' }],
      metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }], dimensionFilter: eventIs('form_fill'), orderBys: byMetricDesc('eventCount'), limit: 25,
    })),
    customEventReport(config, range, {
      dimensions: [{ name: 'customEvent:source' }], metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }],
      dimensionFilter: eventIs('newsletter_signup'), orderBys: byMetricDesc('eventCount'), limit: 10,
    }),
    customEventReport(config, range, {
      dimensions: [{ name: 'customEvent:intent' }], metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }],
      dimensionFilter: eventIs('signup_gate'), orderBys: byMetricDesc('eventCount'), limit: 15,
    }),
    customEventReport(config, range, {
      dimensions: [{ name: 'customEvent:button_text' }], metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }],
      dimensionFilter: eventIs('button_click'), orderBys: byMetricDesc('eventCount'), limit: 15,
    }),
    batchRunReports(config, range, [
      { dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }], dimensionFilter: eventIn(FUNNEL_EVENTS), orderBys: byMetricDesc('eventCount'), limit: 20 },
    ]),
    runRealtimeReport(config, { metrics: [{ name: 'activeUsers' }] }).catch(() => ({})),
    runRealtimeReport(config, { dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }], orderBys: byMetricDesc('eventCount'), limit: 15 }).catch(() => ({})),
  ]);

  const [totalsReport, dailyReport, pagesReport, eventsReport, sourcesReport] = core;
  const t = (totalsReport && totalsReport.rows && totalsReport.rows[0] && totalsReport.rows[0].metricValues) || [];
  const val = i => num(t[i] && t[i].value);
  const activeUsers = val(0);

  return {
    totals: {
      activeUsers,
      newUsers: val(1),
      sessions: val(2),
      pageViews: val(3),
      eventCount: val(4),
      avgEngagementSeconds: activeUsers > 0 ? val(5) / activeUsers : 0,
    },
    daily: ((dailyReport && dailyReport.rows) || []).map(r => ({
      date: (r.dimensionValues && r.dimensionValues[0] && r.dimensionValues[0].value) || '',
      pageViews: num(r.metricValues && r.metricValues[0] && r.metricValues[0].value),
      activeUsers: num(r.metricValues && r.metricValues[1] && r.metricValues[1].value),
    })),
    topPages: toRows(pagesReport),
    events: toRows(eventsReport),
    sources: toRows(sourcesReport),
    buttons: toRows(buttonReport),
    forms: toComboRows(formNameReport),
    formsByPage: toRows(formsByPageReports[0]),
    newsletterSources: toRows(newsletterSourceReport),
    signupIntents: toRows(signupIntentReport),
    conversionFunnel: toRows(funnelReports[0]),
    realtime: {
      activeUsers: num(realtimeUsers.rows && realtimeUsers.rows[0] && realtimeUsers.rows[0].metricValues && realtimeUsers.rows[0].metricValues[0].value),
      events: toRows(realtimeEvents),
    },
  };
}

module.exports = { gaConfig, fetchDashboard };
