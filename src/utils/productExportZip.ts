import { strToU8, zipSync, type Zippable } from 'fflate';
import type { Product, ScrapedProduct } from '../types';
import { publicSpecs } from './amazonEnricher';
import { getCategoryLabel } from './categories';
import { getOptimizedImageUrl, normalizeProductImages } from './imageUrl';

export interface ExternalImagePayload {
  base64: string;
  contentType?: string;
}

export interface ProductExportImageManifestItem {
  filename: string;
  source: string;
  mimeType: string;
  bytes: number;
  convertedFrom?: string;
}

export interface FailedExportImage {
  url: string;
  reason: string;
}

export interface ProductExportSelection {
  includeDescriptionAr?: boolean;
  includeDescriptionEn?: boolean;
  includeFeatures?: boolean;
  includeSpecs?: boolean;
  includeVariants?: boolean;
  includeBanners?: boolean;
  includeWarningsAndSource?: boolean;
  includePricingAndStock?: boolean;
}

export interface ProductZipBuildOptions {
  storeOrigin?: string;
  fetchImpl?: typeof fetch;
  fetchExternalImage?: (productId: string, imageUrl: string) => Promise<ExternalImagePayload | null>;
  convertWebpToJpeg?: boolean;
  detailsFormat?: 'xlsx' | 'txt';
  selection?: ProductExportSelection;
}

export interface ProductZipBuildResult {
  zipBytes: Uint8Array<ArrayBuffer>;
  zipFileName: string;
  detailsFileName: string;
  detailsTxt: string;
  imageCount: number;
  bannerCount: number;
  manifest: ProductExportImageManifestItem[];
  failedImages: FailedExportImage[];
}

export interface ProductZipDownloadResult {
  zipFileName: string;
  imageCount: number;
  bannerCount: number;
  failedImages: FailedExportImage[];
}

const WINDOWS_RESERVED_NAME_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
const MAX_LOCAL_IMAGE_BYTES = 10 * 1024 * 1024;

const CONDITION_LABELS: Record<string, { ar: string; en: string; amazonHint: string }> = {
  brand_new: {
    ar: 'جديد متبرشم',
    en: 'New (Brand New Sealed)',
    amazonHint: 'New'
  },
  mint: {
    ar: 'كسر زيرو ممتاز',
    en: 'Used - Like New (Mint)',
    amazonHint: 'Used - Like New (تحذير: تأكد من سماح أمازون لبيع المستعمل في هذه الفئة)'
  },
  used_good: {
    ar: 'استعمال خفيف / جيد',
    en: 'Used - Good',
    amazonHint: 'Used - Good (تحذير: تأكد من سماح أمازون لبيع المستعمل في هذه الفئة)'
  },
  unknown: {
    ar: 'غير محددة',
    en: 'Unspecified',
    amazonHint: 'Unspecified (يجب تحديد الحالة الفعلية قبل الإضافة على أمازون)'
  }
};

export function sanitizeExportFilename(raw: string | undefined | null, fallback = 'product'): string {
  const cleaned = String(raw || '')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');

  if (!cleaned) return fallback;
  const trimmed = cleaned.slice(0, 72).trim().replace(/[.\s]+$/g, '');
  if (!trimmed || WINDOWS_RESERVED_NAME_RE.test(trimmed)) {
    return `${fallback}_${trimmed || 'item'}`;
  }
  return trimmed;
}

export function buildProductZipFileName(product: Pick<Product, 'id' | 'sku' | 'name_ar' | 'name_en'>): string {
  const code = sanitizeExportFilename(product.sku || product.id, 'item');
  const title = sanitizeExportFilename(product.name_ar || product.name_en || product.id, 'product');
  const combined = title.toLowerCase().includes(code.toLowerCase())
    ? title
    : `${code} - ${title}`;
  return `${combined.slice(0, 96).trim().replace(/[.\s]+$/g, '') || 'product'}.zip`;
}

export function collectProductExportImageUrls(product: Pick<Product, 'images' | 'recorded_images' | 'feature_banners'>): {
  galleryUrls: string[];
  bannerUrls: string[];
} {
  const seen = new Set<string>();
  const galleryUrls: string[] = [];

  for (const url of [
    ...normalizeProductImages(product.images),
    ...normalizeProductImages(product.recorded_images)
  ]) {
    if (!seen.has(url)) {
      seen.add(url);
      galleryUrls.push(url);
    }
  }

  const bannerUrls: string[] = [];
  if (Array.isArray(product.feature_banners)) {
    for (const banner of product.feature_banners) {
      const normalized = normalizeProductImages([banner?.image_url])[0];
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        bannerUrls.push(normalized);
      }
    }
  }

  return { galleryUrls, bannerUrls };
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const binary = atob(clean);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  throw new Error('Base64 decoding is unavailable in this environment.');
}

function detectImageMimeFromBytes(bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return 'image/gif';
  }
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70 &&
    bytes[8] === 0x61 &&
    bytes[9] === 0x76 &&
    bytes[10] === 0x69 &&
    (bytes[11] === 0x66 || bytes[11] === 0x73)
  ) {
    return 'image/avif';
  }
  return '';
}

function normalizeMimeType(rawMime: string | undefined | null, bytes: Uint8Array, sourceUrl: string): string {
  const magicMime = detectImageMimeFromBytes(bytes);
  if (magicMime) return magicMime;

  const clean = String(rawMime || '').split(';')[0].trim().toLowerCase();
  if (clean === 'image/jpg') return 'image/jpeg';
  if (/^image\/(jpeg|png|webp|gif|avif)$/.test(clean)) return clean;

  if (/\.jpe?g(?:$|[?#])/i.test(sourceUrl)) return 'image/jpeg';
  if (/\.png(?:$|[?#])/i.test(sourceUrl)) return 'image/png';
  if (/\.webp(?:$|[?#])/i.test(sourceUrl)) return 'image/webp';
  if (/\.gif(?:$|[?#])/i.test(sourceUrl)) return 'image/gif';
  if (/\.avif(?:$|[?#])/i.test(sourceUrl)) return 'image/avif';
  return '';
}

function extForMime(mimeType: string): string {
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  if (mimeType === 'image/gif') return 'gif';
  if (mimeType === 'image/avif') return 'avif';
  return 'jpg';
}

async function convertRasterBytesToJpeg(bytes: Uint8Array, mimeType: string): Promise<Uint8Array | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  const blob = new Blob([bytes.slice()], { type: mimeType });
  let width = 0;
  let height = 0;
  let drawSource: CanvasImageSource | null = null;
  let cleanup: (() => void) | null = null;

  try {
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(blob);
      width = bitmap.width;
      height = bitmap.height;
      drawSource = bitmap;
      cleanup = () => bitmap.close();
    } else if (typeof Image !== 'undefined' && typeof URL !== 'undefined') {
      const objectUrl = URL.createObjectURL(blob);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = objectUrl;
      });
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
      drawSource = img;
      cleanup = () => URL.revokeObjectURL(objectUrl);
    }

    if (!drawSource || width <= 0 || height <= 0) return null;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Fill pure white background (Amazon Seller Central prefers white backgrounds on JPEG product photos)
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(drawSource, 0, 0, width, height);

    const jpegBlob = await new Promise<Blob | null>((resolve) => {
      if (typeof canvas.toBlob === 'function') {
        try {
          canvas.toBlob((out) => resolve(out), 'image/jpeg', 0.95);
          return;
        } catch {}
      }
      try {
        const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
        const match = /^data:image\/jpeg;base64,(.+)$/i.exec(dataUrl);
        if (!match) {
          resolve(null);
          return;
        }
        resolve(new Blob([decodeBase64ToBytes(match[1]).slice()], { type: 'image/jpeg' }));
      } catch {
        resolve(null);
      }
    });

    if (!jpegBlob || jpegBlob.size === 0) return null;
    return new Uint8Array(await jpegBlob.arrayBuffer());
  } catch {
    return null;
  } finally {
    cleanup?.();
  }
}

async function fetchImageBytes(
  productId: string,
  url: string,
  options: ProductZipBuildOptions
): Promise<{ bytes: Uint8Array; mimeType: string } | { error: string }> {
  if (url.startsWith('data:')) {
    const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(url);
    if (!match) {
      return { error: 'صيغة رابط البيانات للصورة غير مدعومة.' };
    }
    const bytes = decodeBase64ToBytes(match[2]);
    const mimeType = normalizeMimeType(match[1], bytes, url);
    if (!mimeType || bytes.length === 0) {
      return { error: 'بيانات الصورة فارغة أو غير صالحة.' };
    }
    return { bytes, mimeType };
  }

  const fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  const storeOrigin = options.storeOrigin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  const isRelative = url.startsWith('/') && !url.startsWith('//');
  let isSameOrigin = isRelative;

  if (!isRelative && /^https?:\/\//i.test(url)) {
    try {
      const parsed = new URL(url);
      isSameOrigin = Boolean(storeOrigin && parsed.origin === storeOrigin);
    } catch {
      return { error: 'رابط الصورة غير صالح.' };
    }
  }

  if (isSameOrigin && fetchImpl) {
    const candidateUrls = [url];
    if (url.startsWith('/product-images/')) {
      const optUrl = getOptimizedImageUrl(url, 'detail');
      if (optUrl && optUrl !== url) candidateUrls.push(optUrl);
    }

    for (const candidate of candidateUrls) {
      try {
        const res = await fetchImpl(candidate, { credentials: 'same-origin' });
        if (!res.ok) continue;
        const headerType = res.headers?.get('content-type') || '';
        const ab = await res.arrayBuffer();
        if (ab.byteLength === 0 || ab.byteLength > MAX_LOCAL_IMAGE_BYTES) continue;
        const bytes = new Uint8Array(ab);
        const mimeType = normalizeMimeType(headerType, bytes, candidate);
        if (mimeType) {
          return { bytes, mimeType };
        }
      } catch {
        // Try next candidate
      }
    }
    return { error: 'تعذر تحميل ملف الصورة من الخادم.' };
  }

  // External HTTP(S) URL: route through authenticated admin server endpoint first to avoid CSP/CORS failures
  if (options.fetchExternalImage) {
    try {
      const proxied = await options.fetchExternalImage(productId, url);
      if (proxied?.base64) {
        const bytes = decodeBase64ToBytes(proxied.base64);
        const mimeType = normalizeMimeType(proxied.contentType, bytes, url);
        if (mimeType && bytes.length > 0) {
          return { bytes, mimeType };
        }
      }
    } catch {
      // Fallback below if direct fetch allowed
    }
  }

  if (fetchImpl) {
    try {
      const res = await fetchImpl(url);
      if (res.ok) {
        const headerType = res.headers?.get('content-type') || '';
        const ab = await res.arrayBuffer();
        if (ab.byteLength > 0 && ab.byteLength <= MAX_LOCAL_IMAGE_BYTES) {
          const bytes = new Uint8Array(ab);
          const mimeType = normalizeMimeType(headerType, bytes, url);
          if (mimeType) {
            return { bytes, mimeType };
          }
        }
      }
    } catch {
      // CSP/CORS blocked external fetch
    }
  }

  return { error: 'تعذر تحميل الصورة الخارجية بسبب قيود CORS أو تعذر الوصول للرابط.' };
}

function buildAmazonReadinessWarnings(product: Product, galleryCount: number, failedCount: number): string[] {
  const warnings: string[] = [];
  if (product.catalog_status === 'estimated') {
    warnings.push('⚠️ حالة البيانات "تقديرية (estimated)" — راجع الاسم والمواصفات والتوافق بدقة قبل النشر على أمازون لتجنب مخالفات تطابق المنتج.');
  }
  if (product.image_is_illustrative) {
    warnings.push('⚠️ الصورة محددة كـ "صورة توضيحية" — أمازون يشترط صورًا مطابقة تمامًا للمنتج الفعلي وبدون نصوص أو علامات مائية.');
  }
  if (galleryCount === 0) {
    warnings.push('⚠️ لا توجد صور حقيقية محمّلة لهذا المنتج — يجب إضافة صور بخلفية بيضاء نقية قبل النشر على أمازون.');
  }
  if (failedCount > 0) {
    warnings.push(`⚠️ تعذر تحميل ${failedCount} صورة خارجية داخل الأرشيف؛ راجع قسم الروابط بالأسفل.`);
  }
  if (!product.brand || product.brand === 'غير محدد') {
    warnings.push('⚠️ الماركة غير محددة — تأكد من تسجيل البراند الصحيح أو Generic حسب قواعد أمازون لتجنب مشاكل حقوق العلامات التجارية (IP Complaints).');
  }
  if (!product.condition || product.condition === 'unknown') {
    warnings.push('⚠️ حالة المنتج غير محددة — اختر الحالة الصحيحة (New / Used) في أمازون.');
  } else if (product.condition === 'mint' || product.condition === 'used_good') {
    warnings.push('⚠️ المنتج مستعمل / كسر زيرو — تأكد من أن الفئة في أمازون تسمح ببيع المستعمل وأن لديك الموافقة إن لزم.');
  }
  if (!(Number(product.price) > 0)) {
    warnings.push('⚠️ السعر غير محدد أو يساوي صفر.');
  }
  if (product.is_active === false) {
    warnings.push('ℹ️ هذا المنتج مخفي حاليًا عن عملاء المتجر (is_active = false).');
  }
  return warnings;
}

export function formatProductDetailsTxt(
  product: Product,
  options?: {
    storeOrigin?: string;
    manifest?: ProductExportImageManifestItem[];
    failedImages?: FailedExportImage[];
  }
): string {
  const lines: string[] = [];
  const push = (...items: string[]) => lines.push(...items);
  const section = (title: string) => {
    lines.push('');
    lines.push('======================================================================');
    lines.push(title);
    lines.push('======================================================================');
  };

  const origin = (options?.storeOrigin || 'https://www.joestore-eg.com').replace(/\/+$/, '');
  const catAr = getCategoryLabel(product.category, true);
  const catEn = getCategoryLabel(product.category, false);
  const conditionInfo = CONDITION_LABELS[product.condition || 'unknown'] || CONDITION_LABELS.unknown;
  const manifest = options?.manifest || [];
  const failedImages = options?.failedImages || [];

  const mergedSpecs: Record<string, string> = {};
  for (const [k, v] of Object.entries(publicSpecs(product.specs))) {
    if (!k.startsWith('description_') && v.trim()) mergedSpecs[k] = v.trim();
  }
  for (const [k, v] of Object.entries(publicSpecs(product.quick_specs))) {
    if (!k.startsWith('description_') && v.trim() && !mergedSpecs[k]) mergedSpecs[k] = v.trim();
  }

  push('JOE STORE — حزمة تصدير منتج فردي (جاهزة للمراجعة والنشر على أمازون)');
  push(`Exported At: ${new Date().toISOString()}`);
  push(`Store Product URL: ${origin}/product/${encodeURIComponent(product.id)}`);

  section('1. تنبيهات المراجعة وحماية حساب أمازون / AMAZON ACCOUNT HEALTH CHECK');
  const warnings = buildAmazonReadinessWarnings(product, manifest.filter(m => !m.filename.startsWith('banners/')).length, failedImages.length);
  if (warnings.length === 0) {
    push('✓ البيانات الأساسية والصور مكتملة، لكن يُرجى دائمًا مراجعة سياسات أمازون (العلامة التجارية / الفئة المقيدة / الباركود GTIN-EAN) قبل النشر.');
  } else {
    warnings.forEach(w => push(w));
  }

  section('2. المعرفات والتصنيف / IDENTIFIERS & CATEGORY');
  push(`Product ID: ${product.id}`);
  push(`SKU: ${product.sku || product.id.toUpperCase()}`);
  if (product.asin) push(`ASIN (Saved): ${product.asin}`);
  if (product.model_name) push(`Model Name / الموديل: ${product.model_name}`);
  push(`Brand / الماركة: ${product.brand || 'غير محدد'}`);
  push(`Category (AR): ${catAr}`);
  push(`Category (EN): ${catEn}`);
  push(`Category Key: ${product.category}`);
  if (product.catalog_status) push(`Catalog Verification Status: ${product.catalog_status}`);
  push(`Visibility in Store: ${product.is_active === false ? 'Hidden (مخفي)' : 'Active (ظاهر)'}`);
  if (product.is_featured) push(`Featured (Joe Store's Choice): Yes`);

  section('3. اسم المنتج / PRODUCT TITLE');
  push(`Arabic Title (الاسم بالعربي):`);
  push(product.name_ar || '');
  push('');
  push(`English Title (الاسم بالإنجليزي):`);
  push(product.name_en || '');

  section('4. السعر والمخزون والحالة والضمان / PRICING, STOCK, CONDITION & WARRANTY');
  push(`Selling Price / سعر البيع: ${Number(product.price || 0)} EGP`);
  if (product.original_price != null && Number(product.original_price) > 0) {
    push(`Original Price / السعر قبل الخصم: ${Number(product.original_price)} EGP`);
  }
  if (product.discount_percentage != null && Number(product.discount_percentage) > 0) {
    push(`Discount / نسبة الخصم: ${Number(product.discount_percentage)}%`);
  }
  if (product.cost_price != null && Number.isFinite(Number(product.cost_price))) {
    push(`Internal Cost Price / سعر التكلفة (داخلي للتسعير فقط): ${Number(product.cost_price)} EGP`);
  }
  push(`Stock Quantity / الكمية بالمخزن: ${Number(product.stock ?? 0)}`);
  push(`In Stock / التوافر: ${product.in_stock !== false && Number(product.stock ?? 0) > 0 ? 'Yes (متوفر)' : 'No (غير متوفر)'}`);
  push(`Condition (AR): ${conditionInfo.ar}`);
  push(`Condition (EN / Amazon Hint): ${conditionInfo.amazonHint}`);
  if (product.battery_health != null && Number(product.battery_health) > 0) {
    push(`Battery Health / نسبة البطارية: ${product.battery_health}%`);
  }
  push(`Warranty / الضمان: ${product.warranty_months > 0 ? `${product.warranty_months} شهر (Months)` : 'غير محدد (0)'}`);

  section('5. الخيارات والألوان والمساحة / VARIANTS & ATTRIBUTES');
  if (product.storage) push(`Storage / المساحة: ${product.storage}`);
  if (Array.isArray(product.available_storages) && product.available_storages.length > 0) {
    push(`Available Storages / السعات المتاحة: ${product.available_storages.join(', ')}`);
  }
  if (product.color_ar || product.color_en) {
    push(`Primary Color / اللون الرئيسي: ${[product.color_ar, product.color_en, product.color_hex].filter(Boolean).join(' | ')}`);
  }
  if (Array.isArray(product.available_colors) && product.available_colors.length > 0) {
    push('Available Colors / الألوان المتاحة:');
    product.available_colors.forEach((c, idx) => {
      push(`  ${idx + 1}. ${c.name_ar} (${c.name_en || c.name_ar}) [${c.hex}]`);
    });
  }
  if (Array.isArray(product.model_variants) && product.model_variants.length > 0) {
    push('Model Variants / الموديلات المتاحة:');
    product.model_variants.forEach((v, idx) => {
      const details = [v.name, v.price != null ? `${v.price} EGP` : '', v.id ? `ID: ${v.id}` : ''].filter(Boolean).join(' — ');
      push(`  ${idx + 1}. ${details}`);
    });
  }
  if (
    !product.storage &&
    !product.available_storages?.length &&
    !product.color_ar &&
    !product.color_en &&
    !product.available_colors?.length &&
    !product.model_variants?.length
  ) {
    push('لا توجد متغيرات ألوان أو مساحات مسجلة.');
  }

  section('6. أهم المميزات (نقاط العرض لأمازون) / KEY FEATURES (BULLET POINTS)');
  const bullets = Array.isArray(product.about_item)
    ? product.about_item.map(b => String(b || '').trim()).filter(Boolean)
    : [];
  if (bullets.length > 0) {
    bullets.forEach((item, idx) => push(`${idx + 1}. ${item}`));
  } else {
    push('لا توجد نقاط مميزات (about_item) مسجلة.');
  }

  section('7. الوصف الكامل / DESCRIPTIONS');
  push('--- الوصف بالعربي (Arabic Description) ---');
  push((product.description_ar || '').trim() || 'لا يوجد وصف عربي مسجل.');
  push('');
  push('--- الوصف بالإنجليزي (English Description) ---');
  push((product.description_en || '').trim() || 'No English description recorded.');

  section('8. المواصفات التقنية / TECHNICAL SPECIFICATIONS');
  const specEntries = Object.entries(mergedSpecs);
  if (specEntries.length > 0) {
    specEntries.forEach(([key, val]) => push(`- ${key}: ${val}`));
  } else {
    push('لا توجد مواصفات إضافية مسجلة.');
  }

  if (Array.isArray(product.feature_banners) && product.feature_banners.length > 0) {
    section('9. بانرات المميزات الإضافية / FEATURE BANNERS (A+ CONTENT)');
    product.feature_banners.forEach((banner, idx) => {
      push(`Banner ${idx + 1}: ${[banner.tag, banner.title, banner.subtitle].filter(Boolean).join(' — ')}`);
      if (banner.description) push(`  Description: ${banner.description}`);
      if (banner.image_url) push(`  Source Image: ${banner.image_url}`);
    });
  }

  section('10. الصور المرفقة والروابط والمصادر / IMAGES & SOURCES');
  if (manifest.length > 0) {
    push('Included Images inside ZIP:');
    manifest.forEach((item, idx) => {
      const convertedNote = item.convertedFrom
        ? ` [Converted ${item.convertedFrom.toUpperCase()} -> JPG for Amazon]`
        : '';
      push(`  ${idx + 1}. ${item.filename} (${item.mimeType}, ${(item.bytes / 1024).toFixed(1)} KB)${convertedNote}`);
      push(`     Source: ${item.source}`);
    });
  } else {
    push('No downloadable image files were bundled.');
  }

  if (failedImages.length > 0) {
    push('');
    push('Images that could not be downloaded into ZIP (check manually):');
    failedImages.forEach((item, idx) => {
      push(`  ${idx + 1}. ${item.url} — ${item.reason}`);
    });
  }

  if (Array.isArray(product.data_sources) && product.data_sources.length > 0) {
    push('');
    push('Catalog Data Sources:');
    product.data_sources.forEach((src, idx) => {
      push(`  ${idx + 1}. ${src.title ? `${src.title}: ` : ''}${src.url}`);
    });
  }

  if (product.social_links && (product.social_links.facebook || product.social_links.instagram || product.social_links.tiktok)) {
    push('');
    push('Social Links:');
    if (product.social_links.facebook) push(`  Facebook: ${product.social_links.facebook}`);
    if (product.social_links.instagram) push(`  Instagram: ${product.social_links.instagram}`);
    if (product.social_links.tiktok) push(`  TikTok: ${product.social_links.tiktok}`);
  }

  if (product.source_name || product.source_item_code || product.source_row != null || product.created_at) {
    push('');
    push('Internal Catalog Metadata:');
    if (product.source_item_code) push(`  Source Item Code: ${product.source_item_code}`);
    if (product.source_name) push(`  Source Raw Name: ${product.source_name}`);
    if (product.source_row != null) push(`  Source Excel Row: ${product.source_row}`);
    if (product.created_at) push(`  Created At: ${product.created_at}`);
  }

  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

function safeExcelTextCell(val: unknown): { type: StringConstructor; value: string } {
  const s = val == null ? '' : String(val);
  return { type: String, value: s };
}

function safeExcelHeaderCell(val: string) {
  return {
    type: String,
    value: val,
    fontWeight: 'bold' as const,
    backgroundColor: '#FEF3C7',
    color: '#0F172A'
  };
}

function safeExcelSectionCell(val: string) {
  return {
    type: String,
    value: val,
    fontWeight: 'bold' as const,
    backgroundColor: '#E2E8F0',
    color: '#0F172A'
  };
}

export async function buildProductDetailsXlsxBytes(
  product: Product,
  options?: {
    storeOrigin?: string;
    manifest?: ProductExportImageManifestItem[];
    failedImages?: FailedExportImage[];
    selection?: ProductExportSelection;
  }
): Promise<Uint8Array> {
  const mod: any = await import('write-excel-file/browser');
  const writeXlsxFile = mod.default || mod;

  const sel: Required<ProductExportSelection> = {
    includeDescriptionAr: options?.selection?.includeDescriptionAr !== false,
    includeDescriptionEn: options?.selection?.includeDescriptionEn !== false,
    includeFeatures: options?.selection?.includeFeatures !== false,
    includeSpecs: options?.selection?.includeSpecs !== false,
    includeVariants: options?.selection?.includeVariants !== false,
    includeBanners: options?.selection?.includeBanners !== false,
    includeWarningsAndSource: options?.selection?.includeWarningsAndSource !== false,
    includePricingAndStock: options?.selection?.includePricingAndStock !== false
  };

  const origin = (options?.storeOrigin || 'https://www.joestore-eg.com').replace(/\/+$/, '');
  const catAr = getCategoryLabel(product.category, true);
  const catEn = getCategoryLabel(product.category, false);
  const conditionInfo = CONDITION_LABELS[product.condition || 'unknown'] || CONDITION_LABELS.unknown;
  const manifest = options?.manifest || [];
  const failedImages = options?.failedImages || [];

  const detailsRows: any[][] = [
    [safeExcelHeaderCell('الحقل / Field'), safeExcelHeaderCell('القيمة / Value')],
    [safeExcelSectionCell('المعرفات والاسم / Identifiers & Title'), safeExcelSectionCell('')],
    [safeExcelTextCell('تاريخ التصدير (Exported At)'), safeExcelTextCell(new Date().toISOString())],
    [safeExcelTextCell('معرّف المنتج (Product ID)'), safeExcelTextCell(product.id)],
    [safeExcelTextCell('SKU / الكود'), safeExcelTextCell(product.sku || product.id.toUpperCase())],
  ];
  if (product.asin) detailsRows.push([safeExcelTextCell('ASIN'), safeExcelTextCell(product.asin)]);
  if (product.model_name) detailsRows.push([safeExcelTextCell('الموديل (Model Name)'), safeExcelTextCell(product.model_name)]);
  detailsRows.push(
    [safeExcelTextCell('الماركة (Brand)'), safeExcelTextCell(product.brand || 'غير محدد')],
    [safeExcelTextCell('القسم بالعربي (Category AR)'), safeExcelTextCell(catAr)],
    [safeExcelTextCell('القسم بالإنجليزي (Category EN)'), safeExcelTextCell(catEn)],
    [safeExcelTextCell('مفتاح القسم (Category Key)'), safeExcelTextCell(product.category)],
    [safeExcelTextCell('اسم المنتج بالعربي (Arabic Title)'), safeExcelTextCell(product.name_ar || '')],
    [safeExcelTextCell('اسم المنتج بالإنجليزي (English Title)'), safeExcelTextCell(product.name_en || '')]
  );

  if (sel.includePricingAndStock) {
    detailsRows.push(
      [safeExcelSectionCell('السعر والمخزون والضمان / Pricing & Stock'), safeExcelSectionCell('')],
      [safeExcelTextCell('سعر البيع (EGP)'), { type: Number, value: Number(product.price || 0), format: '#,##0.00' }]
    );
    if (product.original_price != null && Number(product.original_price) > 0) {
      detailsRows.push([safeExcelTextCell('السعر قبل الخصم (EGP)'), { type: Number, value: Number(product.original_price), format: '#,##0.00' }]);
    }
    if (product.discount_percentage != null && Number(product.discount_percentage) > 0) {
      detailsRows.push([safeExcelTextCell('نسبة الخصم (%)'), { type: Number, value: Number(product.discount_percentage) }]);
    }
    if (product.cost_price != null && Number.isFinite(Number(product.cost_price))) {
      detailsRows.push([safeExcelTextCell('سعر التكلفة الداخلي (EGP)'), { type: Number, value: Number(product.cost_price), format: '#,##0.00' }]);
    }
    detailsRows.push(
      [safeExcelTextCell('الكمية بالمخزن (Stock)'), { type: Number, value: Number(product.stock ?? 0) }],
      [safeExcelTextCell('متوفر (In Stock)'), safeExcelTextCell(product.in_stock !== false && Number(product.stock ?? 0) > 0 ? 'نعم (Yes)' : 'لا (No)')],
      [safeExcelTextCell('الحالة (AR / EN)'), safeExcelTextCell(`${conditionInfo.ar} — ${conditionInfo.amazonHint}`)],
      [safeExcelTextCell('الضمان (شهور)'), { type: Number, value: Number(product.warranty_months || 0) }]
    );
    if (product.battery_health != null && Number(product.battery_health) > 0) {
      detailsRows.push([safeExcelTextCell('نسبة البطارية (%)'), { type: Number, value: Number(product.battery_health) }]);
    }
  }

  if (sel.includeVariants) {
    const hasVariants =
      product.storage ||
      product.available_storages?.length ||
      product.color_ar ||
      product.color_en ||
      product.available_colors?.length ||
      product.model_variants?.length;
    if (hasVariants) {
      detailsRows.push([safeExcelSectionCell('الألوان والمتغيرات / Variants'), safeExcelSectionCell('')]);
      if (product.storage) detailsRows.push([safeExcelTextCell('المساحة (Storage)'), safeExcelTextCell(product.storage)]);
      if (product.available_storages?.length) detailsRows.push([safeExcelTextCell('السعات المتاحة'), safeExcelTextCell(product.available_storages.join(', '))]);
      if (product.color_ar || product.color_en) {
        detailsRows.push([safeExcelTextCell('اللون الرئيسي'), safeExcelTextCell([product.color_ar, product.color_en, product.color_hex].filter(Boolean).join(' | '))]);
      }
      if (product.available_colors?.length) {
        detailsRows.push([
          safeExcelTextCell('الألوان المتاحة'),
          safeExcelTextCell(product.available_colors.map(c => `${c.name_ar} (${c.name_en || c.name_ar}) [${c.hex}]`).join(' | '))
        ]);
      }
      if (product.model_variants?.length) {
        detailsRows.push([
          safeExcelTextCell('الإصدارات / الموديلات'),
          safeExcelTextCell(product.model_variants.map(v => [v.name, v.price != null ? `${v.price} EGP` : '', v.id ? `ID: ${v.id}` : ''].filter(Boolean).join(' — ')).join('\n'))
        ]);
      }
    }
  }

  if (sel.includeFeatures) {
    const bullets = Array.isArray(product.about_item)
      ? product.about_item.map(b => String(b || '').trim()).filter(Boolean)
      : [];
    detailsRows.push([safeExcelSectionCell('المميزات ونقاط البيع / Key Features'), safeExcelSectionCell('')]);
    if (bullets.length > 0) {
      bullets.forEach((b, idx) => detailsRows.push([safeExcelTextCell(`ميزة ${idx + 1}`), safeExcelTextCell(b)]));
    } else {
      detailsRows.push([safeExcelTextCell('المميزات'), safeExcelTextCell('لا توجد مميزات مسجلة.')]);
    }
  }

  if (sel.includeDescriptionAr || sel.includeDescriptionEn) {
    detailsRows.push([safeExcelSectionCell('الوصف / Descriptions'), safeExcelSectionCell('')]);
    if (sel.includeDescriptionAr) {
      detailsRows.push([safeExcelTextCell('الوصف بالعربي (Arabic Description)'), safeExcelTextCell((product.description_ar || '').trim() || 'لا يوجد وصف عربي مسجل.')]);
    }
    if (sel.includeDescriptionEn) {
      detailsRows.push([safeExcelTextCell('الوصف بالإنجليزي (English Description)'), safeExcelTextCell((product.description_en || '').trim() || 'No English description recorded.')]);
    }
  }

  if (sel.includeWarningsAndSource) {
    detailsRows.push(
      [safeExcelSectionCell('المصادر وتنبيهات أمازون / Sources & Checks'), safeExcelSectionCell('')],
      [safeExcelTextCell('رابط المنتج بالمتجر'), safeExcelTextCell(`${origin}/product/${encodeURIComponent(product.id)}`)]
    );
    const warnings = buildAmazonReadinessWarnings(
      product,
      manifest.filter(m => !m.filename.startsWith('banners/')).length,
      failedImages.length
    );
    detailsRows.push([
      safeExcelTextCell('تنبيهات أمازون'),
      safeExcelTextCell(warnings.length > 0 ? warnings.join('\n') : '✓ البيانات الأساسية مكتملة — راجع سياسات أمازون والباركود قبل النشر.')
    ]);
    if (Array.isArray(product.data_sources) && product.data_sources.length > 0) {
      product.data_sources.forEach((src, idx) => {
        detailsRows.push([safeExcelTextCell(`مصدر ${idx + 1}`), safeExcelTextCell([src.title, src.url].filter(Boolean).join(': '))]);
      });
    }
    if (product.social_links?.facebook) detailsRows.push([safeExcelTextCell('Facebook'), safeExcelTextCell(product.social_links.facebook)]);
    if (product.social_links?.instagram) detailsRows.push([safeExcelTextCell('Instagram'), safeExcelTextCell(product.social_links.instagram)]);
    if (product.social_links?.tiktok) detailsRows.push([safeExcelTextCell('TikTok'), safeExcelTextCell(product.social_links.tiktok)]);
  }

  const sheets: any[] = [
    {
      sheet: 'تفاصيل المنتج',
      rightToLeft: true,
      stickyRowsCount: 1,
      columns: [{ width: 34 }, { width: 85 }],
      data: detailsRows
    }
  ];

  if (sel.includeSpecs) {
    const mergedSpecs: Record<string, string> = {};
    for (const [k, v] of Object.entries(publicSpecs(product.specs))) {
      if (!k.startsWith('description_') && v.trim()) mergedSpecs[k] = v.trim();
    }
    for (const [k, v] of Object.entries(publicSpecs(product.quick_specs))) {
      if (!k.startsWith('description_') && v.trim() && !mergedSpecs[k]) mergedSpecs[k] = v.trim();
    }
    const specEntries = Object.entries(mergedSpecs);
    const specRows: any[][] = [
      [safeExcelHeaderCell('المواصفة / Attribute'), safeExcelHeaderCell('القيمة / Value')],
      ...(specEntries.length > 0
        ? specEntries.map(([k, v]) => [safeExcelTextCell(k), safeExcelTextCell(v)])
        : [[safeExcelTextCell('—'), safeExcelTextCell('لا توجد مواصفات تقنية مسجلة.')]])
    ];
    sheets.push({
      sheet: 'المواصفات الفنية',
      rightToLeft: true,
      stickyRowsCount: 1,
      columns: [{ width: 36 }, { width: 68 }],
      data: specRows
    });
  }

  const mediaRows: any[][] = [
    [safeExcelHeaderCell('اسم الملف داخل ZIP'), safeExcelHeaderCell('النوع'), safeExcelHeaderCell('الحجم (KB)'), safeExcelHeaderCell('رابط المصدر'), safeExcelHeaderCell('ملاحظة')],
    ...manifest.map(item => [
      safeExcelTextCell(item.filename),
      safeExcelTextCell(item.mimeType),
      { type: Number, value: Number((item.bytes / 1024).toFixed(1)) },
      safeExcelTextCell(item.source),
      safeExcelTextCell(item.convertedFrom ? `تم التحويل من ${item.convertedFrom.toUpperCase()} إلى JPEG` : 'مدمج بنجاح')
    ]),
    ...failedImages.map(item => [
      safeExcelTextCell('— لم تُحمّل —'),
      safeExcelTextCell('—'),
      { type: Number, value: 0 },
      safeExcelTextCell(item.url),
      safeExcelTextCell(item.reason)
    ])
  ];
  if (sel.includeBanners && Array.isArray(product.feature_banners) && product.feature_banners.length > 0) {
    mediaRows.push([safeExcelSectionCell('بانرات A+ المرفقة / Feature Banners'), safeExcelSectionCell(''), safeExcelSectionCell(''), safeExcelSectionCell(''), safeExcelSectionCell('')]);
    product.feature_banners.forEach((b, idx) => {
      mediaRows.push([
        safeExcelTextCell(`Banner ${idx + 1}`),
        safeExcelTextCell(b.tag || ''),
        safeExcelTextCell(b.title || ''),
        safeExcelTextCell(b.image_url || ''),
        safeExcelTextCell(b.description || '')
      ]);
    });
  }
  sheets.push({
    sheet: 'الصور والبانرات',
    rightToLeft: true,
    stickyRowsCount: 1,
    columns: [{ width: 24 }, { width: 16 }, { width: 14 }, { width: 65 }, { width: 32 }],
    data: mediaRows
  });

  const handle = writeXlsxFile(sheets);
  const blob: Blob = await handle.toBlob();
  return new Uint8Array(await blob.arrayBuffer());
}

export async function buildProductZipArchive(
  product: Product,
  options: ProductZipBuildOptions = {}
): Promise<ProductZipBuildResult> {
  const { galleryUrls, bannerUrls } = collectProductExportImageUrls(product);
  const effectiveBanners = options.selection?.includeBanners === false ? [] : bannerUrls;
  const manifest: ProductExportImageManifestItem[] = [];
  const failedImages: FailedExportImage[] = [];
  const zipEntries: Zippable = {};

  const processList = async (urls: string[], prefixDir: string, startIndex: number) => {
    let bundledIndex = startIndex;
    for (let i = 0; i < urls.length; i++) {
      const url = urls[i];
      const fetched = await fetchImageBytes(product.id, url, options);
      if ('error' in fetched) {
        failedImages.push({ url, reason: fetched.error });
        continue;
      }

      let finalBytes = fetched.bytes;
      let finalMime = fetched.mimeType;
      let convertedFrom: string | undefined;

      if (
        options.convertWebpToJpeg !== false &&
        (finalMime === 'image/webp' || finalMime === 'image/avif')
      ) {
        const converted = await convertRasterBytesToJpeg(finalBytes, finalMime);
        if (converted && converted.length > 0) {
          convertedFrom = extForMime(finalMime);
          finalBytes = converted;
          finalMime = 'image/jpeg';
        }
      }

      const num = String(bundledIndex + 1).padStart(2, '0');
      const ext = extForMime(finalMime);
      const filename = prefixDir
        ? `${prefixDir}/banner-${num}.${ext}`
        : bundledIndex === 0
          ? `${num}-main.${ext}`
          : `${num}.${ext}`;
      bundledIndex++;

      zipEntries[filename] = [finalBytes, { level: 0 }];
      manifest.push({
        filename,
        source: url,
        mimeType: finalMime,
        bytes: finalBytes.byteLength,
        convertedFrom
      });
    }
  };

  await processList(galleryUrls, '', 0);
  await processList(effectiveBanners, 'banners', 0);

  const useTxt = options.detailsFormat === 'txt';
  let detailsTxt = '';
  let detailsFileName = 'product-details.xlsx';
  if (useTxt) {
    detailsTxt = formatProductDetailsTxt(product, {
      storeOrigin: options.storeOrigin,
      manifest,
      failedImages
    });
    detailsFileName = 'product-details.txt';
    zipEntries[detailsFileName] = [strToU8(detailsTxt), { level: 6 }];
  } else {
    const xlsxBytes = await buildProductDetailsXlsxBytes(product, {
      storeOrigin: options.storeOrigin,
      manifest,
      failedImages,
      selection: options.selection
    });
    zipEntries[detailsFileName] = [xlsxBytes, { level: 6 }];
  }

  const zipBytes = zipSync(zipEntries);
  const zipFileName = buildProductZipFileName(product);

  return {
    zipBytes,
    zipFileName,
    detailsFileName,
    detailsTxt,
    imageCount: manifest.filter(m => !m.filename.startsWith('banners/')).length,
    bannerCount: manifest.filter(m => m.filename.startsWith('banners/')).length,
    manifest,
    failedImages
  };
}

export function scrapedProductToExportProduct(item: ScrapedProduct): Product {
  const isEgp = String(item.source_currency || '').toUpperCase() === 'EGP';
  const refPrice = item.source_price != null && Number.isFinite(Number(item.source_price)) && Number(item.source_price) > 0
    ? Number(item.source_price)
    : 0;
  const specs: Record<string, string> = {};
  if (item.specs && typeof item.specs === 'object') {
    for (const [k, v] of Object.entries(item.specs)) {
      if (k && !k.startsWith('__') && v !== null && v !== undefined && String(v).trim()) {
        specs[k] = String(v).trim();
      }
    }
  }
  if (item.source_site) specs['Source Site'] = item.source_site;
  if (item.source_domain) specs['Source Domain'] = item.source_domain;
  if (item.source_category) specs['Source Category'] = item.source_category;
  if (refPrice > 0 && !isEgp) {
    specs['Source Reference Price'] = `${refPrice} ${item.source_currency || ''}`.trim();
  }
  if (item.extra_data?.ean) specs['EAN / Barcode'] = String(item.extra_data.ean);
  if (item.extra_data?.warranty) specs['Source Warranty'] = String(item.extra_data.warranty);

  const modelVariants = Array.isArray(item.variants)
    ? item.variants
        .map((v, idx) => ({
          id: v.sku || `var-${idx + 1}`,
          name: [v.title, v.color].filter(Boolean).join(' — ') || v.sku || `Variant ${idx + 1}`,
          price: isEgp && v.price != null && Number(v.price) > 0 ? Number(v.price) : undefined
        }))
    : [];

  return {
    id: item.id,
    sku: item.sku || item.source_product_id || item.id,
    model_name: item.model_name || item.sku || '',
    name_ar: item.name_ar || item.name_en || item.id,
    name_en: item.name_en || item.name_ar || item.id,
    brand: item.brand || 'غير محدد',
    category: item.suggested_category || 'accessories',
    condition: 'brand_new',
    price: isEgp ? refPrice : 0,
    stock: item.source_in_stock ? 1 : 0,
    in_stock: Boolean(item.source_in_stock),
    is_active: item.status !== 'ignored',
    is_featured: false,
    warranty_months: 0,
    rating: 0,
    reviews_count: 0,
    images: Array.isArray(item.images) ? item.images : [],
    recorded_images: Array.isArray(item.images) ? item.images : [],
    description_ar: item.description_ar || '',
    description_en: item.description_en || '',
    about_item: Array.isArray(item.features) ? item.features : [],
    specs,
    feature_banners: Array.isArray(item.extra_data?.feature_banners) ? item.extra_data.feature_banners : [],
    model_variants: modelVariants,
    data_sources: item.source_url
      ? [{ title: item.source_domain || item.source_site || 'Source', url: item.source_url }]
      : [],
    source_name: item.source_site || undefined,
    source_item_code: item.source_product_id || item.sku || undefined,
    catalog_status: 'estimated',
    created_at: item.scraped_at || undefined
  };
}

export async function downloadProductZip(
  product: Product,
  options: ProductZipBuildOptions = {}
): Promise<ProductZipDownloadResult> {
  const result = await buildProductZipArchive(product, options);
  const blob = new Blob([result.zipBytes], { type: 'application/zip' });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = result.zipFileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 4000);
  }

  return {
    zipFileName: result.zipFileName,
    imageCount: result.imageCount,
    bannerCount: result.bannerCount,
    failedImages: result.failedImages
  };
}
