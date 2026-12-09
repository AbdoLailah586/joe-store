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
