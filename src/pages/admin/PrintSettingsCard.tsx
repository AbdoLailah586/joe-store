import React, { useEffect, useMemo, useState } from 'react';
import { Printer, Save, RefreshCw, Check, AlertCircle, Copy, KeyRound, Eye, Play, Monitor } from 'lucide-react';
import { PrintTemplateSettings, StoreSettings } from '../../types';
import {
  PRINT_PAPER_PRESETS,
  buildOrderPrintDocumentHtml,
  buildSampleOrderForPrintPreview,
  printOrderDocument,
  resolvePrintSettings,
} from '../../utils/invoiceGenerator';
import { neonDb } from '../../services/neonDb';

interface PrintSettingsCardProps {
  settings: StoreSettings;
  updateSettings: (partial: Partial<StoreSettings>) => Promise<boolean>;
}

export const PrintSettingsCard: React.FC<PrintSettingsCardProps> = ({ settings, updateSettings }) => {
  const initial = useMemo(() => resolvePrintSettings(settings), [settings.print_settings]);
  const [draft, setDraft] = useState<PrintTemplateSettings>(initial);
  const [stationToken, setStationToken] = useState<string>('');
  const [loadingToken, setLoadingToken] = useState(false);
  const [regeneratingToken, setRegeneratingToken] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  useEffect(() => {
    setDraft(resolvePrintSettings(settings));
  }, [settings.print_settings]);

  useEffect(() => {
    let active = true;
    setLoadingToken(true);
    neonDb
      .getPrintAdminConfig()
      .then((res) => {
        if (!active) return;
        const tok = res?.print_settings?.print_station_token || '';
        if (tok) setStationToken(tok);
      })
      .finally(() => {
        if (active) setLoadingToken(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const previewSettings: Partial<StoreSettings> = useMemo(
    () => ({
      ...settings,
      print_settings: draft,
    }),
    [settings, draft]
  );

  const sampleOrder = useMemo(() => buildSampleOrderForPrintPreview(previewSettings), [previewSettings]);

  const previewHtml = useMemo(
    () => buildOrderPrintDocumentHtml(sampleOrder, previewSettings, { autoPrint: false }),
    [sampleOrder, previewSettings]
  );

  const resolved = useMemo(() => resolvePrintSettings(previewSettings), [previewSettings]);

  const handlePresetChange = (presetKey: NonNullable<PrintTemplateSettings['paper_preset']>) => {
    const preset = PRINT_PAPER_PRESETS[presetKey];
    setDraft((prev) => ({
      ...prev,
      paper_preset: presetKey,
      ...(presetKey !== 'custom'
        ? {
            paper_width_mm: preset.widthMm,
            paper_height_mm: preset.heightMm,
            margin_mm: preset.marginMm,
          }
        : {}),
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    const clean = resolvePrintSettings({ ...settings, print_settings: draft });
    const ok = await updateSettings({ print_settings: clean });
    setSaving(false);
    setFeedback(
      ok
        ? { type: 'ok', text: 'تم حفظ إعدادات الطباعة والمقاسات بنجاح — ستعمل على المتصفح وجهاز الفرع فوراً.' }
        : { type: 'err', text: 'تعذر حفظ إعدادات الطباعة. تأكد من اتصالك وصلاحياتك.' }
    );
  };

  const handleRegenerateToken = async () => {
    if (!confirm('توليد رمز جديد سيفصل جهاز الفرع القديم حتى تُدخل الرمز الجديد فيه. هل تريد المتابعة؟')) {
      return;
    }
    setRegeneratingToken(true);
    const res = await neonDb.regeneratePrintStationToken();
    setRegeneratingToken(false);
    if (res?.success && res.print_station_token) {
      setStationToken(res.print_station_token);
      setFeedback({ type: 'ok', text: 'تم توليد رمز اتصال جديد لمحطة طباعة الفرع.' });
    } else {
      setFeedback({ type: 'err', text: 'تعذر تحديث رمز محطة الطباعة.' });
    }
  };

  const handleCopyToken = async () => {
    if (!stationToken || typeof navigator === 'undefined' || !navigator.clipboard) return;
    await navigator.clipboard.writeText(stationToken).catch(() => {});
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 2000);
  };

  return (
    <div className="p-6 rounded-3xl bg-white border border-slate-200 space-y-6 font-cairo">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-amber-700 flex items-center justify-center shrink-0">
            <Printer className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-black text-base text-slate-900">
              نظام طباعة الفواتير وبوالص الشحن التلقائي (Branch Auto-Print)
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              اضبط مقاس الطابعة الآن أو عند شراء طابعة الفرع (بوليصة حرارية، رول كاشير، أو A4) بأي أبعاد مخصصة بالملليمتر.
            </p>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-slate-900 text-white text-xs font-black cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={Boolean(draft.auto_print_enabled)}
            onChange={(e) => setDraft((prev) => ({ ...prev, auto_print_enabled: e.target.checked }))}
            className="accent-amber-400 w-4 h-4"
          />
          <span>{draft.auto_print_enabled ? 'الطباعة التلقائية مفعّلة' : 'الطباعة التلقائية متوقفة'}</span>
        </label>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Controls */}
        <div className="lg:col-span-7 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">مقاس الورق / الطابعة:</label>
              <select
                value={draft.paper_preset || 'label_100x150'}
                onChange={(e) =>
                  handlePresetChange(e.target.value as NonNullable<PrintTemplateSettings['paper_preset']>)
                }
                className="w-full bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-900 font-bold"
              >
                {(Object.keys(PRINT_PAPER_PRESETS) as NonNullable<PrintTemplateSettings['paper_preset']>[]).map(
                  (key) => (
                    <option key={key} value={key}>
                      {PRINT_PAPER_PRESETS[key].labelAr}
                    </option>
                  )
                )}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">نوع القالب المطبوع:</label>
              <select
                value={draft.template_mode || 'combined'}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    template_mode: e.target.value as NonNullable<PrintTemplateSettings['template_mode']>,
                  }))
                }
                className="w-full bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 text-slate-900 font-bold"
              >
                <option value="combined">بوليصة شحن + فاتورة مدمجة (الأفضل للفرع)</option>
                <option value="waybill">بوليصة شحن وتوصيل فقط (للمندوب)</option>
                <option value="invoice">فاتورة مبيعات وضمان فقط</option>
              </select>
            </div>
          </div>

          {/* Exact Custom Dimensions in mm */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
            <p className="font-bold text-slate-800">المقاسات الدقيقة بالمليمتر (مم) — تتكيف مع أي طابعة:</p>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">العرض (مم)</label>
                <input
                  type="number"
                  min={40}
                  max={260}
                  value={draft.paper_width_mm ?? resolved.paper_width_mm}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      paper_preset: 'custom',
                      paper_width_mm: Number(e.target.value),
                    }))
                  }
                  className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-slate-900 font-mono text-center"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">الارتفاع (مم)</label>
                <input
                  type="number"
                  min={40}
                  max={420}
                  value={draft.paper_height_mm ?? resolved.paper_height_mm}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      paper_preset: 'custom',
                      paper_height_mm: Number(e.target.value),
                    }))
                  }
                  className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-slate-900 font-mono text-center"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">الهوامش (مم)</label>
                <input
                  type="number"
                  min={0}
                  max={25}
                  value={draft.margin_mm ?? resolved.margin_mm}
                  onChange={(e) => setDraft((prev) => ({ ...prev, margin_mm: Number(e.target.value) }))}
                  className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-slate-900 font-mono text-center"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">حجم الخط (×)</label>
                <input
                  type="number"
                  step={0.05}
                  min={0.7}
                  max={1.45}
                  value={draft.font_scale ?? resolved.font_scale}
                  onChange={(e) => setDraft((prev) => ({ ...prev, font_scale: Number(e.target.value) }))}
                  className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-slate-900 font-mono text-center"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">عدد النسخ</label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={draft.copies ?? resolved.copies}
                  onChange={(e) => setDraft((prev) => ({ ...prev, copies: Number(e.target.value) }))}
                  className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-slate-900 font-mono text-center"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { key: 'show_logo', label: 'إظهار اللوجو الذهبي' },
              { key: 'show_qr', label: 'رمز QR للفاتورة' },
              { key: 'show_prices', label: 'إظهار أسعار القطع' },
              { key: 'show_item_sku', label: 'كود الصنف SKU' },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-100 border border-slate-200 cursor-pointer font-bold text-slate-800"
              >
                <input
                  type="checkbox"
                  checked={Boolean((draft as any)[item.key] ?? true)}
                  onChange={(e) => setDraft((prev) => ({ ...prev, [item.key]: e.target.checked }))}
                  className="accent-slate-900 w-3.5 h-3.5"
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">اسم طابعة الفرع (للوكيل الصامت في ويندوز — اختياري):</label>
              <input
                type="text"
                dir="ltr"
                value={draft.printer_name || ''}
                onChange={(e) => setDraft((prev) => ({ ...prev, printer_name: e.target.value }))}
                placeholder="مثال: Xprinter XP-420B أو الافتراضية"
                className="w-full bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">ملاحظة ثابتة أسفل الفاتورة / البوليصة:</label>
              <input
                type="text"
                value={draft.footer_note || ''}
                onChange={(e) => setDraft((prev) => ({ ...prev, footer_note: e.target.value }))}
                placeholder="تُراجع المنتجات وتُفحص بالضمان الرسمي..."
                className="w-full bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 text-xs"
              />
            </div>
          </div>

          {/* Branch Print Agent Connection Section */}
          <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-300/70 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-black text-slate-900">
                <Monitor className="w-4 h-4 text-amber-700" />
                <span>ربط لابتوب تجهيز الطلبات في الفرع (الطباعة الفورية)</span>
              </div>
              <button
                type="button"
                disabled={regeneratingToken}
                onClick={handleRegenerateToken}
                className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-[11px] font-bold inline-flex items-center gap-1"
              >
                <KeyRound className="w-3 h-3" />
                <span>{regeneratingToken ? 'جاري التوليد...' : 'توليد رمز جديد'}</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-700 leading-relaxed">
              للطباعة الفورية بمجرد تأكيد أي طلب أونلاين: شغّل ملف{' '}
              <code dir="ltr" className="px-1.5 py-0.5 rounded bg-white border border-amber-200 font-mono text-[10px]">
                تشغيل_طابعة_الفواتير.bat
              </code>{' '}
              على كمبيوتر الفرع المتصل بالطابعة، أو اترك تبويب <strong>التجهيز والشحن ← محطة الطباعة التلقائية</strong> مفتوحاً.
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                dir="ltr"
                value={loadingToken ? 'Loading token...' : stationToken || 'اضغط توليد رمز للربط'}
                className="flex-1 bg-white border border-amber-200 rounded-xl px-3 py-2 font-mono text-[11px] text-slate-800"
              />
              <button
                type="button"
                onClick={handleCopyToken}
                disabled={!stationToken}
                className="px-3 py-2 rounded-xl bg-slate-900 text-amber-400 font-bold text-xs inline-flex items-center gap-1 shrink-0"
              >
                {copiedToken ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedToken ? 'تم النسخ' : 'نسخ الرمز'}</span>
              </button>
            </div>
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-2xl text-xs font-bold flex items-center gap-2 ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border border-rose-200'
              }`}
            >
              {feedback.type === 'ok' ? <Check className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => printOrderDocument(sampleOrder, previewSettings)}
              className="px-4 py-2.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 font-black text-xs inline-flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              <span>طباعة تجربة الآن ({resolved.paper_width_mm}×{resolved.paper_height_mm} مم)</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-amber-400 font-black text-xs inline-flex items-center gap-2"
            >
              {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>{saving ? 'جاري الحفظ...' : 'حفظ إعدادات الطابعة والقالب'}</span>
            </button>
          </div>
        </div>

        {/* Right Live Preview */}
        <div className="lg:col-span-5 flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-700">
            <span className="inline-flex items-center gap-1.5">
              <Eye className="w-4 h-4 text-amber-700" />
              <span>معاينة حية للقالب ({resolved.paper_width_mm} × {resolved.paper_height_mm} مم)</span>
            </span>
            <span className="text-[11px] text-slate-500 font-mono">
              {resolved.copies} {resolved.copies === 1 ? 'copy' : 'copies'}
            </span>
          </div>
          <div className="flex-1 min-h-[420px] rounded-2xl bg-slate-200/80 border border-slate-300 p-3 flex items-start justify-center overflow-auto">
            <iframe
              title="معاينة البوليصة والفاتورة"
              srcDoc={previewHtml}
              style={{
                width: `${Math.min(460, Math.max(220, resolved.paper_width_mm * 3.1))}px`,
                height: '440px',
              }}
              className="bg-white rounded-xl shadow-lg border border-slate-300"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
