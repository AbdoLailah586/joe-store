import React, { useMemo, useState, useEffect, useRef } from 'react';
import { useStore } from '../../context/StoreContext';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import type { Product } from '../../types';
import { recordedStock, hasImage, hasCostPrice, parseReportNumber, filterInventory, defaultInventoryFilters } from '../../utils/inventoryReports';
import { pricingEstimate, downloadCsv, priceLabelDocument, deliveredAnalytics, matchesFinder } from '../../utils/storeExpansion';
import { readStoredJson, writeStoredJson } from '../../utils/browserStorage';
import { Pagination } from '../../components/Pagination';
import { pageSlice } from '../../utils/storeExpansion';
import { adminSections, AdminSection } from './AdminShell';
import { InfoButton, MetricCard, useDetails } from '../../components/DetailsDialog';
import { orderDetail, orderRows, productDetail, analyticsMetricOrders } from '../../utils/detailModels';
import { neonDb } from '../../services/neonDb';
import { barcodeStickerDocument, generateInternalEan13, getProductBarcode, isValidEan13 } from '../../utils/barcodeGenerator';
import { Camera, Check, Save, Sparkles } from 'lucide-react';
import { MobileScannerModal } from '../../components/admin/MobileScannerModal';

const input = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900';
const button = 'rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40';
const box = 'rounded-2xl border border-slate-200 bg-white p-4 sm:p-5';
const Field = ({ name, children }: { name: string; children: React.ReactNode }) => <label className="text-xs font-bold text-slate-600 block space-y-2"><span>{name}</span>{children}</label>;
type Count = { count: number; at: string };
export function AdminTools({ mode, onEdit, onSection }: { mode: string; onEdit: (p: Product) => void; onSection: (key: AdminSection) => void }) {
  const { products, orders, settings, isCatalogReadyForReports, refreshCatalog } = useStore();
  const { user, canAccessSection } = useAuth();
  const { formatPrice } = useLanguage();
  const { openDetails } = useDetails();
  const inspectProduct = (p: Product) => openDetails({ ...productDetail(p, 'ar', formatPrice, true), actions: canAccessSection('products') ? [{ label: 'فتح محرر هذا المنتج', run: () => onEdit(p) }] : [] });
  const [search, setSearch] = useState(''), [issue, setIssue] = useState('all'), [notice, setNotice] = useState('');
  const [threshold, setThreshold] = useState('3'), [target, setTarget] = useState('10');
  const [cost, setCost] = useState('100'), [fees, setFees] = useState('0'), [commission, setCommission] = useState('0'), [margin, setMargin] = useState('20');
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const key = `joe_stocktake_v1_${user?.id || 'admin'}`;
  const [counts, setCounts] = useState<Record<string, Count>>(() => readStoredJson(key, {}, (v): v is Record<string, Count> => !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((r: any) => r && Number.isInteger(r.count) && r.count >= 0 && typeof r.at === 'string')));
  const [selected, setSelected] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [printPreview, setPrintPreview] = useState(false);
  const [labelMode, setLabelMode] = useState<'price_a4' | 'barcode_a4' | 'barcode_thermal'>('price_a4');
  const [stkBranch, setStkBranch] = useState<'retail_main' | 'wholesale'>('retail_main');
  const [stkCreateMissing, setStkCreateMissing] = useState(true);
  const [stkBusy, setStkBusy] = useState(false);
  const [bcBusyId, setBcBusyId] = useState('');
  const [localBarcodes, setLocalBarcodes] = useState<Record<string, string>>({});
  const [barcodeDrafts, setBarcodeDrafts] = useState<Record<string, string>>({});
  const [barcodeSavedId, setBarcodeSavedId] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerTarget, setScannerTarget] = useState<Product | null>(null);
  const printDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (printPreview) printDialog.current?.showModal(); }, [printPreview]);
  useEffect(() => setPage(1), [search, issue, threshold, target]);
  const paged = <T,>(rows: T[]) => pageSlice(rows, page, 50).rows;
  const searched = useMemo(() => products.filter(p => matchesFinder([p.name_ar, p.name_en, p.sku, p.source_name, p.brand, localBarcodes[p.id] || getProductBarcode(p)].join(' '), search)), [products, search, localBarcodes]);
  const reasons = (p: Product) => [p.catalog_status !== 'verified' && 'التفاصيل غير موثقة', p.image_is_illustrative && 'صورة توضيحية', !hasImage(p) && 'رابط الصورة ناقص', !(p.price > 0) && 'سعر البيع ناقص', !hasCostPrice(p) && 'التكلفة ناقصة', !p.model_name?.trim() && 'الموديل غير محدد', (!p.brand || p.brand === 'غير محدد') && 'الماركة غير محددة'].filter(Boolean) as string[];
  const saveCount = (id: string, value: string) => {
    const next = { ...counts };
    if (!value.trim()) delete next[id];
    else { const n = parseReportNumber(value); if (n === null || !Number.isInteger(n) || n < 0) { setNotice('كمية الجرد يجب أن تكون عددًا صحيحًا يبدأ من صفر.'); return; } next[id] = { count: n, at: new Date().toISOString() }; }
    setCounts(next); setNotice(writeStoredJson(key, next) ? 'تم حفظ مسودة الجرد في هذا المتصفح.' : 'تعذر حفظ المسودة في المتصفح؛ نزّل كشف الجرد قبل إغلاق الصفحة.');
  };
  const stockRows = products.filter(p => counts[p.id]);
  const num = (value: string) => parseReportNumber(value);
  const priceResult = [cost, fees, commission, margin].every(v => num(v) !== null) ? pricingEstimate(num(cost)!, num(fees)!, num(commission)!, num(margin)!) : null;
  const analytics = deliveredAnalytics(orders, from, to);
  const dataReady = isCatalogReadyForReports;
  const downloadCounts = () => downloadCsv('JOE_Stocktake', ['كود الصنف', 'المنتج', 'الكمية المسجلة', 'العد الفعلي', 'فرق الجرد', 'وقت العد'], stockRows.map(p => [p.sku || p.id, p.name_ar, recordedStock(p) ?? '', counts[p.id].count, recordedStock(p) === null ? '' : counts[p.id].count - recordedStock(p)!, counts[p.id].at]));
  const applyStocktake = async () => {
    if (!stockRows.length || stkBusy) return;
    if (!confirm(`تأكيد تطبيق الجرد على ${stockRows.length} صنف وتحديث Joe Store وإرسال أمر جرد إلى سهل (${stkBranch === 'wholesale' ? 'فرع الجملة' : 'الفرع الأساسي'})؟`)) return;
    setStkBusy(true);
    try {
      const res = await neonDb.applyStocktakeToSahl({
        branchId: stkBranch,
        createMissingItems: stkCreateMissing,
        notes: `جرد فعلي (${stockRows.length} صنف) من لوحة Joe Store`,
        items: stockRows.map(p => ({
          productId: p.id,
          countedQty: counts[p.id].count,
          barcode: localBarcodes[p.id] || getProductBarcode(p) || p.sku || p.id,
        })),
      });
      setCounts({});
      writeStoredJson(key, {});
      setNotice(`تم تحديث ${res?.updatedCount || stockRows.length} صنف في Joe Store وإرسال أمر «جرد مخزن» إلى سهل (${stkBranch}).`);
    } catch (err: any) {
      setNotice(err?.message || 'تعذر تطبيق الجرد على سهل.');
    } finally {
      setStkBusy(false);
    }
  };
  const normalizeBarcodeInput = (raw: string) =>
    String(raw || '')
      .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[\s\u200B-\u200D\uFEFF]+/g, '')
      .trim();
  const saveBarcodeForProduct = async (p: Product, rawCode: string, sourceLabel: string) => {
    const clean = normalizeBarcodeInput(rawCode);
    if (!clean || clean.length < 6 || clean.length > 64 || !/^[A-Za-z0-9._-]+$/.test(clean)) {
      setNotice('الباركود لازم يكون من 6 إلى 64 رقم/حرف إنجليزي بدون مسافات.');
      return;
    }
    setBcBusyId(p.id);
    try {
      const res = await neonDb.assignProductBarcode({ productId: p.id, barcode: clean, branchId: stkBranch });
      setLocalBarcodes(prev => ({ ...prev, [p.id]: clean }));
      setBarcodeDrafts(prev => {
        const next = { ...prev };
        delete next[p.id];
        return next;
      });
      setBarcodeSavedId(p.id);
      window.setTimeout(() => setBarcodeSavedId(cur => (cur === p.id ? '' : cur)), 2500);
      refreshCatalog();
      const sahlNote = res?.sahlQueued
        ? ` وتم إرسال تحديث الباركود لبرنامج سهل (${stkBranch}) ✅`
        : ' (محفوظ في Joe Store — مطابق للقيمة الحالية في سهل).';
      setNotice(`تم حفظ الباركود ${clean} (${sourceLabel}) للصنف «${p.name_ar}»${sahlNote}`);
    } catch (err: any) {
      setNotice(err?.message || 'تعذر حفظ الباركود.');
    } finally {
      setBcBusyId('');
    }
  };
  const generateAndSaveBarcode = async (p: Product) => {
    const bc = generateInternalEan13(p.id);
    await saveBarcodeForProduct(p, bc, 'باركود داخلي 20...');
  };
  const pushItemToSahl = async (p: Product) => {
    setBcBusyId(p.id);
    try {
      const bc = localBarcodes[p.id] || getProductBarcode(p) || p.sku || p.id;
      await neonDb.pushNewProductToSahl({ productId: p.id, branchId: stkBranch, barcode: bc, initialQty: Math.max(0, Number(recordedStock(p) || 0)) });
      setNotice(`تم إرسال أمر إضافة الصنف «${p.name_ar}» إلى سهل (${stkBranch}).`);
    } catch (err: any) {
      setNotice(err?.message || 'تعذر إرسال الصنف إلى سهل.');
    } finally {
      setBcBusyId('');
    }
  };
  const handleScannedCode = (code: string, source: 'barcode' | 'qr' | 'ocr') => {
    const clean = normalizeBarcodeInput(code);
    if (!clean) return;
    const srcLabel = source === 'qr' ? 'QR' : source === 'ocr' ? 'OCR' : 'باركود الكاميرا';
    if (scannerTarget) {
      const targetProd = scannerTarget;
      setScannerTarget(null);
      setBarcodeDrafts(prev => ({ ...prev, [targetProd.id]: clean }));
      void saveBarcodeForProduct(targetProd, clean, srcLabel);
      return;
    }
    setSearch(clean);
    const match = products.find(p => {
      const bc = localBarcodes[p.id] || getProductBarcode(p) || '';
      return bc === clean || p.sku === clean || p.id === clean;
    });
    setNotice(
      match
        ? `تم مسح الكود ${clean} (${srcLabel}) — تم العثور على المنتج: «${match.name_ar}».`
        : `تم مسح الكود ${clean} (${srcLabel}) — تم وضعه في خانة البحث.`
    );
  };
  let body: React.ReactNode;
  let resultCount = searched.length;
  if (mode === 'tools') body = <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">{adminSections.filter(s => canAccessSection(s[0]) && ['scraped_catalog', 'covers', 'screens', 'pricing', 'reorder', 'labels', 'quality', 'stocktake', 'analytics', 'inventory'].includes(s[0])).map(([id, title, Icon]) => <button key={id} onClick={() => onSection(id)} className={`${box} text-start hover:border-amber-400`}><Icon className="w-6 h-6 text-amber-700 mb-4" /><h2 className="font-bold">{title}</h2><span className="text-xs text-slate-500 block mt-2">فتح الأداة ←</span></button>)}</div>;
  if (mode === 'pricing') body = <div className="grid lg:grid-cols-2 gap-5"><div className={`${box} space-y-4`}><h2 className="font-black">حاسبة هامش الربح</h2><p className="text-sm text-slate-600">الهامش نسبة من سعر البيع، ويختلف عن إضافة نسبة على التكلفة. الحاسبة تقديرية ولا تغيّر سعر أي صنف.</p><Field name="تكلفة القطعة (جنيه)"><input className={input} inputMode="decimal" value={cost} onChange={e => setCost(e.target.value)} /></Field><Field name="مصاريف ثابتة على القطعة (جنيه)"><input className={input} inputMode="decimal" value={fees} onChange={e => setFees(e.target.value)} /></Field><Field name="عمولة البيع أو الدفع (%)"><input className={input} inputMode="decimal" value={commission} onChange={e => setCommission(e.target.value)} /></Field><Field name="هامش الربح المستهدف (%)"><input className={input} inputMode="decimal" value={margin} onChange={e => setMargin(e.target.value)} /></Field></div><div className={`${box} space-y-5`}>{priceResult ? <><h2 className="text-sm text-slate-500">سعر البيع لتحقيق الهامش</h2><InfoButton className="block text-3xl font-black text-amber-800" details={{ title: "تفاصيل حساب سعر البيع", description: "سعر البيع = (التكلفة + المصاريف الثابتة) ÷ (1 − (نسبة العمولة + نسبة هامش الربح) ÷ 100). الحاسبة تقديرية ولا تحفظ سعرًا أو ترسل طلب شراء.", facts: [{ label: "التكلفة", value: formatPrice(num(cost) ?? 0) }, { label: "المصاريف الثابتة", value: formatPrice(num(fees) ?? 0) }, { label: "نسبة العمولة", value: `${commission}%` }, { label: "هامش الربح المستهدف", value: `${margin}%` }, { label: "عمولة الدفع", value: formatPrice(priceResult.paymentFee) }, { label: "الربح بعد المصاريف", value: formatPrice(priceResult.profit) }] }}>{formatPrice(Math.ceil(priceResult.sale * 100) / 100)}</InfoButton><div className="border-t border-slate-200 pt-4 space-y-3"><p>عمولة الدفع: <strong>{formatPrice(Math.round(priceResult.paymentFee * 100) / 100)}</strong></p><p>الربح بعد المصاريف المدخلة: <strong>{formatPrice(Math.round(priceResult.profit * 100) / 100)}</strong></p></div><p className="text-xs text-slate-500">يشمل الحساب القيم التي أدخلتها فقط. أضف أي مصروفات أخرى ضمن تكلفة القطعة أو المصاريف الثابتة.</p></> : <p role="alert" className="text-rose-700">اكتب أرقامًا صحيحة، واجعل مجموع نسب الهامش والعمولة أقل من 100%.</p>}</div></div>;
  if (mode === 'quality') {
    const rows = searched.filter(p => { const r = reasons(p); return issue === 'all' ? r.length > 0 : r.includes(issue); });
    resultCount = rows.length;
    body = <div className="space-y-4"><p className="text-sm text-slate-600">قائمة عمل لتصحيح الأصناف. افتح المنتج وعدّل بياناته وصوره من المحرر الحالي؛ لا تعتبر الصورة التوضيحية صورة مؤكدة.</p><div className="grid sm:grid-cols-2 gap-3"><Field name="بحث في قائمة المراجعة"><input className={input} value={search} onChange={e => setSearch(e.target.value)} /></Field><Field name="سبب المراجعة"><select className={input} value={issue} onChange={e => setIssue(e.target.value)}>{['all', 'التفاصيل غير موثقة', 'صورة توضيحية', 'رابط الصورة ناقص', 'سعر البيع ناقص', 'التكلفة ناقصة', 'الموديل غير محدد', 'الماركة غير محددة'].map(r => <option key={r} value={r}>{r === 'all' ? 'كل أسباب المراجعة' : r}</option>)}</select></Field></div><p className="text-sm font-bold">{rows.length} صنفًا يحتاج مراجعة</p><button className={button} disabled={!dataReady} onClick={() => downloadCsv('JOE_Data_Quality', ['الكود', 'الاسم', 'الاسم الأصلي', 'أسباب المراجعة'], rows.map(p => [p.sku || p.id, p.name_ar, p.source_name || '', reasons(p).join(' / ')]))}>تنزيل قائمة المراجعة CSV</button><div className="space-y-2">{paged(rows).map(p => <article key={p.id} className={`${box} flex justify-between gap-3 items-start`}><div><h3 className="text-sm font-bold"><button type="button" className="detail-info-button" onClick={() => inspectProduct(p)}>{p.name_ar}</button></h3><p className="text-xs text-slate-500 mt-1">{p.source_name} • {p.sku || p.id}</p><div className="flex flex-wrap gap-1 mt-2">{reasons(p).map(r => <button type="button" key={r} onClick={() => setIssue(r)} className="bg-amber-50 text-amber-800 px-2 py-1 rounded text-xs hover:underline">{r}</button>)}</div></div><button className={button} disabled={!canAccessSection('products')} onClick={() => onEdit(p)}>تعديل</button></article>)}</div><p className="text-xs text-slate-500">التنزيل يشمل كل المطابقات؛ استخدم أرقام الصفحات لاستعراض بقية القائمة.</p></div>;
  }
  if (mode === 'stocktake') body = <div className="space-y-4"><div className={`${box} space-y-3`}><h2 className="font-bold">الجرد الفعلي وتحديث سهل: {stockRows.length} صنفًا تم عده</h2><p className="text-sm text-slate-600">لكل صنف 3 طرق للباركود (وتتحدث تلقائياً في <strong>Joe Store + سهل</strong>): <strong>توليد باركود داخلي 20...</strong>، أو <strong>المسح بكاميرا الموبايل</strong>، أو <strong>سكانر الباركود USB / الكتابة اليدوية</strong> داخل خانة الباركود واضغط Enter.</p><div className="flex flex-wrap items-center gap-3 text-xs"><label className="font-bold flex items-center gap-2">الفرع المستهدف:<select className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5" value={stkBranch} onChange={e => setStkBranch(e.target.value as 'retail_main' | 'wholesale')}><option value="retail_main">الفرع الأساسي (قطاعي)</option><option value="wholesale">فرع الجملة</option></select></label><label className="font-bold flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={stkCreateMissing} onChange={e => setStkCreateMissing(e.target.checked)} />إنشاء الأصناف الجديدة تلقائياً في سهل لو غير موجودة</label></div><div className="flex flex-wrap gap-2"><button type="button" className="rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-bold inline-flex items-center gap-1.5" onClick={() => { setScannerTarget(null); setScannerOpen(true); }}><Camera className="w-4 h-4" />كاميرا الموبايل للبحث (QR / OCR)</button><button className={button} disabled={!dataReady || !stockRows.length} onClick={downloadCounts}>تنزيل كشف فروق الجرد</button>{(canAccessSection('sahl') || canAccessSection('products') || canAccessSection('settings')) && <button className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-sm font-bold disabled:opacity-40" disabled={!dataReady || !stockRows.length || stkBusy} onClick={() => void applyStocktake()}>{stkBusy ? 'جاري التطبيق...' : `تطبيق الجرد وتحديث Joe Store + سهل (${stockRows.length})`}</button>}</div></div><div className="flex items-end gap-2"><div className="flex-1"><Field name="بحث الصنف للجرد (بالاسم أو الكود أو الباركود)"><input className={input} value={search} onChange={e => setSearch(e.target.value)} placeholder="ابحث أو امسح باركود بسكانر USB للعثور على المنتج" /></Field></div><button type="button" className="shrink-0 rounded-xl border border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 px-3 py-2.5 text-sm font-bold inline-flex items-center gap-1.5" onClick={() => { setScannerTarget(null); setScannerOpen(true); }} aria-label="فتح كاميرا المسح"><Camera className="w-4 h-4" />مسح</button></div><div className="space-y-2">{paged(searched).map(p => { const bc = localBarcodes[p.id] || getProductBarcode(p); const bcDraft = barcodeDrafts[p.id] ?? bc; const bcDirty = normalizeBarcodeInput(bcDraft) !== normalizeBarcodeInput(bc); return <div key={p.id} className={`${box} space-y-3`}><div className="grid sm:grid-cols-[1fr_100px_130px_100px_auto] items-center gap-3"><div><h3 className="font-bold text-sm">{p.name_ar}</h3><span className="text-xs text-slate-500">{p.sku || p.id}{bc ? ` • باركود حالي: ${bc}` : ' • بدون باركود EAN'}</span></div><p className="text-xs">المسجل: <strong>{recordedStock(p) ?? 'غير محدد'}</strong></p><label className="text-xs text-slate-600">العد الفعلي<input aria-label={`العد الفعلي ${p.sku || p.id}`} className={`${input} mt-1`} inputMode="numeric" key={`${p.id}-${counts[p.id]?.at || ''}`} defaultValue={counts[p.id]?.count ?? ''} onBlur={e => saveCount(p.id, e.target.value)} /></label><span className="text-xs">الفرق: <strong>{counts[p.id] && recordedStock(p) !== null ? counts[p.id].count - recordedStock(p)! : '—'}</strong></span><button type="button" className="text-[11px] font-bold px-2.5 py-2 rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50" disabled={bcBusyId === p.id} onClick={() => void pushItemToSahl(p)}>إضافة في سهل</button></div><div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100"><label className="flex-1 min-w-[210px] text-[11px] font-bold text-slate-600 flex items-center gap-2"><span className="shrink-0">الباركود (USB / يدوي):</span><input aria-label={`باركود ${p.sku || p.id}`} dir="ltr" className="w-full rounded-lg border border-slate-300 bg-slate-50 focus:bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900" value={bcDraft} placeholder="امسح بجهاز الباركود أو اكتب الكود واضغط Enter" onChange={e => setBarcodeDrafts(prev => ({ ...prev, [p.id]: e.target.value }))} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void saveBarcodeForProduct(p, bcDraft, 'سكانر USB / يدوي'); } }} /></label><button type="button" disabled={bcBusyId === p.id || !bcDraft.trim()} onClick={() => void saveBarcodeForProduct(p, bcDraft, 'سكانر USB / يدوي')} className={`text-[11px] font-bold px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1 disabled:opacity-40 ${barcodeSavedId === p.id ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' : bcDirty ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : 'bg-slate-100 text-slate-700 border border-slate-200 hover:bg-slate-200'}`}>{barcodeSavedId === p.id ? <><Check className="w-3.5 h-3.5" />تم التحديث</> : <><Save className="w-3.5 h-3.5" />حفظ ومزامنة سهل</>}</button><button type="button" disabled={bcBusyId === p.id} onClick={() => { setScannerTarget(p); setScannerOpen(true); }} className="text-[11px] font-bold px-2.5 py-1.5 rounded-lg border border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 inline-flex items-center gap-1 disabled:opacity-50" title="مسح باركود العلبة بكاميرا الموبايل وحفظه مباشرة لهذا المنتج"><Camera className="w-3.5 h-3.5" />مسح بالكاميرا</button><button type="button" disabled={bcBusyId === p.id} onClick={() => void generateAndSaveBarcode(p)} className="text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-amber-100 text-amber-900 hover:bg-amber-200 border border-amber-300 inline-flex items-center gap-1 disabled:opacity-50" title="توليد باركود داخلي GS1-20 لو المنتج ملوش باركود على العلبة"><Sparkles className="w-3.5 h-3.5" />{isValidEan13(bc) ? 'إعادة توليد 20...' : 'توليد باركود 20...'}</button></div></div>; })}</div><p className="text-xs text-slate-500">تُحفظ مسودة العد عند الخروج من الحقل. وأي باركود تضيفه أو تعدله يتحدّث فوراً في Joe Store + يتسجّل كمهمة تحديث تلقائي في برنامج سهل.</p></div>;
  if (mode === 'reorder') {
    const low = num(threshold), goal = num(target), valid = low !== null && goal !== null && Number.isInteger(low) && Number.isInteger(goal) && low >= 0 && goal >= low;
    const rows = valid ? filterInventory(products, { ...defaultInventoryFilters, search, stockOp: 'lte', stockValue: threshold, sort: 'stock_asc' }) : [];
    resultCount = rows.length;
    const suggested = (p: Product) => recordedStock(p)! < 0 ? 0 : Math.max(0, goal! - recordedStock(p)!);
    const budget = rows.reduce((n, p) => n + (hasCostPrice(p) ? suggested(p) * p.cost_price! : 0), 0);
    body = <div className="space-y-4"><div className={`${box} grid sm:grid-cols-3 gap-4`}><Field name="إعادة الطلب عند كمية أقل من أو تساوي"><input className={input} inputMode="numeric" value={threshold} onChange={e => setThreshold(e.target.value)} /></Field><Field name="استكمال الكمية إلى"><input className={input} inputMode="numeric" value={target} onChange={e => setTarget(e.target.value)} /></Field><Field name="بحث بالصنف أو الماركة"><input className={input} value={search} onChange={e => setSearch(e.target.value)} /></Field></div>{!valid && <p role="alert" className="text-rose-700">الحد والهدف يجب أن يكونا عددين صحيحين؛ الهدف لا يقل عن الحد.</p>}<div className={box}><h2 className="font-bold">{rows.length} صنفًا في الخطة • تكلفة مقترحة {formatPrice(budget)}</h2><p className="text-xs text-slate-500 mt-2">حسب أسعار التكلفة المسجلة. الأصناف بلا تكلفة لا تدخل في المبلغ؛ الأرصدة السالبة تحتاج تصحيحًا قبل اقتراح كمية. هذه خطة وليست طلب شراء مُرسلًا.</p><button className={`${button} mt-3`} disabled={!valid || !dataReady || !rows.length} onClick={() => downloadCsv('JOE_Reorder_Plan', ['الكود', 'الصنف', 'الماركة', 'المسجل', 'الكمية المقترحة', 'تكلفة القطعة', 'مراجعة'], rows.map(p => [p.sku || p.id, p.name_ar, p.brand, recordedStock(p)!, suggested(p), p.cost_price ?? '', recordedStock(p)! < 0 ? 'صحح الرصيد السالب' : !hasCostPrice(p) ? 'التكلفة غير محددة' : '']))}>تنزيل خطة إعادة الطلب</button></div><div className="space-y-2">{paged(rows).map(p => <div key={p.id} className={`${box} flex justify-between items-center gap-3`}><div className="text-sm"><button type="button" className="detail-info-button font-bold text-start" onClick={() => inspectProduct(p)}>{p.name_ar}</button><p className="text-xs text-slate-500 mt-1">{p.brand} • المسجل {recordedStock(p)}</p></div><strong className="text-sm text-amber-800">{recordedStock(p)! < 0 ? 'راجع الرصيد' : `اطلب ${suggested(p)} قطعة`}</strong></div>)}</div></div>;
  }
  if (mode === 'labels') body = <div className="space-y-4"><div className={`${box} space-y-3`}><h2 className="font-bold">بطاقات الأسعار وملصقات الباركود (EAN-13)</h2><p className="text-sm text-slate-600">اختر حتى 24 صنفًا للطباعة على A4 أو طابعة حرارية 50×25mm. الأصناف التي ليس عليها باركود علبة يمكنك توليد باركود داخلي لها (بادئة 20 لا تتصادم مع باركود المصانع) وحفظه.</p><div className="flex flex-wrap gap-2 items-center"><select className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold" value={labelMode} onChange={e => setLabelMode(e.target.value as 'price_a4' | 'barcode_a4' | 'barcode_thermal')}><option value="barcode_thermal">ملصق باركود حراري 50×25mm (EAN-13)</option><option value="barcode_a4">ورقة ملصقات باركود A4 (EAN-13)</option><option value="price_a4">بطاقات أسعار A4</option></select><button className={button} disabled={!selected.length || !dataReady} onClick={() => setPrintPreview(true)}>فتح معاينة {selected.length} ملصق</button></div></div><Field name="بحث لاختيار الأصناف"><input className={input} value={search} onChange={e => setSearch(e.target.value)} /></Field><div className="grid sm:grid-cols-2 gap-2">{paged(searched).map(p => { const bc = localBarcodes[p.id] || getProductBarcode(p); return <div key={p.id} className={`${box} flex justify-between gap-3 items-start`}><label className="flex gap-3 items-start cursor-pointer flex-1"><input type="checkbox" checked={selected.includes(p.id)} disabled={!selected.includes(p.id) && selected.length >= 24} onChange={e => setSelected(prev => e.target.checked ? [...prev, p.id] : prev.filter(id => id !== p.id))} /><span className="text-sm"><button type="button" className="detail-info-button font-bold text-start" onClick={() => inspectProduct(p)}>{p.name_ar}</button><span className="block text-xs text-slate-500 mt-1">{p.sku || p.id} • {p.price > 0 ? formatPrice(p.price) : 'اسأل عن السعر'}{bc ? ` • EAN: ${bc}` : ' • بدون باركود'}</span></span></label>{!isValidEan13(bc) && <button type="button" className="shrink-0 text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-amber-100 text-amber-900 hover:bg-amber-200" disabled={bcBusyId === p.id} onClick={() => void generateAndSaveBarcode(p)}>توليد 20...</button>}</div>; })}</div></div>;
  if (mode === 'analytics') body = <div className="space-y-4"><div className={`${box} grid sm:grid-cols-3 gap-4`}><Field name="الفترة من"><input className={input} type="date" value={from} onChange={e => setFrom(e.target.value)} /></Field><Field name="الفترة إلى"><input className={input} type="date" value={to} onChange={e => setTo(e.target.value)} /></Field><button className={button} disabled={!!from && !!to && from > to} onClick={() => downloadCsv('JOE_Order_Analytics', ['رقم الطلب', 'التاريخ', 'الحالة', 'حالة الدفع', 'الإجمالي', 'الشحن'], analytics.rows.map(o => [o.order_number, o.created_at, o.order_status, o.payment_status, o.total, o.shipping_fee]))}>تنزيل تقرير الفترة</button></div>{from && to && from > to && <p role="alert" className="text-rose-700">بداية الفترة يجب أن تسبق نهايتها.</p>}<div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">{[['طلبات الفترة', analytics.rows.length], ['طلبات مسلّمة', analytics.delivered.length], ['طلبات ملغاة', analytics.cancelled], ['قيد التنفيذ', analytics.pending], ['قيمة الطلبات المسلّمة', formatPrice(analytics.revenue)], ['الشحن ضمن المسلّم', formatPrice(analytics.shipping)]].map(([name, value], index) => <MetricCard key={name} title={String(name)} value={value} onClick={() => { const rows = analyticsMetricOrders(analytics.rows, index); openDetails({ title: String(name), description: `الطلبات المطابقة للفترة: ${from || 'كل التواريخ'} — ${to || 'حتى الآن'}. ${index === 5 ? 'القيمة المعروضة تجمع رسوم الشحن للطلبات المسلّمة فقط.' : 'الطلبات المسلّمة فقط تدخل في قيمة المبيعات المسلّمة، ولا يمثل ذلك صافي الربح.'}`, rows: orderRows(rows, formatPrice, o => openDetails(orderDetail(o, formatPrice, inspectProduct))) }); }} />)}</div><p className="text-xs text-slate-600">قيمة المسلّم تشمل إجمالي الطلب وتكلفة الشحن المسجلة؛ لا تشمل الملغى أو قيد التنفيذ، ولا تمثل صافي الربح أو كشف البنك.</p><div className="space-y-2">{analytics.rows.map(o => <button type="button" key={o.id} onClick={() => openDetails(orderDetail(o, formatPrice, inspectProduct))} className={`${box} w-full text-start hover:border-amber-400 flex flex-wrap justify-between gap-3 text-sm`}><strong>#{o.order_number}</strong><span>{o.customer_name}</span><span>{o.order_status}</span><strong>{formatPrice(o.total)} ←</strong></button>)}</div></div>;
  return <div className="space-y-4">{!dataReady && mode !== 'pricing' && mode !== 'analytics' && mode !== 'tools' && <p role="status" className="text-sm text-amber-800 bg-amber-50 p-3 rounded-xl">انتظر اكتمال تحميل المخزون الحالي قبل استخراج الملفات.</p>}{notice && <p role="status" className="sticky top-2 z-20 p-3 text-sm font-bold bg-amber-50 border border-amber-300 text-amber-950 rounded-xl shadow-xs">{notice}</p>}{body}<MobileScannerModal open={scannerOpen} onClose={() => { setScannerOpen(false); setScannerTarget(null); }} onDetected={handleScannedCode} title={scannerTarget ? `مسح باركود العلبة للصنف: ${scannerTarget.name_ar}` : 'مسح QR أو باركود للبحث'} /><dialog ref={printDialog} onClose={() => setPrintPreview(false)} className="p-0 rounded-2xl w-[min(1100px,96vw)] bg-white text-slate-900 backdrop:bg-black/50">{printPreview && <div className="p-4 space-y-3"><div className="flex justify-between items-center gap-3"><h2 className="font-bold">{labelMode === 'price_a4' ? 'معاينة بطاقات الأسعار' : 'معاينة ملصقات الباركود EAN-13'}</h2><button className={button} onClick={() => printDialog.current?.close()}>إغلاق المعاينة</button></div><p className="text-xs text-slate-500">استخدم زر الطباعة داخل المعاينة للطباعة مباشرة أو الحفظ كملف PDF.</p><iframe title="معاينة البطاقات والباركود" sandbox="allow-modals allow-scripts" srcDoc={labelMode === 'price_a4' ? priceLabelDocument(products.filter(p => selected.includes(p.id)), settings.store_name_ar) : barcodeStickerDocument(products.filter(p => selected.includes(p.id)).map(p => localBarcodes[p.id] ? { ...p, specs: { ...(p.specs || {}), 'الباركود الدولي': localBarcodes[p.id] } } : p), settings.store_name_ar, labelMode === 'barcode_thermal' ? 'thermal_50x25' : 'a4_grid')} className="w-full h-[70vh] border border-slate-200 rounded-xl" /></div>}</dialog>{['quality','stocktake','reorder','labels'].includes(mode) && <Pagination page={Math.min(page, Math.max(1, Math.ceil(resultCount / 50)))} pages={Math.max(1, Math.ceil(resultCount / 50))} onChange={setPage} />}</div>;
}
