import { egyptianGovernorates, findAddressGovernorate } from '../src/data/governorates.js';
import { normalizePhone } from '../src/utils/deliveryAddress.js';

export interface ServerOrderCalculation {
  subtotal: number;
  discount: number;
  shippingFee: number;
  total: number;
  couponCode?: string;
}

/**
 * Validates uploaded data-URLs or external HTTPS URLs for payment receipts / review images.
 * Rejects SVG/HTML data URLs to prevent stored XSS and enforces explicit size ceilings.
 */
export function sanitizeUploadedImage(raw: unknown, maxBytes = 1_500_000): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  if (trimmed.startsWith('data:')) {
    const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(trimmed);
    if (!match) return undefined;
    const base64Length = match[2].replace(/\s+/g, '').length;
    const approxBytes = Math.floor((base64Length * 3) / 4);
    if (approxBytes <= 0 || approxBytes > maxBytes) return undefined;
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' && trimmed.length <= 1000) return parsed.toString();
  } catch {}
  return undefined;
}

const GOV_ALIAS_TO_ID: Record<string, string> = {
  asyut: 'assiut',
  assuit: 'assiut',
  اسيوط: 'assiut',
  alex: 'alexandria',
  اسكندريه: 'alexandria',
  اسكندرية: 'alexandria',
  aliskandariya: 'alexandria',
  cairo: 'cairo',
  قاهره: 'cairo',
  مصر: 'cairo',
  giza: 'giza',
  جيزه: 'giza',
  sharkia: 'sharqia',
  sharqeya: 'sharqia',
  شرقيه: 'sharqia',
  dakahliya: 'daqahlia',
  dakahlia: 'daqahlia',
  دقهليه: 'daqahlia',
  mansoura: 'daqahlia',
  منصوره: 'daqahlia',
  gharbeya: 'gharbia',
  غربيه: 'gharbia',
  tanta: 'gharbia',
  طنطا: 'gharbia',
  menofia: 'monufia',
  menoufia: 'monufia',
  منوفيه: 'monufia',
  kalubia: 'qalyubia',
  qalyoubia: 'qalyubia',
  قليوبيه: 'qalyubia',
  behera: 'beheira',
  بحيره: 'beheira',
  kafr: 'kafr_el_sheikh',
  كفرالشيخ: 'kafr_el_sheikh',
  damyetta: 'damietta',
  دمياط: 'damietta',
  portsaid: 'port_said',
  بورسعيد: 'port_said',
  ismailiya: 'ismailia',
  اسماعيليه: 'ismailia',
  سويس: 'suez',
  faiyum: 'fayoum',
  فيوم: 'fayoum',
  banisuef: 'beni_suef',
  banisweif: 'beni_suef',
  بنيسويف: 'beni_suef',
  menia: 'minya',
  menya: 'minya',
  منيا: 'minya',
  souhag: 'sohag',
  سوهاج: 'sohag',
  quena: 'qena',
  قنا: 'qena',
  اقصر: 'luxor',
  اسوان: 'aswan',
  redsea: 'red_sea',
  hurghada: 'red_sea',
  غردقه: 'red_sea',
  بحراحمر: 'red_sea',
  matruh: 'matrouh',
  مطروح: 'matrouh',
  wadi: 'new_valley',
  الواديالجديد: 'new_valley',
  sinai: 'south_sinai',
  sharm: 'south_sinai',
  شرمالشيخ: 'south_sinai',
};

export function normalizeGeoText(raw: unknown): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/^ال(?=\S{2,})/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchEgyptianGovernorate(govInput: string, cityInput = '') {
  const rawGov = String(govInput || '').trim();
  const rawCity = String(cityInput || '').trim();
  if (!rawGov && !rawCity) return null;

  const normGov = normalizeGeoText(rawGov);
  const compactGov = normGov.replace(/[^a-z0-9\u0600-\u06ff]/g, '');

  const exact = egyptianGovernorates.find(g => {
    const gAr = normalizeGeoText(g.name_ar);
    const gEn = g.name_en.toLowerCase();
    return g.id === rawGov.toLowerCase() || gAr === normGov || gEn === normGov;
  });
  if (exact) return exact;

  const aliasId = GOV_ALIAS_TO_ID[normGov] || GOV_ALIAS_TO_ID[compactGov];
  if (aliasId) {
    const hit = egyptianGovernorates.find(g => g.id === aliasId);
    if (hit) return hit;
  }

  const partial = egyptianGovernorates.find(g => {
    const gAr = normalizeGeoText(g.name_ar);
    const gEn = g.name_en.toLowerCase();
    return (normGov.length >= 3 && (gAr.includes(normGov) || normGov.includes(gAr)))
      || (normGov.length >= 4 && (gEn.includes(normGov) || normGov.includes(gEn)));
  });
  if (partial) return partial;

  const byHelper = findAddressGovernorate(rawGov, rawCity);
  if (byHelper) return byHelper;

  if (rawCity) {
    const normCity = normalizeGeoText(rawCity);
    const byCity = egyptianGovernorates.find(g =>
      (g.cities || []).some(c => {
        const cAr = normalizeGeoText(c.name_ar);
        const cEn = String(c.name_en || '').toLowerCase();
        return cAr === normCity || (normCity.length >= 3 && (cAr.includes(normCity) || cEn === normCity));
      })
    );
    if (byCity) return byCity;
  }
  return null;
}

/**
 * Computes expected shipping fee server-side from settings + Egypt governorate table.
 */
export function calculateServerShippingFee(params: {
  subtotal: number;
  governorate?: string;
  city?: string;
  settings?: any;
}): number {
  const s = params.settings && typeof params.settings === 'object' ? params.settings : {};
  const freeShippingEnabled = s.free_shipping_enabled !== false;
  const threshold = Number.isFinite(Number(s.free_shipping_threshold))
    ? Number(s.free_shipping_threshold)
    : 2500;
  if (freeShippingEnabled && threshold > 0 && params.subtotal >= threshold) return 0;

  const baseDefault = Number.isFinite(Number(s.shipping_fee_default))
    ? Number(s.shipping_fee_default)
    : 35;

  const govInput = String(params.governorate || '').trim();
  const cityInput = String(params.city || '').trim();
  if (!govInput && !cityInput) {
    return Math.max(0, baseDefault);
  }

  const matchedGov = matchEgyptianGovernorate(govInput, cityInput);

  const rates = Array.isArray(s.custom_shipping_rates) ? s.custom_shipping_rates : [];
  if (rates.length > 0 && matchedGov) {
    if (cityInput) {
      const normCity = normalizeGeoText(cityInput);
      const cityRate = rates.find(
        (r: any) => r.governorate_id === matchedGov.id && normalizeGeoText(r.city_name) === normCity && r.is_active !== false
      );
      if (cityRate && Number.isFinite(Number(cityRate.shipping_fee))) {
        return Math.max(0, Number(cityRate.shipping_fee));
      }
    }
    const govRate = rates.find(
      (r: any) => r.governorate_id === matchedGov.id && (!r.city_name || r.city_name === '*') && r.is_active !== false
    );
    if (govRate && Number.isFinite(Number(govRate.shipping_fee))) {
      return Math.max(0, Number(govRate.shipping_fee));
    }
  }

  const tariff = matchedGov?.shipping_fee ?? baseDefault;
  return Math.max(0, Number(tariff));
}

/**
 * Validates and calculates coupon discount server-side so client payloads cannot spoof discount amounts.
 */
export function validateAndComputeCouponDiscount(params: {
  subtotal: number;
  couponCode?: string;
  clientDiscount?: number;
  settings?: any;
  userId?: string;
  userEmail?: string;
  phone?: string;
}): { discount: number; couponCode?: string; error?: string } {
  const rawCode = String(params.couponCode || '').trim().toUpperCase();
  const clientDiscount = Number(params.clientDiscount || 0);

  if (!rawCode) {
    if (clientDiscount > 0.01) {
      return { discount: 0, error: 'لا يمكن تطبيق خصم بدون كود خصم صالح ومعتمد.' };
    }
    return { discount: 0 };
  }

  const coupons = Array.isArray(params.settings?.coupons) ? params.settings.coupons : [];
  const coupon = coupons.find((c: any) => String(c?.code || '').trim().toUpperCase() === rawCode && c?.is_active !== false);
  if (!coupon) {
    return { discount: 0, error: 'كود الخصم غير صحيح أو منتهي الصلاحية.' };
  }

  if (coupon.expires_at) {
    const expMs = Date.parse(coupon.expires_at);
    if (Number.isFinite(expMs) && Date.now() > expMs) {
      return { discount: 0, error: 'انتهت صلاحية كود الخصم.' };
    }
  }

  if (coupon.min_order_amount && params.subtotal < Number(coupon.min_order_amount)) {
    return { discount: 0, error: `الحد الأدنى لاستخدام الكود هو ${coupon.min_order_amount} ج.م.` };
  }

  const cleanPhone = normalizePhone(String(params.phone || ''));
  const usedBy: string[] = Array.isArray(coupon.used_by) ? coupon.used_by : [];
  const alreadyUsed = usedBy.some(entry => {
    const val = String(entry || '').trim();
    if (!val) return false;
    return Boolean(
      (params.userId && val === params.userId) ||
        (params.userEmail && val.toLowerCase() === params.userEmail.toLowerCase()) ||
        (cleanPhone && val === cleanPhone)
    );
  });
  if (alreadyUsed) {
    return { discount: 0, error: 'لقد استخدمت كود الخصم هذا مسبقاً.' };
  }

  let disc = 0;
  if (coupon.discount_type === 'percentage') {
    disc = (params.subtotal * Number(coupon.discount_value || 0)) / 100;
    if (coupon.max_discount_amount && Number(coupon.max_discount_amount) > 0) {
      disc = Math.min(disc, Number(coupon.max_discount_amount));
    }
  } else {
    disc = Math.min(params.subtotal, Number(coupon.discount_value || 0));
  }
  const rounded = Math.max(0, Math.min(params.subtotal, Math.round(disc)));
  return { discount: rounded, couponCode: coupon.code };
}

export function resolveDepositSettings(settings?: any): {
  mode: 'fixed' | 'percentage' | 'shipping_fee';
  fixedAmount: number;
  percentage: number;
  minAmount: number;
  allowCod: boolean;
} {
  const raw =
    settings?.deposit_settings && typeof settings.deposit_settings === 'object'
      ? settings.deposit_settings
      : {};
  const mode = raw.mode === 'percentage' || raw.mode === 'shipping_fee' ? raw.mode : 'fixed';
  const fixedRaw = Number(raw.fixed_amount);
  const fixedAmount = Number.isFinite(fixedRaw) && fixedRaw > 0 ? Math.min(50000, Math.round(fixedRaw)) : 50;
  const pctRaw = Number(raw.percentage);
  const percentage = Number.isFinite(pctRaw) && pctRaw > 0 ? Math.min(100, pctRaw) : 10;
  const minRaw = Number(raw.min_amount);
  const minAmount = Number.isFinite(minRaw) && minRaw >= 0 ? Math.min(50000, Math.round(minRaw)) : 50;
  return {
    mode,
    fixedAmount,
    percentage,
    minAmount,
    allowCod: raw.allow_cod === true
  };
}

export function calculateServerDepositAmount(params: {
  total: number;
  shippingFee: number;
  governorate?: string;
  city?: string;
  settings?: any;
}): number {
  const total = Math.max(0, Math.round(Number(params.total || 0)));
  if (total <= 0) return 0;

  const cfg = resolveDepositSettings(params.settings);
  let computed = cfg.fixedAmount;

  if (cfg.mode === 'percentage') {
    const pctAmt = Math.round((total * cfg.percentage) / 100);
    computed = cfg.minAmount > 0 ? Math.max(cfg.minAmount, pctAmt) : Math.max(1, pctAmt);
  } else if (cfg.mode === 'shipping_fee') {
    const fee = Number(params.shippingFee || 0);
    const tariff = fee > 0
      ? Math.round(fee)
      : calculateServerShippingFee({
          subtotal: 0,
          governorate: params.governorate,
          city: params.city,
          settings: params.settings
        });
    computed = tariff > 0 ? tariff : Math.max(1, cfg.minAmount);
  } else {
    computed = Math.max(1, cfg.fixedAmount);
  }

  return Math.min(total, Math.max(1, Math.round(computed)));
}
