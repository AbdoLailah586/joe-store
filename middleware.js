import {
  BOT_SHIELD_HEADERS,
  buildBotChallengeHtml,
  buildBotChallengeJson,
  classifyIncomingBot,
  isAllowedCatalogFeedCrawler,
  verifyClientProof
} from './lib/botShield.js';
import { isAllowedStoreHost } from './lib/security.js';

export const config = {
  matcher: [
    '/((?!assets/|logos/|pwa/|product-images/|screen-finder-images/|cover-images/|sw\\.js$|manifest\\.webmanifest$|offline\\.html$|robots\\.txt$|favicon\\.ico$|logo.*|apple-touch-icon.*|google[a-z0-9]+\\.html$|api/payment-callback|api/whatsapp-ai|api/health).*)'
  ]
};

function edgeChallengeResponse({ isApi, reason, url }) {
  if (isApi) {
    const payload = buildBotChallengeJson(reason, 403);
    return new Response(JSON.stringify(payload.body), {
      status: payload.status,
      headers: payload.headers
    });
  }
  return new Response(buildBotChallengeHtml(reason, url), {
    status: 403,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, private',
      ...BOT_SHIELD_HEADERS,
      'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet, noai, noimageai'
    }
  });
}

function sameHostIfPresent(headerVal, host) {
  if (!headerVal || !host) return true;
  try {
    return new URL(headerVal).host === host;
  } catch {
    return false;
  }
}

export default function middleware(request) {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = String(request.method || 'GET').toUpperCase();
  const ua = request.headers.get('user-agent') || '';
  const accept = (request.headers.get('accept') || '').toLowerCase();
  const isApi = pathname.startsWith('/api/');

  // Allow CORS preflight cleanly
  if (method === 'OPTIONS') return;

  // Preserve authenticated cron jobs, watchdog status probe & physical thermal print stations
  const cronParam = url.searchParams.get('cron');
  if (
    pathname === '/api/store' &&
    (method === 'GET' || method === 'POST') &&
    (cronParam === 'jobs' || cronParam === 'watchdog-status') &&
    request.headers.get('authorization')
  ) {
    return;
  }
  if (
    pathname === '/api/store' &&
    method === 'POST' &&
    (
      /^[A-Za-z0-9_.:-]{16,256}$/.test((request.headers.get('x-print-token') || '').trim()) ||
      /^[A-Za-z0-9_.:-]{16,256}$/.test((request.headers.get('x-sahl-agent-token') || '').trim())
    )
  ) {
    return;
  }

  const bot = classifyIncomingBot(ua);

  // Guard full-catalog Meta/Google ad feeds against bulk scraping & AI crawlers
  const isFeedRoute =
    pathname === '/meta-feed.csv' ||
    pathname === '/meta-feed.xml' ||
    pathname === '/api/meta-feed' ||
    (pathname === '/api/og-product' && url.searchParams.get('kind') === 'feed');
  if (isFeedRoute) {
    if (isAllowedCatalogFeedCrawler(ua)) return;
    const cookies = request.headers.get('cookie') || '';
    const hasSession = /(?:^|;\s*)joe_session=[a-f0-9]{64}/i.test(cookies);
    if (!bot.blocked && hasSession) return;
    return edgeChallengeResponse({ isApi: false, reason: 'catalog_feed_restricted', url: pathname });
  }

  // Block all AI crawlers, headless tools, CLI HTTP clients & missing User-Agent scrapers
  if (bot.blocked) {
    return edgeChallengeResponse({
      isApi: isApi || accept.includes('application/json'),
      reason: bot.reason || 'bot_blocked',
      url: pathname
    });
  }

  // Strictly attest same-origin SPA traffic for `/api/store` (blocks Python/curl even with spoofed Chrome UA)
  if (pathname === '/api/store') {
    const secFetchMode = (request.headers.get('sec-fetch-mode') || '').toLowerCase();
    const secFetchSite = (request.headers.get('sec-fetch-site') || '').toLowerCase();
    const xfHost = (request.headers.get('x-forwarded-host') || '').split(',')[0].trim().toLowerCase();
    const directHost = (request.headers.get('host') || '').split(',')[0].trim().toLowerCase();
    const host = isAllowedStoreHost(xfHost) ? xfHost : directHost;
    const origin = request.headers.get('origin') || '';
    const referer = request.headers.get('referer') || '';

    if (secFetchMode === 'navigate') {
      return edgeChallengeResponse({ isApi: true, reason: 'direct_api_navigation_blocked', url: pathname });
    }
    if (secFetchSite === 'cross-site') {
      return edgeChallengeResponse({ isApi: true, reason: 'cross_site_api_blocked', url: pathname });
    }
    if (!sameHostIfPresent(origin, host) || !sameHostIfPresent(referer, host)) {
      return edgeChallengeResponse({ isApi: true, reason: 'origin_mismatch_blocked', url: pathname });
    }
    const proof = request.headers.get('x-joe-proof') || '';
    if (!verifyClientProof(proof, ua)) {
      return edgeChallengeResponse({ isApi: true, reason: 'missing_client_attestation', url: pathname });
    }
  }

  // Preserve SEO / social crawler pre-rendering for product links (Search/Social allowlist only)
  if (bot.allowedBot && (pathname.startsWith('/product/') || pathname.startsWith('/p/'))) {
    const parts = pathname.split('/').filter(Boolean);
    const productId = parts[1];
    if (productId) {
      let decodedProductId = productId;
      try {
        decodedProductId = decodeURIComponent(productId);
      } catch {
        return edgeChallengeResponse({ isApi: false, reason: 'invalid_product_path', url: pathname });
      }
      url.pathname = '/api/og-product';
      url.searchParams.set('id', decodedProductId);
      return Response.redirect(url, 307);
    }
  }
}
