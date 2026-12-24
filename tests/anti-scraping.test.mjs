import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as botShield from '../lib/botShield.js';
import middleware, { config as middlewareConfig } from '../middleware.js';
import * as access from '../lib/access.js';
import { passwordHash, passwordMatches } from '../lib/session.js';
import * as totp from '../lib/totp.js';

const require = createRequire(import.meta.url);
function compile(file, mocks = {}) {
  const filename = fileURLToPath(new URL('../' + file, import.meta.url));
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX }
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => mocks[id] || require(id), module, module.exports);
  return module.exports;
}

function mkEdgeReq(url, { method = 'GET', headers = {} } = {}) {
  return new Request(url, { method, headers });
}

test('botShield classifies AI crawlers, headless tools, and script clients as blocked while allowing search & social bots', () => {
  const blockedUas = [
    '',
    'curl/8.4.0',
    'python-requests/2.31.0',
    'Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)',
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ClaudeBot/1.0; +claudebot@anthropic.com',
    'CCBot/2.0 (https://commoncrawl.org/faq/)',
    'Mozilla/5.0 (compatible; PerplexityBot/1.0)',
    'Mozilla/5.0 (Linux; Android 5.0) AppleWebKit/537.36 Chrome/120.0.0.0 HeadlessChrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (compatible; Bytespider; spider-feedback@bytedance.com)',
    'Mozilla/5.0 (compatible; Amazonbot/0.1; +https://developer.amazon.com/support/amazonbot)',
    'Google-Extended',
    'Applebot-Extended',
    'Scrapy/2.11 (+https://scrapy.org)'
  ];
  for (const ua of blockedUas) {
    const res = botShield.classifyIncomingBot(ua);
    assert.equal(res.blocked, true, `Expected blocked for UA: ${ua}`);
  }

  const allowedBots = [
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'WhatsApp/2.24.6.79 A',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Applebot/0.7'
  ];
  for (const ua of allowedBots) {
    const res = botShield.classifyIncomingBot(ua);
    assert.equal(res.blocked, false, `Unexpected block for search/social UA: ${ua}`);
    assert.equal(res.allowedBot, true, `Expected allowedBot for: ${ua}`);
  }

  const realChrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  assert.equal(botShield.classifyIncomingBot(realChrome).blocked, false);
});

test('Edge middleware blocks AI crawlers & spoofed API scrapers with Amazon-style validateCaptcha/BOT_CHECK_DETECTED while allowing real browser proofs', async () => {
  const realUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

  // 1. GPTBot hitting storefront page -> 403 Robot Check HTML
  const gptRes = middleware(mkEdgeReq('https://www.joestore-eg.com/catalog', {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; GPTBot/1.0; +https://openai.com/gptbot)' }
  }));
  assert.equal(gptRes.status, 403);
  const gptHtml = await gptRes.text();
  assert.match(gptHtml, /validateCaptcha/);
  assert.match(gptHtml, /opfcaptcha/);
  assert.match(gptHtml, /noai, noimageai/);

  // 2. Python script spoofing Chrome UA calling /api/store directly without valid X-Joe-Proof -> 403 JSON BOT_CHECK_DETECTED
  const spoofedApi = middleware(mkEdgeReq('https://www.joestore-eg.com/api/store?method=getProducts&limit=300', {
    headers: { 'user-agent': realUa, host: 'www.joestore-eg.com', referer: 'https://www.joestore-eg.com/' }
  }));
  assert.equal(spoofedApi.status, 403);
  const spoofedJson = await spoofedApi.json();
  assert.equal(spoofedJson.code, 'BOT_CHECK_DETECTED');

  // 3. Direct browser navigation (`sec-fetch-mode: navigate`) to /api/store even with proof -> blocked
  const proof = botShield.computeClientProof(realUa, 'abc12345');
  const directNav = middleware(mkEdgeReq('https://www.joestore-eg.com/api/store?method=getProducts', {
    headers: {
      'user-agent': realUa,
      host: 'www.joestore-eg.com',
      'sec-fetch-mode': 'navigate',
      'sec-fetch-site': 'same-origin',
      'x-joe-proof': proof
    }
  }));
  assert.equal(directNav.status, 403);

  // 4. Legitimate browser SPA fetch to /api/store with valid X-Joe-Proof -> passes through (undefined)
  const legitApi = middleware(mkEdgeReq('https://www.joestore-eg.com/api/store?method=getProducts&limit=300', {
    headers: {
      'user-agent': realUa,
      host: 'www.joestore-eg.com',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'same-origin',
      'x-joe-proof': proof
    }
  }));
  assert.equal(legitApi, undefined);

  // 5. WhatsApp crawler on /product/xyz -> 307 redirect to /api/og-product
  const waRes = middleware(mkEdgeReq('https://www.joestore-eg.com/product/prod-test-1', {
    headers: { 'user-agent': 'WhatsApp/2.24.6.79 A' }
  }));
  assert.equal(waRes.status, 307);
  assert.match(waRes.headers.get('location'), /\/api\/og-product\?id=prod-test-1/);

  // 6. Anonymous curl hitting /meta-feed.csv -> 403; Meta Commerce crawler -> allowed
  const feedCurl = middleware(mkEdgeReq('https://www.joestore-eg.com/meta-feed.csv', {
    headers: { 'user-agent': 'curl/8.4.0' }
  }));
  assert.equal(feedCurl.status, 403);
  const feedMeta = middleware(mkEdgeReq('https://www.joestore-eg.com/meta-feed.csv', {
    headers: { 'user-agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)' }
  }));
  assert.equal(feedMeta, undefined);

  // 7. Cron & payment webhook safety: payment-callback excluded from matcher; robots.txt excluded
  assert.match(middlewareConfig.matcher[0], /api\/payment-callback/);
  assert.match(middlewareConfig.matcher[0], /robots/);

  // 8. Authenticated cron=watchdog-status & cron=jobs pass middleware even with CLI/Node UA; missing auth is blocked
  const watchdogAuth = middleware(mkEdgeReq('https://www.joestore-eg.com/api/store?cron=watchdog-status', {
    headers: { 'user-agent': 'curl/8.4.0', authorization: 'Bearer test-cron-secret' }
  }));
  assert.equal(watchdogAuth, undefined);
  const watchdogNoAuth = middleware(mkEdgeReq('https://www.joestore-eg.com/api/store?cron=watchdog-status', {
    headers: { 'user-agent': 'curl/8.4.0' }
  }));
  assert.equal(watchdogNoAuth.status, 403);
  const watchdogNoAuthBrowserUa = middleware(mkEdgeReq('https://www.joestore-eg.com/api/store?cron=watchdog-status', {
    headers: { 'user-agent': realUa, host: 'www.joestore-eg.com' }
  }));
  assert.equal(watchdogNoAuthBrowserUa.status, 403);
  const jobsAuth = middleware(mkEdgeReq('https://www.joestore-eg.com/api/store?cron=jobs', {
    method: 'POST',
    headers: { 'user-agent': 'node', authorization: 'Bearer test-cron-secret' }
  }));
  assert.equal(jobsAuth, undefined);
});

test('api/store blocks scraper User-Agents and rate-limits excessive catalog polling with 429 BOT_CHECK_DETECTED', async () => {
  let hits = 0;
  const address = compile('src/utils/deliveryAddress.ts');
  const monMock = { fetchWithTimeout: fetch, logStructured() {}, recordOperationalAlert: async () => {} };
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': { buildServerOrderWhatsAppMessage: () => '', dispatchWhatsAppViaCrm: async () => ({}), resolveCrmConfig: () => ({ configured: false }) },
    './monitoring.js': monMock,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });
  const { default: handler } = compile('api/store.ts', {
    '../server/store.js': { neonDb: {}, mapRowToOrder: r => r, logAudit: async () => {} },
    '../server/whatsappCrm.js': { buildServerOrderWhatsAppMessage: () => '', dispatchWhatsAppViaCrm: async () => ({}), resolveCrmConfig: () => ({ configured: false }) },
    '../server/paymentGateway.js': gw,
    '../server/monitoring.js': monMock,
    '../server/pricing.js': { sanitizeUploadedImage: x => x, calculateServerShippingFee: () => 0, validateAndComputeCouponDiscount: () => ({ discount: 0 }) },
    '../server/rateLimit.js': {
      extractClientIp: () => '203.0.113.55',
      checkRateLimit: async () => {
        hits++;
        return hits <= 1
          ? { allowed: true, remaining: 44, retryAfterSeconds: 0 }
          : { allowed: false, remaining: 0, retryAfterSeconds: 180 };
      },
      clearRateLimit: async () => {}
    },
    '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }) },
    '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
    '../lib/access.js': access,
    '../lib/botShield.js': botShield,
    '../src/utils/deliveryAddress.js': address,
    '../server/orderWrites.js': {},
    '../lib/totp.js': totp,
    '../lib/session.js': {
      database: () => { throw new Error('Unexpected DB'); },
      currentUser: async () => null,
      sameOrigin: () => true,
      applyCors() {},
      passwordMatches,
      passwordHash,
      pendingSecondFactor: async () => null,
      issueSession: async () => {},
      endSession: async () => {}
    }
  });

  const makeRes = () => {
    const headers = {};
    let statusCode = 200;
    let body = null;
    return {
      headers,
      get statusCode() { return statusCode; },
      get body() { return body; },
      setHeader(k, v) { headers[k.toLowerCase()] = v; },
      status(code) { statusCode = code; return this; },
      json(data) { body = data; return this; }
    };
  };

  // Bot UA blocked directly in api/store
  const botRes = makeRes();
  await handler({
    method: 'GET',
    url: '/api/store?method=getProducts&limit=50',
    headers: { 'user-agent': 'python-requests/2.31.0' }
  }, botRes, { store: { getProducts: async () => ({ total: 0, products: [] }) }, sql: async () => [] });
  assert.equal(botRes.statusCode, 403);
  assert.equal(botRes.body.code, 'BOT_CHECK_DETECTED');

  // First catalog call succeeds; second triggers 429 rate-limit shield
  const okRes = makeRes();
  await handler({
    method: 'GET',
    url: '/api/store?method=getProducts&limit=50',
    headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36' }
  }, okRes, { store: { getProducts: async () => ({ total: 1, products: [{ id: 'p1', price: 100 }] }) }, sql: async () => [] });
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.headers['x-robots-tag'], 'noai, noimageai');

  const throttledRes = makeRes();
  await handler({
    method: 'GET',
    url: '/api/store?method=getProducts&limit=50',
    headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36' }
  }, throttledRes, { store: { getProducts: async () => ({ total: 1, products: [{ id: 'p1', price: 100 }] }) }, sql: async () => [] });
  assert.equal(throttledRes.statusCode, 429);
  assert.equal(throttledRes.body.code, 'BOT_CHECK_DETECTED');
  assert.equal(throttledRes.headers['retry-after'], '180');
});

test('index.html, robots.txt, and vercel.json include anti-AI annotations while keeping normal human copy/image UX open', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /noai, noimageai/);
  assert.match(html, /name="GPTBot"/);
  assert.match(html, /name="ClaudeBot"/);
  assert.match(html, /name="tdm-reservation" content="1"/);
  assert.doesNotMatch(html, /oncontextmenu="return false"|user-select:\s*none/i);

  const robots = fs.readFileSync(new URL('../public/robots.txt', import.meta.url), 'utf8');
  assert.match(robots, /User-agent: GPTBot\s+Disallow: \//);
  assert.match(robots, /User-agent: ClaudeBot\s+Disallow: \//);
  assert.match(robots, /User-agent: CCBot\s+Disallow: \//);
  assert.match(robots, /User-agent: Googlebot\s+Allow: \//);

  const vercel = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const rootHeaders = vercel.headers.find(h => h.source === '/(.*)').headers;
  assert.equal(rootHeaders.find(h => h.key === 'X-Robots-Tag')?.value, 'noai, noimageai');
  assert.equal(rootHeaders.find(h => h.key === 'TDM-Reservation')?.value, '1');
});

test('api/health.js blocks bots and cross-origin POSTs, skips user SQL without cookie, and caches anonymous GETs', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://test:test@localhost:5432/joe_store';

  let currentUserCalls = 0;
  let dbQueryCount = 0;

  const botShieldMock = {
    BOT_SHIELD_HEADERS: {
      'X-Robots-Tag': 'noai, noimageai',
      'TDM-Reservation': '1'
    },
    classifyIncomingBot: (ua) => {
      if (/python-requests|curl/i.test(String(ua || ''))) {
        return { blocked: true, score: 100, reason: 'Automation user-agent' };
      }
      return { blocked: false, score: 0, reason: '' };
    },
    buildBotChallengeJson: (reason, status = 403) => ({
      status,
      body: { code: 'BOT_CHECK_DETECTED', reason }
    })
  };

  const { default: healthHandler } = compile('api/health.js', {
    '@neondatabase/serverless': {
      neon: () => async () => {
        dbQueryCount += 1;
        return [{ ok: 1 }];
      }
    },
    nodemailer: {
      default: { createTransport: () => ({ verify: async () => true }) }
    },
    '../lib/access.js': {
      isFullAdmin: (u) => u?.role === 'admin'
    },
    '../lib/botShield.js': botShieldMock,
    '../lib/session.js': {
      applyCors: () => {},
      sameOrigin: (req) => req?.headers?.origin !== 'https://evil.example',
      sessionToken: (req) => {
        const match = String(req?.headers?.cookie || '').match(/(?:^|;\s*)joe_session=([^;]+)/);
        return match ? match[1] : '';
      },
      currentUser: async () => {
        currentUserCalls += 1;
        return { id: 'u-1', email: 'user@example.com', role: 'customer' };
      }
    }
  });

  const makeRes = () => {
    const headers = {};
    let statusCode = 200;
    let body = null;
    let ended = false;
    return {
      headers,
      get statusCode() { return statusCode; },
      get body() { return body; },
      get ended() { return ended; },
      setHeader(k, v) { headers[k.toLowerCase()] = v; },
      status(code) { statusCode = code; return this; },
      json(data) { body = data; ended = true; return this; },
      send(data) { body = data; ended = true; return this; },
      end(data = null) { if (data !== null) body = data; ended = true; return this; }
    };
  };

  try {
    // 1. Blocked automation user-agent -> 403
    const botRes = makeRes();
    await healthHandler({
      method: 'POST',
      url: '/api/health',
      headers: { 'user-agent': 'python-requests/2.31.0', origin: 'https://www.joestore-eg.com' }
    }, botRes);
    assert.equal(botRes.statusCode, 403);
    assert.equal(botRes.body?.code, 'BOT_CHECK_DETECTED');
    assert.equal(dbQueryCount, 0);

    // 2. Cross-origin POST -> 403
    const xOriginRes = makeRes();
    await healthHandler({
      method: 'POST',
      url: '/api/health',
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
        origin: 'https://evil.example'
      }
    }, xOriginRes);
    assert.equal(xOriginRes.statusCode, 403);
    assert.equal(dbQueryCount, 0);

    // 3. Same-origin POST -> lightweight 204 without hitting DB
    const beaconRes = makeRes();
    await healthHandler({
      method: 'POST',
      url: '/api/health',
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
        origin: 'https://www.joestore-eg.com'
      }
    }, beaconRes);
    assert.equal(beaconRes.statusCode, 204);
    assert.equal(dbQueryCount, 0);

    // 4. Anonymous GET -> skips currentUser SQL lookup and sets public CDN cache header
    const anonGetRes = makeRes();
    await healthHandler({
      method: 'GET',
      url: '/api/health',
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36'
      }
    }, anonGetRes);
    assert.equal(anonGetRes.statusCode, 200);
    assert.equal(currentUserCalls, 0);
    assert.equal(anonGetRes.headers['cache-control'], 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');

    // 5. Authenticated GET (valid 64-hex joe_session cookie) -> checks currentUser without public CDN cache
    const token = 'a'.repeat(64);
    const authGetRes = makeRes();
    await healthHandler({
      method: 'GET',
      url: '/api/health',
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
        cookie: `joe_session=${token}`
      }
    }, authGetRes);
    assert.equal(authGetRes.statusCode, 200);
    assert.equal(currentUserCalls, 1);
    assert.notEqual(authGetRes.headers['cache-control'], 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
  } finally {
    if (prevDbUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = prevDbUrl;
    }
  }
});

test('startWebVitalsObserver never beacons /api/health and removes visibilitychange listener on cleanup', () => {
  const prevWindowDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevDocDesc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevPerfDesc = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  const prevPoDesc = Object.getOwnPropertyDescriptor(globalThis, 'PerformanceObserver');

  const beaconUrls = [];
  const gtagEvents = [];
  const docListeners = new Map();
  let removeCalls = 0;

  class FakePerformanceObserver {
    constructor(cb) {
      this.cb = cb;
    }
    observe({ type }) {
      if (type === 'largest-contentful-paint') {
        this.cb({ getEntries: () => [{ startTime: 850 }] });
      } else if (type === 'layout-shift') {
        this.cb({ getEntries: () => [{ hadRecentInput: false, value: 0.05 }] });
      }
    }
    disconnect() {}
  }

  try {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        location: { pathname: '/' },
        gtag: (cmd, name, params) => gtagEvents.push({ cmd, name, params })
      }
    });
    Object.defineProperty(globalThis, 'performance', {
      configurable: true,
      writable: true,
      value: {
        getEntriesByType: () => [{ responseStart: 120, requestStart: 20 }]
      }
    });
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      writable: true,
      value: {
        visibilityState: 'hidden',
        addEventListener(type, fn) {
          if (!docListeners.has(type)) docListeners.set(type, new Set());
          docListeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
          removeCalls += 1;
          docListeners.get(type)?.delete(fn);
        }
      }
    });
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: {
        sendBeacon(url) {
          beaconUrls.push(String(url));
          return true;
        }
      }
    });
    Object.defineProperty(globalThis, 'PerformanceObserver', {
      configurable: true,
      writable: true,
      value: FakePerformanceObserver
    });

    const { startWebVitalsObserver } = compile('src/utils/webVitals.ts', {});
    const stop = startWebVitalsObserver();
    assert.equal(docListeners.get('visibilitychange')?.size, 1);

    for (const fn of [...(docListeners.get('visibilitychange') || [])]) {
      fn();
    }
    assert.ok(!beaconUrls.some((u) => u.includes('/api/health')), `Unexpected beacon to /api/health: ${beaconUrls.join(', ')}`);
    assert.ok(gtagEvents.some((e) => e.name === 'TTFB'));
    assert.ok(gtagEvents.some((e) => e.name === 'LCP'));
    assert.ok(gtagEvents.some((e) => e.name === 'CLS'));

    stop();
    assert.equal(removeCalls, 1);
    assert.equal(docListeners.get('visibilitychange')?.size || 0, 0);
  } finally {
    for (const [key, desc] of [
      ['window', prevWindowDesc],
      ['document', prevDocDesc],
      ['navigator', prevNavDesc],
      ['performance', prevPerfDesc],
      ['PerformanceObserver', prevPoDesc]
    ]) {
      if (desc) {
        Object.defineProperty(globalThis, key, desc);
      } else {
        delete globalThis[key];
      }
    }
  }
});
