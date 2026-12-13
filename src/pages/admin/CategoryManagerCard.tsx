import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Edit,
  Filter,
  Layers,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { CustomCategory, Product } from '../../types';

const CORE_PROTECTED_KEYS = new Set([
  'iphones',
  'feature_phones',
  'chargers',
  'cables',
  'car_chargers',
  'wireless_chargers',
  'headsets',
  'headphones',
  'smartwatches',
  'powerbanks',
  'cases_protection',
  'smart_rings',
  'accessories',
]);

interface CategoryManagerCardProps {
  categories: CustomCategory[];
  products: Product[];
  language: 'ar' | 'en';
  onSaveCategories: (nextCategories: CustomCategory[]) => Promise<boolean> | boolean;
  onUploadImage: (
    e: React.ChangeEvent<HTMLInputElement>,
    onUploaded: (url: string) => void
  ) => Promise<void> | void;
  onFilterProductsByCategory?: (categoryKey: string) => void;
}

/** Manages store category names, images, ordering, creation, and deletion. */
export const CategoryManagerCard: React.FC<CategoryManagerCardProps> = ({
  categories,
  products,
  language,
  onSaveCategories,
  onUploadImage,
  onFilterProductsByCategory,
}) => {
  const ar = language === 'ar';
  const [searchTerm, setSearchTerm] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newNameAr, setNewNameAr] = useState('');
  const [newNameEn, setNewNameEn] = useState('');
  const [newKey, setNewKey] = useState('');
  const [newImage, setNewImage] = useState('');

  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editNameAr, setEditNameAr] = useState('');
  const [editNameEn, setEditNameEn] = useState('');
  const [editImage, setEditImage] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const productCountByCategory = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of products) {
      counts[p.category] = (counts[p.category] || 0) + 1;
    }
    return counts;
  }, [products]);

  const filteredCategories = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter(
      (c) =>
        c.name_ar.toLowerCase().includes(q) ||
        c.name_en.toLowerCase().includes(q) ||
        c.key.toLowerCase().includes(q)
    );
  }, [categories, searchTerm]);

  const persist = async (nextList: CustomCategory[], successMsg: string) => {
    setIsSaving(true);
    setFeedback(null);
    try {
      const ok = await onSaveCategories(nextList);
      setFeedback(
        ok !== false
          ? { ok: true, text: successMsg }
          : { ok: false, text: ar ? 'تعذر حفظ التعديلات على السيرفر.' : 'Failed to save changes.' }
      );
      return ok !== false;
    } catch (err: any) {
      setFeedback({ ok: false, text: err?.message || (ar ? 'حدث خطأ أثناء الحفظ.' : 'Save error.') });
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNameAr.trim()) return;
    const rawKey = (newKey.trim() || newNameEn.trim() || `cat_${Date.now()}`)
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const key = rawKey || `cat_${Date.now()}`;
    const entry: CustomCategory = {
      key,
      name_ar: newNameAr.trim(),
      name_en: newNameEn.trim() || newNameAr.trim(),
      image: newImage.trim() || '/product-placeholder.svg',
    };
    const nextList = [...categories.filter((c) => c.key !== key), entry];
    const ok = await persist(nextList, ar ? `تم إضافة قسم "${entry.name_ar}" بنجاح ✓` : `Added category "${entry.name_en}"`);
    if (ok) {
      setShowAddForm(false);
      setNewNameAr('');
      setNewNameEn('');
      setNewKey('');
      setNewImage('');
    }
  };

  const startEdit = (cat: CustomCategory) => {
    setEditingKey(cat.key);
    setEditNameAr(cat.name_ar);
    setEditNameEn(cat.name_en);
    setEditImage(cat.image);
    setFeedback(null);
  };

  const handleSaveEdit = async (key: string) => {
    const nextList = categories.map((c) =>
      c.key === key
        ? {
            ...c,
            name_ar: editNameAr.trim() || c.name_ar,
            name_en: editNameEn.trim() || c.name_en,
            image: editImage.trim() || c.image,
          }
        : c
    );
    const ok = await persist(nextList, ar ? 'تم حفظ تعديلات القسم بنجاح ✓' : 'Category updated ✓');
    if (ok) setEditingKey(null);
  };

  const handleMove = async (key: string, direction: -1 | 1) => {
    const idx = categories.findIndex((c) => c.key === key);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= categories.length) return;
    const nextList = [...categories];
    const [moved] = nextList.splice(idx, 1);
    nextList.splice(target, 0, moved);
    await persist(nextList, ar ? 'تم تحديث ترتيب الأقسام ✓' : 'Category order updated ✓');
  };

  const handleDelete = async (cat: CustomCategory) => {
    const count = productCountByCategory[cat.key] || 0;
    const warning =
      count > 0
        ? `تنبيه: يوجد حالياً ${count} منتج في قسم "${cat.name_ar}". حذف القسم سيزيله من شريط الأقسام فقط ولن يحذف المنتجات. هل تريد المتابعة؟`
        : `هل تريد حذف قسم "${cat.name_ar}"؟`;
    if (!confirm(warning)) return;
    await persist(
      categories.filter((c) => c.key !== cat.key),
      ar ? `تم حذف قسم "${cat.name_ar}" ✓` : `Removed "${cat.name_en}"`
    );
  };

  return (
    <div className="p-5 sm:p-6 rounded-3xl bg-white border border-slate-200 space-y-5 font-cairo">
      <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-200 pb-4">
        <div>
          <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
            <Layers className="w-5 h-5 text-amber-600" />
            <span>{ar ? 'إدارة الأقسام (الأسماء والصور والترتيب)' : 'Categories Management'}</span>
            <span className="px-2 py-0.5 rounded-full text-[11px] bg-slate-100 text-slate-700 font-outfit">
              {categories.length}
            </span>
          </h3>
          <p className="text-slate-600 text-xs mt-1">
            {ar
              ? 'أضف أقساماً جديدة، عدّل الاسم العربي والإنجليزي، غيّر صورة العرض بالرفع المباشر أو بالرابط، ورتّب ظهور الأقسام.'
              : 'Add new categories, rename Arabic/English titles, upload or update display thumbnails, and reorder storefront display.'}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={ar ? 'بحث في الأقسام...' : 'Search categories...'}
              className="ps-8 pe-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-amber-400"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowAddForm(!showAddForm)}
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{ar ? 'إضافة قسم جديد' : 'Add Category'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 ${
            feedback.ok
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          {feedback.ok && <Check className="w-4 h-4" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleCreate}
          className="p-5 rounded-2xl bg-slate-50 border border-amber-500/30 space-y-4 text-xs"
        >
          <h4 className="font-bold text-sm text-slate-900">
            {ar ? 'إضافة قسم جديد للمتجر' : 'Add New Category'}
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-700 mb-1 font-semibold">اسم القسم بالعربية *</label>
              <input
                type="text"
                required
                value={newNameAr}
                onChange={(e) => {
                  setNewNameAr(e.target.value);
                  if (!newKey) {
                    const ascii = e.target.value.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
                    if (ascii) setNewKey(ascii);
                  }
                }}
                placeholder="مثال: ساعات سمارت"
                className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-slate-900"
              />
            </div>
            <div>
              <label className="block text-slate-700 mb-1 font-semibold">الاسم بالإنجليزية</label>
              <input
                type="text"
                value={newNameEn}
                onChange={(e) => setNewNameEn(e.target.value)}
                placeholder="e.g. Smart Cameras"
                className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-slate-900 font-outfit"
              />
            </div>
            <div>
              <label className="block text-slate-700 mb-1 font-semibold">المعرف البرمجي (Key)</label>
              <input
                type="text"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder="smart_cameras"
                className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-slate-900 font-outfit"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-slate-700 font-semibold">صورة القسم (رابط أو رفع مباشر)</label>
            <div className="flex flex-col sm:flex-row gap-3 items-center">
              <input
                type="text"
                value={newImage}
                onChange={(e) => setNewImage(e.target.value)}
                placeholder="الصق رابط صورة أو ارفع صورة من جهازك"
                className="flex-1 w-full bg-white border border-slate-300 rounded-xl p-2.5 text-slate-900"
              />
              <label className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-2 cursor-pointer shadow-sm transition-all whitespace-nowrap">
                <Upload className="w-4 h-4 text-amber-400" />
                <span>رفع صورة من الجهاز</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => onUploadImage(e, (url) => setNewImage(url))}
                />
              </label>
            </div>
            {newImage && (
              <div className="flex items-center gap-3 p-2 bg-white rounded-xl border border-slate-200 w-fit">
                <img src={newImage} alt="" className="w-12 h-12 object-contain rounded-lg bg-slate-50 border" />
                <span className="text-[11px] text-emerald-700 font-bold">معاينة الصورة ✓</span>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black font-bold shadow-sm"
            >
              {isSaving ? 'جاري الحفظ...' : 'حفظ القسم الجديد'}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 text-xs">
        {filteredCategories.map((cat) => {
          const fullIdx = categories.findIndex((c) => c.key === cat.key);
          const count = productCountByCategory[cat.key] || 0;

          return (
            <div
              key={cat.key}
              className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-3"
            >
              <div className="flex items-center gap-3">
                <div className="w-16 h-16 rounded-full bg-white border-2 border-slate-200 overflow-hidden flex items-center justify-center p-2 flex-shrink-0 shadow-sm">
                  <img
                    src={cat.image || '/product-placeholder.svg'}
                    alt={cat.name_ar}
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = '/product-placeholder.svg';
                    }}
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <strong className="text-slate-900 font-bold text-sm block truncate" title={cat.name_ar}>
                    {cat.name_ar}
                  </strong>
                  <span className="text-slate-500 text-[11px] font-outfit block truncate" title={cat.name_en}>
                    {cat.name_en}
                  </span>
                  <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                    <span className="text-[10px] text-amber-700 font-outfit bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                      {cat.key}
                    </span>
                    <span className="text-[10px] text-slate-600 bg-white px-1.5 py-0.5 rounded border border-slate-200">
                      {count} منتج
                    </span>
                  </div>
                </div>
              </div>

              {editingKey === cat.key ? (
                <div className="p-3 rounded-xl bg-white border border-amber-400 space-y-2 mt-1">
                  <label className="block text-[11px] font-bold text-slate-800">تعديل بيانات القسم:</label>
                  <input
                    type="text"
                    value={editNameAr}
                    onChange={(e) => setEditNameAr(e.target.value)}
                    placeholder="الاسم بالعربي"
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-1.5 text-xs text-slate-900"
                  />
                  <input
                    type="text"
                    value={editNameEn}
                    onChange={(e) => setEditNameEn(e.target.value)}
                    placeholder="English Name"
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-1.5 text-xs text-slate-900 font-outfit"
                  />
                  <input
                    type="text"
                    value={editImage}
                    onChange={(e) => setEditImage(e.target.value)}
                    placeholder="رابط الصورة"
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-1.5 text-xs text-slate-900 font-outfit"
                  />
                  <label className="w-full py-1.5 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-amber-400" />
                    <span>رفع صورة جديدة من الجهاز</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => onUploadImage(e, (url) => setEditImage(url))}
                    />
                  </label>
                  {editImage && (
                    <div className="flex items-center gap-2 p-1.5 bg-slate-50 rounded-lg border">
                      <img src={editImage} alt="" className="w-8 h-8 object-contain rounded" />
                      <span className="text-[10px] text-emerald-700 font-bold">معاينة الصورة المحدثة</span>
                    </div>
                  )}
                  <div className="flex justify-end gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingKey(null)}
                      className="px-2.5 py-1 rounded-lg bg-slate-200 text-slate-700 text-[11px] font-bold"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleSaveEdit(cat.key)}
                      className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black text-[11px] font-bold"
                    >
                      {isSaving ? '...' : 'حفظ'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-1 pt-2 border-t border-slate-200/80 flex-wrap">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => startEdit(cat)}
                      className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <Edit className="w-3 h-3 text-amber-600" />
                      <span>تعديل الاسم والصورة</span>
                    </button>
                    {onFilterProductsByCategory && count > 0 && (
                      <button
                        type="button"
                        onClick={() => onFilterProductsByCategory(cat.key)}
                        className="p-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-600"
                        title="عرض منتجات هذا القسم"
                      >
                        <Filter className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      disabled={isSaving || fullIdx <= 0}
                      onClick={() => handleMove(cat.key, -1)}
                      className="p-1 rounded-lg text-slate-500 hover:bg-white disabled:opacity-30"
                      title="تقديم للأعلى"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isSaving || fullIdx === categories.length - 1}
                      onClick={() => handleMove(cat.key, 1)}
                      className="p-1 rounded-lg text-slate-500 hover:bg-white disabled:opacity-30"
                      title="تأخير للأسفل"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    {!CORE_PROTECTED_KEYS.has(cat.key) && (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleDelete(cat)}
                        className="p-1.5 rounded-xl text-rose-600 hover:bg-rose-50 transition-colors"
                        title="حذف القسم"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
