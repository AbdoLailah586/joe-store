import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Coins,
  Gift,
  Clock,
  CheckCircle,
  Power,
  Search,
  RefreshCw,
  Sliders,
  Users,
  ShoppingBag,
  MessageSquare,
  Plus,
  Minus,
  AlertCircle
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useLanguage } from '../../context/LanguageContext';
import { neonDb } from '../../services/neonDb';
import { PointsLedgerEntry, PointsSettings } from '../../types';

const DEFAULT_POINTS_CFG: PointsSettings = {
  enabled: true,
  welcome_bonus_points: 50,
  welcome_discount_code: '',
  points_per_100_egp: 5,
  min_order_amount_for_points: 0,
  review_bonus_points: 20,
  award_review_on_approval: true,
  expiry_months: 6,
  egp_per_point: 1,
  min_redeem_points: 20,
  max_redeem_percent_of_order: 50,
  award_order_on: 'order_placed'
};

const SOURCE_LABELS: Record<string, { label: string; color: string }> = {
  welcome_bonus: { label: 'مكافأة حساب جديد', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  order_reward: { label: 'نقاط طلب', color: 'bg-amber-50 text-amber-700 border-amber-200' },
  review_bonus: { label: 'مكافأة تقييم', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  order_redeem: { label: 'استبدال بخصم', color: 'bg-purple-50 text-purple-700 border-purple-200' },
  admin_grant: { label: 'منحة إدارية', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  admin_deduct: { label: 'خصم إداري', color: 'bg-rose-50 text-rose-700 border-rose-200' },
  refund_restore: { label: 'استرجاع نقاط', color: 'bg-sky-50 text-sky-700 border-sky-200' },
  order_cancel_reversal: { label: 'إلغاء طلب', color: 'bg-rose-50 text-rose-700 border-rose-200' }
};

export function PointsPanel() {
  const { settings, syncLocalSettings } = useStore();
  const { formatPrice } = useLanguage();

  const [cfg, setCfg] = useState<PointsSettings>(() => ({
    ...DEFAULT_POINTS_CFG,
    ...(settings?.points_settings || {})
  }));
  const [summary, setSummary] = useState({
    total_active_points: 0,
    total_earned_points: 0,
    total_redeemed_points: 0,
    participating_users: 0
  });
  const [customers, setCustomers] = useState<any[]>([]);
  const [ledger, setLedger] = useState<PointsLedgerEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Manual adjustment state
  const [selectedCustomer, setSelectedCustomer] = useState<any | null>(null);
  const [adjMode, setAdjMode] = useState<'add' | 'deduct'>('add');
  const [adjPoints, setAdjPoints] = useState<number>(50);
  const [adjNote, setAdjNote] = useState('');
  const [adjBusy, setAdjBusy] = useState(false);

  const loadOverview = async () => {
    setLoading(true);
    try {
      const data = await neonDb.getAdminPointsOverview();
      if (data) {
        if (data.settings) setCfg({ ...DEFAULT_POINTS_CFG, ...data.settings });
        if (data.summary) setSummary(data.summary);
        setCustomers(Array.isArray(data.customers) ? data.customers : []);
        setLedger(Array.isArray(data.recent_ledger) ? data.recent_ledger : []);
      }
    } catch {
      setStatusMsg({ type: 'err', text: 'تعذر تحميل بيانات نظام النقاط حالياً.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview();
  }, []);

  const persistConfig = async (nextCfg: PointsSettings, successText?: string) => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await neonDb.savePointsSettings(nextCfg);
      if (res?.success) {
        const savedCfg = res.points_settings || nextCfg;
        setCfg(savedCfg);
        if (typeof syncLocalSettings === 'function') {
          syncLocalSettings({ points_settings: savedCfg });
        }
        setStatusMsg({ type: 'ok', text: successText || 'تم حفظ إعدادات نظام النقاط والمكافآت بنجاح.' });
      } else {
        setStatusMsg({ type: 'err', text: 'لم يتم حفظ الإعدادات. تأكد من الاتصال والصلاحيات.' });
      }
    } catch (err: any) {
      setStatusMsg({ type: 'err', text: err?.message || 'حدث خطأ أثناء الحفظ.' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleMaster = () => {
    const nextEnabled = !cfg.enabled;
    const nextCfg: PointsSettings = { ...cfg, enabled: nextEnabled };
    setCfg(nextCfg);
    void persistConfig(
      nextCfg,
      nextEnabled ? 'تم تشغيل وتفعيل نظام النقاط والمكافآت بالكامل.' : 'تم إيقاف نظام النقاط مؤقتاً.'
    );
  };

  const handleAdjustPoints = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer || adjBusy) return;
    const amount = Math.max(1, Math.round(Number(adjPoints || 0)));
    const deltaPoints = adjMode === 'add' ? amount : -amount;
    setAdjBusy(true);
    setStatusMsg(null);
    try {
      const res = await neonDb.adminAdjustUserPoints({
        userId: selectedCustomer.id,
        deltaPoints,
        note: adjNote.trim() || undefined,
        expiryMonths: cfg.expiry_months
      });
      if (res?.success) {
        setStatusMsg({
          type: 'ok',
          text:
            adjMode === 'add'
              ? `تمت إضافة ${amount} نقطة إلى رصيد ${selectedCustomer.name}.`
              : `تم خصم ${amount} نقطة من رصيد ${selectedCustomer.name}.`
        });
        setSelectedCustomer(null);
        setAdjNote('');
        await loadOverview();
      } else {
        setStatusMsg({ type: 'err', text: res?.error || 'تعذر تعديل رصيد العميل.' });
      }
    } catch (err: any) {
      setStatusMsg({ type: 'err', text: err?.message || 'تعذر تعديل رصيد العميل.' });
    } finally {
      setAdjBusy(false);
    }
  };

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) => {
      const hay = `${c.name || ''} ${c.phone || ''} ${c.email || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [customers, searchQuery]);

  const activeCoupons = useMemo(
    () => (Array.isArray(settings?.coupons) ? settings.coupons.filter((c: any) => c?.active !== false && c?.code) : []),
    [settings?.coupons]
  );

  return (
    <div className="space-y-6 font-cairo" dir="rtl" data-testid="admin-points-panel">
      {/* Master ON / OFF Header Card */}
      <div
        className={`rounded-3xl border p-6 shadow-sm transition-colors ${
          cfg.enabled ? 'bg-emerald-50/60 border-emerald-200' : 'bg-rose-50/70 border-rose-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                cfg.enabled ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
              }`}
            >
              <Coins className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-black text-slate-900">إدارة نظام النقاط والمكافآت</h2>
                <span
                  className={`px-3 py-0.5 rounded-full text-xs font-bold border ${
                    cfg.enabled
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                      : 'bg-rose-100 text-rose-800 border-rose-300'
                  }`}
                >
                  {cfg.enabled ? 'النظام مفعل ويعمل للعملاء' : 'النظام متوقف حالياً'}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
                تحكم كامل في نقاط الترحيب للحسابات الجديدة، نقاط الطلبات حسب السعر، نقاط التعليقات والمراجعات، ومدة الصلاحية بالأشهر.
                عند إيقاف النظام تختفي بوابة النقاط من الواجهة ويتوقف احتساب أو استبدال النقاط.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void loadOverview()}
              disabled={loading}
              className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-bold flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>

            <button
              type="button"
              data-testid="toggle-points-system-btn"
              onClick={handleToggleMaster}
              disabled={saving}
              className={`px-5 py-2.5 rounded-xl text-xs font-black flex items-center gap-2 shadow-sm transition-all cursor-pointer ${
                cfg.enabled
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              }`}
            >
              <Power className="w-4 h-4" />
              <span>{cfg.enabled ? 'إيقاف نظام النقاط' : 'تفعيل نظام النقاط'}</span>
            </button>
          </div>
        </div>
      </div>

      {statusMsg && (
        <div
          role="status"
          className={`rounded-2xl border p-4 text-xs font-bold flex items-center gap-2 ${
            statusMsg.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {statusMsg.type === 'ok' ? <CheckCircle className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
          <p className="text-[11px] font-bold text-slate-500">إجمالي النقاط النشطة</p>
          <p className="text-2xl font-black text-amber-600 font-outfit mt-1">{summary.total_active_points.toLocaleString('en-US')}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            تساوي {formatPrice(Math.round(summary.total_active_points * (cfg.egp_per_point || 1)))}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
          <p className="text-[11px] font-bold text-slate-500">النقاط الممنوحة</p>
          <p className="text-2xl font-black text-emerald-600 font-outfit mt-1">{summary.total_earned_points.toLocaleString('en-US')}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">ترحيب + طلبات + تقييمات</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
          <p className="text-[11px] font-bold text-slate-500">النقاط المستبدلة بخصومات</p>
          <p className="text-2xl font-black text-purple-600 font-outfit mt-1">{summary.total_redeemed_points.toLocaleString('en-US')}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">تم استخدامها في طلبات</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
          <p className="text-[11px] font-bold text-slate-500">العملاء أصحاب النقاط</p>
          <p className="text-2xl font-black text-slate-900 font-outfit mt-1">{summary.participating_users.toLocaleString('en-US')}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">حساب مسجل في السجل</p>
        </div>
      </div>

      {/* Rules Configuration Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Card 1: Welcome Bonus & Incentive Code */}
        <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4 shadow-sm">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Gift className="w-5 h-5 text-emerald-600" />
            <h3 className="text-sm font-black text-slate-900">ترحيب الحساب الجديد</h3>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700">نقاط البداية عند فتح حساب جديد</label>
            <input
              type="number"
              min={0}
              max={100000}
              value={cfg.welcome_bonus_points}
              onChange={(e) => setCfg({ ...cfg, welcome_bonus_points: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-900 font-outfit"
            />
            <p className="text-[11px] text-slate-500">يُمنح تلقائياً لأي حساب جديد (البريد، جوجل، أو التلقائي عند الطلب).</p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700">كود خصم تحفيزي للحسابات الجديدة (اختياري)</label>
            <input
              type="text"
              placeholder="مثال: WELCOME50"
              value={cfg.welcome_discount_code || ''}
              onChange={(e) => setCfg({ ...cfg, welcome_discount_code: e.target.value.toUpperCase() })}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-900 font-outfit uppercase"
            />
            {activeCoupons.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {activeCoupons.slice(0, 6).map((c: any) => (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => setCfg({ ...cfg, welcome_discount_code: String(c.code).toUpperCase() })}
                    className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[10px] font-bold text-amber-800 cursor-pointer"
                  >
                    استخدم {c.code}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Card 2: Orders & Reviews Points */}
        <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4 shadow-sm">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <ShoppingBag className="w-5 h-5 text-amber-600" />
            <h3 className="text-sm font-black text-slate-900">نقاط الطلبات والتعليقات</h3>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold text-slate-700">نقاط لكل 100 ج.م طلب</label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={cfg.points_per_100_egp}
                onChange={(e) => setCfg({ ...cfg, points_per_100_egp: Math.max(0, Number(e.target.value) || 0) })}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold text-slate-900 font-outfit"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold text-slate-700">أقل طلب للنقاط (ج.م)</label>
              <input
                type="number"
                min={0}
                value={cfg.min_order_amount_for_points}
                onChange={(e) => setCfg({ ...cfg, min_order_amount_for_points: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold text-slate-900 font-outfit"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold text-slate-700">توقيت احتساب نقاط الطلب</label>
            <select
              value={cfg.award_order_on}
              onChange={(e) => setCfg({ ...cfg, award_order_on: e.target.value === 'delivered' ? 'delivered' : 'order_placed' })}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-900"
            >
              <option value="order_placed">فوراً عند إتمام الطلب (وتُخصم تلقائياً عند الإلغاء)</option>
              <option value="delivered">بعد تسليم الطلب للعميل (Delivered)</option>
            </select>
          </div>

          <div className="border-t border-slate-100 pt-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <MessageSquare className="w-4 h-4 text-blue-600" />
                <span>نقاط التقييم والتعليقات</span>
              </label>
              <input
                type="number"
                min={0}
                value={cfg.review_bonus_points}
                onChange={(e) => setCfg({ ...cfg, review_bonus_points: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
                className="w-24 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-sm font-bold text-slate-900 font-outfit text-center"
              />
            </div>

            <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.award_review_on_approval !== false}
                onChange={(e) => setCfg({ ...cfg, award_review_on_approval: e.target.checked })}
                className="rounded border-slate-300 text-amber-600"
              />
              <span>إضافة نقاط التعليق بعد مراجعة وموافقة الإدارة فقط (يمنع التكرار)</span>
            </label>
          </div>
        </div>

        {/* Card 3: Expiration & Redemption */}
        <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4 shadow-sm">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Clock className="w-5 h-5 text-purple-600" />
            <h3 className="text-sm font-black text-slate-900">مدة الصلاحية والاستبدال</h3>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700">صلاحية النقاط (بالأشهر)</label>
            <input
              type="number"
              min={0}
              max={120}
              value={cfg.expiry_months}
              onChange={(e) => setCfg({ ...cfg, expiry_months: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-900 font-outfit"
            />
            <p className="text-[11px] text-slate-500">
              {cfg.expiry_months > 0
                ? `تنتهي صلاحية كل دفعة نقاط بعد ${cfg.expiry_months} شهر من اكتسابها.`
                : '0 يعني أن النقاط صالحة مدى الحياة بدون انتهاء.'}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <label className="block text-[10px] font-bold text-slate-700">قيمة النقطة (ج.م)</label>
              <input
                type="number"
                min={0.05}
                step="0.25"
                value={cfg.egp_per_point}
                onChange={(e) => setCfg({ ...cfg, egp_per_point: Math.max(0.05, Number(e.target.value) || 1) })}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-900 font-outfit"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[10px] font-bold text-slate-700">أقل استبدال</label>
              <input
                type="number"
                min={1}
                value={cfg.min_redeem_points}
                onChange={(e) => setCfg({ ...cfg, min_redeem_points: Math.max(1, Math.round(Number(e.target.value) || 1)) })}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-900 font-outfit"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[10px] font-bold text-slate-700">أقصى خصم %</label>
              <input
                type="number"
                min={1}
                max={100}
                value={cfg.max_redeem_percent_of_order}
                onChange={(e) => setCfg({ ...cfg, max_redeem_percent_of_order: Math.max(1, Math.min(100, Math.round(Number(e.target.value) || 50))) })}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-900 font-outfit"
              />
            </div>
          </div>

          <button
            type="button"
            data-testid="save-points-settings-btn"
            disabled={saving}
            onClick={() => void persistConfig(cfg)}
            className="w-full py-3 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-60"
          >
            <Sliders className="w-4 h-4" />
            <span>{saving ? 'جاري حفظ الإعدادات...' : 'حفظ قواعد وصلاحية النقاط'}</span>
          </button>
        </div>
      </div>

      {/* Customers Balances + Manual Grant/Deduct */}
      <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-amber-600" />
            <h3 className="text-base font-black text-slate-900">أرصدة نقاط العملاء ({filteredCustomers.length})</h3>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              placeholder="ابحث بالاسم أو رقم الهاتف..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pr-9 pl-3 py-2 text-xs text-slate-900"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 px-3 font-bold">العميل</th>
                <th className="py-2.5 px-3 font-bold">الهاتف / الحساب</th>
                <th className="py-2.5 px-3 font-bold">الرصيد النشط</th>
                <th className="py-2.5 px-3 font-bold">القيمة</th>
                <th className="py-2.5 px-3 font-bold">المكتسب</th>
                <th className="py-2.5 px-3 font-bold">المستبدل</th>
                <th className="py-2.5 px-3 font-bold">تاريخ الانتهاء</th>
                <th className="py-2.5 px-3 font-bold">تحكم</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCustomers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    {loading ? 'جاري تحميل الأرصدة...' : 'لا يوجد عملاء مطابقون للبحث.'}
                  </td>
                </tr>
              ) : (
                filteredCustomers.map((c) => {
                  const pts = Number(c.active_points || 0);
                  const valEgp = Math.round(pts * (cfg.egp_per_point || 1));
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-3 font-bold text-slate-900">{c.name || 'عميل'}</td>
                      <td className="py-3 px-3 text-slate-600 font-outfit" dir="ltr">
                        {c.phone || c.email}
                      </td>
                      <td className="py-3 px-3 font-black text-amber-600 font-outfit">{pts} نقطة</td>
                      <td className="py-3 px-3 font-bold text-emerald-700 font-outfit">{formatPrice(valEgp)}</td>
                      <td className="py-3 px-3 text-slate-600 font-outfit">{Number(c.total_earned || 0)}</td>
                      <td className="py-3 px-3 text-slate-600 font-outfit">{Number(c.total_redeemed || 0)}</td>
                      <td className="py-3 px-3 text-slate-500">
                        {c.next_expiry_at ? new Date(c.next_expiry_at).toLocaleDateString('ar-EG-u-nu-latn') : '—'}
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCustomer(c);
                              setAdjMode('add');
                              setAdjPoints(50);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>إضافة</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCustomer(c);
                              setAdjMode('deduct');
                              setAdjPoints(Math.min(50, Math.max(1, pts)));
                            }}
                            disabled={pts <= 0}
                            className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <Minus className="w-3 h-3" />
                            <span>خصم</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Ledger */}
      <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-2">
          <Award className="w-5 h-5 text-purple-600" />
          <h3 className="text-base font-black text-slate-900">أحدث حركات النقاط</h3>
        </div>

        {ledger.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">لا توجد حركات مسجلة في سجل النقاط حتى الآن.</p>
        ) : (
          <div className="space-y-2">
            {ledger.slice(0, 30).map((entry) => {
              const badge = SOURCE_LABELS[entry.source] || { label: entry.source, color: 'bg-slate-100 text-slate-700 border-slate-200' };
              const isPos = Number(entry.points) >= 0;
              return (
                <div key={entry.id} className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl border border-slate-100 bg-slate-50/60 text-xs">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${badge.color}`}>
                      {badge.label}
                    </span>
                    <strong className="text-slate-900">{(entry as any).user_name || entry.user_id}</strong>
                    {entry.note && <span className="text-slate-600">— {entry.note}</span>}
                  </div>
                  <div className="flex items-center gap-3">
                    {entry.expires_at && (
                      <span className="text-[11px] text-slate-500">
                        تنتهي: {new Date(entry.expires_at).toLocaleDateString('ar-EG-u-nu-latn')}
                      </span>
                    )}
                    <span className={`font-black font-outfit text-sm ${isPos ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {isPos ? `+${entry.points}` : entry.points}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Adjust Customer Points Modal */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleAdjustPoints}
            className="w-full max-w-md bg-white border border-slate-200 rounded-3xl p-6 space-y-4 shadow-2xl"
          >
            <h3 className="text-base font-black text-slate-900">
              {adjMode === 'add' ? 'إضافة نقاط مكافأة للعميل' : 'خصم نقاط من العميل'}: {selectedCustomer.name}
            </h3>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">عدد النقاط</label>
              <input
                type="number"
                min={1}
                required
                value={adjPoints}
                onChange={(e) => setAdjPoints(Math.max(1, Math.round(Number(e.target.value) || 1)))}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-900 font-outfit"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">ملاحظة / سبب العملية</label>
              <input
                type="text"
                placeholder={adjMode === 'add' ? 'مثال: مكافأة عميل مميز' : 'مثال: تسوية رصيد'}
                value={adjNote}
                onChange={(e) => setAdjNote(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={adjBusy}
                className={`px-5 py-2 rounded-xl text-xs font-black text-white cursor-pointer disabled:opacity-60 ${
                  adjMode === 'add' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {adjBusy ? 'جاري التنفيذ...' : adjMode === 'add' ? 'تأكيد الإضافة' : 'تأكيد الخصم'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
export default PointsPanel;
