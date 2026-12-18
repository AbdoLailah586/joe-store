import React, { useState, useRef } from 'react';
import {
  X,
  FileSpreadsheet,
  Upload,
  Download,
  CheckCircle,
  AlertCircle,
  FileCheck,
  Sparkles,
  ArrowRight,
  Database,
  Trash2
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useLanguage } from '../context/LanguageContext';
import { downloadSampleExcelTemplate, parseExcelFile, ParsedProductResult } from '../utils/excelParser';
import { validateSpreadsheetFile } from '../utils/fileValidation';
import confetti from 'canvas-confetti';

interface ExcelImportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ExcelImportModal: React.FC<ExcelImportModalProps> = ({ isOpen, onClose }) => {
  const { bulkAddProducts } = useStore();
  const { t, formatPrice, language, isRTL } = useLanguage();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [parseResult, setParseResult] = useState<ParsedProductResult | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  if (!isOpen) return null;

  const handleFileChange = async (file: File) => {
    const check = validateSpreadsheetFile(file);
    if (!check.valid) {
      setErrorMsg(check.error || (language === 'ar' ? 'يرجى اختيار ملف Excel صالح بحد أقصى 20 ميجابايت.' : 'Please select a valid Excel/CSV file (max 20 MB).'));
      return;
    }

    setSelectedFile(file);
    setErrorMsg('');
    setIsParsing(true);

    try {
      const result = await parseExcelFile(file);
      setParseResult(result);
    } catch (err: any) {
      setErrorMsg(err.message || (language === 'ar' ? 'فشل معالجة ملف Excel.' : 'Failed to parse spreadsheet file.'));
      setParseResult(null);
    } finally {
      setIsParsing(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileChange(e.dataTransfer.files[0]);
    }
  };

  const handleConfirmImport = () => {
    if (!parseResult || parseResult.validProducts.length === 0) return;

    bulkAddProducts(parseResult.validProducts);

    // Trigger celebratory confetti!
    try {
      confetti({
        particleCount: 80,
        spread: 70,
        origin: { y: 0.6 }
      });
    } catch (e) {}

    onClose();
  };

  const resetSelection = () => {
    setSelectedFile(null);
    setParseResult(null);
    setErrorMsg('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-4xl bg-white border border-amber-500/40 rounded-3xl shadow-2xl overflow-hidden text-slate-900 flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="p-6 bg-white border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-amber-500/20 text-amber-700 border border-amber-500/30">
              <FileSpreadsheet className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 font-cairo flex items-center gap-2">
                <span>{t('bulkExcelImport')}</span>
                <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-700 font-normal">
                  {language === 'ar' ? 'Excel و CSV' : 'Excel & CSV'}
                </span>
              </h2>
              <p className="text-xs text-slate-600 font-cairo">
                {language === 'ar' ? 'أضف مئات المنتجات دفعة واحدة بكل سهولة عبر رفع ملف Excel معد مسبقاً.' : 'Add hundreds of products in one batch by uploading a prepared Excel or CSV file.'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-100 text-slate-600 hover:text-slate-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* Step 1: Download Template Button */}
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Download className="w-5 h-5 text-amber-700 flex-shrink-0" />
              <div>
                <h4 className="text-xs font-bold text-amber-700">
                  {language === 'ar' ? 'هل تحتاج إلى نموذج جاهز لتعبئة بيانات منتجاتك؟' : 'Need a ready-made spreadsheet template?'}
                </h4>
                <p className="text-[11px] text-slate-600">
                  {language === 'ar' ? 'قم بتحميل ملف Excel منسق وجاهز يحتوي على الأعمدة المطلوبة وأمثلة توضيحية.' : 'Download a pre-formatted Excel file with all required columns and sample rows.'}
                </p>
              </div>
            </div>

            <button
              onClick={downloadSampleExcelTemplate}
              className="w-full sm:w-auto px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold flex items-center justify-center gap-2 shadow-sm font-cairo transition-all active:scale-95"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t('downloadTemplate')}</span>
            </button>
          </div>

          {/* Step 2: Upload Drag & Drop Area */}
          {!parseResult ? (
            <div
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-3xl p-10 text-center cursor-pointer transition-all flex flex-col items-center justify-center space-y-4 ${
                isDragging
                  ? 'border-amber-400 bg-amber-500/15 scale-[1.01]'
                  : 'border-slate-200 hover:border-amber-500/40 bg-slate-100/50 hover:bg-slate-100'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => e.target.files?.[0] && handleFileChange(e.target.files[0])}
                className="hidden"
              />

              <div className="w-16 h-16 rounded-2xl bg-amber-500/20 text-amber-700 flex items-center justify-center shadow-inner">
                <Upload className="w-8 h-8 animate-bounce" />
              </div>

              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-1">
                  {language === 'ar' ? 'اسحب وأفلت ملف Excel هنا، أو انقر لاختيار الملف' : 'Drag & drop an Excel/CSV file here, or click to browse'}
                </h3>
                <p className="text-xs text-slate-600">
                  {language === 'ar' ? 'يدعم ملفات .xlsx, .xls, .csv بحجم حتى 20 ميجابايت' : 'Supports .xlsx, .xls, .csv files up to 20 MB'}
                </p>
              </div>

              {isParsing && (
                <div className="flex items-center gap-2 text-xs font-bold text-amber-700 bg-slate-100 px-4 py-2 rounded-full border border-amber-500/30">
                  <div className="w-3.5 h-3.5 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
                  <span>{language === 'ar' ? 'جاري فحص وقراءة بيانات الملف...' : 'Scanning and parsing file...'}</span>
                </div>
              )}
            </div>
          ) : (
            /* Step 3: Parse Result & Preview Grid */
            <div className="space-y-4">
              <div className="flex items-center justify-between p-4 rounded-2xl bg-slate-100 border border-slate-200">
                <div className="flex items-center gap-3">
                  <FileCheck className="w-6 h-6 text-emerald-700" />
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 flex items-center gap-2">
                      <span>{language === 'ar' ? `الملف: ${selectedFile?.name}` : `File: ${selectedFile?.name}`}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-700 font-normal">
                        {language === 'ar' ? 'تمت القراءة بنجاح' : 'Parsed successfully'}
                      </span>
                    </h4>
                    <p className="text-[11px] text-slate-600">
                      {language === 'ar'
                        ? <>تم استخراج <strong className="text-amber-700">{parseResult.validProducts.length}</strong> منتج صالح للإضافة من أصل {parseResult.totalRows} صف في الملف.</>
                        : <>Extracted <strong className="text-amber-700">{parseResult.validProducts.length}</strong> valid products out of {parseResult.totalRows} rows.</>}
                    </p>
                  </div>
                </div>

                <button
                  onClick={resetSelection}
                  className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 border border-rose-500/30 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{language === 'ar' ? 'تغيير الملف' : 'Change File'}</span>
                </button>
              </div>

              {/* Error messages if any */}
              {parseResult.errors.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 space-y-1">
                  <div className="font-bold flex items-center gap-1.5 text-amber-700">
                    <AlertCircle className="w-4 h-4" />
                    <span>{language === 'ar' ? `تنبيهات وتجاوزات في بعض الصفوف (${parseResult.errors.length}):` : `Row warnings & skips (${parseResult.errors.length}):`}</span>
                  </div>
                  <ul className="list-disc list-inside space-y-0.5 text-[11px] text-slate-600 max-h-24 overflow-y-auto">
                    {parseResult.errors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Preview Table */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden bg-slate-100/60 max-h-64 overflow-y-auto">
                <table className={`w-full ${isRTL ? 'text-right' : 'text-left'} text-xs`}>
                  <thead className="bg-white text-slate-600 text-[11px] font-bold sticky top-0">
                    <tr>
                      <th className="p-3">#</th>
                      <th className="p-3">{language === 'ar' ? 'اسم المنتج' : 'Product'}</th>
                      <th className="p-3">{language === 'ar' ? 'القسم' : 'Category'}</th>
                      <th className="p-3">{language === 'ar' ? 'الماركة' : 'Brand'}</th>
                      <th className="p-3">{language === 'ar' ? 'الحالة' : 'Condition'}</th>
                      <th className="p-3">{language === 'ar' ? 'البطارية' : 'Battery'}</th>
                      <th className="p-3">{language === 'ar' ? 'السعر' : 'Price'}</th>
                      <th className="p-3">{language === 'ar' ? 'الكمية' : 'Stock'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-slate-600">
                    {parseResult.validProducts.slice(0, 15).map((prod, idx) => (
                      <tr key={idx} className="hover:bg-slate-100">
                        <td className="p-3 text-slate-500">{idx + 1}</td>
                        <td className="p-3 font-bold text-slate-900 truncate max-w-xs">{language === 'ar' ? (prod.name_ar || prod.name_en) : (prod.name_en || prod.name_ar)}</td>
                        <td className="p-3">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px]">
                            {prod.category}
                          </span>
                        </td>
                        <td className="p-3">{prod.brand}</td>
                        <td className="p-3">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] ${
                            prod.condition === 'mint' ? 'bg-amber-500/20 text-amber-700' : 'bg-emerald-500/20 text-emerald-700'
                          }`}>
                            {prod.condition === 'mint' ? (language === 'ar' ? 'كسر زيرو' : 'Mint') : (language === 'ar' ? 'جديد' : 'New')}
                          </span>
                        </td>
                        <td className="p-3">
                          {prod.battery_health ? (
                            <span className="text-emerald-700 font-bold">{prod.battery_health}%</span>
                          ) : (
                            <span className="text-slate-500">-</span>
                          )}
                        </td>
                        <td className="p-3 font-bold text-amber-700 font-outfit">
                          {formatPrice(prod.price || 0)}
                        </td>
                        <td className="p-3">{prod.stock}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {parseResult.validProducts.length > 15 && (
                <p className="text-[11px] text-slate-500 text-center">
                  {language === 'ar' ? `+ ${parseResult.validProducts.length - 15} منتجات أخرى ستتم إضافتها تلقائياً` : `+ ${parseResult.validProducts.length - 15} additional products will be imported`}
                </p>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-500/30 text-xs text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-6 bg-white border-t border-slate-200 flex items-center justify-between gap-3">
          <button
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-100 text-xs font-semibold text-slate-600"
          >
            {language === 'ar' ? 'إلغاء' : 'Cancel'}
          </button>

          {parseResult && parseResult.validProducts.length > 0 && (
            <button
              onClick={handleConfirmImport}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-extrabold text-xs flex items-center gap-2 shadow-glow-gold transition-all active:scale-95"
            >
              <Database className="w-4 h-4" />
              <span>{language === 'ar' ? `تأكيد استيراد (${parseResult.validProducts.length}) منتج إلى المتجر الآن` : `Import (${parseResult.validProducts.length}) Products Now`}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
