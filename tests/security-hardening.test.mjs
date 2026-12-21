import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHmac } from 'node:crypto';
import ts from 'typescript';
import { createRequire } from 'node:module';

import * as sec from '../lib/security.js';
import { isAllowedOrigin, applyCors, sameOrigin, passwordHash, passwordMatches } from '../lib/session.js';
import { extractClientIp, checkRateLimit } from '../lib/rateLimit.js';
import { generateTotpSecret, currentTotpCode, verifyTotpCode } from '../lib/totp.js';
import * as access from '../lib/access.js';
import * as botShield from '../lib/botShield.js';
import middleware from '../middleware.js';
import ogProductHandler from '../api/og-product.js';
import sendOtpHandler from '../api/send-otp.js';
import verifyOtpHandler from '../api/verify-otp.js';
import * as feeds from '../server/feeds.js';

const require = createRequire(import.meta.url);

function compile(file, mocks = {}) {
  const source = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true
    }
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => mocks[id] || require(id), module, module.exports);
  return module.exports;
}

function makeRes() {
  const headers = {};
  let statusCode = 200;
  let body = null;
  return {
    headers,
    get statusCode() { return statusCode; },
    get body() { return body; },
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    status(c) { statusCode = c; return this; },
    json(data) { body = data; return this; },
    send(data) { body = data; return this; },
    redirect(code, loc) { statusCode = code; headers['location'] = loc; return this; },
    end() { return this; }
  };
}

test('Host Header Injection & CORS reflection are blocked across session, feeds, og-product, and paymentGateway', async () => {
  // 1. Untrusted X-Forwarded-Host cannot poison CORS or sameOrigin
  const evilCorsRes = makeRes();
  applyCors(
    {
      headers: {
        origin: 'https://evil.attacker.com',
        host: 'www.joestore-eg.com',
        'x-forwarded-host': 'evil.attacker.com'
      }
    },
    evilCorsRes
  );
  assert.equal(evilCorsRes.headers['access-control-allow-origin'], undefined);
  assert.equal(
    isAllowedOrigin('https://evil.attacker.com', 'evil.attacker.com'),
    false
  );
  assert.equal(
    sameOrigin({
      headers: {
        origin: 'https://evil.attacker.com',
        host: 'www.joestore-eg.com',
        'x-forwarded-host': 'evil.attacker.com'
      }
    }),
    false
  );

  // 2. Allowed store hosts still work cleanly
  const okCorsRes = makeRes();
  applyCors(
    {
      headers: {
        origin: 'https://www.joestore-eg.com',
        host: 'www.joestore-eg.com'
      }
    },
    okCorsRes
  );
  assert.equal(okCorsRes.headers['access-control-allow-origin'], 'https://www.joestore-eg.com');

  // 3. resolveSafeOrigin ignores poisoned x-forwarded-host / x-forwarded-proto
  const poisonedOrigin = sec.resolveSafeOrigin({
    headers: {
      host: 'www.joestore-eg.com',
      'x-forwarded-host': 'evil.com"><script>alert(1)</script>',
      'x-forwarded-proto': 'javascript'
    }
  });
  assert.equal(poisonedOrigin, 'https://www.joestore-eg.com');

  // 4. Sitemap & Meta feed reject poisoned X-Forwarded-Host (preventing CDN cache poisoning)
  const sitemapRes = makeRes();
  await feeds.handleSitemap(
    { headers: { host: 'www.joestore-eg.com', 'x-forwarded-host': 'phishing.evil.com' } },
    sitemapRes,
    { products: [{ id: 'p-1', name_ar: 'شاحن', images: ['/product-images/a.jpg'] }] }
  );
  assert.doesNotMatch(sitemapRes.body, /phishing\.evil\.com/);
  assert.match(sitemapRes.body, /https:\/\/www\.joestore-eg\.com\/product\/p-1/);

  // 5. og-product neutralizes Host Header Injection & </script> JSON-LD breakout XSS
  const ogRes = makeRes();
  await ogProductHandler(
    {
      url: '/api/og-product?id=prod-onmust-zolo-30w-1006',
      query: { id: 'prod-onmust-zolo-30w-1006' },
      headers: {
        'user-agent': 'WhatsApp/2.24.6.79 A',
        host: 'www.joestore-eg.com',
        'x-forwarded-host': 'evil.com"><script>alert(1)</script>',
        'x-forwarded-proto': 'javascript'
      }
    },
    ogRes
  );
  assert.equal(ogRes.statusCode, 200);
  assert.doesNotMatch(ogRes.body, /evil\.com|javascript:/i);
  assert.match(ogRes.body, /https:\/\/www\.joestore-eg\.com\/product\/prod-onmust-zolo-30w-1006/);

  const breakout = sec.safeJsonForHtmlScript({ name: '</script><script>alert(1)</script>' });
  assert.doesNotMatch(breakout, /<\/script>/i);
  assert.match(breakout, /\\u003c\/script\\u003e/);
});

test('Edge middleware handles malformed percent-encoding without throwing 500', () => {
  const res = middleware(
    new Request('https://www.joestore-eg.com/product/%E0%A4%A', {
      headers: { 'user-agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)' }
    })
  );
  assert.equal(res.status, 403);
});

test('X-Forwarded-For leftmost IP spoofing cannot bypass rate limits and SQL rate limiter is atomic', async () => {
  // Attacker injects fake leftmost IP `1.1.1.1` before trusted proxy-appended `198.51.100.42`
  const spoofedReq = {
    headers: {
      'x-forwarded-for': '1.1.1.1, 198.51.100.42',
      'x-real-ip': '198.51.100.42'
    }
  };
  assert.equal(extractClientIp(spoofedReq), '198.51.100.42');

  // Even without x-real-ip, rightmost proxy-appended valid IP wins over attacker leftmost IP
  const noRealIpReq = {
    headers: {
      'x-forwarded-for': '9.9.9.9, not-an-ip, 203.0.113.77'
    }
  };
  assert.equal(extractClientIp(noRealIpReq), '203.0.113.77');

  // Atomic SQL upsert verification in lib/rateLimit.js
  const queries = [];
  const mockSql = async (strings) => {
    const q = strings.join('?');
    queries.push(q);
    if (/INSERT INTO security_rate_limits/i.test(q)) {
      return [{ hits: 6, blocked_until: new Date(Date.now() + 60000).toISOString() }];
    }
    return [];
  };
  const rl = await checkRateLimit(mockSql, { key: 'test-ip', maxHits: 5, windowSeconds: 60, blockSeconds: 300 });
  assert.equal(rl.allowed, false);
  assert.ok(queries.some(q => /INSERT INTO security_rate_limits[\s\S]*ON CONFLICT \(limit_key\) DO UPDATE/i.test(q)));
});

test('Prototype Pollution keys are stripped recursively from incoming payloads', () => {
  const maliciousJson = JSON.parse('{"method":"createOrder","__proto__":{"isAdmin":true},"nested":{"constructor":{"prototype":{"polluted":"yes"}},"safe":123}}');
  const cleaned = sec.stripUnsafeKeys(maliciousJson);
  assert.equal(Object.prototype.hasOwnProperty.call(cleaned, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(cleaned.nested, 'constructor'), false);
  assert.equal(({}).isAdmin, undefined);
  assert.equal(({}).polluted, undefined);
  assert.equal(cleaned.nested.safe, 123);
});

test('send-otp escapes HTML injection in emails and verify-otp enforces OTP format, IP rate limit, and strong passwords', async () => {
  let sentHtml = '';
  const mockSql = async (strings) => {
    const q = strings.join('?');
    if (/SELECT COUNT\(\*\)/i.test(q)) return [{ count: 0 }];
    if (/INSERT INTO security_rate_limits/i.test(q)) return [{ hits: 1, blocked_until: null }];
    return [];
  };

  const otpRes = makeRes();
  await sendOtpHandler(
    {
      method: 'POST',
      headers: { host: 'www.joestore-eg.com' },
      body: {
        email: 'victim@example.com',
        name: '<a href="https://evil.com">اضغط هنا</a><script>alert(1)</script>'
      }
    },
    otpRes,
    {
      sql: mockSql,
      sendMail: async ({ html }) => { sentHtml = html; }
    }
  );
  assert.equal(otpRes.statusCode, 200);
  assert.doesNotMatch(sentHtml, /<script>|<a href="https:\/\/evil\.com">/i);
  assert.match(sentHtml, /&lt;a href=&quot;https:\/\/evil\.com&quot;&gt;/);

  // Header injection in email is rejected
  const crlfRes = makeRes();
  await sendOtpHandler(
    {
      method: 'POST',
      headers: { host: 'www.joestore-eg.com' },
      body: { email: 'victim@example.com\r\nBcc: evil@attacker.com' }
    },
    crlfRes,
    { sql: mockSql }
  );
  assert.equal(crlfRes.statusCode, 400);

  // verify-otp rejects non-6-digit OTP and weak passwords
  const badCodeRes = makeRes();
  await verifyOtpHandler(
    {
      method: 'POST',
      headers: { host: 'www.joestore-eg.com' },
      body: { email: 'victim@example.com', code: '123' }
    },
    badCodeRes,
    { sql: mockSql }
  );
  assert.equal(badCodeRes.statusCode, 400);

  const weakPwRes = makeRes();
  await verifyOtpHandler(
    {
      method: 'POST',
      headers: { host: 'www.joestore-eg.com' },
      body: { email: 'victim@example.com', code: '123456', password: '123' }
    },
    weakPwRes,
    { sql: mockSql }
  );
  assert.equal(weakPwRes.statusCode, 400);
});

test('api/store protects CRON_SECRET via timing-safe check, prevents coupon race condition, and hardens updateUserProfile', async () => {
  const address = compile('src/utils/deliveryAddress.ts');
  const governorates = compile('src/data/governorates.ts');
  const pricing = compile('server/pricing.ts', {
    '../src/data/governorates.js': governorates,
    '../src/utils/deliveryAddress.js': address
  });
  const mon = { fetchWithTimeout: fetch, logStructured() {}, recordOperationalAlert: async () => {} };
  const whatsappCrm = compile('server/whatsappCrm.ts', { '../src/utils/deliveryAddress.js': address, './monitoring.js': mon });
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': whatsappCrm,
    './monitoring.js': mon,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });
  const { default: handler, execute } = compile('api/store.ts', {
    '../server/store.js': {
      neonDb: {
        updateUserProfile: async (_id, data) => ({ success: true, user: { id: 'u1', email: 'u@example.com', ...data } })
      },
      mapRowToOrder: r => r,
      logAudit: async () => {}
    },
    '../server/whatsappCrm.js': whatsappCrm,
    '../server/paymentGateway.js': gw,
    '../server/monitoring.js': mon,
    '../server/pricing.js': pricing,
    '../server/rateLimit.js': { extractClientIp: () => '1.2.3.4', checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }), clearRateLimit: async () => {} },
    '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }), processPendingBackgroundJobs: async () => ({ processed: 0, succeeded: 0, failed: 0 }) },
    '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
    '../lib/access.js': access,
    '../lib/botShield.js': botShield,
    '../src/utils/deliveryAddress.js': address,
    '../server/orderWrites.js': { saveOrder: async () => true, cancelOrder: async () => true },
    '../lib/totp.js': { generateTotpSecret, totpAuthUrl: () => '', verifyTotpCode },
    '../lib/session.js': {
      database: () => ({}),
      currentUser: async () => null,
      sameOrigin: () => true,
      applyCors() {},
      passwordMatches,
      passwordHash,
      pendingSecondFactor: async () => null,
      issueSession: async () => {},
      endSession: async () => {},
      endAllSessions: async () => {}
    }
  });

  // 1. CRON_SECRET rejects invalid token even with same length
  const prevCron = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'super_secret_cron_token_123456';
  try {
    const cronRes = makeRes();
    await handler(
      {
        method: 'GET',
        url: '/api/store?cron=jobs',
        headers: { authorization: 'Bearer super_secret_cron_token_000000' }
      },
      cronRes,
      { sql: async () => [], store: { getStoreSettings: async () => ({}) } }
    );
    assert.equal(cronRes.statusCode, 401);
  } finally {
    if (prevCron === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevCron;
  }

  // 2. Concurrent coupon race condition is blocked by atomic coupon_redemptions claim
  let claimed = false;
  const raceSql = Object.assign(
    async () => [],
    {
      query: async (qText) => {
        if (/INSERT INTO coupon_redemptions/i.test(qText)) {
          if (claimed) return [{ already_claimed: true, newly_claimed: false }];
          claimed = true;
          return [{ already_claimed: false, newly_claimed: true }];
        }
        return [];
      }
    }
  );
  const couponSettings = {
    free_shipping_threshold: 2500,
    shipping_fee_default: 35,
    deposit_settings: { allow_cod: true },
    coupons: [{ id: 'c1', code: 'SAVE100', discount_type: 'fixed', discount_value: 100, is_active: true, used_by: [] }]
  };
  const orderBody = {
    customer_name: 'عميل',
    customer_phone: '01012345678',
    governorate: 'القاهرة',
    city: 'القاهرة',
    address_details: 'القاهرة - مدينة نصر',
    payment_method: 'cod',
    coupon_code: 'SAVE100',
    subtotal: 3000,
    shipping_fee: 0,
    discount: 100,
    total: 2900,
    items: [{ product: { id: 'p1', price: 3000 }, quantity: 1 }]
  };
  const firstCouponOrder = await execute(
    { headers: { host: 'www.joestore-eg.com' } },
    makeRes(),
    { method: 'createOrder', args: [{ ...orderBody, idempotency_key: 'race-key-1' }] },
    { user: { id: 'u-race', email: 'race@example.com', role: 'customer' }, sql: raceSql, store: { getStoreSettings: async () => couponSettings } }
  );
  assert.equal(firstCouponOrder.success, true);

  await assert.rejects(
    execute(
      { headers: { host: 'www.joestore-eg.com' } },
      makeRes(),
      { method: 'createOrder', args: [{ ...orderBody, idempotency_key: 'race-key-2' }] },
      { user: { id: 'u-race', email: 'race@example.com', role: 'customer' }, sql: raceSql, store: { getStoreSettings: async () => couponSettings } }
    ),
    err => err.status === 400
  );

  // 3. updateUserProfile rejects SVG/javascript avatar XSS
  await assert.rejects(
    execute(
      { headers: {} },
      makeRes(),
      { method: 'updateUserProfile', args: ['u1', { avatar: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIj48L3N2Zz4=' }] },
      { user: { id: 'u1', email: 'u@example.com', role: 'customer', admin_permissions: [] }, sql: async () => [] }
    ),
    err => err.status === 400
  );
});

test('paymentGateway reverts BOTH payment_status and order status on underpayment mismatch', async () => {
  const address = compile('src/utils/deliveryAddress.ts');
  const mon = { fetchWithTimeout: fetch, logStructured() {}, recordOperationalAlert: async () => {} };
  const whatsappCrm = compile('server/whatsappCrm.ts', { '../src/utils/deliveryAddress.js': address, './monitoring.js': mon });
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': whatsappCrm,
    './monitoring.js': mon,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });

  const executedQueries = [];
  const sql = Object.assign(
    async (strings) => {
      const q = strings.join('?');
      executedQueries.push(q);
      if (/UPDATE orders[\s\S]*RETURNING \*/i.test(q)) {
        return [{ id: 'ord-1', order_number: 'JOE-900', total: 2000, payment_status: 'paid', status: 'confirmed' }];
      }
      return [];
    },
    { query: async () => [] }
  );

  const dataObj = {
    merchantOrderId: 'JOE-900',
    transactionId: 'TXN-1',
    status: 'SUCCESS',
    amount: 10,
    currency: 'EGP',
    signatureKeys: ['amount', 'currency', 'merchantOrderId', 'status', 'transactionId']
  };
  const parts = dataObj.signatureKeys.slice().sort().map(k => `${k}=${dataObj[k]}`).join('&');
  const sig = createHmac('sha256', 'secret-key').update(parts).digest('hex');

  const res = await gw.processPaymentGatewayCallback({
    method: 'POST',
    sql,
    settings: { payment_gateway_provider: 'kashier', payment_gateway_api_key: 'secret-key' },
    query: {},
    body: { data: dataObj },
    headers: { 'x-kashier-signature': sig }
  });
  assert.equal(res.paid, false);
  assert.ok(executedQueries.some(q => /SET payment_status = 'unpaid'[\s\S]*status = CASE WHEN status = 'confirmed' THEN 'pending'/i.test(q)));
  assert.ok(executedQueries.some(q => /UPDATE payment_transactions[\s\S]*SET status = 'failed'/i.test(q)));
});

test('Client image normalization, CSV export formula guard, and invoice printer neutralize XSS/injection vectors', () => {
  const imageUrl = compile('src/utils/imageUrl.ts');
  assert.equal(imageUrl.normalizeProductImage('javascript:alert(1)'), '/product-placeholder.svg');
  assert.equal(imageUrl.normalizeProductImage('data:image/svg+xml;base64,PHN2Zz4='), '/product-placeholder.svg');
  assert.equal(imageUrl.normalizeProductImage('//evil.com/x.png'), '/product-placeholder.svg');
  assert.equal(imageUrl.normalizeProductImage('https://cdn.example.com/phone.webp'), 'https://cdn.example.com/phone.webp');

  // CSV Formula injection with tab / CR / leading spaces
  assert.equal(sec.escapeCsvCell('\t=CMD|"/C calc"!A0'), `"'=CMD|""/C calc""!A0"`);
  assert.equal(sec.escapeCsvCell('  +1+1'), `"'+1+1"`);
  assert.equal(sec.escapeCsvCell('\r@SUM(1+1)'), `"'@SUM(1+1)"`);
  assert.equal(sec.escapeCsvCell('\uFEFF=HYPERLINK("http://evil")'), `"'=HYPERLINK(""http://evil"")"`);
  assert.equal(extractClientIp({ headers: { 'x-forwarded-for': '41.42.43.44, 10.0.0.1' } }), '41.42.43.44');

  // Invoice HTML rejects javascript: logoSrc and omits inline onerror
  const address = compile('src/utils/deliveryAddress.ts');
  const invGen = compile('src/utils/invoiceGenerator.ts', { './deliveryAddress': address });
  const html = invGen.buildOrderPrintDocumentHtml(
    {
      id: 'ord-xss',
      order_number: 'JOE-111',
      customer_name: '<script>alert(1)</script>',
      customer_phone: '01012345678',
      governorate: 'القاهرة',
      payment_method: 'cod',
      payment_status: 'unpaid',
      subtotal: 100,
      discount: 0,
      shipping_fee: 30,
      total: 130,
      items: [{ product: { name_ar: '<img src=x onerror=alert(1)>', price: 100 }, quantity: 1 }]
    },
    {},
    { logoSrc: 'javascript:alert(1)' }
  );
  assert.doesNotMatch(html, /javascript:alert|<img[^>]*onerror=/i);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);

  // TOTP constant-time verification works accurately
  const secret = generateTotpSecret();
  const code = currentTotpCode(secret);
  assert.equal(verifyTotpCode(secret, code), true);
  assert.equal(verifyTotpCode(secret, '000000' === code ? '000001' : '000000'), false);
});
