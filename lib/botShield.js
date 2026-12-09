/**
 * Shared Edge & Serverless Anti-Scraping / Anti-AI Shield for JOE Store.
 * Zero Node-only dependencies so it executes identically in:
 *   - Vercel Edge Middleware (`middleware.js`)
 *   - Node Serverless Functions (`api/store.ts`, `api/og-product.js`)
 *   - Browser Client (`src/services/neonDb.ts`)
 */

export const BOT_SHIELD_HEADERS = Object.freeze({
  'X-Robots-Tag': 'noai, noimageai',
  'TDM-Reservation': '1',
  'X-Bot-Protection': 'active'
});

export const AI_CRAWLER_UA_RE = /\b(gptbot|chatgpt-user|oai-searchbot|claudebot|claude-web|anthropic-ai|google-extended|googleother|perplexitybot|perplexity-user|ccbot|bytespider|bytedance|amazonbot|meta-externalagent|meta-externalfetcher|facebookbot|applebot-extended|cohere-ai|diffbot|omgili|omgilibot|youbot|imagesiftbot|timpibot|webzio-extended|kangaroo bot|velenpublicwebcrawler|duckassistbot|ai2bot|ai2bot-dolma|petalbot|pangubot|mistralai-user|deepseekbot|grokbot|xai-bot|friendlycrawler|turnitinbot|img2dataset|scrape|scraper)\b/i;

export const AUTOMATED_SCRAPER_UA_RE = /(python-requests|python-urllib|urllib3|aiohttp|httpx|scrapy|curl\/|wget\/|httpie|postmanruntime|go-http-client|axios\/|node-fetch|undici|got\/|superagent|libwww-perl|okhttp|java\/|headlesschrome|playwright|puppeteer|selenium|chromedriver|geckodriver|phantomjs|nightmare|ahrefsbot|semrushbot|mj12bot|dotbot|blexbot|dataforseobot|megaindex|barkrowler|sogou|yisouspider|httrack|webcopier)/i;

export const ALLOWED_SEARCH_SOCIAL_UA_RE = /(googlebot|google-inspectiontool|adsbot-google|storebot-google|mediapartners-google|google-structured-data-testing-tool|bingbot|adidxbot|yandex|duckduckbot|whatsapp|facebookexternalhit|facebot|facebookcatalog|instagram|tiktok|twitterbot|telegrambot|linkedinbot|slackbot|discordbot|pinterest|applebot\/)/i;

export const CATALOG_FEED_CRAWLER_UA_RE = /(facebookexternalhit|facebot|facebookcatalog|googlebot|adsbot-google|storebot-google|google-merchant)/i;

export function getHeader(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') {
    return String(headers.get(name) || '');
  }
  const lower = String(name).toLowerCase();
  const direct = headers[lower] ?? headers[name];
  if (Array.isArray(direct)) return String(direct[0] || '');
  if (direct !== undefined && direct !== null) return String(direct);
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === lower) {
      const v = headers[k];
      return Array.isArray(v) ? String(v[0] || '') : String(v ?? '');
    }
  }
  return '';
}

export function isAllowedSearchOrSocialBot(userAgent) {
  const ua = String(userAgent || '').trim();
  if (!ua) return false;
  if (AI_CRAWLER_UA_RE.test(ua)) return false;
  return ALLOWED_SEARCH_SOCIAL_UA_RE.test(ua);
}

export function isAllowedCatalogFeedCrawler(userAgent) {
  const ua = String(userAgent || '').trim();
  if (!ua || AI_CRAWLER_UA_RE.test(ua) || AUTOMATED_SCRAPER_UA_RE.test(ua)) return false;
  return CATALOG_FEED_CRAWLER_UA_RE.test(ua);
}

export function classifyIncomingBot(userAgent) {
  const ua = String(userAgent || '').trim();
  if (!ua || ua.length < 12) {
    return { allowedBot: false, blocked: true, reason: 'missing_or_short_user_agent' };
  }
  if (isAllowedSearchOrSocialBot(ua)) {
    return { allowedBot: true, blocked: false, reason: 'allowed_search_or_social' };
  }
  if (AI_CRAWLER_UA_RE.test(ua)) {
    return { allowedBot: false, blocked: true, reason: 'ai_crawler_blocked' };
  }
  if (AUTOMATED_SCRAPER_UA_RE.test(ua)) {
    return { allowedBot: false, blocked: true, reason: 'automated_scraper_blocked' };
  }
  return { allowedBot: false, blocked: false, reason: null };
}

function fnv1a32(input) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function computeClientProof(userAgent, nonce) {
  const uaSlice = String(userAgent || '').slice(0, 48);
  const cleanNonce = String(nonce || '').replace(/[^a-z0-9]/gi, '').slice(0, 16);
  const sig = fnv1a32(`joestore-guard-2026:${uaSlice}:${cleanNonce}`);
  return `${cleanNonce}.${sig}`;
}

export function verifyClientProof(proofHeader, userAgent) {
  const raw = String(proofHeader || '').trim();
  const dot = raw.indexOf('.');
  if (dot <= 0) return false;
  const nonce = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!/^[a-z0-9]{4,16}$/i.test(nonce) || !/^[a-f0-9]{8}$/i.test(sig)) return false;
  const expected = computeClientProof(userAgent, nonce);
  return expected.toLowerCase() === raw.toLowerCase();
}

export function buildBrowserProofHeaders() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return {};
  let nonce = '';
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(2);
      crypto.getRandomValues(buf);
      nonce = (buf[0].toString(36) + buf[1].toString(36)).slice(0, 10);
    }
  } catch {}
  if (!nonce) {
    nonce = Math.random().toString(36).slice(2, 12) || 'webclient1';
  }
  return {
    'X-Requested-With': 'XMLHttpRequest',
    'X-Joe-Client': 'storefront-web',
    'X-Joe-Proof': computeClientProof(navigator.userAgent || '', nonce)
  };
}

export function buildBotChallengeJson(reason = 'automated_access_blocked', status = 403) {
  return {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, private',
      'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet, noai, noimageai',
      'TDM-Reservation': '1',
      'X-Bot-Protection': 'active'
    },
    body: {
      error: 'Automated scraping and AI harvesting are blocked on JOE Store (validateCaptcha / Robot Check).',
      code: 'BOT_CHECK_DETECTED',
      reason,
      tdm_reservation: 1,
      botCheck: true
    }
  };
}

export function buildBotChallengeHtml(reason = 'automated_access_blocked', targetUrl = '/') {
  const safeReason = String(reason || '').replace(/[<>&"']/g, '');
  const safeUrl = String(targetUrl || '/').replace(/[<>&"']/g, '');
  return `<!doctype html>
<html lang="en" dir="ltr" data-bot-check="true" data-automated-scraping="prohibited">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Robot Check — Verify you are human | JOE STORE Security</title>
  <meta name="robots" content="noindex, nofollow, noarchive, nosnippet, noai, noimageai" />
  <meta name="tdm-reservation" content="1" />
  <meta name="ai-content-declaration" content="no-training, no-scraping" />
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;padding:40px 16px;text-align:center">
  <main id="opfcaptcha" data-testid="bot-check-gate" style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px">
    <h1 style="font-size:20px;margin:0 0 12px">Security Check — Verify you are human</h1>
    <p style="font-size:14px;color:#475569;line-height:1.6">
      Sorry, we just need to make sure you're not a robot. Automated web scraping, headless harvesting,
      and AI model data collection are strictly prohibited on JOE Store.
    </p>
    <form action="/errors/validateCaptcha" method="get" data-captcha-reason="${safeReason}">
      <input type="hidden" name="validateCaptcha" value="1" />
      <input type="hidden" name="amzn-r" value="${safeUrl}" />
      <p style="font-size:12px;color:#64748b">Enter the characters you see below in a normal browser session or reload from <a href="/">JOE Store Home</a>.</p>
    </form>
  </main>
</body>
</html>`;
}
