import React, { useEffect, useState } from 'react';
import {
  Award,
  Coins,
  Gift,
  ShoppingBag,
  MessageSquare,
  Clock,
  Sparkles,
  Copy,
  Check,
  ArrowLeft,
  ArrowRight,
  AlertCircle,
  LogIn
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { neonDb } from '../services/neonDb';
import { CustomerPointsSummary, PointsSettings } from '../types';

const FALLBACK_POINTS: PointsSettings = {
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

const SOURCE_META: Record<string, { ar: string; en: string; badge: string }> = {
  welcome_bonus: { ar: 'مكافأة فتح الحساب', en: 'Welcome bonus', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  order_reward: { ar: 'مكافأة طلب', en: 'Order reward', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
  review_bonus: { ar: 'مكافأة تقييم منتج', en: 'Review reward', badge: 'bg-blue-50 text-blue-700 border-blue-200' },
  order_redeem: { ar: 'استبدال بخصم', en: 'Redeemed at checkout', badge: 'bg-purple-50 text-purple-700 border-purple-200' },
  admin_grant: { ar: 'إضافة من الإدارة', en: 'Bonus credit', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  admin_deduct: { ar: 'خصم من الإدارة', en: 'Points adjustment', badge: 'bg-rose-50 text-rose-700 border-rose-200' },
  refund_restore: { ar: 'استرجاع نقاط', en: 'Points restored', badge: 'bg-sky-50 text-sky-700 border-sky-200' },
  order_cancel_reversal: { ar: 'خصم لإلغاء الطلب', en: 'Cancelled order', badge: 'bg-rose-50 text-rose-700 border-rose-200' }
};

export const PointsPage: React.FC = () => {
  const { settings, navigate } = useStore();
  const { user, openAuthModal } = useAuth();
  const { language, formatPrice } = useLanguage();
  const ar = language === 'ar';

  const [summary, setSummary] = useState<CustomerPointsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedCode, setCopiedCode] = useState(false);

  const cfg: PointsSettings = {
    ...FALLBACK_POINTS,
    ...(settings.points_settings || {}),
    ...(summary?.settings || {})
  };
  const pointsEnabled = cfg.enabled !== false && settings.points_settings?.enabled !== false;

  useEffect(() => {
    let active = true;
    setLoading(true);
    neonDb
      .getMyPoints()
      .then((res) => {
        if (active && res) setSummary(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id, settings.points_settings?.enabled]);

  const handleCopyCode = () => {
    if (!cfg.welcome_discount_code) return;
    try {
      navigator.clipboard?.writeText(cfg.welcome_discount_code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {}
  };

  if (!pointsEnabled) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-5 font-cairo" data-testid="points-page-disabled">
        <div className="w-16 h-16 rounded-3xl bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto text-slate-500">
          <AlertCircle className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-black text-slate-900">
          {ar ? 'نظام النقاط والمكافآت متوقف مؤقتاً' : 'Loyalty Points System is Currently Paused'}
        </h1>
        <p className="text-sm text-slate-600">
          {ar
            ? 'نعمل حالياً على تحديث عروض المكافآت. يمكنك متابعة التسوق والاستفادة من عروض المتجر مباشرة.'
            : 'We are updating our rewards program. You can continue shopping in the store catalog.'}
        </p>
        <button
          type="button"
          onClick={() => navigate('catalog')}
          className="px-6 py-3 rounded-2xl bg-amber-500 hover:bg-amber-400 text-black font-black text-sm cursor-pointer"
        >
          {ar ? 'تصفح المنتجات' : 'Browse Products'}
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 sm:py-10 space-y-8 font-cairo" data-testid="customer-points-page">
      {/* Top Hero Banner */}
      <section className="rounded-3xl bg-gradient-to-br from-slate-950 via-slate-900 to-amber-950 text-white p-6 sm:p-8 shadow-xl relative overflow-hidden">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-xs font-bold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{ar ? 'برنامج نقاط ومكافآت JOE Store' : 'JOE Store Loyalty Rewards'}</span>
            </span>
            <h1 className="text-2xl sm:text-3xl font-black leading-tight">
              {ar ? 'اجمع النقاط مع كل طلب وتقييم وحوّلها لخصومات فورية' : 'Earn points on every order & review and redeem instant discounts'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              {ar
                ? `كل ${cfg.egp_per_point} نقطة = ${cfg.egp_per_point} ج.م خصم عند الدفع. احصل على مكافأة ترحيبية فور فتح حسابك ونقاط إضافية مع كل طلب أو تعليق على المنتجات.`
                : `Every point equals ${cfg.egp_per_point} EGP discount at checkout. Get welcome points, order rewards, and review bonuses.`}
            </p>

            {cfg.welcome_discount_code && (
              <div className="inline-flex flex-wrap items-center gap-2.5 pt-1">
                <span className="text-xs text-amber-200 font-bold">
                  {ar ? 'كود خصم تحفيزي:' : 'Welcome promo code:'}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-amber-400/40 text-amber-300 font-outfit font-bold text-xs cursor-pointer"
                >
                  <span>{cfg.welcome_discount_code}</span>
                  {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}
          </div>

          {/* Wallet Card */}
          <div className="w-full lg:w-80 rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 p-5 space-y-3 shrink-0">
            {user ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-amber-200 font-bold">{ar ? 'رصيد نقاطك المتاح' : 'Your available balance'}</span>
                  <Coins className="w-5 h-5 text-amber-400" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-4xl font-black font-outfit text-white" data-testid="points-active-balance">
                    {loading ? '...' : (summary?.active_balance ?? 0).toLocaleString('en-US')}
                  </span>
                  <span className="text-sm font-bold text-amber-300">{ar ? 'نقطة' : 'pts'}</span>
                </div>
                <p className="text-xs text-emerald-300 font-bold">
                  {ar
                    ? `تساوي ${formatPrice(summary?.egp_value ?? 0)} خصم مباشر في سلة الطلب`
                    : `Worth ${formatPrice(summary?.egp_value ?? 0)} instant discount`}
                </p>
                {summary?.next_expiry && (
                  <p className="text-[11px] text-slate-300 flex items-center gap-1.5 pt-1 border-t border-white/10">
                    <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span>
                      {ar
                        ? `أقرب انتهاء: ${summary.next_expiry.points} نقطة بتاريخ ${new Date(summary.next_expiry.expires_at).toLocaleDateString('ar-EG-u-nu-latn')}`
                        : `Next expiry: ${summary.next_expiry.points} pts on ${new Date(summary.next_expiry.expires_at).toLocaleDateString('en-US')}`}
                    </span>
                  </p>
                )}
              </>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-amber-200 font-bold">{ar ? 'مكافأة فتح حساب جديد' : 'New Account Bonus'}</span>
                  <Gift className="w-5 h-5 text-amber-400" />
                </div>
                <p className="text-2xl font-black font-outfit text-white">
                  +{cfg.welcome_bonus_points} {ar ? 'نقطة ترحيب' : 'Bonus Points'}
                </p>
                <p className="text-[11px] text-slate-300">
                  {ar
                    ? 'سجّل الدخول أو أكمل أول طلب لفتح حسابك فوراً والحصول على نقاط الترحيب.'
                    : 'Sign in or place your first order to automatically receive your welcome points.'}
                </p>
                <button
                  type="button"
                  onClick={() => openAuthModal()}
                  className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{ar ? 'تسجيل الدخول / استلام المكافأة' : 'Sign In & Claim Bonus'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Ways to Earn Cards */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <h2 className="text-xl font-black text-slate-900">
            {ar ? 'كيف تجمع النقاط؟' : 'How to Earn Points'}
          </h2>
          <button
            type="button"
            onClick={() => navigate('catalog')}
            className="text-xs font-black text-amber-700 hover:text-amber-800 inline-flex items-center gap-1 cursor-pointer"
          >
            <span>{ar ? 'ابدأ التسوق الآن' : 'Shop now'}</span>
            {ar ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-2.5 shadow-sm">
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center">
              <Gift className="w-5 h-5" />
            </div>
            <h3 className="font-black text-slate-900 text-sm">{ar ? '1. مكافأة فتح حساب جديد' : '1. Welcome Account Bonus'}</h3>
            <p className="text-2xl font-black text-emerald-600 font-outfit">+{cfg.welcome_bonus_points} {ar ? 'نقطة' : 'pts'}</p>
            <p className="text-xs text-slate-600 leading-relaxed">
              {ar
                ? 'تُضاف لحسابك تلقائياً عند التسجيل لأول مرة بالبريد أو جوجل أو مع أول طلب لك في المتجر.'
                : 'Granted automatically when you sign up or complete your first order.'}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-2.5 shadow-sm">
            <div className="w-10 h-10 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <h3 className="font-black text-slate-900 text-sm">{ar ? '2. نقاط على كل طلب حسب السعر' : '2. Points on Every Order'}</h3>
            <p className="text-2xl font-black text-amber-600 font-outfit">
              {cfg.points_per_100_egp} {ar ? 'نقطة / 100 ج.م' : 'pts / 100 EGP'}
            </p>
            <p className="text-xs text-slate-600 leading-relaxed">
              {ar
                ? `كلما زادت قيمة طلبك تزيد نقاطك تلقائياً (${cfg.award_order_on === 'delivered' ? 'تُضاف بعد تسليم الطلب' : 'تُضاف فور تسجيل الطلب'}).`
                : `Earn more as your order total grows (${cfg.award_order_on === 'delivered' ? 'credited upon delivery' : 'credited immediately'}).`}
              {cfg.min_order_amount_for_points > 0 &&
                (ar ? ` (الحد الأدنى للطلب ${cfg.min_order_amount_for_points} ج.م)` : ` (Min order ${cfg.min_order_amount_for_points} EGP)`)}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-2.5 shadow-sm">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center">
              <MessageSquare className="w-5 h-5" />
            </div>
            <h3 className="font-black text-slate-900 text-sm">{ar ? '3. نقاط التقييمات والتعليقات' : '3. Review & Comment Bonus'}</h3>
            <p className="text-2xl font-black text-blue-600 font-outfit">+{cfg.review_bonus_points} {ar ? 'نقطة' : 'pts'}</p>
            <p className="text-xs text-slate-600 leading-relaxed">
              {ar
                ? `شارك رأيك وتقييمك الصادق لأي منتج اشتريته واحصل على ${cfg.review_bonus_points} نقطة مكافأة${cfg.award_review_on_approval ? ' فور مراجعة التعليق ونشره' : ' مباشرة'}.`
                : `Share your honest product review and earn ${cfg.review_bonus_points} bonus points.`}
            </p>
          </div>
        </div>
      </section>

      {/* Redemption & Validity Rules Strip */}
      <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs shadow-sm">
        <div className="flex items-start gap-3">
          <Award className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong className="block text-slate-900">{ar ? 'قيمة الاستبدال المباشر' : 'Redemption Value'}</strong>
            <span className="text-slate-600">
              {ar
                ? `كل نقطة = ${cfg.egp_per_point} ج.م، بحد أدنى ${cfg.min_redeem_points} نقطة للطلب.`
                : `1 pt = ${cfg.egp_per_point} EGP (min ${cfg.min_redeem_points} pts per order).`}
            </span>
          </div>
        </div>

        <div className="flex items-start gap-3">
          <ShoppingBag className="w-5 h-5 text-purple-600 shrink-0 mt-0.5" />
          <div>
            <strong className="block text-slate-900">{ar ? 'الحد الأقصى للخصم' : 'Maximum Order Discount'}</strong>
            <span className="text-slate-600">
              {ar
                ? `يمكنك خصم حتى ${cfg.max_redeem_percent_of_order}% من قيمة طلبك باستخدام النقاط.`
                : `Redeem points for up to ${cfg.max_redeem_percent_of_order}% of your order subtotal.`}
            </span>
          </div>
        </div>

        <div className="flex items-start gap-3">
          <Clock className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <strong className="block text-slate-900">{ar ? 'صلاحية النقاط' : 'Points Validity'}</strong>
            <span className="text-slate-600">
              {cfg.expiry_months > 0
                ? (ar ? `صالحة لمدة ${cfg.expiry_months} أشهر من تاريخ منح كل دفعة.` : `Valid for ${cfg.expiry_months} months from issue date.`)
                : (ar ? 'نقاطك صالحة بدون تاريخ انتهاء.' : 'Your points never expire.')}
            </span>
          </div>
        </div>
      </section>

      {/* Customer History Ledger */}
      {user && (
        <section className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-lg font-black text-slate-900">{ar ? 'سجل نقاطك' : 'Your Points History'}</h2>
            {summary && (
              <div className="flex items-center gap-4 text-xs text-slate-600">
                <span>{ar ? 'إجمالي المكتسب:' : 'Total earned:'} <strong className="text-emerald-700 font-outfit">{summary.total_earned}</strong></span>
                <span>{ar ? 'المستبدل:' : 'Redeemed:'} <strong className="text-purple-700 font-outfit">{summary.total_redeemed}</strong></span>
              </div>
            )}
          </div>

          {!summary?.ledger?.length ? (
            <div className="py-8 text-center text-xs text-slate-500">
              {loading
                ? (ar ? 'جاري تحميل سجل نقاطك...' : 'Loading your points ledger...')
                : (ar ? 'لا توجد حركات مسجلة بعد. ابدأ بأول طلب أو تقييم لتحصد نقاطك الأولى!' : 'No points activity yet.')}
            </div>
          ) : (
            <div className="space-y-2.5">
              {summary.ledger.map((row) => {
                const meta = SOURCE_META[row.source] || { ar: row.source, en: row.source, badge: 'bg-slate-100 text-slate-700 border-slate-200' };
                const isGain = Number(row.points) >= 0;
                return (
                  <div
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl border border-slate-100 bg-slate-50/70 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${meta.badge}`}>
                          {ar ? meta.ar : meta.en}
                        </span>
                        <span className="text-slate-400">
                          {new Date(row.created_at).toLocaleDateString(ar ? 'ar-EG-u-nu-latn' : 'en-US')}
                        </span>
                      </div>
                      {row.note && <p className="text-slate-700 font-semibold">{row.note}</p>}
                    </div>

                    <div className="text-end space-y-0.5">
                      <span className={`block text-base font-black font-outfit ${isGain ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {isGain ? `+${row.points}` : row.points}
                      </span>
                      {isGain && row.expires_at && (
                        <span className="block text-[10px] text-slate-500">
                          {ar ? 'تنتهي:' : 'Exp:'} {new Date(row.expires_at).toLocaleDateString(ar ? 'ar-EG-u-nu-latn' : 'en-US')}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
export default PointsPage;
