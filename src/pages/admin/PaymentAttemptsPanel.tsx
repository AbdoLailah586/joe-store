import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  LogOut,
  MessageCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Timer,
  XCircle
} from 'lucide-react';
import { neonDb } from '../../services/neonDb';
import { useLanguage } from '../../context/LanguageContext';
import { generateWhatsAppWebLink } from '../../utils/whatsappService';

type AttemptStatus = 'paid' | 'failed' | 'pending' | 'abandoned';

interface ParsedPaymentAttempt {
  id: string;
  order_number: string;
  provider: string;
  payment_method: string;
  amount: number;
  currency: string;
  raw_status: string;
  effective_status: AttemptStatus;
  intention_order_id: string | null;
  gateway_txn_id: string | null;
  integration_id: string | null;
  has_webhook: boolean;
  is_3d_secure: boolean | null;
  source_type: string | null;
  source_sub_type: string | null;
  source_last4: string | null;
  wallet_issuer: string | null;
  issuer_bank: string | null;
  txn_response_code: string | null;
  acq_response_code: string | null;
  http_status_code: number | null;
  error_cause: string | null;
  gateway_message: string | null;
  friendly_reason_ar: string;
  created_at: string;
  updated_at: string;
  duration_seconds: number;
}

interface PaymentAttemptGroup {
  order_number: string;
  in_orders: boolean;
  source: 'orders' | 'pending_checkouts' | 'orphan';
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  governorate: string;
  city: string;
  address_details: string;
  items: Array<{ name: string; quantity: number; price: number }>;
  order_total: number;
  deposit_amount: number;
  payment_scope: 'deposit' | 'full';
  payment_method: string;
  order_status: string;
  payment_status: string;
  overall_status: AttemptStatus;
  attempt_count: number;
  started_at: string;
  last_updated_at: string;
  total_duration_seconds: number;
  latest_attempt: ParsedPaymentAttempt | null;
  attempts: ParsedPaymentAttempt[];
}

interface AttemptsSummary {
  total: number;
  paid: number;
  failed: number;
  pending: number;
  abandoned: number;
  avg_paid_duration_seconds: number;
}

const EMPTY_SUMMARY: AttemptsSummary = {
  total: 0,
  paid: 0,
  failed: 0,
  pending: 0,
  abandoned: 0,
  avg_paid_duration_seconds: 0
};

function formatDurationAr(totalSec: number): string {
  const sec = Math.max(0, Math.round(Number(totalSec) || 0));
  if (sec < 60) return `${sec} ثانية`;
  const mins = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (mins < 60) return remSec > 0 ? `${mins} د ${remSec} ث` : `${mins} دقيقة`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs} س ${remMins} د` : `${hrs} ساعة`;
}

function formatCairoDateTime(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ar-EG-u-nu-latn', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

function formatMethodLabel(method: string): string {
  const m = String(method || '').toLowerCase();
  if (m === 'credit_card' || m === 'card') return 'بطاقة بنكية (Paymob)';
  if (m === 'vodafone_cash' || m === 'wallet') return 'محفظة إلكترونية (Paymob)';
  return method || 'دفع إلكتروني';
}

function statusMeta(status: AttemptStatus) {
  if (status === 'paid') {
    return {
      label: 'ناجحة / مدفوعة',
      badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
      box: 'bg-emerald-50/90 border-emerald-200 text-emerald-900',
      title: 'سبب النجاح وتأكيد العملية:',
      icon: CheckCircle2
    };
  }
  if (status === 'failed') {
    return {
      label: 'فشلت',
      badge: 'bg-rose-100 text-rose-800 border-rose-200',
      box: 'bg-rose-50/90 border-rose-200 text-rose-900',
      title: 'سبب الفشل التفصيلي:',
      icon: XCircle
    };
  }
  if (status === 'abandoned') {
    return {
      label: 'خرج بدون إكمال',
      badge: 'bg-slate-200 text-slate-800 border-slate-300',
      box: 'bg-slate-50 border-slate-200 text-slate-800',
      title: 'تفاصيل الحالة:',
      icon: LogOut
    };
  }
  return {
    label: 'بانتظار التأكيد',
    badge: 'bg-amber-100 text-amber-800 border-amber-200',
    box: 'bg-amber-50/90 border-amber-200 text-amber-900',
    title: 'حالة عملية الدفع:',
    icon: Clock
  };
}

function buildSupportSnippet(group: PaymentAttemptGroup, attempt: ParsedPaymentAttempt | null): string {
  const lines = [
    `Order #: ${group.order_number}`,
    `Status: ${group.overall_status}`,
    `Method: ${group.payment_method}${attempt?.integration_id ? ` (Integration ID: ${attempt.integration_id})` : ''}`,
    `Amount: ${attempt?.amount ?? group.deposit_amount} ${attempt?.currency || 'EGP'} (${group.payment_scope})`
  ];
  if (attempt?.gateway_txn_id) lines.push(`Transaction ID: ${attempt.gateway_txn_id}`);
  if (attempt?.intention_order_id) lines.push(`Paymob Order ID: ${attempt.intention_order_id}`);
  if (attempt?.http_status_code !== null && attempt?.http_status_code !== undefined) {
    lines.push(`HTTP Status: ${attempt.http_status_code}`);
  }
  if (attempt?.txn_response_code) lines.push(`txn_response_code: ${attempt.txn_response_code}`);
  if (attempt?.acq_response_code) lines.push(`acq_response_code: ${attempt.acq_response_code}`);
  if (attempt?.error_cause) lines.push(`cause: ${attempt.error_cause}`);
  if (attempt?.gateway_message) lines.push(`Message: ${attempt.gateway_message}`);
  if (attempt?.issuer_bank) lines.push(`Issuer Bank: ${attempt.issuer_bank}`);
  if (attempt?.wallet_issuer) lines.push(`Wallet Issuer: ${attempt.wallet_issuer}`);
  if (attempt?.source_last4) lines.push(`Last 4: **** ${attempt.source_last4}`);
  lines.push(`Started: ${formatCairoDateTime(group.started_at)}`);
  lines.push(`Duration: ${formatDurationAr(attempt?.duration_seconds ?? group.total_duration_seconds)}`);
  return lines.join('\n');
}

function buildFollowUpMessage(group: PaymentAttemptGroup, primary: ParsedPaymentAttempt | null): string {
  const name = group.customer_name && group.customer_name !== 'غير مسجل' ? group.customer_name : 'عميلنا العزيز';
  if (group.overall_status === 'paid') {
    return `مرحباً ${name}، تم تأكيد دفع طلبك رقم #${group.order_number} من متجر جو ستور بنجاح وجاري التجهيز.`;
  }
  if (group.overall_status === 'failed') {
    return `مرحباً ${name}، لاحظنا إن عملية الدفع لطلبك رقم #${group.order_number} لم تكتمل${primary?.gateway_message ? ` (${primary.gateway_message})` : ''}. لو محتاج مساعدة لإتمام الطلب أو تجربة المحفظة/الكارت إحنا تحت أمرك في جو ستور.`;
  }
  return `مرحباً ${name}، لاحظنا إنك بدأت طلب رقم #${group.order_number} في جو ستور ولسه الدفع ما اكتملش. لو واجهتك أي مشكلة أو حابب نساعدك في إتمامه قولنا.`;
}

export const PaymentAttemptsPanel: React.FC = () => {
  const { formatPrice } = useLanguage();
  const [statusFilter, setStatusFilter] = useState<'all' | AttemptStatus>('all');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [summary, setSummary] = useState<AttemptsSummary>(EMPTY_SUMMARY);
  const [groups, setGroups] = useState<PaymentAttemptGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedOrders, setExpandedOrders] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadAttempts = useCallback(async (status: 'all' | AttemptStatus, search: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await neonDb.getAdminPaymentAttempts({ status, search, limit: 150 });
      setSummary(res?.summary || EMPTY_SUMMARY);
      setGroups(Array.isArray(res?.groups) ? res.groups : []);
    } catch (e: any) {
      setError(e?.message || 'تعذر تحميل سجل محاولات الدفع.');
      setGroups([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedSearch(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    void loadAttempts(statusFilter, appliedSearch);
  }, [loadAttempts, statusFilter, appliedSearch]);

  const copyText = (key: string, text: string) => {
    try {
      void navigator.clipboard?.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(prev => (prev === key ? null : prev)), 1800);
    } catch {}
  };

  const toggleExpanded = (orderNumber: string) => {
    setExpandedOrders(prev => ({ ...prev, [orderNumber]: !prev[orderNumber] }));
  };

  return (
    <div className="space-y-4">
      {/* Header & Refresh */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 rounded-2xl bg-gradient-to-l from-slate-900 to-slate-800 text-white shadow-lg">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-amber-400" />
            <h3 className="text-base font-black">سجل محاولات الدفع وتفاصيل Paymob (الناجحة والفاشلة والمتروكة)</h3>
          </div>
          <p className="text-xs text-slate-300">
            كل المحاولات تظهر هنا فوراً مع سبب الفشل أو النجاح والمدة الزمنية وبيانات الدعم، بينما لا يُخصم من المخزون ولا يُرسل واتساب أو فاتورة لـ Sahl إلا بعد تأكيد الدفع من Paymob.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAttempts(statusFilter, appliedSearch)}
          disabled={loading}
          className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs inline-flex items-center gap-2 shrink-0 disabled:opacity-60 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث السجل</span>
        </button>
      </div>

      {/* KPI Summary Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="p-3 rounded-2xl bg-white border border-slate-200">
          <span className="text-[11px] font-bold text-slate-500 block">إجمالي المحاولات</span>
          <strong className="text-xl font-black text-slate-900 font-outfit">{summary.total}</strong>
        </div>
        <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200">
          <span className="text-[11px] font-bold text-emerald-700 block">ناجحة / مدفوعة</span>
          <strong className="text-xl font-black text-emerald-800 font-outfit">{summary.paid}</strong>
        </div>
        <div className="p-3 rounded-2xl bg-rose-50/70 border border-rose-200">
          <span className="text-[11px] font-bold text-rose-700 block">فاشلة</span>
          <strong className="text-xl font-black text-rose-800 font-outfit">{summary.failed}</strong>
        </div>
        <div className="p-3 rounded-2xl bg-slate-100 border border-slate-200">
          <span className="text-[11px] font-bold text-slate-600 block">خرج بدون دفع</span>
          <strong className="text-xl font-black text-slate-800 font-outfit">{summary.abandoned}</strong>
        </div>
        <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200">
          <span className="text-[11px] font-bold text-amber-700 block">بانتظار الدفع</span>
          <strong className="text-xl font-black text-amber-800 font-outfit">{summary.pending}</strong>
        </div>
        <div className="p-3 rounded-2xl bg-blue-50/70 border border-blue-200">
          <span className="text-[11px] font-bold text-blue-700 block">متوسط زمن الدفع</span>
          <strong className="text-sm font-black text-blue-900 block mt-1">
            {summary.avg_paid_duration_seconds > 0 ? formatDurationAr(summary.avg_paid_duration_seconds) : '—'}
          </strong>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-4 rounded-2xl bg-white border border-slate-200">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { id: 'all', label: `الكل (${summary.total})` },
              { id: 'failed', label: `فاشلة (${summary.failed})` },
              { id: 'abandoned', label: `خرج بدون دفع (${summary.abandoned})` },
              { id: 'pending', label: `بانتظار الدفع (${summary.pending})` },
              { id: 'paid', label: `ناجحة (${summary.paid})` }
            ] as const
          ).map(pill => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setStatusFilter(pill.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                statusFilter === pill.id
                  ? 'bg-slate-900 text-amber-400'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="بحث برقم الطلب / الهاتف / Transaction ID / Order ID..."
            className="bg-slate-50 border border-slate-200 rounded-xl pr-8 pl-3 py-1.5 text-xs text-slate-900 w-72 max-w-full focus:outline-none focus:border-amber-400"
          />
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="p-10 text-center rounded-3xl bg-white border border-slate-200 text-slate-600 text-xs font-bold">
          جاري تحميل تفاصيل محاولات الدفع...
        </div>
      ) : groups.length === 0 ? (
        <div className="p-10 text-center rounded-3xl bg-white border border-slate-200 text-slate-600 text-xs font-bold">
          لا توجد محاولات دفع مطابقة للتصفية الحالية.
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map(group => {
            const meta = statusMeta(group.overall_status);
            const StatusIcon = meta.icon;
            const primary = group.overall_status === 'paid'
              ? (group.attempts.find(a => a.effective_status === 'paid') || group.latest_attempt)
              : group.latest_attempt;
            const isExpanded = Boolean(expandedOrders[group.order_number]);
            const isWallet = (primary?.payment_method || group.payment_method) === 'vodafone_cash'
              || (primary?.payment_method || group.payment_method) === 'wallet'
              || primary?.source_type === 'wallet';
            const remaining = Math.max(0, group.order_total - group.deposit_amount);
            const copyOrderKey = `ord-${group.order_number}`;
            const copySupportKey = `sup-${group.order_number}`;

            return (
              <div
                key={group.order_number}
                className="p-5 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-4"
              >
                {/* Top Row */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyText(copyOrderKey, group.order_number)}
                      className="text-base font-black text-slate-900 font-outfit inline-flex items-center gap-1 hover:text-amber-700"
                      title="نسخ رقم الطلب"
                    >
                      <span>#{group.order_number}</span>
                      {copiedKey === copyOrderKey
                        ? <Check className="w-3.5 h-3.5 text-emerald-600" />
                        : <Copy className="w-3 h-3 text-slate-400" />}
                    </button>

                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border inline-flex items-center gap-1 ${meta.badge}`}>
                      <StatusIcon className="w-3.5 h-3.5" />
                      <span>{meta.label}</span>
                    </span>

                    {group.in_orders && group.overall_status === 'paid' ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        مسجّل في الطلبات المؤكدة
                      </span>
                    ) : group.in_orders ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                        مسجّل سابقاً في الطلبات
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                        محاولة غير مدفوعة (لم يُخصم مخزون)
                      </span>
                    )}

                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 inline-flex items-center gap-1">
                      {isWallet ? <Smartphone className="w-3 h-3" /> : <CreditCard className="w-3 h-3" />}
                      <span>{formatMethodLabel(primary?.payment_method || group.payment_method)}</span>
                    </span>

                    {group.attempt_count > 1 && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-indigo-50 text-indigo-800 border border-indigo-200">
                        {group.attempt_count} محاولات
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {group.payment_scope === 'deposit' ? (
                      <span className="px-2.5 py-1 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-bold">
                        عربون: <span className="font-outfit">{formatPrice(group.deposit_amount)}</span> • متبقي: <span className="font-outfit">{formatPrice(remaining)}</span>
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 rounded-xl bg-slate-100 border border-slate-200 text-slate-800 font-bold">
                        دفع كامل: <span className="font-outfit">{formatPrice(group.order_total)}</span>
                      </span>
                    )}
                    <span className="text-sm font-black text-amber-700 font-outfit">
                      إجمالي الطلب: {formatPrice(group.order_total)}
                    </span>
                  </div>
                </div>

                {/* Highlighted Failure / Success Reason */}
                <div className={`p-3.5 rounded-2xl border text-xs space-y-1.5 ${meta.box}`}>
                  <div className="font-extrabold flex items-center gap-1.5">
                    <StatusIcon className="w-4 h-4 shrink-0" />
                    <span>{meta.title}</span>
                  </div>
                  <p className="font-bold leading-relaxed">
                    {primary?.friendly_reason_ar || (
                      group.overall_status === 'abandoned'
                        ? 'العميل فُتح له رابط الدفع في Paymob لكنه خرج بدون إتمام العملية.'
                        : group.overall_status === 'failed'
                          ? 'فشل إنشاء أو تنفيذ عملية الدفع.'
                          : 'لا توجد رسالة إضافية من بوابة الدفع بعد.'
                    )}
                  </p>
                  {(primary?.gateway_message || primary?.txn_response_code || primary?.acq_response_code || primary?.http_status_code !== null && primary?.http_status_code !== undefined || primary?.error_cause) && (
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-outfit">
                      {primary.gateway_message && (
                        <span className="px-2 py-0.5 rounded-lg bg-white/80 border border-black/10 font-bold" dir="ltr">
                          {primary.gateway_message}
                        </span>
                      )}
                      {primary.txn_response_code && (
                        <span className="px-2 py-0.5 rounded-lg bg-white/80 border border-black/10" dir="ltr">
                          code: {primary.txn_response_code}
                        </span>
                      )}
                      {primary.acq_response_code && (
                        <span className="px-2 py-0.5 rounded-lg bg-white/80 border border-black/10" dir="ltr">
                          acq: {primary.acq_response_code}
                        </span>
                      )}
                      {primary.http_status_code !== null && primary.http_status_code !== undefined && (
                        <span className="px-2 py-0.5 rounded-lg bg-white/80 border border-black/10" dir="ltr">
                          HTTP {primary.http_status_code}
                        </span>
                      )}
                      {primary.error_cause && (
                        <span className="px-2 py-0.5 rounded-lg bg-white/80 border border-black/10" dir="ltr">
                          cause: {primary.error_cause}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Telemetry Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
                  {/* Duration & Timestamps */}
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
                    <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                      <Timer className="w-3.5 h-3.5 text-amber-600" />
                      <span>المدة الزمنية والتوقيت</span>
                    </span>
                    {group.overall_status === 'abandoned' ? (
                      <p className="font-extrabold text-slate-800">لم يصل إشعار دفع (خرج من الصفحة)</p>
                    ) : group.overall_status === 'pending' && !primary?.has_webhook ? (
                      <p className="font-extrabold text-amber-800">
                        في انتظار العميل منذ {formatDurationAr(primary?.duration_seconds ?? group.total_duration_seconds)}
                      </p>
                    ) : (
                      <p className="font-extrabold text-slate-900">
                        استغرق للدفع / المحاولة: <span className="text-amber-700 font-outfit">{formatDurationAr(primary?.duration_seconds ?? group.total_duration_seconds)}</span>
                      </p>
                    )}
                    {group.attempt_count > 1 && (
                      <p className="text-[11px] text-slate-600">
                        إجمالي زمن المحاولات: <span className="font-bold font-outfit">{formatDurationAr(group.total_duration_seconds)}</span>
                      </p>
                    )}
                    <p className="text-[11px] text-slate-600">
                      بدأ: <span className="font-outfit">{formatCairoDateTime(group.started_at)}</span>
                    </p>
                    <p className="text-[11px] text-slate-600">
                      آخر تحديث: <span className="font-outfit">{formatCairoDateTime(group.last_updated_at)}</span>
                    </p>
                  </div>

                  {/* Customer & Items */}
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                    <span className="text-[11px] font-bold text-slate-500 block">العميل والطلب</span>
                    <p className="font-extrabold text-slate-900">{group.customer_name}</p>
                    {group.customer_phone && (
                      <a href={`tel:${group.customer_phone}`} className="text-emerald-700 hover:underline font-outfit block">
                        {group.customer_phone}
                      </a>
                    )}
                    {(group.governorate || group.city) && (
                      <p className="text-[11px] text-slate-600">
                        {[group.governorate, group.city].filter(Boolean).join(' - ')}
                      </p>
                    )}
                    {group.address_details && (
                      <p className="text-[11px] text-slate-500 truncate" title={group.address_details}>
                        {group.address_details}
                      </p>
                    )}
                    {group.items.length > 0 && (
                      <div className="pt-1 border-t border-slate-200/80 space-y-0.5 max-h-16 overflow-y-auto">
                        {group.items.map((it, idx) => (
                          <div key={idx} className="flex justify-between gap-2 text-[11px] text-slate-700">
                            <span className="truncate">{it.name}</span>
                            <span className="font-outfit shrink-0">×{it.quantity}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Card / Wallet Details */}
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                    <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                      <span>تفاصيل الوسيلة (آخر 4 أرقام فقط)</span>
                    </span>
                    <p className="font-bold text-slate-800">
                      {primary?.source_sub_type || primary?.wallet_issuer || (isWallet ? 'محفظة إلكترونية' : 'بطاقة بنكية')}
                      {primary?.source_last4 ? <span className="font-outfit"> • **** {primary.source_last4}</span> : ''}
                    </p>
                    {primary?.issuer_bank && (
                      <p className="text-[11px] text-slate-600">البنك المُصدر: <span className="font-bold">{primary.issuer_bank}</span></p>
                    )}
                    {primary?.wallet_issuer && (
                      <p className="text-[11px] text-slate-600">مزوّد المحفظة: <span className="font-bold font-outfit">{primary.wallet_issuer}</span></p>
                    )}
                    {primary?.is_3d_secure !== null && primary?.is_3d_secure !== undefined && (
                      <p className="text-[11px] text-slate-600">
                        التحقق البنكي (3DS):{' '}
                        <span className={`font-bold ${primary.is_3d_secure ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {primary.is_3d_secure ? 'مفعل ✓' : 'غير مفعل'}
                        </span>
                      </p>
                    )}
                    {!primary?.has_webhook && (
                      <p className="text-[11px] text-slate-500">لم تُرسل بيانات كارت أو محفظة لـ Paymob بعد.</p>
                    )}
                  </div>

                  {/* Paymob Support IDs */}
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-500">معرّفات Paymob للدعم</span>
                      <button
                        type="button"
                        onClick={() => copyText(copySupportKey, buildSupportSnippet(group, primary))}
                        className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 hover:border-amber-400 text-[10px] font-bold text-slate-700 inline-flex items-center gap-1"
                      >
                        {copiedKey === copySupportKey ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedKey === copySupportKey ? 'تم النسخ' : 'نسخ للدعم'}</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-700 font-outfit" dir="ltr">
                      Txn ID: <strong>{primary?.gateway_txn_id || '—'}</strong>
                    </p>
                    <p className="text-[11px] text-slate-700 font-outfit" dir="ltr">
                      Order ID: <strong>{primary?.intention_order_id || '—'}</strong>
                    </p>
                    <p className="text-[11px] text-slate-700 font-outfit" dir="ltr">
                      Integration: <strong>{primary?.integration_id || '—'}</strong>
                    </p>
                    <p className="text-[11px] text-slate-600">
                      مبلغ المحاولة: <strong className="font-outfit">{formatPrice(primary?.amount ?? group.deposit_amount)}</strong>
                    </p>
                  </div>
                </div>

                {/* Footer Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    {group.attempts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleExpanded(group.order_number)}
                        className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        <span>سجل كل المحاولات ({group.attempts.length})</span>
                      </button>
                    )}
                  </div>

                  {group.customer_phone && (
                    <a
                      href={generateWhatsAppWebLink(group.customer_phone, buildFollowUpMessage(group, primary))}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>متابعة العميل عبر واتساب</span>
                    </a>
                  )}
                </div>

                {/* Expanded Timeline */}
                {isExpanded && group.attempts.length > 0 && (
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="text-[11px] font-extrabold text-slate-700">التسلسل الزمني للمحاولات (من الأحدث للأقدم):</div>
                    <div className="space-y-2">
                      {group.attempts.map((att, idx) => {
                        const attMeta = statusMeta(att.effective_status);
                        return (
                          <div
                            key={att.id || idx}
                            className="p-2.5 rounded-xl bg-white border border-slate-200 text-[11px] flex flex-col md:flex-row md:items-center justify-between gap-2"
                          >
                            <div className="space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className={`px-2 py-0.5 rounded-full font-extrabold border ${attMeta.badge}`}>
                                  {attMeta.label}
                                </span>
                                <span className="font-bold text-slate-800">{formatMethodLabel(att.payment_method)}</span>
                                <span className="font-outfit font-bold text-amber-700">{formatPrice(att.amount)}</span>
                                {att.txn_response_code && (
                                  <span className="font-outfit text-slate-600" dir="ltr">code: {att.txn_response_code}</span>
                                )}
                                {att.http_status_code !== null && att.http_status_code !== undefined && (
                                  <span className="font-outfit text-slate-600" dir="ltr">HTTP {att.http_status_code}</span>
                                )}
                                {att.gateway_txn_id && (
                                  <span className="font-outfit text-slate-500" dir="ltr">Txn: {att.gateway_txn_id}</span>
                                )}
                              </div>
                              <p className="text-slate-700 font-bold">{att.friendly_reason_ar}</p>
                              {att.gateway_message && (
                                <p className="text-slate-500 font-outfit" dir="ltr">{att.gateway_message}</p>
                              )}
                            </div>
                            <div className="text-slate-600 font-outfit shrink-0 md:text-left">
                              <div>{formatCairoDateTime(att.created_at)}</div>
                              <div className="text-[10px] font-bold text-slate-500">
                                {att.effective_status === 'abandoned'
                                  ? 'بدون إشعار من Paymob'
                                  : `المدة: ${formatDurationAr(att.duration_seconds)}`}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
