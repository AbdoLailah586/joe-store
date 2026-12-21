import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { buildServerOrderWhatsAppMessage, dispatchWhatsAppViaCrm, resolveCrmConfig } from './whatsappCrm.js';
import { fetchWithTimeout, recordOperationalAlert } from './monitoring.js';
import { sendMetaConversionEvent } from './metaCapi.js';
import { resolveSafeOrigin } from '../lib/security.js';

export type PaymentGatewayProvider = 'none' | 'kashier' | 'paymob';
export type PaymentGatewayMode = 'test' | 'live';

export interface ResolvedGatewayConfig {
  provider: PaymentGatewayProvider;
  mode: PaymentGatewayMode;
  merchantId: string;
  apiKey: string;
  secretKey: string;
  publicKey: string;
  hmacSecret: string;
  cardIntegrationId: string;
  walletIntegrationId: string;
  instapayIntegrationId: string;
  enableCard: boolean;
  enableWallet: boolean;
  enableInstapay: boolean;
  hasApiKey: boolean;
  hasSecretKey: boolean;
  hasHmacSecret: boolean;
  envConfigured: boolean;
  configured: boolean;
  methods: {
    card: boolean;
    wallet: boolean;
    instapay: boolean;
  };
}

export function normalizeGatewayMethod(rawMethod: string): 'cod' | 'card' | 'wallet' | 'instapay' {
  const m = String(rawMethod || '').trim().toLowerCase();
  if (m === 'card' || m === 'credit_card') return 'card';
  if (m === 'vodafone_cash' || m === 'wallet') return 'wallet';
  if (m === 'instapay') return 'instapay';
  return 'cod';
}

export function hasGatewaySettingsMetadata(settings?: any): boolean {
  const s = settings && typeof settings === 'object' ? settings : {};
  return Boolean(
    s.payment_gateway_provider ||
      s.payment_gateway_merchant_id ||
      s.payment_gateway_api_key ||
      s.payment_gateway_secret_key ||
      s.payment_gateway_public_key ||
      s.payment_gateway_card_integration_id ||
      s.payment_gateway_wallet_integration_id ||
      process.env.PAYMENT_GATEWAY_PROVIDER ||
      process.env.KASHIER_MERCHANT_ID ||
      process.env.PAYMOB_SECRET_KEY
  );
}

export function resolvePaymentGatewayConfig(settings?: any): ResolvedGatewayConfig {
  const s = settings && typeof settings === 'object' ? settings : {};
  const envProvider = String(process.env.PAYMENT_GATEWAY_PROVIDER || '').trim().toLowerCase();
  const dbProvider = String(s.payment_gateway_provider || '').trim().toLowerCase();
  const rawProvider = dbProvider || envProvider || 'none';
  const provider: PaymentGatewayProvider =
    rawProvider === 'kashier' || rawProvider === 'paymob' ? rawProvider : 'none';

  const rawMode = String(s.payment_gateway_mode || process.env.PAYMENT_GATEWAY_MODE || 'test').trim().toLowerCase();
  const mode: PaymentGatewayMode = rawMode === 'live' ? 'live' : 'test';

  const merchantId = String(s.payment_gateway_merchant_id || process.env.KASHIER_MERCHANT_ID || '').trim();
  const apiKey = String(
    s.payment_gateway_api_key ||
      (provider === 'kashier' ? process.env.KASHIER_API_KEY : process.env.PAYMOB_API_KEY) ||
      ''
  ).trim();
  const secretKey = String(
    s.payment_gateway_secret_key ||
      (provider === 'kashier' ? process.env.KASHIER_SECRET_KEY : process.env.PAYMOB_SECRET_KEY) ||
      ''
  ).trim();
  const publicKey = String(s.payment_gateway_public_key || process.env.PAYMOB_PUBLIC_KEY || '').trim();
  const hmacSecret = String(s.payment_gateway_hmac_secret || process.env.PAYMOB_HMAC_SECRET || '').trim();

  const cardIntegrationId = String(s.payment_gateway_card_integration_id || process.env.PAYMOB_CARD_INTEGRATION_ID || '').trim();
  const walletIntegrationId = String(s.payment_gateway_wallet_integration_id || process.env.PAYMOB_WALLET_INTEGRATION_ID || '').trim();
  const instapayIntegrationId = provider === 'paymob'
    ? ''
    : String(s.payment_gateway_instapay_integration_id || process.env.PAYMOB_INSTAPAY_INTEGRATION_ID || '').trim();

  const enableCard = s.payment_gateway_enable_card !== false;
  const enableWallet = s.payment_gateway_enable_wallet === true;
  // InstaPay is permanently disabled on Paymob checkout per store policy.
  const enableInstapay = provider === 'paymob' ? false : Boolean(s.payment_gateway_enable_instapay);

  const envConfigured = Boolean(
    (provider === 'kashier' && process.env.KASHIER_MERCHANT_ID && process.env.KASHIER_API_KEY) ||
      (provider === 'paymob' && process.env.PAYMOB_SECRET_KEY && process.env.PAYMOB_PUBLIC_KEY && process.env.PAYMOB_HMAC_SECRET)
  );

  const kashierReady = provider === 'kashier' && Boolean(merchantId && apiKey);
  const paymobHasValidCard = /^\d+$/.test(cardIntegrationId) && Number(cardIntegrationId) > 0;
  const paymobHasValidWallet = /^\d+$/.test(walletIntegrationId) && Number(walletIntegrationId) > 0;
  const paymobHasAnyIntegration = paymobHasValidCard || paymobHasValidWallet;
  const paymobKeyModeMismatch =
    (mode === 'live' && (secretKey.startsWith('egy_sk_test_') || publicKey.startsWith('egy_pk_test_'))) ||
    (mode === 'test' && (secretKey.startsWith('egy_sk_live_') || publicKey.startsWith('egy_pk_live_')));
  // Paymob MUST have HMAC secret configured before accepting online payments so forged callbacks are impossible.
  const paymobReady =
    provider === 'paymob' &&
    Boolean(secretKey && publicKey && hmacSecret && paymobHasAnyIntegration) &&
    !paymobKeyModeMismatch;
  const configured = kashierReady || paymobReady;

  const methods = {
    card: configured && enableCard && (provider === 'kashier' || paymobHasValidCard),
    wallet: configured && enableWallet && (provider === 'kashier' || paymobHasValidWallet),
    instapay: configured && enableInstapay && provider !== 'paymob' && Boolean(instapayIntegrationId)
  };

  return {
    provider,
    mode,
    merchantId,
    apiKey,
    secretKey,
    publicKey,
    hmacSecret,
    cardIntegrationId,
    walletIntegrationId,
    instapayIntegrationId,
    enableCard,
    enableWallet,
    enableInstapay,
    hasApiKey: Boolean(apiKey),
    hasSecretKey: Boolean(secretKey),
    hasHmacSecret: Boolean(hmacSecret),
    envConfigured,
    configured,
    methods
  };
}

export function stripPaymentSecrets(settings: any) {
  if (!settings || typeof settings !== 'object') return settings;
  const copy = { ...settings };
  delete copy.payment_gateway_api_key;
  delete copy.payment_gateway_secret_key;
  delete copy.payment_gateway_hmac_secret;
  return copy;
}

export function toPublicPaymentGatewayState(settings?: any) {
  const cfg = resolvePaymentGatewayConfig(settings);
  return {
    provider: cfg.provider,
    mode: cfg.mode,
    configured: cfg.configured,
    methods: cfg.methods
  };
}

export function toAdminPaymentGatewayState(settings?: any) {
  const cfg = resolvePaymentGatewayConfig(settings);
  return {
    provider: cfg.provider,
    mode: cfg.mode,
    merchant_id: cfg.merchantId,
    public_key: cfg.publicKey,
    card_integration_id: cfg.cardIntegrationId,
    wallet_integration_id: cfg.walletIntegrationId,
    instapay_integration_id: cfg.instapayIntegrationId,
    enable_card: cfg.enableCard,
    enable_wallet: cfg.enableWallet,
    enable_instapay: cfg.enableInstapay,
    has_api_key: cfg.hasApiKey,
    has_secret_key: cfg.hasSecretKey,
    has_hmac_secret: cfg.hasHmacSecret,
    env_configured: cfg.envConfigured,
    configured: cfg.configured,
    methods: cfg.methods
  };
}

export function shouldRouteOrderToGateway(paymentMethod: string, settings?: any): boolean {
  const cfg = resolvePaymentGatewayConfig(settings);
  if (!cfg.configured) return false;
  const normalized = normalizeGatewayMethod(paymentMethod);
  if (normalized === 'card') return cfg.methods.card;
  if (normalized === 'wallet') return cfg.methods.wallet;
  if (normalized === 'instapay') return cfg.methods.instapay;
  return false;
}

export function buildKashierOrderHash(params: {
  merchantId: string;
  orderId: string;
  amount: string;
  currency?: string;
  apiKey: string;
}): string {
  const currency = params.currency || 'EGP';
  const path = `/?payment=${params.merchantId}.${params.orderId}.${params.amount}.${currency}`;
  return createHmac('sha256', params.apiKey).update(path).digest('hex');
}

function safeHexEqual(a: string, b: string): boolean {
  const left = String(a || '').trim().toLowerCase();
  const right = String(b || '').trim().toLowerCase();
  if (!left || left.length !== right.length || !/^[a-f0-9]+$/.test(left) || !/^[a-f0-9]+$/.test(right)) {
    return false;
  }
  return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

function parsePaymobBool(val: unknown): boolean {
  if (val === true) return true;
  if (val === false || val === null || val === undefined) return false;
  return String(val).trim().toLowerCase() === 'true';
}

function normalizePaymobPhone(raw: unknown): string {
  const digits = String(raw || '').replace(/[^\d+]/g, '');
  if (/^\+201[0125]\d{8}$/.test(digits)) return digits;
  const plain = digits.replace(/\D/g, '');
  if (/^201[0125]\d{8}$/.test(plain)) return `+${plain}`;
  if (/^01[0125]\d{8}$/.test(plain)) return `+2${plain}`;
  if (/^1[0125]\d{8}$/.test(plain)) return `+20${plain}`;
  if (/^\+\d{10,15}$/.test(digits)) return digits;
  return '+201000000000';
}

const REDACTED_PAYLOAD_KEYS = new Set([
  'client_secret',
  'payment_keys',
  'secret_key',
  'api_key',
  'hmac_secret',
  'token',
  'authorization'
]);

function sanitizeRawGatewayPayload(value: any, depth = 0): any {
  if (depth > 6 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 50).map(item => sanitizeRawGatewayPayload(item, depth + 1));
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(value)) {
    if (REDACTED_PAYLOAD_KEYS.has(k.toLowerCase())) continue;
    out[k] = sanitizeRawGatewayPayload(v, depth + 1);
  }
  return out;
}

export function verifyKashierRedirectSignature(query: Record<string, any>, apiKey: string): boolean {
  const signature = String(query?.signature || '').trim();
  if (!signature || !apiKey) return false;
  let queryString = '';
  for (const [key, val] of Object.entries(query)) {
    if (key === 'signature' || key === 'mode' || key === 'provider') continue;
    if (val === undefined || val === null) continue;
    queryString += `&${key}=${String(val)}`;
  }
  const finalStr = queryString.slice(1);
  const computed = createHmac('sha256', apiKey).update(finalStr).digest('hex');
  return safeHexEqual(computed, signature);
}

export function verifyKashierWebhookSignature(body: any, headerSig: string, apiKey: string): boolean {
  if (!headerSig || !apiKey || !body?.data || !Array.isArray(body?.data?.signatureKeys)) return false;
  const parts = body.data.signatureKeys
    .slice()
    .sort()
    .map((key: string) => `${key}=${body.data[key] ?? ''}`)
    .join('&');
  const computed = createHmac('sha256', apiKey).update(parts).digest('hex');
  return safeHexEqual(computed, headerSig);
}

const PAYMOB_HMAC_FIELDS = [
  'amount_cents',
  'created_at',
  'currency',
  'error_occured',
  'has_parent_transaction',
  'id',
  'integration_id',
  'is_3d_secure',
  'is_auth',
  'is_capture',
  'is_refunded',
  'is_standalone_payment',
  'is_voided',
  'order.id',
  'owner',
  'pending',
  'source_data.pan',
  'source_data.sub_type',
  'source_data.type',
  'success'
];

export function verifyPaymobHmac(obj: Record<string, any>, hmacHeaderOrQuery: string, hmacSecret: string): boolean {
  if (!obj || !hmacHeaderOrQuery || !hmacSecret) return false;
  const concatenated = PAYMOB_HMAC_FIELDS.map(path => {
    const parts = path.split('.');
    let cur: any = obj;
    for (const part of parts) cur = cur?.[part];
    if (cur === undefined || cur === null) return '';
    return String(cur);
  }).join('');
  const computed = createHmac('sha512', hmacSecret).update(concatenated).digest('hex');
  return safeHexEqual(computed, hmacHeaderOrQuery);
}

export async function ensurePaymentTransactionsTable(sql: any) {
  await sql.query(`
    CREATE TABLE IF NOT EXISTS payment_transactions (
      id VARCHAR(120) PRIMARY KEY,
      order_id VARCHAR(120) NOT NULL,
      order_number VARCHAR(120) NOT NULL,
      provider VARCHAR(40) NOT NULL,
      payment_method VARCHAR(40) NOT NULL,
      amount NUMERIC(12,2) NOT NULL DEFAULT 0,
      currency VARCHAR(12) NOT NULL DEFAULT 'EGP',
      status VARCHAR(30) NOT NULL DEFAULT 'pending',
      gateway_reference VARCHAR(200),
      intention_order_id VARCHAR(120),
      gateway_txn_id VARCHAR(120),
      idempotency_key VARCHAR(160),
      checkout_url TEXT,
      raw_payload JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await sql.query(`ALTER TABLE payment_transactions ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(160);`).catch(() => {});
  await sql.query(`ALTER TABLE payment_transactions ADD COLUMN IF NOT EXISTS checkout_url TEXT;`).catch(() => {});
  await sql.query(`ALTER TABLE payment_transactions ADD COLUMN IF NOT EXISTS intention_order_id VARCHAR(120);`).catch(() => {});
  await sql.query(`ALTER TABLE payment_transactions ADD COLUMN IF NOT EXISTS gateway_txn_id VARCHAR(120);`).catch(() => {});
  await sql.query(`
    CREATE INDEX IF NOT EXISTS idx_payment_txn_intention_order
    ON payment_transactions(provider, intention_order_id)
    WHERE intention_order_id IS NOT NULL;
  `).catch(() => {});
  await sql.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_txn_paid_gateway_txn
    ON payment_transactions(provider, gateway_txn_id)
    WHERE status = 'paid' AND gateway_txn_id IS NOT NULL;
  `).catch(() => {});
}

export function resolveRequestOrigin(req: any, fallbackOrigin = 'https://www.joestore-eg.com'): string {
  return resolveSafeOrigin(req, fallbackOrigin);
}

function getExpectedOrderAmount(orderRow: any): number {
  let depositExpected: number | null = null;
  if (
    orderRow?.payment_scope === 'deposit' &&
    Number.isFinite(Number(orderRow?.deposit_amount)) &&
    Number(orderRow?.deposit_amount) > 0
  ) {
    depositExpected = Math.min(
      Number(orderRow?.total || 0) || Number(orderRow?.deposit_amount),
      Number(orderRow?.deposit_amount)
    );
  }
  if (depositExpected === null && typeof orderRow?.notes === 'string') {
    try {
      const parsedNotes = JSON.parse(orderRow.notes);
      if (
        parsedNotes?.__joeDelivery === 1 &&
        parsedNotes?.delivery?.payment_scope === 'deposit' &&
        Number.isFinite(Number(parsedNotes?.delivery?.deposit_amount)) &&
        Number(parsedNotes?.delivery?.deposit_amount) > 0
      ) {
        depositExpected = Number(parsedNotes.delivery.deposit_amount);
      }
    } catch {}
  }
  return depositExpected !== null ? depositExpected : Number(orderRow?.total || 0);
}

export async function createGatewayCheckoutSession(
  sql: any,
  params: {
    order: any;
    baseUrl: string;
    settings?: any;
    fetchFn?: typeof fetch;
    retryKey?: string;
  }
): Promise<{
  provider: PaymentGatewayProvider;
  mode: PaymentGatewayMode;
  checkoutUrl: string;
  transactionId: string;
}> {
  const cfg = resolvePaymentGatewayConfig(params.settings);
  if (!cfg.configured || cfg.provider === 'none') {
    throw new Error('بوابة الدفع الإلكتروني غير مفعلة بعد.');
  }

  const normalizedMethod = normalizeGatewayMethod(params.order?.payment_method);
  if (normalizedMethod === 'cod') {
    throw new Error('طريقة الدفع المختارة غير مدعومة عبر بوابة الدفع الإلكتروني.');
  }
  if (normalizedMethod === 'instapay' && cfg.provider === 'paymob') {
    throw new Error('الدفع عبر InstaPay غير متاح. يرجى اختيار البطاقة البنكية أو المحفظة الإلكترونية.');
  }

  const amountNum = getExpectedOrderAmount(params.order);
  const amountCents = Math.round(amountNum * 100);
  if (!Number.isFinite(amountNum) || amountNum < 1 || amountCents < 100) {
    throw new Error('قيمة الطلب غير صالحة لبدء الدفع الإلكتروني.');
  }

  const txnId = `txn-${Date.now()}-${randomBytes(4).toString('hex')}`;
  const orderNumber = String(params.order.order_number || params.order.id);
  const orderId = String(params.order.id || orderNumber);
  const rawIdemp = params.retryKey || params.order.idempotency_key || '';
  const idempotencyKey = rawIdemp ? String(rawIdemp).slice(0, 160) : null;
  const amountFixed = amountNum.toFixed(2);
  const cleanBase = params.baseUrl.replace(/\/+$/, '');
  const callbackBase = `${cleanBase}/api/payment-callback`;
  const fetchImpl = params.fetchFn || fetch;

  await ensurePaymentTransactionsTable(sql).catch(err => {
    void recordOperationalAlert(sql, {
      severity: 'warn',
      source: 'paymentGateway.ensureTable',
      message: String(err?.message || err),
      orderNumber
    });
  });

  // Never allow creating a second checkout session for an already-paid order.
  try {
    const alreadyPaidTx = await sql`
      SELECT id, status
      FROM payment_transactions
      WHERE upper(order_number) = ${orderNumber.toUpperCase()}
        AND status = 'paid'
      LIMIT 1;
    `;
    if (alreadyPaidTx?.[0]?.id) {
      throw Object.assign(new Error('تم سداد هذا الطلب مسبقاً بالفعل.'), { status: 409 });
    }
  } catch (err: any) {
    if (err?.status === 409) throw err;
  }

  // Reuse an unexpired pending checkout URL for the same order / idempotency key and method/amount.
  if (idempotencyKey || orderNumber) {
    try {
      const existingTxn = await sql`
        SELECT id, checkout_url, status, provider, payment_method, amount
        FROM payment_transactions
        WHERE ((${idempotencyKey}::text IS NOT NULL AND idempotency_key = ${idempotencyKey}) OR upper(order_number) = ${orderNumber.toUpperCase()})
          AND status = 'pending'
          AND checkout_url IS NOT NULL
          AND created_at > NOW() - INTERVAL '30 minutes'
        ORDER BY created_at DESC
        LIMIT 1;
      `;
      const row = existingTxn?.[0];
      if (row?.checkout_url) {
        const sameMethod = normalizeGatewayMethod(row.payment_method) === normalizedMethod;
        const sameAmount = Math.abs(Number(row.amount || 0) - amountNum) < 0.01;
        if (sameMethod && sameAmount && (!row.provider || row.provider === cfg.provider)) {
          return {
            provider: (row.provider || cfg.provider) as PaymentGatewayProvider,
            mode: cfg.mode,
            checkoutUrl: row.checkout_url,
            transactionId: row.id
          };
        }
      }
    } catch {}
  }

  // Atomic in-flight reservation by idempotency_key to stop concurrent double-calls to Paymob /v1/intention/.
  let reservedRow = false;
  if (idempotencyKey) {
    try {
      const inserted = await sql`
        INSERT INTO payment_transactions (id, order_id, order_number, provider, payment_method, amount, currency, status, idempotency_key)
        VALUES (${txnId}, ${orderId}, ${orderNumber}, ${cfg.provider}, ${String(params.order.payment_method)}, ${amountNum}, 'EGP', 'creating', ${idempotencyKey})
        ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
        RETURNING id;
      `;
      if (Array.isArray(inserted) && inserted.length > 0) {
        reservedRow = true;
      } else {
        const existingByKey = await sql`
          SELECT id, checkout_url, status, provider, created_at
          FROM payment_transactions
          WHERE idempotency_key = ${idempotencyKey}
          LIMIT 1;
        `;
        const hit = existingByKey?.[0];
        if (hit) {
          if (hit.status === 'paid') {
            throw Object.assign(new Error('تم سداد هذا الطلب مسبقاً.'), { status: 409 });
          }
          if (hit.status === 'pending' && hit.checkout_url) {
            return {
              provider: (hit.provider || cfg.provider) as PaymentGatewayProvider,
              mode: cfg.mode,
              checkoutUrl: hit.checkout_url,
              transactionId: hit.id
            };
          }
          if (hit.status === 'creating') {
            throw Object.assign(new Error('جاري تجهيز رابط الدفع الآن، يرجى الانتظار لحظات.'), { status: 409 });
          }
        }
      }
    } catch (err: any) {
      if (err?.status === 409) throw err;
    }
  }

  if (cfg.provider === 'kashier') {
    const allowedMethods =
      normalizedMethod === 'wallet'
        ? 'wallet'
        : normalizedMethod === 'instapay'
          ? 'bank_installments,wallet,card'
          : 'card,wallet';
    const hash = buildKashierOrderHash({
      merchantId: cfg.merchantId,
      orderId: orderNumber,
      amount: amountFixed,
      currency: 'EGP',
      apiKey: cfg.apiKey
    });
    const sp = new URLSearchParams({
      merchantId: cfg.merchantId,
      orderId: orderNumber,
      amount: amountFixed,
      currency: 'EGP',
      hash,
      mode: cfg.mode,
      merchantRedirect: `${callbackBase}?provider=kashier`,
      failureRedirect: `${callbackBase}?provider=kashier&payment_hint=failed`,
      serverWebhook: `${callbackBase}?provider=kashier`,
      allowedMethods,
      display: 'ar',
      type: 'external'
    });
    const checkoutUrl = `https://checkout.kashier.io/?${sp.toString()}`;
    if (reservedRow) {
      await sql`
        UPDATE payment_transactions
        SET status = 'pending', gateway_reference = ${hash}, checkout_url = ${checkoutUrl}, updated_at = NOW()
        WHERE id = ${txnId};
      `.catch(err => {
        void recordOperationalAlert(sql, {
          severity: 'error',
          source: 'paymentGateway.updateKashierTxn',
          message: String(err?.message || err),
          orderNumber,
          settings: params.settings,
          notifyAdmin: true
        });
      });
    } else {
      await sql`
        INSERT INTO payment_transactions (id, order_id, order_number, provider, payment_method, amount, currency, status, gateway_reference, idempotency_key, checkout_url)
        VALUES (${txnId}, ${orderId}, ${orderNumber}, 'kashier', ${String(params.order.payment_method)}, ${amountNum}, 'EGP', 'pending', ${hash}, ${idempotencyKey}, ${checkoutUrl})
        ON CONFLICT (id) DO NOTHING;
      `.catch(err => {
        void recordOperationalAlert(sql, {
          severity: 'error',
          source: 'paymentGateway.insertKashierTxn',
          message: String(err?.message || err),
          orderNumber,
          settings: params.settings,
          notifyAdmin: true
        });
      });
    }
    return { provider: 'kashier', mode: cfg.mode, checkoutUrl, transactionId: txnId };
  }

  // Strictly match each payment method to its OWN Paymob integration ID — never silently cross-fallback!
  const integrationIdRaw =
    normalizedMethod === 'wallet'
      ? cfg.walletIntegrationId
      : normalizedMethod === 'card'
        ? cfg.cardIntegrationId
        : '';
  const integrationId = Number(integrationIdRaw);
  if (!/^\d+$/.test(integrationIdRaw) || !Number.isFinite(integrationId) || integrationId <= 0) {
    if (reservedRow) {
      await sql`UPDATE payment_transactions SET status = 'failed', updated_at = NOW() WHERE id = ${txnId};`.catch(() => {});
    }
    throw new Error('معرّف التكامل (Paymob Integration ID) غير مضبوط لطريقة الدفع المختارة.');
  }

  const fullName = String(params.order.customer_name || 'Customer').trim().slice(0, 120) || 'Customer';
  const [firstNameRaw, ...restName] = fullName.split(/\s+/);
  const firstName = (firstNameRaw || 'Customer').slice(0, 60);
  const lastName = (restName.join(' ') || firstName || 'Customer').slice(0, 60);
  const emailRaw = String(params.order.customer_email || '').trim();
  const safeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw) ? emailRaw.slice(0, 120) : 'customer@joestore-eg.com';

  let res: Response;
  let data: any = {};
  try {
    res = await fetchWithTimeout(
      'https://accept.paymob.com/v1/intention/',
      {
        method: 'POST',
        headers: {
          Authorization: `Token ${cfg.secretKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount: amountCents,
          currency: 'EGP',
          payment_methods: [integrationId],
          billing_data: {
            first_name: firstName,
            last_name: lastName,
            phone_number: normalizePaymobPhone(params.order.customer_phone),
            email: safeEmail,
            street: String(params.order.address_details || 'NA').trim().slice(0, 150) || 'NA',
            city: String(params.order.city || params.order.governorate || 'Mansoura').trim().slice(0, 60) || 'Mansoura',
            state: String(params.order.governorate || 'Dakahlia').trim().slice(0, 60) || 'Dakahlia',
            country: 'EG',
            apartment: 'NA',
            floor: 'NA',
            building: 'NA'
          },
          special_reference: orderNumber,
          notification_url: `${callbackBase}?provider=paymob`,
          redirection_url: `${callbackBase}?provider=paymob`
        })
      },
      12000,
      fetchImpl
    );
    data = await res.json().catch(() => ({}));
  } catch (networkErr: any) {
    if (reservedRow) {
      await sql`
        UPDATE payment_transactions
        SET status = 'failed', raw_payload = ${JSON.stringify({ error: String(networkErr?.message || 'network_error').slice(0, 300) })}::jsonb, updated_at = NOW()
        WHERE id = ${txnId};
      `.catch(() => {});
    }
    throw networkErr;
  }

  if (!res.ok || !data?.client_secret) {
    if (reservedRow) {
      await sql`
        UPDATE payment_transactions
        SET status = 'failed', raw_payload = ${JSON.stringify(sanitizeRawGatewayPayload(data))}::jsonb, updated_at = NOW()
        WHERE id = ${txnId};
      `.catch(() => {});
    }
    throw new Error(data?.detail || data?.message || 'تعذر إنشاء جلسة الدفع عبر Paymob.');
  }

  const intentionId = String(data.id || '').trim();
  const intentionOrderId = data.intention_order_id !== undefined && data.intention_order_id !== null
    ? String(data.intention_order_id).trim()
    : '';
  const sanitizedData = sanitizeRawGatewayPayload({
    ...data,
    ...(intentionOrderId ? { intention_order_id: intentionOrderId } : {})
  });
  const checkoutUrl = `https://accept.paymob.com/unifiedcheckout/?publicKey=${encodeURIComponent(cfg.publicKey)}&clientSecret=${encodeURIComponent(data.client_secret)}`;

  if (reservedRow) {
    await sql`
      UPDATE payment_transactions
      SET status = 'pending',
          gateway_reference = ${intentionId || intentionOrderId || null},
          intention_order_id = ${intentionOrderId || null},
          checkout_url = ${checkoutUrl},
          raw_payload = ${JSON.stringify(sanitizedData)}::jsonb,
          updated_at = NOW()
      WHERE id = ${txnId};
    `.catch(err => {
      void recordOperationalAlert(sql, {
        severity: 'error',
        source: 'paymentGateway.updatePaymobTxn',
        message: String(err?.message || err),
        orderNumber,
        settings: params.settings,
        notifyAdmin: true
      });
    });
  } else {
    await sql`
      INSERT INTO payment_transactions (id, order_id, order_number, provider, payment_method, amount, currency, status, gateway_reference, intention_order_id, idempotency_key, checkout_url, raw_payload)
      VALUES (${txnId}, ${orderId}, ${orderNumber}, 'paymob', ${String(params.order.payment_method)}, ${amountNum}, 'EGP', 'pending', ${intentionId || intentionOrderId || null}, ${intentionOrderId || null}, ${idempotencyKey}, ${checkoutUrl}, ${JSON.stringify(sanitizedData)}::jsonb)
      ON CONFLICT (id) DO NOTHING;
    `.catch(err => {
      void recordOperationalAlert(sql, {
        severity: 'error',
        source: 'paymentGateway.insertPaymobTxn',
        message: String(err?.message || err),
        orderNumber,
        settings: params.settings,
        notifyAdmin: true
      });
    });
  }

  return { provider: 'paymob', mode: cfg.mode, checkoutUrl, transactionId: txnId };
}

export async function processPaymentGatewayCallback(params: {
  sql: any;
  provider: string;
  method: string;
  query: Record<string, any>;
  body: any;
  headers: Record<string, any>;
  settings: any;
  dispatchWhatsApp?: typeof dispatchWhatsAppViaCrm;
  savePaidOrderFromCheckout?: (sql: any, order: any, paymentStatus: 'paid' | 'deposit_paid', gatewayTxnId: string) => Promise<{ status: 'inserted' | 'duplicate' | 'out_of_stock'; orderRow?: any }>;
}): Promise<{
  verified: boolean;
  paid: boolean;
  alreadyPaid?: boolean;
  pending: boolean;
  ignored?: boolean;
  deferredFromGet?: boolean;
  shouldNotifyPostPayment?: boolean;
  materializedOrder?: any;
  pendingSnapshot?: any;
  orderNumber: string;
  gatewayTxnId: string;
  paidAmount?: number;
  error?: string;
}> {
  const cfg = resolvePaymentGatewayConfig(params.settings);
  const requestedProvider = String(params.provider || '').trim().toLowerCase();
  if (cfg.provider !== 'none' && requestedProvider && requestedProvider !== cfg.provider) {
    await recordOperationalAlert(params.sql, {
      severity: 'warn',
      source: 'paymentGateway.providerMismatch',
      message: `رفض إشعار لمزود دفع غير مطابق للإعداد النشط (${requestedProvider} != ${cfg.provider}).`
    });
    return { verified: false, paid: false, pending: false, orderNumber: '', gatewayTxnId: '', error: 'Provider mismatch' };
  }
  const provider = requestedProvider || (cfg.provider !== 'none' ? cfg.provider : '');

  let verified = false;
  let paid = false;
  let pending = false;
  let orderNumber = '';
  let gatewayTxnId = '';
  let paymobOrderId = '';
  let callbackIntegrationId = '';
  let callbackCurrency = 'EGP';
  let gatewayPaidAmount: number | null = null;

  if (provider === 'kashier') {
    if (params.method === 'POST' && params.body?.data) {
      const headerSig = String(params.headers?.['x-kashier-signature'] || '');
      verified = verifyKashierWebhookSignature(params.body, headerSig, cfg.apiKey);
      const d = params.body.data;
      orderNumber = String(d.merchantOrderId || '').trim();
      gatewayTxnId = String(d.transactionId || d.kashierOrderId || '').trim();
      callbackCurrency = String(d.currency || 'EGP').trim().toUpperCase();
      const rawAmt = Number(d.amount);
      if (Number.isFinite(rawAmt) && rawAmt > 0) gatewayPaidAmount = rawAmt;
      const status = String(d.status || '').toUpperCase();
      paid = verified && status === 'SUCCESS' && callbackCurrency === 'EGP';
      pending = verified && status === 'PENDING';
    } else {
      verified = verifyKashierRedirectSignature(params.query, cfg.apiKey);
      orderNumber = String(params.query?.merchantOrderId || '').trim();
      gatewayTxnId = String(params.query?.transactionId || params.query?.orderReference || '').trim();
      callbackCurrency = String(params.query?.currency || 'EGP').trim().toUpperCase();
      const rawAmt = Number(params.query?.amount);
      if (Number.isFinite(rawAmt) && rawAmt > 0) gatewayPaidAmount = rawAmt;
      const status = String(params.query?.paymentStatus || '').toUpperCase();
      paid = verified && status === 'SUCCESS' && callbackCurrency === 'EGP';
      pending = verified && status === 'PENDING';
    }
  } else if (provider === 'paymob') {
    if (params.method === 'POST' && params.body?.type && String(params.body.type).trim().toUpperCase() !== 'TRANSACTION') {
      return {
        verified: false,
        paid: false,
        pending: false,
        ignored: true,
        orderNumber: '',
        gatewayTxnId: '',
        error: 'Ignored non-transaction event'
      };
    }
    const hmacVal = String(params.query?.hmac || params.body?.hmac || '').trim();
    if (params.method === 'GET' && params.query?.hmac) {
      const normalizedObj = {
        amount_cents: params.query.amount_cents,
        created_at: params.query.created_at,
        currency: params.query.currency,
        error_occured: params.query.error_occured,
        has_parent_transaction: params.query.has_parent_transaction,
        id: params.query.id,
        integration_id: params.query.integration_id,
        is_3d_secure: params.query.is_3d_secure,
        is_auth: params.query.is_auth,
        is_capture: params.query.is_capture,
        is_refunded: params.query.is_refunded,
        is_standalone_payment: params.query.is_standalone_payment,
        is_voided: params.query.is_voided,
        order: { id: params.query['order'] || params.query['order.id'] },
        owner: params.query.owner,
        pending: params.query.pending,
        source_data: {
          pan: params.query['source_data.pan'],
          sub_type: params.query['source_data.sub_type'],
          type: params.query['source_data.type']
        },
        success: params.query.success
      };
      verified = verifyPaymobHmac(normalizedObj, hmacVal, cfg.hmacSecret);
      orderNumber = String(params.query.merchant_order_id || params.query.special_reference || '').trim();
      gatewayTxnId = String(params.query.id || '').trim();
      paymobOrderId = String(normalizedObj.order.id || '').trim();
      callbackIntegrationId = String(params.query.integration_id || '').trim();
      callbackCurrency = String(params.query.currency || '').trim().toUpperCase();
      const rawCents = Number(params.query.amount_cents);
      if (Number.isFinite(rawCents) && rawCents > 0) gatewayPaidAmount = rawCents / 100;

      const isSuccess = parsePaymobBool(params.query.success);
      const isPending = parsePaymobBool(params.query.pending);
      const isError = parsePaymobBool(params.query.error_occured);
      const isVoided = parsePaymobBool(params.query.is_voided);
      const isRefunded = parsePaymobBool(params.query.is_refunded);
      const isAuth = parsePaymobBool(params.query.is_auth);
      const isCapture = parsePaymobBool(params.query.is_capture);
      const currencyOk = callbackCurrency === 'EGP';

      paid = verified && isSuccess && !isPending && !isError && !isVoided && !isRefunded && (!isAuth || isCapture) && currencyOk;
      pending = verified && isPending && !isError && !isVoided && !isRefunded;
    } else {
      const obj = params.method === 'POST' ? (params.body?.obj || params.body) : params.query;
      if (obj && typeof obj === 'object') {
        verified = verifyPaymobHmac(obj, hmacVal, cfg.hmacSecret);
        orderNumber = String(obj?.order?.merchant_order_id || obj?.special_reference || '').trim();
        gatewayTxnId = String(obj?.id || '').trim();
        paymobOrderId = String(obj?.order?.id || '').trim();
        callbackIntegrationId = String(obj?.integration_id || '').trim();
        callbackCurrency = String(obj?.currency || '').trim().toUpperCase();
        const rawCents = Number(obj?.amount_cents);
        if (Number.isFinite(rawCents) && rawCents > 0) gatewayPaidAmount = rawCents / 100;

        const isSuccess = parsePaymobBool(obj?.success);
        const isPending = parsePaymobBool(obj?.pending);
        const isError = parsePaymobBool(obj?.error_occured);
        const isVoided = parsePaymobBool(obj?.is_voided);
        const isRefunded = parsePaymobBool(obj?.is_refunded);
        const isAuth = parsePaymobBool(obj?.is_auth);
        const isCapture = parsePaymobBool(obj?.is_capture);
        const currencyOk = callbackCurrency === 'EGP';

        paid = verified && isSuccess && !isPending && !isError && !isVoided && !isRefunded && (!isAuth || isCapture) && currencyOk;
        pending = verified && isPending && !isError && !isVoided && !isRefunded;
      }
    }
  } else {
    return { verified: false, paid: false, pending: false, orderNumber: '', gatewayTxnId: '', error: 'Unsupported provider' };
  }

  if (!verified || !orderNumber) {
    await recordOperationalAlert(params.sql, {
      severity: 'warn',
      source: 'paymentGateway.callbackSignature',
      message: `فشل التحقق من توقيع بوابة الدفع (${provider}).`,
      orderNumber,
      gatewayTxnId
    });
    return { verified, paid: false, pending: false, orderNumber, gatewayTxnId, error: 'Signature verification failed' };
  }

  await ensurePaymentTransactionsTable(params.sql).catch(() => {});

  // For Paymob: bind HMAC-signed `order.id` (`intention_order_id`) to our stored transaction row
  // to defeat unsigned `merchant_order_id` Order-Swap attacks!
  if (provider === 'paymob') {
    const allowedIds = new Set(
      [cfg.cardIntegrationId, cfg.walletIntegrationId].map(v => String(v || '').trim()).filter(Boolean)
    );
    if (allowedIds.size > 0 && callbackIntegrationId && !allowedIds.has(callbackIntegrationId)) {
      await recordOperationalAlert(params.sql, {
        severity: 'critical',
        source: 'paymentGateway.integrationIdMismatch',
        message: `محاولة تأكيد دفع بـ Integration ID غير معتمد (${callbackIntegrationId}) للطلب #${orderNumber}.`,
        orderNumber,
        gatewayTxnId,
        settings: params.settings,
        notifyAdmin: true
      });
      return { verified: false, paid: false, pending: false, orderNumber, gatewayTxnId, error: 'Integration ID mismatch' };
    }

    if (paymobOrderId) {
      const boundRows = await params.sql`
        SELECT order_number, payment_method, status
        FROM payment_transactions
        WHERE provider = 'paymob' AND intention_order_id = ${paymobOrderId}
        ORDER BY created_at DESC
        LIMIT 1;
      `.catch(() => []);
      const bound = boundRows?.[0];
      if (bound?.order_number) {
        if (bound.order_number.toUpperCase() !== orderNumber.toUpperCase()) {
          await recordOperationalAlert(params.sql, {
            severity: 'critical',
            source: 'paymentGateway.orderSwapAttempt',
            message: `رصد محاولة تزوير/استبدال رقم الطلب! Paymob order.id=${paymobOrderId} يخص الطلب #${bound.order_number} ولكن الإشعار أشار إلى #${orderNumber}.`,
            orderNumber: bound.order_number,
            gatewayTxnId,
            metadata: { paymobOrderId, claimedOrderNumber: orderNumber },
            settings: params.settings,
            notifyAdmin: true
          });
          return { verified: false, paid: false, pending: false, orderNumber, gatewayTxnId, error: 'Order binding mismatch' };
        }
        orderNumber = String(bound.order_number);
        const boundMethod = normalizeGatewayMethod(bound.payment_method);
        if (
          paid &&
          callbackIntegrationId &&
          ((boundMethod === 'card' && cfg.cardIntegrationId && callbackIntegrationId !== cfg.cardIntegrationId) ||
            (boundMethod === 'wallet' && cfg.walletIntegrationId && callbackIntegrationId !== cfg.walletIntegrationId))
        ) {
          await recordOperationalAlert(params.sql, {
            severity: 'critical',
            source: 'paymentGateway.methodIntegrationMismatch',
            message: `تعارض وسيلة الدفع في إشعار Paymob للطلب #${orderNumber}: ${boundMethod} vs integration_id=${callbackIntegrationId}.`,
            orderNumber,
            gatewayTxnId,
            settings: params.settings,
            notifyAdmin: true
          });
          return { verified: false, paid: false, pending: false, orderNumber, gatewayTxnId, error: 'Payment method integration mismatch' };
        }
      }
    }
  }

  // Prevent replaying the SAME gateway transaction ID to mark a DIFFERENT order as paid.
  if (paid && gatewayTxnId) {
    const replayRows = await params.sql`
      SELECT order_number
      FROM payment_transactions
      WHERE provider = ${provider}
        AND gateway_txn_id = ${gatewayTxnId}
        AND status = 'paid'
        AND upper(order_number) <> ${orderNumber.toUpperCase()}
      LIMIT 1;
    `.catch(() => []);
    if (replayRows?.[0]?.order_number) {
      await recordOperationalAlert(params.sql, {
        severity: 'critical',
        source: 'paymentGateway.txnReplayAttempt',
        message: `رصد محاولة إعادة استخدام رقم معاملة مدفوعة (${gatewayTxnId}) من الطلب #${replayRows[0].order_number} للطلب #${orderNumber}!`,
        orderNumber,
        gatewayTxnId,
        metadata: { originalOrderNumber: replayRows[0].order_number, provider },
        settings: params.settings,
        notifyAdmin: true
      });
      return { verified: false, paid: false, pending: false, orderNumber, gatewayTxnId, error: 'Transaction replay blocked' };
    }
  }

  const sanitizedCallbackPayload = sanitizeRawGatewayPayload(params.method === 'POST' ? params.body : params.query);
  const txStatus = paid ? 'paid' : pending ? 'pending' : 'failed';

  // For non-paid callbacks, update transaction & pending checkout state WITHOUT ever downgrading an already-'paid' record.
  if (!paid) {
    await params.sql`
      UPDATE payment_transactions
      SET status = ${txStatus},
          gateway_txn_id = COALESCE(NULLIF(${gatewayTxnId}, ''), gateway_txn_id),
          gateway_reference = COALESCE(NULLIF(${gatewayTxnId}, ''), gateway_reference),
          raw_payload = ${JSON.stringify(sanitizedCallbackPayload)}::jsonb,
          updated_at = NOW()
      WHERE upper(order_number) = ${orderNumber.toUpperCase()}
        AND status <> 'paid';
    `.catch(err => {
      void recordOperationalAlert(params.sql, {
        severity: 'error',
        source: 'paymentGateway.updateTransaction',
        message: String(err?.message || err),
        orderNumber,
        gatewayTxnId
      });
    });
    if (txStatus === 'failed') {
      await params.sql`
        UPDATE pending_checkouts
        SET status = 'failed',
            gateway_txn_id = COALESCE(NULLIF(${gatewayTxnId}, ''), gateway_txn_id),
            updated_at = NOW()
        WHERE upper(order_number) = ${orderNumber.toUpperCase()}
          AND status <> 'paid';
      `.catch(() => {});
    }
    return { verified: true, paid: false, pending, orderNumber, gatewayTxnId };
  }

  // Validate expected order amount & state BEFORE flipping orders.payment_status to 'paid' (eliminates TOCTOU window!).
  const preCheckRows = await params.sql`
    SELECT id, order_number, status, payment_status, total, notes
    FROM orders
    WHERE upper(order_number) = ${orderNumber.toUpperCase()}
    LIMIT 1;
  `.catch(() => []);
  const preOrder = Array.isArray(preCheckRows) ? preCheckRows[0] : undefined;

  const dispatchDeferredPostPaymentSideEffects = async (
    orderRow: any,
    snapshot: any,
    expectedTotal: number,
    isDeposit: boolean
  ) => {
    let storeHelpers: any = null;
    try {
      storeHelpers = await import('./store.js');
    } catch {
      storeHelpers = null;
    }
    const ord = storeHelpers?.mapRowToOrder ? storeHelpers.mapRowToOrder(orderRow) : (snapshot || orderRow);
    const crm = resolveCrmConfig(params.settings);
    if (params.settings?.meta_capi_enabled !== false) {
      await Promise.race([
        sendMetaConversionEvent({
          pixelId: params.settings?.meta_pixel_id,
          eventName: 'Purchase',
          eventId: ord.order_number || orderNumber,
          value: expectedTotal,
          orderNumber: ord.order_number || orderNumber,
          phone: ord.customer_whatsapp || ord.customer_phone,
          email: ord.customer_email,
          city: ord.city || ord.governorate,
          country: 'eg',
          externalId: ord.user_id || ord.customer_id || undefined,
          contentIds: Array.isArray(ord.items) ? ord.items.map((i: any) => String(i?.product?.id || '')).filter(Boolean) : []
        }),
        new Promise(resolve => setTimeout(resolve, 2000))
      ]).catch(() => {});
    }
    if (crm.configured) {
      const dispatch = params.dispatchWhatsApp || dispatchWhatsAppViaCrm;
      const tasks: Promise<any>[] = [];
      const customerPhone = ord.customer_whatsapp || ord.customer_phone;
      if (crm.shouldAutoSend('order_confirmed') && customerPhone) {
        tasks.push(
          dispatch(params.sql, {
            recipient: customerPhone,
            text: buildServerOrderWhatsAppMessage('order_confirmed', ord, params.settings),
            type: 'order_confirmed',
            orderId: ord.id,
            orderNumber: ord.order_number,
            settings: params.settings
          }).catch(err => {
            void recordOperationalAlert(params.sql, {
              severity: 'warn',
              source: 'paymentGateway.dispatchOrderConfirmed',
              message: String(err?.message || err),
              orderNumber,
              gatewayTxnId
            });
          })
        );
      }
      if (crm.shouldAutoSend('payment_verified') && customerPhone) {
        tasks.push(
          dispatch(params.sql, {
            recipient: customerPhone,
            text: buildServerOrderWhatsAppMessage('payment_verified', ord, params.settings),
            type: 'payment_verified',
            orderId: ord.id,
            orderNumber: ord.order_number,
            settings: params.settings
          }).catch(err => {
            void recordOperationalAlert(params.sql, {
              severity: 'error',
              source: 'paymentGateway.dispatchWhatsApp',
              message: String(err?.message || err),
              orderNumber,
              gatewayTxnId
            });
          })
        );
      }
      if (crm.shouldAutoSend('admin_new_order') && crm.adminAlertRecipients.length) {
        const adminMsg = buildServerOrderWhatsAppMessage('admin_new_order', { ...ord, payment_status: isDeposit ? 'deposit_paid' : 'paid' }, params.settings);
        for (const adminPhone of crm.adminAlertRecipients) {
          tasks.push(
            dispatch(params.sql, {
              recipient: adminPhone,
              text: adminMsg,
              type: 'admin_new_order',
              orderId: ord.id,
              orderNumber: ord.order_number,
              settings: params.settings
            }).catch(err => {
              void recordOperationalAlert(params.sql, {
                severity: 'warn',
                source: 'paymentGateway.dispatchAdminNewOrder',
                message: String(err?.message || err),
                orderNumber,
                gatewayTxnId
              });
            })
          );
        }
      }
      if (tasks.length) await Promise.allSettled(tasks);
    }
  };

  if (preOrder) {
    if (['paid', 'deposit_paid', 'verified'].includes(preOrder.payment_status)) {
      // If GET redirect materialized the order first, let the arriving POST webhook fire deferred notifications once.
      if (params.method === 'POST') {
        const claimedRows = await params.sql`
          UPDATE pending_checkouts
          SET notifications_sent = true, updated_at = NOW()
          WHERE upper(order_number) = ${orderNumber.toUpperCase()}
            AND notifications_sent = false
          RETURNING *;
        `.catch(() => []);
        const claimedPc = Array.isArray(claimedRows) ? claimedRows[0] : undefined;
        if (claimedPc) {
          const snap = typeof claimedPc.order_payload === 'string'
            ? (() => { try { return JSON.parse(claimedPc.order_payload); } catch { return null; } })()
            : claimedPc.order_payload;
          const isDep = preOrder.payment_status === 'deposit_paid' || claimedPc.payment_scope === 'deposit';
          const expTotal = isDep && Number(claimedPc.deposit_amount) > 0 ? Number(claimedPc.deposit_amount) : Number(preOrder.total || claimedPc.total || 0);
          await dispatchDeferredPostPaymentSideEffects(preOrder, snap, expTotal, isDep);
          return {
            verified: true,
            paid: true,
            alreadyPaid: false,
            shouldNotifyPostPayment: true,
            materializedOrder: preOrder,
            pendingSnapshot: snap,
            pending: false,
            orderNumber: preOrder.order_number || orderNumber,
            gatewayTxnId,
            paidAmount: gatewayPaidAmount ?? expTotal
          };
        }
      }
      return {
        verified: true,
        paid: true,
        alreadyPaid: true,
        pending: false,
        orderNumber: preOrder.order_number || orderNumber,
        gatewayTxnId,
        paidAmount: gatewayPaidAmount ?? undefined
      };
    }
    if (preOrder.status === 'cancelled') {
      await recordOperationalAlert(params.sql, {
        severity: 'critical',
        source: 'paymentGateway.paidWithoutActiveOrder',
        message: `دفعة ناجحة عبر ${provider} بقيمة ${gatewayPaidAmount ?? '؟'} ج.م للطلب الملغي #${orderNumber} (${preOrder.status})! يرجى المراجعة والرد.`,
        orderNumber,
        gatewayTxnId,
        metadata: { provider, gatewayPaidAmount, existingStatus: preOrder.status },
        settings: params.settings,
        notifyAdmin: true
      });
      return { verified: true, paid: false, pending: false, orderNumber, gatewayTxnId, error: 'Order is cancelled' };
    }

    const preExpectedTotal = getExpectedOrderAmount(preOrder);
    if (
      gatewayPaidAmount !== null &&
      Number.isFinite(preExpectedTotal) &&
      preExpectedTotal > 0 &&
      Math.round(gatewayPaidAmount * 100) + 1 < Math.round(preExpectedTotal * 100)
    ) {
      await params.sql`
        UPDATE payment_transactions
        SET status = 'failed',
            gateway_txn_id = COALESCE(NULLIF(${gatewayTxnId}, ''), gateway_txn_id),
            raw_payload = ${JSON.stringify(sanitizedCallbackPayload)}::jsonb,
            updated_at = NOW()
        WHERE upper(order_number) = ${orderNumber.toUpperCase()}
          AND status <> 'paid';
      `.catch(() => {});
      await recordOperationalAlert(params.sql, {
        severity: 'critical',
        source: 'paymentGateway.amountMismatch',
        message: `تعارض مبلغ الدفع! المدفوع في ${provider}: ${gatewayPaidAmount} ج.م بينما قيمة الطلب ${preExpectedTotal} ج.م.`,
        orderNumber,
        gatewayTxnId,
        metadata: { gatewayPaidAmount, expectedTotal: preExpectedTotal, provider },
        settings: params.settings,
        notifyAdmin: true
      });
      return {
        verified: true,
        paid: false,
        pending: false,
        orderNumber,
        gatewayTxnId,
        error: 'Paid amount mismatch'
      };
    }
    if (
      gatewayPaidAmount !== null &&
      Number.isFinite(preExpectedTotal) &&
      preExpectedTotal > 0 &&
      gatewayPaidAmount > preExpectedTotal + 1
    ) {
      void recordOperationalAlert(params.sql, {
        severity: 'warn',
        source: 'paymentGateway.overpayment',
        message: `زيادة في مبلغ الدفع عبر ${provider}: المدفوع ${gatewayPaidAmount} ج.م مقابل ${preExpectedTotal} ج.م للطلب #${orderNumber}.`,
        orderNumber,
        gatewayTxnId,
        metadata: { gatewayPaidAmount, expectedTotal: preExpectedTotal, provider },
        settings: params.settings,
        notifyAdmin: true
      });
    }
  }

  // No row in orders yet — check deferred pending_checkouts (new Paymob flow: order + stock happen ONLY after payment!).
  if (!preOrder) {
    const pcRows = await params.sql`
      SELECT id, order_id, order_number, customer_id, customer_phone, customer_email,
             payment_method, payment_scope, deposit_amount, total, order_payload, status, notifications_sent
      FROM pending_checkouts
      WHERE upper(order_number) = ${orderNumber.toUpperCase()}
      LIMIT 1;
    `.catch(() => []);
    const pcRow = Array.isArray(pcRows) ? pcRows[0] : undefined;
    if (pcRow) {
      const isDepositPc = pcRow.payment_scope === 'deposit' && Number(pcRow.deposit_amount) > 0 && Number(pcRow.deposit_amount) < Number(pcRow.total || 0);
      const expectedPcTotal = isDepositPc ? Number(pcRow.deposit_amount) : Number(pcRow.total || 0);
      if (
        gatewayPaidAmount !== null &&
        Number.isFinite(expectedPcTotal) &&
        expectedPcTotal > 0 &&
        Math.round(gatewayPaidAmount * 100) + 1 < Math.round(expectedPcTotal * 100)
      ) {
        await params.sql`
          UPDATE payment_transactions
          SET status = 'failed',
              gateway_txn_id = COALESCE(NULLIF(${gatewayTxnId}, ''), gateway_txn_id),
              raw_payload = ${JSON.stringify(sanitizedCallbackPayload)}::jsonb,
              updated_at = NOW()
          WHERE upper(order_number) = ${orderNumber.toUpperCase()}
            AND status <> 'paid';
        `.catch(() => {});
        await params.sql`
          UPDATE pending_checkouts
          SET status = 'failed', gateway_txn_id = COALESCE(NULLIF(${gatewayTxnId}, ''), gateway_txn_id), updated_at = NOW()
          WHERE id = ${pcRow.id} AND status <> 'paid';
        `.catch(() => {});
        await recordOperationalAlert(params.sql, {
          severity: 'critical',
          source: 'paymentGateway.amountMismatch',
          message: `تعارض مبلغ الدفع! المدفوع في ${provider}: ${gatewayPaidAmount} ج.م بينما قيمة الطلب ${expectedPcTotal} ج.م.`,
          orderNumber,
          gatewayTxnId,
          metadata: { gatewayPaidAmount, expectedTotal: expectedPcTotal, provider },
          settings: params.settings,
          notifyAdmin: true
        });
        return { verified: true, paid: false, pending: false, orderNumber, gatewayTxnId, error: 'Paid amount mismatch' };
      }
      if (
        gatewayPaidAmount !== null &&
        Number.isFinite(expectedPcTotal) &&
        expectedPcTotal > 0 &&
        gatewayPaidAmount > expectedPcTotal + 1
      ) {
        void recordOperationalAlert(params.sql, {
          severity: 'warn',
          source: 'paymentGateway.overpayment',
          message: `زيادة في مبلغ الدفع عبر ${provider}: المدفوع ${gatewayPaidAmount} ج.م مقابل ${expectedPcTotal} ج.م للطلب #${orderNumber}.`,
          orderNumber,
          gatewayTxnId,
          metadata: { gatewayPaidAmount, expectedTotal: expectedPcTotal, provider },
          settings: params.settings,
          notifyAdmin: true
        });
      }

      const snapshotOrder = typeof pcRow.order_payload === 'string'
        ? (() => { try { return JSON.parse(pcRow.order_payload); } catch { return null; } })()
        : pcRow.order_payload;
      if (!snapshotOrder || !Array.isArray(snapshotOrder.items)) {
        await recordOperationalAlert(params.sql, {
          severity: 'critical',
          source: 'paymentGateway.invalidPendingSnapshot',
          message: `دفعة ناجحة للطلب #${orderNumber} لكن بيانات السلة في pending_checkouts غير صالحة!`,
          orderNumber,
          gatewayTxnId,
          settings: params.settings,
          notifyAdmin: true
        });
        return { verified: true, paid: false, pending: false, orderNumber, gatewayTxnId, error: 'Invalid pending checkout payload' };
      }

      let savePaidFn = params.savePaidOrderFromCheckout;
      if (!savePaidFn) {
        const orderWrites = await import('./orderWrites.js');
        savePaidFn = orderWrites.savePaidOrderFromCheckout;
      }
      const targetPaidStatus: 'paid' | 'deposit_paid' = isDepositPc ? 'deposit_paid' : 'paid';
      const mat = await savePaidFn(params.sql, snapshotOrder, targetPaidStatus, gatewayTxnId);

      await params.sql`
        UPDATE pending_checkouts
        SET status = 'paid',
            gateway_txn_id = COALESCE(NULLIF(${gatewayTxnId}, ''), gateway_txn_id),
            completed_at = COALESCE(completed_at, NOW()),
            updated_at = NOW()
        WHERE id = ${pcRow.id};
      `.catch(() => {});

      await params.sql`
        UPDATE payment_transactions
        SET status = 'paid',
            gateway_txn_id = COALESCE(NULLIF(${gatewayTxnId}, ''), gateway_txn_id),
            gateway_reference = COALESCE(NULLIF(${gatewayTxnId}, ''), gateway_reference),
            checkout_url = NULL,
            raw_payload = ${JSON.stringify(sanitizedCallbackPayload)}::jsonb,
            updated_at = NOW()
        WHERE upper(order_number) = ${orderNumber.toUpperCase()}
          AND status <> 'paid';
      `.catch(err => {
        void recordOperationalAlert(params.sql, {
          severity: 'error',
          source: 'paymentGateway.updateTransaction',
          message: String(err?.message || err),
          orderNumber,
          gatewayTxnId
        });
      });

      const orderRow = mat.orderRow || snapshotOrder;
      if (mat.status === 'out_of_stock') {
        await recordOperationalAlert(params.sql, {
          severity: 'critical',
          source: 'paymentGateway.paidOutOfStock',
          message: `تنبيه عاجل: دفعة ناجحة عبر ${provider} بقيمة ${gatewayPaidAmount ?? expectedPcTotal} ج.م للطلب #${orderNumber} ولكن المخزون نفد أو تم إخفاء المنتج أثناء الدفع! تم حفظ الطلب للمراجعة.`,
          orderNumber,
          gatewayTxnId,
          settings: params.settings,
          notifyAdmin: true
        });
      }

      if (mat.status === 'inserted' || mat.status === 'out_of_stock') {
        // Coupon & loyalty points finalize atomically once the paid order is created.
        if (snapshotOrder.coupon_code && typeof params.sql?.query === 'function') {
          const couponKey = String(snapshotOrder.coupon_code).trim().toUpperCase();
          const redeemer = String(pcRow.customer_id || pcRow.customer_email || pcRow.customer_phone || 'customer').trim();
          await params.sql.query(
            `INSERT INTO coupon_redemptions (coupon_code, redeemer_key, order_id, order_number)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (coupon_code, redeemer_key) DO NOTHING`,
            [couponKey, redeemer, String(orderRow.id || pcRow.order_id), String(orderRow.order_number || orderNumber)]
          ).catch(() => {});
          if (Array.isArray(params.settings?.coupons)) {
            try {
              const storeMod = await import('./store.js');
              if (storeMod?.neonDb?.updateStoreSettings) {
                const nextCoupons = params.settings.coupons.map((cp: any) =>
                  String(cp?.code || '').trim().toUpperCase() === couponKey
                    ? { ...cp, used_by: Array.from(new Set([...(Array.isArray(cp.used_by) ? cp.used_by : []), redeemer])) }
                    : cp
                );
                await storeMod.neonDb.updateStoreSettings({ ...params.settings, coupons: nextCoupons }).catch(() => {});
              }
            } catch {}
          }
        }
        try {
          const ptsMod = await import('../lib/points.js');
          const pCfg = ptsMod.resolvePointsSettings(params.settings);
          const customerUserId = String(pcRow.customer_id || '').trim();
          if (customerUserId && Number(snapshotOrder.points_redeemed || 0) > 0) {
            await ptsMod.redeemPointsFifo(params.sql, {
              userId: customerUserId,
              pointsToRedeem: Number(snapshotOrder.points_redeemed),
              orderNumber: String(orderRow.order_number || orderNumber)
            }).catch(() => {});
          }
          if (customerUserId && pCfg.enabled && pCfg.award_order_on === 'order_placed' && Number(snapshotOrder.points_earned || 0) > 0) {
            await ptsMod.grantPoints(params.sql, {
              userId: customerUserId,
              points: Number(snapshotOrder.points_earned),
              source: 'order_reward',
              referenceId: String(orderRow.order_number || orderNumber),
              note: `نقاط مكافأة على الطلب #${orderRow.order_number || orderNumber} (+${snapshotOrder.points_earned} نقطة)`,
              expiryMonths: pCfg.expiry_months
            }).catch(() => {});
          }
        } catch {}
        try {
          const storeMod = await import('./store.js');
          if (storeMod?.logAudit) {
            await storeMod.logAudit({
              actorName: `Gateway (${provider})`,
              action: 'PAYMENT_VERIFIED_GATEWAY',
              entity: 'order',
              entityId: String(orderRow.order_number || orderNumber),
              after: { payment_status: targetPaidStatus, gatewayTxnId, provider, amount: gatewayPaidAmount ?? expectedPcTotal, deferred: true }
            }).catch(() => {});
          }
        } catch {}
      }

      // Only POST webhook runs external HTTP notifications (WhatsApp, Meta CAPI, Print Push, ERP, Sahl Desktop),
      // so the customer's GET redirect returns instantly!
      let claimedNotify = false;
      if (params.method === 'POST') {
        const claimed = await params.sql`
          UPDATE pending_checkouts
          SET notifications_sent = true, updated_at = NOW()
          WHERE id = ${pcRow.id} AND notifications_sent = false
          RETURNING id;
        `.catch(() => []);
        claimedNotify = Array.isArray(claimed) && claimed.length > 0;
        if (claimedNotify) {
          await dispatchDeferredPostPaymentSideEffects(orderRow, snapshotOrder, expectedPcTotal, isDepositPc);
        }
      }

      return {
        verified: true,
        paid: true,
        alreadyPaid: mat.status === 'duplicate' && !claimedNotify,
        deferredFromGet: params.method === 'GET',
        shouldNotifyPostPayment: claimedNotify,
        materializedOrder: orderRow,
        pendingSnapshot: snapshotOrder,
        pending: false,
        orderNumber: String(orderRow.order_number || orderNumber),
        gatewayTxnId,
        paidAmount: gatewayPaidAmount ?? expectedPcTotal
      };
    }
  }

  // Atomically mark order paid only if not already paid/deposit_paid/verified and not cancelled.
  const rows = await params.sql`
    UPDATE orders
    SET payment_status = CASE
          WHEN notes LIKE '%"payment_scope":"deposit"%' THEN 'deposit_paid'
          ELSE 'paid'
        END,
        payment_reference = COALESCE(NULLIF(${gatewayTxnId}, ''), payment_reference),
        status = CASE WHEN status = 'pending' THEN 'confirmed' ELSE status END,
        updated_at = NOW()
    WHERE upper(order_number) = ${orderNumber.toUpperCase()}
      AND payment_status NOT IN ('paid', 'deposit_paid', 'verified')
      AND status <> 'cancelled'
    RETURNING *;
  `;
  const updatedOrder = rows[0];
  if (updatedOrder) {
    const expectedTotal = getExpectedOrderAmount(updatedOrder);
    if (
      gatewayPaidAmount !== null &&
      Number.isFinite(expectedTotal) &&
      expectedTotal > 0 &&
      Math.round(gatewayPaidAmount * 100) + 1 < Math.round(expectedTotal * 100)
    ) {
      await params.sql`
        UPDATE orders
        SET payment_status = 'unpaid',
            status = CASE WHEN status = 'confirmed' THEN 'pending' ELSE status END,
            updated_at = NOW()
        WHERE id = ${updatedOrder.id};
      `.catch(() => {});
      await params.sql`
        UPDATE payment_transactions
        SET status = 'failed', updated_at = NOW()
        WHERE upper(order_number) = ${orderNumber.toUpperCase()}
          AND status <> 'paid';
      `.catch(() => {});
      await recordOperationalAlert(params.sql, {
        severity: 'critical',
        source: 'paymentGateway.amountMismatch',
        message: `تعارض مبلغ الدفع! المدفوع في ${provider}: ${gatewayPaidAmount} ج.م بينما قيمة الطلب ${expectedTotal} ج.م.`,
        orderNumber,
        gatewayTxnId,
        metadata: { gatewayPaidAmount, expectedTotal, provider },
        settings: params.settings,
        notifyAdmin: true
      });
      return {
        verified: true,
        paid: false,
        pending: false,
        orderNumber,
        gatewayTxnId,
        error: 'Paid amount mismatch'
      };
    }

    await params.sql`
      UPDATE payment_transactions
      SET status = 'paid',
          gateway_txn_id = COALESCE(NULLIF(${gatewayTxnId}, ''), gateway_txn_id),
          gateway_reference = COALESCE(NULLIF(${gatewayTxnId}, ''), gateway_reference),
          checkout_url = NULL,
          raw_payload = ${JSON.stringify(sanitizedCallbackPayload)}::jsonb,
          updated_at = NOW()
      WHERE upper(order_number) = ${orderNumber.toUpperCase()}
        AND status <> 'paid';
    `.catch(err => {
      void recordOperationalAlert(params.sql, {
        severity: 'error',
        source: 'paymentGateway.updateTransaction',
        message: String(err?.message || err),
        orderNumber,
        gatewayTxnId
      });
    });

    let storeHelpers: any = null;
    try {
      storeHelpers = await import('./store.js');
    } catch {
      storeHelpers = null;
    }
    if (storeHelpers?.logAudit) {
      await storeHelpers.logAudit({
        actorName: `Gateway (${provider})`,
        action: 'PAYMENT_VERIFIED_GATEWAY',
        entity: 'order',
        entityId: orderNumber,
        after: { payment_status: updatedOrder.payment_status || 'paid', gatewayTxnId, provider, amount: gatewayPaidAmount }
      }).catch(err => {
        void recordOperationalAlert(params.sql, {
          severity: 'warn',
          source: 'paymentGateway.logAudit',
          message: String(err?.message || err),
          orderNumber,
          gatewayTxnId
        });
      });
    }

    const crm = resolveCrmConfig(params.settings);
    const ord = storeHelpers?.mapRowToOrder ? storeHelpers.mapRowToOrder(updatedOrder) : updatedOrder;
    if (params.settings?.meta_capi_enabled !== false) {
      await Promise.race([
        sendMetaConversionEvent({
          pixelId: params.settings?.meta_pixel_id,
          eventName: 'Purchase',
          eventId: ord.order_number || orderNumber,
          value: expectedTotal,
          orderNumber: ord.order_number || orderNumber,
          phone: ord.customer_whatsapp || ord.customer_phone,
          email: ord.customer_email,
          city: ord.city || ord.governorate,
          country: 'eg',
          externalId: ord.user_id || ord.customer_id || undefined,
          contentIds: Array.isArray(ord.items) ? ord.items.map((i: any) => String(i?.product?.id || '')).filter(Boolean) : []
        }),
        new Promise(resolve => setTimeout(resolve, 2000))
      ]).catch(() => {});
    }
    if (crm.configured && crm.shouldAutoSend('payment_verified') && (ord.customer_whatsapp || ord.customer_phone)) {
      const dispatch = params.dispatchWhatsApp || dispatchWhatsAppViaCrm;
      await dispatch(params.sql, {
        recipient: ord.customer_whatsapp || ord.customer_phone,
        text: buildServerOrderWhatsAppMessage('payment_verified', ord, params.settings),
        type: 'payment_verified',
        orderId: ord.id,
        orderNumber: ord.order_number,
        settings: params.settings
      }).catch(err => {
        void recordOperationalAlert(params.sql, {
          severity: 'error',
          source: 'paymentGateway.dispatchWhatsApp',
          message: String(err?.message || err),
          orderNumber,
          gatewayTxnId
        });
      });
    }

    return {
      verified: true,
      paid: true,
      alreadyPaid: false,
      pending: false,
      orderNumber: updatedOrder.order_number || orderNumber,
      gatewayTxnId,
      paidAmount: gatewayPaidAmount ?? expectedTotal
    };
  }

  // No row updated — check whether it was already paid (duplicate callback) or missing/cancelled.
  const existingCheck = await params.sql`
    SELECT id, status, payment_status, total
    FROM orders
    WHERE upper(order_number) = ${orderNumber.toUpperCase()}
    LIMIT 1;
  `.catch(() => []);
  const found = existingCheck?.[0];
  if (found && ['paid', 'deposit_paid', 'verified'].includes(found.payment_status)) {
    return {
      verified: true,
      paid: true,
      alreadyPaid: true,
      pending: false,
      orderNumber,
      gatewayTxnId,
      paidAmount: gatewayPaidAmount ?? undefined
    };
  }
  if (!found || found.status === 'cancelled') {
    await recordOperationalAlert(params.sql, {
      severity: 'critical',
      source: 'paymentGateway.paidWithoutActiveOrder',
      message: !found
        ? `دفعة ناجحة عبر ${provider} بقيمة ${gatewayPaidAmount ?? '؟'} ج.م للطلب #${orderNumber} ولكن الطلب غير مسجل في قاعدة البيانات!`
        : `دفعة ناجحة عبر ${provider} بقيمة ${gatewayPaidAmount ?? '؟'} ج.م للطلب الملغي #${orderNumber} (${found.status})! يرجى المراجعة والرد.`,
      orderNumber,
      gatewayTxnId,
      metadata: { provider, gatewayPaidAmount, existingStatus: found?.status || 'missing' },
      settings: params.settings,
      notifyAdmin: true
    });
  }

  return { verified: true, paid, pending, orderNumber, gatewayTxnId, paidAmount: gatewayPaidAmount ?? undefined };
}
