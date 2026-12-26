import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  Copy,
  Edit,
  Eye,
  EyeOff,
  FileArchive,
  Image as ImageIcon,
  LayoutGrid,
  Link2,
  Loader2,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Table2,
  Tag,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { CategoryKey, Product, ProductCondition } from '../../types';
import {
  compressImageFile,
  getOptimizedImageUrl,
  normalizeProductImage,
  normalizeProductImages
} from '../../utils/imageUrl';
import { validateImageFile } from '../../utils/fileValidation';
import { Pagination } from '../../components/Pagination';
import {
  BulkEditField,
  BulkOriginalPriceMode,
  BulkPriceMode,
  BulkProductPatch,
  BulkStockMode,
  applyBulkPatchToProduct,
  formatBulkPatchSummary,
  validateBulkProductPatch
} from '../../utils/bulkProductUpdate';

export type ProductsViewMode = 'table' | 'grid';

export interface ProductQuickSavePayload {
  name_ar: string;
  price: number;
  images: string[];
}

export interface ProductInlineDraft {
  name_ar: string;
  priceInput: string;
  images: string[];
}

export interface ProductZipDownloadOutcome {
  zipFileName?: string;
  imageCount?: number;
  failedImages?: { url: string; reason: string }[];
}

export interface ProductsCatalogManagerProps {
  products: Product[];
  homepageFeaturedIds: string[];
  categories?: { key: string; name_ar: string }[];
  onQuickSave: (id: string, patch: ProductQuickSavePayload) => void;
  onBulkUpdate?: (
    productIds: string[],
    patch: BulkProductPatch
  ) => Promise<{ success: boolean; updatedCount?: number; error?: string }>;
  onFullEdit: (product: Product) => void;
  onToggleVisibility: (id: string, nextActive: boolean) => void;
  onToggleFeatured: (id: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (product: Product) => void;
  onShowInfo: (product: Product) => void;
  onUploadImage?: (file: File) => Promise<string>;
  onDownloadZip?: (product: Product) => Promise<ProductZipDownloadOutcome | void> | void;
  initialViewMode?: ProductsViewMode;
}

const VIEW_STORAGE_KEY = 'joe_admin_products_view_mode';
const PAGE_SIZE = 48;

function readInitialViewMode(fallback: ProductsViewMode): ProductsViewMode {
  if (typeof window === 'undefined') return fallback;
  try {
    const saved = window.localStorage.getItem(VIEW_STORAGE_KEY);
    if (saved === 'table' || saved === 'grid') return saved;
  } catch {
    // Ignore storage read blocks in restricted contexts
  }
  return fallback;
}

function productToBaseline(p: Product): ProductInlineDraft {
  return {
    name_ar: p.name_ar || '',
    priceInput: String(p.price ?? 0),
    images: normalizeProductImages(p.images)
  };
}

export function isDraftDirty(product: Product, draft?: ProductInlineDraft): boolean {
  if (!draft) return false;
  const base = productToBaseline(product);
  if (draft.name_ar !== base.name_ar) return true;
  if (Number(draft.priceInput) !== Number(base.priceInput) || draft.priceInput.trim() === '') {
    if (draft.priceInput !== base.priceInput) return true;
  }
  if (draft.images.length !== base.images.length) return true;
  return draft.images.some((img, i) => img !== base.images[i]);
}

export function validateQuickSaveDraft(
  draft: ProductInlineDraft
): { valid: boolean; payload?: ProductQuickSavePayload; error?: string } {
  const cleanName = draft.name_ar.trim();
  if (!cleanName) {
    return { valid: false, error: 'اسم المنتج لا يمكن أن يكون فارغًا.' };
  }
  const parsedPrice = Number(draft.priceInput);
  if (draft.priceInput.trim() === '' || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
    return { valid: false, error: 'أدخل سعرًا صحيحًا (0 فأكثر).' };
  }
  const cleanImages = normalizeProductImages(draft.images);
  return {
    valid: true,
    payload: {
      name_ar: cleanName,
      price: parsedPrice,
      images: cleanImages
    }
  };
}

export const ProductsCatalogManager: React.FC<ProductsCatalogManagerProps> = ({
  products,
  homepageFeaturedIds,
  categories = [],
  onQuickSave,
  onBulkUpdate,
  onFullEdit,
  onToggleVisibility,
  onToggleFeatured,
  onDuplicate,
  onDelete,
  onShowInfo,
  onUploadImage,
  onDownloadZip,
  initialViewMode = 'table'
}) => {
  const [viewMode, setViewMode] = useState<ProductsViewMode>(() =>
    readInitialViewMode(initialViewMode)
  );
  const [page, setPage] = useState<number>(1);
  const [drafts, setDrafts] = useState<Record<string, ProductInlineDraft>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const [downloadingZipId, setDownloadingZipId] = useState<string | null>(null);
  const [zipDoneIds, setZipDoneIds] = useState<Record<string, boolean>>({});
  const [zipWarnings, setZipWarnings] = useState<Record<string, string>>({});
  const [urlEditorId, setUrlEditorId] = useState<string | null>(null);
  const [urlInputValue, setUrlInputValue] = useState<string>('');

  // Multi-select & Bulk Edit state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [bulkField, setBulkField] = useState<BulkEditField>('price');
  const [bulkPriceMode, setBulkPriceMode] = useState<BulkPriceMode>('set');
  const [bulkPriceInput, setBulkPriceInput] = useState<string>('');
  const [bulkWarrantyInput, setBulkWarrantyInput] = useState<string>('0');
  const [bulkOrigPriceMode, setBulkOrigPriceMode] = useState<BulkOriginalPriceMode>('set');
  const [bulkOrigPriceInput, setBulkOrigPriceInput] = useState<string>('');
  const [bulkStockMode, setBulkStockMode] = useState<BulkStockMode>('set');
  const [bulkStockInput, setBulkStockInput] = useState<string>('0');
  const [bulkCategory, setBulkCategory] = useState<string>(categories[0]?.key || 'accessories');
  const [bulkBrand, setBulkBrand] = useState<string>('');
  const [bulkCondition, setBulkCondition] = useState<ProductCondition>('brand_new');
  const [bulkIsActive, setBulkIsActive] = useState<boolean>(true);
  const [bulkIsFeatured, setBulkIsFeatured] = useState<boolean>(true);
  const [isApplyingBulk, setIsApplyingBulk] = useState(false);
  const [bulkError, setBulkError] = useState<string>('');
  const [bulkSuccessMsg, setBulkSuccessMsg] = useState<string>('');

  const handleChangeViewMode = (mode: ProductsViewMode) => {
    setViewMode(mode);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(VIEW_STORAGE_KEY, mode);
      } catch {
        // Ignore storage write blocks
      }
    }
  };

  const totalPages = Math.max(1, Math.ceil(products.length / PAGE_SIZE));
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const pageProducts = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return products.slice(start, start + PAGE_SIZE);
  }, [products, page]);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedProducts = useMemo(
    () => products.filter(p => selectedIdSet.has(p.id)),
    [products, selectedIdSet]
  );
  const allPageSelected = pageProducts.length > 0 && pageProducts.every(p => selectedIdSet.has(p.id));
  const somePageSelected = pageProducts.some(p => selectedIdSet.has(p.id));

  useEffect(() => {
    if (!isBulkModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isApplyingBulk) setIsBulkModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isBulkModalOpen, isApplyingBulk]);

  const toggleSelectOne = (id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const toggleSelectPage = () => {
    const pageIds = pageProducts.map(p => p.id);
    if (allPageSelected) {
      const pageSet = new Set(pageIds);
      setSelectedIds(prev => prev.filter(id => !pageSet.has(id)));
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const selectAllFiltered = () => {
    setSelectedIds(products.map(p => p.id));
  };

  const clearSelection = () => {
    setSelectedIds([]);
  };

  const openBulkModal = (field: BulkEditField = 'price') => {
    setBulkField(field);
    setBulkError('');
    if (!bulkCategory && categories[0]?.key) {
      setBulkCategory(categories[0].key);
    }
    setIsBulkModalOpen(true);
  };

  const currentBulkPatch = useMemo<BulkProductPatch | null>(() => {
    switch (bulkField) {
      case 'price':
        return { field: 'price', mode: bulkPriceMode, value: Number(bulkPriceInput) };
      case 'warranty_months':
        return { field: 'warranty_months', warranty_months: Number(bulkWarrantyInput) };
      case 'original_price':
        return bulkOrigPriceMode === 'clear'
          ? { field: 'original_price', mode: 'clear' }
          : { field: 'original_price', mode: 'set', value: Number(bulkOrigPriceInput) };
      case 'stock':
        return { field: 'stock', mode: bulkStockMode, value: Number(bulkStockInput) };
      case 'category':
        return { field: 'category', category: bulkCategory as CategoryKey };
      case 'brand':
        return { field: 'brand', brand: bulkBrand };
      case 'condition':
        return { field: 'condition', condition: bulkCondition };
      case 'is_active':
        return { field: 'is_active', is_active: bulkIsActive };
      case 'is_featured':
        return { field: 'is_featured', is_featured: bulkIsFeatured };
    }
  }, [
    bulkField,
    bulkPriceMode,
    bulkPriceInput,
    bulkWarrantyInput,
    bulkOrigPriceMode,
    bulkOrigPriceInput,
    bulkStockMode,
    bulkStockInput,
    bulkCategory,
    bulkBrand,
    bulkCondition,
    bulkIsActive,
    bulkIsFeatured
  ]);

  const validatedBulkPatch = useMemo(
    () => (currentBulkPatch ? validateBulkProductPatch(currentBulkPatch) : null),
    [currentBulkPatch]
  );

  const handleApplyBulkUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onBulkUpdate || isApplyingBulk) return;
    if (selectedIds.length === 0) {
      setBulkError('اختر منتجًا واحدًا على الأقل.');
      return;
    }
    if (!validatedBulkPatch || !validatedBulkPatch.valid || !('patch' in validatedBulkPatch)) {
      setBulkError((validatedBulkPatch && !validatedBulkPatch.valid && 'error' in validatedBulkPatch ? validatedBulkPatch.error : undefined) || 'أدخل قيمة صالحة.');
      return;
    }
    setBulkError('');
    setIsApplyingBulk(true);
    try {
      const targetIds = selectedProducts.length > 0 ? selectedProducts.map(p => p.id) : selectedIds;
      const res = await onBulkUpdate(targetIds, validatedBulkPatch.patch);
      if (!res?.success) {
        setBulkError(res?.error || 'تعذر حفظ التعديل الجماعي.');
        return;
      }
      const count = res.updatedCount ?? targetIds.length;
      setIsBulkModalOpen(false);
      setSelectedIds([]);
      setBulkSuccessMsg(`تم تطبيق «${formatBulkPatchSummary(validatedBulkPatch.patch)}» على ${count} منتج بنجاح.`);
      window.setTimeout(() => setBulkSuccessMsg(''), 4500);
    } catch (err: any) {
      setBulkError(err?.message || 'حدث خطأ غير متوقع أثناء الحفظ.');
    } finally {
      setIsApplyingBulk(false);
    }
  };

  const dirtyProducts = useMemo(
    () => products.filter(p => isDraftDirty(p, drafts[p.id])),
    [products, drafts]
  );

  const getDraft = (p: Product): ProductInlineDraft =>
    drafts[p.id] ?? productToBaseline(p);

  const patchDraft = (p: Product, updater: (prev: ProductInlineDraft) => ProductInlineDraft) => {
    setRowErrors(prev => {
      if (!prev[p.id]) return prev;
      const next = { ...prev };
      delete next[p.id];
      return next;
    });
    setDrafts(prev => {
      const current = prev[p.id] ?? productToBaseline(p);
      return { ...prev, [p.id]: updater(current) };
    });
  };

  const markSaved = (id: string) => {
    setSavedIds(prev => ({ ...prev, [id]: true }));
    window.setTimeout(() => {
      setSavedIds(prev => {
        if (!prev[id]) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }, 2200);
  };

  const handleSaveOne = (p: Product) => {
    const draft = getDraft(p);
    const check = validateQuickSaveDraft(draft);
    if (!check.valid || !check.payload) {
      setRowErrors(prev => ({ ...prev, [p.id]: check.error || 'بيانات غير صالحة.' }));
      return;
    }
    onQuickSave(p.id, check.payload);
    setDrafts(prev => {
      const next = { ...prev };
      delete next[p.id];
      return next;
    });
    markSaved(p.id);
  };

  const handleSaveAllDirty = () => {
    for (const p of dirtyProducts) {
      handleSaveOne(p);
    }
  };

  const handleInlineImageUpload = async (
    p: Product,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const check = validateImageFile(file);
    if (!check.valid) {
      setRowErrors(prev => ({ ...prev, [p.id]: check.error || 'ملف صورة غير مدعوم.' }));
      e.target.value = '';
      return;
    }
    try {
      const uploadedUrl = onUploadImage
        ? await onUploadImage(file)
        : await compressImageFile(file, 760, 0.78);
      if (uploadedUrl) {
        patchDraft(p, prev => ({
          ...prev,
          images: [uploadedUrl, ...prev.images.filter(img => img !== uploadedUrl)]
        }));
      }
    } catch (err: any) {
      setRowErrors(prev => ({ ...prev, [p.id]: err?.message || 'تعذر قراءة أو رفع ملف الصورة.' }));
    } finally {
      e.target.value = '';
    }
  };

  const openUrlEditor = (p: Product) => {
    const current = getDraft(p);
    if (urlEditorId === p.id) {
      setUrlEditorId(null);
      return;
    }
    setUrlEditorId(p.id);
    setUrlInputValue(current.images[0] || '');
  };

  const applyPrimaryImageUrl = (p: Product) => {
    const normalized = normalizeProductImage(urlInputValue);
    if (!urlInputValue.trim() || normalized === '/product-placeholder.svg') {
      setRowErrors(prev => ({ ...prev, [p.id]: 'أدخل رابط صورة صالح يبدأ بـ https:// أو /' }));
      return;
    }
    patchDraft(p, prev => ({
      ...prev,
      images: [normalized, ...prev.images.filter(img => img !== normalized)]
    }));
    setUrlEditorId(null);
  };

  const resolveProductForZip = (p: Product): Product => {
    const draft = drafts[p.id];
    if (!draft || !isDraftDirty(p, draft)) return p;
    const check = validateQuickSaveDraft(draft);
    if (check.valid && check.payload) {
      return {
        ...p,
        name_ar: check.payload.name_ar,
        price: check.payload.price,
        images: check.payload.images.length > 0 ? check.payload.images : p.images
      };
    }
    return {
      ...p,
      name_ar: draft.name_ar.trim() || p.name_ar,
      images: draft.images.length > 0 ? normalizeProductImages(draft.images) : p.images
    };
  };

  const handleDownloadProductZip = async (p: Product) => {
    if (!onDownloadZip || downloadingZipId === p.id) return;
    setRowErrors(prev => {
      if (!prev[p.id]) return prev;
      const next = { ...prev };
      delete next[p.id];
      return next;
    });
    setZipWarnings(prev => {
      if (!prev[p.id]) return prev;
      const next = { ...prev };
      delete next[p.id];
      return next;
    });
    setDownloadingZipId(p.id);
    try {
      const result = await onDownloadZip(resolveProductForZip(p));
      setZipDoneIds(prev => ({ ...prev, [p.id]: true }));
      window.setTimeout(() => {
        setZipDoneIds(prev => {
          if (!prev[p.id]) return prev;
          const next = { ...prev };
          delete next[p.id];
          return next;
        });
      }, 2400);
      if (result && Array.isArray(result.failedImages) && result.failedImages.length > 0) {
        setZipWarnings(prev => ({
          ...prev,
          [p.id]: `تم تنزيل الأرشيف، لكن تعذر تحميل ${result.failedImages!.length} صورة خارجية (الرابط محفوظ داخل ملف الإكسيل product-details.xlsx).`
        }));
      }
    } catch (err: any) {
      setRowErrors(prev => ({
        ...prev,
        [p.id]: err?.message || 'تعذر تجهيز الملف المضغوط للمنتج.'
      }));
    } finally {
      setDownloadingZipId(prev => (prev === p.id ? null : prev));
    }
  };

  return (
    <div className="space-y-4">
      {/* View Mode Switcher & Bulk Save Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-white border border-slate-200">
        <div className="flex items-center gap-2 flex-wrap">
          <div
            role="group"
            aria-label="طريقة عرض المنتجات"
            className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200 gap-1"
          >
            <button
              type="button"
              onClick={() => handleChangeViewMode('table')}
              aria-pressed={viewMode === 'table'}
              className={`px-3 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-xs ring-1 ring-amber-300'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Table2 className="w-3.5 h-3.5 text-amber-600" />
              <span>عرض جدول</span>
            </button>

            <button
              type="button"
              onClick={() => handleChangeViewMode('grid')}
              aria-pressed={viewMode === 'grid'}
              className={`px-3 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-white text-slate-900 shadow-xs ring-1 ring-amber-300'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5 text-amber-600" />
              <span>عرض مربعات</span>
            </button>
          </div>

          <span className="text-[11px] font-bold text-slate-500 px-2">
            إجمالي: <span className="font-outfit text-slate-900">{products.length}</span> منتج
            <span className="hidden sm:inline"> • عدّل الصورة أو الاسم أو السعر مباشرة ثم اضغط حفظ، أو افتح التعديل الكامل لباقي التفاصيل</span>
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {products.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectPage}
              className={`px-3 py-2 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer ${
                allPageSelected
                  ? 'bg-amber-500 text-black border-amber-500 shadow-xs'
                  : 'bg-slate-100 hover:bg-amber-50 text-slate-700 border-slate-200'
              }`}
            >
              {allPageSelected ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
              <span>{allPageSelected ? 'إلغاء تحديد الصفحة' : 'تحديد الكل في الصفحة'}</span>
            </button>
          )}

          {dirtyProducts.length > 0 && (
            <button
              type="button"
              onClick={handleSaveAllDirty}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>حفظ كل التعديلات ({dirtyProducts.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Bulk Selection Success Banner */}
      {bulkSuccessMsg && (
        <div
          role="status"
          className="px-4 py-3 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-extrabold flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-700" />
            <span>{bulkSuccessMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setBulkSuccessMsg('')}
            className="p-1 rounded-lg hover:bg-emerald-100 text-emerald-700"
            aria-label="إغلاق الإشعار"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Multi-Select Bulk Actions Bar */}
      {selectedIds.length > 0 && (
        <div className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-amber-50 border-2 border-amber-400 shadow-lg">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="px-3 py-1 rounded-xl bg-amber-500 text-black text-xs font-black flex items-center gap-1.5">
              <CheckSquare className="w-3.5 h-3.5" />
              <span>تم تحديد {selectedIds.length} منتج</span>
            </span>

            {products.length > selectedIds.length && (
              <button
                type="button"
                onClick={selectAllFiltered}
                className="px-3 py-1.5 rounded-xl bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-extrabold cursor-pointer transition-colors"
              >
                تحديد كل النتائج ({products.length})
              </button>
            )}

            <button
              type="button"
              onClick={clearSelection}
              className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold cursor-pointer transition-colors"
            >
              إلغاء التحديد
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => openBulkModal('price')}
              className="px-3 py-2 rounded-xl bg-white hover:bg-amber-100 text-slate-900 border border-amber-300 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Tag className="w-3.5 h-3.5 text-amber-700" />
              <span>تعديل السعر للمحدد</span>
            </button>

            <button
              type="button"
              onClick={() => openBulkModal('warranty_months')}
              className="px-3 py-2 rounded-xl bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              <span>تعديل الضمان للمحدد</span>
            </button>

            <button
              type="button"
              onClick={() => openBulkModal('price')}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm cursor-pointer transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
              <span>تعديل جماعي ({selectedIds.length})</span>
            </button>
          </div>
        </div>
      )}

      {products.length === 0 ? (
        <div className="rounded-3xl bg-white border border-slate-200 p-10 text-center text-xs font-bold text-slate-500">
          لا توجد منتجات مطابقة لبحثك حالياً.
        </div>
      ) : viewMode === 'table' ? (
        /* OPTION 1: FOCUSED TABLE VIEW (Image + Inline Name + Inline Price + Save + Full Edit) */
        <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 text-slate-700 text-[11px] font-extrabold border-b border-slate-200">
                <tr>
                  <th className="p-3.5 w-11 text-center">
                    <input
                      type="checkbox"
                      checked={allPageSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = !allPageSelected && somePageSelected;
                      }}
                      onChange={toggleSelectPage}
                      aria-label="تحديد جميع منتجات هذه الصفحة"
                      className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
                    />
                  </th>
                  <th className="p-3.5 w-44">الصورة</th>
                  <th className="p-3.5 min-w-[260px]">اسم المنتج</th>
                  <th className="p-3.5 w-44">السعر (ج.م)</th>
                  <th className="p-3.5 w-72 text-center">حفظ وتعديل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-800">
                {pageProducts.map((p) => {
                  const draft = getDraft(p);
                  const dirty = isDraftDirty(p, drafts[p.id]);
                  const isSelected = selectedIdSet.has(p.id);
                  const justSaved = Boolean(savedIds[p.id]);
                  const err = rowErrors[p.id];
                  const isHidden = p.is_active === false;
                  const isPinned = homepageFeaturedIds.includes(p.id);
                  const primaryRaw = draft.images[0] || '/product-placeholder.svg';
                  const primarySrc = getOptimizedImageUrl(primaryRaw, 'thumb');

                  return (
                    <tr
                      key={p.id}
                      className={`transition-colors align-top ${
                        isSelected
                          ? 'bg-amber-100/50'
                          : dirty
                            ? 'bg-amber-50/50'
                            : isHidden
                              ? 'bg-slate-50/80 opacity-80 hover:bg-slate-100/70'
                              : 'hover:bg-slate-50'
                      }`}
                    >
                      {/* SELECTION CHECKBOX */}
                      <td className="p-3 text-center align-middle">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectOne(p.id)}
                          aria-label={`تحديد ${p.name_ar}`}
                          className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
                        />
                      </td>
                      {/* IMAGE CELL */}
                      <td className="p-3">
                        <div className="flex items-start gap-2.5">
                          <button
                            type="button"
                            onClick={() => onShowInfo(p)}
                            className="relative w-16 h-16 rounded-xl overflow-hidden bg-slate-100 border border-slate-200 flex-shrink-0 group cursor-pointer"
                            title="عرض تفاصيل المنتج"
                          >
                            <img
                              src={primarySrc}
                              alt={draft.name_ar}
                              className="w-full h-full object-cover"
                            />
                            {draft.images.length > 1 && (
                              <span className="absolute bottom-0.5 right-0.5 px-1 py-0.2 rounded bg-black/75 text-white text-[9px] font-bold font-outfit">
                                {draft.images.length}
                              </span>
                            )}
                          </button>

                          <div className="flex flex-col gap-1">
                            <label
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-amber-100 text-slate-700 hover:text-amber-900 text-[10px] font-bold cursor-pointer transition-colors border border-slate-200"
                              title="رفع صورة جديدة من الجهاز"
                            >
                              <Upload className="w-3 h-3" />
                              <span>رفع</span>
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                className="hidden"
                                onChange={(e) => handleInlineImageUpload(p, e)}
                              />
                            </label>

                            <button
                              type="button"
                              onClick={() => openUrlEditor(p)}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer ${
                                urlEditorId === p.id
                                  ? 'bg-amber-500 text-black border-amber-500'
                                  : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                              title="تغيير رابط الصورة"
                            >
                              <Link2 className="w-3 h-3" />
                              <span>رابط</span>
                            </button>
                          </div>
                        </div>

                        {urlEditorId === p.id && (
                          <div className="mt-2 p-2 rounded-xl bg-white border border-amber-300 shadow-md space-y-1.5 min-w-[220px]">
                            <input
                              type="url"
                              dir="ltr"
                              value={urlInputValue}
                              onChange={(e) => setUrlInputValue(e.target.value)}
                              placeholder="https://..."
                              aria-label="رابط الصورة الرئيسية"
                              className="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-outfit text-slate-900 focus:outline-none focus:border-amber-400"
                            />
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => applyPrimaryImageUrl(p)}
                                className="flex-1 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-[10px] font-extrabold cursor-pointer"
                              >
                                تطبيق
                              </button>
                              <button
                                type="button"
                                onClick={() => setUrlEditorId(null)}
                                className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                                aria-label="إغلاق محرر الرابط"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        )}
                      </td>

                      {/* INLINE NAME CELL */}
                      <td className="p-3">
                        <div className="space-y-1.5">
                          <input
                            type="text"
                            value={draft.name_ar}
                            onChange={(e) =>
                              patchDraft(p, prev => ({ ...prev, name_ar: e.target.value }))
                            }
                            aria-label={`اسم المنتج ${p.name_ar}`}
                            className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 focus:border-amber-500 focus:ring-2 focus:ring-amber-200/60 text-xs font-bold text-slate-900 focus:outline-none transition-all"
                          />
                          <div className="flex items-center gap-2 flex-wrap text-[10px] text-slate-500">
                            <span className="font-outfit font-bold text-slate-700">{p.brand}</span>
                            {isHidden && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-800 font-bold">
                                مخفي عن المتجر
                              </span>
                            )}
                            {dirty && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                                تعديل غير محفوظ
                              </span>
                            )}
                          </div>
                          {err && (
                            <p role="alert" className="text-[11px] font-bold text-rose-700">
                              {err}
                            </p>
                          )}
                          {zipWarnings[p.id] && (
                            <p role="status" className="text-[11px] font-bold text-amber-800">
                              {zipWarnings[p.id]}
                            </p>
                          )}
                        </div>
                      </td>

                      {/* INLINE PRICE CELL */}
                      <td className="p-3">
                        <div className="relative flex items-center">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            dir="ltr"
                            value={draft.priceInput}
                            onChange={(e) =>
                              patchDraft(p, prev => ({ ...prev, priceInput: e.target.value }))
                            }
                            aria-label={`سعر المنتج ${p.name_ar}`}
                            className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 focus:border-amber-500 focus:ring-2 focus:ring-amber-200/60 text-xs font-extrabold font-outfit text-amber-800 focus:outline-none transition-all"
                          />
                        </div>
                      </td>

                      {/* SAVE + FULL EDIT + QUICK ICONS CELL */}
                      <td className="p-3">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleSaveOne(p)}
                            disabled={!dirty}
                            className={`px-3 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1 transition-all ${
                              justSaved
                                ? 'bg-emerald-600 text-white shadow-xs'
                                : dirty
                                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm ring-2 ring-emerald-200 cursor-pointer'
                                  : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-default'
                            }`}
                          >
                            {justSaved ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>تم الحفظ</span>
                              </>
                            ) : (
                              <>
                                <Save className="w-3.5 h-3.5" />
                                <span>حفظ</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => onFullEdit(p)}
                            className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                            title="فتح صفحة التعديل الكامل لباقي التفاصيل"
                          >
                            <Edit className="w-3.5 h-3.5" />
                            <span>تعديل كامل</span>
                          </button>

                          {onDownloadZip && (
                            <button
                              type="button"
                              onClick={() => { void handleDownloadProductZip(p); }}
                              disabled={downloadingZipId === p.id}
                              aria-label={`تنزيل ملف مضغوط للمنتج ${p.name_ar}`}
                              className={`px-2.5 py-2 rounded-xl border text-xs font-extrabold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-60 ${
                                zipDoneIds[p.id]
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                                  : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300'
                              }`}
                              title="تنزيل ملف مضغوط (ZIP) بكل الصور + ملف إكسيل (Excel .xlsx) بكل تفاصيل المنتج"
                            >
                              {downloadingZipId === p.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : zipDoneIds[p.id] ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <FileArchive className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {downloadingZipId === p.id
                                  ? 'جاري...'
                                  : zipDoneIds[p.id]
                                    ? 'تم'
                                    : 'ZIP'}
                              </span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onToggleVisibility(p.id, isHidden)}
                            className={`p-2 rounded-xl border transition-colors cursor-pointer ${
                              !isHidden
                                ? 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 border-emerald-500/30'
                                : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 border-amber-500/30'
                            }`}
                            title={!isHidden ? 'ظاهر في المتجر (انقر للإخفاء)' : 'مخفي عن العملاء (انقر للإظهار)'}
                          >
                            {!isHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                          </button>

                          <button
                            type="button"
                            onClick={() => onToggleFeatured(p.id)}
                            className={`p-2 rounded-xl transition-colors cursor-pointer ${
                              isPinned
                                ? 'bg-amber-500/20 text-amber-700 border border-amber-500/30'
                                : 'bg-slate-100 hover:bg-slate-200 text-slate-400 hover:text-amber-600'
                            }`}
                            title={isPinned ? 'مثبت في الصفحة الرئيسية' : 'تثبيت في الصفحة الرئيسية'}
                          >
                            <Star className={`w-3.5 h-3.5 ${isPinned ? 'fill-amber-500 text-amber-600' : ''}`} />
                          </button>

                          <button
                            type="button"
                            onClick={() => onDuplicate(p.id)}
                            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-amber-700 cursor-pointer"
                            title="تكرار المنتج"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => onDelete(p)}
                            className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 cursor-pointer"
                            title="حذف المنتج"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* OPTION 2: SQUARE CARDS GRID VIEW (Prominent Image + Inline Name/Price/Image + Save + Full Edit) */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {pageProducts.map((p) => {
            const draft = getDraft(p);
            const dirty = isDraftDirty(p, drafts[p.id]);
            const isSelected = selectedIdSet.has(p.id);
            const justSaved = Boolean(savedIds[p.id]);
            const err = rowErrors[p.id];
            const isHidden = p.is_active === false;
            const isPinned = homepageFeaturedIds.includes(p.id);
            const primaryRaw = draft.images[0] || '/product-placeholder.svg';
            const primarySrc = getOptimizedImageUrl(primaryRaw, 'card');

            return (
              <div
                key={p.id}
                className={`rounded-3xl bg-white border overflow-hidden shadow-md flex flex-col transition-all ${
                  isSelected
                    ? 'border-amber-500 ring-2 ring-amber-400/80 bg-amber-50/20'
                    : dirty
                      ? 'border-amber-400 ring-2 ring-amber-200/70'
                      : isHidden
                        ? 'border-slate-200 opacity-85'
                        : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                {/* Prominent Square Image */}
                <div className="relative aspect-square bg-slate-100 overflow-hidden group">
                  <button
                    type="button"
                    onClick={() => onShowInfo(p)}
                    className="w-full h-full block cursor-pointer"
                    title="معاينة تفاصيل المنتج"
                  >
                    <img
                      src={primarySrc}
                      alt={draft.name_ar}
                      className="w-full h-full object-contain bg-white p-2 transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  </button>

                  {/* Top Badges & Multi-Select Checkbox */}
                  <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 flex-wrap">
                    <label
                      className={`p-1 rounded-lg border shadow-xs flex items-center justify-center cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-amber-500 border-amber-600'
                          : 'bg-white/95 border-slate-300 hover:border-amber-400'
                      }`}
                      title={`تحديد ${p.name_ar}`}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectOne(p.id)}
                        aria-label={`تحديد ${p.name_ar}`}
                        className="w-3.5 h-3.5 accent-amber-600 cursor-pointer"
                      />
                    </label>
                    <span className="px-2 py-0.5 rounded-full bg-white/95 border border-slate-200 text-[10px] font-bold text-slate-700 font-outfit shadow-xs flex items-center gap-1">
                      <ImageIcon className="w-3 h-3 text-amber-600" />
                      <span>{draft.images.length}</span>
                    </span>
                    {isHidden && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-500 text-black text-[10px] font-extrabold shadow-xs">
                        مخفي
                      </span>
                    )}
                    {dirty && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-extrabold shadow-xs">
                        مُعدّل
                      </span>
                    )}
                  </div>

                  {/* Quick Top-Left Action Icons */}
                  <div className="absolute top-2.5 left-2.5 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onToggleVisibility(p.id, isHidden)}
                      className={`p-1.5 rounded-full border bg-white/95 shadow-xs transition-colors cursor-pointer ${
                        !isHidden
                          ? 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                          : 'text-amber-700 border-amber-300 hover:bg-amber-50'
                      }`}
                      title={!isHidden ? 'ظاهر في المتجر (انقر للإخفاء)' : 'مخفي عن العملاء (انقر للإظهار)'}
                    >
                      {!isHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(p)}
                      className="p-1.5 rounded-full bg-white/95 border border-rose-200 text-rose-700 hover:bg-rose-50 shadow-xs transition-colors cursor-pointer"
                      title="حذف المنتج"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Quick Image Replacement Controls Bar */}
                  <div className="absolute inset-x-2.5 bottom-2.5 flex items-center gap-1.5">
                    <label
                      className="flex-1 py-1.5 px-2.5 rounded-xl bg-slate-900/85 hover:bg-slate-900 text-white text-[11px] font-bold flex items-center justify-center gap-1 backdrop-blur-xs cursor-pointer transition-colors"
                      title="رفع صورة جديدة من الجهاز"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>تغيير الصورة</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => handleInlineImageUpload(p, e)}
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => openUrlEditor(p)}
                      className={`py-1.5 px-2.5 rounded-xl text-[11px] font-bold flex items-center gap-1 backdrop-blur-xs transition-colors cursor-pointer ${
                        urlEditorId === p.id
                          ? 'bg-amber-500 text-black'
                          : 'bg-white/95 hover:bg-amber-100 text-slate-800 border border-slate-200'
                      }`}
                      title="تعديل رابط الصورة"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>رابط</span>
                    </button>
                  </div>
                </div>

                {/* Inline URL Editor (when toggled) */}
                {urlEditorId === p.id && (
                  <div className="px-3.5 pt-3 space-y-1.5">
                    <input
                      type="url"
                      dir="ltr"
                      value={urlInputValue}
                      onChange={(e) => setUrlInputValue(e.target.value)}
                      placeholder="https://..."
                      aria-label="رابط الصورة الرئيسية"
                      className="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-amber-300 text-[11px] font-outfit text-slate-900 focus:outline-none focus:border-amber-500"
                    />
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => applyPrimaryImageUrl(p)}
                        className="flex-1 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-[11px] font-extrabold cursor-pointer"
                      >
                        تطبيق الرابط
                      </button>
                      <button
                        type="button"
                        onClick={() => setUrlEditorId(null)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                )}

                {/* Card Inline Editable Body */}
                <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-[10px] font-bold text-slate-500">
                      <span className="font-outfit text-slate-700">{p.brand}</span>
                      <span>{p.stock > 0 ? `المخزون: ${p.stock}` : 'نفد المخزون'}</span>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1">
                        اسم المنتج
                      </label>
                      <input
                        type="text"
                        value={draft.name_ar}
                        onChange={(e) =>
                          patchDraft(p, prev => ({ ...prev, name_ar: e.target.value }))
                        }
                        aria-label={`اسم المنتج ${p.name_ar}`}
                        className="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-200/60 text-xs font-bold text-slate-900 focus:outline-none transition-all"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1">
                        السعر (ج.م)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        dir="ltr"
                        value={draft.priceInput}
                        onChange={(e) =>
                          patchDraft(p, prev => ({ ...prev, priceInput: e.target.value }))
                        }
                        aria-label={`سعر المنتج ${p.name_ar}`}
                        className="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-amber-500 focus:ring-2 focus:ring-amber-200/60 text-sm font-black font-outfit text-amber-800 focus:outline-none transition-all"
                      />
                    </div>

                    {err && (
                      <p role="alert" className="text-[11px] font-bold text-rose-700">
                        {err}
                      </p>
                    )}
                    {zipWarnings[p.id] && (
                      <p role="status" className="text-[11px] font-bold text-amber-800">
                        {zipWarnings[p.id]}
                      </p>
                    )}
                  </div>

                  {/* Card Footer: Save + Full Edit + Download ZIP */}
                  <div className="flex items-center flex-wrap gap-1.5 pt-1 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => handleSaveOne(p)}
                      disabled={!dirty}
                      className={`flex-1 min-w-[72px] py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                        justSaved
                          ? 'bg-emerald-600 text-white'
                          : dirty
                            ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm ring-2 ring-emerald-200 cursor-pointer'
                            : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-default'
                      }`}
                    >
                      {justSaved ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>تم الحفظ</span>
                        </>
                      ) : (
                        <>
                          <Save className="w-3.5 h-3.5" />
                          <span>حفظ</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onFullEdit(p)}
                      className="py-2 px-2.5 rounded-xl bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                      title="فتح صفحة التعديل الكامل لباقي التفاصيل"
                    >
                      <Edit className="w-3.5 h-3.5" />
                      <span>التفاصيل</span>
                    </button>

                    {onDownloadZip && (
                      <button
                        type="button"
                        onClick={() => { void handleDownloadProductZip(p); }}
                        disabled={downloadingZipId === p.id}
                        aria-label={`تنزيل ملف مضغوط للمنتج ${p.name_ar}`}
                        className={`py-2 px-2.5 rounded-xl border text-xs font-extrabold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-60 ${
                          zipDoneIds[p.id]
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                            : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300'
                        }`}
                        title="تنزيل ملف مضغوط (ZIP) بكل الصور + ملف إكسيل (Excel .xlsx) بكل تفاصيل المنتج"
                      >
                        {downloadingZipId === p.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : zipDoneIds[p.id] ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <FileArchive className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {downloadingZipId === p.id
                            ? '...'
                            : zipDoneIds[p.id]
                              ? 'تم'
                              : 'ZIP'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onToggleFeatured(p.id)}
                      className={`p-2 rounded-xl border transition-colors cursor-pointer ${
                        isPinned
                          ? 'bg-amber-500/20 text-amber-700 border-amber-500/30'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-400 border-slate-200 hover:text-amber-600'
                      }`}
                      title={isPinned ? 'مثبت في الصفحة الرئيسية' : 'تثبيت في الصفحة الرئيسية'}
                    >
                      <Star className={`w-3.5 h-3.5 ${isPinned ? 'fill-amber-500 text-amber-600' : ''}`} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Pagination page={page} pages={totalPages} onChange={setPage} language="ar" />

      {/* BULK EDIT MODAL */}
      {isBulkModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="تعديل جماعي للمنتجات المحددة"
            className="relative w-full max-w-2xl bg-white border border-slate-200 rounded-3xl p-6 text-slate-900 shadow-2xl space-y-5 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                  <SlidersHorizontal className="w-5 h-5 text-amber-600" />
                  <span>تعديل جماعي على {selectedProducts.length || selectedIds.length} منتج</span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  اختر الخاصية المطلوب تغييرها، وسيتم تطبيق التعديل على جميع المنتجات المحددة دفعة واحدة.
                </p>
              </div>
              <button
                type="button"
                disabled={isApplyingBulk}
                onClick={() => setIsBulkModalOpen(false)}
                className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer disabled:opacity-50"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleApplyBulkUpdate} className="space-y-5 text-xs">
              {/* Step 1: Feature Tabs */}
              <div className="space-y-2">
                <label className="block font-extrabold text-slate-700">1. اختر الخاصية المطلوب تعديلها:</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(
                    [
                      ['price', 'السعر (ج.م)'],
                      ['warranty_months', 'فترة الضمان (شهور)'],
                      ['original_price', 'السعر قبل الخصم'],
                      ['stock', 'المخزون (الكمية)'],
                      ['category', 'القسم'],
                      ['brand', 'الماركة'],
                      ['condition', 'حالة الجهاز'],
                      ['is_active', 'حالة الظهور'],
                      ['is_featured', 'اختيار جو ستور']
                    ] as [BulkEditField, string][]
                  ).map(([fieldKey, label]) => (
                    <button
                      key={fieldKey}
                      type="button"
                      onClick={() => {
                        setBulkField(fieldKey);
                        setBulkError('');
                      }}
                      className={`px-3 py-2 rounded-xl font-extrabold border text-start transition-all cursor-pointer ${
                        bulkField === fieldKey
                          ? 'bg-amber-500 text-black border-amber-500 shadow-xs'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Step 2: Field-Specific Value Input */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                {bulkField === 'price' && (
                  <>
                    <label className="block font-extrabold text-slate-800">2. طريقة تعديل السعر:</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          ['set', 'تعيين سعر ثابت'],
                          ['percent', 'نسبة مئوية (%)'],
                          ['delta', 'زيادة / خصم (ج.م)']
                        ] as [BulkPriceMode, string][]
                      ).map(([m, label]) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setBulkPriceMode(m)}
                          className={`py-2 px-2.5 rounded-xl font-bold border transition-all cursor-pointer ${
                            bulkPriceMode === m
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <input
                      type="number"
                      step="any"
                      dir="ltr"
                      value={bulkPriceInput}
                      onChange={(e) => setBulkPriceInput(e.target.value)}
                      placeholder={
                        bulkPriceMode === 'set'
                          ? 'مثال: 350'
                          : bulkPriceMode === 'percent'
                            ? 'مثال: 10 للزيادة أو -15 للخصم'
                            : 'مثال: 50 للزيادة أو -25 للخصم'
                      }
                      className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-sm font-outfit font-bold text-slate-900 focus:outline-none focus:border-amber-500"
                    />
                  </>
                )}

                {bulkField === 'warranty_months' && (
                  <>
                    <label className="block font-extrabold text-slate-800">2. فترة الضمان الجديدة (بالشهور):</label>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { val: '0', label: 'بدون ضمان (0)' },
                        { val: '3', label: '3 شهور' },
                        { val: '6', label: '6 شهور' },
                        { val: '12', label: '12 شهر' },
                        { val: '18', label: '18 شهر' },
                        { val: '24', label: '24 شهر' }
                      ].map((preset) => (
                        <button
                          key={preset.val}
                          type="button"
                          onClick={() => setBulkWarrantyInput(preset.val)}
                          className={`px-3 py-1.5 rounded-xl font-bold border transition-all cursor-pointer ${
                            bulkWarrantyInput === preset.val
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-emerald-50'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={120}
                      dir="ltr"
                      value={bulkWarrantyInput}
                      onChange={(e) => setBulkWarrantyInput(e.target.value)}
                      placeholder="0 = بدون ضمان"
                      className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-sm font-outfit font-bold text-slate-900 focus:outline-none focus:border-amber-500"
                    />
                    <p className="text-[11px] text-slate-500">
                      ملاحظة: اختيار 0 يزيل الضمان نهائيًا من كل المنتجات المحددة ولا يظهر عليها أي ضمان.
                    </p>
                  </>
                )}

                {bulkField === 'original_price' && (
                  <>
                    <label className="block font-extrabold text-slate-800">2. السعر قبل الخصم:</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setBulkOrigPriceMode('set')}
                        className={`py-2 px-3 rounded-xl font-bold border cursor-pointer ${
                          bulkOrigPriceMode === 'set' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        تعيين السعر قبل الخصم
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkOrigPriceMode('clear')}
                        className={`py-2 px-3 rounded-xl font-bold border cursor-pointer ${
                          bulkOrigPriceMode === 'clear' ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        إزالة السعر قبل الخصم
                      </button>
                    </div>
                    {bulkOrigPriceMode === 'set' && (
                      <input
                        type="number"
                        min={0}
                        step="any"
                        dir="ltr"
                        value={bulkOrigPriceInput}
                        onChange={(e) => setBulkOrigPriceInput(e.target.value)}
                        placeholder="مثال: 450"
                        className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-sm font-outfit font-bold text-slate-900 focus:outline-none focus:border-amber-500"
                      />
                    )}
                  </>
                )}

                {bulkField === 'stock' && (
                  <>
                    <label className="block font-extrabold text-slate-800">2. تعديل المخزون:</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setBulkStockMode('set')}
                        className={`py-2 px-3 rounded-xl font-bold border cursor-pointer ${
                          bulkStockMode === 'set' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        تعيين كمية ثابتة
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkStockMode('delta')}
                        className={`py-2 px-3 rounded-xl font-bold border cursor-pointer ${
                          bulkStockMode === 'delta' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        إضافة / إنقاص كمية
                      </button>
                    </div>
                    <input
                      type="number"
                      step={1}
                      dir="ltr"
                      value={bulkStockInput}
                      onChange={(e) => setBulkStockInput(e.target.value)}
                      placeholder={bulkStockMode === 'set' ? 'مثال: 10' : 'مثال: 5 أو -2'}
                      className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-sm font-outfit font-bold text-slate-900 focus:outline-none focus:border-amber-500"
                    />
                  </>
                )}

                {bulkField === 'category' && (
                  <>
                    <label className="block font-extrabold text-slate-800">2. القسم الجديد:</label>
                    <select
                      value={bulkCategory}
                      onChange={(e) => setBulkCategory(e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-bold text-slate-900 focus:outline-none focus:border-amber-500"
                    >
                      {(categories.length > 0
                        ? categories
                        : [
                            { key: 'smartphones', name_ar: 'هواتف ذكية' },
                            { key: 'chargers_cables', name_ar: 'شواحن وكابلات' },
                            { key: 'powerbanks', name_ar: 'باور بانك' },
                            { key: 'audio', name_ar: 'سماعات وصوتيات' },
                            { key: 'cases_protection', name_ar: 'جرابات وحماية' },
                            { key: 'accessories', name_ar: 'إكسسوارات' }
                          ]
                      ).map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.name_ar}
                        </option>
                      ))}
                    </select>
                  </>
                )}

                {bulkField === 'brand' && (
                  <>
                    <label className="block font-extrabold text-slate-800">2. اسم الماركة الجديد:</label>
                    <input
                      type="text"
                      value={bulkBrand}
                      onChange={(e) => setBulkBrand(e.target.value)}
                      placeholder="مثال: ONMUST أو Anker (اتركه فارغاً للمسح)"
                      className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-bold text-slate-900 focus:outline-none focus:border-amber-500"
                    />
                  </>
                )}

                {bulkField === 'condition' && (
                  <>
                    <label className="block font-extrabold text-slate-800">2. حالة الجهاز:</label>
                    <select
                      value={bulkCondition}
                      onChange={(e) => setBulkCondition(e.target.value as ProductCondition)}
                      className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-bold text-slate-900 focus:outline-none focus:border-amber-500"
                    >
                      <option value="">بدون تحديد</option>
                      <option value="brand_new">جديد متبرشم (Brand New)</option>
                      <option value="mint">كسر زيرو ممتاز (Mint)</option>
                      <option value="used_good">استعمال خفيف (Used Good)</option>
                    </select>
                  </>
                )}

                {bulkField === 'is_active' && (
                  <>
                    <label className="block font-extrabold text-slate-800">2. حالة الظهور في المتجر:</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setBulkIsActive(true)}
                        className={`py-2.5 px-3 rounded-xl font-bold border flex items-center justify-center gap-1.5 cursor-pointer ${
                          bulkIsActive ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        <Eye className="w-4 h-4" />
                        <span>إظهار للعملاء</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkIsActive(false)}
                        className={`py-2.5 px-3 rounded-xl font-bold border flex items-center justify-center gap-1.5 cursor-pointer ${
                          !bulkIsActive ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        <EyeOff className="w-4 h-4" />
                        <span>إخفاء عن العملاء</span>
                      </button>
                    </div>
                  </>
                )}

                {bulkField === 'is_featured' && (
                  <>
                    <label className="block font-extrabold text-slate-800">2. تمييز «اختيار جو ستور»:</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setBulkIsFeatured(true)}
                        className={`py-2.5 px-3 rounded-xl font-bold border flex items-center justify-center gap-1.5 cursor-pointer ${
                          bulkIsFeatured ? 'bg-amber-500 text-black border-amber-500' : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        <Sparkles className="w-4 h-4" />
                        <span>تفعيل التمييز</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkIsFeatured(false)}
                        className={`py-2.5 px-3 rounded-xl font-bold border cursor-pointer ${
                          !bulkIsFeatured ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        إلغاء التمييز
                      </button>
                    </div>
                  </>
                )}
              </div>

              {/* Step 3: Live Before -> After Preview */}
              {validatedBulkPatch?.valid && selectedProducts.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-2">
                  <div className="text-[11px] font-extrabold text-amber-900">
                    معاينة التغيير قبل التطبيق ({Math.min(4, selectedProducts.length)} من {selectedProducts.length}):
                  </div>
                  <div className="space-y-1.5">
                    {selectedProducts.slice(0, 4).map((prod) => {
                      const next = applyBulkPatchToProduct(prod, validatedBulkPatch.patch);
                      const beforeLabel =
                        bulkField === 'price'
                          ? `${prod.price} ج.م`
                          : bulkField === 'warranty_months'
                            ? `${prod.warranty_months || 0} شهر`
                            : bulkField === 'original_price'
                              ? prod.original_price ? `${prod.original_price} ج.م` : 'بدون'
                              : bulkField === 'stock'
                                ? `${prod.stock} قطعة`
                                : bulkField === 'category'
                                  ? prod.category
                                  : bulkField === 'brand'
                                    ? prod.brand || '—'
                                    : bulkField === 'condition'
                                      ? prod.condition || 'غير محدد'
                                      : bulkField === 'is_active'
                                        ? (prod.is_active === false ? 'مخفي' : 'ظاهر')
                                        : (prod.is_featured ? 'مميز' : 'عادي');
                      const afterLabel =
                        bulkField === 'price'
                          ? `${next.price} ج.م`
                          : bulkField === 'warranty_months'
                            ? (next.warranty_months > 0 ? `${next.warranty_months} شهر` : 'بدون ضمان')
                            : bulkField === 'original_price'
                              ? next.original_price ? `${next.original_price} ج.م` : 'بدون'
                              : bulkField === 'stock'
                                ? `${next.stock} قطعة`
                                : bulkField === 'category'
                                  ? next.category
                                  : bulkField === 'brand'
                                    ? next.brand || '—'
                                    : bulkField === 'condition'
                                      ? next.condition || 'غير محدد'
                                      : bulkField === 'is_active'
                                        ? (next.is_active === false ? 'مخفي' : 'ظاهر')
                                        : (next.is_featured ? 'مميز' : 'عادي');
                      return (
                        <div key={prod.id} className="flex items-center justify-between gap-2 text-[11px] bg-white px-2.5 py-1.5 rounded-xl border border-amber-200/70">
                          <span className="font-bold text-slate-800 truncate max-w-[50%]">{prod.name_ar}</span>
                          <span className="font-outfit font-bold text-slate-500 flex items-center gap-1.5">
                            <span>{beforeLabel}</span>
                            <span className="text-amber-600">←</span>
                            <strong className="text-emerald-700">{afterLabel}</strong>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {bulkError && (
                <p role="alert" className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold">
                  {bulkError}
                </p>
              )}

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isApplyingBulk}
                  onClick={() => setIsBulkModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer disabled:opacity-50"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isApplyingBulk || !onBulkUpdate}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black font-extrabold flex items-center gap-2 shadow-glow-gold cursor-pointer"
                >
                  {isApplyingBulk ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>جاري التطبيق...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      <span>تطبيق على {selectedProducts.length || selectedIds.length} منتج</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
