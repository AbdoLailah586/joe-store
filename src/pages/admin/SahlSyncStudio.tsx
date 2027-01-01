import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Workflow,
  Play,
  Save,
  Plus,
  Trash2,
  Copy,
  ArrowUp,
  ArrowDown,
  RefreshCw,
  Shield,
  ArrowLeftRight,
  Search,
  CheckCircle,
  AlertCircle,
  Clock,
  KeyRound,
  Lock,
  Layers,
  X,
} from 'lucide-react';
import { neonDb } from '../../services/neonDb';
import { useLanguage } from '../../context/LanguageContext';

const DYNAMIC_VARS = [
  '{{orderNumber}}',
  '{{customerName}}',
  '{{customerPhone}}',
  '{{customerAddress}}',
  '{{paymentMethod}}',
  '{{paidAmount}}',
  '{{remainingAmount}}',
  '{{totalAmount}}',
  '{{targetAccountName}}',
  '{{defaultOnlineCustomer}}',
  '{{notes}}',
];

const METHOD_LABELS: Record<string, string> = {
  paymob: 'Paymob (بطاقة)',
  card: 'بطاقة إئتمان',
  vodafone_cash: 'فودافون كاش',
  instapay: 'إنستا باي',
  bank: 'تحويل بنكي',
  cod: 'الدفع عند الاستلام',
  cash: 'نقدي',
};

const ACTION_LABELS: Record<string, { label: string; cls: string }> = {
  sale: { label: 'بيع', cls: 'bg-emerald-100 text-emerald-800' },
  cancel_sale: { label: 'إلغاء فاتورة', cls: 'bg-rose-100 text-rose-800' },
  sales_return: { label: 'مرتجع بيع', cls: 'bg-purple-100 text-purple-800' },
  purchase: { label: 'شراء / توريد', cls: 'bg-blue-100 text-blue-800' },
  purchase_return: { label: 'مرتجع شراء لمورد', cls: 'bg-pink-100 text-pink-800' },
  stock_adjust: { label: 'تسوية مخزن', cls: 'bg-amber-100 text-amber-800' },
  stocktake: { label: 'جرد مخزن', cls: 'bg-teal-100 text-teal-800' },
  create_item: { label: 'إضافة صنف جديد', cls: 'bg-indigo-100 text-indigo-800' },
  update_item: { label: 'تعديل سعر / صنف', cls: 'bg-amber-100 text-amber-800' },
  delete_item: { label: 'حذف / تعطيل صنف', cls: 'bg-rose-100 text-rose-800' },
};

const ENTITY_LABELS: Record<string, string> = {
  item_stock: 'مخزون صنف',
  item_price: 'سعر صنف',
  sales_invoice: 'فاتورة بيع',
  account_balance: 'رصيد حساب',
  treasury_move: 'حركة خزينة',
};

export const SahlSyncStudio: React.FC = () => {
  const { language } = useLanguage();
  const ar = language === 'ar';

  const [tab, setTab] = useState<'builder' | 'orders' | 'reverse' | 'branches' | 'audit' | 'settings'>('builder');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [aliasEdits, setAliasEdits] = useState<Record<string, { productId: string; manufacturerBarcode: string; isPooledSku: boolean }>>({});
  const [newTransfer, setNewTransfer] = useState({
    fromBranchId: 'wholesale',
    toBranchId: 'retail_main',
    accountName: 'حساب الشيخ',
    sourceInvoiceNo: '',
    manufacturerBarcode: '',
    productId: '',
    itemName: '',
    qty: 1,
    unitAmount: 0,
    queueDeductInSource: false,
    queuePurchaseInDest: true,
  });

  const [workflows, setWorkflows] = useState<any[]>([]);
  const [selectedWfId, setSelectedWfId] = useState<string>('');
  const [wfDirty, setWfDirty] = useState(false);
  const [toolModalOpen, setToolModalOpen] = useState(false);

  const [cfgDraft, setCfgDraft] = useState<any>(null);
  const [agentToken, setAgentToken] = useState<string>('');
  const [auditMinutes, setAuditMinutes] = useState(60);

  const [customOrder, setCustomOrder] = useState({
    branchId: 'retail_main',
    customerName: 'عميل اختبار مخصص',
    customerPhone: '01099887766',
    customerAddress: 'المعادي - القاهرة',
    paymentMethod: 'paymob',
    barcode: 'prod-hunter-pd-25w',
    quantity: 1,
    unitPrice: 320,
    paidAmount: 200,
    notes: 'اختبار مخصص من لوحة Joe Store',
  });

  const notify = (text: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ text, type });
    window.setTimeout(() => setToast(null), 4000);
  };

  const load = useCallback(async (forceSyncDraft = false) => {
    try {
      const res = await neonDb.getSahlSyncDashboard();
      setData(res);
      if (!wfDirty || forceSyncDraft) {
        const wfs = Array.isArray(res?.config?.workflows) ? res.config.workflows : [];
        setWorkflows(JSON.parse(JSON.stringify(wfs)));
        if (!selectedWfId && wfs.length) setSelectedWfId(wfs[0].id);
      }
      if (!cfgDraft || forceSyncDraft) {
        setCfgDraft(JSON.parse(JSON.stringify(res?.config || {})));
      }
    } catch (e: any) {
      notify(e?.message || 'تعذر تحميل بيانات ربط سهل', 'err');
    } finally {
      setLoading(false);
    }
  }, [wfDirty, selectedWfId, cfgDraft]);

  useEffect(() => {
    void load(true);
    const id = window.setInterval(() => { void load(false); }, 6000);
    return () => window.clearInterval(id);
  }, []);

  const tools = useMemo(() => (Array.isArray(data?.tools) ? data.tools : []), [data]);
  const selectedWf = useMemo(
    () => workflows.find((w) => w.id === selectedWfId) || null,
    [workflows, selectedWfId]
  );

  const heartbeat = data?.config?.agent_heartbeat || null;
  const agentOnline = useMemo(() => {
    if (!heartbeat?.last_seen_at) return false;
    return Date.now() - new Date(heartbeat.last_seen_at).getTime() < 25_000;
  }, [heartbeat]);

  const toolMeta = (toolName: string) =>
    tools.find((t: any) => t.tool === toolName) || {
      tool: toolName,
      category: '',
      label: toolName,
      description: '',
      params: [],
    };

  const mutateWf = (fn: (list: any[]) => void) => {
    setWorkflows((prev) => {
      const copy = JSON.parse(JSON.stringify(prev));
      fn(copy);
      return copy;
    });
    setWfDirty(true);
  };

  const handleSaveWorkflows = async () => {
    setBusy(true);
    try {
      await neonDb.saveSahlWorkflows(workflows);
      setWfDirty(false);
      notify(ar ? 'تم حفظ المهام — سيسحبها اللابتوب تلقائياً خلال ثوانٍ.' : 'Workflows saved & synced to laptop.');
      await load(true);
    } catch (e: any) {
      notify(e?.message || 'تعذر حفظ المهام', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveConfig = async () => {
    if (!cfgDraft) return;
    setBusy(true);
    try {
      await neonDb.saveSahlSyncConfig({
        enabled: cfgDraft.enabled,
        poll_interval_seconds: Number(cfgDraft.poll_interval_seconds || 3),
        reconcile_interval_minutes: Number(cfgDraft.reconcile_interval_minutes || 60),
        idle_seconds_required: Number(cfgDraft.idle_seconds_required || 0),
        unpaid_policy: cfgDraft.unpaid_policy || 'credit',
        default_online_customer: cfgDraft.default_online_customer || 'عميل أونلاين Joe Store',
        save_without_print: cfgDraft.save_without_print !== false,
        sync_name_to_sahl: cfgDraft.sync_name_to_sahl !== false,
        sahl_exe_path: cfgDraft.sahl_exe_path || 'C:\\SAHL\\Program\\Sahl.exe',
        sahl_user: cfgDraft.sahl_user || 'مدير النظام',
        baseline_since_iso: cfgDraft.baseline_since_iso || '',
        force_foreground: cfgDraft.force_foreground !== false,
        lock_user_input: cfgDraft.lock_user_input !== false,
        lock_mode: cfgDraft.lock_mode || 'll_hook',
        max_lock_seconds: Number(cfgDraft.max_lock_seconds || 90),
        show_lock_banner: cfgDraft.show_lock_banner !== false,
        treasury_map: cfgDraft.treasury_map || {},
        stock_merge_mode: cfgDraft.stock_merge_mode || 'primary_only',
        internal_transfer_accounts: Array.isArray(cfgDraft.internal_transfer_accounts)
          ? cfgDraft.internal_transfer_accounts
          : String(cfgDraft.internal_transfer_accounts || 'حساب الشيخ,صاحب المحل').split(',').map((s: string) => s.trim()).filter(Boolean),
        branches: Array.isArray(cfgDraft.branches) ? cfgDraft.branches : undefined,
        reverse_sync: (() => {
          const rs = cfgDraft.reverse_sync || {};
          const safeInterval = Math.max(15, Math.floor(Number(rs.interval_seconds) || 120));
          const minEcho = Math.max(Math.ceil(safeInterval * 1.5), safeInterval + 60);
          const safeEcho = Math.max(minEcho, Math.floor(Number(rs.echo_window_seconds) || minEcho));
          return { ...rs, interval_seconds: safeInterval, echo_window_seconds: safeEcho };
        })(),
      });
      notify(ar ? 'تم حفظ الإعدادات وخيارات الحماية والمزامنة العكسية.' : 'Settings saved.');
      await load(true);
    } catch (e: any) {
      notify(e?.message || 'تعذر حفظ الإعدادات', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleRevealToken = async () => {
    const res = await neonDb.getSahlAgentToken();
    if (res?.agent_token) {
      setAgentToken(res.agent_token);
      notify(ar ? 'تم عرض التوكن.' : 'Token revealed.');
    }
  };

  const handleRegenToken = async () => {
    if (!confirm(ar ? 'توليد توكن جديد سيفصل جهاز سهل القديم حتى تحدّث config.json. متابعة؟' : 'Regenerate token?')) return;
    const res = await neonDb.regenerateSahlAgentToken();
    if (res?.agent_token) {
      setAgentToken(res.agent_token);
      notify(ar ? 'تم توليد توكن اتصال جديد.' : 'New token generated.');
    }
  };

  const sendScenario = async (kind: string) => {
    const ts = String(Date.now()).slice(-5);
    const presets: Record<string, any> = {
      paymob_full: {
        orderId: `ADMIN-PAYMOB-FULL-${ts}`, orderNumber: `ADM-${ts}`, source: 'admin_test',
        customerName: 'سارة محمود', customerPhone: '01112223334', customerAddress: 'الشيخ زايد',
        paymentMethod: 'paymob', totalAmount: 320, paidAmount: 320, remainingAmount: 0,
        notes: 'اختبار دفع كامل Paymob',
        items: [{ barcode: 'prod-hunter-pd-25w', code: 'JS-0001', quantity: 1, unitPrice: 320 }],
      },
      paymob_partial: {
        orderId: `ADMIN-PARTIAL-${ts}`, orderNumber: `ADM-${ts}`, source: 'admin_test',
        customerName: 'أحمد علي', customerPhone: '01001234567', customerAddress: 'مدينة نصر',
        paymentMethod: 'paymob', totalAmount: 640, paidAmount: 400, remainingAmount: 240,
        notes: 'اختبار دفع جزئي Paymob + آجل',
        items: [{ barcode: 'prod-hunter-pd-25w', code: 'JS-0001', quantity: 2, unitPrice: 320 }],
      },
      pure_credit: {
        orderId: `ADMIN-CREDIT-${ts}`, orderNumber: `ADM-${ts}`, source: 'admin_test',
        customerName: 'كريم سمير', customerPhone: '01223334445', customerAddress: 'مصر الجديدة',
        paymentMethod: 'credit', totalAmount: 320, paidAmount: 0, remainingAmount: 320,
        notes: 'اختبار آجل كامل عميل جديد',
        items: [{ barcode: 'prod-hunter-pd-25w', code: 'JS-0001', quantity: 1, unitPrice: 320 }],
      },
      instapay_full: {
        orderId: `ADMIN-INSTA-${ts}`, orderNumber: `ADM-${ts}`, source: 'admin_test',
        customerName: 'منى طارق', customerPhone: '01554443332', customerAddress: 'التجمع الخامس',
        paymentMethod: 'instapay', totalAmount: 320, paidAmount: 320, remainingAmount: 0,
        notes: 'اختبار إنستا باي',
        items: [{ barcode: 'prod-hunter-pd-25w', code: 'JS-0001', quantity: 1, unitPrice: 320 }],
      },
      vodafone_full: {
        orderId: `ADMIN-VF-${ts}`, orderNumber: `ADM-${ts}`, source: 'admin_test',
        customerName: 'يوسف عادل', customerPhone: '01066677788', customerAddress: 'الدقي',
        paymentMethod: 'vodafone_cash', totalAmount: 320, paidAmount: 320, remainingAmount: 0,
        notes: 'اختبار فودافون كاش',
        items: [{ barcode: 'prod-hunter-pd-25w', code: 'JS-0001', quantity: 1, unitPrice: 320 }],
      },
      multi_item: {
        orderId: `ADMIN-MULTI-${ts}`, orderNumber: `ADM-${ts}`, source: 'admin_test',
        customerName: 'هبة الله', customerPhone: '01199988877', customerAddress: 'الهرم',
        paymentMethod: 'paymob', totalAmount: 387, paidAmount: 387, remainingAmount: 0,
        notes: 'اختبار صنفين',
        items: [
          { barcode: 'prod-hunter-pd-25w', code: 'JS-0001', quantity: 1, unitPrice: 320 },
          { barcode: '56867', code: '56867', quantity: 1, unitPrice: 67 },
        ],
      },
      sales_return: {
        orderId: `ADMIN-RET-${ts}`, orderNumber: `RET-${ts}`, actionType: 'sales_return', source: 'admin_test',
        customerName: 'عميل أونلاين Joe Store', customerPhone: '', customerAddress: '',
        paymentMethod: 'credit', totalAmount: 320, paidAmount: 0, remainingAmount: 320,
        notes: 'اختبار مرتجع بيع إلى سهل',
        items: [{ barcode: 'prod-hunter-pd-25w', code: 'JS-0001', quantity: 1, unitPrice: 320 }],
      },
      purchase_restock: {
        orderId: `ADMIN-PUR-${ts}`, orderNumber: `PUR-${ts}`, actionType: 'purchase', source: 'admin_test',
        branchId: 'retail_main',
        customerName: '', customerPhone: '', customerAddress: '',
        paymentMethod: 'cash', totalAmount: 900, paidAmount: 900, remainingAmount: 0,
        notes: 'اختبار فاتورة شراء / توريد بضاعة (قطاعي)',
        items: [{ barcode: 'prod-hunter-pd-25w', code: 'JS-0001', quantity: 5, unitPrice: 180 }],
      },
      wholesale_purchase: {
        orderId: `ADMIN-WPUR-${ts}`, orderNumber: `WPUR-${ts}`, actionType: 'purchase', source: 'admin_test',
        branchId: 'wholesale',
        customerName: 'مورد جملة تجريبي', customerPhone: '', customerAddress: '',
        paymentMethod: 'cash', totalAmount: 1800, paidAmount: 1800, remainingAmount: 0,
        notes: 'اختبار شراء بضاعة جديدة في فرع الجملة (+10 قطع تُجمع في المخزون الماستر)',
        items: [{ barcode: 'prod-hunter-pd-25w', code: 'JS-0001', quantity: 10, unitPrice: 180 }],
      },
      wholesale_walkin: {
        orderId: `ADMIN-WSALE-${ts}`, orderNumber: `WSALE-${ts}`, actionType: 'sale', source: 'admin_test',
        branchId: 'wholesale',
        customerName: 'زبون قطاعي عابر - الجملة', customerPhone: '01000000009', customerAddress: 'مقر الجملة',
        paymentMethod: 'cash', totalAmount: 320, paidAmount: 320, remainingAmount: 0,
        notes: 'اختبار بيع قطاعي من فرع الجملة لزبون عابر',
        items: [{ barcode: 'prod-hunter-pd-25w', code: 'JS-0001', quantity: 1, unitPrice: 320 }],
      },
      wholesale_purchase_return: {
        orderId: `ADMIN-WPRET-${ts}`, orderNumber: `PRET-${ts}`, actionType: 'purchase_return', source: 'admin_test',
        branchId: 'wholesale',
        customerName: 'مورد جملة تجريبي', customerPhone: '', customerAddress: '',
        paymentMethod: 'credit', totalAmount: 360, paidAmount: 0, remainingAmount: 360,
        notes: 'اختبار مرتجع شراء لمورد من فرع الجملة',
        items: [{ barcode: 'prod-hunter-pd-25w', code: 'JS-0001', quantity: 2, unitPrice: 180 }],
      },
      transfer_out_wholesale: {
        orderId: `ADMIN-TRFO-${ts}`, orderNumber: `TRFO-${ts}`, actionType: 'sale', source: 'inter_branch_transfer_out',
        branchId: 'wholesale',
        customerName: 'حساب الشيخ', customerPhone: '', customerAddress: '',
        paymentMethod: 'credit', totalAmount: 400, paidAmount: 0, remainingAmount: 400,
        notes: 'اختبار صرف تحويل داخلي من الجملة إلى القطاعي على حساب الشيخ',
        items: [{ barcode: 'prod-hunter-pd-25w', code: 'JS-0001', quantity: 2, unitPrice: 200 }],
      },
      transfer_in_retail: {
        orderId: `ADMIN-TRFI-${ts}`, orderNumber: `TRFI-${ts}`, actionType: 'purchase', source: 'inter_branch_transfer',
        branchId: 'retail_main',
        customerName: 'حساب الشيخ', customerPhone: '', customerAddress: '',
        paymentMethod: 'credit', totalAmount: 400, paidAmount: 0, remainingAmount: 400,
        notes: 'اختبار استلام تحويل داخلي في القطاعي من الجملة',
        items: [{ barcode: 'prod-hunter-pd-25w', code: 'JS-0001', quantity: 2, unitPrice: 200 }],
      },
      retail_stock_adjust: {
        orderId: `ADMIN-ADJ-${ts}`, orderNumber: `ADJ-${ts}`, actionType: 'stock_adjust', source: 'admin_test',
        branchId: 'retail_main',
        customerName: '', customerPhone: '', customerAddress: '',
        paymentMethod: 'credit', totalAmount: 0, paidAmount: 0, remainingAmount: 0,
        notes: 'اختبار تسوية مخزن (عجز / تالف)',
        items: [{ barcode: 'prod-hunter-pd-25w', code: 'JS-0001', quantity: 1, unitPrice: 0 }],
      },
      retail_stocktake: {
        orderId: `ADMIN-STK-${ts}`, orderNumber: `STK-${ts}`, actionType: 'stocktake', source: 'admin_test',
        branchId: 'retail_main',
        customerName: '', customerPhone: '', customerAddress: '',
        paymentMethod: 'credit', totalAmount: 0, paidAmount: 0, remainingAmount: 0,
        notes: 'اختبار جرد مخزن فعلي (كمية مطلقة)',
        items: [{ barcode: 'prod-hunter-pd-25w', code: 'JS-0001', quantity: 5, unitPrice: -1 }],
      },
      create_item_test: {
        orderId: `ADMIN-NEW-${ts}`, orderNumber: `NEW-${ts}`, actionType: 'create_item', source: 'admin_test',
        branchId: 'retail_main',
        customerName: '', customerPhone: '', customerAddress: '',
        paymentMethod: 'credit', totalAmount: 0, paidAmount: 0, remainingAmount: 0,
        notes: 'اختبار إضافة صنف جديد في سهل',
        items: [{ barcode: `2000000${ts}1`, code: `JS-${ts}`, name: `صنف اختبار ${ts}`, quantity: 1, unitPrice: 250 }],
      },
    };
    try {
      await neonDb.enqueueSahlTestOrder(presets[kind]);
      notify(ar ? `تم إرسال ${presets[kind].orderNumber} إلى طابور سهل.` : `Queued ${presets[kind].orderNumber}`);
      await load(false);
    } catch (e: any) {
      notify(e?.message || 'فشل الإرسال', 'err');
    }
  };

  const sendCustom = async () => {
    const ts = String(Date.now()).slice(-5);
    const total = Number(customOrder.quantity) * Number(customOrder.unitPrice);
    const paid = Math.min(total, Math.max(0, Number(customOrder.paidAmount || 0)));
    try {
      await neonDb.enqueueSahlTestOrder({
        orderId: `ADMIN-CUS-${ts}`,
        orderNumber: `CUS-${ts}`,
        branchId: customOrder.branchId || 'retail_main',
        source: 'admin_custom',
        customerName: customOrder.customerName,
        customerPhone: customOrder.customerPhone,
        customerAddress: customOrder.customerAddress,
        paymentMethod: customOrder.paymentMethod,
        totalAmount: total,
        paidAmount: paid,
        remainingAmount: Math.max(0, total - paid),
        notes: customOrder.notes,
        items: [{ barcode: customOrder.barcode, quantity: Number(customOrder.quantity), unitPrice: Number(customOrder.unitPrice) }],
      });
      notify(ar ? `تم إرسال الطلب CUS-${ts} للطابور.` : `Queued CUS-${ts}`);
      await load(false);
    } catch (e: any) {
      notify(e?.message || 'فشل الإرسال', 'err');
    }
  };

  const handleRunRemote = async (kind: string, payload?: any) => {
    try {
      await neonDb.triggerSahlManualTask(kind, payload);
      notify(ar ? 'تم إرسال الأمر إلى لابتوب سهل — سيبدأ التنفيذ خلال ثوانٍ.' : 'Command sent to Sahl laptop agent.');
      await load(false);
    } catch (e: any) {
      notify(e?.message || 'فشل إرسال الأمر', 'err');
    }
  };

  const handleReconcile = async () => {
    setBusy(true);
    try {
      const res = await neonDb.runSahlReconcile({ lookbackMinutes: auditMinutes });
      notify(res?.audit?.summary || (ar ? 'تمت المراجعة.' : 'Reconciled.'));
      await load(false);
    } catch (e: any) {
      notify(e?.message || 'فشلت المراجعة', 'err');
    } finally {
      setBusy(false);
    }
  };

  const sampleConfigJson = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://joestore-eg.com';
    return JSON.stringify(
      {
        joe_store_url: `${origin}/api/store`,
        agent_token: agentToken || 'PUT_TOKEN_FROM_DASHBOARD_HERE',
        agent_id: 'sahl-laptop-1',
        sahl_exe_path: cfgDraft?.sahl_exe_path || 'C:\\SAHL\\Program\\Sahl.exe',
        sahl_user: cfgDraft?.sahl_user || 'مدير النظام',
        sahl_password: '',
        poll_interval_seconds: cfgDraft?.poll_interval_seconds || 3,
      },
      null,
      2
    );
  }, [agentToken, cfgDraft]);

  if (loading && !data) {
    return (
      <div className="p-10 text-center bg-white rounded-3xl border border-slate-200 font-cairo">
        <RefreshCw className="w-6 h-6 animate-spin mx-auto text-amber-600 mb-2" />
        <p className="text-sm text-slate-600">{ar ? 'جاري تحميل استوديو ربط سهل الحقيقي...' : 'Loading Sahl Desktop Sync Studio...'}</p>
      </div>
    );
  }

  const counts = data?.counts || {};
  const rev = cfgDraft?.reverse_sync || {};

  return (
    <div className="space-y-6 font-cairo">
      {toast && (
        <div
          className={`fixed bottom-5 left-5 z-50 px-5 py-3 rounded-2xl shadow-lg font-bold text-sm flex items-center gap-2 ${
            toast.type === 'err' ? 'bg-red-600 text-white' : 'bg-emerald-600 text-white'
          }`}
        >
          {toast.type === 'err' ? <AlertCircle className="w-4 h-4" /> : <CheckCircle className="w-4 h-4" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Status Header */}
      <div className="bg-white rounded-3xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 grid place-items-center shrink-0">
            <Workflow className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-black text-slate-900">
              {ar ? 'استوديو ربط سهل الحقيقي (ثنائي الاتجاه + حماية الإدخال)' : 'Sahl Desktop Sync Studio (Bidirectional RPA)'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {ar
                ? 'تحكم كامل من لوحة Joe Store في الورك فلو، قفل الماوس/الكيبورد المؤقت، رفع سهل فوق البرامج، المزامنة العكسية، والمراجع كل ساعة.'
                : 'Full control over workflows, input lock, topmost focus, reverse sync, and hourly reconciler.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
          <span className={`px-3 py-1.5 rounded-full border ${agentOnline ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-100 border-slate-200 text-slate-600'}`}>
            {agentOnline ? (ar ? 'لابتوب سهل: متصل الآن' : 'Agent: Online') : (ar ? 'لابتوب سهل: غير متصل' : 'Agent: Offline')}
          </span>
          {heartbeat?.sahl_state && (
            <span className="px-3 py-1.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800">
              {ar ? `حالة سهل: ${heartbeat.sahl_state}` : `Sahl: ${heartbeat.sahl_state}`}
            </span>
          )}
          <span className="px-3 py-1.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700">
            {ar ? `انتظار: ${counts.pending || 0} | مكتمل: ${counts.synced || 0} | فاشل: ${counts.failed || 0}` : `Pending ${counts.pending || 0} | Synced ${counts.synced || 0}`}
          </span>
          <button onClick={() => void load(false)} className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" />
            {ar ? 'تحديث' : 'Refresh'}
          </button>
          <button onClick={() => void handleRunRemote('reverse_sync_now')} className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 flex items-center gap-1.5">
            <ArrowLeftRight className="w-3.5 h-3.5" />
            {ar ? 'اسحب من سهل الآن' : 'Pull from Sahl'}
          </button>
          <button onClick={handleReconcile} disabled={busy} className="px-3 py-1.5 rounded-xl bg-amber-600 text-white hover:bg-amber-700 flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5" />
            {ar ? 'راجع الآن' : 'Reconcile'}
          </button>
        </div>
      </div>

      {/* Sub Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'builder', icon: Workflow, label: ar ? 'محرر المهام والخطوات' : 'Workflow Builder' },
          { id: 'orders', icon: Layers, label: ar ? 'الطلبات ومختبر السيناريوهات' : 'Orders & Scenarios' },
          { id: 'reverse', icon: ArrowLeftRight, label: ar ? 'المزامنة العكسية (سهل → جو ستور)' : 'Reverse Sync' },
          { id: 'branches', icon: Layers, label: ar ? 'الفروع والباركود والمطابقة' : 'Branches & Merge' },
          { id: 'audit', icon: Clock, label: ar ? 'المراجع التلقائي كل ساعة' : 'Hourly Supervisor' },
          { id: 'settings', icon: Shield, label: ar ? 'الحماية والخزائن والاتصال' : 'Guard & Settings' },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id as any)}
              className={`px-4 py-2.5 rounded-2xl text-sm font-bold flex items-center gap-2 border transition ${
                active
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: VISUAL WORKFLOW BUILDER */}
      {tab === 'builder' && (
        <div className="grid grid-cols-1 lg:grid-cols-[290px_minmax(0,1fr)] gap-5 items-start">
          <div className="bg-white rounded-3xl border border-slate-200 p-4 space-y-2.5">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-black text-sm">{ar ? 'المهام (Workflows)' : 'Workflows'}</h3>
              <button
                onClick={() => {
                  const id = `custom_${Date.now()}`;
                  mutateWf((list) => {
                    list.push({
                      id,
                      name: 'مهمة مخصصة جديدة',
                      description: 'عدّل الخطوات ثم اضغط حفظ.',
                      trigger: 'manual',
                      enabled: true,
                      steps: [
                        { id: `st-${Date.now()}-1`, tool: 'ensure_sahl_running', label: 'التأكد من تشغيل سهل', enabled: true, params: { waitSeconds: 20 } },
                        { id: `st-${Date.now()}-2`, tool: 'force_focus_sahl', label: 'رفع سهل للمقدمة', enabled: true, params: { makeTopmost: true } },
                      ],
                    });
                  });
                  setSelectedWfId(id);
                }}
                className="px-2.5 py-1 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> {ar ? 'مهمة جديدة' : 'New'}
              </button>
            </div>
            {workflows.map((wf) => (
              <button
                key={wf.id}
                onClick={() => setSelectedWfId(wf.id)}
                className={`w-full text-start p-3 rounded-2xl border transition ${
                  wf.id === selectedWfId
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                    : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <div className="font-bold text-sm">{wf.name}</div>
                <div className="text-[11px] text-slate-500 mt-1 line-clamp-2">{wf.description}</div>
                <div className="text-[11px] text-emerald-700 font-bold mt-1.5">
                  {(wf.steps || []).length} {ar ? 'خطوة' : 'steps'} • {wf.enabled !== false ? (ar ? 'مفعّلة' : 'Active') : (ar ? 'معطّلة' : 'Paused')}
                </div>
              </button>
            ))}
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
            {!selectedWf ? (
              <p className="text-sm text-slate-500">{ar ? 'اختر مهمة من القائمة.' : 'Select a workflow.'}</p>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
                  <div className="flex-1 min-w-[240px] space-y-2">
                    <input
                      value={selectedWf.name}
                      onChange={(e) => mutateWf((l) => { const w = l.find((x) => x.id === selectedWfId); if (w) w.name = e.target.value; })}
                      className="w-full text-base font-black border border-slate-200 rounded-xl px-3 py-2 bg-slate-50"
                    />
                    <input
                      value={selectedWf.description || ''}
                      onChange={(e) => mutateWf((l) => { const w = l.find((x) => x.id === selectedWfId); if (w) w.description = e.target.value; })}
                      className="w-full text-xs border border-slate-200 rounded-xl px-3 py-2 bg-slate-50"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={handleSaveWorkflows} disabled={busy} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5">
                      <Save className="w-4 h-4" /> {wfDirty ? (ar ? 'حفظ التعديلات *' : 'Save *') : (ar ? 'حفظ' : 'Save')}
                    </button>
                    <button onClick={() => void handleRunRemote('run_workflow', { workflowId: selectedWf.id })} className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold flex items-center gap-1.5">
                      <Play className="w-4 h-4" /> {ar ? 'تشغيل على اللابتوب' : 'Run on Laptop'}
                    </button>
                    <button onClick={() => setToolModalOpen(true)} className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold flex items-center gap-1">
                      <Plus className="w-4 h-4" /> {ar ? 'إضافة خطوة' : 'Add Step'}
                    </button>
                    <button
                      onClick={() => {
                        if (!confirm(ar ? 'حذف هذه المهمة؟' : 'Delete workflow?')) return;
                        mutateWf((l) => {
                          const idx = l.findIndex((x) => x.id === selectedWfId);
                          if (idx >= 0) l.splice(idx, 1);
                        });
                        setSelectedWfId(workflows.find((w) => w.id !== selectedWfId)?.id || '');
                      }}
                      className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {(selectedWf.steps || []).map((st: any, idx: number) => {
                    const meta = toolMeta(st.tool);
                    return (
                      <div key={st.id} className="space-y-1">
                        <div className={`p-3.5 rounded-2xl border transition ${st.enabled === false ? 'opacity-50 bg-slate-50 border-slate-200' : 'bg-slate-50 border-slate-200'}`}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 flex-1 min-w-[220px]">
                              <span className="w-7 h-7 rounded-lg bg-slate-900 text-white text-xs font-black grid place-items-center shrink-0">
                                {idx + 1}
                              </span>
                              <div className="flex-1 space-y-1">
                                <input
                                  value={st.label || meta.label}
                                  onChange={(e) => mutateWf((l) => { const w = l.find((x) => x.id === selectedWfId); if (w) w.steps[idx].label = e.target.value; })}
                                  className="w-full text-sm font-bold border border-slate-200 rounded-lg px-2.5 py-1 bg-white"
                                />
                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                                  <span dir="ltr" className="font-mono px-2 py-0.5 rounded bg-white border border-slate-200 text-blue-700">{st.tool}</span>
                                  <span>{meta.description}</span>
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1">
                              <button onClick={() => mutateWf((l) => { const s = l.find((x) => x.id === selectedWfId).steps[idx]; s.enabled = s.enabled === false ? true : false; })} className="px-2 py-1 text-[11px] rounded-lg border border-slate-200 bg-white font-bold">
                                {st.enabled === false ? (ar ? 'تفعيل' : 'Enable') : (ar ? 'تعطيل' : 'Disable')}
                              </button>
                              <button disabled={idx === 0} onClick={() => mutateWf((l) => { const a = l.find((x) => x.id === selectedWfId).steps; [a[idx], a[idx - 1]] = [a[idx - 1], a[idx]]; })} className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-30"><ArrowUp className="w-3.5 h-3.5" /></button>
                              <button disabled={idx === selectedWf.steps.length - 1} onClick={() => mutateWf((l) => { const a = l.find((x) => x.id === selectedWfId).steps; [a[idx], a[idx + 1]] = [a[idx + 1], a[idx]]; })} className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-30"><ArrowDown className="w-3.5 h-3.5" /></button>
                              <button onClick={() => mutateWf((l) => { const a = l.find((x) => x.id === selectedWfId).steps; a.splice(idx + 1, 0, { ...JSON.parse(JSON.stringify(a[idx])), id: `st-${Date.now()}` }); })} className="p-1.5 rounded-lg border border-slate-200 bg-white"><Copy className="w-3.5 h-3.5" /></button>
                              <button onClick={() => mutateWf((l) => { l.find((x) => x.id === selectedWfId).steps.splice(idx, 1); })} className="p-1.5 rounded-lg bg-red-50 border border-red-200 text-red-700"><Trash2 className="w-3.5 h-3.5" /></button>
                            </div>
                          </div>
                          {(meta.params || []).length > 0 && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3 pt-3 border-t border-slate-200">
                              {meta.params.map((p: any) => {
                                const val = st.params?.[p.key] !== undefined ? st.params[p.key] : p.default;
                                const setVal = (v: any) => mutateWf((l) => {
                                  const step = l.find((x) => x.id === selectedWfId).steps[idx];
                                  step.params = step.params || {};
                                  step.params[p.key] = v;
                                });
                                return (
                                  <div key={p.key} className="text-xs">
                                    <label className="block text-slate-600 mb-1 font-bold">{p.label}</label>
                                    {p.type === 'select' ? (
                                      <select value={val} onChange={(e) => setVal(e.target.value)} className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white">
                                        {(p.options || []).map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
                                      </select>
                                    ) : p.type === 'boolean' ? (
                                      <label className="flex items-center gap-2 cursor-pointer py-1">
                                        <input type="checkbox" checked={Boolean(val)} onChange={(e) => setVal(e.target.checked)} />
                                        <span>{ar ? 'مفعّل' : 'Enabled'}</span>
                                      </label>
                                    ) : p.type === 'textarea' ? (
                                      <div>
                                        <textarea rows={2} value={val} onChange={(e) => setVal(e.target.value)} className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white" />
                                        <div className="flex flex-wrap gap-1 mt-1">
                                          {DYNAMIC_VARS.map((v) => (
                                            <button key={v} type="button" dir="ltr" onClick={() => setVal([String(val || '').trim(), v].filter(Boolean).join(' '))} className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700">
                                              {v}
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                    ) : (
                                      <input
                                        type={p.type === 'number' ? 'number' : 'text'}
                                        value={val}
                                        onChange={(e) => setVal(p.type === 'number' ? Number(e.target.value) : e.target.value)}
                                        className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
                                      />
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                        {idx < selectedWf.steps.length - 1 && <div className="text-center text-slate-400 text-sm leading-none">↓</div>}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ORDERS & SCENARIOS */}
      {tab === 'orders' && (
        <div className="space-y-5">
          <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
            <h3 className="font-black text-base">{ar ? '🧪 مختبر السيناريوهات (يرسل أوردر حقيقي لطابور Joe Store → سهل)' : 'Scenario Test Lab'}</h3>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => void sendScenario('paymob_full')} className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">💳 Paymob دفع كامل</button>
              <button onClick={() => void sendScenario('paymob_partial')} className="px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold">🔀 Paymob جزئي (400) + آجل (240)</button>
              <button onClick={() => void sendScenario('pure_credit')} className="px-3.5 py-2 rounded-xl bg-orange-600 text-white text-xs font-bold">🧾 آجل كامل (عميل جديد)</button>
              <button onClick={() => void sendScenario('instapay_full')} className="px-3.5 py-2 rounded-xl bg-purple-600 text-white text-xs font-bold">⚡ إنستا باي</button>
              <button onClick={() => void sendScenario('vodafone_full')} className="px-3.5 py-2 rounded-xl bg-red-600 text-white text-xs font-bold">📱 فودافون كاش</button>
              <button onClick={() => void sendScenario('multi_item')} className="px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold">📦 أوردر متعدد الأصناف</button>
              <button onClick={() => void sendScenario('sales_return')} className="px-3.5 py-2 rounded-xl bg-purple-700 text-white text-xs font-bold">↩️ مرتجع بيع</button>
              <button onClick={() => void sendScenario('purchase_restock')} className="px-3.5 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold">🚚 توريد / شراء (قطاعي)</button>
              <button onClick={() => void sendScenario('wholesale_purchase')} className="px-3.5 py-2 rounded-xl bg-blue-800 text-white text-xs font-bold">🏭 شراء جديد (فرع الجملة)</button>
              <button onClick={() => void sendScenario('wholesale_walkin')} className="px-3.5 py-2 rounded-xl bg-teal-700 text-white text-xs font-bold">🧍 بيع قطاعي (فرع الجملة)</button>
              <button onClick={() => void sendScenario('wholesale_purchase_return')} className="px-3.5 py-2 rounded-xl bg-pink-700 text-white text-xs font-bold">↩️ مرتجع شراء لمورد</button>
              <button onClick={() => void sendScenario('transfer_out_wholesale')} className="px-3.5 py-2 rounded-xl bg-indigo-700 text-white text-xs font-bold">📤 صرف تحويل من الجملة (الشيخ)</button>
              <button onClick={() => void sendScenario('transfer_in_retail')} className="px-3.5 py-2 rounded-xl bg-cyan-700 text-white text-xs font-bold">📥 استلام تحويل في القطاعي</button>
              <button onClick={() => void sendScenario('retail_stock_adjust')} className="px-3.5 py-2 rounded-xl bg-amber-700 text-white text-xs font-bold">⚖️ تسوية مخزن</button>
              <button onClick={() => void sendScenario('retail_stocktake')} className="px-3.5 py-2 rounded-xl bg-emerald-800 text-white text-xs font-bold">📋 جرد مخزن فعلي</button>
              <button onClick={() => void sendScenario('create_item_test')} className="px-3.5 py-2 rounded-xl bg-violet-700 text-white text-xs font-bold">➕ إضافة صنف جديد</button>
            </div>

            <details className="pt-2">
              <summary className="cursor-pointer text-xs font-bold text-emerald-700">{ar ? '+ إرسال أوردر تجريبي مخصص' : '+ Send Custom Test Order'}</summary>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-3 text-xs">
                <select value={customOrder.branchId} onChange={(e) => setCustomOrder({ ...customOrder, branchId: e.target.value })} className="border rounded-xl px-3 py-2 bg-slate-50">
                  <option value="retail_main">{ar ? 'الفرع الأساسي (قطاعي)' : 'Retail Main'}</option>
                  <option value="wholesale">{ar ? 'فرع الجملة' : 'Wholesale'}</option>
                </select>
                <input value={customOrder.customerName} onChange={(e) => setCustomOrder({ ...customOrder, customerName: e.target.value })} placeholder="اسم العميل" className="border rounded-xl px-3 py-2 bg-slate-50" />
                <input value={customOrder.customerPhone} onChange={(e) => setCustomOrder({ ...customOrder, customerPhone: e.target.value })} placeholder="الموبايل" className="border rounded-xl px-3 py-2 bg-slate-50" />
                <input value={customOrder.barcode} onChange={(e) => setCustomOrder({ ...customOrder, barcode: e.target.value })} placeholder="الباركود" className="border rounded-xl px-3 py-2 bg-slate-50" />
                <select value={customOrder.paymentMethod} onChange={(e) => setCustomOrder({ ...customOrder, paymentMethod: e.target.value })} className="border rounded-xl px-3 py-2 bg-slate-50">
                  {Object.entries(METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <input type="number" value={customOrder.quantity} onChange={(e) => setCustomOrder({ ...customOrder, quantity: Number(e.target.value) })} placeholder="الكمية" className="border rounded-xl px-3 py-2 bg-slate-50" />
                <input type="number" value={customOrder.unitPrice} onChange={(e) => setCustomOrder({ ...customOrder, unitPrice: Number(e.target.value) })} placeholder="السعر" className="border rounded-xl px-3 py-2 bg-slate-50" />
                <input type="number" value={customOrder.paidAmount} onChange={(e) => setCustomOrder({ ...customOrder, paidAmount: Number(e.target.value) })} placeholder="المدفوع الآن" className="border rounded-xl px-3 py-2 bg-slate-50" />
                <button onClick={sendCustom} className="rounded-xl bg-slate-900 text-white font-bold py-2">{ar ? 'إرسال الطلب' : 'Send'}</button>
              </div>
            </details>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 p-5 overflow-x-auto">
            <h3 className="font-black text-base mb-3">{ar ? 'سجل طابور الفواتير (Joe Store → سهل)' : 'Forward Queue'}</h3>
            <table className="w-full text-xs text-start">
              <thead>
                <tr className="border-b bg-slate-50 text-slate-600">
                  <th className="p-2.5 text-start">رقم الأوردر</th>
                  <th className="p-2.5 text-start">الفرع</th>
                  <th className="p-2.5 text-start">نوع الحركة</th>
                  <th className="p-2.5 text-start">العميل</th>
                  <th className="p-2.5 text-start">الطريقة</th>
                  <th className="p-2.5 text-start">الإجمالي</th>
                  <th className="p-2.5 text-start">مدفوع / آجل</th>
                  <th className="p-2.5 text-start">الحالة</th>
                  <th className="p-2.5 text-start">فاتورة سهل</th>
                  <th className="p-2.5 text-start">إجراء</th>
                </tr>
              </thead>
              <tbody>
                {(data?.orders || []).map((o: any) => {
                  const actKey = String(o.action_type || 'sale');
                  const actMeta = ACTION_LABELS[actKey] || { label: actKey, cls: 'bg-slate-100 text-slate-700' };
                  return (
                  <tr key={o.id} className="border-b">
                    <td className="p-2.5 font-mono" dir="ltr">{o.order_number}</td>
                    <td className="p-2.5">
                      <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${o.branch_id === 'wholesale' ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'bg-slate-100 text-slate-700'}`}>
                        {o.branch_id === 'wholesale' ? (ar ? 'الجملة' : 'wholesale') : (ar ? 'القطاعي' : 'retail_main')}
                      </span>
                    </td>
                    <td className="p-2.5">
                      <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${actMeta.cls}`}>{actMeta.label}</span>
                    </td>
                    <td className="p-2.5">{o.customer_name}<div className="text-[11px] text-slate-400" dir="ltr">{o.customer_phone}</div></td>
                    <td className="p-2.5">{o.payment_method}</td>
                    <td className="p-2.5">{Number(o.total_amount)}</td>
                    <td className="p-2.5">{Number(o.paid_amount)} / <span className="text-amber-700 font-bold">{Number(o.remaining_amount)}</span></td>
                    <td className="p-2.5">
                      <span className={`px-2 py-0.5 rounded-full font-bold ${o.status === 'synced' ? 'bg-emerald-100 text-emerald-700' : o.status === 'failed' ? 'bg-red-100 text-red-700' : o.status === 'skipped' ? 'bg-slate-200 text-slate-600' : 'bg-amber-100 text-amber-800'}`}>
                        {o.status}
                      </span>
                      {o.last_error && <div className="text-[10px] text-red-600 mt-0.5">{o.last_error}</div>}
                    </td>
                    <td className="p-2.5">{(o.sahl_invoice_number || o.target_sahl_invoice) ? `#${o.sahl_invoice_number || o.target_sahl_invoice}` : '—'}<div className="text-[10px] text-slate-500">{o.sahl_account_name || ''}</div></td>
                    <td className="p-2.5 flex flex-wrap gap-1">
                      {(o.status === 'failed' || o.status === 'claimed') && (
                        <button onClick={() => void neonDb.retrySahlOrder(o.id, actKey).then(() => load(false))} className="px-2.5 py-1 rounded-lg border text-[11px] font-bold hover:bg-slate-50">
                          {ar ? 'إعادة' : 'Retry'}
                        </button>
                      )}
                      {actKey === 'sale' && o.status === 'synced' && o.sahl_invoice_number && (
                        <button
                          onClick={() => {
                            if (!confirm(ar ? `هل تريد إرسال أمر إلغاء/حذف فاتورة سهل رقم #${o.sahl_invoice_number} وإرجاع كمياتها للمخزون؟` : `Cancel Sahl invoice #${o.sahl_invoice_number}?`)) return;
                            void neonDb.cancelSahlOrder({ orderId: o.order_id, orderNumber: o.order_number, reason: 'إلغاء يدوي من استوديو سهل' }).then((r) => {
                              notify(r?.action === 'queued_cancel' ? `تم جدولة إلغاء فاتورة سهل #${o.sahl_invoice_number}.` : (r?.action || 'تم'), 'ok');
                              void load(false);
                            }).catch((e: any) => notify(e?.message || 'تعذر الإلغاء', 'err'));
                          }}
                          className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold hover:bg-rose-100"
                        >
                          {ar ? 'إلغاء في سهل' : 'Cancel in Sahl'}
                        </button>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: REVERSE SYNC (SAHL -> JOE STORE) */}
      {tab === 'reverse' && cfgDraft && (
        <div className="space-y-5">
          <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-black text-base">{ar ? '🔄 خيارات المزامنة العكسية (من سهل الحقيقي → موقع Joe Store)' : 'Reverse Sync Options'}</h3>
              <div className="flex gap-2">
                <button onClick={() => void handleRunRemote('reverse_sync_now')} className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold">
                  {ar ? 'اسحب من سهل الآن' : 'Scan Sahl Now'}
                </button>
                <button onClick={handleSaveConfig} disabled={busy} className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">
                  {ar ? 'حفظ الخيارات' : 'Save'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-bold mb-1">{ar ? 'طريقة القراءة من سهل' : 'Read Mode'}</label>
                <select
                  value={rev.mode || 'ui_export'}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, reverse_sync: { ...rev, mode: e.target.value } })}
                  className="w-full border rounded-xl px-3 py-2 bg-slate-50"
                >
                  <option value="ui_export">{ar ? 'UI Export (Ctrl+A/C بدون باسورد داتا)' : 'UI Grid Export'}</option>
                  <option value="authorized_mysql_readonly">{ar ? 'MySQL مصرح به (قراءة فقط)' : 'Authorized MySQL RO'}</option>
                  <option value="hybrid">{ar ? 'هجين (MySQL إن متاح وإلا UI)' : 'Hybrid'}</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">{ar ? 'سياسة التعارض (Conflict)' : 'Conflict Policy'}</label>
                <select
                  value={rev.conflict_policy || 'sahl_wins'}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, reverse_sync: { ...rev, conflict_policy: e.target.value } })}
                  className="w-full border rounded-xl px-3 py-2 bg-slate-50"
                >
                  <option value="sahl_wins">{ar ? 'سهل الحقيقي يكسب' : 'Sahl Wins'}</option>
                  <option value="manual_review">{ar ? 'مراجعة يدوية قبل التحديث' : 'Manual Review'}</option>
                  <option value="server_wins">{ar ? 'Joe Store يكسب' : 'Server Wins'}</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">{ar ? 'كل كام ثانية يراجع سهل؟' : 'Interval (sec)'}</label>
                <input
                  type="number"
                  min={15}
                  value={rev.interval_seconds ?? 120}
                  onChange={(e) => {
                    const raw = Number(e.target.value);
                    const safeInterval = Number.isFinite(raw) && raw > 0 ? Math.max(15, Math.floor(raw)) : 15;
                    const linkedEcho = Math.max(Math.ceil(safeInterval * 1.5), safeInterval + 60);
                    setCfgDraft({
                      ...cfgDraft,
                      reverse_sync: {
                        ...rev,
                        interval_seconds: e.target.value === '' ? '' : raw,
                        echo_window_seconds: linkedEcho,
                      },
                    });
                  }}
                  onBlur={() => {
                    const safeInterval = Math.max(15, Math.floor(Number(rev.interval_seconds) || 120));
                    const linkedEcho = Math.max(Math.ceil(safeInterval * 1.5), safeInterval + 60);
                    setCfgDraft({
                      ...cfgDraft,
                      reverse_sync: { ...rev, interval_seconds: safeInterval, echo_window_seconds: linkedEcho },
                    });
                  }}
                  className="w-full border rounded-xl px-3 py-2 bg-slate-50"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">{ar ? 'هامش الأمان للمخزون (Safety Buffer)' : 'Safety Buffer'}</label>
                <input type="number" min={0} value={rev.safety_buffer ?? 0} onChange={(e) => setCfgDraft({ ...cfgDraft, reverse_sync: { ...rev, safety_buffer: Number(e.target.value) } })} className="w-full border rounded-xl px-3 py-2 bg-slate-50" />
              </div>
              <div>
                <label className="block font-bold mb-1">{ar ? 'نافذة منع الصدى (ثانية) 🔗' : 'Echo Window (sec) 🔗'}</label>
                <input
                  type="number"
                  min={75}
                  value={rev.echo_window_seconds ?? 300}
                  onChange={(e) => {
                    const raw = Number(e.target.value);
                    const safeEcho = Number.isFinite(raw) && raw > 0 ? Math.max(75, Math.floor(raw)) : 75;
                    const linkedInterval = Math.max(15, Math.min(Math.floor(safeEcho / 1.5), safeEcho - 60));
                    setCfgDraft({
                      ...cfgDraft,
                      reverse_sync: {
                        ...rev,
                        echo_window_seconds: e.target.value === '' ? '' : raw,
                        interval_seconds: linkedInterval,
                      },
                    });
                  }}
                  onBlur={() => {
                    const rawEcho = Math.floor(Number(rev.echo_window_seconds) || 180);
                    const safeEcho = Math.max(75, rawEcho);
                    const linkedInterval = Math.max(15, Math.min(Math.floor(safeEcho / 1.5), safeEcho - 60));
                    const finalEcho = Math.max(safeEcho, Math.ceil(linkedInterval * 1.5), linkedInterval + 60);
                    setCfgDraft({
                      ...cfgDraft,
                      reverse_sync: { ...rev, interval_seconds: linkedInterval, echo_window_seconds: finalEcho },
                    });
                  }}
                  className="w-full border rounded-xl px-3 py-2 bg-slate-50"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  {ar
                    ? 'مربوط تلقائياً بوقت المراجعة (×1.5 أو +60 ثانية على الأقل) لمنع انتهاء الصدى قبل الفحص.'
                    : 'Auto-linked to review interval (≥ 1.5× or +60s) so echo window never expires before sync.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs pt-2">
              <div className="sm:col-span-2 lg:col-span-3 p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold">{ar ? 'التصرف في المنتجات عند نفاد الكمية (stock = 0)' : 'When stock hits 0'}</div>
                  <div className="text-[11px] text-slate-500">
                    {ar
                      ? 'يمكنك إخفاء المنتج عن العميل أو إبقاءه ظاهراً مع زر «اسأل على واتساب» (مع منع الدفع الأونلاين).'
                      : 'Hide product or keep visible with a WhatsApp availability inquiry button.'}
                  </div>
                </div>
                <select
                  value={rev.out_of_stock_mode || (rev.hide_when_zero === false ? 'whatsapp_inquiry' : 'hide')}
                  onChange={(e) => {
                    const mode = e.target.value === 'whatsapp_inquiry' ? 'whatsapp_inquiry' : 'hide';
                    setCfgDraft({
                      ...cfgDraft,
                      reverse_sync: {
                        ...rev,
                        out_of_stock_mode: mode,
                        hide_when_zero: mode === 'hide',
                      },
                    });
                  }}
                  className="border rounded-xl px-3 py-1.5 bg-white font-bold"
                >
                  <option value="hide">{ar ? 'إخفاء المنتج عن العميل' : 'Hide from storefront'}</option>
                  <option value="whatsapp_inquiry">{ar ? 'إظهار مع زر «اسأل على واتساب»' : 'Keep visible + Ask on WhatsApp'}</option>
                </select>
              </div>
              {[
                ['enabled', ar ? 'تفعيل المزامنة العكسية' : 'Enable Reverse Sync'],
                ['watch_items_stock', ar ? 'مراقبة كميات الأصناف' : 'Watch Item Stock'],
                ['watch_items_price', ar ? 'مراقبة أسعار البيع' : 'Watch Item Prices'],
                ['watch_items_cost', ar ? 'مراقبة سعر الجملة / التكلفة (سري للأدمن فقط)' : 'Watch Wholesale Cost (Admin only)'],
                ['watch_sales_invoices', ar ? 'مراقبة فواتير البيع' : 'Watch Sales Invoices'],
                ['watch_accounts_balance', ar ? 'مراقبة أرصدة العملاء' : 'Watch Account Balances'],
                ['watch_treasury_moves', ar ? 'مراقبة حركات الخزينة' : 'Watch Treasury Moves'],
                ['auto_apply_stock_to_store', ar ? 'تطبيق المخزون تلقائياً على المتجر' : 'Auto-apply Stock'],
                ['auto_apply_price_to_store', ar ? 'تطبيق السعر تلقائياً على المتجر' : 'Auto-apply Price'],
                ['echo_suppression_enabled', ar ? 'منع الصدى والـ Loops' : 'Echo Suppression'],
              ].map(([k, lbl]) => (
                <label key={k} className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer font-bold">
                  <input
                    type="checkbox"
                    checked={Boolean(rev[k])}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, reverse_sync: { ...rev, [k]: e.target.checked } })}
                  />
                  <span>{lbl}</span>
                </label>
              ))}
            </div>
            {!rev.auto_apply_stock_to_store && (
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-700" />
                <span>
                  {ar
                    ? 'ملحوظة: خيار «تطبيق المخزون تلقائياً على المتجر» متوقف حالياً — لذا المبيعات والمرتجعات وإلغاء الفواتير من سهل بتتسجل في الجدول بالأسفل للمراجعة اليدوية فقط. فعّله واضغط حفظ لو عايز الكميات تتعدل تلقائياً في الموقع.'
                    : 'Note: Auto-apply stock is OFF — changes from Sahl wait in the table below for manual approval.'}
                </span>
              </div>
            )}
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 p-5 overflow-x-auto">
            <h3 className="font-black text-base mb-3">{ar ? 'الأحداث الواردة من سهل الحقيقي' : 'Incoming Events from Sahl'}</h3>
            <table className="w-full text-xs text-start">
              <thead>
                <tr className="border-b bg-slate-50 text-slate-600">
                  <th className="p-2.5 text-start">النوع</th>
                  <th className="p-2.5 text-start">المعرف / الباركود</th>
                  <th className="p-2.5 text-start">المصدر</th>
                  <th className="p-2.5 text-start">التفاصيل</th>
                  <th className="p-2.5 text-start">التطبيق على Joe Store</th>
                </tr>
              </thead>
              <tbody>
                {(data?.events || []).map((ev: any) => (
                  <tr key={ev.event_id} className="border-b">
                    <td className="p-2.5 font-bold">{ENTITY_LABELS[ev.entity_type] || ev.entity_type}</td>
                    <td className="p-2.5 font-mono" dir="ltr">{ev.entity_key}</td>
                    <td className="p-2.5">
                      <span className={`px-2 py-0.5 rounded-full font-bold ${ev.origin === 'agent' ? 'bg-slate-100 text-slate-500' : 'bg-indigo-100 text-indigo-700'}`}>
                        {ev.origin === 'agent' ? (ar ? 'صدى البوت (تم تجاهله)' : 'Agent Echo') : (ar ? 'حركة محل' : 'Store Cashier')}
                      </span>
                    </td>
                    <td className="p-2.5 text-[11px] font-mono max-w-md truncate" dir="ltr">{JSON.stringify(ev.payload_json || {})}</td>
                    <td className="p-2.5">
                      {ev.applied_to_store ? (
                        <span className="text-emerald-700 font-bold">✅ {ev.apply_note}</span>
                      ) : ev.origin !== 'agent' && ['item_stock', 'item_price'].includes(ev.entity_type) ? (
                        <button onClick={() => void neonDb.applySahlReverseEvent(ev.event_id).then((r) => { notify(r?.note || 'تم'); void load(false); })} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold">
                          {ar ? 'تطبيق على المتجر' : 'Apply'}
                        </button>
                      ) : (
                        <span className="text-slate-400">{ev.apply_note || '—'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: HOURLY SUPERVISOR */}
      {tab === 'audit' && (
        <div className="space-y-5">
          <div className="bg-white rounded-3xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-black text-base">{ar ? '🕵️ الأدمنستريتور المراجع التلقائي (كل ساعة)' : 'Hourly Reconciliation Supervisor'}</h3>
              <p className="text-xs text-slate-500">{ar ? 'يفحص طلبات آخر ساعة، يعيد جدولة أي عملية ناقصة أو معلقة أو فشلت بسبب انقطاع.' : 'Catches missed, stuck, or failed orders automatically.'}</p>
            </div>
            <div className="flex items-center gap-2">
              <input type="number" min={5} value={auditMinutes} onChange={(e) => setAuditMinutes(Number(e.target.value || 60))} className="w-24 border rounded-xl px-3 py-2 text-xs bg-slate-50" />
              <button onClick={handleReconcile} disabled={busy} className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold">
                {ar ? 'راجع الآن' : 'Run Audit Now'}
              </button>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 p-5 overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead>
                <tr className="border-b bg-slate-50 text-slate-600">
                  <th className="p-2.5 text-start">الوقت</th>
                  <th className="p-2.5 text-start">النوع</th>
                  <th className="p-2.5 text-start">فُحص</th>
                  <th className="p-2.5 text-start">ناقص</th>
                  <th className="p-2.5 text-start">معلق أُعيد</th>
                  <th className="p-2.5 text-start">فاشل أُعيد</th>
                  <th className="p-2.5 text-start">الملخص</th>
                </tr>
              </thead>
              <tbody>
                {(data?.audits || []).map((a: any) => (
                  <tr key={a.id} className="border-b">
                    <td className="p-2.5 font-mono" dir="ltr">{String(a.created_at || '').slice(0, 19).replace('T', ' ')}</td>
                    <td className="p-2.5">{a.run_type}</td>
                    <td className="p-2.5">{a.checked_orders}</td>
                    <td className="p-2.5">{a.queued_missing}</td>
                    <td className="p-2.5">{a.requeued_stuck}</td>
                    <td className="p-2.5">{a.requeued_failed}</td>
                    <td className="p-2.5">{a.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: GUARD, TREASURIES & CONNECTION */}
      {tab === 'settings' && cfgDraft && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4 text-xs">
            <h3 className="font-black text-base flex items-center gap-2"><Lock className="w-4 h-4 text-emerald-700" /> {ar ? 'حماية التركيز وقفل الماوس والكيبورد' : 'Focus & Input Lock Guard'}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border font-bold cursor-pointer">
                <input type="checkbox" checked={cfgDraft.force_foreground !== false} onChange={(e) => setCfgDraft({ ...cfgDraft, force_foreground: e.target.checked })} />
                <span>{ar ? 'رفع سهل فوق كل البرامج (Topmost)' : 'Force Topmost Focus'}</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border font-bold cursor-pointer">
                <input type="checkbox" checked={cfgDraft.lock_user_input !== false} onChange={(e) => setCfgDraft({ ...cfgDraft, lock_user_input: e.target.checked })} />
                <span>{ar ? 'قفل الماوس والكيبورد أثناء المهمة' : 'Lock User Input During Task'}</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border font-bold cursor-pointer">
                <input type="checkbox" checked={cfgDraft.show_lock_banner !== false} onChange={(e) => setCfgDraft({ ...cfgDraft, show_lock_banner: e.target.checked })} />
                <span>{ar ? 'إظهار شريط تنبيه أعلى الشاشة' : 'Show Floating Banner'}</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border font-bold cursor-pointer">
                <input type="checkbox" checked={cfgDraft.save_without_print !== false} onChange={(e) => setCfgDraft({ ...cfgDraft, save_without_print: e.target.checked })} />
                <span>{ar ? 'حفظ بدون طباعة (F9)' : 'Save without Print'}</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border font-bold cursor-pointer sm:col-span-2">
                <input type="checkbox" checked={cfgDraft.sync_name_to_sahl !== false} onChange={(e) => setCfgDraft({ ...cfgDraft, sync_name_to_sahl: e.target.checked })} />
                <span>{ar ? 'مزامنة تعديل اسم المنتج من الموقع إلى سهل (عطّلها لو عايز كل فرع يحتفظ بأساميه الداخلية)' : 'Sync product name changes to Sahl'}</span>
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold mb-1">{ar ? 'وضع قفل الإدخال' : 'Lock Mode'}</label>
                <select value={cfgDraft.lock_mode || 'll_hook'} onChange={(e) => setCfgDraft({ ...cfgDraft, lock_mode: e.target.value })} className="w-full border rounded-xl px-3 py-2 bg-slate-50">
                  <option value="ll_hook">{ar ? 'ذكي (Smart LL Hook — لا يحتاج أدمن + Ctrl+Alt+Esc)' : 'Smart LL Hook'}</option>
                  <option value="block_input">{ar ? 'BlockInput (يتطلب تشغيل كـ Administrator)' : 'BlockInput'}</option>
                  <option value="none">{ar ? 'بدون قفل' : 'None'}</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">{ar ? 'أقصى مدة قفل أمان (ثانية)' : 'Max Lock Watchdog (sec)'}</label>
                <input type="number" min={10} max={300} value={cfgDraft.max_lock_seconds ?? 90} onChange={(e) => setCfgDraft({ ...cfgDraft, max_lock_seconds: Number(e.target.value) })} className="w-full border rounded-xl px-3 py-2 bg-slate-50" />
              </div>
              <div>
                <label className="block font-bold mb-1">{ar ? 'سياسة الطلبات غير المدفوعة' : 'Unpaid Policy'}</label>
                <select value={cfgDraft.unpaid_policy || 'credit'} onChange={(e) => setCfgDraft({ ...cfgDraft, unpaid_policy: e.target.value })} className="w-full border rounded-xl px-3 py-2 bg-slate-50">
                  <option value="credit">{ar ? 'آجل على حساب العميل حتى التأكيد' : 'Credit'}</option>
                  <option value="paid_to_treasury">{ar ? 'تحصيل مباشر في الخزينة' : 'Paid to Treasury'}</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">{ar ? 'العميل الموحّد للدفع الكامل' : 'Default Online Customer'}</label>
                <input value={cfgDraft.default_online_customer || ''} onChange={(e) => setCfgDraft({ ...cfgDraft, default_online_customer: e.target.value })} className="w-full border rounded-xl px-3 py-2 bg-slate-50" />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold mb-1">{ar ? 'مسار برنامج سهل على اللابتوب' : 'Sahl.exe Path'}</label>
                <input dir="ltr" value={cfgDraft.sahl_exe_path || ''} onChange={(e) => setCfgDraft({ ...cfgDraft, sahl_exe_path: e.target.value })} className="w-full border rounded-xl px-3 py-2 bg-slate-50 font-mono" />
              </div>
            </div>
            <button onClick={handleSaveConfig} disabled={busy} className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-bold">
              {ar ? '💾 حفظ إعدادات الحماية والاتصال' : 'Save Settings'}
            </button>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4 text-xs">
            <h3 className="font-black text-base flex items-center gap-2"><KeyRound className="w-4 h-4 text-amber-700" /> {ar ? 'خزائن الدفع وتوكن ربط اللابتوب' : 'Treasuries & Agent Token'}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {Object.entries(METHOD_LABELS).map(([k, lbl]) => (
                <div key={k}>
                  <label className="block font-bold mb-1">{lbl}</label>
                  <input
                    value={cfgDraft.treasury_map?.[k] || ''}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, treasury_map: { ...(cfgDraft.treasury_map || {}), [k]: e.target.value } })}
                    className="w-full border rounded-xl px-3 py-1.5 bg-slate-50"
                  />
                </div>
              ))}
            </div>

            <div className="pt-3 border-t space-y-2">
              <div className="flex flex-wrap gap-2">
                <button onClick={handleRevealToken} className="px-3 py-1.5 rounded-xl border bg-slate-50 font-bold">{ar ? 'إظهار التوكن' : 'Reveal Token'}</button>
                <button onClick={handleRegenToken} className="px-3 py-1.5 rounded-xl bg-red-50 border border-red-200 text-red-700 font-bold">{ar ? 'توليد توكن جديد' : 'Regenerate'}</button>
              </div>
              <pre dir="ltr" className="bg-slate-900 text-emerald-300 p-3 rounded-xl overflow-x-auto text-[11px]">{sampleConfigJson}</pre>
            </div>
          </div>
        </div>
      )}

      {/* TAB: BRANCHES, BOX BARCODE, CUSTOMER DEDUP & TRANSFERS */}
      {tab === 'branches' && cfgDraft && (() => {
        const branchesList: any[] = Array.isArray(cfgDraft.branches) ? cfgDraft.branches : [];
        const heartbeatsMap: Record<string, any> = (data?.config?.agent_heartbeats && typeof data.config.agent_heartbeats === 'object') ? data.config.agent_heartbeats : {};
        const branchItems: any[] = Array.isArray(data?.branchItems) ? data.branchItems : [];
        const customerAliases: any[] = Array.isArray(data?.customerAliases) ? data.customerAliases : [];
        const transfers: any[] = Array.isArray(data?.transfers) ? data.transfers : [];
        const summary = data?.unmatchedSummary || {};
        const updateBranch = (idx: number, patch: Record<string, any>) => {
          const next = branchesList.map((b, i) => (i === idx ? { ...b, ...patch } : b));
          setCfgDraft({ ...cfgDraft, branches: next });
        };
        const branchOnline = (b: any) => {
          const ids: string[] = Array.isArray(b.agent_ids) ? b.agent_ids : [];
          const match = Object.values(heartbeatsMap).find((h: any) => h?.branch_id === b.id || ids.includes(h?.agent_id));
          if (!match?.last_seen_at) return { online: false, agentId: ids[0] || '' };
          return {
            online: Date.now() - new Date(match.last_seen_at).getTime() < 25_000,
            agentId: match.agent_id || '',
            sahlState: match.sahl_state || '',
          };
        };
        return (
          <div className="space-y-4">
            {/* Summary Badges */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3">
                <div className="font-bold text-amber-800">{ar ? 'أصناف بدون ربط بالمتجر' : 'Unmatched SKUs'}</div>
                <div className="text-2xl font-black text-amber-900 mt-1">{summary.unmatchedItems || 0}</div>
              </div>
              <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3">
                <div className="font-bold text-rose-800">{ar ? 'أصناف ناقصة باركود علبة' : 'Missing Box Barcode'}</div>
                <div className="text-2xl font-black text-rose-900 mt-1">{summary.missingBoxBarcode || 0}</div>
              </div>
              <div className="bg-purple-50 border border-purple-200 rounded-2xl p-3">
                <div className="font-bold text-purple-800">{ar ? 'تعارضات عملاء للمراجعة' : 'Customer Conflicts'}</div>
                <div className="text-2xl font-black text-purple-900 mt-1">{summary.customerConflicts || 0}</div>
              </div>
              <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3">
                <div className="font-bold text-blue-800">{ar ? 'تحويلات في الطريق (حساب الشيخ)' : 'In-Transit Transfers'}</div>
                <div className="text-2xl font-black text-blue-900 mt-1">{summary.inTransitTransfers || 0}</div>
              </div>
            </div>

            {/* Global Stock Merge Policy + Branch Cards */}
            <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-black text-base">{ar ? 'إعدادات الفرعين وقواعد الدمج (Merge Policy)' : 'Branches & Merge Policy'}</h3>
                  <p className="text-slate-500 mt-0.5">
                    {ar
                      ? 'كل فرع له قاعدة بيانات سهل مستقلة وجهاز أيجنت مستقل (`branch_id`). أسعار فرع الجملة لا تكتب أبداً فوق أسعار الموقع إلا لو فعّلتها يدوياً.'
                      : 'Each branch runs its own Sahl DB and agent instance.'}
                  </p>
                </div>
                <button onClick={handleSaveConfig} disabled={busy} className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold">
                  {ar ? 'حفظ إعدادات الفروع' : 'Save Branches'}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">{ar ? 'طريقة دمج المخزون مع موقع Joe Store' : 'Stock Merge Mode'}</label>
                  <select
                    value={cfgDraft.stock_merge_mode || 'sum_enabled'}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, stock_merge_mode: e.target.value })}
                    className="w-full border rounded-xl px-3 py-2 bg-slate-50"
                  >
                    <option value="sum_enabled">{ar ? 'جمع مخزون الفروع المفعّلة + البضاعة في الطريق (موصى به للإنتاج)' : 'Sum Enabled Branches + In-Transit'}</option>
                    <option value="primary_only">{ar ? 'الفرع الأساسي فقط (بدون دمج مخزون الجملة)' : 'Primary Branch Only'}</option>
                    <option value="manual_review">{ar ? 'مراجعة يدوية فقط (بدون تحديث مخزون تلقائي)' : 'Manual Review Only'}</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">{ar ? 'أسماء حسابات التحويل الداخلي (مفصولة بفاصلة)' : 'Internal Transfer Accounts'}</label>
                  <input
                    value={Array.isArray(cfgDraft.internal_transfer_accounts) ? cfgDraft.internal_transfer_accounts.join(', ') : (cfgDraft.internal_transfer_accounts || '')}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, internal_transfer_accounts: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })}
                    placeholder="حساب الشيخ, صاحب المحل"
                    className="w-full border rounded-xl px-3 py-2 bg-slate-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {branchesList.map((b, idx) => {
                  const st = branchOnline(b);
                  return (
                    <div key={b.id || idx} className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-black text-sm">{b.name}</div>
                          <div className="font-mono text-[11px] text-slate-500">branch_id: {b.id}</div>
                        </div>
                        <span className={`px-2.5 py-1 rounded-full font-bold text-[11px] ${st.online ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}>
                          {st.online ? `${ar ? 'متصل' : 'Online'} (${st.agentId})` : (ar ? 'غير متصل' : 'Offline')}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block font-bold mb-1">{ar ? 'الدور التشغيلي' : 'Role'}</label>
                          <select
                            value={b.role || 'inventory_only'}
                            onChange={(e) => updateBranch(idx, { role: e.target.value })}
                            className="w-full border rounded-xl px-2.5 py-1.5 bg-white"
                          >
                            <option value="primary_online">{ar ? 'الفرع الأساسي للأونلاين' : 'Primary Online'}</option>
                            <option value="secondary_backup">{ar ? 'فرع احتياطي' : 'Secondary Backup'}</option>
                            <option value="inventory_only">{ar ? 'مخزون وجملة فقط (بدون أوردرات أونلاين)' : 'Inventory Only'}</option>
                          </select>
                        </div>
                        <div>
                          <label className="block font-bold mb-1">{ar ? 'أجهزة الأيجنت المرتبطة (agent_id)' : 'Agent IDs'}</label>
                          <input
                            dir="ltr"
                            value={Array.isArray(b.agent_ids) ? b.agent_ids.join(', ') : ''}
                            onChange={(e) => updateBranch(idx, { agent_ids: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })}
                            placeholder="wholesale_pc_1"
                            className="w-full border rounded-xl px-2.5 py-1.5 bg-white font-mono"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        {[
                          ['allow_online_orders', ar ? 'يستقبل أوردرات الموقع' : 'Online Orders'],
                          ['sync_catalog_items', ar ? 'يستقبل إضافة/تعديل/حذف الأصناف' : 'Sync Catalog Items'],
                          ['merge_stock_to_store', ar ? 'يدمج المخزون للموقع' : 'Merge Stock'],
                          ['merge_price_to_store', ar ? 'يدمج السعر للموقع' : 'Merge Price'],
                          ['merge_customers', ar ? 'فحص تكرار العملاء' : 'Dedup Customers'],
                        ].map(([k, lbl]) => (
                          <label key={k} className="flex items-center gap-1.5 bg-white border rounded-xl px-2.5 py-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(b[k])}
                              onChange={(e) => updateBranch(idx, { [k]: e.target.checked })}
                            />
                            <span className="font-bold text-[11px]">{lbl}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Inter-Branch Transfers ("حساب الشيخ") */}
            <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3 text-xs">
              <h3 className="font-black text-base">{ar ? 'سجل التحويلات بين الفروع (حساب الشيخ / صاحب المحل)' : 'Inter-Branch Transfers'}</h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 bg-slate-50 border rounded-2xl p-3">
                <input
                  value={newTransfer.accountName}
                  onChange={(e) => setNewTransfer({ ...newTransfer, accountName: e.target.value })}
                  placeholder={ar ? 'اسم الحساب' : 'Account'}
                  className="border rounded-xl px-2.5 py-1.5 bg-white"
                />
                <input
                  value={newTransfer.sourceInvoiceNo}
                  onChange={(e) => setNewTransfer({ ...newTransfer, sourceInvoiceNo: e.target.value })}
                  placeholder={ar ? 'رقم فاتورة الجملة' : 'Source Inv #'}
                  className="border rounded-xl px-2.5 py-1.5 bg-white"
                />
                <input
                  dir="ltr"
                  value={newTransfer.manufacturerBarcode}
                  onChange={(e) => setNewTransfer({ ...newTransfer, manufacturerBarcode: e.target.value })}
                  placeholder={ar ? 'باركود العلبة (EAN)' : 'Box Barcode'}
                  className="border rounded-xl px-2.5 py-1.5 bg-white font-mono"
                />
                <input
                  value={newTransfer.itemName}
                  onChange={(e) => setNewTransfer({ ...newTransfer, itemName: e.target.value })}
                  placeholder={ar ? 'اسم الصنف' : 'Item Name'}
                  className="border rounded-xl px-2.5 py-1.5 bg-white"
                />
                <input
                  type="number"
                  min={1}
                  value={newTransfer.qty}
                  onChange={(e) => setNewTransfer({ ...newTransfer, qty: Number(e.target.value) })}
                  placeholder={ar ? 'الكمية' : 'Qty'}
                  className="border rounded-xl px-2.5 py-1.5 bg-white"
                />
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={newTransfer.unitAmount || ''}
                  onChange={(e) => setNewTransfer({ ...newTransfer, unitAmount: Number(e.target.value) || 0 })}
                  placeholder={ar ? 'سعر التحويل الظاهر (اختياري)' : 'Transfer Cost (opt.)'}
                  title={ar ? 'مثال: التكلفة الحقيقية 1 جنيه وسعر البيع 5 — اكتب 2 ليظهر للفرع الأول بـ 2 فقط' : 'Override transfer unit cost shown to retail branch'}
                  className="border rounded-xl px-2.5 py-1.5 bg-white"
                />
                <button
                  onClick={async () => {
                    try {
                      await neonDb.createSahlBranchTransfer(newTransfer);
                      notify(ar ? 'تم تسجيل التحويل بين الفروع.' : 'Transfer logged.');
                      await load(false);
                    } catch (e: any) {
                      notify(e?.message || 'تعذر تسجيل التحويل', 'err');
                    }
                  }}
                  className="rounded-xl bg-blue-600 text-white font-bold px-3 py-1.5"
                >
                  {ar ? 'تسجيل تحويل' : 'Log Transfer'}
                </button>
                <div className="col-span-full flex flex-wrap gap-4 pt-1 text-[11px] font-bold text-slate-700">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(newTransfer.queueDeductInSource)}
                      onChange={(e) => setNewTransfer({ ...newTransfer, queueDeductInSource: e.target.checked })}
                    />
                    <span>{ar ? 'خصم تلقائي من سهل الجملة (سيبها مطفّاة لو بتخصمه يدوياً)' : 'Auto-deduct from wholesale Sahl'}</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(newTransfer.queuePurchaseInDest)}
                      onChange={(e) => setNewTransfer({ ...newTransfer, queuePurchaseInDest: e.target.checked })}
                    />
                    <span>{ar ? 'إضافة تلقائية كفاتورة شراء في سهل القطاعي (لو ضفته يدوياً المزامنة هتقفل التحويل تلقائياً بدون دبل كاونت)' : 'Auto-add purchase invoice in retail Sahl'}</span>
                  </label>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-right">
                  <thead>
                    <tr className="border-b text-slate-500">
                      <th className="py-2">{ar ? 'من ← إلى' : 'Route'}</th>
                      <th>{ar ? 'الحساب' : 'Account'}</th>
                      <th>{ar ? 'الصنف / الباركود' : 'Item'}</th>
                      <th>{ar ? 'الكمية' : 'Qty'}</th>
                      <th>{ar ? 'الحالة' : 'Status'}</th>
                      <th>{ar ? 'إجراء' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transfers.map((tr) => (
                      <tr key={tr.id} className="border-b last:border-0">
                        <td className="py-2 font-mono text-[11px]">{tr.from_branch_id} → {tr.to_branch_id}</td>
                        <td className="font-bold">{tr.account_name}</td>
                        <td>{tr.item_name || tr.manufacturer_barcode || '-'}</td>
                        <td>{tr.qty}</td>
                        <td>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${tr.status === 'received' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'}`}>
                            {tr.status === 'received' ? (ar ? 'مستلَم' : 'Received') : (ar ? 'في الطريق' : 'In Transit')}
                          </span>
                        </td>
                        <td>
                          {tr.status === 'in_transit' && (
                            <button
                              onClick={async () => {
                                await neonDb.confirmSahlBranchTransfer({ id: tr.id });
                                notify(ar ? 'تم تأكيد استلام التحويل.' : 'Transfer confirmed.');
                                await load(false);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold"
                            >
                              {ar ? 'تأكيد الاستلام' : 'Confirm'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!transfers.length && (
                      <tr><td colSpan={6} className="py-4 text-center text-slate-400">{ar ? 'لا توجد تحويلات داخلية مرصودة بعد.' : 'No transfers yet.'}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Box Barcode / SKU Alias Reconciliation */}
            <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3 text-xs">
              <h3 className="font-black text-base">{ar ? 'مطابقة الأصناف بالباركود الأصلي على العلبة (EAN/UPC)' : 'Box Barcode & SKU Mapping'}</h3>
              <div className="overflow-x-auto max-h-80">
                <table className="w-full text-right">
                  <thead>
                    <tr className="border-b text-slate-500">
                      <th className="py-2">{ar ? 'الفرع' : 'Branch'}</th>
                      <th>{ar ? 'اسم الصنف / المفتاح' : 'Item'}</th>
                      <th>{ar ? 'كمية الفرع' : 'Branch Qty'}</th>
                      <th>{ar ? 'سعر الجملة / آخر شراء (سري)' : 'Cost / Last Buy'}</th>
                      <th>{ar ? 'باركود العلبة (EAN)' : 'Box Barcode'}</th>
                      <th>{ar ? 'معرّف Joe Store' : 'Store Product ID'}</th>
                      <th>{ar ? 'مجمّع؟' : 'Pooled?'}</th>
                      <th>{ar ? 'حفظ' : 'Save'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {branchItems.map((it) => {
                      const rk = `${it.branch_id}:${it.item_key}`;
                      const existingAliases = (Array.isArray(data?.itemAliases) ? data.itemAliases : []).filter(
                        (a: any) => a.branch_id === it.branch_id && a.branch_item_key === it.item_key
                      );
                      const isAlreadyPooled = existingAliases.some((a: any) => Boolean(a.is_pooled_sku)) || existingAliases.length > 1;
                      const draft = aliasEdits[rk] || {
                        productId: it.product_id || '',
                        manufacturerBarcode: it.manufacturer_barcode || '',
                        isPooledSku: isAlreadyPooled,
                      };
                      return (
                        <tr key={rk} className="border-b last:border-0">
                          <td className="py-2 font-mono text-[11px]">{it.branch_id}</td>
                          <td>
                            <div className="font-bold flex items-center gap-1.5">
                              <span>{it.item_name || it.item_key}</span>
                              {isAlreadyPooled && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-bold">
                                  {ar ? 'مجمّع' : 'Pooled'}
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[10px] text-slate-400">{it.item_key}</div>
                          </td>
                          <td className="font-bold">{it.stock_qty}</td>
                          <td className="font-mono text-[11px] text-slate-700">
                            <div>{ar ? 'متوسط:' : 'Avg:'} {it.avg_cost != null ? it.avg_cost : '-'}</div>
                            <div className="text-slate-500">{ar ? 'آخر:' : 'Last:'} {it.last_purchase_cost != null ? it.last_purchase_cost : '-'}</div>
                          </td>
                          <td>
                            <input
                              dir="ltr"
                              value={draft.manufacturerBarcode}
                              onChange={(e) => setAliasEdits({ ...aliasEdits, [rk]: { ...draft, manufacturerBarcode: e.target.value } })}
                              placeholder="6941..."
                              className="border rounded-lg px-2 py-1 w-32 font-mono text-[11px] bg-slate-50"
                            />
                          </td>
                          <td>
                            <input
                              dir="ltr"
                              value={draft.productId}
                              onChange={(e) => setAliasEdits({ ...aliasEdits, [rk]: { ...draft, productId: e.target.value } })}
                              placeholder="prod-..."
                              className="border rounded-lg px-2 py-1 w-36 font-mono text-[11px] bg-slate-50"
                            />
                          </td>
                          <td className="text-center">
                            <label className="inline-flex items-center gap-1 cursor-pointer" title={ar ? 'علّم عليها للجرابات/الاسكرينات المجمّعة: يخصم من سهل + يكتب الموديل في الملاحظات بدون الكتابة العكسية فوق كمية موديل واحد' : 'Mark shared pooled SKU (e.g. cases/screens)'}>
                              <input
                                type="checkbox"
                                checked={Boolean(draft.isPooledSku)}
                                onChange={(e) => setAliasEdits({ ...aliasEdits, [rk]: { ...draft, isPooledSku: e.target.checked } })}
                              />
                            </label>
                          </td>
                          <td>
                            <button
                              onClick={async () => {
                                await neonDb.saveSahlItemAlias({
                                  branchId: it.branch_id,
                                  branchItemKey: it.item_key,
                                  productId: draft.productId,
                                  manufacturerBarcode: draft.manufacturerBarcode,
                                  isPooledSku: Boolean(draft.isPooledSku),
                                });
                                notify(ar ? 'تم حفظ الربط.' : 'Alias saved.');
                                await load(false);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold"
                            >
                              {ar ? 'ربط' : 'Link'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {!branchItems.length && (
                      <tr><td colSpan={8} className="py-4 text-center text-slate-400">{ar ? 'ستظهر الأصناف هنا بمجرد سحب أول مزامنة عكسية من كل فرع.' : 'No branch items synced yet.'}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Customer Deduplication Review */}
            <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3 text-xs">
              <h3 className="font-black text-base">{ar ? 'مراجعة تكرار حسابات العملاء بين الفرعين' : 'Customer Deduplication Review'}</h3>
              <div className="overflow-x-auto max-h-72">
                <table className="w-full text-right">
                  <thead>
                    <tr className="border-b text-slate-500">
                      <th className="py-2">{ar ? 'الفرع' : 'Branch'}</th>
                      <th>{ar ? 'اسم الحساب' : 'Account Name'}</th>
                      <th>{ar ? 'الموبايل الموحّد' : 'Phone'}</th>
                      <th>{ar ? 'الحالة / السبب' : 'Status / Reason'}</th>
                      <th>{ar ? 'قرار' : 'Decision'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customerAliases.map((ca) => (
                      <tr key={ca.id} className="border-b last:border-0">
                        <td className="py-2 font-mono text-[11px]">{ca.branch_id}</td>
                        <td className="font-bold">{ca.sahl_account_name}</td>
                        <td className="font-mono">{ca.normalized_phone || '-'}</td>
                        <td>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${ca.match_status === 'review_needed' ? 'bg-amber-100 text-amber-800' : ca.match_status === 'separate' ? 'bg-slate-200 text-slate-700' : 'bg-emerald-100 text-emerald-700'}`}>
                            {ca.match_status}
                          </span>
                          {ca.conflict_reason && <div className="text-[11px] text-slate-500 mt-0.5">{ca.conflict_reason}</div>}
                        </td>
                        <td className="space-x-1 space-x-reverse whitespace-nowrap">
                          {ca.match_status === 'review_needed' && (
                            <>
                              <button
                                onClick={async () => {
                                  await neonDb.resolveSahlCustomerAlias({ id: ca.id, decision: 'merged', canonicalCustomerId: ca.canonical_customer_id });
                                  notify(ar ? 'تم دمج الحسابين.' : 'Merged.');
                                  await load(false);
                                }}
                                className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold"
                              >
                                {ar ? 'دمج' : 'Merge'}
                              </button>
                              <button
                                onClick={async () => {
                                  await neonDb.resolveSahlCustomerAlias({ id: ca.id, decision: 'separate' });
                                  notify(ar ? 'تم الفصل كحسابين مختلفين.' : 'Separated.');
                                  await load(false);
                                }}
                                className="px-2 py-1 rounded-lg bg-slate-200 text-slate-800 text-[11px] font-bold"
                              >
                                {ar ? 'مختلفين' : 'Separate'}
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!customerAliases.length && (
                      <tr><td colSpan={5} className="py-4 text-center text-slate-400">{ar ? 'ستظهر الحسابات وتعارضات الأسماء/الأرقام هنا عند تفعيل مراقبة أرصدة العملاء.' : 'No customer aliases yet.'}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* TOOL PICKER MODAL */}
      {toolModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 grid place-items-center p-4" onClick={() => setToolModalOpen(false)}>
          <div className="bg-white rounded-3xl p-5 max-w-3xl w-full max-h-[85vh] overflow-y-auto space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base">{ar ? 'اختر أداة مؤكدة لإضافتها كخطوة' : 'Pick a Verified Sahl Tool'}</h3>
              <button onClick={() => setToolModalOpen(false)} className="p-2 rounded-xl hover:bg-slate-100"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {tools.map((t: any) => (
                <button
                  key={t.tool}
                  onClick={() => {
                    const params: Record<string, any> = {};
                    (t.params || []).forEach((p: any) => { params[p.key] = p.default; });
                    mutateWf((l) => {
                      const wf = l.find((x) => x.id === selectedWfId);
                      if (wf) wf.steps.push({ id: `st-${Date.now()}`, tool: t.tool, label: t.label, enabled: true, params });
                    });
                    setToolModalOpen(false);
                  }}
                  className="text-start p-3 rounded-2xl border border-slate-200 bg-slate-50 hover:border-emerald-400 hover:bg-emerald-50 transition"
                >
                  <div className="text-[10px] font-bold text-emerald-700">{t.category}</div>
                  <div className="text-xs font-black mt-0.5">{t.label}</div>
                  <div className="text-[11px] text-slate-500 mt-1">{t.description}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
