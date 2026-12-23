import React, { useEffect, useMemo, useState } from 'react';
import { Wallet, Save, RefreshCw, Check, AlertCircle } from 'lucide-react';
import type { DepositMode, StoreSettings } from '../../types';
import { calculateDepositAmount, resolveClientDepositSettings } from '../../utils/deposit';

interface DepositSettingsCardProps {
  settings: StoreSettings;
  updateSettings: (partial: Partial<StoreSettings>) => Promise<boolean>;
}

export const DepositSettingsCard: React.FC<DepositSettingsCardProps> = ({
  settings,
  updateSettings,
}) => {
  const resolved = useMemo(() => resolveClientDepositSettings(settings), [settings.deposit_settings]);
  const [mode, setMode] = useState<DepositMode>(resolved.mode);
  const [fixedAmount, setFixedAmount] = useState<number>(resolved.fixed_amount);
  const [percentage, setPercentage] = useState<number>(resolved.percentage);
  const [minAmount, setMinAmount] = useState<number>(resolved.min_amount);
  const [allowCod, setAllowCod] = useState<boolean>(resolved.allow_cod);
  const [togglingNoPay, setTogglingNoPay] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setMode(resolved.mode);
    setFixedAmount(resolved.fixed_amount);
    setPercentage(resolved.percentage);
    setMinAmount(resolved.min_amount);
    setAllowCod(resolved.allow_cod);
  }, [resolved.mode, resolved.fixed_amount, resolved.percentage, resolved.min_amount, resolved.allow_cod]);

  const previewSettings: Partial<StoreSettings> = {
    ...settings,
    deposit_settings: {
      mode,
      fixed_amount: fixedAmount,
      percentage,
      min_amount: minAmount,
      allow_cod: allowCod,
    },
  };

  const sampleMansoura = calculateDepositAmount({
    total: 1200,
    shippingFee: 35,
    governorateIdOrName: 'daqahlia',
    city: 'المنصورة',
    settings: previewSettings,
  });
  const sampleCairo = calculateDepositAmount({
    total: 1200,
    shippingFee: 55,
    governorateIdOrName: 'cairo',
    city: 'القاهرة',
    settings: previewSettings,
  });

  const handleToggleAllowCod = async () => {
    if (togglingNoPay || saving) return;
    const prev = allowCod;
    const next = !prev;
    setAllowCod(next);
    setTogglingNoPay(true);
    setFeedback(null);

    const ok = await updateSettings({
      deposit_settings: {
        mode,
        fixed_amount: Math.max(1, Math.min(50000, Math.round(Number(fixedAmount) || 50))),
        percentage: Math.max(1, Math.min(100, Number(percentage) || 10)),
        min_amount: Math.max(0, Math.min(50000, Math.round(Number(minAmount) || 0))),
        allow_cod: next,
      },
    });

    setTogglingNoPay(false);
    if (!ok) {
      setAllowCod(prev);
      setFeedback({ type: 'err', text: 'تعذر تحديث وضع الاختبار بدون دفع. تأكد من اتصالك وصلاحية حسابك.' });
      return;
    }
    setFeedback({
      type: 'ok',
      text: next
        ? 'تم تفعيل وضع الاختبار: يمكن الآن إتمام الطلبات من صفحة الدفع بدون دفع أي مبلغ. تذكّر إغلاقه قبل استقبال عملاء فعليين!'
        : 'تم إغلاق وضع الاختبار: الدفع الإلكتروني عبر Paymob أصبح إجبارياً مرة أخرى لجميع العملاء.',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);

    const ok = await updateSettings({
      deposit_settings: {
        mode,
        fixed_amount: Math.max(1, Math.min(50000, Math.round(Number(fixedAmount) || 50))),
        percentage: Math.max(1, Math.min(100, Number(percentage) || 10)),
        min_amount: Math.max(0, Math.min(50000, Math.round(Number(minAmount) || 0))),
        allow_cod: allowCod,
      },
    });

    setSaving(false);
    setFeedback(
      ok
        ? { type: 'ok', text: 'تم حفظ قواعد العربون المبدئي وتطبيقها على صفحة إتمام الطلب فوراً.' }
        : { type: 'err', text: 'تعذر حفظ إعدادات العربون. تأكد من اتصالك بالإنترنت وصلاحية حسابك.' }
    );
  };

  return (
    <form
      onSubmit={handleSave}
      className="p-6 rounded-3xl bg-white border border-slate-200 space-y-5 font-cairo"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-amber-700 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-black text-base text-slate-900">
              سياسة العربون المبدئي (Minimum Deposit) وإلغاء الدفع عند الاستلام بدون عربون
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              اختر طريقة حساب العربون الإلزامي الذي يدفعه العميل عبر البطاقة أو المحافظ الإلكترونية (Paymob) قبل الشحن.
            </p>
          </div>
        </div>
      </div>

      {/* Test Mode Toggle: Allow completing orders without payment */}
      <div
        className={`p-4 rounded-2xl border-2 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          allowCod
            ? 'border-amber-500 bg-amber-50 shadow-sm'
            : 'border-slate-200 bg-slate-50'
        }`}
      >
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-black text-sm text-slate-900">
              وضع الاختبار: السماح بإتمام الطلب بدون دفع (0 ج.م الآن)
            </h4>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                allowCod
                  ? 'bg-rose-100 text-rose-800 border border-rose-300'
                  : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
              }`}
            >
              {allowCod ? 'مفعّل — للاختبار فقط!' : 'مغلق (الدفع إجباري)'}
            </span>
          </div>
          <p className="text-[11px] text-slate-700 leading-relaxed">
            يتيح إتمام الأوردرات من صفحة الدفع مباشرة بدون تحويل لبوابة Paymob لتجربة الطلبات وسكريبت سهل والفواتير.
            <strong> أغلقه فور انتهاء الاختبار وقبل استقبال عملاء فعليين.</strong>
          </p>
        </div>

        <button
          id="admin-toggle-test-no-payment"
          type="button"
          role="switch"
          aria-checked={allowCod}
          data-testid="admin-test-no-payment-toggle"
          disabled={togglingNoPay || saving}
          onClick={() => void handleToggleAllowCod()}
          className={`shrink-0 px-4 py-2.5 rounded-xl font-black text-xs transition-all disabled:opacity-50 cursor-pointer ${
            allowCod
              ? 'bg-rose-600 hover:bg-rose-500 text-white'
              : 'bg-amber-500 hover:bg-amber-400 text-black'
          }`}
        >
          {togglingNoPay
            ? 'جاري التحديث...'
            : allowCod
              ? 'إيقاف وضع الاختبار الآن'
              : 'تفعيل الإتمام بدون دفع (اختبار)'}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <label
          className={`p-4 rounded-2xl border-2 cursor-pointer transition-all space-y-1.5 ${
            mode === 'fixed' ? 'border-amber-500 bg-amber-50' : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
          }`}
        >
          <div className="flex items-center gap-2 font-black text-slate-900">
            <input
              type="radio"
              name="deposit_mode"
              checked={mode === 'fixed'}
              onChange={() => setMode('fixed')}
              className="accent-amber-600"
            />
            <span>مبلغ ثابت (الافتراضي 50 ج.م)</span>
          </div>
          <p className="text-[11px] text-slate-600">
            يدفع العميل نفس مبلغ العربون الثابت لأي أوردر في جميع المحافظات.
          </p>
        </label>

        <label
          className={`p-4 rounded-2xl border-2 cursor-pointer transition-all space-y-1.5 ${
            mode === 'percentage' ? 'border-amber-500 bg-amber-50' : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
          }`}
        >
          <div className="flex items-center gap-2 font-black text-slate-900">
            <input
              type="radio"
              name="deposit_mode"
              checked={mode === 'percentage'}
              onChange={() => setMode('percentage')}
              className="accent-amber-600"
            />
            <span>نسبة مئوية % من الأوردر</span>
          </div>
          <p className="text-[11px] text-slate-600">
            يتحسب العربون كنسبة مئوية من إجمالي قيمة الطلب (مع حد أدنى اختياري).
          </p>
        </label>

        <label
          className={`p-4 rounded-2xl border-2 cursor-pointer transition-all space-y-1.5 ${
            mode === 'shipping_fee' ? 'border-amber-500 bg-amber-50' : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
          }`}
        >
          <div className="flex items-center gap-2 font-black text-slate-900">
            <input
              type="radio"
              name="deposit_mode"
              checked={mode === 'shipping_fee'}
              onChange={() => setMode('shipping_fee')}
              className="accent-amber-600"
            />
            <span>بقيمة مصاريف الشحن للمحافظة</span>
          </div>
          <p className="text-[11px] text-slate-600">
            العربون يكون بنفس ثمن التوصيل للمحافظة التي يختارها العميل.
          </p>
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
        {mode === 'fixed' && (
          <div>
            <label className="block font-bold text-slate-800 mb-1">قيمة العربون الثابت (ج.م):</label>
            <input
              type="number"
              min={1}
              max={50000}
              value={fixedAmount}
              onChange={(e) => setFixedAmount(Number(e.target.value))}
              className="w-full bg-slate-100 border border-slate-200 rounded-xl px-4 py-2.5 text-slate-900 font-mono font-bold"
            />
          </div>
        )}

        {mode === 'percentage' && (
          <div>
            <label className="block font-bold text-slate-800 mb-1">نسبة العربون % من الطلب:</label>
            <input
              type="number"
              min={1}
              max={100}
              step="0.5"
              value={percentage}
              onChange={(e) => setPercentage(Number(e.target.value))}
              className="w-full bg-slate-100 border border-slate-200 rounded-xl px-4 py-2.5 text-slate-900 font-mono font-bold"
            />
          </div>
        )}

        {(mode === 'percentage' || mode === 'shipping_fee') && (
          <div>
            <label className="block font-bold text-slate-800 mb-1">
              {mode === 'percentage'
                ? 'الحد الأدنى للعربون (ج.م — 0 بدون حد):'
                : 'حد أدنى احتياطي لو الشحن مجاني (ج.م):'}
            </label>
            <input
              type="number"
              min={0}
              max={50000}
              value={minAmount}
              onChange={(e) => setMinAmount(Number(e.target.value))}
              className="w-full bg-slate-100 border border-slate-200 rounded-xl px-4 py-2.5 text-slate-900 font-mono font-bold"
            />
          </div>
        )}

        <div className="sm:col-span-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <span className="font-bold text-slate-700">معاينة حسابية حية (لأوردر بقيمة 1,200 ج.م):</span>
          <div className="flex flex-wrap gap-3 font-bold">
            <span className="px-3 py-1 rounded-xl bg-amber-100 text-amber-900">
              المنصورة / الدقهلية (شحن 35): العربون = {sampleMansoura} ج.م
            </span>
            <span className="px-3 py-1 rounded-xl bg-slate-900 text-amber-400">
              القاهرة (شحن 55): العربون = {sampleCairo} ج.م
            </span>
          </div>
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

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-amber-400 font-black text-xs inline-flex items-center gap-2"
        >
          {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>{saving ? 'جاري الحفظ...' : 'حفظ سياسة العربون المبدئي'}</span>
        </button>
      </div>
    </form>
  );
};
