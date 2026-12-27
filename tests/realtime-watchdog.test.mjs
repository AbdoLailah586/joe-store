import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { createRequire } from 'node:module';
import * as botShield from '../lib/botShield.js';
import * as access from '../lib/access.js';
import * as totp from '../lib/totp.js';
import { passwordHash, passwordMatches } from '../lib/session.js';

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
  new Function('require', 'module', 'exports', code)((id) => mocks[id] || require(id), module, module.exports);
  return module.exports;
}

const address = compile('src/utils/deliveryAddress.ts');

test('whatsappCrm normalizes bare Railway hostname and resolves WHATSAPP_CRM_TO / ADMIN_WHATSAPP_TO recipients', () => {
  const prevCrmUrl = process.env.WHATSAPP_CRM_URL;
  const prevCrmTo = process.env.WHATSAPP_CRM_TO;
  const prevAdminAlert = process.env.ADMIN_ALERT_WHATSAPP;
  const prevAdminTo = process.env.ADMIN_WHATSAPP_TO;
  try {
    delete process.env.ADMIN_ALERT_WHATSAPP;
    delete process.env.ADMIN_WHATSAPP_TO;
    process.env.WHATSAPP_CRM_URL = 'whatsapp-pro-crm-production-613b.up.railway.app/';
    process.env.WHATSAPP_CRM_TO = '01554826209';

    const crm = compile('server/whatsappCrm.ts', {
      '../src/utils/deliveryAddress.js': address,
      './monitoring.js': { fetchWithTimeout: fetch, logStructured() {}, recordOperationalAlert: async () => {} }
    });
    assert.equal(crm.normalizeCrmBaseUrl('whatsapp-pro-crm-production-613b.up.railway.app/'), 'https://whatsapp-pro-crm-production-613b.up.railway.app');
    assert.equal(crm.normalizeCrmBaseUrl('http://127.0.0.1:5000/'), 'http://127.0.0.1:5000');

    const cfg = crm.resolveCrmConfig({});
    assert.equal(cfg.baseUrl, 'https://whatsapp-pro-crm-production-613b.up.railway.app');
    assert.deepEqual(cfg.adminAlertRecipients, ['201554826209']);

    delete process.env.WHATSAPP_CRM_TO;
    process.env.ADMIN_WHATSAPP_TO = '201001234567';
    assert.deepEqual(crm.resolveAdminAlertRecipients({}), ['201001234567']);
  } finally {
    if (prevCrmUrl === undefined) delete process.env.WHATSAPP_CRM_URL; else process.env.WHATSAPP_CRM_URL = prevCrmUrl;
    if (prevCrmTo === undefined) delete process.env.WHATSAPP_CRM_TO; else process.env.WHATSAPP_CRM_TO = prevCrmTo;
    if (prevAdminAlert === undefined) delete process.env.ADMIN_ALERT_WHATSAPP; else process.env.ADMIN_ALERT_WHATSAPP = prevAdminAlert;
    if (prevAdminTo === undefined) delete process.env.ADMIN_WHATSAPP_TO; else process.env.ADMIN_WHATSAPP_TO = prevAdminTo;
  }
});

test('monitoring deduplicates repeated alerts in memory and DB and dispatches critical workflow once', async () => {
  const inserted = [];
  const sentWa = [];
  const dispatched = [];
  const prevFetch = globalThis.fetch;
  const prevGhToken = process.env.GITHUB_WATCHDOG_TOKEN;

  globalThis.fetch = async (url, init) => {
    dispatched.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
    return new Response(null, { status: 204 });
  };
  process.env.GITHUB_WATCHDOG_TOKEN = 'test-gh-token';

  try {
    const mon = compile('server/monitoring.ts', {
      './whatsappCrm.js': {
        resolveCrmConfig: () => ({ configured: true, adminAlertRecipients: ['201554826209'] }),
        dispatchWhatsAppViaCrm: async (_sql, params) => { sentWa.push(params); return { success: true }; }
      }
    });
    mon.clearAlertCooldownCache();

    let dbHasRecent = false;
    const sql = Object.assign(
      async (strings, ...vals) => {
        const q = strings.join('?');
        if (/SELECT id FROM system_alerts/i.test(q)) return dbHasRecent ? [{ id: 'alt-existing' }] : [];
        if (/INSERT INTO system_alerts/i.test(q)) { inserted.push(vals); return []; }
        return [];
      },
      { query: async () => [] }
    );

    // First critical alert inserts, sends WhatsApp, dispatches workflow
    await mon.recordOperationalAlert(sql, {
      severity: 'critical',
      source: 'sahl.orderSyncFailed',
      message: 'Sahl crashed',
      dedupeKey: 'sahl-fail:j1:sale:crit',
      dedupeWindowSeconds: 600,
      notifyAdmin: true
    });
    // Immediate duplicate blocked by L1 cooldown
    await mon.recordOperationalAlert(sql, {
      severity: 'critical',
      source: 'sahl.orderSyncFailed',
      message: 'Sahl crashed again',
      dedupeKey: 'sahl-fail:j1:sale:crit',
      dedupeWindowSeconds: 600,
      notifyAdmin: true
    });
    assert.equal(inserted.length, 1);
    assert.equal(sentWa.length, 1);
    assert.equal(dispatched.length, 1);
    assert.match(dispatched[0].url, /watchdog-dispatch\.yml\/dispatches/);

    // Clear L1 cache -> DB dedupe still prevents duplicate insert & WhatsApp
    mon.clearAlertCooldownCache();
    dbHasRecent = true;
    await mon.recordOperationalAlert(sql, {
      severity: 'critical',
      source: 'sahl.orderSyncFailed',
      message: 'Sahl crashed cross-instance',
      dedupeKey: 'sahl-fail:j1:sale:crit',
      dedupeWindowSeconds: 600,
      notifyAdmin: true
    });
    assert.equal(inserted.length, 1);
    assert.equal(sentWa.length, 1);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevGhToken === undefined) delete process.env.GITHUB_WATCHDOG_TOKEN; else process.env.GITHUB_WATCHDOG_TOKEN = prevGhToken;
  }
});

test('api/store handles reportClientIncident, Sahl failure alerts, invalid agent tokens, CSRF, and 500 alerts', async () => {
  const alerts = [];
  let rateAllowed = true;
  const mon = {
    fetchWithTimeout: fetch,
    logStructured() {},
    recordOperationalAlert: async (_sql, p) => { alerts.push(p); }
  };
  const sahlCfg = { agent_token: 'valid-sahl-token-1234567890', branches: [] };
  const governorates = compile('src/data/governorates.ts');
  const pricing = compile('server/pricing.ts', {
    '../src/data/governorates.js': governorates,
    '../src/utils/deliveryAddress.js': address
  });
  const whatsappCrm = compile('server/whatsappCrm.ts', {
    '../src/utils/deliveryAddress.js': address,
    './monitoring.js': mon
  });
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': whatsappCrm,
    './monitoring.js': mon,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });
  const storeMod = compile('api/store.ts', {
    '../server/store.js': {
      neonDb: { getStoreSettings: async () => ({ sahl_sync_settings: sahlCfg }) },
      mapRowToOrder: (r) => r,
      logAudit: async () => {}
    },
    '../server/whatsappCrm.js': whatsappCrm,
    '../server/paymentGateway.js': gw,
    '../server/monitoring.js': mon,
    '../server/pricing.js': pricing,
    '../server/rateLimit.js': {
      extractClientIp: () => '41.42.43.44',
      checkRateLimit: async () => ({ allowed: rateAllowed, remaining: rateAllowed ? 5 : 0, retryAfterSeconds: rateAllowed ? 0 : 60 }),
      clearRateLimit: async () => {}
    },
    '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }), processPendingBackgroundJobs: async () => ({}) },
    '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
    '../server/erpSync.js': { mapDbProductToErpSync: () => null, notifySahlErp: async () => ({ ok: true }) },
    '../server/sahlDesktop.js': {
      ensureSahlDesktopTables: async () => {},
      resolveSahlSyncSettings: () => sahlCfg,
      resolveBranchForAgent: () => 'retail_main',
      syncOrderActionToBranchStockAndReplay: async () => null,
      reconcileSahlDesktopHour: async () => ({ ok: true, audit: { id: 'sa-1', still_failed: 2, requeued_stuck: 1, still_pending: 3, summary: '2 failed' } }),
      ingestSahlDesktopEvents: async () => ({ ok: true }),
      enqueueOrderToSahlDesktop: async () => ({ queued: true }),
      enqueueSplitOrderToSahlDesktop: async () => ({ queued: true }),
      enqueueCancelToSahlDesktop: async () => ({ action: 'noop' }),
      saveSahlItemAlias: async () => ({ ok: true }),
      resolveSahlCustomerAlias: async () => ({ ok: true }),
      createSahlBranchTransfer: async () => ({ ok: true }),
      confirmSahlBranchTransfer: async () => ({ ok: true }),
      getSahlSyncDashboardData: async () => ({}),
      DEFAULT_SAHL_WORKFLOWS: [],
      SAHL_TOOL_CATALOG: []
    },
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
    '../lib/access.js': access,
    '../lib/botShield.js': botShield,
    '../src/utils/deliveryAddress.js': address,
    '../server/orderWrites.js': { saveOrder: async () => true, cancelOrder: async () => ({ success: true }) },
    '../lib/totp.js': totp,
    '../lib/session.js': {
      database: () => sql,
      currentUser: () => null,
      applyCors: () => {},
      sameOrigin: (r) => r.headers?.origin !== 'https://evil.example',
      passwordMatches,
      passwordHash,
      pendingSecondFactor: async () => null,
      issueSession: async () => {},
      endSession: async () => {},
      endAllSessions: async () => {}
    }
  });

  const sql = Object.assign(
    async () => [],
    {
      query: async (text) => {
        if (/SELECT \* FROM sahl_desktop_orders/i.test(text)) {
          return [{ id: 'j-1', order_id: 'o-1', order_number: 'JOE-101', action_type: 'sale', branch_id: 'retail_main', attempts: 3, status: 'claimed' }];
        }
        return [];
      }
    }
  );
  const deps = {
    sql,
    store: { getStoreSettings: async () => ({ sahl_sync_settings: sahlCfg }) },
    user: null
  };

  // 1. reportClientIncident validates and sends WhatsApp critical alert
  const incRes = await storeMod.execute(
    { headers: { 'user-agent': 'Mozilla/5.0 Chrome/131.0' } },
    {},
    { method: 'reportClientIncident', args: [{ kind: 'react_crash', message: 'Boom in Checkout', path: '/checkout?x=1', durationMs: 2500 }] },
    deps
  );
  assert.equal(incRes.ok, true);
  assert.equal(alerts[0].source, 'client.react_crash');
  assert.equal(alerts[0].severity, 'critical');
  assert.equal(alerts[0].notifyAdmin, true);
  assert.equal(alerts[0].dispatchWorkflow, false);
  assert.equal(alerts[0].dedupeKey, 'client:react_crash:/checkoutx1');
  assert.equal(alerts[0].metadata.path, '/checkoutx1');

  // Invalid kind rejected
  await assert.rejects(
    () => storeMod.execute({ headers: {} }, {}, { method: 'reportClientIncident', args: [{ kind: 'xss', message: 'bad' }] }, deps),
    /بيانات التقرير غير مكتملة/
  );

  // Rate limit gracefully throttles
  rateAllowed = false;
  const throttled = await storeMod.execute(
    { headers: {} },
    {},
    { method: 'reportClientIncident', args: [{ kind: 'slow_page', message: 'Too slow', path: '/' }] },
    deps
  );
  assert.equal(throttled.throttled, true);
  rateAllowed = true;

  // 2. Sahl order sync failure (attempts=3 -> critical + notifyAdmin)
  await storeMod.execute(
    { headers: { 'x-sahl-agent-token': 'valid-sahl-token-1234567890' } },
    {},
    { method: 'sahlAgentAck', args: [{ jobId: 'j-1', orderId: 'o-1', actionType: 'sale', status: 'failed', error: 'Sahl window closed' }] },
    deps
  );
  const sahlFailAlert = alerts.find((a) => a.source === 'sahl.orderSyncFailed');
  assert.ok(sahlFailAlert);
  assert.equal(sahlFailAlert.severity, 'critical');
  assert.equal(sahlFailAlert.orderNumber, 'JOE-101');
  assert.equal(sahlFailAlert.notifyAdmin, true);

  // 3. Sahl command failure
  await storeMod.execute(
    { headers: { 'x-sahl-agent-token': 'valid-sahl-token-1234567890' } },
    {},
    { method: 'sahlAgentCommandAck', args: ['cmd-9', 'failed', 'Login timeout'] },
    deps
  );
  assert.ok(alerts.some((a) => a.source === 'sahl.commandFailed' && a.notifyAdmin === true));

  // 4. Sahl reconcile with still_failed > 0
  await storeMod.execute(
    { headers: { 'x-sahl-agent-token': 'valid-sahl-token-1234567890' } },
    {},
    { method: 'sahlAgentReconcile', args: [{}] },
    deps
  );
  assert.ok(alerts.some((a) => a.source === 'sahl.reconcileIssues' && a.notifyAdmin === true && a.dedupeWindowSeconds === 21600));

  // 5. Invalid Sahl agent token triggers security.agentAuthFailed
  await assert.rejects(
    () => storeMod.execute(
      { headers: { 'x-sahl-agent-token': 'wrong-token-0000000000000000' } },
      {},
      { method: 'sahlAgentPoll', args: [{}] },
      deps
    )
  );
  assert.ok(alerts.some((a) => a.source === 'security.agentAuthFailed' && a.severity === 'critical' && a.notifyAdmin === true));

  // 6. Cross-origin CSRF block triggers security.csrfBlocked alert via handler
  const makeRes = () => {
    const out = { headers: {}, statusCode: 200, body: null };
    return {
      out,
      setHeader: (k, v) => { out.headers[k] = v; },
      status: (c) => { out.statusCode = c; return { json: (b) => { out.body = b; return out; }, end: () => out }; }
    };
  };
  const csrfRes = makeRes();
  await storeMod.default(
    { method: 'POST', url: '/api/store', headers: { origin: 'https://evil.example', 'user-agent': 'Mozilla/5.0 Chrome/131.0' }, body: { method: 'getProducts', args: [] } },
    csrfRes,
    deps
  );
  assert.equal(csrfRes.out.statusCode, 403);
  assert.ok(alerts.some((a) => a.source === 'security.csrfBlocked' && a.notifyAdmin === true));

  // 7. cron=watchdog-status rejects missing/invalid CRON_SECRET and succeeds with valid Bearer token
  const prevCronSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'watchdog-test-secret-1234567890';
  try {
    const unauthRes = makeRes();
    await storeMod.default(
      { method: 'GET', url: '/api/store?cron=watchdog-status', headers: { 'user-agent': 'curl/8.4.0' } },
      unauthRes,
      deps
    );
    assert.equal(unauthRes.out.statusCode, 401);

    const authRes = makeRes();
    await storeMod.default(
      { method: 'GET', url: '/api/store?cron=watchdog-status', headers: { 'user-agent': 'curl/8.4.0', authorization: 'Bearer watchdog-test-secret-1234567890' } },
      authRes,
      deps
    );
    assert.equal(authRes.out.statusCode, 200);
    assert.equal(authRes.out.body.ok, true);
    assert.equal(typeof authRes.out.body.dbLatencyMs, 'number');
    assert.ok(authRes.out.body.sahl);
    assert.ok(authRes.out.body.security);
  } finally {
    if (prevCronSecret === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = prevCronSecret;
  }
});

test('server/jobs skips stale (>2h) and already-sent whatsapp_dispatch jobs while sending fresh ones', async () => {
  const sent = [];
  const updates = [];
  const nowMs = Date.parse('2026-12-24T04:00:00Z');
  const jobsMod = compile('server/jobs.ts', {
    './whatsappCrm.js': {
      dispatchWhatsAppViaCrm: async (_sql, params) => { sent.push(params); return { success: true }; }
    },
    './monitoring.js': { recordOperationalAlert: async () => {} },
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ success: true }) },
    './erpSync.js': { sendErpWebhookDirect: async () => ({ ok: true }) }
  });

  const batch = [
    {
      id: 'j-stale',
      job_type: 'whatsapp_dispatch',
      attempts: 1,
      max_attempts: 5,
      created_at: new Date(nowMs - 3 * 3600_000).toISOString(),
      payload: { orderNumber: 'JOE-OLD', type: 'order_confirmed', recipient: '01554826209', text: 'old' }
    },
    {
      id: 'j-dup',
      job_type: 'whatsapp_dispatch',
      attempts: 1,
      max_attempts: 5,
      created_at: new Date(nowMs - 10 * 60_000).toISOString(),
      payload: { orderNumber: 'JOE-ALREADY', type: 'admin_new_order', recipient: '01554826209', text: 'dup' }
    },
    {
      id: 'j-fresh',
      job_type: 'whatsapp_dispatch',
      attempts: 1,
      max_attempts: 5,
      created_at: new Date(nowMs - 5 * 60_000).toISOString(),
      payload: { orderNumber: 'JOE-NEW', type: 'order_confirmed', recipient: '01554826209', text: 'fresh' }
    }
  ];

  const sql = Object.assign(
    async (strings, ...vals) => {
      const q = strings.join('?');
      if (/WITH next_batch/i.test(q)) return batch;
      if (/SELECT id FROM whatsapp_notifications/i.test(q)) {
        return vals[0] === 'JOE-ALREADY' ? [{ id: 'wa-1' }] : [];
      }
      if (/UPDATE background_jobs/i.test(q)) {
        updates.push({ q, vals });
        return [];
      }
      return [];
    },
    { query: async () => [] }
  );

  const stats = await jobsMod.processPendingBackgroundJobs(sql, {}, 20, { nowMs });
  assert.deepEqual(stats, { processed: 3, succeeded: 1, failed: 0, skipped: 2 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].orderNumber, 'JOE-NEW');
  assert.ok(updates.some((u) => /stale_whatsapp_skipped/.test(u.q) && u.vals[0] === 'j-stale'));
  assert.ok(updates.some((u) => /already_sent_dedupe/.test(u.q) && u.vals[0] === 'j-dup'));
});

test('clientWatchdog detects stale deploy chunk errors and reloads once with cooldown', () => {
  const prevWindow = globalThis.window;
  const prevNavigator = globalThis.navigator;
  const store = new Map();
  let reloads = 0;

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      location: { pathname: '/product/test', reload: () => { reloads += 1; } },
      sessionStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); }
      }
    }
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { onLine: true }
  });

  try {
    const cw = compile('src/utils/clientWatchdog.ts', { '../../lib/botShield.js': botShield });
    assert.equal(cw.isStaleChunkLoadError('Failed to fetch dynamically imported module: https://www.joestore-eg.com/assets/ProductDetails-abc.js'), true);
    assert.equal(cw.isStaleChunkLoadError('Importing a module script failed.'), true);
    assert.equal(cw.isStaleChunkLoadError('Unable to preload CSS for /assets/Catalog-abc.css'), true);
    assert.equal(cw.isStaleChunkLoadError('ChunkLoadError: Loading chunk 12 failed.'), true);
    assert.equal(cw.isStaleChunkLoadError('Cannot read properties of undefined'), false);

    const t0 = 1_700_000_000_000;
    assert.equal(cw.isStaleChunkReloadInProgress(t0), false);
    assert.equal(cw.tryReloadForStaleChunk(t0), true);
    assert.equal(reloads, 1);
    assert.equal(cw.isStaleChunkReloadInProgress(t0 + 50), true);
    assert.equal(cw.isStaleChunkReloadInProgress(t0 + 10_001), false);
    assert.equal(cw.isStaleChunkReloadInProgress(t0 - 1), false);

    // Within 60s cooldown -> must NOT reload again so broken chunks still alert and never loop
    assert.equal(cw.tryReloadForStaleChunk(t0 + 10_000), false);
    assert.equal(reloads, 1);

    // After 60s cooldown -> allowed again
    assert.equal(cw.tryReloadForStaleChunk(t0 + 61_000), true);
    assert.equal(reloads, 2);

    cw.resetClientWatchdogState();
    assert.equal(cw.isStaleChunkReloadInProgress(t0 + 61_050), false);

    // Offline -> must NOT auto-reload
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { onLine: false }
    });
    assert.equal(cw.tryReloadForStaleChunk(t0 + 200_000), false);
    assert.equal(reloads, 2);
  } finally {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWindow });
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNavigator });
  }
});

test('clientWatchdog vite:preloadError reloads without calling preventDefault', () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevNavigator = globalThis.navigator;
  const listeners = new Map();
  const store = new Map();
  let reloads = 0;

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      location: { pathname: '/catalog', reload: () => { reloads += 1; } },
      sessionStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); }
      },
      addEventListener: (type, fn) => { listeners.set(type, fn); },
      removeEventListener: (type) => { listeners.delete(type); },
      setTimeout: () => 0
    }
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      readyState: 'loading',
      visibilityState: 'visible',
      addEventListener: () => {},
      removeEventListener: () => {}
    }
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { onLine: true }
  });

  try {
    const cw = compile('src/utils/clientWatchdog.ts', { '../../lib/botShield.js': botShield });
    const cleanup = cw.initClientWatchdog();
    const preloadHandler = listeners.get('vite:preloadError');
    assert.equal(typeof preloadHandler, 'function');

    let prevented = false;
    preloadHandler({ preventDefault: () => { prevented = true; } });
    assert.equal(reloads, 1);
    assert.equal(prevented, false);
    assert.equal(cw.isStaleChunkReloadInProgress(), true);
    cleanup();
  } finally {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWindow });
    Object.defineProperty(globalThis, 'document', { configurable: true, value: prevDocument });
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNavigator });
  }
});

test('api/store handler skips self-inflicted perf.slowApi alert for reportClientIncident but keeps it for other slow POSTs', async () => {
  const alerts = [];
  let fakeNow = 1_700_000_000_000;
  const origDateNow = Date.now;
  Date.now = () => fakeNow;

  const mon = {
    fetchWithTimeout: fetch,
    logStructured() {},
    recordOperationalAlert: async (_sql, params) => {
      alerts.push(params);
      if (params.source === 'client.react_crash') {
        // Simulate synchronous outbound WhatsApp CRM delivery taking ~9.2s.
        fakeNow += 9_200;
      }
    }
  };
  const governorates = compile('src/data/governorates.ts');
  const pricing = compile('server/pricing.ts', {
    '../src/data/governorates.js': governorates,
    '../src/utils/deliveryAddress.js': address
  });
  const whatsappCrm = compile('server/whatsappCrm.ts', {
    '../src/utils/deliveryAddress.js': address,
    './monitoring.js': mon
  });
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': whatsappCrm,
    './monitoring.js': mon,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });
  const storeMod = compile('api/store.ts', {
    '../server/store.js': {
      neonDb: {
        getStoreSettings: async () => ({}),
        trackActivity: async () => {
          fakeNow += 9_500;
          return true;
        }
      },
      mapRowToOrder: (r) => r,
      logAudit: async () => {}
    },
    '../server/whatsappCrm.js': whatsappCrm,
    '../server/paymentGateway.js': gw,
    '../server/monitoring.js': mon,
    '../server/pricing.js': pricing,
    '../server/rateLimit.js': {
      extractClientIp: () => '41.42.43.44',
      checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }),
      clearRateLimit: async () => {}
    },
    '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }), processPendingBackgroundJobs: async () => ({}) },
    '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
    '../server/erpSync.js': { mapDbProductToErpSync: () => null, notifySahlErp: async () => ({ ok: true }) },
    '../server/sahlDesktop.js': {
      ensureSahlDesktopTables: async () => {},
      resolveSahlSyncSettings: () => ({}),
      resolveBranchForAgent: () => 'retail_main',
      syncOrderActionToBranchStockAndReplay: async () => null,
      reconcileSahlDesktopHour: async () => ({ ok: true }),
      ingestSahlDesktopEvents: async () => ({ ok: true }),
      enqueueOrderToSahlDesktop: async () => ({ queued: true }),
      enqueueSplitOrderToSahlDesktop: async () => ({ queued: true }),
      enqueueCancelToSahlDesktop: async () => ({ action: 'noop' }),
      saveSahlItemAlias: async () => ({ ok: true }),
      resolveSahlCustomerAlias: async () => ({ ok: true }),
      createSahlBranchTransfer: async () => ({ ok: true }),
      confirmSahlBranchTransfer: async () => ({ ok: true }),
      getSahlSyncDashboardData: async () => ({}),
      DEFAULT_SAHL_WORKFLOWS: [],
      SAHL_TOOL_CATALOG: []
    },
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
    '../lib/access.js': access,
    '../lib/botShield.js': botShield,
    '../src/utils/deliveryAddress.js': address,
    '../server/orderWrites.js': { saveOrder: async () => true, cancelOrder: async () => ({ success: true }) },
    '../lib/totp.js': totp,
    '../lib/session.js': {
      database: () => async () => [],
      currentUser: () => null,
      applyCors: () => {},
      sameOrigin: () => true,
      passwordMatches,
      passwordHash,
      pendingSecondFactor: async () => null,
      issueSession: async () => {},
      endSession: async () => {},
      endAllSessions: async () => {}
    }
  });

  const makeRes = () => {
    const out = { statusCode: 200, headers: {}, body: null };
    return {
      out,
      setHeader: (k, v) => { out.headers[k] = v; },
      status: (c) => {
        out.statusCode = c;
        return {
          json: (b) => { out.body = b; return out; },
          end: () => out
        };
      }
    };
  };

  try {
    const sql = Object.assign(async () => [], { query: async () => [] });
    const deps = {
      sql,
      store: {
        getStoreSettings: async () => ({}),
        trackActivity: async () => {
          fakeNow += 9_500;
          return true;
        }
      },
      user: null
    };

    const res1 = makeRes();
    await storeMod.default(
      {
        method: 'POST',
        url: '/api/store',
        headers: { 'user-agent': 'Mozilla/5.0 Chrome/131.0' },
        body: { method: 'reportClientIncident', args: [{ kind: 'react_crash', message: 'Chunk failed', path: '/track-order' }] }
      },
      res1,
      deps
    );
    assert.equal(res1.out.statusCode, 200);
    assert.equal(res1.out.body?.result?.ok, true);
    assert.equal(res1.out.headers['X-Response-Time'], '9200ms');
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].source, 'client.react_crash');

    const res2 = makeRes();
    await storeMod.default(
      {
        method: 'POST',
        url: '/api/store',
        headers: { 'user-agent': 'Mozilla/5.0 Chrome/131.0' },
        body: { method: 'trackActivity', args: [{ action: 'page_view', metadata: {} }] }
      },
      res2,
      deps
    );
    assert.equal(res2.out.statusCode, 200);
    assert.equal(alerts.length, 2);
    assert.equal(alerts[1].source, 'perf.slowApi');
    assert.equal(alerts[1].metadata.method, 'trackActivity');
  } finally {
    Date.now = origDateNow;
  }
});

test('createOrder executes post-order WhatsApp, Meta CAPI, push, and ERP notifications concurrently', async () => {
  const started = [];
  const finished = [];
  const delay = (label, ms) => new Promise((resolve) => {
    started.push(label);
    setTimeout(() => {
      finished.push(label);
      resolve({ success: true, sent: true, ok: true });
    }, ms);
  });

  const mon = {
    fetchWithTimeout: fetch,
    logStructured() {},
    recordOperationalAlert: async () => {}
  };
  const governorates = compile('src/data/governorates.ts');
  const pricing = compile('server/pricing.ts', {
    '../src/data/governorates.js': governorates,
    '../src/utils/deliveryAddress.js': address
  });
  const whatsappCrm = {
    resolveCrmConfig: () => ({
      configured: true,
      adminAlertRecipients: ['01000000001'],
      shouldAutoSend: (ev) => ev === 'order_confirmed' || ev === 'admin_new_order'
    }),
    buildServerOrderWhatsAppMessage: () => 'order msg',
    dispatchWhatsAppViaCrm: () => delay('wa', 80),
    formatWhatsAppPhone: (p) => p
  };
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': whatsappCrm,
    './monitoring.js': mon,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });
  const storeMod = compile('api/store.ts', {
    '../server/store.js': {
      neonDb: {
        getStoreSettings: async () => ({ allow_cod: true, deposit_settings: { allow_cod: true }, meta_capi_enabled: true })
      },
      mapRowToOrder: (r) => r,
      logAudit: async () => {}
    },
    '../server/whatsappCrm.js': whatsappCrm,
    '../server/paymentGateway.js': gw,
    '../server/monitoring.js': mon,
    '../server/pricing.js': pricing,
    '../server/rateLimit.js': {
      extractClientIp: () => '41.42.43.44',
      checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }),
      clearRateLimit: async () => {}
    },
    '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }), processPendingBackgroundJobs: async () => ({}) },
    '../server/metaCapi.js': { sendMetaConversionEvent: () => delay('meta', 80) },
    '../server/erpSync.js': { mapDbProductToErpSync: () => null, notifySahlErp: () => delay('erp', 80) },
    '../server/sahlDesktop.js': {
      ensureSahlDesktopTables: async () => {},
      resolveSahlSyncSettings: () => ({}),
      resolveBranchForAgent: () => 'retail_main',
      syncOrderActionToBranchStockAndReplay: async () => null,
      reconcileSahlDesktopHour: async () => ({ ok: true }),
      ingestSahlDesktopEvents: async () => ({ ok: true }),
      enqueueOrderToSahlDesktop: async () => ({ queued: true }),
      enqueueSplitOrderToSahlDesktop: async () => ({ queued: true }),
      enqueueCancelToSahlDesktop: async () => ({ action: 'noop' }),
      saveSahlItemAlias: async () => ({ ok: true }),
      resolveSahlCustomerAlias: async () => ({ ok: true }),
      createSahlBranchTransfer: async () => ({ ok: true }),
      confirmSahlBranchTransfer: async () => ({ ok: true }),
      getSahlSyncDashboardData: async () => ({}),
      DEFAULT_SAHL_WORKFLOWS: [],
      SAHL_TOOL_CATALOG: []
    },
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
    '../lib/access.js': access,
    '../lib/botShield.js': botShield,
    '../src/utils/deliveryAddress.js': address,
    '../server/orderWrites.js': { saveOrder: async () => true, cancelOrder: async () => ({ success: true }) },
    '../lib/totp.js': totp,
    '../lib/session.js': {
      database: () => async () => [],
      currentUser: () => null,
      applyCors: () => {},
      sameOrigin: () => true,
      passwordMatches,
      passwordHash,
      pendingSecondFactor: async () => null,
      issueSession: async () => {},
      endSession: async () => {},
      endAllSessions: async () => {}
    }
  });

  const sql = Object.assign(
    async (strings) => {
      const q = Array.isArray(strings) ? strings.join(' ') : String(strings);
      if (q.includes('FROM products')) {
        return [{ id: 'p-1', price: 100, stock_quantity: 5, is_active: true }];
      }
      return [];
    },
    { query: async () => [] }
  );

  const settings = {
    allow_cod: true,
    deposit_settings: { allow_cod: true },
    meta_capi_enabled: true,
    free_shipping_threshold: 0,
    shipping_cost: 0
  };
  const shippingFee = pricing.calculateServerShippingFee({ subtotal: 100, governorate: 'القاهرة', city: 'مدينة نصر', settings });
  const t0 = Date.now();
  const res = await storeMod.execute(
    { headers: { host: 'www.joestore-eg.com', 'user-agent': 'Mozilla/5.0 Chrome/131.0' } },
    { setHeader() {} },
    {
      method: 'createOrder',
      args: [{
        items: [{ product: { id: 'p-1', name_ar: 'شاحن', price: 100 }, quantity: 1 }],
        subtotal: 100,
        shipping_fee: shippingFee,
        total: 100 + shippingFee,
        customer_name: 'عميل تجريبي',
        customer_phone: '01012345678',
        governorate: 'القاهرة',
        city: 'مدينة نصر',
        address_details: 'شارع 10',
        payment_method: 'cod'
      }]
    },
    {
      user: null,
      sql,
      store: { getStoreSettings: async () => settings },
      notifyPrintQueueChanged: () => delay('push', 80),
      notifySahlErp: () => delay('erp', 80)
    }
  );
  const elapsed = Date.now() - t0;
  assert.equal(res.success, true);
  assert.ok(started.includes('wa') && started.includes('meta') && started.includes('push') && started.includes('erp'));
  assert.ok(finished.includes('wa') && finished.includes('meta') && finished.includes('push') && finished.includes('erp'));
  // Sequential execution would take >= 320ms; concurrent execution finishes near ~80-160ms.
  assert.ok(elapsed < 260, `Expected concurrent post-order notifications (<260ms), got ${elapsed}ms`);
});


