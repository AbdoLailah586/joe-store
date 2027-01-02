import { neonDb, mapRowToOrder, logAudit } from '../server/store.js';
import { database, currentUser, issueSession, endSession, endAllSessions, applyCors, sameOrigin, passwordHash, passwordMatches, pendingSecondFactor } from '../lib/session.js';
import { sendTransactionalEmail } from '../lib/mailer.js';
import { checkRateLimit, clearRateLimit, extractClientIp } from '../server/rateLimit.js';
import { generateTotpSecret, totpAuthUrl, verifyTotpCode } from '../lib/totp.js';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { canAccessSection, isFullAdmin, normalizePermissions, publicUser, OWNER_EMAIL } from '../lib/access.js';
import { escapeHtml, extractTrustedClientIp } from '../lib/security.js';
import { normalizePhone, buildPhoneCustomerEmail, decodeDeliveryNotes } from '../src/utils/deliveryAddress.js';
import {
  resolvePointsSettings,
  calculateOrderEarnedPoints,
  calculateServerPointsRedemption,
  grantPoints,
  grantWelcomeBonusPoints,
  getUserPointsSummary,
  redeemPointsFifo,
  reverseOrderPoints,
  getAdminPointsOverview,
  adminAdjustCustomerPoints
} from '../lib/points.js';
import { saveOrder, cancelOrder as cancelStoredOrder } from '../server/orderWrites.js';
import { buildServerOrderWhatsAppMessage, dispatchWhatsAppViaCrm, resolveCrmConfig } from '../server/whatsappCrm.js';
import {
  calculateServerShippingFee,
  validateAndComputeCouponDiscount,
  sanitizeUploadedImage,
  resolveDepositSettings,
  calculateServerDepositAmount
} from '../server/pricing.js';
import { recordOperationalAlert, fetchWithTimeout } from '../server/monitoring.js';
import { enqueueBackgroundJob, processPendingBackgroundJobs } from '../server/jobs.js';
import { sendMetaConversionEvent } from '../server/metaCapi.js';
import {
  stripPaymentSecrets,
  toPublicPaymentGatewayState,
  hasGatewaySettingsMetadata,
  shouldRouteOrderToGateway,
  createGatewayCheckoutSession,
  resolveRequestOrigin
} from '../server/paymentGateway.js';
import {
  BOT_SHIELD_HEADERS,
  buildBotChallengeJson,
  classifyIncomingBot
} from '../lib/botShield.js';
import {
  buildMediaObjectKey,
  normalizeMediaContentType,
  presignMediaPutUrl,
  resolveMediaConfig
} from '../lib/mediaStorage.js';
import {
  clearPrintDirtySignal,
  getPrintPushClientConfig,
  notifyPrintQueueChanged
} from '../server/printPush.js';
import {
  notifySahlErp,
  mapDbProductToErpSync
} from '../server/erpSync.js';
import {
  ensureSahlDesktopTables,
  normalizeReverseSyncTiming,
  resolveSahlSyncSettings,
  resolveBranches,
  resolveBranchForAgent,
  syncReverseWorkflowStepFlags,
  enqueueOrderToSahlDesktop,
  enqueueNewProductsToSahlDesktop,
  enqueueProductUpdatesToSahlDesktop,
  enqueueBarcodeUpdateToSahlDesktop,
  enqueueProductDeleteToSahlDesktop,
  enqueueSplitOrderToSahlDesktop,
  enqueueCancelToSahlDesktop,
  reconcileSahlDesktopHour,
  ingestSahlDesktopEvents,
  applySingleReverseEventToStore,
  recomputeProductStockFromBranches,
  syncOrderActionToBranchStockAndReplay,
  saveSahlItemAlias,
  resolveSahlCustomerAlias,
  createSahlBranchTransfer,
  confirmSahlBranchTransfer,
  getSahlSyncDashboardData,
  DEFAULT_SAHL_WORKFLOWS,
  SAHL_TOOL_CATALOG
} from '../server/sahlDesktop.js';

const fail = (status: number, message: string, code?: string) => Object.assign(new Error(message), {status, code});
const forbidden = () => fail(403,'هذا الإجراء غير متاح ضمن صلاحيات حسابك.');
let couponTableReadyPromise: Promise<void> | null = null;
async function ensureCouponRedemptionsTable(sql: any): Promise<void> {
  if (!sql?.query) return;
  if (!couponTableReadyPromise) {
    couponTableReadyPromise = sql.query(
      `CREATE TABLE IF NOT EXISTS coupon_redemptions (
         coupon_code TEXT NOT NULL,
         redeemer_key TEXT NOT NULL,
         order_id TEXT,
         order_number TEXT,
         created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
         PRIMARY KEY (coupon_code, redeemer_key)
       )`
    ).then(() => undefined).catch((err: any) => {
      couponTableReadyPromise = null;
      throw err;
    });
  }
  return couponTableReadyPromise;
}
const makePresetSvgAvatar = (bg1: string, bg2: string, accent: string, label: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs><rect width="120" height="120" rx="60" fill="url(#g)"/><circle cx="60" cy="45" r="20" fill="${accent}" opacity="0.92"/><path d="M26 106c5-20 19-30 34-30s29 10 34 30" fill="${accent}" opacity="0.92"/><text x="60" y="51" font-family="sans-serif" font-size="14" font-weight="bold" fill="${bg1}" text-anchor="middle">${label}</text></svg>`
  )}`;
const ALLOWED_PRESET_AVATARS = new Set([
  makePresetSvgAvatar('#0f172a', '#1e293b', '#f59e0b', 'JS'),
  makePresetSvgAvatar('#064e3b', '#047857', '#ecfdf5', 'PRO'),
  makePresetSvgAvatar('#312e81', '#4338ca', '#eef2ff', 'VIP'),
  makePresetSvgAvatar('#78350f', '#b45309', '#fef3c7', 'AU'),
  makePresetSvgAvatar('#881337', '#be123c', '#ffe4e6', 'EL'),
  makePresetSvgAvatar('#0f766e', '#0d9488', '#f0fdfa', 'JO')
]);
const hasAny = (user: any, sections: string[]) => sections.some(section=>canAccessSection(user,section));
const productSections=['products','scraped_catalog','inventory','quality','stocktake','reorder','labels','suppliers'];
const orderSections=['overview','analytics','orders','crm'];
const policies: Record<string,string[]> = {
  toggleProductVisibility:['products'],updateProduct:['products'],bulkUpdateProducts:['products'],deleteProduct:['products'],bulkInsertProducts:['products'],
  getScrapedProducts:['scraped_catalog','products'],bulkUpsertScrapedProducts:['scraped_catalog','products'],refreshScrapedStoreMatches:['scraped_catalog','products'],approveScrapedProduct:['scraped_catalog','products'],syncScrapedToExistingProduct:['scraped_catalog','products'],updateScrapedProductStatus:['scraped_catalog','products'],
  getAllUsers:['users'],getUserInsights:['users'],getGuestVisitors:['users','crm','guests'],getGuestInsights:['users','crm','guests'],
  getOrdersPaginated: ['overview', 'analytics', 'orders', 'crm'],
  getAdminPaymentAttempts: ['overview', 'analytics', 'orders', 'crm'],
  getActiveCarts:['crm'],updateOrderState:['orders'],
  getCoverOverrides:['covers'],saveCoverOverride:['covers'],addCoverEntry:['covers'],getCoverAdditions:['covers'],
  addScreenEntry:['screens'],getScreenAdditions:['screens'],
  getAuditLog:['security'],getSystemAlerts:['security'],resolveSystemAlert:['security'],listBreachReports:['security'],updateBreachReportStatus:['security'],getPickingList:['fulfillment'],getDeliveryBoard:['fulfillment'],
  updateOrderStatus:['orders','fulfillment'],confirmPacking:['fulfillment'],recordDeliveryRefusal:['fulfillment'],
  getRefusalHistory:['fulfillment'],getAllRefusals:['fulfillment'],addSupplierQuote:['suppliers'],getSupplierQuotes:['suppliers'],
  listSupportTickets:['support'],escalateSupportTicket:['support'],closeSupportTicket:['support'],getWishlistGap:['overview','analytics'],
  updateStoreSettings:['overview','products','settings'],
  getAllProductReviews:['overview','products'],
  updateProductReviewStatus:['overview','products'],
  deleteProductReview:['overview','products'],
  getWhatsAppAdminConfig:['whatsapp','settings'],saveWhatsAppAdminConfig:['whatsapp','settings'],
  testWhatsAppConnection:['whatsapp','settings'],getWhatsAppNotifications:['whatsapp','orders'],
  sendOrderWhatsApp:['whatsapp','orders','fulfillment'],sendTestWhatsApp:['whatsapp','settings'],
  getPaymentGatewayAdminConfig:['settings','overview'],savePaymentGatewayConfig:['settings','overview'],
  testPaymentGatewayConfig:['settings','overview'],
  getPrintAdminConfig:['orders','fulfillment','settings'],
  regeneratePrintStationToken:['orders','fulfillment','settings'],
  requeueOrderPrint:['orders','fulfillment','settings'],
  createImageUploadUrl:['products','overview','settings'],
  fetchProductImageForExport:['products','scraped_catalog'],
  getAdminPointsOverview:['points'],
  adminAdjustUserPoints:['points'],
  savePointsSettings:['points','settings','overview'],
  getSahlSyncDashboard:['sahl','settings'],
  saveSahlSyncConfig:['sahl','settings'],
  saveSahlWorkflows:['sahl','settings'],
  getSahlAgentToken:['sahl','settings'],
  regenerateSahlAgentToken:['sahl','settings'],
  enqueueSahlTestOrder:['sahl','settings'],
  runSahlReconcile:['sahl','settings'],
  retrySahlOrder:['sahl','settings'],
  cancelSahlOrder:['sahl','orders','settings'],
  saveSahlItemAlias:['sahl','products','settings'],
  resolveSahlCustomerAlias:['sahl','customers','settings'],
  createSahlBranchTransfer:['sahl','settings'],
  confirmSahlBranchTransfer:['sahl','settings'],
  applyStocktakeToSahl:['sahl','products','settings'],
  pushNewProductToSahl:['sahl','products','settings'],
  assignProductBarcode:['products','sahl','settings'],
  triggerSahlManualTask:['sahl','settings'],
  applySahlReverseEvent:['sahl','settings']
};
function safeSettings(settings: any) {
  if (!settings || typeof settings !== 'object') return settings;
  const copy: any = stripPaymentSecrets(settings);
  delete copy.whatsapp_automation_url;
  delete copy.whatsapp_automation_email;
  delete copy.whatsapp_automation_pass;
  delete copy.ai_agent_config;
  delete copy.admin_alert_whatsapp_number;
  delete copy.whatsapp_auto_triggers;
  delete copy.whatsapp_templates;
  if (Array.isArray(copy.coupons)) {
    copy.coupons = copy.coupons.map((cp: any) => {
      if (!cp || typeof cp !== 'object') return cp;
      const { used_by: _usedBy, ...publicCoupon } = cp;
      return publicCoupon;
    });
  }
  if (copy.print_settings && typeof copy.print_settings === 'object') {
    const ps = { ...copy.print_settings };
    const hasToken = Boolean(ps.print_station_token);
    delete ps.print_station_token;
    copy.print_settings = ps;
    copy.has_print_station_token = hasToken;
  }
  if (copy.sahl_sync_settings && typeof copy.sahl_sync_settings === 'object') {
    const ss = copy.sahl_sync_settings;
    const hasSahlToken = Boolean(ss.agent_token);
    const rev = ss.reverse_sync && typeof ss.reverse_sync === 'object' ? ss.reverse_sync : {};
    copy.out_of_stock_mode = rev.out_of_stock_mode === 'whatsapp_inquiry' || rev.hide_when_zero === false
      ? 'whatsapp_inquiry'
      : 'hide';
    copy.sahl_sync_settings = { out_of_stock_mode: copy.out_of_stock_mode };
    copy.has_sahl_agent_token = hasSahlToken;
  }
  if (hasGatewaySettingsMetadata(settings)) {
    copy.payment_gateway_public = toPublicPaymentGatewayState(settings);
  }
  if (copy.hide_all_prices !== undefined) {
    copy.hide_all_prices = copy.hide_all_prices === true;
  }
  return copy;
}
function safeTokenMatches(a: string, b: string): boolean {
  const s1 = String(a || '').trim();
  const s2 = String(b || '').trim();
  if (!s1 || !s2 || s1.length < 16) return false;
  const b1 = Buffer.from(s1);
  const b2 = Buffer.from(s2);
  if (b1.length !== b2.length) return false;
  return timingSafeEqual(b1, b2);
}
const PRINT_AUTH_CACHE_TTL_MS = 60_000;
let printAuthCache: { value: any; expiresAt: number } | null = null;

async function loadPrintAuthSettings(store: any, bypassCache = false) {
  if (!bypassCache && printAuthCache && Date.now() < printAuthCache.expiresAt) {
    return printAuthCache.value;
  }
  const value = typeof store.getPrintStationSettings === 'function'
    ? (await store.getPrintStationSettings().catch(() => null)) || {}
    : typeof store.getStoreSettings === 'function'
      ? (await store.getStoreSettings().catch(() => null)) || {}
      : {};
  if (!bypassCache && value && Object.keys(value).length > 0) {
    printAuthCache = { value, expiresAt: Date.now() + PRINT_AUTH_CACHE_TTL_MS };
  }
  return value;
}

function safeProduct(product: any, privileged: boolean, summary = false, hidePrices = false) {
  if (!product || typeof product !== 'object') return product;
  if (privileged) return product;
  const p={...product};
  for (const key of ['cost_price','source_row','source_name','source_item_code','raw_source_stock','recorded_images']) delete p[key];
  if (hidePrices) {
    p.price = 0;
    delete p.original_price;
    delete p.discount_percentage;
    if (Array.isArray(p.model_variants)) {
      p.model_variants = p.model_variants.map((v: any) => {
        if (!v || typeof v !== 'object') return v;
        const { price: _variantPrice, ...rest } = v;
        return rest;
      });
    }
  }
  if (summary) {
    for (const key of ['feature_banners', 'customer_reviews', 'data_sources', 'about_item']) delete p[key];
    if (Array.isArray(p.images) && p.id) {
      p.images = p.images.map((img: any, idx: number) =>
        typeof img === 'string' && img.startsWith('data:image/') && img.length > 2048
          ? `/api/og-product?kind=img&id=${encodeURIComponent(p.id)}&idx=${idx}`
          : img
      );
    }
  }
  return p;
}

const MAX_EXPORT_PROXY_IMAGE_BYTES = 2_500_000;
const EXPORT_IMAGE_MIME_RE = /^image\/(jpeg|jpg|png|webp|gif|avif)(?:\s*;|$)/i;

function isPrivateOrReservedIp(ipRaw: string): boolean {
  const clean = String(ipRaw || '').split('%')[0].trim().toLowerCase();
  if (!clean) return true;
  if (clean.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(clean.slice('::ffff:'.length));
  }
  const ipVer = isIP(clean);
  if (ipVer === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b, c] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    if (a >= 224) return true;
    return false;
  }
  if (ipVer === 6) {
    if (clean === '::' || clean === '::1') return true;
    const firstHextet = clean.split(':')[0] || '';
    const val = Number.parseInt(firstHextet, 16);
    if (Number.isNaN(val)) return true;
    // fc00::/7 (unique local), fe80::/10 (link-local), ff00::/8 (multicast)
    if ((val & 0xfe00) === 0xfc00) return true;
    if ((val & 0xffc0) === 0xfe80) return true;
    if ((val & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

async function assertSafePublicImageUrl(rawUrl: string, lookupImpl: typeof lookup = lookup): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw fail(400, 'رابط الصورة غير صالح.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw fail(400, 'يُسمح بروابط HTTP/HTTPS فقط.');
  }
  if (parsed.username || parsed.password) {
    throw fail(400, 'رابط الصورة يحتوي على بيانات اعتماد غير مسموحة.');
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw fail(403, 'غير مسموح بالوصول إلى عناوين داخلية.');
  }
  if (isIP(host)) {
    if (isPrivateOrReservedIp(host)) throw fail(403, 'غير مسموح بالوصول إلى عناوين الشبكة الداخلية.');
    return parsed;
  }
  const records = await lookupImpl(host, { all: true }).catch(() => []);
  if (!Array.isArray(records) || records.length === 0) {
    throw fail(400, 'تعذر حل اسم النطاق للصورة.');
  }
  for (const rec of records) {
    if (!rec?.address || isPrivateOrReservedIp(rec.address)) {
      throw fail(403, 'تم رفض عنوان IP غير عام لحماية الخادم.');
    }
  }
  return parsed;
}

function collectRowExportImageSet(row: any): Set<string> {
  const out = new Set<string>();
  const add = (val: unknown) => {
    if (typeof val !== 'string') return;
    const t = val.trim();
    if (t) out.add(t);
  };
  if (Array.isArray(row?.images)) row.images.forEach(add);
  let details: any = row?.specs?.__product_data;
  if (typeof details === 'string') {
    try { details = JSON.parse(details); } catch { details = null; }
  }
  if (details && typeof details === 'object') {
    if (Array.isArray(details.images)) details.images.forEach(add);
    if (Array.isArray(details.recorded_images)) details.recorded_images.forEach(add);
    if (Array.isArray(details.feature_banners)) {
      for (const b of details.feature_banners) add(b?.image_url);
    }
  }
  return out;
}
function requestVisitorMeta(req: any): Record<string, string> {
  try {
    const h = req?.headers || {};
    const trustedIp = extractTrustedClientIp(req);
    const ip = trustedIp && trustedIp !== 'unknown' ? trustedIp.slice(0, 64) : '';
    const country = String(h['x-vercel-ip-country'] || '').trim().slice(0, 16);
    const region = String(h['x-vercel-ip-country-region'] || '').trim().slice(0, 80);
    const city = String(h['x-vercel-ip-city'] || '').trim().slice(0, 120);
    const userAgent = String(h['user-agent'] || '').trim().slice(0, 400);
    const out: Record<string, string> = {};
    if (ip) out.ip_address = ip;
    if (country) out.geo_country = country;
    if (region) out.geo_region = region;
    if (city) {
      try { out.geo_city = decodeURIComponent(city); } catch { out.geo_city = city; }
    }
    if (userAgent) out.server_user_agent = userAgent;
    return out;
  } catch {
    return {};
  }
}

function extractMetaTrackingCookies(req: any): { fbp?: string; fbc?: string } {
  try {
    const rawCookie = String(req?.headers?.cookie || '');
    if (!rawCookie) return {};
    const out: { fbp?: string; fbc?: string } = {};
    for (const part of rawCookie.split(';')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      if ((key === '_fbp' || key === '_fbc') && /^fb\.\d+\.\d+\.[A-Za-z0-9_.-]{4,160}$/.test(val)) {
        if (key === '_fbp') out.fbp = val;
        if (key === '_fbc') out.fbc = val;
      }
    }
    return out;
  } catch {
    return {};
  }
}

async function awardOrderPointsForOrder(sql: any, orderIdOrNumber: string, settings?: any, overrideUserId?: string) {
  if (typeof sql !== 'function' || !orderIdOrNumber) return 0;
  try {
    const cfg = resolvePointsSettings(settings);
    if (!cfg.enabled || cfg.points_per_100_egp <= 0) return 0;
    const rows = await sql`
      SELECT id, order_number, customer_id, customer_email, subtotal, discount, notes, status
      FROM orders
      WHERE id = ${orderIdOrNumber} OR order_number = ${orderIdOrNumber}
      LIMIT 1;
    `.catch(() => []);
    const row = rows?.[0];
    if (!row || row.status === 'cancelled') return 0;
    const parsedNotes = decodeDeliveryNotes(row.notes || '');
    const ptsDiscount = Number(parsedNotes.points_discount || 0);
    const eligible = Math.max(0, Number(row.subtotal || 0) - Number(row.discount || 0) - ptsDiscount);
    const earned = calculateOrderEarnedPoints(eligible, settings);
    if (earned <= 0) return 0;

    let targetUserId = overrideUserId || '';
    if (!targetUserId) {
      const uRows = await sql`
        SELECT id FROM users
        WHERE id = ${row.customer_id || ''}
           OR (NULLIF(${row.customer_email || ''}, '') IS NOT NULL AND lower(email) = lower(${row.customer_email || ''}))
        LIMIT 1;
      `.catch(() => []);
      targetUserId = uRows?.[0]?.id || '';
    }
    if (!targetUserId) return 0;
    const ordNum = row.order_number || orderIdOrNumber;
    const entry = await grantPoints(sql, {
      userId: targetUserId,
      points: earned,
      source: 'order_reward',
      referenceId: ordNum,
      note: `نقاط مكافأة على الطلب #${ordNum} (+${earned} نقطة)`,
      expiryMonths: cfg.expiry_months
    });
    return entry ? earned : 0;
  } catch {
    return 0;
  }
}

async function autoProvisionCheckoutAccount(
  sql: any,
  req: any,
  res: any,
  params: {
    name: string;
    phone: string;
    governorate?: string;
    city?: string;
    address_details?: string;
    google_maps_url?: string;
    latitude?: number;
    longitude?: number;
    sessionId?: string;
    orderId: string;
    settings?: any;
  }
): Promise<any | null> {
  if (typeof sql !== 'function') return null;
  const cleanPhone = normalizePhone(String(params.phone || ''));
  if (cleanPhone.length !== 11) return null;
  const autoEmail =
    typeof buildPhoneCustomerEmail === 'function'
      ? buildPhoneCustomerEmail(cleanPhone)
      : `${cleanPhone}@customer.joestore.eg`;
  if (!autoEmail) return null;
  const phoneTail = cleanPhone.slice(-10);

  const existingRows = await sql`
    SELECT id, email, role, provider, admin_permissions
    FROM users
    WHERE lower(email) = ${autoEmail}
       OR (NULLIF(REGEXP_REPLACE(COALESCE(phone, ''), '\\D', '', 'g'), '') IS NOT NULL
           AND RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '\\D', '', 'g'), 10) = ${phoneTail})
    LIMIT 1;
  `.catch(() => null);
  if (!Array.isArray(existingRows)) return null;

  if (existingRows.length > 0) {
    const existing = existingRows[0];
    if (
      existing.role !== 'admin' &&
      (!Array.isArray(existing.admin_permissions) || existing.admin_permissions.length === 0) &&
      existing.provider === 'phone' &&
      existing.email
    ) {
      await sql`
        UPDATE orders
        SET customer_id = ${existing.id}, customer_email = ${existing.email}
        WHERE id = ${params.orderId} AND customer_email IS NULL;
      `.catch(() => {});
    }
    return null;
  }

  const cleanDetails = String(params.address_details || '').trim();
  const initialAddress = {
    id: `addr-${Date.now()}`,
    address_type: 'home',
    title: 'عنوان التوصيل',
    governorate: String(params.governorate || '').trim(),
    city: String(params.city || '').trim(),
    details: cleanDetails,
    extra_details: cleanDetails,
    ...(params.google_maps_url ? { google_maps_url: String(params.google_maps_url) } : {}),
    ...(Number.isFinite(Number(params.latitude)) ? { latitude: Number(params.latitude) } : {}),
    ...(Number.isFinite(Number(params.longitude)) ? { longitude: Number(params.longitude) } : {}),
    isDefault: true
  };

  const newUserId = `usr-${Date.now()}-${randomBytes(4).toString('hex')}`;
  const cleanName = String(params.name || '').trim().slice(0, 150) || 'عميل جو ستور';
  const insertedRows = await sql`
    INSERT INTO users (id, name, email, phone, password_hash, role, provider, email_verified, addresses, created_at, updated_at)
    VALUES (
      ${newUserId},
      ${cleanName},
      ${autoEmail},
      ${cleanPhone},
      ${''},
      'customer',
      'phone',
      false,
      ${JSON.stringify([initialAddress])}::jsonb,
      NOW(),
      NOW()
    )
    ON CONFLICT (email) DO NOTHING
    RETURNING id, name, email, phone, avatar, role, provider, email_verified, addresses, created_at, admin_permissions, marketing_opt_in, ai_training_opt_in, parental_consent_at;
  `.catch(() => []);

  const created = Array.isArray(insertedRows) ? insertedRows[0] : null;
  if (!created) return null;

  await sql`
    UPDATE orders
    SET customer_id = ${created.id}, customer_email = ${created.email}
    WHERE id = ${params.orderId};
  `.catch(() => {});

  if (params.sessionId) {
    await sql`
      UPDATE visitor_sessions
      SET customer_id = ${created.id},
          customer_name = COALESCE(NULLIF(customer_name, ''), ${cleanName}),
          customer_phone = COALESCE(NULLIF(customer_phone, ''), ${cleanPhone}),
          customer_email = COALESCE(NULLIF(customer_email, ''), ${created.email})
      WHERE session_id = ${String(params.sessionId).slice(0, 160)} AND customer_id IS NULL;
    `.catch(() => {});
  }

  await grantWelcomeBonusPoints(sql, created.id, params.settings).catch(() => null);

  if (typeof issueSession === 'function') {
    await issueSession(req, res, created.id, sql, true);
  }
  return publicUser(created);
}

export async function execute(req: any,res: any,body: any,deps?: any) {
  const sql=deps?.sql || database();
  const store=deps?.store || neonDb;
  const method=body?.method,args=Array.isArray(body?.args)?body.args:[];
  if(typeof method!=='string') throw fail(400,'طلب غير صالح.');
  const user=deps && 'user' in deps ? deps.user : await currentUser(req,sql);
  if(method==='getSession') return {success:true,user};
  if(method==='logout') { await endSession(req,res,sql); return true; }
  if(method==='logoutAllDevices') {
    if(!user) throw forbidden();
    await endAllSessions(user.id, res, sql);
    if(!deps) await logAudit({ actorId: user.id, actorName: user.name, action: 'LOGOUT_ALL_DEVICES', entity: 'user', entityId: user.id });
    return { success: true };
  }
  if(method==='requestPasswordReset') {
    const emailRaw = String(args[0] || '').trim().toLowerCase();
    if(!emailRaw || !emailRaw.includes('@')) throw fail(400, 'يرجى إدخال بريد إلكتروني صحيح.');
    const ip = extractClientIp(req);
    const ipLimit = await checkRateLimit(sql, { key: `pwreset-ip:${ip}`, maxHits: 10, windowSeconds: 3600, blockSeconds: 3600 });
    const emailLimit = await checkRateLimit(sql, { key: `pwreset-email:${emailRaw}`, maxHits: 3, windowSeconds: 3600, blockSeconds: 3600 });
    if(!ipLimit.allowed || !emailLimit.allowed) {
      throw fail(429, 'تم إرسال طلبات كثيرة لإعادة التعيين. حاول مرة أخرى بعد قليل.');
    }
    const rows = await sql`SELECT id, name, email FROM users WHERE lower(email)=${emailRaw} LIMIT 1`.catch(() => []);
    const targetUser = rows?.[0];
    if(targetUser) {
      const token = randomBytes(32).toString('hex');
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const id = `pwr-${Date.now()}-${randomBytes(4).toString('hex')}`;
      await sql`
        INSERT INTO password_reset_tokens (id, user_id, email, token_hash, expires_at)
        VALUES (${id}, ${targetUser.id}, ${emailRaw}, ${tokenHash}, NOW() + INTERVAL '30 minutes');
      `.catch(() => {});
      const origin = resolveRequestOrigin(req);
      const resetLink = `${origin}/?resetToken=${encodeURIComponent(token)}&email=${encodeURIComponent(emailRaw)}`;
      const safeResetName = escapeHtml(String(targetUser.name || 'عميلنا').slice(0, 120));
      const safeResetLink = escapeHtml(resetLink);
      const html = `
        <div dir="rtl" style="font-family:Segoe UI,Tahoma,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:16px">
          <h2 style="color:#b45309;margin:0 0 12px">إعادة تعيين كلمة المرور - JOE Store</h2>
          <p style="color:#334155;font-size:14px">مرحباً ${safeResetName}، تلقينا طلباً لإعادة تعيين كلمة المرور لحسابك.</p>
          <p style="margin:20px 0"><a href="${safeResetLink}" style="display:inline-block;background:#f59e0b;color:#000;font-weight:bold;padding:12px 24px;border-radius:10px;text-decoration:none">إعادة تعيين كلمة المرور الآن</a></p>
          <p style="color:#64748b;font-size:12px">صلاحية هذا الرابط <strong>30 دقيقة فقط</strong> ويُستخدم لمرة واحدة. إذا لم تطلب هذا التغيير فتجاهل هذه الرسالة.</p>
        </div>
      `;
      await sendTransactionalEmail({
        to: emailRaw,
        toName: targetUser.name || 'عميل جو ستور',
        subject: 'رابط إعادة تعيين كلمة المرور - متجر جو ستور (صالح لمدة 30 دقيقة)',
        html,
        text: `رابط إعادة تعيين كلمة المرور (صالح 30 دقيقة): ${resetLink}`
      }).catch(() => {});
    }
    return { success: true, message: 'إذا كان البريد مسجلاً لدينا فسيصلك رابط إعادة تعيين صالح لمدة 30 دقيقة.' };
  }
  if(method==='completePasswordReset') {
    const [tokenRaw, newPass] = args;
    const token = String(tokenRaw || '').trim();
    if(!/^[a-f0-9]{64}$/.test(token)) throw fail(400, 'رابط إعادة التعيين غير صالح أو منتهي الصلاحية.');
    if(typeof newPass!=='string'||newPass.length<8||newPass.length>512||!/[A-Za-z\u0600-\u06FF]/.test(newPass)||!/\d/.test(newPass)) {
      throw fail(400, 'كلمة المرور يجب أن تتكون من 8 أحرف على الأقل وتحتوي على حروف وأرقام.');
    }
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const claimed = await sql`
      UPDATE password_reset_tokens
      SET used_at = NOW()
      WHERE token_hash = ${tokenHash} AND used_at IS NULL AND expires_at > NOW()
      RETURNING user_id, email;
    `;
    if(!claimed?.[0]) throw fail(400, 'انتهت صلاحية رابط إعادة التعيين أو تم استخدامه بالفعل. اطلب رابطاً جديداً.');
    const uid = claimed[0].user_id;
    await sql`UPDATE users SET password_hash=${passwordHash(newPass)}, updated_at=NOW() WHERE id=${uid}`;
    await sql`DELETE FROM app_sessions WHERE user_id=${uid}`;
    if(!deps) await logAudit({ actorId: uid, actorName: claimed[0].email, action: 'PASSWORD_RESET_COMPLETED', entity: 'user', entityId: uid });
    return { success: true, message: 'تم تغيير كلمة المرور وإلغاء جميع الجلسات القديمة. يمكنك تسجيل الدخول الآن.' };
  }
  if(method==='completeSecondFactor') {
    const pending=await pendingSecondFactor(req,sql);
    if(!pending||!pending.totp_enabled||!verifyTotpCode(pending.totp_secret,args[0])) throw Object.assign(fail(401,'كود المصادقة غير صحيح أو انتهت جلسة التحقق. أعد تسجيل الدخول.'),{code:'TOTP_INVALID'});
    // Consume once before minting a new fully authenticated session.
    const claimed=await sql`DELETE FROM app_sessions WHERE token_hash=${pending.token_hash} AND two_factor_verified=false RETURNING user_id`;
    if(!claimed.length) throw forbidden();
    await issueSession(req,res,pending.id,sql);
    return {success:true,user:publicUser(pending)};
  }
  if(method==='authenticateUser') {
    const [email,password]=args;
    if(typeof email!=='string'||typeof password!=='string'||password.length>512) throw fail(400,'بيانات الدخول غير صالحة.');
    const cleanEmail = email.trim().toLowerCase();
    const ip = extractClientIp(req);
    const ipGate = await checkRateLimit(sql, { key: `login-ip:${ip}`, maxHits: 12, windowSeconds: 900, blockSeconds: 900, increment: false });
    const accountGate = await checkRateLimit(sql, { key: `login-email:${cleanEmail}:${ip}`, maxHits: 5, windowSeconds: 900, blockSeconds: 900, increment: false });
    if (!ipGate.allowed || !accountGate.allowed) {
      const mins = Math.max(1, Math.ceil(Math.max(ipGate.retryAfterSeconds, accountGate.retryAfterSeconds) / 60));
      throw fail(429, `تم إيقاف محاولات الدخول مؤقتاً بعد تكرار الخطأ. انتظر ${mins} دقيقة ثم حاول مجدداً.`);
    }

    const rows=await sql`SELECT * FROM users WHERE lower(email)=${cleanEmail} LIMIT 1`;
    const row=rows[0];
    if(!row||!passwordMatches(password,row.password_hash)) {
      await checkRateLimit(sql, { key: `login-ip:${ip}`, maxHits: 12, windowSeconds: 900, blockSeconds: 900, increment: true });
      const attemptState = await checkRateLimit(sql, { key: `login-email:${cleanEmail}:${ip}`, maxHits: 5, windowSeconds: 900, blockSeconds: 900, increment: true });
      if (!attemptState.allowed) {
        await recordOperationalAlert(sql, {
          severity: 'critical',
          source: 'auth.bruteForceBlocked',
          message: `تم حظر IP (${ip}) مؤقتاً بعد 5 محاولات دخول فاشلة للحساب ${cleanEmail}.`,
          metadata: {
            ip,
            email: cleanEmail,
            userAgent: String(req?.headers?.['user-agent'] || '').slice(0, 200)
          },
          dedupeKey: `bf:${ip}:${cleanEmail}`,
          dedupeWindowSeconds: 900,
          notifyAdmin: true
        }).catch(() => {});
      }
      throw fail(401,'البريد الإلكتروني أو كلمة المرور غير صحيحة. استخدم Google أو كود البريد إذا لم تكن لديك كلمة مرور.');
    }
    await clearRateLimit(sql, `login-email:${cleanEmail}:${ip}`);
    if(!row.password_hash.startsWith('scrypt$')) await sql`UPDATE users SET password_hash=${passwordHash(password)} WHERE id=${row.id}`;
    await issueSession(req,res,row.id,sql,!row.totp_enabled);
    if(row.totp_enabled) return {success:false,requiresTotp:true,code:'TOTP_REQUIRED',error:'أدخل كود تطبيق المصادقة لإكمال الدخول.'};
    return {success:true,user:publicUser(row)};
  }
  if(method==='getUserAccess') {
    if(!user || user.id!==args[0]) return {success:true,exists:false};
    return {success:true,exists:true,role:user.role,admin_permissions:user.admin_permissions};
  }
  if(method==='updateUserAccess'||method==='updateUserRole') {
    if(!isFullAdmin(user)) throw forbidden();
    const [id,input]=args;
    const access=method==='updateUserRole' ? {role:input,permissions:[]} : input;
    if(typeof id!=='string'||!access||!['admin','customer'].includes(access.role)||!Array.isArray(access.permissions)) throw fail(400,'حدد نوع الحساب والأقسام المسموح بها.');
    if(id===user.id) throw fail(400,'لا يمكنك تغيير صلاحيات حسابك الحالي.');
    const permissions=normalizePermissions(access.permissions);
    if(permissions.length!==new Set(access.permissions).size) throw fail(400,'قائمة الصلاحيات تحتوي على قسم غير معروف.');
    const rows=await sql`UPDATE users SET role=${access.role},admin_permissions=${JSON.stringify(access.role==='admin'?[]:permissions)}::jsonb,updated_at=NOW() WHERE id=${id} AND lower(email)<>${OWNER_EMAIL} RETURNING *`;
    if(!rows[0]) throw fail(400,'الحساب غير موجود أو هو حساب المالك المحمي.');
    if(!deps) await logAudit({actorId:user.id,actorName:user.name,action:'USER_ACCESS_CHANGED',entity:'user',entityId:id,after:{role:access.role,permissions}});
    return {success:true,user:publicUser(rows[0])};
  }
  if(method==='getPendingPrintOrders' || method==='markOrderPrinted') {
    const ip = extractClientIp(req);
    const headerToken = String(req?.headers?.['x-print-token'] || '').trim();
    const adminOk = hasAny(user, ['orders', 'fulfillment', 'settings']);
    if (!adminOk && headerToken && ip && ip !== 'unknown') {
      const failGate = await checkRateLimit(sql, { key: `agent-auth-fail:print:${ip}`, maxHits: 10, windowSeconds: 900, blockSeconds: 900, increment: false });
      if (!failGate.allowed) throw fail(429, 'طلبات مصادقة غير صالحة متكررة. حاول لاحقاً.');
    }
    const rawSettings = await loadPrintAuthSettings(store, Boolean(deps));
    const expectedToken = String(rawSettings?.print_settings?.print_station_token || '').trim();
    const tokenOk = safeTokenMatches(headerToken, expectedToken);
    if (!tokenOk && !adminOk) {
      if (headerToken) {
        if (ip && ip !== 'unknown') {
          await checkRateLimit(sql, { key: `agent-auth-fail:print:${ip}`, maxHits: 10, windowSeconds: 900, blockSeconds: 900, increment: true }).catch(() => {});
        }
        await recordOperationalAlert(sql, {
          severity: 'critical',
          source: 'security.agentAuthFailed',
          message: `محاولة وصول غير مصرح بها بتوكن طباعة غير صالح إلى ${method}.`,
          metadata: {
            method,
            ip,
            userAgent: String(req?.headers?.['user-agent'] || '').slice(0, 200)
          },
          settings: rawSettings,
          dedupeKey: `agent-auth:print:${ip}`,
          dedupeWindowSeconds: 900,
          notifyAdmin: true
        }).catch(() => {});
      }
      throw forbidden();
    }
    if (method === 'getPendingPrintOrders') {
      const cleanedSettings = safeSettings(rawSettings);
      const printSafeSettings = {
        print_settings: cleanedSettings?.print_settings || {},
        ...(cleanedSettings?.store_name ? { store_name: cleanedSettings.store_name } : {}),
        ...(cleanedSettings?.store_phone ? { store_phone: cleanedSettings.store_phone } : {}),
        ...(cleanedSettings?.store_whatsapp ? { store_whatsapp: cleanedSettings.store_whatsapp } : {}),
        ...(cleanedSettings?.store_address_ar ? { store_address_ar: cleanedSettings.store_address_ar } : {}),
        ...(cleanedSettings?.vat_rate !== undefined ? { vat_rate: cleanedSettings.vat_rate } : {})
      };
      const pushConfig = !deps ? getPrintPushClientConfig() : null;
      if (typeof store.getPendingPrintOrders !== 'function') {
        return {
          orders: [],
          settings: { print_settings: cleanedSettings?.print_settings || {} },
          ...(pushConfig ? { push: pushConfig } : {})
        };
      }
      const limit = Math.max(1, Math.min(50, Number(args[0]) || 20));
      const orders = await store.getPendingPrintOrders(limit);
      if (!deps && orders.length === 0) {
        void clearPrintDirtySignal();
      }
      return {
        orders,
        settings: orders.length > 0
          ? printSafeSettings
          : { print_settings: cleanedSettings?.print_settings || {} },
        ...(pushConfig ? { push: pushConfig } : {})
      };
    }
    if (typeof store.markOrderPrinted !== 'function') return { success: false };
    const status = args[1] === 'skipped' ? 'skipped' : 'printed';
    return store.markOrderPrinted(String(args[0] || ''), status);
  }
  const SAHL_AGENT_METHODS = new Set(['sahlAgentPoll', 'sahlAgentAck', 'sahlAgentPushEvents', 'sahlAgentReconcile', 'sahlAgentCommandAck']);
  if (SAHL_AGENT_METHODS.has(method)) {
    const ip = extractClientIp(req);
    const headerToken = String(req?.headers?.['x-sahl-agent-token'] || '').trim();
    const adminOk = hasAny(user, ['sahl', 'settings']);
    if (!adminOk && headerToken && ip && ip !== 'unknown') {
      const failGate = await checkRateLimit(sql, { key: `agent-auth-fail:sahl:${ip}`, maxHits: 10, windowSeconds: 900, blockSeconds: 900, increment: false });
      if (!failGate.allowed) throw fail(429, 'طلبات مصادقة غير صالحة متكررة. حاول لاحقاً.');
    }
    const rawSettings = await (store.getStoreSettings ? store.getStoreSettings().catch(() => ({})) : {});
    const cfg = resolveSahlSyncSettings(rawSettings);
    const tokenOk = safeTokenMatches(headerToken, cfg.agent_token) || safeTokenMatches(headerToken, String(process.env.SAHL_AGENT_TOKEN || ''));
    if (!tokenOk && !adminOk) {
      if (headerToken) {
        if (ip && ip !== 'unknown') {
          await checkRateLimit(sql, { key: `agent-auth-fail:sahl:${ip}`, maxHits: 10, windowSeconds: 900, blockSeconds: 900, increment: true }).catch(() => {});
        }
        await recordOperationalAlert(sql, {
          severity: 'critical',
          source: 'security.agentAuthFailed',
          message: `محاولة وصول غير مصرح بها بتوكن Sahl Agent غير صالح إلى ${method}.`,
          metadata: {
            method,
            ip,
            userAgent: String(req?.headers?.['user-agent'] || '').slice(0, 200)
          },
          settings: rawSettings,
          dedupeKey: `agent-auth:sahl:${ip}`,
          dedupeWindowSeconds: 900,
          notifyAdmin: true
        }).catch(() => {});
      }
      throw forbidden();
    }
    await ensureSahlDesktopTables(sql);

    if (method === 'sahlAgentPoll') {
      const heartbeat = args[0] && typeof args[0] === 'object' ? args[0] : {};
      const limit = Math.max(1, Math.min(20, Number(args[1]) || 3));
      const agentId = String(heartbeat.agent_id || 'sahl-laptop-1').trim().replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 80) || 'sahl-laptop-1';
      const branchId = resolveBranchForAgent(cfg, { ...heartbeat, agent_id: agentId });
      const nowIso = new Date().toISOString();
      const hbEntry = { ...heartbeat, agent_id: agentId, branch_id: branchId, last_seen_at: nowIso };
      const prevMap = cfg.agent_heartbeats && typeof cfg.agent_heartbeats === 'object' ? cfg.agent_heartbeats : {};
      const nextCfg = {
        ...cfg,
        agent_heartbeat: hbEntry,
        agent_heartbeats: { ...prevMap, [agentId]: hbEntry },
      };
      if (!deps && typeof sql?.query === 'function') {
        await sql.query(
          `UPDATE store_settings
           SET settings = jsonb_set(
                 jsonb_set(
                   jsonb_set(
                     COALESCE(settings, '{}'::jsonb),
                     '{sahl_sync_settings}',
                     COALESCE(settings->'sahl_sync_settings', '{}'::jsonb),
                     true
                   ),
                   '{sahl_sync_settings,agent_heartbeat}',
                   $1::jsonb,
                   true
                 ),
                 ARRAY['sahl_sync_settings','agent_heartbeats',$2],
                 $1::jsonb,
                 true
               ),
               updated_at = NOW()
           WHERE id = 'main'`,
          [JSON.stringify(hbEntry), agentId]
        ).catch(() => {});
      } else if (store.updateStoreSettings) {
        await store.updateStoreSettings({ ...(rawSettings || {}), sahl_sync_settings: nextCfg }).catch(() => {});
      }
      const pendingCmds = await sql.query(
        `UPDATE sahl_desktop_commands SET status='claimed'
         WHERE id IN (
           SELECT id FROM sahl_desktop_commands
           WHERE status='pending' AND COALESCE(branch_id, 'retail_main')=$1
           ORDER BY created_at ASC LIMIT 3
         )
         RETURNING id, branch_id, kind, payload_json`,
        [branchId]
      );
      const staleCutoff = new Date(Date.now() - 5 * 60_000).toISOString();
      const orders = await sql.query(
        `UPDATE sahl_desktop_orders
         SET status='claimed', agent_id=$1, claimed_at=NOW(), attempts=attempts+1, updated_at=NOW()
         WHERE id IN (
           SELECT id FROM sahl_desktop_orders
           WHERE COALESCE(branch_id, 'retail_main')=$4
             AND (status='pending' OR (status='claimed' AND attempts<5 AND claimed_at<$2))
           ORDER BY created_at ASC, (CASE WHEN COALESCE(action_type, 'sale') = 'create_item' THEN 0 WHEN COALESCE(action_type, 'sale') = 'stocktake' THEN 1 ELSE 2 END) ASC, id ASC LIMIT $3
         )
         RETURNING id, order_id AS "orderId", order_number AS "orderNumber",
           COALESCE(action_type, 'sale') AS "actionType",
           COALESCE(branch_id, 'retail_main') AS "branchId",
           target_sahl_invoice AS "targetSahlInvoice", source,
           customer_name AS "customerName", customer_phone AS "customerPhone",
           customer_address AS "customerAddress", payment_method AS "paymentMethod",
           total_amount::float8 AS "totalAmount", paid_amount::float8 AS "paidAmount",
           remaining_amount::float8 AS "remainingAmount", items_json AS "items",
           notes, status, attempts`,
        [agentId, staleCutoff, limit, branchId]
      );
      const { agent_token: _strip, ...publicCfg } = nextCfg;
      return {
        ok: true,
        branchId,
        config: publicCfg,
        orders,
        commands: pendingCmds.map((c: any) => ({ id: c.id, branchId: c.branch_id, kind: c.kind, ...(c.payload_json || {}) })),
      };
    }

    if (method === 'sahlAgentAck') {
      const ack = args[0] && typeof args[0] === 'object' ? args[0] : {};
      const jobId = String(ack.jobId || '').trim();
      const orderId = String(ack.orderId || '').trim();
      const actionType = ['sale', 'cancel_sale', 'sales_return', 'purchase', 'purchase_return', 'stock_adjust', 'stocktake', 'create_item'].includes(String(ack.actionType || ''))
        ? String(ack.actionType)
        : 'sale';
      const status = ['synced', 'failed', 'skipped', 'pending'].includes(ack.status) ? ack.status : 'failed';
      const prevRows = jobId
        ? await sql.query(`SELECT * FROM sahl_desktop_orders WHERE id=$1::text LIMIT 1`, [jobId]).catch(() => [])
        : await sql.query(`SELECT * FROM sahl_desktop_orders WHERE order_id=$1::text AND COALESCE(action_type, 'sale')=$2::text LIMIT 1`, [orderId, actionType]).catch(() => []);
      const prevJob = prevRows?.[0] || null;
      const wasAlreadySynced = prevJob?.status === 'synced';

      if (jobId) {
        await sql.query(
          `UPDATE sahl_desktop_orders
           SET status=$2::text,
               sahl_invoice_number=COALESCE($3::text, sahl_invoice_number),
               sahl_account_name=COALESCE($4::text, sahl_account_name),
               last_error=$5::text,
               synced_at=CASE WHEN $2::text='synced' THEN NOW() ELSE synced_at END,
               updated_at=NOW()
           WHERE id=$1::text`,
          [jobId, status, ack.sahlInvoiceNumber || null, ack.sahlAccountName || null, status === 'synced' ? '' : String(ack.error || '').slice(0, 800)]
        );
      } else {
        await sql.query(
          `UPDATE sahl_desktop_orders
           SET status=$2::text,
               sahl_invoice_number=COALESCE($3::text, sahl_invoice_number),
               sahl_account_name=COALESCE($4::text, sahl_account_name),
               last_error=$5::text,
               synced_at=CASE WHEN $2::text='synced' THEN NOW() ELSE synced_at END,
               updated_at=NOW()
           WHERE order_id=$1::text AND COALESCE(action_type, 'sale')=$6::text`,
          [orderId, status, ack.sahlInvoiceNumber || null, ack.sahlAccountName || null, status === 'synced' ? '' : String(ack.error || '').slice(0, 800), actionType]
        );
      }
      if (actionType === 'sale' && status === 'synced' && ack.sahlInvoiceNumber) {
        const jobBranch = String(prevJob?.branch_id || ack.branchId || 'retail_main').trim() || 'retail_main';
        await sql.query(
          `UPDATE sahl_desktop_orders
           SET target_sahl_invoice=$2::text, updated_at=NOW()
           WHERE COALESCE(action_type, 'sale')='cancel_sale'
             AND COALESCE(branch_id, 'retail_main')=$4::text
             AND (target_sahl_invoice IS NULL OR target_sahl_invoice='')
             AND (order_id=$1::text OR id IN (
               SELECT c.id FROM sahl_desktop_orders c
               JOIN sahl_desktop_orders s ON s.order_id = c.order_id AND COALESCE(s.action_type, 'sale') = 'sale' AND COALESCE(s.branch_id, 'retail_main') = COALESCE(c.branch_id, 'retail_main')
               WHERE s.id = $3::text
             ))`,
          [orderId, String(ack.sahlInvoiceNumber).trim().slice(0, 64), jobId, jobBranch]
        ).catch(() => {});
      }
      let branchSync = null;
      if (prevJob && status !== 'pending' && !(wasAlreadySynced && status === 'synced')) {
        branchSync = await syncOrderActionToBranchStockAndReplay(
          sql,
          prevJob,
          status,
          ack.sahlInvoiceNumber ? String(ack.sahlInvoiceNumber).trim() : '',
          cfg
        ).catch(() => null);
      }
      if (status === 'failed') {
        const attempts = Number(prevJob?.attempts || 1);
        const orderNo = String(prevJob?.order_number || orderId || jobId).slice(0, 120);
        const errDetail = String(ack.error || 'فشل غير محدد من Sahl Desktop Agent').slice(0, 500);
        await recordOperationalAlert(sql, {
          severity: attempts >= 3 ? 'critical' : 'error',
          source: 'sahl.orderSyncFailed',
          message: `فشل مزامنة عملية سهل (${actionType}) — المحاولة #${attempts}: ${errDetail}`,
          orderNumber: orderNo,
          metadata: {
            jobId: jobId || prevJob?.id || '',
            branchId: String(prevJob?.branch_id || ack.branchId || 'retail_main'),
            actionType,
            attempts,
            error: errDetail
          },
          settings: rawSettings,
          dedupeKey: `sahl-fail:${jobId || orderNo}:${actionType}:${attempts >= 3 ? 'crit' : 'err'}`,
          dedupeWindowSeconds: 600,
          notifyAdmin: true
        }).catch(() => {});
      }
      return { ok: true, orderId, actionType, status, ...(branchSync ? { branchSync } : {}) };
    }

    if (method === 'sahlAgentPushEvents') {
      const meta = args[1] && typeof args[1] === 'object' ? args[1] : {};
      const branchId = resolveBranchForAgent(cfg, meta);
      return ingestSahlDesktopEvents(sql, Array.isArray(args[0]) ? args[0] : [], cfg, branchId);
    }

    if (method === 'sahlAgentReconcile') {
      const opts = args[0] && typeof args[0] === 'object' ? args[0] : {};
      const result = await reconcileSahlDesktopHour(sql, cfg, opts);
      const audit = result?.audit;
      if (audit && (Number(audit.still_failed || 0) > 0 || Number(audit.requeued_stuck || 0) > 0)) {
        const stillFailed = Number(audit.still_failed || 0);
        await recordOperationalAlert(sql, {
          severity: stillFailed >= 3 ? 'critical' : stillFailed > 0 ? 'error' : 'warn',
          source: 'sahl.reconcileIssues',
          message: String(audit.summary || `مراجعة سهل الساعية رصدت ${stillFailed} طلب فاشل و${Number(audit.requeued_stuck || 0)} معلق.`),
          metadata: {
            auditId: audit.id,
            stillFailed,
            requeuedStuck: Number(audit.requeued_stuck || 0),
            stillPending: Number(audit.still_pending || 0)
          },
          settings: rawSettings,
          dedupeKey: `sahl-reconcile:${stillFailed > 0 ? 'failed' : 'stuck'}`,
          // Hourly reconcile re-counts older failed rows; 6h window stops duplicate hourly alerts/dispatches.
          dedupeWindowSeconds: 21600,
          notifyAdmin: stillFailed > 0
        }).catch(() => {});
      }
      return result;
    }

    if (method === 'sahlAgentCommandAck') {
      const cmdId = String(args[0] || '');
      const status = args[1] === 'done' ? 'done' : 'failed';
      const resultText = String(args[2] || '').slice(0, 800);
      await sql.query(
        `UPDATE sahl_desktop_commands SET status=$2, result_text=$3, completed_at=NOW() WHERE id=$1`,
        [cmdId, status, resultText]
      );
      if (status === 'failed') {
        await recordOperationalAlert(sql, {
          severity: 'error',
          source: 'sahl.commandFailed',
          message: `فشل تنفيذ أمر عن بُعد على جهاز سهل (${cmdId}): ${resultText || 'بدون تفاصيل'}`,
          metadata: { cmdId, resultText },
          settings: rawSettings,
          dedupeKey: `sahl-cmd:${cmdId}`,
          dedupeWindowSeconds: 600,
          notifyAdmin: true
        }).catch(() => {});
      }
      return { ok: true };
    }
  }
  if(policies[method]&&!hasAny(user,policies[method])) throw forbidden();
  if (method === 'getSahlSyncDashboard') {
    const rawSettings = await (store.getStoreSettings ? store.getStoreSettings().catch(() => ({})) : {});
    const cfg = resolveSahlSyncSettings(rawSettings);
    return getSahlSyncDashboardData(sql, cfg);
  }
  if (method === 'getSahlAgentToken') {
    const rawSettings = await (store.getStoreSettings ? store.getStoreSettings().catch(() => ({})) : {});
    const cfg = resolveSahlSyncSettings(rawSettings);
    if (!rawSettings?.sahl_sync_settings?.agent_token && store.updateStoreSettings) {
      await store.updateStoreSettings({ ...(rawSettings || {}), sahl_sync_settings: cfg }).catch(() => {});
    }
    return { success: true, agent_token: cfg.agent_token };
  }
  if (method === 'regenerateSahlAgentToken') {
    const rawSettings = await (store.getStoreSettings ? store.getStoreSettings().catch(() => ({})) : {});
    const cfg = resolveSahlSyncSettings(rawSettings);
    const nextToken = `jsa_${randomBytes(24).toString('hex')}`;
    const nextCfg = { ...cfg, agent_token: nextToken };
    if (store.updateStoreSettings) {
      await store.updateStoreSettings({ ...(rawSettings || {}), sahl_sync_settings: nextCfg });
    }
    return { success: true, agent_token: nextToken };
  }
  if (method === 'saveSahlSyncConfig') {
    const patch = args[0] && typeof args[0] === 'object' ? args[0] : {};
    const rawSettings = await (store.getStoreSettings ? store.getStoreSettings().catch(() => ({})) : {});
    const cfg = resolveSahlSyncSettings(rawSettings);
    const nextReverse = normalizeReverseSyncTiming({ ...cfg.reverse_sync, ...(patch.reverse_sync || {}) });
    const baseWorkflows = Array.isArray(patch.workflows) ? patch.workflows : cfg.workflows;
    const syncedWorkflows = syncReverseWorkflowStepFlags(baseWorkflows, nextReverse);
    const wfChanged = syncedWorkflows !== baseWorkflows;
    const nextCfg = {
      ...cfg,
      ...patch,
      agent_token: cfg.agent_token, // Never overwrite via general config save
      sync_name_to_sahl: patch.sync_name_to_sahl !== undefined ? Boolean(patch.sync_name_to_sahl) : (cfg.sync_name_to_sahl !== false),
      treasury_map: { ...cfg.treasury_map, ...(patch.treasury_map || {}) },
      reverse_sync: nextReverse,
      stock_merge_mode: ['primary_only', 'sum_enabled', 'manual_review'].includes(String(patch.stock_merge_mode || cfg.stock_merge_mode || ''))
        ? String(patch.stock_merge_mode || cfg.stock_merge_mode)
        : cfg.stock_merge_mode,
      internal_transfer_accounts: Array.isArray(patch.internal_transfer_accounts)
        ? patch.internal_transfer_accounts.map((x: any) => String(x || '').trim()).filter(Boolean)
        : cfg.internal_transfer_accounts,
      branches: Array.isArray(patch.branches) ? resolveBranches(patch.branches) : cfg.branches,
      workflows: syncedWorkflows,
      ...(wfChanged ? { workflows_updated_at: new Date().toISOString() } : {}),
    };
    if (store.updateStoreSettings) {
      await store.updateStoreSettings({ ...(rawSettings || {}), sahl_sync_settings: nextCfg });
    }
    const { agent_token: _s, ...pub } = nextCfg;
    return { success: true, config: { ...pub, has_agent_token: true } };
  }
  if (method === 'saveSahlWorkflows') {
    const wfs = Array.isArray(args[0]) ? args[0] : DEFAULT_SAHL_WORKFLOWS;
    const rawSettings = await (store.getStoreSettings ? store.getStoreSettings().catch(() => ({})) : {});
    const cfg = resolveSahlSyncSettings(rawSettings);
    const revWf = wfs.find((w: any) => w?.id === 'reverse_sahl_to_server');
    const accStep = revWf?.steps?.find((s: any) => s?.tool === 'sync_accounts_from_sahl');
    const trStep = revWf?.steps?.find((s: any) => s?.tool === 'sync_treasury_from_sahl');
    const nextReverse = {
      ...cfg.reverse_sync,
      ...(accStep ? { watch_accounts_balance: accStep.enabled !== false } : {}),
      ...(trStep ? { watch_treasury_moves: trStep.enabled !== false } : {}),
    };
    const nextCfg = { ...cfg, reverse_sync: nextReverse, workflows: wfs, workflows_updated_at: new Date().toISOString() };
    if (store.updateStoreSettings) {
      await store.updateStoreSettings({ ...(rawSettings || {}), sahl_sync_settings: nextCfg });
    }
    return { success: true, workflows: wfs, workflows_updated_at: nextCfg.workflows_updated_at, tools: SAHL_TOOL_CATALOG };
  }
  if (method === 'enqueueSahlTestOrder') {
    const input = args[0] && typeof args[0] === 'object' ? args[0] : {};
    return enqueueOrderToSahlDesktop(sql, input);
  }
  if (method === 'runSahlReconcile') {
    const rawSettings = await (store.getStoreSettings ? store.getStoreSettings().catch(() => ({})) : {});
    const cfg = resolveSahlSyncSettings(rawSettings);
    const opts = args[0] && typeof args[0] === 'object' ? args[0] : { runType: 'manual', lookbackMinutes: 60 };
    return reconcileSahlDesktopHour(sql, cfg, { ...opts, runType: 'manual' });
  }
  if (method === 'retrySahlOrder') {
    await ensureSahlDesktopTables(sql);
    const idOrOrderId = String(args[0] || '').trim();
    const actionType = args[1] ? String(args[1]).trim() : '';
    if (actionType) {
      await sql.query(
        `UPDATE sahl_desktop_orders SET status='pending', agent_id=NULL, claimed_at=NULL, last_error='', updated_at=NOW()
         WHERE id=$1 OR (order_id=$1 AND COALESCE(action_type, 'sale')=$2)`,
        [idOrOrderId, actionType]
      );
    } else {
      await sql.query(
        `UPDATE sahl_desktop_orders SET status='pending', agent_id=NULL, claimed_at=NULL, last_error='', updated_at=NOW()
         WHERE id=$1 OR (order_id=$1 AND COALESCE(action_type, 'sale')='sale')`,
        [idOrOrderId]
      );
    }
    return { success: true };
  }
  if (method === 'cancelSahlOrder') {
    const input = args[0] && typeof args[0] === 'object' ? args[0] : { orderId: String(args[0] || '') };
    return enqueueCancelToSahlDesktop(sql, {
      orderId: String(input.orderId || '').trim(),
      orderNumber: String(input.orderNumber || '').trim(),
      reason: String(input.reason || 'إلغاء يدوي من استوديو سهل'),
      source: 'sahl_studio_cancel',
    });
  }
  if (method === 'saveSahlItemAlias') {
    const rawSettings = await (store.getStoreSettings ? store.getStoreSettings().catch(() => ({})) : {});
    const cfg = resolveSahlSyncSettings(rawSettings);
    const input = args[0] && typeof args[0] === 'object' ? args[0] : {};
    return saveSahlItemAlias(sql, input, cfg);
  }
  if (method === 'resolveSahlCustomerAlias') {
    const input = args[0] && typeof args[0] === 'object' ? args[0] : {};
    return resolveSahlCustomerAlias(sql, input);
  }
  if (method === 'createSahlBranchTransfer') {
    const input = args[0] && typeof args[0] === 'object' ? args[0] : {};
    return createSahlBranchTransfer(sql, input);
  }
  if (method === 'confirmSahlBranchTransfer') {
    const rawSettings = await (store.getStoreSettings ? store.getStoreSettings().catch(() => ({})) : {});
    const cfg = resolveSahlSyncSettings(rawSettings);
    const input = args[0] && typeof args[0] === 'object' ? args[0] : {};
    return confirmSahlBranchTransfer(sql, input, cfg);
  }
  if (method === 'assignProductBarcode') {
    const input = args[0] && typeof args[0] === 'object' ? args[0] : {};
    const productId = String(input.productId || '').trim();
    const branchId = String(input.branchId || 'retail_main').trim() || 'retail_main';
    const barcode = String(input.barcode || '')
      .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[\s\u200B-\u200D\uFEFF]+/g, '')
      .trim();
    if (!productId || !barcode || barcode.length < 6 || barcode.length > 64 || !/^[A-Za-z0-9._-]+$/.test(barcode)) {
      throw fail(400, 'معرّف المنتج وباركود صحيح (6 إلى 64 حرف/رقم إنجليزي) مطلوبان.');
    }
    const existingRows = await sql.query(
      `SELECT id, name_ar, name_en, specs FROM products WHERE id = $1 LIMIT 1`,
      [productId]
    );
    const existing = existingRows?.[0];
    if (!existing) throw fail(404, 'المنتج غير موجود.');

    // Prevent assigning the exact same barcode to two different products
    const conflictRows = await sql.query(
      `SELECT id, name_ar FROM products
       WHERE id <> $1
         AND (specs->>'الباركود الدولي') = $2
       LIMIT 1`,
      [productId, barcode]
    ).catch(() => []);
    if (conflictRows?.length) {
      throw fail(409, `هذا الباركود مسجّل بالفعل على منتج آخر: «${conflictRows[0].name_ar || conflictRows[0].id}».`);
    }

    const oldSpecs = existing.specs && typeof existing.specs === 'object' ? existing.specs : {};
    const pData = oldSpecs.__product_data && typeof oldSpecs.__product_data === 'object' ? oldSpecs.__product_data : {};
    const oldBarcode = String(oldSpecs['الباركود الدولي'] || '').trim();
    const sku = String(pData.sku || '').trim();
    const code = String(pData.source_item_code || oldSpecs['كود الصنف'] || sku || '').trim();
    const name = String(existing.name_ar || existing.name_en || productId).trim();

    await sql.query(
      `UPDATE products
       SET specs = jsonb_set(COALESCE(specs, '{}'::jsonb), '{الباركود الدولي}', to_jsonb($2::text), true),
           updated_at = NOW()
       WHERE id = $1`,
      [productId, barcode]
    );
    if (oldBarcode && oldBarcode !== barcode) {
      await sql.query(
        `DELETE FROM sahl_item_aliases WHERE branch_id = $1 AND branch_item_key = $2 AND product_id = $3`,
        [branchId, oldBarcode, productId]
      ).catch(() => {});
    }
    await sql.query(
      `INSERT INTO sahl_item_aliases (id, branch_id, branch_item_key, product_id, manufacturer_barcode, note, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'باركود محفوظ من شاشة الجرد والملصقات', NOW())
       ON CONFLICT (branch_id, branch_item_key) DO UPDATE SET
         product_id = EXCLUDED.product_id, manufacturer_barcode = EXCLUDED.manufacturer_barcode, updated_at = NOW()`,
      [`sia-${randomBytes(6).toString('hex')}`, branchId, barcode, productId, barcode]
    ).catch(() => {});

    let sahlQueued = false;
    if (oldBarcode !== barcode) {
      const sahlRes = await enqueueBarcodeUpdateToSahlDesktop(sql, {
        productId,
        name,
        sku,
        code,
        oldBarcode: oldBarcode || sku || code || productId,
        newBarcode: barcode,
        branchId,
      }).catch(() => ({ queued: false }));
      sahlQueued = Boolean(sahlRes?.queued);
    }
    if (!deps && user) {
      await logAudit({
        actorId: user.id,
        actorName: user.name,
        action: 'PRODUCT_BARCODE_UPDATED',
        entity: 'product',
        entityId: productId,
        after: { oldBarcode, barcode, branchId, sahlQueued },
      }).catch(() => {});
    }
    return { success: true, productId, barcode, oldBarcode, sahlQueued };
  }
  if (method === 'pushNewProductToSahl') {
    const input = args[0] && typeof args[0] === 'object' ? args[0] : {};
    const productId = String(input.productId || '').trim();
    const branchId = String(input.branchId || 'retail_main').trim() || 'retail_main';
    const rows = await sql.query(`SELECT id, name_ar, name_en, price, stock_quantity, specs FROM products WHERE id = $1 LIMIT 1`, [productId]);
    if (!rows?.length) throw fail(404, 'المنتج غير موجود.');
    const p = rows[0];
    const specs = p.specs && typeof p.specs === 'object' ? p.specs : {};
    const pData = specs.__product_data && typeof specs.__product_data === 'object' ? specs.__product_data : {};
    const barcode = String(input.barcode || specs['الباركود الدولي'] || pData.sku || p.id).trim();
    const code = String(pData.source_item_code || pData.sku || '').trim();
    const ts = String(Date.now()).slice(-6);
    const created = await enqueueOrderToSahlDesktop(sql, {
      orderId: `ITEM-${p.id}-${ts}`,
      orderNumber: `NEW-${ts}`,
      actionType: 'create_item',
      branchId,
      source: 'admin_new_item',
      notes: `إضافة صنف جديد من Joe Store: ${p.name_ar || p.name_en}`,
      items: [{ barcode, code, productId: p.id, name: String(p.name_ar || p.name_en || p.id), quantity: 1, unitPrice: Number(p.price || 0) }],
    });
    const initQty = Number(input.initialQty ?? p.stock_quantity ?? 0);
    let stockJob = null;
    if (Number.isFinite(initQty) && initQty > 0) {
      stockJob = await enqueueOrderToSahlDesktop(sql, {
        orderId: `STK-INIT-${p.id}-${ts}`,
        orderNumber: `STK-${ts}`,
        actionType: 'stocktake',
        branchId,
        source: 'admin_new_item_stock',
        notes: `كمية افتتاحية بعد إضافة الصنف ${p.name_ar || p.id}`,
        items: [{ barcode, code, productId: p.id, name: String(p.name_ar || p.name_en || p.id), quantity: Math.floor(initQty), unitPrice: -1 }],
      });
    }
    return { success: true, createJob: created, stockJob };
  }
  if (method === 'applyStocktakeToSahl') {
    const input = args[0] && typeof args[0] === 'object' ? args[0] : {};
    const entries = Array.isArray(input.items) ? input.items : [];
    const branchId = String(input.branchId || 'retail_main').trim() || 'retail_main';
    const createMissing = input.createMissingItems !== false;
    if (!entries.length) throw fail(400, 'لا توجد أصناف معدودة لتطبيق الجرد.');
    const rawSettings = await (store.getStoreSettings ? store.getStoreSettings().catch(() => ({})) : {});
    const cfg = resolveSahlSyncSettings(rawSettings);
    const hideZero = cfg.reverse_sync?.out_of_stock_mode !== 'whatsapp_inquiry' && Boolean(cfg.reverse_sync?.hide_when_zero);

    const validEntries = entries.slice(0, 200)
      .map((entry: any) => ({
        pid: String(entry?.productId || '').trim(),
        countedQty: Math.floor(Number(entry?.countedQty)),
        barcode: String(entry?.barcode || '').trim(),
      }))
      .filter(e => e.pid && Number.isFinite(e.countedQty) && e.countedQty >= 0);
    if (!validEntries.length) throw fail(400, 'لم يتم تحديث أي صنف صالح.');

    const uniquePids = Array.from(new Set(validEntries.map(e => e.pid)));
    const [pRowsAll, branchRowsAll] = await Promise.all([
      sql.query(`SELECT id, name_ar, name_en, price, specs FROM products WHERE id = ANY($1)`, [uniquePids]),
      sql.query(`SELECT product_id, item_key FROM sahl_branch_items WHERE branch_id = $1 AND product_id = ANY($2)`, [branchId, uniquePids]).catch(() => [])
    ]);
    const productById = new Map<string, any>((Array.isArray(pRowsAll) ? pRowsAll : []).map((r: any) => [String(r.id), r]));
    const itemKeyByProductId = new Map<string, string>((Array.isArray(branchRowsAll) ? branchRowsAll : []).map((r: any) => [String(r.product_id), String(r.item_key)]));

    const queueItems: any[] = [];
    const branchUpserts: any[] = [];
    const productUpdates: Array<{ id: string; stock_quantity: number }> = [];
    let updatedCount = 0;
    for (const entry of validEntries) {
      const p = productById.get(entry.pid);
      if (!p) continue;
      const specs = p.specs && typeof p.specs === 'object' ? p.specs : {};
      const pData = specs.__product_data && typeof specs.__product_data === 'object' ? specs.__product_data : {};
      const barcode = String(entry.barcode || specs['الباركود الدولي'] || pData.sku || p.id).trim();
      const code = String(pData.source_item_code || pData.sku || '').trim();
      const targetItemKey = itemKeyByProductId.get(entry.pid) || barcode;
      branchUpserts.push({
        branch_id: branchId,
        item_key: targetItemKey,
        manufacturer_barcode: barcode,
        internal_code: code,
        item_name: String(p.name_ar || p.name_en || p.id),
        product_id: entry.pid,
        stock_qty: entry.countedQty,
        retail_price: Number(p.price || 0),
      });
      productUpdates.push({ id: entry.pid, stock_quantity: entry.countedQty });
      updatedCount++;
      queueItems.push({
        barcode,
        barcodes: Array.from(new Set([barcode, specs['الباركود الدولي'], pData.sku, code, p.id].filter(Boolean))),
        code,
        productId: p.id,
        name: String(p.name_ar || p.name_en || p.id),
        quantity: entry.countedQty,
        unitPrice: Number(p.price || 0),
      });
    }
    if (!queueItems.length) throw fail(400, 'لم يتم تحديث أي صنف صالح.');

    if (branchUpserts.length > 0) {
      await sql.query(
        `INSERT INTO sahl_branch_items (
           branch_id, item_key, manufacturer_barcode, internal_code, item_name,
           product_id, stock_qty, retail_price, updated_at
         )
         SELECT
           u.branch_id, u.item_key, u.manufacturer_barcode, u.internal_code, u.item_name,
           u.product_id, u.stock_qty, u.retail_price, NOW()
         FROM jsonb_to_recordset($1::jsonb) AS u(
           branch_id text, item_key text, manufacturer_barcode text, internal_code text,
           item_name text, product_id text, stock_qty integer, retail_price numeric
         )
         ON CONFLICT (branch_id, item_key) DO UPDATE SET
           stock_qty = EXCLUDED.stock_qty,
           product_id = COALESCE(EXCLUDED.product_id, sahl_branch_items.product_id),
           updated_at = NOW()`,
        [JSON.stringify(branchUpserts)]
      ).catch(() => {});
    }

    let fallbackUpdates = productUpdates;
    if (cfg.stock_merge_mode === 'sum_enabled') {
      const notApplied: Array<{ id: string; stock_quantity: number }> = [];
      for (let i = 0; i < productUpdates.length; i += 10) {
        const slice = productUpdates.slice(i, i + 10);
        const results = await Promise.all(
          slice.map(async u => {
            const merged = await recomputeProductStockFromBranches(sql, u.id, cfg).catch(() => ({ applied: false }));
            return merged?.applied ? null : u;
          })
        );
        for (const miss of results) if (miss) notApplied.push(miss);
      }
      fallbackUpdates = notApplied;
    }
    if (fallbackUpdates.length > 0) {
      if (hideZero) {
        await sql.query(
          `UPDATE products p
           SET stock_quantity = u.stock_quantity, is_active = (u.stock_quantity > 0), updated_at = NOW()
           FROM jsonb_to_recordset($1::jsonb) AS u(id text, stock_quantity integer)
           WHERE p.id = u.id`,
          [JSON.stringify(fallbackUpdates)]
        );
      } else {
        await sql.query(
          `UPDATE products p
           SET stock_quantity = u.stock_quantity, updated_at = NOW()
           FROM jsonb_to_recordset($1::jsonb) AS u(id text, stock_quantity integer)
           WHERE p.id = u.id`,
          [JSON.stringify(fallbackUpdates)]
        );
      }
    }

    const batchTag = String(Date.now()).slice(-6);
    let createJob = null;
    if (createMissing) {
      createJob = await enqueueOrderToSahlDesktop(sql, {
        orderId: `ITEM-BATCH-${batchTag}`,
        orderNumber: `NEW-${batchTag}`,
        actionType: 'create_item',
        branchId,
        source: 'stocktake_ensure_items',
        notes: `التأكد من وجود أصناف الجرد #${batchTag} قبل التعديل في سهل`,
        items: queueItems,
      });
    }
    const stkJob = await enqueueOrderToSahlDesktop(sql, {
      orderId: `STK-BATCH-${batchTag}`,
      orderNumber: `STK-${batchTag}`,
      actionType: 'stocktake',
      branchId,
      source: 'admin_stocktake',
      notes: String(input.notes || `جرد فعلي من لوحة Joe Store (${updatedCount} صنف)`),
      items: queueItems,
    });
    if (!deps) {
      await logAudit({ actorId: user?.id, actorName: user?.name, action: 'STOCKTAKE_APPLIED_AND_QUEUED', entity: 'inventory', entityId: `STK-${batchTag}`, after: { branchId, updatedCount, createMissing } }).catch(() => {});
    }
    return { success: true, updatedCount, branchId, createJob, stocktakeJob: stkJob };
  }
  if (method === 'triggerSahlManualTask') {
    await ensureSahlDesktopTables(sql);
    const input = args[0] && typeof args[0] === 'object' ? args[0] : {};
    const cmdId = `scmd-${randomBytes(8).toString('hex')}`;
    const branchId = String(input.branchId || input.branch_id || 'retail_main').trim() || 'retail_main';
    await sql.query(
      `INSERT INTO sahl_desktop_commands (id, branch_id, kind, payload_json, status) VALUES ($1,$2,$3,$4::jsonb,'pending')`,
      [cmdId, branchId, String(input.kind || 'run_workflow'), JSON.stringify(input.payload || {})]
    );
    return { success: true, id: cmdId, branchId };
  }
  if (method === 'applySahlReverseEvent') {
    await ensureSahlDesktopTables(sql);
    const eventId = String(args[0] || '').trim();
    const rawSettings = await (store.getStoreSettings ? store.getStoreSettings().catch(() => ({})) : {});
    const cfg = resolveSahlSyncSettings(rawSettings);
    const rows = await sql.query(`SELECT * FROM sahl_desktop_events WHERE event_id=$1 LIMIT 1`, [eventId]);
    if (!rows.length) throw fail(404, 'الحدث غير موجود.');
    return applySingleReverseEventToStore(sql, rows[0], { ...cfg.reverse_sync, auto_apply_stock_to_store: true, auto_apply_price_to_store: true }, cfg);
  }
  if(method==='createImageUploadUrl') {
    const input = args[0] && typeof args[0] === 'object' ? args[0] : {};
    const folder = String(input.folder || 'products').trim();
    const contentType = normalizeMediaContentType(input.contentType || 'image/webp');
    if (!contentType) throw fail(400, 'نوع الصورة غير مدعوم للرفع السحابي.');
    const mediaCfg = resolveMediaConfig();
    if (!mediaCfg.configured) {
      return { configured: false };
    }
    const key = buildMediaObjectKey(folder, contentType);
    const presigned = presignMediaPutUrl(mediaCfg, { key, contentType });
    return { configured: true, ...presigned };
  }
  if(method==='fetchProductImageForExport') {
    const productId = String(args[0] || '').trim();
    const rawImageUrl = String(args[1] || '').trim();
    const sourceTable = args[2] === 'scraped_products' ? 'scraped_products' : 'products';
    if (!productId || !rawImageUrl) {
      throw fail(400, 'معرّف المنتج ورابط الصورة مطلوبان.');
    }
    if (sourceTable === 'scraped_products' && !hasAny(user, ['scraped_catalog'])) {
      throw forbidden();
    }
    if (sourceTable === 'products' && !hasAny(user, ['products'])) {
      throw forbidden();
    }
    const mediaCfg = resolveMediaConfig();
    const isStoreMediaUrl = Boolean(
      mediaCfg.configured && (
        (mediaCfg.cdnBaseUrl && rawImageUrl.startsWith(`${mediaCfg.cdnBaseUrl}/`)) ||
        (mediaCfg.endpoint && rawImageUrl.startsWith(`${mediaCfg.endpoint}/${mediaCfg.bucket}/`))
      )
    );
    const rows = sourceTable === 'scraped_products'
      ? await sql`SELECT id, images, extra_data FROM scraped_products WHERE id = ${productId} LIMIT 1`
      : await sql`SELECT id, images, specs FROM products WHERE id = ${productId} LIMIT 1`;
    const row = rows?.[0];
    if (!row && !isStoreMediaUrl) {
      throw fail(404, 'المنتج غير موجود في قاعدة البيانات.');
    }
    if (!isStoreMediaUrl) {
      const allowedUrls = new Set<string>(sourceTable === 'products' ? collectRowExportImageSet(row) : []);
      if (sourceTable === 'scraped_products') {
        const addUrl = (val: unknown) => {
          if (typeof val === 'string' && val.trim()) allowedUrls.add(val.trim());
        };
        if (Array.isArray(row?.images)) row.images.forEach(addUrl);
        const extra = typeof row?.extra_data === 'string'
          ? (() => { try { return JSON.parse(row.extra_data); } catch { return null; } })()
          : row?.extra_data;
        if (extra && typeof extra === 'object') {
          if (Array.isArray(extra.feature_banners)) {
            for (const b of extra.feature_banners) addUrl(b?.image_url);
          }
        }
      }
      if (!allowedUrls.has(rawImageUrl)) {
        throw fail(403, 'رابط الصورة غير مسجل ضمن صور هذا المنتج.');
      }
    }
    const fetchImpl: typeof fetch = deps?.fetch || fetch;
    const lookupImpl: typeof lookup = deps?.lookup || lookup;
    let currentUrl = await assertSafePublicImageUrl(rawImageUrl, lookupImpl);
    let response: Response | null = null;
    for (let hop = 0; hop < 3; hop++) {
      response = await fetchWithTimeout(
        currentUrl.toString(),
        { method: 'GET', redirect: 'manual', headers: { Accept: 'image/jpeg,image/png,image/webp,image/gif,image/avif,*/*;q=0.5' } },
        8000,
        fetchImpl
      );
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) throw fail(502, 'إعادة توجيه غير صالحة للصورة.');
        currentUrl = await assertSafePublicImageUrl(new URL(location, currentUrl).toString(), lookupImpl);
        continue;
      }
      break;
    }
    if (!response || !response.ok) {
      throw fail(502, 'تعذر تحميل الصورة من المصدر الخارجي.');
    }
    const contentType = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!EXPORT_IMAGE_MIME_RE.test(contentType)) {
      throw fail(415, 'الملف المسترجع ليس صورة صالحة.');
    }
    const declaredLen = Number(response.headers.get('content-length') || '0');
    if (Number.isFinite(declaredLen) && declaredLen > MAX_EXPORT_PROXY_IMAGE_BYTES) {
      throw fail(413, 'حجم الصورة أكبر من الحد المسموح للتصدير.');
    }
    const arrayBuf = await response.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_EXPORT_PROXY_IMAGE_BYTES) {
      throw fail(413, 'حجم الصورة غير صالح أو يتجاوز 2.5 ميجابايت.');
    }
    return {
      base64: Buffer.from(arrayBuf).toString('base64'),
      contentType: contentType === 'image/jpg' ? 'image/jpeg' : contentType
    };
  }
  if(method==='getPrintAdminConfig') {
    const current = store.getStoreSettings ? (await store.getStoreSettings().catch(() => null)) || {} : {};
    const ps = { ...(current.print_settings || {}) };
    if (!ps.print_station_token) {
      ps.print_station_token = `jps_${randomBytes(18).toString('hex')}`;
      if (store.updateStoreSettings) {
        await store.updateStoreSettings({ ...current, print_settings: ps }).catch(() => {});
      }
    }
    const pushConfig = !deps ? getPrintPushClientConfig() : null;
    return { print_settings: ps, ...(pushConfig ? { push: pushConfig } : {}) };
  }
  if(method==='regeneratePrintStationToken') {
    const current = store.getStoreSettings ? (await store.getStoreSettings().catch(() => null)) || {} : {};
    const nextToken = `jps_${randomBytes(18).toString('hex')}`;
    const ps = { ...(current.print_settings || {}), print_station_token: nextToken };
    if (store.updateStoreSettings) {
      await store.updateStoreSettings({ ...current, print_settings: ps });
      printAuthCache = null;
    }
    if (!deps && user) {
      await logAudit({ actorId: user.id, actorName: user.name, action: 'PRINT_TOKEN_REGENERATED', entity: 'settings', entityId: 'main' });
    }
    return { success: true, print_station_token: nextToken };
  }
  if(['setupTotp','confirmTotp','disableTotp'].includes(method)) {
    if(!user||user.id!==args[0]||(!isFullAdmin(user)&&!canAccessSection(user,'security'))) throw forbidden();
    const rows=await sql`SELECT totp_enabled,totp_secret,password_hash,totp_pending_secret FROM users WHERE id=${user.id}`;
    const row=rows[0];
    if(method==='setupTotp') {
      if(row.totp_enabled) throw fail(400,'عطّل المصادقة الحالية بكود التطبيق أولًا قبل تجهيز مفتاح جديد.');
      const secret=generateTotpSecret();
      await sql`UPDATE users SET totp_pending_secret=${secret} WHERE id=${user.id}`;
      return {success:true,secret,otpauthUrl:totpAuthUrl(secret,user.email)};
    }
    if(method==='confirmTotp') {
      const rl = await checkRateLimit(sql, { key: `totp-verify:${user.id}`, maxHits: 8, windowSeconds: 900, blockSeconds: 900 });
      if (!rl.allowed) throw fail(429, 'محاولات كود مصادقة كثيرة. انتظر قليلاً ثم أعد المحاولة.');
      if(!verifyTotpCode(row?.totp_pending_secret,args[1])) throw fail(400,'كود التفعيل غير صحيح.');
      await clearRateLimit(sql, `totp-verify:${user.id}`).catch(() => {});
      await sql`UPDATE users SET totp_secret=totp_pending_secret,totp_pending_secret=NULL,totp_enabled=true WHERE id=${user.id}`;
      await sql`DELETE FROM app_sessions WHERE user_id=${user.id}`;
      await issueSession(req,res,user.id,sql);
    } else {
      const rl = await checkRateLimit(sql, { key: `totp-disable:${user.id}`, maxHits: 8, windowSeconds: 900, blockSeconds: 900 });
      if (!rl.allowed) throw fail(429, 'محاولات كود مصادقة كثيرة. انتظر قليلاً ثم أعد المحاولة.');
      if(!verifyTotpCode(row?.totp_secret,args[1])) throw fail(400,'أدخل كود تطبيق المصادقة الحالي لتعطيل الحماية.');
      await clearRateLimit(sql, `totp-disable:${user.id}`).catch(() => {});
      await sql`UPDATE users SET totp_secret=NULL,totp_pending_secret=NULL,totp_enabled=false WHERE id=${user.id}`;
    }
    return {success:true};
  }
async function isHideAllPricesActive(store: any): Promise<boolean> {
  if (!store || typeof store.getStoreSettings !== 'function') return false;
  try {
    const s = await store.getStoreSettings();
    return s?.hide_all_prices === true;
  } catch {
    return false;
  }
}

  if(method==='getProducts') {
    const params={...(args[0]||{})},privileged=hasAny(user,productSections);
    if(!privileged) {
      const ip = extractClientIp(req);
      if (ip && ip !== 'unknown') {
        const rl = await checkRateLimit(sql, {
          key: `catalog:${ip}`,
          maxHits: 45,
          windowSeconds: 60,
          blockSeconds: 300
        });
        if (!rl.allowed) {
          throw Object.assign(
            fail(429, 'تم رصد طلبات سريعة متكررة على الكتالوج. انتظر قليلاً ثم أعد المحاولة (BOT_CHECK_DETECTED).'),
            { code: 'BOT_CHECK_DETECTED', retryAfterSeconds: rl.retryAfterSeconds }
          );
        }
      }
    }
    params.includeHidden=privileged&&params.includeHidden===true;
    params.summary=Boolean(!params.includeHidden && params.summary === true);
    params.limit=Math.max(1,Math.min(300,Number(params.limit)||50));params.offset=Math.max(0,Number(params.offset)||0);
    const [result, hidePrices] = await Promise.all([
      store.getProducts(params),
      privileged ? Promise.resolve(false) : isHideAllPricesActive(store)
    ]);
    return {...result,products:result.products.map((p:any)=>safeProduct(p,privileged,params.summary,hidePrices))};
  }
  if(method==='getProductById') {
    const privileged=hasAny(user,productSections);
    const productId=String(args[0]||'').trim();
    if(!productId || typeof store.getProductById!=='function') return null;
    const [item, hidePrices] = await Promise.all([
      store.getProductById(productId, privileged),
      privileged ? Promise.resolve(false) : isHideAllPricesActive(store)
    ]);
    return item ? safeProduct(item, privileged, false, hidePrices) : null;
  }
  if(method==='getOrders') {
    if(hasAny(user,orderSections)) return store.getOrders();
    if(!user) return [];
    const rows=await sql`
      SELECT id, order_number, customer_id, customer_name, customer_phone, customer_email,
             governorate, address, notes, items, subtotal, shipping_fee, discount, coupon_code,
             idempotency_key, invoice_number, print_status, printed_at, total, payment_method,
             payment_status, payment_reference, status, courier_name, packed_at, packed_by,
             cancellation_reason, cancelled_by, cancelled_at, created_at, updated_at
      FROM orders
      WHERE lower(customer_email)=${user.email.toLowerCase()}
      ORDER BY created_at DESC
      LIMIT 100
    `;
    return rows.map(mapRowToOrder);
  }
  if(method==='getOrdersPaginated') {
    if(!hasAny(user,orderSections)) throw forbidden();
    return store.getOrdersPaginated(args[0] || {});
  }
  if(method==='getAdminPaymentAttempts') {
    if(!hasAny(user,orderSections)) throw forbidden();
    if (typeof deps?.getAdminPaymentAttempts === 'function') return deps.getAdminPaymentAttempts(sql, args[0] || {});
    const mod = await import('../server/paymentAttempts.js');
    return mod.getAdminPaymentAttempts(sql, args[0] || {});
  }
  if(method==='getMyPoints') {
    const rawSettings = store.getStoreSettings ? await store.getStoreSettings().catch(() => null) : null;
    return getUserPointsSummary(sql, user?.id || null, rawSettings);
  }
  if(method==='getAdminPointsOverview') {
    const rawSettings = store.getStoreSettings ? await store.getStoreSettings().catch(() => null) : null;
    return getAdminPointsOverview(sql, rawSettings);
  }
  if(method==='savePointsSettings') {
    const current = store.getStoreSettings ? (await store.getStoreSettings().catch(() => null)) || {} : {};
    const nextPointsSettings = resolvePointsSettings({ points_settings: args[0] });
    const updated = { ...current, points_settings: nextPointsSettings };
    const saved = store.updateStoreSettings ? await store.updateStoreSettings(updated) : { success: true };
    if (!deps && user) {
      await logAudit({
        actorId: user.id,
        actorName: user.name,
        action: 'POINTS_SETTINGS_UPDATED',
        entity: 'settings',
        entityId: 'points_settings',
        after: nextPointsSettings
      });
    }
    return { success: saved?.success !== false, points_settings: nextPointsSettings };
  }
  if(method==='adminAdjustUserPoints') {
    const input = args[0] && typeof args[0] === 'object' ? args[0] : {};
    const rawSettings = store.getStoreSettings ? await store.getStoreSettings().catch(() => null) : null;
    const cfg = resolvePointsSettings(rawSettings);
    const resAdj = await adminAdjustCustomerPoints(sql, {
      userId: input.userId,
      deltaPoints: input.deltaPoints,
      note: input.note,
      expiryMonths: input.expiryMonths !== undefined ? Number(input.expiryMonths) : cfg.expiry_months,
      actorId: user.id
    });
    if (!resAdj.success) throw fail(400, resAdj.error || 'تعذر تعديل نقاط العميل.');
    if (!deps && user) {
      await logAudit({
        actorId: user.id,
        actorName: user.name,
        action: 'ADMIN_POINTS_ADJUSTED',
        entity: 'user',
        entityId: String(input.userId || ''),
        after: { deltaPoints: input.deltaPoints, note: input.note }
      });
    }
    return resAdj;
  }
  if(method==='getStoreSettings') {
    const raw = store.getStoreSettings ? await store.getStoreSettings() : null;
    return safeSettings(raw);
  }
  if(method==='updateStoreSettings') {
    if(!isFullAdmin(user) && !hasAny(user,['overview','products','inventory','settings'])) throw forbidden();
    const incoming = args[0] && typeof args[0] === 'object' ? { ...args[0] } : {};
    if (typeof incoming.store_email === 'string') {
      const cleanEmail = incoming.store_email.trim();
      if (
        cleanEmail &&
        (cleanEmail.length < 5 ||
          cleanEmail.length > 254 ||
          /[\r\n\u0000]/.test(cleanEmail) ||
          !/^[^\s@<>()[\]\\,;:"']+@[^\s@<>()[\]\\,;:"']+\.[^\s@<>()[\]\\,;:"']{2,}$/.test(cleanEmail))
      ) {
        throw fail(400, 'يرجى إدخال بريد إلكتروني صحيح للتواصل.');
      }
      incoming.store_email = cleanEmail;
    }
    let current: any = {};
    try {
      current = store.getStoreSettings ? (await store.getStoreSettings()) || {} : {};
    } catch {
      throw fail(503, 'تعذر قراءة إعدادات المتجر الحالية لحفظ التعديلات بأمان. حاول مرة أخرى.');
    }
    for (const secretKey of [
      'whatsapp_automation_url',
      'whatsapp_automation_email',
      'whatsapp_automation_pass',
      'ai_agent_config',
      'payment_gateway_api_key',
      'payment_gateway_secret_key',
      'payment_gateway_hmac_secret',
      'payment_gateway_provider',
      'payment_gateway_mode',
      'payment_gateway_merchant_id',
      'payment_gateway_public_key',
      'payment_gateway_card_integration_id',
      'payment_gateway_wallet_integration_id',
      'payment_gateway_instapay_integration_id',
      'payment_gateway_enable_card',
      'payment_gateway_enable_wallet',
      'payment_gateway_enable_instapay'
    ]) {
      if (current[secretKey] !== undefined) incoming[secretKey] = current[secretKey];
      else delete incoming[secretKey];
    }
    const canEditProtectedSettings = isFullAdmin(user) || hasAny(user, ['settings', 'overview']);
    for (const gatedKey of [
      'coupons',
      'shipping_fee_default',
      'custom_shipping_rates',
      'free_shipping_threshold',
      'free_shipping_enabled',
      'admin_alert_whatsapp_number',
      'auto_alert_admin_on_order',
      'whatsapp_auto_triggers',
      'whatsapp_templates',
      'policy_pages',
      'print_settings',
      'sahl_sync_settings',
      'points_settings',
      'deposit_settings'
    ]) {
      if (!canEditProtectedSettings) {
        if (current[gatedKey] !== undefined) incoming[gatedKey] = current[gatedKey];
        else delete incoming[gatedKey];
      }
    }
    for (const cfgKey of [
      'admin_alert_whatsapp_number',
      'auto_alert_admin_on_order',
      'whatsapp_templates',
      'whatsapp_auto_triggers',
      'policy_pages',
      'ga4_measurement_id',
      'gsc_verification_token',
      'meta_pixel_id',
      'meta_pixel_enabled',
      'meta_domain_verification_token',
      'meta_capi_enabled',
      'commercial_register',
      'tax_id',
      'vat_rate',
      'data_retention_months',
      'dpo_contact_email',
      'store_email',
      'store_maps_url',
      'print_settings',
      'sahl_sync_settings',
      'deposit_settings',
      'free_shipping_enabled',
      'hide_all_prices',
      'points_settings',
      'coupons',
      'shipping_fee_default',
      'custom_shipping_rates',
      'free_shipping_threshold'
    ]) {
      if (incoming[cfgKey] === undefined && current[cfgKey] !== undefined) {
        incoming[cfgKey] = current[cfgKey];
      }
    }
    if (incoming.deposit_settings !== undefined) {
      if (!canEditProtectedSettings) {
        if (current.deposit_settings !== undefined) incoming.deposit_settings = current.deposit_settings;
        else delete incoming.deposit_settings;
      } else if (incoming.deposit_settings && typeof incoming.deposit_settings === 'object') {
        const prevDeposit = current.deposit_settings && typeof current.deposit_settings === 'object' ? current.deposit_settings : {};
        const nextAllowCod =
          incoming.deposit_settings.allow_cod !== undefined
            ? incoming.deposit_settings.allow_cod === true
            : prevDeposit.allow_cod === true;
        incoming.deposit_settings = {
          ...prevDeposit,
          ...incoming.deposit_settings,
          allow_cod: nextAllowCod
        };
        if (!deps && user && (prevDeposit.allow_cod === true) !== nextAllowCod) {
          await logAudit({
            actorId: user.id,
            actorName: user.name,
            action: nextAllowCod ? 'TEST_NO_PAYMENT_MODE_ENABLED' : 'TEST_NO_PAYMENT_MODE_DISABLED',
            entity: 'settings',
            entityId: 'deposit_settings.allow_cod',
            after: { allow_cod: nextAllowCod }
          }).catch(() => {});
        }
      }
    }
    if (incoming.points_settings && typeof incoming.points_settings === 'object') {
      incoming.points_settings = resolvePointsSettings(incoming);
    }
    if (incoming.print_settings && typeof incoming.print_settings === 'object' && current.print_settings?.print_station_token) {
      incoming.print_settings = {
        ...incoming.print_settings,
        print_station_token: current.print_settings.print_station_token
      };
    }
    // safeSettings() redacts sahl_sync_settings to { out_of_stock_mode } for public reads,
    // and StoreContext echoes that stub back on every updateStoreSettings call. Always
    // preserve the stored sahl_sync_settings here; edits go through dedicated Sahl RPCs.
    if (current.sahl_sync_settings !== undefined) {
      incoming.sahl_sync_settings = current.sahl_sync_settings;
    } else {
      delete incoming.sahl_sync_settings;
    }
    if (Array.isArray(incoming.coupons) && Array.isArray(current.coupons)) {
      const prevUsedByMap = new Map<string, string[]>();
      for (const cp of current.coupons) {
        const key = String(cp?.code || '').trim().toUpperCase();
        if (key && Array.isArray(cp?.used_by) && cp.used_by.length > 0) {
          prevUsedByMap.set(key, cp.used_by);
        }
      }
      incoming.coupons = incoming.coupons.map((cp: any) => {
        if (!cp || typeof cp !== 'object') return cp;
        const key = String(cp.code || '').trim().toUpperCase();
        const prevUsed = prevUsedByMap.get(key) || [];
        if (prevUsed.length === 0) return cp;
        const incomingUsed = Array.isArray(cp.used_by) ? cp.used_by : [];
        return { ...cp, used_by: Array.from(new Set([...prevUsed, ...incomingUsed])) };
      });
    }
    if (incoming.hide_all_prices !== undefined) {
      const prevHideAllPrices = current.hide_all_prices === true;
      const nextHideAllPrices = incoming.hide_all_prices === true;
      incoming.hide_all_prices = nextHideAllPrices;
      if (!deps && user && prevHideAllPrices !== nextHideAllPrices) {
        await logAudit({
          actorId: user.id,
          actorName: user.name,
          action: nextHideAllPrices ? 'ALL_PRICES_HIDDEN' : 'ALL_PRICES_RESTORED',
          entity: 'settings',
          entityId: 'hide_all_prices',
          after: { hide_all_prices: nextHideAllPrices }
        }).catch(() => {});
      }
    }
    delete incoming.payment_gateway_public;
    delete incoming.has_print_station_token;
    delete incoming.has_sahl_agent_token;
    printAuthCache = null;
    return store.updateStoreSettings ? store.updateStoreSettings(incoming) : {success:true};
  }
  if(method==='getAllUsers') {
    const users = await store.getAllUsers();
    return users.map((u:any)=>({
      ...publicUser(u),
      last_seen_at: u.last_seen_at || u.last_activity_at || undefined,
      last_activity_at: u.last_activity_at || undefined,
      orders_count: Number(u.orders_count || 0),
      completed_orders_count: Number(u.completed_orders_count || 0),
      total_spent: Number(u.total_spent || 0),
      cart_items_count: Number(u.cart_items_count || 0),
      cart_subtotal: Number(u.cart_subtotal || 0),
      views_count: Number(u.views_count || 0),
      searches_count: Number(u.searches_count || 0),
      source_channel: u.source_channel || undefined,
      source_label: u.source_label || undefined,
      utm_source: u.utm_source || undefined,
      utm_medium: u.utm_medium || undefined,
      utm_campaign: u.utm_campaign || undefined,
      landing_path: u.landing_path || undefined,
      last_path: u.last_path || undefined,
      device_type: u.device_type || undefined
    }));
  }
  if(method==='adminCreateUser') {
    if(!isFullAdmin(user)) throw forbidden();
    const data=args[0]||{};
    const name=String(data.name||'').trim();
    const email=String(data.email||'').trim().toLowerCase();
    const phone=data.phone?normalizePhone(String(data.phone)):'';
    const password=String(data.password||'');
    const role=data.role==='admin'?'admin':'customer';
    const permissions=role==='admin'?normalizePermissions(Array.isArray(data.admin_permissions)?data.admin_permissions:[]):[];
    if(!name||!email.includes('@')||password.length<8||!/[A-Za-z\u0600-\u06FF]/.test(password)||!/\d/.test(password)) throw fail(400,'أدخل الاسم والبريد الإلكتروني وكلمة مرور من 8 أحرف على الأقل تحتوي على حروف وأرقام.');
    const existing=await sql`SELECT id FROM users WHERE lower(email)=${email} LIMIT 1`;
    if(existing[0]) throw fail(400,'يوجد حساب مسجل بهذا البريد الإلكتروني بالفعل.');
    const id=`user-${Date.now()}-${randomBytes(3).toString('hex')}`;
    const rows=await sql`
      INSERT INTO users (id, name, email, phone, password_hash, role, provider, email_verified, admin_permissions, created_at, updated_at)
      VALUES (${id}, ${name}, ${email}, ${phone||null}, ${passwordHash(password)}, ${role}, 'email', true, ${JSON.stringify(permissions)}::jsonb, NOW(), NOW())
      RETURNING *
    `;
    if(rows[0] && role==='customer') await grantWelcomeBonusPoints(sql, id).catch(() => {});
    if(!deps) await logAudit({actorId:user.id,actorName:user.name,action:'USER_CREATED_BY_ADMIN',entity:'user',entityId:id,after:{email,role,permissions}});
    return {success:true,user:publicUser(rows[0])};
  }
  if(method==='getUserInsights') {
    if(typeof args[0]!=='string'||!args[0].trim()) throw fail(400,'معرف المستخدم غير صالح.');
    return store.getUserInsights(args[0].trim());
  }
  if(method==='getGuestVisitors') {
    return store.getGuestVisitors(Math.min(300,Math.max(10,Number(args[0])||150)));
  }
  if(method==='getGuestInsights') {
    if(typeof args[0]!=='string'||!args[0].trim()) throw fail(400,'معرف الجلسة غير صالح.');
    return store.getGuestInsights(args[0].trim());
  }
  if(method==='deleteGuestVisitor') {
    if(!isFullAdmin(user)) throw forbidden();
    if(typeof args[0]!=='string'||!args[0].trim()) throw fail(400,'معرف الجلسة غير صالح.');
    return store.deleteGuestVisitor(args[0].trim());
  }
  if(method==='savePaymentGatewayConfig') {
    return store.savePaymentGatewayConfig(args[0] || {}, user ? { id: user.id, name: user.name } : undefined);
  }
  if(method==='getPaymentGatewayAdminConfig'||method==='testPaymentGatewayConfig'||method==='getWhatsAppAdminConfig'||method==='testWhatsAppConnection') {
    return store[method]();
  }
  if(method==='saveWhatsAppAdminConfig') {
    return store.saveWhatsAppAdminConfig(args[0] || {});
  }
  if(method==='getWhatsAppNotifications') {
    return store.getWhatsAppNotifications(args[0]);
  }
  if(method==='sendOrderWhatsApp') {
    return store.sendOrderWhatsApp(args[0] || {});
  }
  if(method==='sendTestWhatsApp') {
    return store.sendTestWhatsApp(args[0] || {});
  }
  if(method==='logWishlistEvent') {
    if(!user) throw forbidden();
    return store.logWishlistEvent(user.id,String(args[1]||'').slice(0,100));
  }
  // Customer conversations are bound to a secret HttpOnly browser cookie; a phone
  // number is a contact detail, never authorization to read somebody else's thread.
  if(['findOrCreateSupportTicket','createSupportTicket','getSupportTicket','replySupportTicket','rateSupportTicket'].includes(method)) {
    const staff=canAccessSection(user,'support');
    let token=(req.headers?.cookie||'').split(';').map((x:string)=>x.trim()).find((x:string)=>x.startsWith('joe_support='))?.slice(12);
    if(!/^[a-f0-9]{64}$/.test(token||'')) {
      token=randomBytes(32).toString('hex');
      const secure=process.env.NODE_ENV==='production'||req.headers?.['x-forwarded-proto']==='https';
      res.setHeader('Set-Cookie',`joe_support=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${secure?'; Secure':''}`);
    }
    const accessHash=createHash('sha256').update(token).digest('hex');
    if(method==='findOrCreateSupportTicket'||method==='createSupportTicket') {
      const phone=normalizePhone(String(args[0]||''));
      if(phone.length!==11) throw fail(400,'أدخل رقم هاتف صحيح.');
      const existing=await sql`SELECT * FROM support_tickets WHERE access_hash=${accessHash} AND customer_phone=${phone} AND status IN ('open','pending','escalated') ORDER BY created_at DESC LIMIT 1`;
      let ticket=existing[0];
      if(!ticket) {
        const id='ticket-'+randomBytes(16).toString('hex');
        const rows=await sql`INSERT INTO support_tickets(id,customer_phone,customer_name,subject,access_hash) VALUES(${id},${phone},${String(user?.name||args[2]||'').slice(0,150)},'استفسار عميل',${accessHash}) RETURNING *`;
        ticket=rows[0];
      }
      if(method==='createSupportTicket'&&typeof args[1]==='string'&&args[1].trim()) await store.replySupportTicket(ticket.id,'customer',args[1].slice(0,5000),user?{id:user.id,name:user.name}:undefined);
      return method==='createSupportTicket'?{success:true,ticket}:ticket;
    }
    if(!staff||method==='rateSupportTicket'||(method==='replySupportTicket'&&args[1]!=='staff')) {
      const rows=await sql`SELECT id FROM support_tickets WHERE id=${args[0]} AND access_hash=${accessHash}`;
      if(!rows.length) throw forbidden();
    }
    if(method==='replySupportTicket') return store.replySupportTicket(args[0],staff&&args[1]==='staff'?'staff':'customer',String(args[2]||'').slice(0,5000),user?{id:user.id,name:user.name}:undefined);
    if(method==='rateSupportTicket') return store.rateSupportTicket(args[0],args[1],String(args[2]||'').slice(0,2000));
    const result=await store.getSupportTicket(args[0]);
    if(result&&!staff){delete result.ticket.access_hash;result.ticket.assigned_to=undefined;result.ticket.escalation_reason=undefined}
    return result;
  }
  if(method==='updateUserProfile') {
    if(!user||user.id!==args[0]) throw forbidden();
    const data={...(args[1]||{})};
    // Email identity is established only by a verified sign-in, never profile input.
    if(data.email&&data.email.trim().toLowerCase()!==user.email.toLowerCase()) throw fail(400,'تغيير البريد يحتاج تسجيل دخول موثق بالبريد الجديد.');
    delete data.email;delete data.role;delete data.admin_permissions;
    if (data.avatar !== undefined && data.avatar !== null && String(data.avatar).trim() !== '') {
      const rawAvatar = String(data.avatar).trim();
      if (!ALLOWED_PRESET_AVATARS.has(rawAvatar)) {
        const safeAvatar = sanitizeUploadedImage(rawAvatar, 500_000);
        if (!safeAvatar) {
          throw fail(400, 'رابط أو صيغة الصورة الشخصية غير صالحة (المسموح PNG/JPEG/WebP أو رابط HTTPS آمن).');
        }
        data.avatar = safeAvatar;
      } else {
        data.avatar = rawAvatar;
      }
    }
    const result=await store.updateUserProfile(user.id,data);
    return {...result,user:result.user ? {...publicUser(result.user),admin_permissions:user.admin_permissions}:undefined};
  }
  if(method==='changePassword') {
    if(!user||user.id!==args[0]) throw forbidden();
    const [,oldPass,newPass]=args;
    if(typeof newPass!=='string'||newPass.length<8||newPass.length>512||!/[A-Za-z\u0600-\u06FF]/.test(newPass)||!/\d/.test(newPass)) {
      throw fail(400,'كلمة المرور الجديدة يجب أن تتكون من 8 أحرف على الأقل وتحتوي على حروف وأرقام.');
    }
    const rows=await sql`SELECT password_hash FROM users WHERE id=${user.id}`;
    if(!passwordMatches(oldPass,rows[0]?.password_hash)) throw fail(400,'كلمة المرور الحالية غير صحيحة.');
    await sql`UPDATE users SET password_hash=${passwordHash(newPass)},updated_at=NOW() WHERE id=${user.id}`;
    // Revoke all older sessions across every device and mint a clean session for this device only
    await sql`DELETE FROM app_sessions WHERE user_id=${user.id}`;
    await issueSession(req, res, user.id, sql, true);
    if(!deps) await logAudit({ actorId: user.id, actorName: user.name, action: 'PASSWORD_CHANGED_SESSIONS_REVOKED', entity: 'user', entityId: user.id });
    return {success:true};
  }
  if(method==='exportMyData') {
    if(!user) throw forbidden();
    const uRows = await sql`SELECT id, name, email, phone, role, provider, email_verified, addresses, created_at, marketing_opt_in, ai_training_opt_in, parental_consent_at, cookie_consent FROM users WHERE id=${user.id} LIMIT 1`;
    const ordRows = await sql`SELECT order_number, invoice_number, total, subtotal, discount, shipping_fee, coupon_code, payment_method, payment_status, status, governorate, city, created_at FROM orders WHERE lower(customer_email)=${user.email.toLowerCase()} ORDER BY created_at DESC LIMIT 200`;
    const revRows = await sql`SELECT product_id, rating, comment, status, created_at FROM product_reviews WHERE user_id=${user.id} ORDER BY created_at DESC LIMIT 100`;
    const tickRows = await sql`SELECT id, category, subject, status, created_at FROM support_tickets WHERE lower(customer_email)=${user.email.toLowerCase()} ORDER BY created_at DESC LIMIT 100`;
    return {
      success: true,
      data: {
        exported_at: new Date().toISOString(),
        profile: uRows[0] || publicUser(user),
        orders: ordRows,
        reviews: revRows,
        support_tickets: tickRows
      }
    };
  }
  if(method==='updateConsentPreferences') {
    if(!user) throw forbidden();
    const prefs = args[0] && typeof args[0] === 'object' ? args[0] : {};
    const mkt = prefs.marketing_opt_in === undefined ? undefined : Boolean(prefs.marketing_opt_in);
    const ai = prefs.ai_training_opt_in === undefined ? undefined : Boolean(prefs.ai_training_opt_in);
    const ck = prefs.cookie_consent === 'accepted' || prefs.cookie_consent === 'essential' ? prefs.cookie_consent : undefined;
    const rows = await sql`
      UPDATE users
      SET marketing_opt_in = COALESCE(${mkt === undefined ? null : mkt}, marketing_opt_in),
          ai_training_opt_in = COALESCE(${ai === undefined ? null : ai}, ai_training_opt_in),
          cookie_consent = COALESCE(${ck || null}, cookie_consent),
          updated_at = NOW()
      WHERE id = ${user.id}
      RETURNING *;
    `;
    return { success: true, user: rows[0] ? publicUser(rows[0]) : user };
  }
  if(method==='listBreachReports') {
    if(!user || !canAccessSection(user, 'security')) throw forbidden();
    await ensureDataBreachReportsTable(sql);
    const lim = Math.max(1, Math.min(200, Number(args[0]) || 50));
    return sql`SELECT id, reporter_email, reporter_name, incident_type, description, affected_scope, status, report_deadline_at, admin_notes, resolved_at, created_at FROM data_breach_reports ORDER BY created_at DESC LIMIT ${lim}`;
  }
  if(method==='updateBreachReportStatus') {
    if(!user || !canAccessSection(user, 'security')) throw forbidden();
    await ensureDataBreachReportsTable(sql);
    const [reportId, nextStatus, adminNotes] = args;
    const allowed = ['open', 'investigating', 'reported_to_authority', 'resolved'];
    if(!allowed.includes(String(nextStatus || ''))) throw fail(400, 'حالة البلاغ غير صالحة.');
    const resolvedAt = nextStatus === 'resolved' ? new Date().toISOString() : null;
    await sql`UPDATE data_breach_reports SET status=${nextStatus}, admin_notes=${String(adminNotes || '').slice(0, 1000)}, resolved_at=COALESCE(${resolvedAt}, resolved_at) WHERE id=${String(reportId || '')}`;
    return { success: true };
  }
  if(method==='deleteUser') {
    if(!user||(!isFullAdmin(user)&&user.id!==args[0])) throw forbidden();
    const targetRows = await sql`SELECT id, email FROM users WHERE id=${args[0]} AND lower(email)<>${OWNER_EMAIL} LIMIT 1`;
    const target = targetRows[0];
    if (!target) return {success:false,error:'لا يمكن حذف الحساب المحمي.'};
    const targetEmail = String(target.email || '').toLowerCase();
    await sql`DELETE FROM app_sessions WHERE user_id=${target.id}`.catch(()=>{});
    await sql`DELETE FROM password_reset_tokens WHERE user_id=${target.id}`.catch(()=>{});
    await sql`DELETE FROM customer_activity WHERE customer_id=${target.id}`.catch(()=>{});
    await sql`DELETE FROM active_carts WHERE customer_id=${target.id}`.catch(()=>{});
    await sql`UPDATE product_reviews SET user_id=NULL, author_name='مستخدم سابق' WHERE user_id=${target.id}`.catch(()=>{});
    if (targetEmail) {
      await sql`
        UPDATE orders
        SET customer_name='عميل محذوف', customer_phone='REDACTED', customer_whatsapp=NULL, customer_email=NULL,
            street='REDACTED', building=NULL, floor=NULL, apartment=NULL, landmark=NULL,
            google_maps_url=NULL, delivery_lat=NULL, delivery_lng=NULL, address='REDACTED', notes=NULL, updated_at=NOW()
        WHERE lower(customer_email)=${targetEmail}
      `.catch(()=>{});
      await sql`
        UPDATE support_tickets
        SET customer_email=NULL, customer_phone='REDACTED', customer_name='عميل محذوف'
        WHERE lower(customer_email)=${targetEmail}
      `.catch(()=>{});
    }
    const rows=await sql`DELETE FROM users WHERE id=${target.id} AND lower(email)<>${OWNER_EMAIL} RETURNING id`;
    if (user.id === target.id) await endSession(req, res, sql).catch(() => {});
    if (!deps) await logAudit({ actorId: user.id, actorName: user.name, action: 'USER_DSAR_DELETED_ANONYMIZED', entity: 'user', entityId: target.id });
    return rows.length ? {success:true}:{success:false,error:'لا يمكن حذف الحساب المحمي.'};
  }
  if(method==='cancelOrder') {
    if(!user) throw forbidden();
    if(!canAccessSection(user,'orders')) {
      const rows=await sql`SELECT customer_email,status FROM orders WHERE id=${args[0]} OR order_number=${args[0]} LIMIT 1`;
      if(!rows[0]||rows[0].customer_email?.toLowerCase()!==user.email.toLowerCase()||!['pending','confirmed'].includes(rows[0].status)) throw forbidden();
    }
    const ordLookup = await sql`SELECT id, order_number, customer_name, customer_phone, items FROM orders WHERE id=${args[0]} OR order_number=${args[0]} LIMIT 1`.catch(() => []);
    const ordRow = ordLookup?.[0];
    const ordRef = ordRow?.order_number || String(args[0] || '');
    const cancelledOk = await cancelStoredOrder(sql,args[0],String(args[1]||'').slice(0,1000),canAccessSection(user,'orders')?'admin':'customer_whatsapp');
    if (cancelledOk) {
      const rawSettings = store.getStoreSettings ? await store.getStoreSettings().catch(() => null) : null;
      await reverseOrderPoints(sql, ordRef, rawSettings).catch(() => {});
      const erpSync = deps?.notifySahlErp || (!deps ? (p: any) => notifySahlErp(sql, p, { enqueueJob: enqueueBackgroundJob }) : null);
      if (erpSync && ordRow) {
        const itemsList = (Array.isArray(ordRow.items) ? ordRow.items : []).map((it: any) => ({
          productId: it?.product?.id || it?.product_id || '',
          quantity: Number(it?.quantity || 0),
          price: Number(it?.product?.price || it?.price || 0),
        })).filter((it: any) => it.productId && it.quantity > 0);
        if (itemsList.length > 0) {
          await erpSync({ event: 'order_cancelled', orderId: ordRow.id, orderNumber: ordRef, items: itemsList }).catch(() => {});
        }
      }
      if (!deps) {
        await enqueueCancelToSahlDesktop(sql, {
          orderId: ordRow?.id || String(args[0] || ''),
          orderNumber: ordRef,
          customerName: String(ordRow?.customer_name || ''),
          customerPhone: String(ordRow?.customer_phone || ''),
          items: Array.isArray(ordRow?.items) ? ordRow.items : [],
          reason: String(args[1] || 'إلغاء الطلب من الموقع'),
          source: canAccessSection(user, 'orders') ? 'admin_cancel' : 'customer_cancel',
        }).catch(() => {});
      }
    }
    return cancelledOk;
  }
  if(method==='updateOrderState') {
    const changes=args[1]||{},statuses=['pending','confirmed','processing','shipped','out_for_delivery','delivered','cancelled'];
    if(changes.order_status&&!statuses.includes(changes.order_status)) throw fail(400,'حالة الطلب غير صالحة.');
    if(changes.payment_status&&!['unpaid','paid','verified'].includes(changes.payment_status)) throw fail(400,'حالة الدفع غير صالحة.');
    if(changes.order_status==='cancelled') {
      const ordLookup = await sql`SELECT id, order_number, customer_name, customer_phone, items FROM orders WHERE id=${args[0]} OR order_number=${args[0]} LIMIT 1`.catch(() => []);
      const ordRow = ordLookup?.[0];
      const ordRef = ordRow?.order_number || String(args[0] || '');
      const cancelledOk = await cancelStoredOrder(sql,args[0],'إلغاء من لوحة الإدارة','admin');
      if (cancelledOk) {
        const rawSettings = store.getStoreSettings ? await store.getStoreSettings().catch(() => null) : null;
        await reverseOrderPoints(sql, ordRef, rawSettings).catch(() => {});
        const erpSync = deps?.notifySahlErp || (!deps ? (p: any) => notifySahlErp(sql, p, { enqueueJob: enqueueBackgroundJob }) : null);
        if (erpSync && ordRow) {
          const itemsList = (Array.isArray(ordRow.items) ? ordRow.items : []).map((it: any) => ({
            productId: it?.product?.id || it?.product_id || '',
            quantity: Number(it?.quantity || 0),
            price: Number(it?.product?.price || it?.price || 0),
          })).filter((it: any) => it.productId && it.quantity > 0);
          if (itemsList.length > 0) {
            await erpSync({ event: 'order_cancelled', orderId: ordRow.id, orderNumber: ordRef, items: itemsList }).catch(() => {});
          }
        }
        if (!deps) {
          await enqueueCancelToSahlDesktop(sql, {
            orderId: ordRow?.id || String(args[0] || ''),
            orderNumber: ordRef,
            customerName: String(ordRow?.customer_name || ''),
            customerPhone: String(ordRow?.customer_phone || ''),
            items: Array.isArray(ordRow?.items) ? ordRow.items : [],
            reason: 'إلغاء من لوحة الإدارة',
            source: 'admin_status_cancel',
          }).catch(() => {});
        }
      }
      return cancelledOk;
    }
    await sql`UPDATE orders SET status=COALESCE(${changes.order_status||null},status),payment_status=COALESCE(${changes.payment_status||null},payment_status),updated_at=NOW() WHERE id=${args[0]} OR order_number=${args[0]}`;
    if (changes.order_status === 'delivered') {
      const rawSettings = store.getStoreSettings ? await store.getStoreSettings().catch(() => null) : null;
      await awardOrderPointsForOrder(sql, args[0], rawSettings).catch(() => 0);
    }
    try {
      const settings = store.getStoreSettings ? await store.getStoreSettings() : null;
      const crm = resolveCrmConfig(settings);
      const rawType = changes.payment_status === 'verified'
        ? 'payment_verified'
        : changes.order_status === 'confirmed'
          ? 'order_confirmed'
          : changes.order_status;
      if (
        crm.configured &&
        rawType &&
        ['order_confirmed', 'payment_verified', 'processing', 'shipped', 'out_for_delivery', 'delivered', 'cancelled'].includes(rawType) &&
        crm.shouldAutoSend(rawType as any)
      ) {
        const rows = await sql`SELECT * FROM orders WHERE id=${args[0]} OR order_number=${args[0]} LIMIT 1`;
        if (rows[0]) {
          const ord = mapRowToOrder(rows[0]);
          const recipient = ord.customer_whatsapp || ord.customer_phone;
          const text = buildServerOrderWhatsAppMessage(rawType as any, ord, settings);
          await dispatchWhatsAppViaCrm(sql, { recipient, text, type: rawType as any, orderId: ord.id, orderNumber: ord.order_number, settings });
        }
      }
    } catch {}
    return true;
  }
  if(method==='trackOrder') {
    const ip = extractClientIp(req);
    const gate = await checkRateLimit(sql, { key: `track-order:${ip}`, maxHits: 15, windowSeconds: 900, blockSeconds: 900 });
    if(!gate.allowed) throw fail(429, 'طلبات تتبع كثيرة متتالية. انتظر قليلًا ثم حاول مجدداً.');
    const number=String(args[0]||'').trim().replace(/^#/,'').toUpperCase(),phone=normalizePhone(String(args[1]||''));
    if(!/^JOE-[A-Z0-9-]{4,80}$/.test(number)||phone.length!==11) throw fail(400,'اكتب رقم الطلب ورقم الهاتف المسجل معًا.');
    const rows=await sql`SELECT * FROM orders WHERE upper(order_number)=${number} AND customer_phone=${phone} LIMIT 1`;
    return rows[0]?mapRowToOrder(rows[0]):null;
  }
  if(method==='retryOrderPayment') {
    const ip = extractClientIp(req);
    const ipGate = await checkRateLimit(sql, { key: `pay-retry-ip:${ip}`, maxHits: 12, windowSeconds: 600, blockSeconds: 600 });
    if (!ipGate.allowed) throw fail(429, 'محاولات دفع متكررة كثيرة. انتظر قليلاً ثم أعد المحاولة.');
    const orderNumber = String(args[0] || '').trim().replace(/^#/, '').toUpperCase();
    const rawPhone = args[1] ? normalizePhone(String(args[1])) : '';
    const requestedMethodRaw = String(args[2] || '').trim().toLowerCase();
    if (!/^JOE-[A-Z0-9-]{4,80}$/.test(orderNumber)) throw fail(400, 'رقم الطلب غير صالح.');
    const ordGate = await checkRateLimit(sql, { key: `pay-retry-ord:${orderNumber}`, maxHits: 6, windowSeconds: 600, blockSeconds: 300 });
    if (!ordGate.allowed) throw fail(429, 'محاولات متكررة لهذا الطلب. انتظر قليلاً ثم أعد المحاولة.');

    const rows = await sql`SELECT * FROM orders WHERE upper(order_number) = ${orderNumber} LIMIT 1;`;
    const ordRow = rows?.[0];
    let pcRow: any = null;
    if (!ordRow) {
      const pcRows = await sql`SELECT * FROM pending_checkouts WHERE upper(order_number) = ${orderNumber} LIMIT 1;`.catch(() => []);
      pcRow = pcRows?.[0] || null;
      if (!pcRow) throw fail(404, 'الطلب غير موجود.');
    }

    const refRow = ordRow || pcRow;
    const ownsBySession = Boolean(user?.email && refRow.customer_email && String(refRow.customer_email).toLowerCase() === user.email.toLowerCase());
    const ownsByPhone = Boolean(rawPhone && rawPhone.length === 11 && refRow.customer_phone === rawPhone);
    if (!ownsBySession && !ownsByPhone) throw forbidden();
    if (ordRow) {
      if (ordRow.status === 'cancelled') throw fail(400, 'هذا الطلب ملغى ولا يمكن سداد قيمته.');
      if (['paid', 'deposit_paid', 'verified'].includes(ordRow.payment_status)) {
        return { success: true, already_paid: true, order_number: ordRow.order_number, payment_status: ordRow.payment_status };
      }
    } else if (pcRow.status === 'paid') {
      return { success: true, already_paid: true, order_number: pcRow.order_number, payment_status: 'paid' };
    }

    const orderSettings = store.getStoreSettings ? (await store.getStoreSettings().catch(() => null)) || {} : {};
    const mapped = ordRow
      ? mapRowToOrder(ordRow)
      : (typeof pcRow.order_payload === 'string' ? JSON.parse(pcRow.order_payload) : pcRow.order_payload);
    const nextMethod = requestedMethodRaw === 'wallet' || requestedMethodRaw === 'vodafone_cash'
      ? 'vodafone_cash'
      : requestedMethodRaw === 'card' || requestedMethodRaw === 'credit_card'
        ? 'credit_card'
        : mapped.payment_method;
    if (!['credit_card', 'card', 'vodafone_cash', 'wallet'].includes(nextMethod)) {
      throw fail(400, 'الدفع الإلكتروني متاح فقط عبر البطاقة البنكية أو المحفظة الإلكترونية (Paymob).');
    }
    if (!shouldRouteOrderToGateway(nextMethod, orderSettings)) {
      throw fail(400, 'طريقة الدفع المختارة غير متاحة حالياً عبر بوابة الدفع.');
    }

    // For pending_checkouts retries, verify items are still active & in stock before opening a new payment page.
    if (pcRow && Array.isArray(mapped?.items) && mapped.items.length > 0) {
      const pIds = Array.from(new Set(mapped.items.map((i: any) => String(i?.product?.id || '')).filter(Boolean)));
      if (pIds.length) {
        const dbProds = await sql`SELECT id, stock_quantity, is_active FROM products WHERE id = ANY(${pIds});`;
        if (!Array.isArray(dbProds) || ((!deps || dbProds.length > 0) && dbProds.length !== pIds.length)) {
          throw fail(400, 'أحد المنتجات في هذا الطلب لم يعد متوفراً. حدّث السلة.');
        }
        if (dbProds.length > 0) {
          const mapP = new Map(dbProds.map((r: any) => [r.id, r]));
          for (const it of mapped.items) {
            const p: any = mapP.get(it?.product?.id);
            if (!p || p.is_active === false || Number(p.stock_quantity || 0) < Number(it?.quantity || 1)) {
              throw fail(400, 'أحد المنتجات في هذا الطلب لم يعد متوفراً بالكمية المطلوبة. حدّث السلة.');
            }
          }
        }
      }
    }

    const targetOrderNumber = String(refRow.order_number);
    const gatewaySession = await createGatewayCheckoutSession(sql, {
      order: { ...mapped, payment_method: nextMethod },
      baseUrl: resolveRequestOrigin(req),
      settings: orderSettings,
      retryKey: `retry-${targetOrderNumber}-${Date.now()}-${randomBytes(3).toString('hex')}`
    });
    if (ordRow && nextMethod !== ordRow.payment_method) {
      await sql`UPDATE orders SET payment_method = ${nextMethod}, updated_at = NOW() WHERE id = ${ordRow.id} AND payment_status = 'unpaid';`.catch(() => {});
    }
    if (pcRow) {
      await sql`
        UPDATE pending_checkouts
        SET payment_method = ${nextMethod},
            order_payload = ${JSON.stringify({ ...mapped, payment_method: nextMethod })}::jsonb,
            status = 'pending',
            expires_at = NOW() + INTERVAL '2 hours',
            updated_at = NOW()
        WHERE id = ${pcRow.id} AND status <> 'paid';
      `.catch(() => {});
    }
    return {
      success: true,
      order_number: targetOrderNumber,
      checkout_url: gatewaySession.checkoutUrl,
      payment: {
        provider: gatewaySession.provider,
        mode: gatewaySession.mode,
        transactionId: gatewaySession.transactionId
      }
    };
  }
  if(method==='createOrder') {
    const order=args[0];
    if(!order||!Array.isArray(order.items)||!order.items.length||order.items.length>100) throw fail(400,'الطلب غير صالح.');
    const ip = extractClientIp(req);
    const rawIdempotencyKey = String(order.idempotency_key || req.headers?.['x-idempotency-key'] || '').trim().slice(0, 160);
    const idempotencyKey = /^[A-Za-z0-9_.:-]{8,160}$/.test(rawIdempotencyKey) ? rawIdempotencyKey : undefined;

    if(order.items.some((i:any)=>!i.product?.id||!Number.isInteger(i.quantity)||i.quantity<=0||i.quantity>1000||!Number.isFinite(i.product.price)||i.product.price<=0)) throw fail(400,'كميات أو أسعار الطلب غير صالحة.');
    const phone=normalizePhone(String(order.customer_phone||''));
    const requestedPaymentMethod = String(order.payment_method || '').trim().toLowerCase();
    if (requestedPaymentMethod === 'instapay') {
      throw fail(400, 'الدفع عبر InstaPay غير متاح. يرجى الدفع بالبطاقة البنكية أو المحفظة الإلكترونية عبر Paymob.');
    }
    const normalizedPaymentMethod = requestedPaymentMethod === 'wallet' ? 'vodafone_cash' : requestedPaymentMethod;
    if(phone.length!==11||!order.customer_name?.trim()||!order.address_details?.trim()||!['cod','vodafone_cash','credit_card','card'].includes(normalizedPaymentMethod)) throw fail(400,'راجع اسم العميل والهاتف والعنوان وطريقة الدفع.');

    // Run IP rate limit, phone rate limit, and settings load in parallel to keep checkout fast.
    const [ipGate, phoneGate, orderSettingsLoaded] = await Promise.all([
      checkRateLimit(sql, { key: `create-order-ip:${ip}`, maxHits: 12, windowSeconds: 600, blockSeconds: 600 }),
      checkRateLimit(sql, { key: `create-order-phone:${phone}`, maxHits: 6, windowSeconds: 600, blockSeconds: 300 }),
      store.getStoreSettings ? Promise.resolve(store.getStoreSettings()).catch(() => null) : Promise.resolve(null)
    ]);
    if(!ipGate.allowed) throw fail(429,'طلبات كثيرة متتالية. انتظر قليلاً ثم أعد المحاولة.');
    if(!phoneGate.allowed) throw fail(429,'تم تسجيل عدة طلبات من نفس الرقم خلال فترة قصيرة. انتظر قليلاً.');
    const orderSettings: any = orderSettingsLoaded;

    if (orderSettings?.hide_all_prices === true) {
      throw fail(400, 'أسعار المنتجات غير معروضة حالياً — برجاء الاستفسار عن السعر وإتمام الطلب عبر الواتساب.');
    }

    const depositCfg = typeof resolveDepositSettings === 'function'
      ? resolveDepositSettings(orderSettings)
      : { mode: 'fixed', fixedAmount: 50, percentage: 10, minAmount: 50, allowCod: false };

    if (normalizedPaymentMethod === 'cod' && !depositCfg.allowCod) {
      throw fail(400, 'الدفع عند الاستلام بدون عربون غير متاح. يرجى الدفع بالبطاقة البنكية أو المحفظة الإلكترونية عبر Paymob.');
    }

    const resolvePendingReplayResult = async (pc: any) => {
      const sameCaller =
        pc.customer_phone === phone ||
        (user?.email && pc.customer_email && String(pc.customer_email).toLowerCase() === user.email.toLowerCase());
      if (!sameCaller) throw fail(409, 'مفتاح الطلب مكرر لحساب آخر.');
      if (pc.status === 'paid') {
        return {
          success: true,
          duplicate: true,
          already_paid: true,
          id: pc.order_id,
          order_number: pc.order_number,
          invoice_number: `INV-${pc.order_number}`,
          payment_status: pc.payment_scope === 'deposit' ? 'deposit_paid' : 'paid'
        };
      }
      const snap = typeof pc.order_payload === 'string' ? JSON.parse(pc.order_payload) : pc.order_payload;
      const gatewaySession = await createGatewayCheckoutSession(sql, {
        order: { ...snap, payment_method: normalizedPaymentMethod },
        baseUrl: resolveRequestOrigin(req),
        settings: orderSettings,
        retryKey: pc.payment_method === normalizedPaymentMethod ? idempotencyKey : `retry-${pc.order_number}-${Date.now()}-${randomBytes(2).toString('hex')}`
      });
      return {
        success: true,
        duplicate: true,
        deferred: true,
        id: pc.order_id,
        order_number: pc.order_number,
        invoice_number: `INV-${pc.order_number}`,
        subtotal: Number(snap?.subtotal || 0),
        discount: Number(snap?.discount || 0),
        points_redeemed: Number(snap?.points_redeemed || 0),
        points_discount: Number(snap?.points_discount || 0),
        points_earned: Number(snap?.points_earned || 0),
        shipping_fee: Number(snap?.shipping_fee || 0),
        total: Number(pc.total || snap?.total || 0),
        payment_scope: pc.payment_scope,
        deposit_amount: Number(pc.deposit_amount || 0),
        remaining_amount: Math.max(0, Number(pc.total || 0) - Number(pc.deposit_amount || 0)),
        checkout_url: gatewaySession.checkoutUrl,
        payment: {
          provider: gatewaySession.provider,
          mode: gatewaySession.mode,
          transactionId: gatewaySession.transactionId
        }
      };
    };

    const resolveReplayResult = async (existing: any) => {
      const sameCaller =
        existing.customer_phone === phone ||
        (user?.email && existing.customer_email && existing.customer_email.toLowerCase() === user.email.toLowerCase());
      if (!sameCaller) throw fail(409, 'مفتاح الطلب مكرر لحساب آخر.');
      const alreadySettled = ['paid', 'deposit_paid', 'verified'].includes(existing.payment_status);
      const isCancelled = existing.status === 'cancelled';
      const gwActive = shouldRouteOrderToGateway(existing.payment_method, orderSettings);
      let checkoutUrl: string | undefined;
      if (gwActive && !alreadySettled && !isCancelled) {
        const txRows = await sql`
          SELECT checkout_url FROM payment_transactions
          WHERE upper(order_number) = ${String(existing.order_number).toUpperCase()}
            AND status = 'pending'
            AND checkout_url IS NOT NULL
            AND created_at > NOW() - INTERVAL '30 minutes'
          ORDER BY created_at DESC LIMIT 1;
        `.catch(() => []);
        checkoutUrl = txRows?.[0]?.checkout_url || undefined;
        if (!checkoutUrl) {
          const fullExistingRows = await sql`SELECT * FROM orders WHERE id = ${existing.id} LIMIT 1;`.catch(() => []);
          const existingOrderObj = fullExistingRows?.[0] ? mapRowToOrder(fullExistingRows[0]) : null;
          if (existingOrderObj) {
            const recovered = await createGatewayCheckoutSession(sql, {
              order: existingOrderObj,
              baseUrl: resolveRequestOrigin(req),
              settings: orderSettings,
              retryKey: `retry-${existing.order_number}-${Date.now()}-${randomBytes(2).toString('hex')}`
            }).catch(() => null);
            checkoutUrl = recovered?.checkoutUrl;
          }
        }
      }
      return {
        success: true,
        duplicate: true,
        id: existing.id,
        order_number: existing.order_number,
        invoice_number: existing.invoice_number || `INV-${existing.order_number}`,
        payment_status: existing.payment_status,
        ...(checkoutUrl ? { checkout_url: checkoutUrl } : {})
      };
    };

    // Idempotent replay check across materialized orders AND pending_checkouts.
    if (idempotencyKey && typeof sql === 'function') {
      try {
        const [existingRows, existingPcRows] = await Promise.all([
          sql`
            SELECT id, order_number, invoice_number, customer_phone, customer_email, total, payment_method, payment_status, status
            FROM orders
            WHERE idempotency_key = ${idempotencyKey}
            LIMIT 1;
          `,
          sql`
            SELECT * FROM pending_checkouts
            WHERE idempotency_key = ${idempotencyKey}
            LIMIT 1;
          `.catch(() => [])
        ]);
        if (existingRows?.[0]) {
          return await resolveReplayResult(existingRows[0]);
        }
        if (existingPcRows?.[0]) {
          return await resolvePendingReplayResult(existingPcRows[0]);
        }
      } catch (idempErr: any) {
        if (idempErr?.status) throw idempErr;
      }
    }

    // Fetch authoritative DB prices & available stock (read-only for gateway orders; saveOrder locks for non-gateway).
    let authoritativeItems = order.items;
    if (typeof sql === 'function') {
      try {
        const productIds = Array.from(new Set(order.items.map((i: any) => String(i.product.id))));
        const dbProducts = await sql`SELECT id, price, stock_quantity, is_active FROM products WHERE id = ANY(${productIds});`;
        if (!Array.isArray(dbProducts) || ((!deps || dbProducts.length > 0) && dbProducts.length !== productIds.length)) {
          throw fail(400, 'أحد المنتجات غير متاح حالياً.');
        }
        if (dbProducts.length > 0) {
          const priceMap = new Map(dbProducts.map((r: any) => [r.id, r]));
          authoritativeItems = order.items.map((i: any) => {
            const dbRow: any = priceMap.get(i.product.id);
            if (!dbRow || dbRow.is_active === false || Number(dbRow.price) <= 0) {
              throw fail(400, 'أحد المنتجات غير متاح حالياً.');
            }
            if (dbRow.stock_quantity !== undefined && Number(dbRow.stock_quantity) < Number(i.quantity)) {
              throw fail(400, 'الكمية المطلوبة من أحد المنتجات غير متوفرة حالياً في المخزون.');
            }
            const dbPrice = Number(dbRow.price);
            if (Math.abs(dbPrice - Number(i.product.price)) > 0.011) {
              throw fail(400, 'تم تحديث سعر أحد المنتجات على السيرفر. حدّث السلة قبل التأكيد.');
            }
            return { ...i, product: { ...i.product, price: dbPrice } };
          });
        }
      } catch (priceErr: any) {
        if (priceErr?.status) throw priceErr;
        if (!deps) {
          throw fail(503, 'تعذر التحقق من أسعار وتوفر المنتجات حالياً. حاول مرة أخرى.');
        }
      }
    }

    const subtotal = authoritativeItems.reduce((sum: number, i: any) => sum + Number(i.product.price) * Number(i.quantity), 0);
    if (!Number.isFinite(order.subtotal) || Math.abs(subtotal - order.subtotal) > 0.011) {
      throw fail(400, 'راجع إجمالي المنتجات في السلة.');
    }

    const serverShipping = calculateServerShippingFee({
      subtotal,
      governorate: order.governorate,
      city: order.city,
      settings: orderSettings
    });
    if (!Number.isFinite(order.shipping_fee) || Math.abs(Number(order.shipping_fee) - serverShipping) > 0.011) {
      throw fail(400, 'قيمة الشحن غير مطابقة لتعريفة السيرفر. حدّث الصفحة وحاول مجدداً.');
    }

    const couponResult = validateAndComputeCouponDiscount({
      subtotal,
      couponCode: order.coupon_code,
      clientDiscount: Number(order.discount || 0),
      settings: orderSettings,
      userId: user?.id,
      userEmail: user?.email,
      phone
    });
    if (couponResult.error) throw fail(400, couponResult.error);

    const serverDiscount = couponResult.discount;
    const pointsCfg = resolvePointsSettings(orderSettings);
    let serverPointsRedeemed = 0;
    let serverPointsDiscount = 0;
    const wantsPoints = Boolean(order.use_points) || Number(order.points_redeemed || 0) > 0 || Number(order.points_discount || 0) > 0;
    if (wantsPoints) {
      if (!pointsCfg.enabled) throw fail(400, 'نظام النقاط متوقف حالياً.');
      if (!user?.id) throw fail(401, 'سجّل الدخول لاستخدام نقاطك في الخصم.');
      const ptsSummary = await getUserPointsSummary(sql, user.id, orderSettings);
      const redemption = calculateServerPointsRedemption({
        activeBalance: ptsSummary.active_balance,
        subtotalAfterCoupon: Math.max(0, subtotal - serverDiscount),
        requestedPoints: order.points_redeemed !== undefined ? Number(order.points_redeemed) : undefined,
        settings: orderSettings
      });
      if (redemption.error) throw fail(400, redemption.error);
      if (order.points_redeemed !== undefined && Math.abs(Number(order.points_redeemed) - redemption.pointsUsed) > 0.01) {
        throw fail(400, 'عدد النقاط المستبدلة غير مطابق لرصيدك أو للحد المسموح.');
      }
      if (order.points_discount !== undefined && Math.abs(Number(order.points_discount) - redemption.discountEgp) > 0.011) {
        throw fail(400, 'قيمة خصم النقاط غير مطابقة لحساب السيرفر.');
      }
      serverPointsRedeemed = redemption.pointsUsed;
      serverPointsDiscount = redemption.discountEgp;
    }

    const serverTotal = Math.max(0, subtotal - serverDiscount - serverPointsDiscount + serverShipping);
    if (!Number.isFinite(order.total) || Math.abs(Number(order.total) - serverTotal) > 0.011) {
      throw fail(400, 'إجمالي الطلب غير مطابق للحساب المعتمد على السيرفر.');
    }

    const eligibleAmountForPoints = Math.max(0, subtotal - serverDiscount - serverPointsDiscount);
    const expectedEarnedPoints = pointsCfg.enabled ? calculateOrderEarnedPoints(eligibleAmountForPoints, orderSettings) : 0;

    const requestedScope = order.payment_scope === 'deposit' ? 'deposit' : 'full';
    const rawServerDeposit = typeof calculateServerDepositAmount === 'function'
      ? calculateServerDepositAmount({
          total: serverTotal,
          shippingFee: serverShipping,
          governorate: order.governorate,
          city: order.city,
          settings: orderSettings
        })
      : serverTotal;

    let effectiveScope: 'full' | 'deposit' = 'full';
    let depositAmount = serverTotal;
    let remainingAmount = 0;

    if (requestedScope === 'deposit' && rawServerDeposit > 0 && rawServerDeposit < serverTotal) {
      effectiveScope = 'deposit';
      depositAmount = rawServerDeposit;
      remainingAmount = Math.max(0, serverTotal - depositAmount);
      if (
        order.deposit_amount !== undefined &&
        (!Number.isFinite(Number(order.deposit_amount)) || Math.abs(Number(order.deposit_amount) - depositAmount) > 1)
      ) {
        throw fail(400, 'قيمة العربون المطلوبة غير مطابقة لحساب السيرفر. حدّث الصفحة وحاول مجدداً.');
      }
    }

    const cleanReceipt = sanitizeUploadedImage(order.payment_receipt_url, 1_500_000);
    if (order.payment_receipt_url && !cleanReceipt) {
      throw fail(400, 'صيغة أو حجم إيصال الدفع غير صالح (المسموح PNG/JPEG/WebP حتى 1.5 ميجابايت).');
    }

    const isCardMethod = normalizedPaymentMethod === 'credit_card' || normalizedPaymentMethod === 'card';
    const isWalletMethod = normalizedPaymentMethod === 'vodafone_cash';
    const gatewayActiveForOrder = shouldRouteOrderToGateway(normalizedPaymentMethod, orderSettings);
    if (isCardMethod && !gatewayActiveForOrder) {
      throw fail(400, 'الدفع بالبطاقة البنكية أونلاين غير مفعل حالياً في إعدادات بوابة الدفع.');
    }
    if (isWalletMethod && !gatewayActiveForOrder) {
      throw fail(400, 'الدفع بالمحفظة الإلكترونية عبر Paymob غير مفعل حالياً في إعدادات بوابة الدفع.');
    }
    // Always generate order IDs server-side so callers cannot spoof or collide with existing orders.
    const safeOrderId = `ord-${Date.now()}-${randomBytes(4).toString('hex')}`;
    const safeOrderNumber = `JOE-${Date.now().toString(36).toUpperCase().slice(-5)}${randomBytes(2).toString('hex').toUpperCase()}`;
    const invoiceNumber = `INV-${safeOrderNumber}`;
    const fullOrder = {
      ...order,
      payment_method: normalizedPaymentMethod,
      items: authoritativeItems,
      subtotal,
      discount: serverDiscount,
      points_redeemed: serverPointsRedeemed,
      points_discount: serverPointsDiscount,
      points_earned: expectedEarnedPoints,
      coupon_code: couponResult.couponCode,
      shipping_fee: serverShipping,
      total: serverTotal,
      payment_scope: effectiveScope,
      deposit_amount: depositAmount,
      remaining_amount: remainingAmount,
      payment_receipt_url: cleanReceipt,
      idempotency_key: idempotencyKey,
      invoice_number: invoiceNumber,
      id: safeOrderId,
      order_number: safeOrderNumber,
      customer_phone: phone,
      customer_whatsapp: normalizePhone(String(order.customer_whatsapp || phone)) || phone,
      customer_email: user?.email || null,
      payment_status: 'unpaid',
      order_status: 'pending'
    };
    // FAST DEFERRED GATEWAY PATH:
    // For online payments (Paymob card/wallet, deposit or full), DO NOT create the order,
    // DO NOT deduct stock, DO NOT burn coupons/points, and DO NOT wait for WhatsApp/ERP/Sahl!
    // Store a snapshot in `pending_checkouts` and redirect immediately to Paymob (~0.5-0.8s).
    // The order, stock deduction, and all background notifications happen ONLY after Paymob confirms payment.
    if (gatewayActiveForOrder) {
      if (couponResult.couponCode && typeof sql?.query === 'function') {
        const couponCodeKey = String(couponResult.couponCode).trim().toUpperCase();
        const redeemerCandidates = Array.from(
          new Set(
            [user?.id, user?.email ? String(user.email).toLowerCase() : '', phone]
              .map(v => String(v || '').trim())
              .filter(Boolean)
          )
        );
        const alreadyRows = await sql.query(
          `SELECT 1 AS hit FROM coupon_redemptions WHERE coupon_code = $1 AND redeemer_key = ANY($2::text[]) LIMIT 1`,
          [couponCodeKey, redeemerCandidates.length ? redeemerCandidates : [phone]]
        ).catch(() => []);
        if (Array.isArray(alreadyRows) && alreadyRows[0]) {
          throw fail(400, 'لقد استخدمت كود الخصم هذا مسبقاً.');
        }
      }

      const pendingId = `pchk-${Date.now()}-${randomBytes(4).toString('hex')}`;
      if (typeof sql === 'function') {
        const insertedPc = await sql`
          INSERT INTO pending_checkouts (
            id, order_id, order_number, idempotency_key, customer_id, customer_phone, customer_email,
            payment_method, payment_scope, deposit_amount, total, order_payload, status
          )
          VALUES (
            ${pendingId}, ${safeOrderId}, ${safeOrderNumber}, ${idempotencyKey || null}, ${user?.id || null},
            ${phone}, ${user?.email || null}, ${normalizedPaymentMethod}, ${effectiveScope},
            ${depositAmount}, ${serverTotal}, ${JSON.stringify(fullOrder)}::jsonb, 'pending'
          )
          ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
          RETURNING id;
        `.catch(() => null);
        if (idempotencyKey && Array.isArray(insertedPc) && insertedPc.length === 0) {
          const existingPc = await sql`SELECT * FROM pending_checkouts WHERE idempotency_key = ${idempotencyKey} LIMIT 1;`.catch(() => []);
          if (existingPc?.[0]) {
            return await resolvePendingReplayResult(existingPc[0]);
          }
          const existingOrd = await sql`
            SELECT id, order_number, invoice_number, customer_phone, customer_email, total, payment_method, payment_status, status
            FROM orders WHERE idempotency_key = ${idempotencyKey} LIMIT 1;
          `.catch(() => []);
          if (existingOrd?.[0]) {
            return await resolveReplayResult(existingOrd[0]);
          }
        }
      }

      let gatewaySession: any;
      try {
        gatewaySession = await createGatewayCheckoutSession(sql, {
          order: fullOrder,
          baseUrl: resolveRequestOrigin(req),
          settings: orderSettings
        });
      } catch (gwErr: any) {
        await sql`UPDATE pending_checkouts SET status = 'failed', updated_at = NOW() WHERE id = ${pendingId};`.catch(() => {});
        await recordOperationalAlert(sql, {
          severity: 'error',
          source: 'createOrder.gatewayInit',
          message: String(gwErr?.message || gwErr),
          orderNumber: safeOrderNumber,
          settings: orderSettings,
          notifyAdmin: true
        });
        throw fail(502, gwErr?.message || 'تعذر الاتصال ببوابة الدفع الإلكتروني حالياً.');
      }

      return {
        success: true,
        deferred: true,
        id: safeOrderId,
        order_number: safeOrderNumber,
        invoice_number: invoiceNumber,
        subtotal,
        discount: serverDiscount,
        points_redeemed: serverPointsRedeemed,
        points_discount: serverPointsDiscount,
        points_earned: expectedEarnedPoints,
        shipping_fee: serverShipping,
        total: serverTotal,
        payment_scope: effectiveScope,
        deposit_amount: depositAmount,
        remaining_amount: remainingAmount,
        payment: {
          provider: gatewaySession.provider,
          mode: gatewaySession.mode,
          transactionId: gatewaySession.transactionId
        },
        checkout_url: gatewaySession.checkoutUrl
      };
    }

    let claimedCouponCode = '';
    if (couponResult.couponCode && typeof sql?.query === 'function') {
      const couponCodeKey = String(couponResult.couponCode).trim().toUpperCase();
      const redeemerCandidates = Array.from(
        new Set(
          [user?.id, user?.email ? String(user.email).toLowerCase() : '', phone]
            .map(v => String(v || '').trim())
            .filter(Boolean)
        )
      );
      const primaryRedeemer = redeemerCandidates[0] || 'customer';
      try {
        await ensureCouponRedemptionsTable(sql).catch(() => {});
        const claimRows = await sql.query(
          `WITH existing AS (
             SELECT 1 AS hit
             FROM coupon_redemptions
             WHERE coupon_code = $1 AND redeemer_key = ANY($2::text[])
             LIMIT 1
           ),
           inserted AS (
             INSERT INTO coupon_redemptions (coupon_code, redeemer_key, order_id, order_number)
             SELECT $1, $3, $4, $5
             WHERE NOT EXISTS (SELECT 1 FROM existing)
             ON CONFLICT (coupon_code, redeemer_key) DO NOTHING
             RETURNING 1 AS hit
           )
           SELECT
             EXISTS(SELECT 1 FROM existing) OR NOT EXISTS(SELECT 1 FROM inserted) AS already_claimed,
             EXISTS(SELECT 1 FROM inserted) AS newly_claimed`,
          [
            couponCodeKey,
            redeemerCandidates.length ? redeemerCandidates : [primaryRedeemer],
            primaryRedeemer,
            safeOrderId,
            safeOrderNumber
          ]
        );
        const claim = Array.isArray(claimRows) ? claimRows[0] : null;
        if (claim && (claim.already_claimed === true || claim.newly_claimed === false)) {
          throw fail(400, 'لقد استخدمت كود الخصم هذا مسبقاً.');
        }
        if (claim?.newly_claimed === true) {
          claimedCouponCode = couponCodeKey;
        }
      } catch (claimErr: any) {
        if (claimErr?.status) throw claimErr;
        await recordOperationalAlert(sql, {
          severity: 'error',
          source: 'createOrder.couponClaim',
          message: String(claimErr?.message || claimErr),
          orderNumber: safeOrderNumber
        }).catch(() => {});
        throw fail(500, 'تعذر التحقق من صلاحية استخدام كود الخصم حالياً. حاول مجدداً.');
      }
    }
    const releaseClaimedCoupon = async () => {
      if (claimedCouponCode && typeof sql?.query === 'function') {
        await sql.query(
          `DELETE FROM coupon_redemptions WHERE coupon_code = $1 AND order_id = $2`,
          [claimedCouponCode, safeOrderId]
        ).catch(() => {});
        claimedCouponCode = '';
      }
    };
    let saved: any;
    try {
      saved = await saveOrder(sql, fullOrder);
    } catch (saveErr) {
      await releaseClaimedCoupon();
      throw saveErr;
    }
    if (!saved) {
      await releaseClaimedCoupon();
      // If a concurrent request with the same idempotency_key won the INSERT race, return that order cleanly.
      if (idempotencyKey && typeof sql === 'function') {
        const winnerRows = await sql`
          SELECT id, order_number, invoice_number, customer_phone, customer_email, total, payment_method, payment_status, status
          FROM orders
          WHERE idempotency_key = ${idempotencyKey}
          LIMIT 1;
        `.catch(() => []);
        if (winnerRows?.[0]) {
          return await resolveReplayResult(winnerRows[0]);
        }
      }
      return saved;
    }

    if (serverPointsRedeemed > 0 && user?.id) {
      const redeemRes = await redeemPointsFifo(sql, {
        userId: user.id,
        pointsToRedeem: serverPointsRedeemed,
        orderNumber: safeOrderNumber
      });
      if (!redeemRes.ok) {
        await releaseClaimedCoupon();
        await cancelStoredOrder(sql, safeOrderId, 'رصيد النقاط المتاح غير كافٍ', 'admin').catch(() => {});
        throw fail(409, 'رصيد النقاط المتاح تغيّر. حدّث الصفحة وحاول مجدداً.');
      }
    }

    let autoAccount: any = null;
    if (!user) {
      try {
        autoAccount = await autoProvisionCheckoutAccount(sql, req, res, {
          name: order.customer_name,
          phone,
          governorate: order.governorate,
          city: order.city,
          address_details: order.address_details,
          google_maps_url: order.google_maps_url,
          latitude: order.latitude,
          longitude: order.longitude,
          sessionId: order.session_id,
          orderId: safeOrderId,
          settings: orderSettings
        });
        if (autoAccount?.email) {
          fullOrder.customer_email = autoAccount.email;
        }
      } catch {}
    }

    if (pointsCfg.enabled && pointsCfg.award_order_on === 'order_placed' && expectedEarnedPoints > 0) {
      const rewardUserId = user?.id || autoAccount?.id || '';
      if (rewardUserId) {
        await grantPoints(sql, {
          userId: rewardUserId,
          points: expectedEarnedPoints,
          source: 'order_reward',
          referenceId: safeOrderNumber,
          note: `نقاط مكافأة على الطلب #${safeOrderNumber} (+${expectedEarnedPoints} نقطة)`,
          expiryMonths: pointsCfg.expiry_months
        }).catch(() => {});
      } else {
        await awardOrderPointsForOrder(sql, safeOrderNumber, orderSettings).catch(() => 0);
      }
    }

    // Atomic coupon_redemptions table already prevents duplicate redemption without racy full-row store_settings overwrites.
    // Only fall back to legacy store_settings update when sql.query wasn't available to claim in coupon_redemptions.
    if (couponResult.couponCode && !claimedCouponCode && typeof sql?.query !== 'function' && Array.isArray(orderSettings?.coupons) && store.updateStoreSettings) {
      try {
        const redeemer = user?.id || user?.email || phone || 'customer';
        const nextCoupons = orderSettings.coupons.map((cp: any) =>
          String(cp?.code || '').trim().toUpperCase() === couponResult.couponCode!.toUpperCase()
            ? { ...cp, used_by: Array.from(new Set([...(Array.isArray(cp.used_by) ? cp.used_by : []), redeemer])) }
            : cp
        );
        await store.updateStoreSettings({ ...orderSettings, coupons: nextCoupons });
      } catch (couponPersistErr: any) {
        await recordOperationalAlert(sql, {
          severity: 'warn',
          source: 'createOrder.couponRedemption',
          message: String(couponPersistErr?.message || couponPersistErr),
          orderNumber: safeOrderNumber
        });
      }
    }

    if (gatewayActiveForOrder) {
      let gatewaySession: any;
      try {
        gatewaySession = await createGatewayCheckoutSession(sql, {
          order: fullOrder,
          baseUrl: resolveRequestOrigin(req),
          settings: orderSettings
        });
      } catch (gwErr: any) {
        await releaseClaimedCoupon();
        await cancelStoredOrder(sql, safeOrderId, 'تعذر تهيئة رابط بوابة الدفع الإلكتروني', 'admin').catch(() => {});
        await reverseOrderPoints(sql, safeOrderNumber, orderSettings).catch(() => {});
        await recordOperationalAlert(sql, {
          severity: 'error',
          source: 'createOrder.gatewayInit',
          message: String(gwErr?.message || gwErr),
          orderNumber: safeOrderNumber,
          settings: orderSettings,
          notifyAdmin: true
        });
        throw fail(502, gwErr?.message || 'تعذر الاتصال ببوابة الدفع الإلكتروني حالياً.');
      }
      try {
        const crm = resolveCrmConfig(orderSettings);
        if (crm.configured && crm.shouldAutoSend('admin_new_order') && crm.adminAlertRecipients.length) {
          const adminMsg = buildServerOrderWhatsAppMessage('admin_new_order', fullOrder, orderSettings);
          await Promise.allSettled(
            crm.adminAlertRecipients.map((adminPhone: string) =>
              dispatchWhatsAppViaCrm(sql, {
                recipient: adminPhone,
                text: adminMsg,
                type: 'admin_new_order',
                orderId: safeOrderId,
                orderNumber: safeOrderNumber,
                settings: orderSettings
              })
            )
          );
        }
      } catch (notifyErr: any) {
        await recordOperationalAlert(sql, {
          severity: 'warn',
          source: 'createOrder.gatewayAdminNotify',
          message: String(notifyErr?.message || notifyErr),
          orderNumber: safeOrderNumber
        });
      }
      const erpSyncGw = deps?.notifySahlErp || (!deps ? (p: any) => notifySahlErp(sql, p, { enqueueJob: enqueueBackgroundJob }) : null);
      if (erpSyncGw) {
        await erpSyncGw({
          event: 'order_created',
          orderId: safeOrderId,
          orderNumber: safeOrderNumber,
          createdAt: new Date().toISOString(),
          customerName: fullOrder.customer_name,
          customerPhone: fullOrder.customer_phone,
          items: authoritativeItems.map((it: any) => ({
            productId: it?.product?.id || it?.product_id || '',
            quantity: Number(it?.quantity || 0),
            price: Number(it?.product?.price || 0),
          })),
        }).catch(() => {});
      }
      if (!deps) {
        const itemsSumGw = authoritativeItems.reduce((s: number, it: any) => s + Number(it?.quantity || 0) * Number(it?.product?.price || 0), 0);
        const sahlCfgGw = resolveSahlSyncSettings(orderSettings);
        await enqueueSplitOrderToSahlDesktop(sql, {
          orderId: safeOrderId,
          orderNumber: safeOrderNumber,
          source: 'joe_store_gateway',
          customerName: fullOrder.customer_name,
          customerPhone: fullOrder.customer_phone,
          customerAddress: [order.governorate, order.address].filter(Boolean).join(' - '),
          paymentMethod: order.payment_method || 'paymob',
          totalAmount: itemsSumGw,
          paidAmount: 0,
          remainingAmount: itemsSumGw,
          notes: 'في انتظار تأكيد Paymob',
          items: authoritativeItems,
        }, sahlCfgGw).catch(() => {});
      }
      return {
        success: true,
        id: safeOrderId,
        order_number: safeOrderNumber,
        invoice_number: invoiceNumber,
        subtotal,
        discount: serverDiscount,
        points_redeemed: serverPointsRedeemed,
        points_discount: serverPointsDiscount,
        points_earned: expectedEarnedPoints,
        shipping_fee: serverShipping,
        total: serverTotal,
        payment_scope: effectiveScope,
        deposit_amount: depositAmount,
        remaining_amount: remainingAmount,
        payment: {
          provider: gatewaySession.provider,
          mode: gatewaySession.mode,
          transactionId: gatewaySession.transactionId
        },
        checkout_url: gatewaySession.checkoutUrl,
        ...(autoAccount ? { user: autoAccount } : {})
      };
    }
    if (!deps) {
      const itemsSum = authoritativeItems.reduce((s: number, it: any) => s + Number(it?.quantity || 0) * Number(it?.product?.price || 0), 0);
      const sahlCfg = resolveSahlSyncSettings(orderSettings);
      const paidAmt = sahlCfg.unpaid_policy === 'paid_to_treasury' ? itemsSum : 0;
      await enqueueSplitOrderToSahlDesktop(sql, {
        orderId: safeOrderId,
        orderNumber: safeOrderNumber,
        source: 'joe_store_checkout',
        customerName: fullOrder.customer_name,
        customerPhone: fullOrder.customer_phone,
        customerAddress: [order.governorate, order.address].filter(Boolean).join(' - '),
        paymentMethod: order.payment_method || 'cod',
        totalAmount: itemsSum,
        paidAmount: paidAmt,
        remainingAmount: Math.max(0, itemsSum - paidAmt),
        notes: String(order.notes || ''),
        items: authoritativeItems,
      }, sahlCfg).catch(() => {});
    }
    // Run independent outbound post-order notifications concurrently so Meta CAPI / push / ERP
    // do not stack ~2s+ sequentially on top of WhatsApp CRM delivery latency.
    const postOrderTasks: Promise<any>[] = [];
    postOrderTasks.push((async () => {
      try {
        const crm = resolveCrmConfig(orderSettings);
        if (crm.configured) {
          const payloads: any[] = [];
          const recipient = fullOrder.customer_whatsapp || phone;
          if (crm.shouldAutoSend('order_confirmed') && recipient) {
            payloads.push({
              recipient,
              text: buildServerOrderWhatsAppMessage('order_confirmed', fullOrder, orderSettings),
              type: 'order_confirmed',
              orderId: safeOrderId,
              orderNumber: safeOrderNumber
            });
          }
          if (crm.shouldAutoSend('admin_new_order') && crm.adminAlertRecipients.length) {
            const adminMsg = buildServerOrderWhatsAppMessage('admin_new_order', fullOrder, orderSettings);
            for (const adminPhone of crm.adminAlertRecipients) {
              payloads.push({
                recipient: adminPhone,
                text: adminMsg,
                type: 'admin_new_order',
                orderId: safeOrderId,
                orderNumber: safeOrderNumber
              });
            }
          }
          if (payloads.length) {
            const dispatchDirect = payloads.map(async (p) => {
              try {
                const res = await dispatchWhatsAppViaCrm(sql, { ...p, settings: orderSettings });
                if (!res?.success) {
                  await enqueueBackgroundJob(sql, 'whatsapp_dispatch', p);
                }
              } catch {
                await enqueueBackgroundJob(sql, 'whatsapp_dispatch', p);
              }
            });
            await Promise.allSettled(dispatchDirect);
          }
        }
      } catch (crmErr: any) {
        await recordOperationalAlert(sql, {
          severity: 'warn',
          source: 'createOrder.crmNotify',
          message: String(crmErr?.message || crmErr),
          orderNumber: safeOrderNumber
        });
      }
    })());
    if (orderSettings?.meta_capi_enabled !== false && !gatewayActiveForOrder) {
      const serverMeta = requestVisitorMeta(req);
      const metaCookies = extractMetaTrackingCookies(req);
      let metaTimer: ReturnType<typeof setTimeout> | undefined;
      postOrderTasks.push(
        Promise.race([
          sendMetaConversionEvent({
            pixelId: orderSettings?.meta_pixel_id,
            eventName: 'Purchase',
            eventId: safeOrderNumber,
            value: serverTotal,
            orderNumber: safeOrderNumber,
            phone,
            email: user?.email || autoAccount?.email || undefined,
            city: order.city || order.governorate,
            country: 'eg',
            externalId: user?.id || autoAccount?.id || undefined,
            fbp: metaCookies.fbp,
            fbc: metaCookies.fbc,
            clientIp: serverMeta.ip_address,
            userAgent: serverMeta.server_user_agent,
            contentIds: authoritativeItems.map((it: any) => String(it?.product?.id || '')).filter(Boolean),
            sourceUrl: resolveRequestOrigin(req)
          }),
          new Promise(resolve => { metaTimer = setTimeout(resolve, 2000); })
        ])
          .catch(() => {})
          .finally(() => { if (metaTimer) clearTimeout(metaTimer); })
      );
    }
    const pushNotify = deps?.notifyPrintQueueChanged || (!deps ? notifyPrintQueueChanged : null);
    if (pushNotify) {
      postOrderTasks.push(
        Promise.resolve()
          .then(() => pushNotify({
            event: 'new_order',
            orderId: safeOrderId,
            orderNumber: safeOrderNumber
          }))
          .catch(() => {})
      );
    }
    const erpSync = deps?.notifySahlErp || (!deps ? (p: any) => notifySahlErp(sql, p, { enqueueJob: enqueueBackgroundJob }) : null);
    if (erpSync) {
      postOrderTasks.push(
        Promise.resolve()
          .then(() => erpSync({
            event: 'order_created',
            orderId: safeOrderId,
            orderNumber: safeOrderNumber,
            createdAt: new Date().toISOString(),
            customerName: fullOrder.customer_name,
            customerPhone: fullOrder.customer_phone,
            items: authoritativeItems.map((it: any) => ({
              productId: it?.product?.id || it?.product_id || '',
              quantity: Number(it?.quantity || 0),
              price: Number(it?.product?.price || 0),
            })),
          }))
          .catch(() => {})
      );
    }
    await Promise.allSettled(postOrderTasks);
    return {
      success: true,
      id: safeOrderId,
      order_number: safeOrderNumber,
      invoice_number: invoiceNumber,
      subtotal,
      discount: serverDiscount,
      points_redeemed: serverPointsRedeemed,
      points_discount: serverPointsDiscount,
      points_earned: expectedEarnedPoints,
      shipping_fee: serverShipping,
      total: serverTotal,
      ...(autoAccount ? { user: autoAccount } : {})
    };
  }
  if(method==='getCoverOverrides') {
    const rows=await sql`SELECT cover_id,data FROM cover_catalog_overrides`;
    return Object.fromEntries(rows.map((r:any)=>[r.cover_id,r.data]));
  }
  if(method==='saveCoverOverride') {
    const [id,value]=args;
    if(!/^cover-\d{3}$/.test(id)||!value||typeof value!=='object') throw fail(400,'بيانات الكفر غير صالحة.');
    const clean:Record<string,string>={};
    for(const key of ['model','brand','style','color','location','notes','reviewed']) if(typeof value[key]==='string') clean[key]=value[key].slice(0,2000);
    await sql`INSERT INTO cover_catalog_overrides(cover_id,data,updated_by) VALUES(${id},${JSON.stringify(clean)}::jsonb,${user.id}) ON CONFLICT(cover_id) DO UPDATE SET data=EXCLUDED.data,updated_by=EXCLUDED.updated_by,updated_at=NOW()`;
    return {success:true};
  }
  if(method==='submitProductReview') {
    const data = args[0] || {};
    const productId = String(data.product_id || '').trim();
    const authorName = String(data.author_name || '').trim().slice(0, 100);
    const comment = String(data.comment || '').trim().slice(0, 600);
    const rating = Math.max(1, Math.min(5, Math.round(Number(data.rating) || 5)));
    if (!productId || !authorName || !comment) throw fail(400, 'يرجى كتابة الاسم والتعليق واختيار المنتج.');
    const images = Array.isArray(data.images)
      ? data.images
          .map((img: any) => sanitizeUploadedImage(img, 1_000_000))
          .filter((img: string | undefined): img is string => Boolean(img))
          .slice(0, 3)
      : [];
    const revResult = await store.submitProductReview({
      product_id: productId,
      product_name_ar: data.product_name_ar ? String(data.product_name_ar).slice(0, 200) : undefined,
      author_name: authorName,
      author_phone: data.author_phone ? String(data.author_phone).trim().slice(0, 30) : undefined,
      user_id: user?.id || undefined,
      session_id: data.session_id ? String(data.session_id).slice(0, 100) : undefined,
      rating,
      comment,
      images
    });
    if (revResult?.success && revResult?.review?.id && user?.id) {
      const rawSettings = store.getStoreSettings ? await store.getStoreSettings().catch(() => null) : null;
      const ptsCfg = resolvePointsSettings(rawSettings);
      if (ptsCfg.enabled && !ptsCfg.award_review_on_approval && ptsCfg.review_bonus_points > 0) {
        await grantPoints(sql, {
          userId: user.id,
          points: ptsCfg.review_bonus_points,
          source: 'review_bonus',
          referenceId: `review:${revResult.review.id}`,
          note: `مكافأة إضافة تقييم على منتج (+${ptsCfg.review_bonus_points} نقطة)`,
          expiryMonths: ptsCfg.expiry_months
        }).catch(() => {});
      }
    }
    return revResult;
  }
  if(method==='getProductReviews') {
    const [productId, sessionId] = args;
    if(!productId || typeof productId !== 'string') return [];
    return store.getProductReviews(productId, sessionId, user?.id);
  }
  if(method==='submitBreachReport') {
    const payload = args[0] && typeof args[0] === 'object' ? args[0] : {};
    const email = String(payload.reporter_email || user?.email || '').trim().toLowerCase().slice(0, 160);
    const description = String(payload.description || '').trim().slice(0, 3000);
    const incidentType = String(payload.incident_type || 'security_incident').trim().slice(0, 64);
    const reporterName = String(payload.reporter_name || user?.name || '').trim().slice(0, 120);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail(400, 'يرجى إدخال بريد إلكتروني صحيح للتواصل معك.');
    if (description.length < 15) throw fail(400, 'يرجى كتابة وصف واضح للبلاغ لا يقل عن 15 حرفاً.');
    const ip = extractClientIp(req);
    const gate = await checkRateLimit(sql, { key: `breach-report:${ip}`, maxHits: 5, windowSeconds: 3600, blockSeconds: 3600, increment: true });
    if (!gate.allowed) throw fail(429, 'تم تجاوز الحد المسموح للبلاغات مؤقتاً. حاول لاحقاً.');
    const reportId = `BR-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const deadlineAt = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
    await ensureDataBreachReportsTable(sql);
    await sql`
      INSERT INTO data_breach_reports (id, reporter_email, reporter_name, incident_type, description, status, report_deadline_at)
      VALUES (${reportId}, ${email}, ${reporterName || null}, ${incidentType}, ${description}, 'open', ${deadlineAt})
    `;
    const alertSettings = store.getStoreSettings ? await store.getStoreSettings().catch(() => null) : null;
    await recordOperationalAlert(sql, {
      severity: 'critical',
      source: 'legal.dataBreachReport',
      message: `بلاغ خصوصية/خرق بيانات جديد (${incidentType}) من ${email} — مهلة المعالجة 48 ساعة.`,
      metadata: { reportId, email, incidentType },
      settings: alertSettings,
      notifyAdmin: true
    });
    return { success: true, id: reportId, report_deadline_at: deadlineAt };
  }
  if(method==='reportClientIncident') {
    const payload = args[0] && typeof args[0] === 'object' ? args[0] : {};
    const allowedKinds = new Set(['react_crash', 'js_error', 'unhandled_rejection', 'slow_page']);
    const kind = allowedKinds.has(String(payload.kind || '')) ? String(payload.kind) : '';
    const message = String(payload.message || '').replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, 320);
    if (!kind || !message) throw fail(400, 'بيانات التقرير غير مكتملة.');
    const path = String(payload.path || '/').replace(/[^a-zA-Z0-9/_-]/g, '').slice(0, 140) || '/';
    const routeBucket = '/' + (path.split('/').filter(Boolean)[0] || '');
    const detail = payload.detail ? String(payload.detail).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ').trim().slice(0, 600) : '';
    const durationMs = Number.isFinite(Number(payload.durationMs)) ? Math.max(0, Math.min(600_000, Math.round(Number(payload.durationMs)))) : undefined;
    const ip = extractClientIp(req);
    const minGate = await checkRateLimit(sql, { key: `client-inc-m:${ip}`, maxHits: 8, windowSeconds: 60, blockSeconds: 300, increment: true });
    const hrGate = await checkRateLimit(sql, { key: `client-inc-h:${ip}`, maxHits: 30, windowSeconds: 3600, blockSeconds: 3600, increment: true });
    if (!minGate.allowed || !hrGate.allowed) return { ok: false, throttled: true };
    const alertSettings = store.getStoreSettings ? await store.getStoreSettings().catch(() => null) : null;
    const severity = kind === 'slow_page' ? 'warn' : 'critical';
    const userAgent = String(req?.headers?.['user-agent'] || '').slice(0, 180);
    const dedupeKey = `client:${kind}:${routeBucket}`;
    await recordOperationalAlert(sql, {
      severity,
      source: `client.${kind}`,
      message: durationMs ? `${message} (${durationMs}ms)` : message,
      metadata: { kind, path, durationMs, detail, userAgent, ip },
      settings: alertSettings,
      dedupeKey,
      dedupeWindowSeconds: 600,
      notifyAdmin: true,
      dispatchWorkflow: false
    });
    return { ok: true };
  }
  if(policies[method]||['trackActivity','syncActiveCart','getPersonalizedRecommendations','getRecentlyViewedProductIds'].includes(method)) {
    if(typeof store[method]!=='function') throw fail(400,'الإجراء غير مدعوم.');
    if(method==='trackActivity'&&args[0]&&typeof args[0]==='object') {
      const serverMeta = requestVisitorMeta(req);
      const clientMeta = args[0].metadata && typeof args[0].metadata === 'object' ? args[0].metadata : {};
      const consented = clientMeta.cookie_consent === 'accepted';
      args[0] = {
        ...args[0],
        customerId: user?.id || undefined,
        metadata: consented
          ? { ...serverMeta, ...clientMeta, ip_address: serverMeta.ip_address || clientMeta.ip_address }
          : { ...clientMeta, cookie_consent: 'essential' }
      };
    }
    if(method==='syncActiveCart'&&args[0]&&typeof args[0]==='object') {
      const serverMeta = requestVisitorMeta(req);
      const clientAttr = args[0].attribution && typeof args[0].attribution === 'object' ? args[0].attribution : {};
      const consented = clientAttr.cookie_consent === 'accepted';
      args[0] = {
        ...args[0],
        customerId: user?.id || undefined,
        attribution: consented
          ? { ...serverMeta, ...clientAttr, ip_address: serverMeta.ip_address || clientAttr.ip_address }
          : { ...clientAttr }
      };
    }
    if(method==='getRecentlyViewedProductIds') {
      args[1] = user?.id || null;
    }
    const actor=user?{id:user.id,name:user.name}:undefined;
    if(method==='updateProduct')args[2]=actor;
    if(method==='bulkUpdateProducts')args[2]=actor;
    if(method==='deleteProduct') {
      const productId = String(args[0] || '').trim();
      if(!productId) throw fail(400,'معرّف المنتج غير صالح.');
      args[0]=productId;
      args[1]=actor;
    }
    if(method==='updateProductReviewStatus')args[2]=actor;
    if(method==='deleteProductReview')args[1]=actor;
    if(['updateOrderStatus','confirmPacking'].includes(method)) {
      const options={...(args[2]||{}),actor};
      if(options.override&&!isFullAdmin(user))throw forbidden();
      if(method==='updateOrderStatus'&&!['pending','confirmed','processing','shipped','out_for_delivery','delivered'].includes(args[1]))throw fail(400,'حالة الطلب غير صالحة.');
      args[2]=options;
    }
    if(method==='recordDeliveryRefusal')args[3]=actor;
    if(method==='addSupplierQuote') {
      if(!Number.isFinite(args[2])||args[2]<=0||!String(args[1]||'').trim())throw fail(400,'راجع اسم المورد والسعر.');
      args[3]=actor;
    }
    if(method==='addCoverEntry') {
      const data=args[0]||{};
      if(!String(data.brand||'').trim()||!String(data.model||'').trim()) throw fail(400,'اكتب ماركة الموبايل والموديل على الأقل.');
      args[0]={brand:String(data.brand).trim().slice(0,200),model:String(data.model).trim().slice(0,200),style:String(data.style||'').trim().slice(0,200),color:String(data.color||'').trim().slice(0,200),location:String(data.location||'').trim().slice(0,200),notes:String(data.notes||'').trim().slice(0,2000)};
      args[1]=actor;
    }
    if(method==='addScreenEntry') {
      const data=args[0]||{};
      const models=(Array.isArray(data.models)?data.models:[]).filter((m:any)=>m&&String(m.name||'').trim()).slice(0,50)
        .map((m:any)=>({brand:String(m.brand||'').trim().slice(0,100),brandAr:String(m.brandAr||m.brand||'').trim().slice(0,100),name:String(m.name||'').trim().slice(0,150)}));
      if(!String(data.boxCode||'').trim()||!String(data.screenTitle||'').trim()||!models.length) throw fail(400,'اكتب كود الباكتة والعنوان وموديل توافق واحد على الأقل.');
      args[0]={boxCode:String(data.boxCode).trim().slice(0,100),screenTitle:String(data.screenTitle).trim().slice(0,200),category:String(data.category||'og_clear').slice(0,50),shelfLocation:String(data.shelfLocation||'').trim().slice(0,200),notes:String(data.notes||'').trim().slice(0,2000),models};
      args[1]=actor;
    }
    if(method==='escalateSupportTicket')args[2]=actor;
    if(method==='closeSupportTicket')args[1]=actor;
    if(method==='approveScrapedProduct') {
      const scrapedId = String(args[0] || '').trim();
      const payload = args[1] && typeof args[1] === 'object' ? { ...args[1] } : null;
      if(!scrapedId || !payload) throw fail(400,'بيانات الاعتماد غير مكتملة.');
      const price = Number(payload.price);
      const isActive = payload.is_active !== false;
      if(!Number.isFinite(price) || price < 0 || (isActive && price <= 0)) {
        throw fail(400,'أدخل سعر بيع صحيحًا أكبر من صفر لتفعيل المنتج.');
      }
      if(Array.isArray(payload.images)) {
        payload.images = payload.images
          .map((img: unknown) => {
            if (typeof img !== 'string') return undefined;
            const trimmed = img.trim();
            if (trimmed.startsWith('/product-images/') && !trimmed.includes('..')) return trimmed;
            return sanitizeUploadedImage(trimmed);
          })
          .filter((img: unknown): img is string => typeof img === 'string' && img.length > 0);
      }
      args[0] = scrapedId;
      args[1] = payload;
      args[2] = actor;
    }
    if(method==='syncScrapedToExistingProduct') {
      const scrapedId = String(args[0] || '').trim();
      const targetId = String(args[1] || '').trim();
      if(!scrapedId || !targetId) throw fail(400,'حدد المنتج المسحوب والمنتج المستهدف.');
      args[0] = scrapedId;
      args[1] = targetId;
      args[2] = args[2] && typeof args[2] === 'object' ? args[2] : {};
      args[3] = actor;
    }
    if(method==='updateScrapedProductStatus') {
      const scrapedId = String(args[0] || '').trim();
      const status = String(args[1] || '').trim();
      if(!scrapedId || !['pending','ignored','already_in_store'].includes(status)) throw fail(400,'الحالة غير صالحة.');
      args[0] = scrapedId;
      args[1] = status;
      args[2] = actor;
    }
    if(['getAuditLog','getAllRefusals','getWishlistGap'].includes(method))args[0]=Math.max(1,Math.min(200,Number(args[0])||50));
    if(method==='getPersonalizedRecommendations') {
      const rec = await store[method](...args);
      if (rec && Array.isArray(rec.recommendedProducts)) {
        const privileged = hasAny(user, productSections);
        const hidePrices = privileged ? false : await isHideAllPricesActive(store);
        return { ...rec, recommendedProducts: rec.recommendedProducts.map((p: any) => safeProduct(p, privileged, !privileged, hidePrices)) };
      }
      return rec;
    }
    let preExistingProductIds: Set<string> | null = null;
    if (method === 'bulkInsertProducts' && Array.isArray(args[0]) && args[0].length > 0 && sql?.query) {
      try {
        const candidateIds = args[0].map((p: any) => String(p?.id || '').trim()).filter(Boolean);
        if (candidateIds.length > 0) {
          const existingRows = await sql.query(`SELECT id FROM products WHERE id = ANY($1)`, [candidateIds]);
          preExistingProductIds = new Set((Array.isArray(existingRows) ? existingRows : []).map((r: any) => String(r.id)));
        }
      } catch {
        preExistingProductIds = null;
      }
    }
    let beforeDeleteProductRow: any = null;
    if (method === 'deleteProduct' && typeof args[0] === 'string' && args[0].trim() && sql?.query) {
      try {
        const rows = await sql.query(`SELECT id, name_ar, name_en, price, is_active, specs FROM products WHERE id = $1 LIMIT 1`, [args[0].trim()]);
        beforeDeleteProductRow = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
      } catch {}
    }
    let beforeUpdateProductsMap: Map<string, any> | null = null;
    if (['updateProduct', 'bulkUpdateProducts', 'toggleProductVisibility', 'syncScrapedToExistingProduct'].includes(method) && sql?.query) {
      try {
        const updIds = method === 'bulkUpdateProducts' && Array.isArray(args[0])
          ? args[0].map((x: any) => String(x || '').trim()).filter(Boolean)
          : method === 'syncScrapedToExistingProduct' && typeof args[1] === 'string' && args[1].trim()
            ? [args[1].trim()]
            : typeof args[0] === 'string' && args[0].trim()
              ? [args[0].trim()]
              : [];
        if (updIds.length > 0) {
          const rows = await sql.query(`SELECT id, name_ar, name_en, price, is_active, specs FROM products WHERE id = ANY($1)`, [updIds]);
          beforeUpdateProductsMap = new Map((Array.isArray(rows) ? rows : []).map((r: any) => [String(r.id), r]));
        }
      } catch {
        beforeUpdateProductsMap = null;
      }
    }
    const result = await store[method](...args);
    if (method === 'updateProductReviewStatus' && args[1] === 'approved' && result?.success) {
      try {
        const revRows = await sql`SELECT id, user_id, product_name_ar FROM product_reviews WHERE id = ${String(args[0] || '')} LIMIT 1`.catch(() => []);
        const revRow = revRows?.[0];
        if (revRow?.user_id) {
          const rawSettings = store.getStoreSettings ? await store.getStoreSettings().catch(() => null) : null;
          const ptsCfg = resolvePointsSettings(rawSettings);
          if (ptsCfg.enabled && ptsCfg.review_bonus_points > 0) {
            await grantPoints(sql, {
              userId: revRow.user_id,
              points: ptsCfg.review_bonus_points,
              source: 'review_bonus',
              referenceId: `review:${revRow.id}`,
              note: `مكافأة نشر تقييمك (+${ptsCfg.review_bonus_points} نقطة)`,
              expiryMonths: ptsCfg.expiry_months
            }).catch(() => {});
          }
        }
      } catch {}
    }
    if (method === 'updateOrderStatus' && args[1] === 'delivered' && result?.success !== false) {
      const rawSettings = store.getStoreSettings ? await store.getStoreSettings().catch(() => null) : null;
      await awardOrderPointsForOrder(sql, String(args[0] || ''), rawSettings).catch(() => 0);
    }
    const pushNotify = deps?.notifyPrintQueueChanged || (!deps ? notifyPrintQueueChanged : null);
    if (
      pushNotify &&
      (method === 'requeueOrderPrint' ||
        (method === 'updateOrderStatus' && ['confirmed', 'processing', 'shipped'].includes(String(args[1] || '')))) &&
      result &&
      result.success !== false
    ) {
      await pushNotify({
        event: method === 'requeueOrderPrint' ? 'requeue_print' : 'status_printable',
        orderId: typeof args[0] === 'string' ? args[0] : undefined,
        orderNumber: result?.order_number
      }).catch(() => {});
    }
    const erpProductSync = deps?.notifySahlErp || (!deps ? (p: any) => notifySahlErp(sql, p, { enqueueJob: enqueueBackgroundJob }) : null);
    if (
      erpProductSync &&
      ['toggleProductVisibility', 'updateProduct', 'bulkUpdateProducts', 'bulkInsertProducts'].includes(method) &&
      result &&
      result !== false &&
      result.success !== false
    ) {
      try {
        const touchedIds =
          method === 'bulkUpdateProducts' && Array.isArray(args[0])
            ? args[0].map((x: any) => String(x)).filter(Boolean)
            : method === 'bulkInsertProducts' && Array.isArray(args[0])
              ? args[0].map((p: any) => String(p?.id || '')).filter(Boolean)
              : typeof args[0] === 'string' && args[0]
                ? [args[0]]
                : [];
        if (touchedIds.length > 0 && sql?.query) {
          const syncedRows = await sql.query(
            `SELECT id, name_ar, name_en, category, brand, price, cost_price, stock_quantity, is_active, images, specs FROM products WHERE id = ANY($1)`,
            [touchedIds]
          );
          const mapped = (Array.isArray(syncedRows) ? syncedRows : [])
            .map((r: any) => mapDbProductToErpSync(r))
            .filter(Boolean);
          if (mapped.length > 0) {
            await erpProductSync({ event: 'products_sync', products: mapped }).catch(() => {});
          }
        }
      } catch {}
    }
    const desktopNewProductSync = deps?.enqueueNewProductsToSahlDesktop
      || (!deps ? enqueueNewProductsToSahlDesktop : null);
    if (
      desktopNewProductSync &&
      method === 'bulkInsertProducts' &&
      Array.isArray(args[0]) &&
      result &&
      Number(result.inserted || 0) > 0 &&
      preExistingProductIds !== null
    ) {
      try {
        const newIds = args[0]
          .map((p: any) => String(p?.id || '').trim())
          .filter((pid: string) => pid && !preExistingProductIds!.has(pid));
        if (newIds.length > 0 && sql?.query) {
          const rawSettings = store.getStoreSettings ? await store.getStoreSettings().catch(() => ({})) : {};
          const sahlCfg = resolveSahlSyncSettings(rawSettings);
          const newRows = await sql.query(
            `SELECT id, name_ar, name_en, price, stock_quantity, specs FROM products WHERE id = ANY($1)`,
            [newIds]
          );
          if (Array.isArray(newRows) && newRows.length > 0) {
            await desktopNewProductSync(sql, newRows, sahlCfg, { excludeIds: preExistingProductIds }).catch(() => {});
          }
        }
      } catch {}
    }
    if (
      desktopNewProductSync &&
      method === 'approveScrapedProduct' &&
      result &&
      result.success === true &&
      result.product?.id &&
      sql?.query
    ) {
      try {
        const rawSettings = store.getStoreSettings ? await store.getStoreSettings().catch(() => ({})) : {};
        const sahlCfg = resolveSahlSyncSettings(rawSettings);
        const newRows = await sql.query(
          `SELECT id, name_ar, name_en, price, stock_quantity, specs FROM products WHERE id = $1 LIMIT 1`,
          [String(result.product.id).trim()]
        );
        if (Array.isArray(newRows) && newRows.length > 0) {
          await desktopNewProductSync(sql, newRows, sahlCfg).catch(() => {});
        }
      } catch {}
    }
    const desktopProductUpdateSync = deps?.enqueueProductUpdatesToSahlDesktop
      || (!deps ? enqueueProductUpdatesToSahlDesktop : null);
    if (
      desktopProductUpdateSync &&
      ['updateProduct', 'bulkUpdateProducts', 'toggleProductVisibility', 'syncScrapedToExistingProduct'].includes(method) &&
      result &&
      result !== false &&
      result.success !== false &&
      beforeUpdateProductsMap &&
      beforeUpdateProductsMap.size > 0 &&
      sql?.query
    ) {
      try {
        const ids = Array.from(beforeUpdateProductsMap.keys());
        const afterRows = await sql.query(`SELECT id, name_ar, name_en, price, is_active, specs FROM products WHERE id = ANY($1)`, [ids]);
        const changes = (Array.isArray(afterRows) ? afterRows : [])
          .map((after: any) => ({ before: beforeUpdateProductsMap!.get(String(after.id)), after }))
          .filter((pair: any) => Boolean(pair.before));
        if (changes.length > 0) {
          const rawSettings = store.getStoreSettings ? await store.getStoreSettings().catch(() => ({})) : {};
          const sahlCfg = resolveSahlSyncSettings(rawSettings);
          await desktopProductUpdateSync(sql, changes, sahlCfg).catch(() => {});
        }
      } catch {}
    }
    const desktopProductDeleteSync = deps?.enqueueProductDeleteToSahlDesktop
      || (!deps ? enqueueProductDeleteToSahlDesktop : null);
    if (
      desktopProductDeleteSync &&
      method === 'deleteProduct' &&
      result === true &&
      beforeDeleteProductRow
    ) {
      try {
        const rawSettings = store.getStoreSettings ? await store.getStoreSettings().catch(() => ({})) : {};
        const sahlCfg = resolveSahlSyncSettings(rawSettings);
        await desktopProductDeleteSync(sql, beforeDeleteProductRow, sahlCfg).catch(() => {});
      } catch {}
    }
    if (
      !deps &&
      ['toggleProductVisibility', 'updateProduct', 'bulkUpdateProducts', 'bulkInsertProducts', 'deleteProduct'].includes(method) &&
      result &&
      result !== false &&
      result.success !== false
    ) {
      try {
        const ragIds: string[] =
          method === 'bulkUpdateProducts' && Array.isArray(args[0])
            ? args[0].map((x: any) => String(x)).filter(Boolean)
            : method === 'bulkInsertProducts' && Array.isArray(args[0])
              ? args[0].map((p: any) => String(p?.id || '')).filter(Boolean)
              : typeof args[0] === 'string' && args[0]
                ? [args[0]]
                : [];
        if (ragIds.length > 0) {
          void import('../server/aiAgent/rag.js')
            .then(async ({ syncSingleProductToRag }) => {
              for (const pid of ragIds.slice(0, 10)) {
                await syncSingleProductToRag(sql, pid).catch(() => {});
              }
            })
            .catch(() => {});
        }
      } catch {}
    }
    return result;
  }
  throw fail(400,'الإجراء غير مدعوم.');
}
const PUBLIC_GET_METHODS = new Set(['getProducts', 'getProductById', 'getStoreSettings']);
const PUBLIC_CACHE_HEADER = 'public, max-age=30, s-maxage=300, stale-while-revalidate=1200';
const securityBlockCooldown = new Map<string, number>();
let breachReportsTableReady = false;

async function ensureDataBreachReportsTable(sql: any): Promise<void> {
  if (breachReportsTableReady || !sql?.query) return;
  try {
    await sql.query(`
      CREATE TABLE IF NOT EXISTS data_breach_reports (
        id TEXT PRIMARY KEY,
        reporter_email TEXT,
        reporter_name TEXT,
        incident_type TEXT,
        description TEXT,
        affected_scope TEXT,
        status TEXT NOT NULL DEFAULT 'open',
        report_deadline_at TIMESTAMPTZ,
        admin_notes TEXT,
        resolved_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await sql.query(`ALTER TABLE data_breach_reports ADD COLUMN IF NOT EXISTS reporter_email TEXT;`).catch(() => {});
    await sql.query(`ALTER TABLE data_breach_reports ADD COLUMN IF NOT EXISTS reporter_name TEXT;`).catch(() => {});
    await sql.query(`ALTER TABLE data_breach_reports ADD COLUMN IF NOT EXISTS incident_type TEXT;`).catch(() => {});
    await sql.query(`ALTER TABLE data_breach_reports ADD COLUMN IF NOT EXISTS description TEXT;`).catch(() => {});
    await sql.query(`ALTER TABLE data_breach_reports ADD COLUMN IF NOT EXISTS affected_scope TEXT;`).catch(() => {});
    await sql.query(`ALTER TABLE data_breach_reports ADD COLUMN IF NOT EXISTS report_deadline_at TIMESTAMPTZ;`).catch(() => {});
    await sql.query(`ALTER TABLE data_breach_reports ADD COLUMN IF NOT EXISTS admin_notes TEXT;`).catch(() => {});
    await sql.query(`ALTER TABLE data_breach_reports ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;`).catch(() => {});
    await sql.query(`ALTER TABLE data_breach_reports ALTER COLUMN reporter_contact DROP NOT NULL;`).catch(() => {});
    await sql.query(`ALTER TABLE data_breach_reports ALTER COLUMN summary DROP NOT NULL;`).catch(() => {});
    await sql.query(`ALTER TABLE data_breach_reports ALTER COLUMN notify_deadline_at DROP NOT NULL;`).catch(() => {});
    await sql.query(`CREATE INDEX IF NOT EXISTS idx_breach_reports_status_created ON data_breach_reports (status, created_at DESC);`).catch(() => {});
    breachReportsTableReady = true;
  } catch {
    breachReportsTableReady = false;
  }
}

function shouldRecordTransientSecurityAlert(key: string, ttlMs = 900_000): boolean {
  const now = Date.now();
  const expiresAt = securityBlockCooldown.get(key) || 0;
  if (expiresAt > now) return false;
  if (securityBlockCooldown.size >= 300) {
    for (const [k, exp] of securityBlockCooldown.entries()) {
      if (exp <= now) securityBlockCooldown.delete(k);
    }
    if (securityBlockCooldown.size >= 300) {
      const firstKey = securityBlockCooldown.keys().next().value;
      if (firstKey) securityBlockCooldown.delete(firstKey);
    }
  }
  securityBlockCooldown.set(key, now + ttlMs);
  return true;
}

function parsePublicGetRequest(rawUrl: string) {
  const url = new URL(rawUrl || '/api/store', 'http://localhost');
  const method = url.searchParams.get('method') || '';
  if (!PUBLIC_GET_METHODS.has(method)) return null;
  if (method === 'getStoreSettings') return { method, args: [] as any[] };
  if (method === 'getProductById') {
    const id = url.searchParams.get('id') || '';
    return id ? { method, args: [id] } : null;
  }
  const params: Record<string, any> = { includeHidden: false };
  const limitRaw = url.searchParams.get('limit');
  const offsetRaw = url.searchParams.get('offset');
  const category = url.searchParams.get('category');
  const search = url.searchParams.get('search');
  const summary = url.searchParams.get('summary');
  if (limitRaw !== null && limitRaw !== '') {
    const limitNum = Number(limitRaw);
    if (Number.isFinite(limitNum)) params.limit = limitNum;
  }
  if (offsetRaw !== null && offsetRaw !== '') {
    const offsetNum = Number(offsetRaw);
    if (Number.isFinite(offsetNum)) params.offset = offsetNum;
  }
  if (category) params.category = category;
  if (search) params.search = search;
  if (summary === '1' || summary === 'true') params.summary = true;
  return { method, args: [params] };
}

export default async function handler(req:any,res:any,deps?:any) {
  const startedAt = Date.now();
  res.setHeader('Cache-Control','no-store');
  if (typeof applyCors === 'function') applyCors(req, res, 'GET, POST, OPTIONS');
  if(req.method==='OPTIONS') return res.status(200).end();
  if ((req.method === 'GET' || req.method === 'POST') && String(req.url || '').includes('cron=watchdog-status')) {
    const cronSecret = process.env.CRON_SECRET?.trim() || '';
    const authHeader = String(req.headers?.authorization || '');
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!cronSecret || !safeTokenMatches(bearerToken, cronSecret)) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const dbStart = Date.now();
    const sql = deps?.sql || database();
    try {
      await sql`SELECT 1;`;
      const dbLatencyMs = Date.now() - dbStart;
      const safeQuery = async (text: string, params: any[] = []) => {
        try {
          if (sql?.query) return await sql.query(text, params);
          return [];
        } catch {
          return [];
        }
      };
      const [
        openAlerts,
        sahlOrderCounts,
        sahlFailedOrders,
        sahlUnappliedEvents,
        sahlLatestEvent,
        sahlHeartbeat,
        sahlAudits,
        sahlFailedCmds,
        negativeStock,
        topRateLimits,
        bgJobCounts,
        openBreaches
      ] = await Promise.all([
        safeQuery(`SELECT id, severity, source, message, order_number, metadata, created_at FROM system_alerts WHERE resolved = false ORDER BY created_at DESC LIMIT 40`),
        safeQuery(`SELECT status, COUNT(*)::int AS cnt FROM sahl_desktop_orders GROUP BY status`),
        safeQuery(`SELECT s.id, s.order_number, s.branch_id, s.action_type, s.attempts, s.last_error, s.updated_at, COALESCE(o.status, '') AS order_status FROM sahl_desktop_orders s LEFT JOIN orders o ON o.id = s.order_id OR o.order_number = s.order_number WHERE s.status = 'failed' OR (s.status IN ('pending','claimed') AND s.updated_at < NOW() - INTERVAL '30 minutes') ORDER BY s.updated_at DESC LIMIT 25`),
        safeQuery(`SELECT COUNT(*)::int AS cnt FROM sahl_desktop_events WHERE applied_to_store = false`),
        safeQuery(`SELECT MAX(created_at) AS latest_event_at FROM sahl_desktop_events`),
        safeQuery(`SELECT settings->'sahl_sync_settings'->'agent_heartbeat'->>'agent_id' AS agent_id, settings->'sahl_sync_settings'->'agent_heartbeat'->>'branch_id' AS branch_id, settings->'sahl_sync_settings'->'agent_heartbeat'->>'sahl_state' AS sahl_state, settings->'sahl_sync_settings'->'agent_heartbeat'->>'last_seen_at' AS last_seen_at, settings->'sahl_sync_settings'->'agent_heartbeat'->'last_run'->>'status' AS last_run_status, LEFT(COALESCE(settings->'sahl_sync_settings'->'agent_heartbeat'->'last_run'->>'error', ''), 200) AS last_run_error FROM store_settings WHERE id = 'main' LIMIT 1`),
        safeQuery(`SELECT id, run_type, still_pending, still_failed, requeued_stuck, summary, created_at FROM sahl_desktop_audits ORDER BY created_at DESC LIMIT 5`),
        safeQuery(`SELECT id, branch_id, kind, status, result_text, created_at FROM sahl_desktop_commands WHERE status = 'failed' ORDER BY created_at DESC LIMIT 10`),
        safeQuery(`SELECT COUNT(*)::int AS cnt FROM sahl_branch_items WHERE stock_qty < 0`),
        safeQuery(`SELECT rate_key, hits, window_start, blocked_until FROM security_rate_limits WHERE blocked_until > NOW() OR hits >= 5 ORDER BY hits DESC LIMIT 20`),
        safeQuery(`SELECT job_type, status, COUNT(*)::int AS cnt FROM background_jobs GROUP BY job_type, status`),
        safeQuery(`SELECT COUNT(*)::int AS cnt FROM data_breach_reports WHERE status = 'open'`)
      ]);
      const hbRow = Array.isArray(sahlHeartbeat) && sahlHeartbeat[0] ? sahlHeartbeat[0] : null;
      return res.status(200).json({
        ok: true,
        timestamp: new Date().toISOString(),
        dbLatencyMs,
        openAlerts,
        sahl: {
          orderCounts: sahlOrderCounts,
          problemOrders: sahlFailedOrders,
          unappliedEventsCount: Number(sahlUnappliedEvents?.[0]?.cnt || 0),
          latestEventAt: sahlLatestEvent?.[0]?.latest_event_at || null,
          agentHeartbeat: hbRow ? {
            agentId: hbRow.agent_id || null,
            branchId: hbRow.branch_id || null,
            sahlState: hbRow.sahl_state || null,
            lastSeenAt: hbRow.last_seen_at || null,
            lastRunStatus: hbRow.last_run_status || null,
            lastRunError: hbRow.last_run_error || null
          } : null,
          recentAudits: sahlAudits,
          failedCommands: sahlFailedCmds,
          negativeBranchStockCount: Number(negativeStock?.[0]?.cnt || 0)
        },
        security: {
          activeRateLimitAlerts: topRateLimits,
          openBreachReportsCount: Number(openBreaches?.[0]?.cnt || 0)
        },
        backgroundJobs: bgJobCounts
      });
    } catch (err: any) {
      console.error('[store] watchdog-status error:', err?.message || err);
      return res.status(500).json({
        ok: false,
        dbLatencyMs: Date.now() - dbStart,
        error: 'Internal Server Error'
      });
    }
  }
  if ((req.method === 'GET' || req.method === 'POST') && String(req.url || '').includes('cron=jobs')) {
    const cronSecret = process.env.CRON_SECRET?.trim() || '';
    const authHeader = String(req.headers?.authorization || '');
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!cronSecret || !safeTokenMatches(bearerToken, cronSecret)) return res.status(401).json({ error: 'Unauthorized' });
    const sql = deps?.sql || database();
    const settings = await (deps?.store?.getStoreSettings ? deps.store.getStoreSettings() : neonDb.getStoreSettings().catch(() => null));
    const jobStats = await processPendingBackgroundJobs(sql, settings, 30);
    await sql`DELETE FROM password_reset_tokens WHERE expires_at < NOW() - INTERVAL '7 days';`.catch(() => {});
    await sql`DELETE FROM security_rate_limits WHERE window_start < NOW() - INTERVAL '7 days' AND (blocked_until IS NULL OR blocked_until < NOW());`.catch(() => {});
    await sql`DELETE FROM pending_checkouts WHERE status IN ('pending', 'failed', 'expired') AND created_at < NOW() - INTERVAL '7 days';`.catch(() => {});
    return res.status(200).json({ ok: true, timestamp: new Date().toISOString(), jobs: jobStats });
  }
  const parsedPostBody = req.method === 'POST'
    ? (typeof req.body === 'string' ? (() => { try { return JSON.parse(req.body); } catch { return null; } })() : req.body)
    : null;
  const printTokenHeader = String(req.headers?.['x-print-token'] || '').trim();
  const isPrintAgentPost = Boolean(
    req.method === 'POST' &&
    printTokenHeader.length >= 16 &&
    parsedPostBody &&
    (parsedPostBody.method === 'getPendingPrintOrders' || parsedPostBody.method === 'markOrderPrinted')
  );
  const sahlAgentHeader = String(req.headers?.['x-sahl-agent-token'] || '').trim();
  const isSahlAgentPost = Boolean(
    req.method === 'POST' &&
    sahlAgentHeader.length >= 16 &&
    parsedPostBody &&
    ['sahlAgentPoll', 'sahlAgentAck', 'sahlAgentPushEvents', 'sahlAgentReconcile', 'sahlAgentCommandAck'].includes(parsedPostBody.method)
  );
  const isTrustedAgentPost = isPrintAgentPost || isSahlAgentPost;
  for (const [hk, hv] of Object.entries(BOT_SHIELD_HEADERS)) {
    res.setHeader(hk, hv);
  }
  const incomingUa = String(req.headers?.['user-agent'] || '').trim();
  const secFetchMode = String(req.headers?.['sec-fetch-mode'] || '').toLowerCase();
  if (!isTrustedAgentPost && ((incomingUa && classifyIncomingBot(incomingUa).blocked) || secFetchMode === 'navigate')) {
    const blockReason = secFetchMode === 'navigate' ? 'direct_api_navigation_blocked' : 'bot_user_agent';
    const ip = extractClientIp(req);
    if (shouldRecordTransientSecurityAlert(`bot:${blockReason}:${ip}`, 900_000)) {
      const secSql = deps?.sql || (typeof database === 'function' ? database() : null);
      if (secSql) {
        await recordOperationalAlert(secSql, {
          severity: secFetchMode === 'navigate' ? 'warn' : 'info',
          source: 'security.botBlocked',
          message: `تم حظر وصول مشبوه (${blockReason}) إلى ${String(req.url || '/api/store').slice(0, 120)}`,
          metadata: {
            ip,
            reason: blockReason,
            path: String(req.url || '/api/store').slice(0, 140),
            method: String(req.method || 'GET'),
            userAgent: incomingUa.slice(0, 200)
          },
          dedupeKey: `bot:${blockReason}:${ip}`,
          dedupeWindowSeconds: 900,
          notifyAdmin: false,
          dispatchWorkflow: false
        }).catch(() => {});
      }
    }
    const challenge = buildBotChallengeJson(blockReason, 403);
    return res.status(challenge.status).json(challenge.body);
  }
  if(!sameOrigin(req) && !isTrustedAgentPost) {
    const ip = extractClientIp(req);
    if (shouldRecordTransientSecurityAlert(`csrf:${ip}`, 900_000)) {
      const secSql = deps?.sql || (typeof database === 'function' ? database() : null);
      if (secSql) {
        await recordOperationalAlert(secSql, {
          severity: 'warn',
          source: 'security.csrfBlocked',
          message: `تم حظر طلب من مصدر خارجي غير مطابق (Same-Origin) على ${String(req.url || '/api/store').slice(0, 120)}`,
          metadata: {
            ip,
            origin: String(req.headers?.origin || req.headers?.referer || '').slice(0, 180),
            path: String(req.url || '/api/store').slice(0, 140),
            method: String(req.method || 'POST'),
            userAgent: incomingUa.slice(0, 200)
          },
          dedupeKey: `csrf:${ip}`,
          dedupeWindowSeconds: 900,
          notifyAdmin: true,
          dispatchWorkflow: false
        }).catch(() => {});
      }
    }
    return res.status(403).json({error:'الطلب يجب أن يأتي من المتجر نفسه.'});
  }
  if(req.method==='GET') {
    const parsed=parsePublicGetRequest(req.url);
    if(!parsed) return res.status(405).json({error:'Method Not Allowed'});
    try {
      // Public GET endpoints never inspect session cookies or return privileged fields.
      const result=await execute(req,res,parsed,{...(deps||{}),user:null});
      const elapsed = Date.now() - startedAt;
      res.setHeader('X-Response-Time', `${elapsed}ms`);
      if (elapsed > 2000) console.warn(JSON.stringify({ ts: new Date().toISOString(), level: 'warn', event: 'slow_get', method: parsed.method, elapsedMs: elapsed }));
      if (elapsed > 8000) {
        const perfSql = deps?.sql || (typeof database === 'function' ? database() : null);
        if (perfSql) {
          await recordOperationalAlert(perfSql, {
            severity: elapsed > 15000 ? 'error' : 'warn',
            source: 'perf.slowApi',
            message: `بطء شديد في استجابة GET (${parsed.method}): ${(elapsed / 1000).toFixed(1)} ثانية`,
            metadata: { method: parsed.method, httpMethod: 'GET', elapsedMs: elapsed, path: String(req.url || '/api/store').slice(0, 140) },
            dedupeKey: `slow-api:GET:${parsed.method}`,
            dedupeWindowSeconds: 900,
            notifyAdmin: elapsed > 15000
          }).catch(() => {});
        }
      }
      const cacheable=parsed.method==='getProducts'
        ? Boolean(result&&typeof result.total==='number'&&result.total>0)
        : parsed.method==='getProductById'
          ? Boolean(result&&typeof result==='object'&&result.id)
          : Boolean(result&&typeof result==='object');
      if(cacheable) {
        const cacheHeader = parsed.method === 'getStoreSettings'
          ? 'public, max-age=10, s-maxage=30, stale-while-revalidate=60'
          : PUBLIC_CACHE_HEADER;
        res.setHeader('Cache-Control', cacheHeader);
      }
      return res.status(200).json({result:result??null});
    } catch(error:any) {
      res.setHeader('Cache-Control','no-store');
      if (error.status === 429 && error.retryAfterSeconds) res.setHeader('Retry-After', String(error.retryAfterSeconds));
      console.error('[store]',error.status||500,error.code||error.message?.slice(0,100));
      if (!error.status || error.status >= 500) {
        const errSql = deps?.sql || (typeof database === 'function' ? database() : null);
        if (errSql) {
          await recordOperationalAlert(errSql, {
            severity: 'critical',
            source: 'api.unhandledError',
            message: `خطأ خادم غير متوقع في GET (${parsed.method}): ${String(error?.message || error).slice(0, 300)}`,
            metadata: { method: parsed.method, httpMethod: 'GET', code: error?.code || '', status: error?.status || 500 },
            dedupeKey: `api-500:GET:${parsed.method}`,
            dedupeWindowSeconds: 600,
            notifyAdmin: true
          }).catch(() => {});
        }
      }
      return res.status(error.status||500).json({error:error.status?error.message:'تعذر تنفيذ الطلب في الخادم. حاول مرة أخرى.',code:error.status?error.code:undefined});
    }
  }
  if(req.method!=='POST') return res.status(405).json({error:'Method Not Allowed'});
  let postMethod = 'unknown';
  try {
    const body=typeof req.body==='string'?JSON.parse(req.body):req.body;
    postMethod = String(body?.method || 'unknown').slice(0, 80);
    if(JSON.stringify(body).length>3_000_000) return res.status(413).json({error:'حجم الطلب أكبر من المسموح.'});
    const out = (await execute(req,res,body,deps))??null;
    const elapsed = Date.now() - startedAt;
    res.setHeader('X-Response-Time', `${elapsed}ms`);
    if (elapsed > 2000) console.warn(JSON.stringify({ ts: new Date().toISOString(), level: 'warn', event: 'slow_post', method: body?.method, elapsedMs: elapsed }));
    // reportClientIncident awaits outbound admin WhatsApp notification, so its elapsed time reflects third-party CRM latency rather than store API slowness.
    if (elapsed > 8000 && postMethod !== 'reportClientIncident') {
      const perfSql = deps?.sql || (typeof database === 'function' ? database() : null);
      if (perfSql) {
        await recordOperationalAlert(perfSql, {
          severity: elapsed > 15000 ? 'error' : 'warn',
          source: 'perf.slowApi',
          message: `بطء شديد في استجابة POST (${postMethod}): ${(elapsed / 1000).toFixed(1)} ثانية`,
          metadata: { method: postMethod, httpMethod: 'POST', elapsedMs: elapsed, path: String(req.url || '/api/store').slice(0, 140) },
          dedupeKey: `slow-api:POST:${postMethod}`,
          dedupeWindowSeconds: 900,
          notifyAdmin: elapsed > 15000
        }).catch(() => {});
      }
    }
    return res.status(200).json({result: out});
  } catch(error:any) {
    if (error.status === 429 && error.retryAfterSeconds) res.setHeader('Retry-After', String(error.retryAfterSeconds));
    console.error('[store]',error.status||500,error.code||error.message?.slice(0,100));
    if (!error.status || error.status >= 500) {
      const errSql = deps?.sql || (typeof database === 'function' ? database() : null);
      if (errSql) {
        await recordOperationalAlert(errSql, {
          severity: 'critical',
          source: 'api.unhandledError',
          message: `خطأ خادم غير متوقع في POST (${postMethod}): ${String(error?.message || error).slice(0, 300)}`,
          metadata: { method: postMethod, httpMethod: 'POST', code: error?.code || '', status: error?.status || 500 },
          dedupeKey: `api-500:POST:${postMethod}`,
          dedupeWindowSeconds: 600,
          notifyAdmin: true
        }).catch(() => {});
      }
    }
    return res.status(error.status||500).json({error:error.status?error.message:'تعذر تنفيذ الطلب في الخادم. حاول مرة أخرى.',code:error.status?error.code:undefined});
  }
}
