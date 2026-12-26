import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileArchive,
  Filter,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  X
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useLanguage } from '../../context/LanguageContext';
import { neonDb } from '../../services/neonDb';
import { CATEGORY_LABEL_MAP, getCategoryLabel, STORE_CATEGORIES } from '../../utils/categories';
import { Pagination } from '../../components/Pagination';
import type { CategoryKey, ProductCondition, ScrapedCatalogSummary, ScrapedProduct } from '../../types';
import type { ProductExportSelection } from '../../utils/productExportZip';

const SITE_META: Record<string, { label: string; domain: string; badgeClass: string }> = {
  hainoteko: { label: 'Haino Teko', domain: 'hainoteko.com', badgeClass: 'bg-sky-100 text-sky-900 border-sky-200' },
  elmaktabatech: { label: 'المكتبة تك', domain: 'elmaktabatech.com', badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-200' },
  anker: { label: 'Anker Official', domain: 'anker.com', badgeClass: 'bg-cyan-100 text-cyan-900 border-cyan-200' },
  oraimo: { label: 'Oraimo Egypt', domain: 'eg.oraimo.com', badgeClass: 'bg-lime-100 text-lime-900 border-lime-200' },
  zoka: { label: 'Zoka Sounds', domain: 'zoka.co/collections/sounds', badgeClass: 'bg-violet-100 text-violet-900 border-violet-200' },
  amazon_eg: { label: 'Amazon Egypt', domain: 'amazon.eg', badgeClass: 'bg-orange-100 text-orange-900 border-orange-200' },
  eloroby: { label: 'إيلوروبي (Eloroby)', domain: 'eloroby.com', badgeClass: 'bg-rose-100 text-rose-900 border-rose-200' },
  etisal: { label: 'اتصال ستور', domain: 'etisalstore.com', badgeClass: 'bg-indigo-100 text-indigo-900 border-indigo-200' },
  elshennawy: { label: 'الشناوي (ElShennawy)', domain: 'elshennawy.com', badgeClass: 'bg-teal-100 text-teal-900 border-teal-200' },
  targetstoreg: { label: 'تارجت ستور (Target)', domain: 'targetstoreg.com', badgeClass: 'bg-red-100 text-red-900 border-red-200' },
  kimostore: { label: 'كيمو ستور (Kimo)', domain: 'kimostore.net', badgeClass: 'bg-amber-100 text-amber-900 border-amber-200' },
  vontx: { label: 'فونتكس (Vontx)', domain: 'vontx.com', badgeClass: 'bg-fuchsia-100 text-fuchsia-900 border-fuchsia-200' },
  juomla: { label: 'جملة (Juomla)', domain: 'juomla.net/en', badgeClass: 'bg-pink-100 text-pink-900 border-pink-200' },
  shiftstore: { label: 'شيفت ستور (Plokama)', domain: 'shiftstore-eg.com', badgeClass: 'bg-purple-100 text-purple-900 border-purple-200' },
  hardwaremarket: { label: 'هاردوير ماركت', domain: 'hardwaremarket.net', badgeClass: 'bg-blue-100 text-blue-900 border-blue-200' },
  handasia: { label: 'هندسية (Handasia)', domain: 'handasia.net', badgeClass: 'bg-yellow-100 text-yellow-900 border-yellow-200' },
  three_egypt: { label: 'ثري إيجيبت (3 Egypt)', domain: 'three-egypt.com', badgeClass: 'bg-green-100 text-green-900 border-green-200' },
  makerselectronics: { label: 'ميكرز إلكترونكس', domain: 'makerselectronics.com', badgeClass: 'bg-slate-100 text-slate-900 border-slate-300' },
  raneen: { label: 'رنين (Raneen)', domain: 'raneen.com', badgeClass: 'bg-sky-100 text-sky-900 border-sky-300' },
  '3rafoty': { label: 'عرفوتي (3rafoty)', domain: '3rafoty.com', badgeClass: 'bg-stone-100 text-stone-900 border-stone-300' }
};

const STATUS_LABELS: Record<string, { label: string; badgeClass: string }> = {
  pending: { label: 'جاهز للاعتماد', badgeClass: 'bg-amber-100 text-amber-900 border-amber-300' },
  already_in_store: { label: 'موجود في المتجر', badgeClass: 'bg-blue-100 text-blue-900 border-blue-300' },
  approved: { label: 'تمت إضافته لجو ستور', badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
  ignored: { label: 'مؤرشف / مستبعد', badgeClass: 'bg-slate-200 text-slate-700 border-slate-300' }
};

const PAGE_SIZE = 24;

export const ScrapedCatalogPanel: React.FC = () => {
  const { products, refreshCatalog, settings } = useStore();
  const { formatPrice } = useLanguage();

  const [items, setItems] = useState<ScrapedProduct[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<ScrapedCatalogSummary>({
    total: 0,
    by_site: [],
    by_status: {},
    brands: [],
    categories: []
  });
  const [loading, setLoading] = useState(true);
  const [refreshingMatches, setRefreshingMatches] = useState(false);
  const [downloadingZipId, setDownloadingZipId] = useState<string | null>(null);
  const [zipDoneIds, setZipDoneIds] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Filters
  const [sourceSite, setSourceSite] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [brandFilter, setBrandFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [minImages, setMinImages] = useState<number>(0);
  const [searchInput, setSearchInput] = useState('');
  const [searchDebounced, setSearchDebounced] = useState('');
  const [page, setPage] = useState(1);

  // Modals
  const [inspectItem, setInspectItem] = useState<ScrapedProduct | null>(null);
  const [inspectImgIdx, setInspectImgIdx] = useState(0);

  const [approveTarget, setApproveTarget] = useState<ScrapedProduct | null>(null);
  const [approveSaving, setApproveSaving] = useState(false);
  const [approveError, setApproveError] = useState('');
  const [approveForm, setApproveForm] = useState({
    name_ar: '',
    name_en: '',
    brand: '',
    category: 'accessories' as CategoryKey,
    condition: 'brand_new' as ProductCondition,
    price: '',
    original_price: '',
    cost_price: '',
    stock: '5',
    warranty_months: '12',
    is_active: true,
    is_featured: false,
    images: [] as string[],
    description_ar: '',
    description_en: '',
    featuresText: '',
    specsText: '{}'
  });

  const [syncTarget, setSyncTarget] = useState<ScrapedProduct | null>(null);
  const [syncProductId, setSyncProductId] = useState('');
  const [syncProductSearch, setSyncProductSearch] = useState('');
  const [syncMode, setSyncMode] = useState<'merge_images' | 'replace_images'>('merge_images');
  const [syncSpecs, setSyncSpecs] = useState(true);
  const [syncFeatures, setSyncFeatures] = useState(true);
  const [syncDescription, setSyncDescription] = useState(false);
  const [syncSaving, setSyncSaving] = useState(false);

  const [zipTarget, setZipTarget] = useState<ScrapedProduct | null>(null);
  const [zipSelectedImages, setZipSelectedImages] = useState<string[]>([]);
  const [zipConvertWebp, setZipConvertWebp] = useState(true);
  const [zipError, setZipError] = useState('');
  const [zipOptions, setZipOptions] = useState<Required<ProductExportSelection>>({
    includeDescriptionAr: true,
    includeDescriptionEn: true,
    includeFeatures: true,
    includeSpecs: true,
    includeVariants: true,
    includeBanners: true,
    includePricingAndStock: true,
    includeWarningsAndSource: true
  });

  const allCategoryOptions = useMemo(() => {
    const custom = Array.isArray(settings.custom_categories) ? settings.custom_categories : [];
    const seen = new Set<string>();
    const list: { key: string; label: string }[] = [];
    for (const c of [...STORE_CATEGORIES, ...custom]) {
      if (c?.key && !seen.has(c.key)) {
        seen.add(c.key);
        list.push({ key: c.key, label: c.name_ar });
      }
    }
    for (const [k, v] of Object.entries(CATEGORY_LABEL_MAP)) {
      if (k !== 'all' && !seen.has(k)) {
        seen.add(k);
        list.push({ key: k, label: v.ar });
      }
    }
    return list;
  }, [settings.custom_categories]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchDebounced(searchInput.trim());
      setPage(1);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [sourceSite, statusFilter, brandFilter, categoryFilter, minImages]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await neonDb.getScrapedProducts({
        sourceSite,
        status: statusFilter,
        brand: brandFilter,
        category: categoryFilter,
        search: searchDebounced,
        minImages,
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE
      });
      setItems(res.items || []);
      setTotal(res.total || 0);
      if (res.summary) setSummary(res.summary);
    } finally {
      setLoading(false);
    }
  }, [sourceSite, statusFilter, brandFilter, categoryFilter, searchDebounced, minImages, page]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openZipModal = (item: ScrapedProduct) => {
    const uniqueImages = Array.from(new Set((item.images || []).filter(Boolean)));
    const hasBanners = Boolean(item.extra_data?.feature_banners?.length);
    setZipError('');
    setZipTarget(item);
    setZipSelectedImages(uniqueImages);
    setZipConvertWebp(true);
    setZipOptions({
      includeDescriptionAr: true,
      includeDescriptionEn: true,
      includeFeatures: true,
      includeSpecs: true,
      includeVariants: true,
      includeBanners: hasBanners,
      includePricingAndStock: true,
      includeWarningsAndSource: true
    });
  };

  const handleToggleZipImage = (url: string) => {
    setZipSelectedImages(prev =>
      prev.includes(url) ? prev.filter(u => u !== url) : [...prev, url]
    );
  };

  const handleMakePrimaryZipImage = (url: string) => {
    setZipSelectedImages(prev => [url, ...prev.filter(u => u !== url)]);
  };

  const handleConfirmZipDownload = async () => {
    if (!zipTarget || downloadingZipId === zipTarget.id) return;
    const item = zipTarget;
    setZipError('');
    setDownloadingZipId(item.id);
    setNotice(null);
    try {
      const { downloadProductZip, scrapedProductToExportProduct } = await import('../../utils/productExportZip');
      const filteredItem: ScrapedProduct = {
        ...item,
        images: [...zipSelectedImages]
      };
      const result = await downloadProductZip(scrapedProductToExportProduct(filteredItem), {
        storeOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
        fetchExternalImage: (id, url) => neonDb.fetchProductImageForExport(id, url, 'scraped_products'),
        convertWebpToJpeg: zipConvertWebp,
        detailsFormat: 'xlsx',
        selection: zipOptions
      });
      setZipDoneIds(prev => ({ ...prev, [item.id]: true }));
      window.setTimeout(() => {
        setZipDoneIds(prev => {
          if (!prev[item.id]) return prev;
          const next = { ...prev };
          delete next[item.id];
          return next;
        });
      }, 2500);
      setZipTarget(null);
      if (result.failedImages?.length) {
        setNotice({
          type: 'error',
          text: `تم تنزيل "${result.zipFileName}" (${result.imageCount} صورة${result.bannerCount ? ` + ${result.bannerCount} بانر` : ''} + product-details.xlsx)، وتعذر تحميل ${result.failedImages.length} صورة خارجية — راجع ورقة "الصور والبانرات" داخل ملف الإكسيل.`
        });
      } else {
        setNotice({
          type: 'success',
          text: `تم تنزيل "${result.zipFileName}" (${result.imageCount} صورة${result.bannerCount ? ` + ${result.bannerCount} بانر` : ''} + ملف إكسيل product-details.xlsx) بنجاح ✅`
        });
      }
    } catch (err: any) {
      const msg = err?.message || 'تعذر تجهيز ملف ZIP لهذا المنتج.';
      setZipError(msg);
      setNotice({ type: 'error', text: msg });
    } finally {
      setDownloadingZipId(prev => (prev === item.id ? null : prev));
    }
  };

  const handleRefreshMatches = async () => {
    setRefreshingMatches(true);
    setNotice(null);
    try {
      const res = await neonDb.refreshScrapedStoreMatches();
      setNotice({
        type: 'success',
        text: `تمت مطابقة ${res.checked} منتج مسحوب مع كتالوج جو ستور — تم العثور على ${res.matched} منتج موجود بالفعل.`
      });
      await loadData();
    } catch {
      setNotice({ type: 'error', text: 'تعذر تحديث المطابقة الآن.' });
    } finally {
      setRefreshingMatches(false);
    }
  };

  const openApproveModal = (item: ScrapedProduct) => {
    setApproveError('');
    setApproveTarget(item);
    setApproveForm({
      name_ar: item.name_ar || item.name_en,
      name_en: item.name_en || item.name_ar,
      brand: item.brand || 'Generic',
      category: item.suggested_category || 'accessories',
      condition: 'brand_new',
      price: item.source_currency === 'EGP' && item.source_price && item.source_price > 0 ? String(Math.round(item.source_price)) : '',
      original_price: '',
      cost_price: '',
      stock: '5',
      warranty_months: '12',
      is_active: true,
      is_featured: false,
      images: [...(item.images || [])],
      description_ar: item.description_ar || '',
      description_en: item.description_en || '',
      featuresText: (item.features || []).join('\n'),
      specsText: JSON.stringify(item.specs || {}, null, 2)
    });
  };

  const handleToggleApproveImage = (url: string) => {
    setApproveForm(prev => {
      const exists = prev.images.includes(url);
      if (exists) {
        return { ...prev, images: prev.images.filter(u => u !== url) };
      }
      return { ...prev, images: [...prev.images, url] };
    });
  };

  const handleMakePrimaryApproveImage = (url: string) => {
    setApproveForm(prev => ({
      ...prev,
      images: [url, ...prev.images.filter(u => u !== url)]
    }));
  };

  const handleConfirmApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approveTarget) return;
    setApproveError('');

    const priceVal = Number(approveForm.price);
    if (!Number.isFinite(priceVal) || priceVal < 0 || (approveForm.is_active && priceVal <= 0)) {
      setApproveError('أدخل سعر البيع بالجنيه المصري (أكبر من صفر عند تفعيل المنتج).');
      return;
    }

    let parsedSpecs: Record<string, string> = {};
    try {
      const obj = JSON.parse(approveForm.specsText || '{}');
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error();
      for (const [k, v] of Object.entries(obj)) {
        if (k && !k.startsWith('__') && v !== null && v !== undefined && String(v).trim()) {
          parsedSpecs[String(k).trim()] = String(v).trim();
        }
      }
    } catch {
      setApproveError('صيغة المواصفات JSON غير صحيحة. تأكد من كتابتها كـ {"المفتاح": "القيمة"}.');
      return;
    }

    if (approveForm.images.length === 0) {
      setApproveError('اختر صورة واحدة على الأقل للمنتج.');
      return;
    }

    setApproveSaving(true);
    try {
      const res = await neonDb.approveScrapedProduct(approveTarget.id, {
        name_ar: approveForm.name_ar.trim(),
        name_en: approveForm.name_en.trim(),
        brand: approveForm.brand.trim(),
        category: approveForm.category,
        condition: approveForm.condition,
        price: priceVal,
        original_price: approveForm.original_price ? Number(approveForm.original_price) : null,
        cost_price: approveForm.cost_price ? Number(approveForm.cost_price) : null,
        stock: Number(approveForm.stock || 5),
        warranty_months: Number(approveForm.warranty_months || 12),
        is_active: approveForm.is_active,
        is_featured: approveForm.is_featured,
        images: approveForm.images,
        description_ar: approveForm.description_ar.trim(),
        description_en: approveForm.description_en.trim(),
        features: approveForm.featuresText.split('\n').map(s => s.trim()).filter(Boolean),
        specs: parsedSpecs
      });

      if (!res.success) {
        setApproveError(res.error || 'تعذر اعتماد المنتج وإضافته للمتجر.');
        return;
      }

      setApproveTarget(null);
      setNotice({
        type: 'success',
        text: `تم اعتماد "${approveForm.name_ar}" وإضافته إلى منتجات جو ستور بـ ${approveForm.images.length} صورة بسعر ${formatPrice(priceVal)}.`
      });
      refreshCatalog();
      await loadData();
    } finally {
      setApproveSaving(false);
    }
  };

  const openSyncModal = (item: ScrapedProduct) => {
    setSyncTarget(item);
    setSyncProductId(item.matched_product_id || item.approved_product_id || '');
    setSyncProductSearch('');
    setSyncMode('merge_images');
    setSyncSpecs(true);
    setSyncFeatures(true);
    setSyncDescription(false);
  };

  const handleConfirmSync = async () => {
    if (!syncTarget || !syncProductId) return;
    setSyncSaving(true);
    try {
      const res = await neonDb.syncScrapedToExistingProduct(syncTarget.id, syncProductId, {
        mode: syncMode,
        syncSpecs,
        syncFeatures,
        syncDescription
      });
      if (!res.success) {
        setNotice({ type: 'error', text: res.error || 'تعذر مزامنة البيانات.' });
        return;
      }
      setSyncTarget(null);
      setNotice({
        type: 'success',
        text: `تم تحديث المنتج في جو ستور بنجاح — أصبح لديه الآن ${res.imagesCount ?? syncTarget.images.length} صورة كاملة!`
      });
      refreshCatalog();
      await loadData();
    } finally {
      setSyncSaving(false);
    }
  };

  const handleStatusChange = async (item: ScrapedProduct, nextStatus: 'pending' | 'ignored') => {
    const res = await neonDb.updateScrapedProductStatus(item.id, nextStatus);
    if (res.success) {
      await loadData();
    } else {
      setNotice({ type: 'error', text: res.error || 'تعذر تغيير الحالة.' });
    }
  };

  const matchingStoreProducts = useMemo(() => {
    const q = syncProductSearch.trim().toLowerCase();
    const list = q
      ? products.filter(p => `${p.name_ar} ${p.name_en} ${p.brand} ${p.sku || ''} ${p.id}`.toLowerCase().includes(q))
      : products;
    return list.slice(0, 30);
  }, [products, syncProductSearch]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6 font-cairo">
      {/* Banner */}
      <div className="rounded-2xl border border-amber-200 bg-gradient-to-l from-amber-50 via-white to-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-3xl">
          <div className="flex items-center gap-2 text-amber-900 font-black text-base">
            <Globe className="w-5 h-5 text-amber-600" />
            <span>مخزن الويب سكرابينج (كتالوج التجهيز والاعتماد)</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            هنا جميع المنتجات المسحوبة من المصادر والمواقع المربوطة ({Object.keys(SITE_META).length}) بكامل صورها ومواصفاتها ومميزاتها والشركات والأقسام.{' '}
            <strong>لا يتم إدخال أي منتج إلى متجر جو ستور تلقائياً</strong> — يمكنك معاينة الصور الكاملة، ومطابقة الموجود لديك، أو الضغط على{' '}
            <span className="text-amber-800 font-bold">اعتماد وإضافة للمتجر</span> مع تحديد سعر البيع الخاص بك.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefreshMatches}
          disabled={refreshingMatches}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold shadow-xs disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 text-amber-600 ${refreshingMatches ? 'animate-spin' : ''}`} />
          <span>{refreshingMatches ? 'جارٍ مطابقة الكتالوج…' : 'فحص التطابق مع منتجات جو ستور'}</span>
        </button>
      </div>

      {notice && (
        <div
          role="status"
          className={`rounded-2xl border p-3.5 text-xs font-bold flex items-center justify-between gap-3 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="p-1 hover:opacity-70">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Source Site Breakdown Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => setSourceSite('all')}
          className={`text-start rounded-2xl border p-3.5 transition-all ${
            sourceSite === 'all'
              ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-200'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <p className="text-[11px] font-bold text-slate-500">كل المواقع ({Object.keys(SITE_META).length})</p>
          <p className="text-2xl font-black text-slate-900 font-outfit mt-1">{summary.total}</p>
          <p className="text-[10px] text-slate-500 mt-1">
            متاح: {summary.by_status.pending || 0} • موجود: {summary.by_status.already_in_store || 0}
          </p>
        </button>

        {Object.entries(SITE_META).map(([siteKey, meta]) => {
          const stat = summary.by_site.find(s => s.source_site === siteKey);
          const count = stat?.count || 0;
          const active = sourceSite === siteKey;
          return (
            <button
              key={siteKey}
              type="button"
              onClick={() => setSourceSite(active ? 'all' : siteKey)}
              className={`text-start rounded-2xl border p-3.5 transition-all ${
                active
                  ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-200'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-extrabold text-slate-900 truncate">{meta.label}</span>
              </div>
              <p className="text-[10px] text-slate-500 font-outfit truncate">{meta.domain}</p>
              <p className="text-xl font-black text-slate-900 font-outfit mt-1">{count}</p>
              <p className="text-[10px] text-slate-500 mt-0.5">
                جديد: {stat?.pending || 0} • مُعتمد: {stat?.approved || 0}
              </p>
            </button>
          );
        })}
      </div>

      {/* Status Pills + Filter Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { key: 'all', label: `الكل (${summary.total})` },
            { key: 'pending', label: `بانتظار الاعتماد (${summary.by_status.pending || 0})` },
            { key: 'already_in_store', label: `موجود في المتجر (${summary.by_status.already_in_store || 0})` },
            { key: 'approved', label: `تم اعتماده (${summary.by_status.approved || 0})` },
            { key: 'ignored', label: `مؤرشف (${summary.by_status.ignored || 0})` }
          ].map(tab => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                statusFilter === tab.key
                  ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-xs'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={e => setSearchInput(e.target.value)}
              placeholder="ابحث بالاسم العربي أو الإنجليزي أو الموديل أو الماركة أو الكود…"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 ps-3 pe-9 py-2 text-xs text-slate-900 focus:outline-none focus:border-amber-400"
            />
          </div>

          <select
            aria-label="تصفية حسب الشركة"
            value={brandFilter}
            onChange={e => setBrandFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800"
          >
            <option value="all">كل الشركات / البراندات</option>
            {summary.brands.map(b => (
              <option key={b.brand} value={b.brand}>
                {b.brand} ({b.count})
              </option>
            ))}
          </select>

          <select
            aria-label="تصفية حسب القسم"
            value={categoryFilter}
            onChange={e => setCategoryFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800"
          >
            <option value="all">كل الأقسام</option>
            {summary.categories.map(c => (
              <option key={c.category} value={c.category}>
                {getCategoryLabel(c.category, true)} ({c.count})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setMinImages(prev => (prev === 3 ? 0 : 3))}
            className={`inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
              minImages === 3
                ? 'bg-amber-100 border-amber-400 text-amber-900'
                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>صور متعددة (3+ صور)</span>
          </button>
        </div>

        <div className="flex items-center justify-between text-[11px] text-slate-500">
          <span>
            النتائج المعروضة: <strong className="text-slate-900">{total}</strong> منتج (صفحة {page} من {totalPages})
          </span>
          {(sourceSite !== 'all' || statusFilter !== 'all' || brandFilter !== 'all' || categoryFilter !== 'all' || searchDebounced || minImages > 0) && (
            <button
              type="button"
              onClick={() => {
                setSourceSite('all');
                setStatusFilter('all');
                setBrandFilter('all');
                setCategoryFilter('all');
                setMinImages(0);
                setSearchInput('');
                setSearchDebounced('');
              }}
              className="text-amber-700 hover:underline font-bold"
            >
              إعادة ضبط الفلاتر
            </button>
          )}
        </div>
      </div>

      {/* Product Grid */}
      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500 font-bold">
          جارٍ تحميل المنتجات المسحوبة…
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center space-y-2">
          <p className="text-base font-black text-slate-800">لا توجد منتجات مطابقة للتصفية الحالية</p>
          <p className="text-xs text-slate-500">جرّب تغيير الفلاتر أو البحث بكلمة أخرى.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {items.map(item => {
            const siteInfo = SITE_META[item.source_site] || {
              label: item.source_site,
              domain: item.source_domain,
              badgeClass: 'bg-slate-100 text-slate-800 border-slate-200'
            };
            const stInfo = STATUS_LABELS[item.status] || STATUS_LABELS.pending;
            const specCount = Object.keys(item.specs || {}).length;
            const featureCount = (item.features || []).length;

            return (
              <article
                key={item.id}
                className={`rounded-2xl border bg-white p-4 flex flex-col justify-between gap-3 transition-shadow hover:shadow-md ${
                  item.status === 'ignored' ? 'opacity-65 border-slate-200' : 'border-slate-200'
                }`}
              >
                <div className="space-y-3">
                  {/* Top Badges */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded-lg border text-[10px] font-extrabold ${siteInfo.badgeClass}`}>
                        {siteInfo.label}
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 text-[10px] font-bold">
                        {item.brand}
                      </span>
                    </div>
                    <span className={`px-2 py-0.5 rounded-lg border text-[10px] font-extrabold ${stInfo.badgeClass}`}>
                      {stInfo.label}
                    </span>
                  </div>

                  {/* Image Preview + Full Multi-Image Strip */}
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        setInspectItem(item);
                        setInspectImgIdx(0);
                      }}
                      className="relative w-full aspect-[4/3] rounded-xl bg-slate-50 border border-slate-200 overflow-hidden flex items-center justify-center group"
                    >
                      <img
                        src={item.images[0] || '/product-placeholder.svg'}
                        alt={item.name_ar}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="w-full h-full object-contain p-2 transition-transform group-hover:scale-105"
                        onError={e => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = '/product-placeholder.svg';
                        }}
                      />
                      <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-lg bg-slate-900/80 text-white text-[10px] font-bold inline-flex items-center gap-1">
                        <ImageIcon className="w-3 h-3 text-amber-400" />
                        <span>{item.images.length} صور</span>
                      </span>
                      {item.source_price != null && item.source_price > 0 && (
                        <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-lg bg-white/95 border border-slate-200 text-slate-800 text-[10px] font-bold font-outfit">
                          مرجعي: {item.source_price} {item.source_currency}
                        </span>
                      )}
                    </button>

                    {item.images.length > 1 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                        {item.images.map((imgUrl, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              setInspectItem(item);
                              setInspectImgIdx(idx);
                            }}
                            title={`صورة ${idx + 1} من ${item.images.length}`}
                            className="w-11 h-11 rounded-lg border border-slate-200 bg-white overflow-hidden flex-shrink-0 hover:border-amber-400"
                          >
                            <img
                              src={imgUrl}
                              alt=""
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              className="w-full h-full object-contain p-0.5"
                              onError={e => {
                                e.currentTarget.onerror = null;
                                e.currentTarget.src = '/product-placeholder.svg';
                              }}
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Titles & Categories */}
                  <div className="space-y-1">
                    <h3 className="font-black text-sm text-slate-900 line-clamp-2 leading-snug">{item.name_ar}</h3>
                    {item.name_en && item.name_en !== item.name_ar && (
                      <p className="text-[11px] text-slate-500 font-outfit line-clamp-1" dir="ltr">
                        {item.name_en}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10px]">
                      <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200 font-bold inline-flex items-center gap-1">
                        <Tag className="w-3 h-3" />
                        {getCategoryLabel(item.suggested_category, true)}
                      </span>
                      {item.source_category && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 line-clamp-1 max-w-[180px]" title={item.source_category}>
                          {item.source_category}
                        </span>
                      )}
                      {item.sku && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">
                          {item.sku}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Metadata Counts */}
                  <div className="text-[11px] text-slate-600 flex flex-wrap gap-3 pt-1 border-t border-slate-100">
                    <span>المميزات: <strong>{featureCount}</strong></span>
                    <span>المواصفات: <strong>{specCount}</strong></span>
                    <span>الألوان/الفئات: <strong>{item.variants?.length || 0}</strong></span>
                  </div>

                  {/* Matched Store Product Info */}
                  {item.matched_product_summary && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-2.5 text-[11px] space-y-1">
                      <div className="flex items-center gap-1.5 font-bold text-blue-900">
                        <PackageCheck className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                        <span className="line-clamp-1">مرتبط بمنتج في المتجر: {item.matched_product_summary.name_ar}</span>
                      </div>
                      <p className="text-blue-800">
                        السعر الحالي: <strong>{formatPrice(item.matched_product_summary.price)}</strong> • صوره في المتجر:{' '}
                        <strong>{item.matched_product_summary.images_count}</strong> (هنا <strong>{item.images.length}</strong> صور)
                      </p>
                    </div>
                  )}
                </div>

                {/* Action Buttons */}
                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setInspectItem(item);
                      setInspectImgIdx(0);
                    }}
                    className="px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>معاينة</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openZipModal(item)}
                    disabled={downloadingZipId === item.id}
                    aria-label={`تنزيل ملف مضغوط للمنتج ${item.name_ar}`}
                    title="تحديد الصور والبيانات وتنزيل ملف مضغوط (ZIP + Excel .xlsx)"
                    className={`px-2.5 py-2 rounded-xl border text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-60 ${
                      zipDoneIds[item.id]
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                        : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300'
                    }`}
                  >
                    {downloadingZipId === item.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : zipDoneIds[item.id] ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <FileArchive className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {downloadingZipId === item.id ? 'جاري...' : zipDoneIds[item.id] ? 'تم' : 'ZIP'}
                    </span>
                  </button>

                  {item.status !== 'approved' && (
                    <button
                      type="button"
                      onClick={() => openApproveModal(item)}
                      className="flex-1 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-black inline-flex items-center justify-center gap-1 shadow-xs"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{item.status === 'already_in_store' ? 'إضافة كمنتج جديد' : 'اعتماد وتحديد السعر'}</span>
                    </button>
                  )}

                  {item.matched_product_summary && (
                    <button
                      type="button"
                      onClick={() => openSyncModal(item)}
                      className="px-2.5 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-900 text-[11px] font-bold inline-flex items-center gap-1"
                      title="مزامنة كل الصور والمواصفات إلى المنتج الموجود في المتجر"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      <span>سحب الصور</span>
                    </button>
                  )}

                  {!item.matched_product_summary && item.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => openSyncModal(item)}
                      className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-[11px] font-bold inline-flex items-center gap-1"
                      title="ربط وسحب الصور لمنتج موجود يدوياً"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {item.status === 'ignored' ? (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(item, 'pending')}
                      className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                      title="استعادة لقائمة الانتظار"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  ) : item.status !== 'approved' ? (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(item, 'ignored')}
                      className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-700"
                      title="أرشفة / تجاهل مؤقت"
                    >
                      <Archive className="w-3.5 h-3.5" />
                    </button>
                  ) : null}

                  <a
                    href={item.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600"
                    title="فتح رابط المنتج الأصلي"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <Pagination page={Math.min(page, totalPages)} pages={totalPages} onChange={setPage} />
      )}

      {/* MODAL 1: FULL DETAIL & MULTI-IMAGE GALLERY INSPECTION */}
      {inspectItem && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={inspectItem.name_ar}
            className="w-full max-w-4xl bg-white rounded-3xl border border-slate-200 shadow-2xl max-h-[92vh] overflow-y-auto p-6 space-y-5 text-slate-900"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold ${SITE_META[inspectItem.source_site]?.badgeClass || 'bg-slate-100'}`}>
                    {SITE_META[inspectItem.source_site]?.label || inspectItem.source_site}
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-[11px] font-bold">{inspectItem.brand}</span>
                  <span className="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-900 border border-amber-200 text-[11px] font-bold">
                    {getCategoryLabel(inspectItem.suggested_category, true)}
                  </span>
                </div>
                <h2 className="text-lg font-black">{inspectItem.name_ar}</h2>
                {inspectItem.name_en && inspectItem.name_en !== inspectItem.name_ar && (
                  <p className="text-xs text-slate-500 font-outfit" dir="ltr">{inspectItem.name_en}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setInspectItem(null)}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* All Images Viewer */}
              <div className="space-y-3">
                <div className="aspect-square rounded-2xl border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden relative">
                  <img
                    src={inspectItem.images[inspectImgIdx] || inspectItem.images[0] || '/product-placeholder.svg'}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain p-3"
                  />
                  <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-xs font-bold">
                    صورة {inspectImgIdx + 1} من {inspectItem.images.length}
                  </span>
                </div>
                <div className="grid grid-cols-5 sm:grid-cols-6 gap-2">
                  {inspectItem.images.map((url, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setInspectImgIdx(idx)}
                      className={`aspect-square rounded-xl border-2 overflow-hidden bg-white p-1 ${
                        inspectImgIdx === idx ? 'border-amber-500 ring-2 ring-amber-200' : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <img src={url} alt="" referrerPolicy="no-referrer" className="w-full h-full object-contain" />
                    </button>
                  ))}
                </div>
              </div>

              {/* Specs, Features, Description */}
              <div className="space-y-4 text-xs">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                  <p>المصدر الأصلي: <a href={inspectItem.source_url} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline break-all" dir="ltr">{inspectItem.source_url}</a></p>
                  {inspectItem.source_category && <p>تصنيف الموقع المصدر: <strong>{inspectItem.source_category}</strong></p>}
                  {inspectItem.sku && <p>SKU / الموديل: <strong className="font-mono">{inspectItem.sku}</strong></p>}
                  {inspectItem.source_price != null && (
                    <p>السعر على الموقع المصدر: <strong className="font-outfit">{inspectItem.source_price} {inspectItem.source_currency}</strong> (مرجعي فقط)</p>
                  )}
                </div>

                {inspectItem.features?.length > 0 && (
                  <div className="space-y-1.5">
                    <h3 className="font-black text-sm text-slate-900">المميزات المستخرجة ({inspectItem.features.length})</h3>
                    <ul className="list-disc list-inside space-y-1 text-slate-700 max-h-40 overflow-y-auto bg-slate-50 rounded-xl p-3 border border-slate-200">
                      {inspectItem.features.map((f, i) => <li key={i}>{f}</li>)}
                    </ul>
                  </div>
                )}

                {Object.keys(inspectItem.specs || {}).length > 0 && (
                  <div className="space-y-1.5">
                    <h3 className="font-black text-sm text-slate-900">المواصفات الفنية ({Object.keys(inspectItem.specs).length})</h3>
                    <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                      {Object.entries(inspectItem.specs).map(([k, v]) => (
                        <div key={k} className="flex justify-between gap-3 p-2 bg-white">
                          <span className="font-bold text-slate-600">{k}</span>
                          <span className="text-slate-900 text-end">{v}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(inspectItem.description_ar || inspectItem.description_en) && (
                  <div className="space-y-1.5">
                    <h3 className="font-black text-sm text-slate-900">الوصف الكامل</h3>
                    <div className="max-h-36 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 text-slate-700 whitespace-pre-line">
                      {inspectItem.description_ar || inspectItem.description_en}
                    </div>
                  </div>
                )}

                {inspectItem.variants?.length > 0 && (
                  <div className="space-y-1.5">
                    <h3 className="font-black text-sm text-slate-900">الألوان / الإصدارات ({inspectItem.variants.length})</h3>
                    <div className="flex flex-wrap gap-1.5">
                      {inspectItem.variants.map((v, i) => (
                        <span key={i} className="px-2 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[11px]">
                          {v.color || v.title || v.sku}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setInspectItem(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
              >
                إغلاق
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = inspectItem;
                  setInspectItem(null);
                  openZipModal(target);
                }}
                disabled={downloadingZipId === inspectItem.id}
                aria-label={`تنزيل ملف مضغوط للمنتج ${inspectItem.name_ar}`}
                className={`px-4 py-2 rounded-xl border text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-60 ${
                  zipDoneIds[inspectItem.id]
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                    : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300'
                }`}
              >
                {downloadingZipId === inspectItem.id ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : zipDoneIds[inspectItem.id] ? (
                  <Check className="w-4 h-4" />
                ) : (
                  <FileArchive className="w-4 h-4" />
                )}
                <span>
                  {downloadingZipId === inspectItem.id ? 'جاري تجهيز ZIP...' : zipDoneIds[inspectItem.id] ? 'تم التنزيل' : 'تنزيل ZIP'}
                </span>
              </button>
              {inspectItem.status !== 'approved' && (
                <button
                  type="button"
                  onClick={() => {
                    const target = inspectItem;
                    setInspectItem(null);
                    openApproveModal(target);
                  }}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>اعتماد وإضافة إلى جو ستور</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: APPROVE & SET PRICE MODAL */}
      {approveTarget && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="اعتماد وإضافة المنتج لجو ستور"
            className="w-full max-w-3xl bg-white rounded-3xl border border-amber-300 shadow-2xl max-h-[92vh] overflow-y-auto p-6 space-y-4 text-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-base font-black">اعتماد المنتج وتحديد سعر البيع في جو ستور</h2>
                <p className="text-[11px] text-slate-500">
                  سيتم إضافة المنتج لمتجر جو ستور بالبيانات والصور المحددة أدناه مع إبقاء النسخة الأصلية هنا في صفحة الويب سكرابينج.
                </p>
              </div>
              <button type="button" onClick={() => setApproveTarget(null)} className="p-1.5 rounded-lg bg-slate-100 text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmApprove} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">اسم المنتج بالعربي *</span>
                  <input
                    required
                    value={approveForm.name_ar}
                    onChange={e => setApproveForm({ ...approveForm, name_ar: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">اسم المنتج بالإنجليزي</span>
                  <input
                    value={approveForm.name_en}
                    onChange={e => setApproveForm({ ...approveForm, name_en: e.target.value })}
                    dir="ltr"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-outfit"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">القسم في جو ستور *</span>
                  <select
                    value={approveForm.category}
                    onChange={e => setApproveForm({ ...approveForm, category: e.target.value as CategoryKey })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                  >
                    {allCategoryOptions.map(c => (
                      <option key={c.key} value={c.key}>{c.label} ({c.key})</option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">الشركة / الماركة *</span>
                  <input
                    required
                    value={approveForm.brand}
                    onChange={e => setApproveForm({ ...approveForm, brand: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">الحالة</span>
                  <select
                    value={approveForm.condition}
                    onChange={e => setApproveForm({ ...approveForm, condition: e.target.value as ProductCondition })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                  >
                    <option value="brand_new">جديد متبرشم</option>
                    <option value="mint">كسر زيرو ممتاز</option>
                    <option value="used_good">استعمال خفيف</option>
                  </select>
                </label>
              </div>

              {/* Pricing Box */}
              <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-black text-slate-900">التسعير والمخزون (بتحديدك الخاص)</span>
                  {approveTarget.source_price != null && approveTarget.source_price > 0 && (
                    <span className="text-[11px] text-amber-900 font-bold">
                      السعر المرجعي على {SITE_META[approveTarget.source_site]?.label || approveTarget.source_site}:{' '}
                      <span className="font-outfit">{approveTarget.source_price} {approveTarget.source_currency}</span>
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <label className="block space-y-1">
                    <span className="font-bold text-slate-800">سعر البيع (ج.م) *</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      required
                      placeholder="مثال: 1450"
                      value={approveForm.price}
                      onChange={e => setApproveForm({ ...approveForm, price: e.target.value })}
                      className="w-full rounded-xl border-2 border-amber-400 bg-white p-2.5 font-outfit font-black"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-bold text-slate-600">قبل الخصم (اختياري)</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={approveForm.original_price}
                      onChange={e => setApproveForm({ ...approveForm, original_price: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 bg-white p-2.5 font-outfit"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-bold text-slate-600">التكلفة (اختياري)</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={approveForm.cost_price}
                      onChange={e => setApproveForm({ ...approveForm, cost_price: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 bg-white p-2.5 font-outfit"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-bold text-slate-600">الكمية المتاحة</span>
                    <input
                      type="number"
                      min="0"
                      value={approveForm.stock}
                      onChange={e => setApproveForm({ ...approveForm, stock: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 bg-white p-2.5 font-outfit"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-bold text-slate-600">الضمان (شهور)</span>
                    <input
                      type="number"
                      min="0"
                      value={approveForm.warranty_months}
                      onChange={e => setApproveForm({ ...approveForm, warranty_months: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 bg-white p-2.5 font-outfit"
                    />
                  </label>
                </div>
              </div>

              {/* ALL Images Picker */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-black text-slate-900 text-sm">
                      جميع صور المنتج المسحوبة ({approveForm.images.length} من {approveTarget.images.length} صورة محددة)
                    </span>
                    <p className="text-[11px] text-slate-500">
                      كل الصور محددة افتراضياً حتى تدخل بالكامل لمتجر جو ستور. يمكنك تغيير الصورة الرئيسية أو استبعاد أي صورة غير مرغوبة.
                    </p>
                  </div>
                  {approveForm.images.length < approveTarget.images.length && (
                    <button
                      type="button"
                      onClick={() => setApproveForm(prev => ({ ...prev, images: [...approveTarget.images] }))}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-800"
                    >
                      تحديد كل الـ {approveTarget.images.length} صور
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                  {approveTarget.images.map((url, idx) => {
                    const selectedIdx = approveForm.images.indexOf(url);
                    const isSelected = selectedIdx !== -1;
                    const isPrimary = selectedIdx === 0;
                    return (
                      <div
                        key={idx}
                        className={`rounded-xl border-2 bg-white p-2 flex flex-col justify-between gap-1.5 ${
                          isPrimary
                            ? 'border-amber-500 ring-2 ring-amber-200'
                            : isSelected
                              ? 'border-emerald-400'
                              : 'border-slate-200 opacity-50'
                        }`}
                      >
                        <div className="aspect-square rounded-lg bg-slate-50 overflow-hidden relative flex items-center justify-center">
                          <img src={url} alt="" referrerPolicy="no-referrer" className="w-full h-full object-contain" />
                          {isPrimary && (
                            <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-black text-[9px]">
                              الرئيسية
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-1">
                          <button
                            type="button"
                            onClick={() => handleToggleApproveImage(url)}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-0.5 ${
                              isSelected ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            <Check className="w-3 h-3" />
                            <span>{isSelected ? 'مختارة' : 'إضافة'}</span>
                          </button>
                          {isSelected && !isPrimary && (
                            <button
                              type="button"
                              onClick={() => handleMakePrimaryApproveImage(url)}
                              className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold"
                            >
                              رئيسية
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">الوصف بالعربي</span>
                  <textarea
                    rows={3}
                    value={approveForm.description_ar}
                    onChange={e => setApproveForm({ ...approveForm, description_ar: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">أهم المميزات (سطر لكل ميزة)</span>
                  <textarea
                    rows={3}
                    value={approveForm.featuresText}
                    onChange={e => setApproveForm({ ...approveForm, featuresText: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="font-bold text-slate-700">المواصفات الفنية (JSON)</span>
                <textarea
                  rows={4}
                  dir="ltr"
                  value={approveForm.specsText}
                  onChange={e => setApproveForm({ ...approveForm, specsText: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px]"
                />
              </label>

              <div className="flex flex-wrap gap-3">
                <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={approveForm.is_active}
                    onChange={e => setApproveForm({ ...approveForm, is_active: e.target.checked })}
                  />
                  <span>نشر المنتج مباشرة في المتجر (ظاهر للعملاء)</span>
                </label>
                <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-amber-200 bg-amber-50 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={approveForm.is_featured}
                    onChange={e => setApproveForm({ ...approveForm, is_featured: e.target.checked })}
                  />
                  <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                  <span>تمييز كـ "اختيار جو ستور"</span>
                </label>
              </div>

              {approveError && (
                <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-800 font-bold">
                  {approveError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setApproveTarget(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={approveSaving}
                  className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black disabled:opacity-50"
                >
                  {approveSaving ? 'جارٍ الحفظ والإضافة…' : `تأكيد الإضافة بـ ${approveForm.images.length} صورة`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: SYNC SCRAPED IMAGES & DETAILS TO AN EXISTING JOE STORE PRODUCT */}
      {syncTarget && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="سحب الصور والتفاصيل لمنتج موجود"
            className="w-full max-w-xl bg-white rounded-3xl border border-blue-200 shadow-2xl p-6 space-y-4 text-slate-900 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-base font-black">سحب كل الصور ({syncTarget.images.length} صور) والتفاصيل لمنتج موجود</h2>
                <p className="text-[11px] text-slate-500">
                  بدل تكرار المنتج، يمكنك تحديث صور ومواصفات المنتج الموجود لديك في جو ستور بكل صور الموقع المصدر.
                </p>
              </div>
              <button type="button" onClick={() => setSyncTarget(null)} className="p-1.5 rounded-lg bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="font-bold text-slate-700">ابحث واختر المنتج المستهدف في جو ستور:</span>
                <input
                  value={syncProductSearch}
                  onChange={e => setSyncProductSearch(e.target.value)}
                  placeholder="اكتب اسم المنتج أو الماركة في جو ستور…"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                />
              </label>

              <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                {matchingStoreProducts.map(p => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSyncProductId(p.id)}
                    className={`w-full text-start p-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 ${
                      syncProductId === p.id ? 'bg-blue-50 font-bold text-blue-900' : ''
                    }`}
                  >
                    <span className="line-clamp-1">{p.name_ar}</span>
                    <span className="text-[10px] text-slate-500 shrink-0">
                      {p.images?.length || 0} صور • {formatPrice(p.price)}
                    </span>
                  </button>
                ))}
              </div>

              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <label className="flex items-center gap-2 font-bold">
                  <input
                    type="radio"
                    name="syncMode"
                    checked={syncMode === 'merge_images'}
                    onChange={() => setSyncMode('merge_images')}
                  />
                  <span>دمج كل الصور المسحوبة مع الصور الحالية</span>
                </label>
                <label className="flex items-center gap-2 font-bold">
                  <input
                    type="radio"
                    name="syncMode"
                    checked={syncMode === 'replace_images'}
                    onChange={() => setSyncMode('replace_images')}
                  />
                  <span>استبدال الصور الحالية بكل صور الموقع المسحوبة ({syncTarget.images.length} صور)</span>
                </label>
                <div className="pt-2 border-t border-slate-200 flex flex-wrap gap-3">
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={syncSpecs} onChange={e => setSyncSpecs(e.target.checked)} />
                    <span>تحديث المواصفات</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={syncFeatures} onChange={e => setSyncFeatures(e.target.checked)} />
                    <span>تحديث المميزات</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={syncDescription} onChange={e => setSyncDescription(e.target.checked)} />
                    <span>تحديث الوصف</span>
                  </label>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setSyncTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={!syncProductId || syncSaving}
                onClick={handleConfirmSync}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold disabled:opacity-40 inline-flex items-center gap-1.5"
              >
                <Layers className="w-4 h-4" />
                <span>{syncSaving ? 'جارٍ المزامنة…' : 'مزامنة الصور والتفاصيل الآن'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: CUSTOMIZE ZIP + EXCEL EXPORT (SELECT IMAGES & DATA SECTIONS) */}
      {zipTarget && (() => {
        const allUniqueImages = Array.from(new Set((zipTarget.images || []).filter(Boolean)));
        const bannerCountAvailable = zipTarget.extra_data?.feature_banners?.length || 0;
        const specCount = Object.keys(zipTarget.specs || {}).length;
        const featureCount = zipTarget.features?.length || 0;
        const variantCount = zipTarget.variants?.length || 0;
        const isBusy = downloadingZipId === zipTarget.id;

        return (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
            <div
              role="dialog"
              aria-modal="true"
              aria-label="تخصيص تنزيل الملف المضغوط ZIP وملف الإكسيل"
              className="w-full max-w-3xl bg-white rounded-3xl border border-amber-300 shadow-2xl max-h-[92vh] overflow-y-auto p-6 space-y-4 text-slate-900 text-xs"
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <FileArchive className="w-5 h-5 text-amber-600 shrink-0" />
                    <h2 className="text-base font-black">تخصيص ملف التنزيل المضغوط (ZIP + Excel .xlsx)</h2>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    اختر الصور والبيانات التي تريد تضمينها لمنتج <strong>{zipTarget.name_ar}</strong>. سيتم حفظ كل البيانات داخل ملف{' '}
                    <strong className="font-mono text-emerald-800">product-details.xlsx</strong> (3 أوراق Excel جاهزة للقراءة والنسخ — بدون .txt أو .csv).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setZipTarget(null)}
                  disabled={isBusy}
                  className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-50"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Images Picker */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-black text-slate-900 text-sm">
                      الصور المختارة ({zipSelectedImages.length} من {allUniqueImages.length} صورة)
                    </span>
                    <p className="text-[11px] text-slate-500">
                      الصورة المميزة كـ "الرئيسية" سيتم تسميتها <span className="font-mono">01-main.jpg</span> داخل الملف المضغوط.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {allUniqueImages.length > 0 && zipSelectedImages.length < allUniqueImages.length && (
                      <button
                        type="button"
                        onClick={() => setZipSelectedImages(allUniqueImages)}
                        className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-800"
                      >
                        تحديد الكل ({allUniqueImages.length})
                      </button>
                    )}
                    {zipSelectedImages.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setZipSelectedImages([])}
                        className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-rose-50 text-xs font-bold text-slate-700 hover:text-rose-700"
                      >
                        إلغاء التحديد
                      </button>
                    )}
                  </div>
                </div>

                {allUniqueImages.length === 0 ? (
                  <p className="text-[11px] text-slate-500 bg-white border border-dashed border-slate-300 rounded-xl p-4 text-center">
                    لا توجد صور مسجلة لهذا المنتج — سيتم تصدير ملف الإكسيل فقط.
                  </p>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                    {allUniqueImages.map((url, idx) => {
                      const selectedIdx = zipSelectedImages.indexOf(url);
                      const isSelected = selectedIdx !== -1;
                      const isPrimary = selectedIdx === 0;
                      return (
                        <div
                          key={`${url}-${idx}`}
                          className={`rounded-xl border-2 bg-white p-2 flex flex-col justify-between gap-1.5 ${
                            isPrimary
                              ? 'border-amber-500 ring-2 ring-amber-200'
                              : isSelected
                                ? 'border-emerald-400'
                                : 'border-slate-200 opacity-55'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleToggleZipImage(url)}
                            className="aspect-square w-full rounded-lg bg-slate-50 overflow-hidden relative flex items-center justify-center cursor-pointer"
                            title={isSelected ? 'اضغط لاستبعاد الصورة' : 'اضغط لإضافة الصورة'}
                          >
                            <img
                              src={url}
                              alt={`صورة ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-contain"
                              onError={e => {
                                e.currentTarget.onerror = null;
                                e.currentTarget.src = '/product-placeholder.svg';
                              }}
                            />
                            {isPrimary && (
                              <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-black text-[9px]">
                                الرئيسية
                              </span>
                            )}
                          </button>
                          <div className="flex items-center justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => handleToggleZipImage(url)}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-0.5 ${
                                isSelected ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              <Check className="w-3 h-3" />
                              <span>{isSelected ? 'مختارة' : 'إضافة'}</span>
                            </button>
                            {isSelected && !isPrimary && (
                              <button
                                type="button"
                                onClick={() => handleMakePrimaryZipImage(url)}
                                className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold"
                              >
                                رئيسية
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Data Sections Selection */}
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-black text-slate-900 text-sm">
                    الأقسام المضمنة في ملف الإكسيل (product-details.xlsx)
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-extrabold font-mono">
                    Excel .xlsx فقط
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 cursor-pointer font-bold">
                    <input
                      type="checkbox"
                      checked={zipOptions.includeDescriptionAr}
                      onChange={e => setZipOptions(prev => ({ ...prev, includeDescriptionAr: e.target.checked }))}
                    />
                    <span>الوصف بالعربي</span>
                  </label>
                  <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 cursor-pointer font-bold">
                    <input
                      type="checkbox"
                      checked={zipOptions.includeDescriptionEn}
                      onChange={e => setZipOptions(prev => ({ ...prev, includeDescriptionEn: e.target.checked }))}
                    />
                    <span>الوصف بالإنجليزي</span>
                  </label>
                  <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 cursor-pointer font-bold">
                    <input
                      type="checkbox"
                      checked={zipOptions.includeFeatures}
                      onChange={e => setZipOptions(prev => ({ ...prev, includeFeatures: e.target.checked }))}
                    />
                    <span>المميزات ونقاط البيع ({featureCount})</span>
                  </label>
                  <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 cursor-pointer font-bold">
                    <input
                      type="checkbox"
                      checked={zipOptions.includeSpecs}
                      onChange={e => setZipOptions(prev => ({ ...prev, includeSpecs: e.target.checked }))}
                    />
                    <span>ورقة المواصفات الفنية ({specCount})</span>
                  </label>
                  <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 cursor-pointer font-bold">
                    <input
                      type="checkbox"
                      checked={zipOptions.includeVariants}
                      onChange={e => setZipOptions(prev => ({ ...prev, includeVariants: e.target.checked }))}
                    />
                    <span>الألوان والإصدارات ({variantCount})</span>
                  </label>
                  <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 cursor-pointer font-bold">
                    <input
                      type="checkbox"
                      checked={zipOptions.includePricingAndStock}
                      onChange={e => setZipOptions(prev => ({ ...prev, includePricingAndStock: e.target.checked }))}
                    />
                    <span>السعر المرجعي وحالة التوفر</span>
                  </label>
                  <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 cursor-pointer font-bold">
                    <input
                      type="checkbox"
                      checked={zipOptions.includeWarningsAndSource}
                      onChange={e => setZipOptions(prev => ({ ...prev, includeWarningsAndSource: e.target.checked }))}
                    />
                    <span>تنبيهات أمازون ورابط المصدر</span>
                  </label>
                  {bannerCountAvailable > 0 && (
                    <label className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 cursor-pointer font-bold">
                      <input
                        type="checkbox"
                        checked={zipOptions.includeBanners}
                        onChange={e => setZipOptions(prev => ({ ...prev, includeBanners: e.target.checked }))}
                      />
                      <span>بانرات المميزات الإضافية A+ ({bannerCountAvailable})</span>
                    </label>
                  )}
                </div>

                <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={zipConvertWebp}
                    onChange={e => setZipConvertWebp(e.target.checked)}
                  />
                  <span className="font-bold text-slate-800">تحويل صور WebP / AVIF تلقائياً إلى JPEG بخلفية بيضاء</span>
                  <span className="text-[10px] text-slate-500">(أنسب لأمازون)</span>
                </label>
              </div>

              {zipError && (
                <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-800 font-bold">
                  {zipError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
                <p className="text-[11px] text-slate-500">
                  المحتوى: <strong>{zipSelectedImages.length}</strong> صورة
                  {bannerCountAvailable > 0 && zipOptions.includeBanners ? ` + ${bannerCountAvailable} بانر` : ''}
                  {' '}+ ملف <strong>product-details.xlsx</strong>
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setZipTarget(null)}
                    disabled={isBusy}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold disabled:opacity-50"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={() => { void handleConfirmZipDownload(); }}
                    disabled={isBusy}
                    className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black disabled:opacity-50 inline-flex items-center gap-1.5 shadow-xs"
                  >
                    {isBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FileArchive className="w-4 h-4" />
                    )}
                    <span>
                      {isBusy
                        ? 'جارٍ تجهيز ZIP + Excel…'
                        : `تنزيل ZIP + Excel (${zipSelectedImages.length} صورة)`}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
