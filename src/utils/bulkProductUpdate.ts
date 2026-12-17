import type { CategoryKey, Product, ProductCondition } from '../types/index.js';

export type BulkEditField =
  | 'price'
  | 'warranty_months'
  | 'original_price'
  | 'stock'
  | 'category'
  | 'brand'
  | 'condition'
  | 'is_active'
  | 'is_featured';

export type BulkPriceMode = 'set' | 'percent' | 'delta';
export type BulkOriginalPriceMode = 'set' | 'clear';
export type BulkStockMode = 'set' | 'delta';

export type BulkProductPatch =
  | { field: 'price'; mode: BulkPriceMode; value: number }
  | { field: 'warranty_months'; warranty_months: number }
  | { field: 'original_price'; mode: BulkOriginalPriceMode; value?: number }
  | { field: 'stock'; mode: BulkStockMode; value: number }
  | { field: 'category'; category: CategoryKey }
  | { field: 'brand'; brand: string }
  | { field: 'condition'; condition: ProductCondition }
  | { field: 'is_active'; is_active: boolean }
  | { field: 'is_featured'; is_featured: boolean };

const VALID_CONDITIONS = new Set<string>(['', 'brand_new', 'mint', 'used_good', 'unknown']);

export function roundBulkPrice(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value * 100) / 100;
}

export function validateBulkProductPatch(
  raw: any
): { valid: true; patch: BulkProductPatch } | { valid: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'بيانات التعديل الجماعي غير صالحة.' };
  }

  switch (raw.field) {
    case 'price': {
      const mode = raw.mode;
      const val = Number(raw.value);
      if (mode !== 'set' && mode !== 'percent' && mode !== 'delta') {
        return { valid: false, error: 'اختر طريقة تعديل السعر الصحيحة.' };
      }
      if (!Number.isFinite(val)) {
        return { valid: false, error: 'أدخل رقمًا صحيحًا للسعر.' };
      }
      if (mode === 'set' && val < 0) {
        return { valid: false, error: 'السعر لا يمكن أن يكون أقل من 0.' };
      }
      if (mode === 'percent' && (val <= -100 || val > 1000)) {
        return { valid: false, error: 'نسبة تعديل السعر يجب أن تكون بين -99% و +1000%.' };
      }
      return { valid: true, patch: { field: 'price', mode, value: val } };
    }

    case 'warranty_months': {
      const months = Number(raw.warranty_months);
      if (!Number.isFinite(months) || months < 0 || months > 120) {
        return { valid: false, error: 'فترة الضمان يجب أن تكون بين 0 و 120 شهرًا.' };
      }
      return {
        valid: true,
        patch: { field: 'warranty_months', warranty_months: Math.floor(months) }
      };
    }

    case 'original_price': {
      const mode = raw.mode;
      if (mode !== 'set' && mode !== 'clear') {
        return { valid: false, error: 'اختر وضع تعديل السعر قبل الخصم.' };
      }
      if (mode === 'clear') {
        return { valid: true, patch: { field: 'original_price', mode: 'clear' } };
      }
      const val = Number(raw.value);
      if (!Number.isFinite(val) || val < 0) {
        return { valid: false, error: 'أدخل قيمة صحيحة للسعر قبل الخصم (0 فأكثر).' };
      }
      return { valid: true, patch: { field: 'original_price', mode: 'set', value: roundBulkPrice(val) } };
    }

    case 'stock': {
      const mode = raw.mode;
      const val = Number(raw.value);
      if (mode !== 'set' && mode !== 'delta') {
        return { valid: false, error: 'اختر طريقة تعديل المخزون الصحيحة.' };
      }
      if (!Number.isFinite(val)) {
        return { valid: false, error: 'أدخل رقمًا صحيحًا للمخزون.' };
      }
      if (mode === 'set' && val < 0) {
        return { valid: false, error: 'المخزون لا يمكن أن يكون أقل من 0.' };
      }
      return { valid: true, patch: { field: 'stock', mode, value: Math.trunc(val) } };
    }

    case 'category': {
      const category = String(raw.category || '').trim();
      if (!category || category.length > 50) {
        return { valid: false, error: 'اختر قسمًا صالحًا للمنتجات المحددة.' };
      }
      return { valid: true, patch: { field: 'category', category: category as CategoryKey } };
    }

    case 'brand': {
      const brand = String(raw.brand ?? '').trim();
      if (brand.length > 100) {
        return { valid: false, error: 'اسم الماركة طويل جدًا.' };
      }
      return { valid: true, patch: { field: 'brand', brand } };
    }

    case 'condition': {
      const condition = String(raw.condition ?? '').trim();
      if (!VALID_CONDITIONS.has(condition)) {
        return { valid: false, error: 'قيمة حالة الجهاز غير صالحة.' };
      }
      return { valid: true, patch: { field: 'condition', condition: condition as ProductCondition } };
    }

    case 'is_active': {
      if (typeof raw.is_active !== 'boolean') {
        return { valid: false, error: 'قيمة حالة الظهور غير صالحة.' };
      }
      return { valid: true, patch: { field: 'is_active', is_active: raw.is_active } };
    }

    case 'is_featured': {
      if (typeof raw.is_featured !== 'boolean') {
        return { valid: false, error: 'قيمة التمييز غير صالحة.' };
      }
      return { valid: true, patch: { field: 'is_featured', is_featured: raw.is_featured } };
    }

    default:
      return { valid: false, error: 'اختر الخاصية المطلوب تعديلها.' };
  }
}

export function cleanWarrantySpecsMap(
  specs: Record<string, string> | undefined,
  warrantyMonths: number
): Record<string, string> {
  const next = specs && typeof specs === 'object' ? { ...specs } : {};
  if (warrantyMonths <= 0) {
    delete next['الضمان'];
    delete next['warranty'];
    return next;
  }
  for (const key of ['الضمان', 'warranty'] as const) {
    if (key in next) {
      next[key] = key === 'warranty' ? `${warrantyMonths} months` : `${warrantyMonths} شهور`;
    }
  }
  return next;
}

export function applyBulkPatchToProduct(product: Product, patch: BulkProductPatch): Product {
  switch (patch.field) {
    case 'price': {
      const current = Number(product.price || 0);
      const nextPrice =
        patch.mode === 'set'
          ? roundBulkPrice(patch.value)
          : patch.mode === 'percent'
            ? roundBulkPrice(current * (1 + patch.value / 100))
            : roundBulkPrice(current + patch.value);
      const orig = product.original_price;
      const nextDiscount =
        orig && orig > nextPrice && nextPrice > 0
          ? Math.round(((orig - nextPrice) / orig) * 100)
          : undefined;
      return {
        ...product,
        price: nextPrice,
        discount_percentage: nextDiscount,
        is_flash_sale: Boolean(orig && orig > nextPrice),
        in_stock: product.is_active !== false && product.stock > 0 && nextPrice > 0
      };
    }

    case 'warranty_months': {
      const months = Math.max(0, Math.floor(patch.warranty_months));
      const nextSpecs = cleanWarrantySpecsMap(product.specs, months);
      const nextQuickSpecs = product.quick_specs
        ? cleanWarrantySpecsMap(product.quick_specs, months)
        : undefined;
      return {
        ...product,
        warranty_months: months,
        specs: nextSpecs,
        ...(nextQuickSpecs ? { quick_specs: nextQuickSpecs } : {})
      };
    }

    case 'original_price': {
      if (patch.mode === 'clear' || !patch.value || patch.value <= 0) {
        return {
          ...product,
          original_price: undefined,
          discount_percentage: undefined,
          is_flash_sale: false
        };
      }
      const nextOrig = roundBulkPrice(patch.value);
      const nextDiscount =
        nextOrig > product.price && product.price > 0
          ? Math.round(((nextOrig - product.price) / nextOrig) * 100)
          : undefined;
      return {
        ...product,
        original_price: nextOrig,
        discount_percentage: nextDiscount,
        is_flash_sale: nextOrig > product.price
      };
    }

    case 'stock': {
      const current = Number(product.stock || 0);
      const nextStock =
        patch.mode === 'set'
          ? Math.max(0, Math.floor(patch.value))
          : Math.max(0, Math.floor(current + patch.value));
      return {
        ...product,
        stock: nextStock,
        recorded_stock: nextStock,
        in_stock: product.is_active !== false && nextStock > 0 && product.price > 0
      };
    }

    case 'category':
      return { ...product, category: patch.category };

    case 'brand':
      return { ...product, brand: patch.brand };

    case 'condition':
      return { ...product, condition: patch.condition };

    case 'is_active':
      return {
        ...product,
        is_active: patch.is_active,
        in_stock: patch.is_active && product.stock > 0 && product.price > 0
      };

    case 'is_featured':
      return {
        ...product,
        is_featured: patch.is_featured,
        is_best_seller: patch.is_featured
      };
  }
}

export function formatBulkPatchSummary(patch: BulkProductPatch): string {
  switch (patch.field) {
    case 'price':
      if (patch.mode === 'set') return `تعيين السعر إلى ${patch.value} ج.م`;
      if (patch.mode === 'percent') return `تعديل السعر بنسبة ${patch.value > 0 ? '+' : ''}${patch.value}%`;
      return `تعديل السعر بمقدار ${patch.value > 0 ? '+' : ''}${patch.value} ج.م`;
    case 'warranty_months':
      return patch.warranty_months > 0 ? `ضمان ${patch.warranty_months} شهور` : 'إزالة الضمان (بدون ضمان)';
    case 'original_price':
      return patch.mode === 'clear' ? 'إزالة السعر قبل الخصم' : `تعيين السعر قبل الخصم إلى ${patch.value} ج.م`;
    case 'stock':
      return patch.mode === 'set'
        ? `تعيين المخزون إلى ${patch.value} قطعة`
        : `تعديل المخزون بمقدار ${patch.value > 0 ? '+' : ''}${patch.value} قطعة`;
    case 'category':
      return `نقل إلى قسم ${patch.category}`;
    case 'brand':
      return patch.brand ? `تعيين الماركة: ${patch.brand}` : 'مسح اسم الماركة';
    case 'condition':
      return `تعيين الحالة: ${patch.condition || 'غير محدد'}`;
    case 'is_active':
      return patch.is_active ? 'إظهار في المتجر' : 'إخفاء عن المتجر';
    case 'is_featured':
      return patch.is_featured ? 'تفعيل اختيار جو ستور' : 'إلغاء اختيار جو ستور';
  }
}
