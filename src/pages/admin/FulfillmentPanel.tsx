import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Truck, PackageCheck, Printer, Search, Radio, Pause, Play, RefreshCw } from 'lucide-react';
import { neonDb } from '../../services/neonDb';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../context/StoreContext';
import type { Order } from '../../types';
import { InfoButton, useDetails } from '../../components/DetailsDialog';
import { orderDetail, orderRows } from '../../utils/detailModels';
import { useLanguage } from '../../context/LanguageContext';
import { printOrderDocument, resolvePrintSettings } from '../../utils/invoiceGenerator';

const button = 'rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40';
const box = 'rounded-2xl border border-slate-200 bg-white p-4 sm:p-5';

const REASONS: Record<string, string> = {
  not_available: 'العميل غير متواجد',
  changed_mind: 'العميل عدل عن الطلب',
  price_dispute: 'خلاف على السعر عند الاستلام',
  wrong_item: 'صنف أو مقاس خاطئ',
  delayed: 'تأخر الشحن',
  other: 'سبب آخر'
};

function playPrintChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [880, 1174].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.08, ctx.currentTime + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.12 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.12);
      osc.stop(ctx.currentTime + i * 0.12 + 0.2);
    });
  } catch {}
}

export const FulfillmentPanel: React.FC = () => {
  const { user } = useAuth();
  const { settings } = useStore();
  const { openDetails } = useDetails();
  const { formatPrice } = useLanguage();
  const actor = user ? { id: user.id, name: user.name } : undefined;
  const [tab, setTab] = useState<'packing' | 'delivery' | 'refusals'>('packing');
  const [picking, setPicking] = useState<Order[]>([]);
  const [board, setBoard] = useState<Order[]>([]);
  const [active, setActive] = useState<Order | null>(null);
  const [scan, setScan] = useState('');
  const [scanned, setScanned] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [printed, setPrinted] = useState<Order | null>(null);
  const [refusals, setRefusals] = useState<any[]>([]);
  const [refusalPhone, setRefusalPhone] = useState('');
  const scanInput = useRef<HTMLInputElement>(null);

  const [stationActive, setStationActive] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('joe_auto_print_station_on');
      if (saved !== null) return saved === '1';
    } catch {}
    return Boolean(settings.print_settings?.auto_print_enabled);
  });
  const [pollingNow, setPollingNow] = useState(false);
  const [pendingPrintCount, setPendingPrintCount] = useState(0);
  const [recentPrintedLog, setRecentPrintedLog] = useState<{ id: string; order_number: string; at: string }[]>([]);
  const printedSessionRef = useRef<Set<string>>(new Set());
  const pollBusyRef = useRef(false);

  const resolvedPrint = resolvePrintSettings(settings);

  const toggleStation = () => {
    setStationActive(prev => {
      const next = !prev;
      try { localStorage.setItem('joe_auto_print_station_on', next ? '1' : '0'); } catch {}
      return next;
    });
  };

  const pollAndAutoPrint = useCallback(async (forceManual = false) => {
    if (pollBusyRef.current) return;
    pollBusyRef.current = true;
    setPollingNow(true);
    try {
      const { orders: pendingOrders, settings: serverSettings } = await neonDb.getPendingPrintOrders(10);
      setPendingPrintCount(pendingOrders.length);
      const effectiveSettings = serverSettings ? { ...settings, ...serverSettings } : settings;
      const shouldPrint = forceManual || (stationActive && Boolean(effectiveSettings.print_settings?.auto_print_enabled ?? settings.print_settings?.auto_print_enabled));
      if (!shouldPrint || !pendingOrders.length) return;

      for (const ord of pendingOrders) {
        if (printedSessionRef.current.has(ord.id)) continue;
        printedSessionRef.current.add(ord.id);
        playPrintChime();
        printOrderDocument(ord, effectiveSettings, { useIframe: !forceManual });
        await neonDb.markOrderPrinted(ord.id, 'printed');
        setRecentPrintedLog(prev => [
          { id: ord.id, order_number: ord.order_number, at: new Date().toLocaleTimeString('ar-EG-u-nu-latn') },
          ...prev.filter(x => x.id !== ord.id)
        ].slice(0, 8));
        await new Promise(resolve => setTimeout(resolve, 450));
      }
      setPendingPrintCount(0);
    } finally {
      pollBusyRef.current = false;
      setPollingNow(false);
    }
  }, [settings, stationActive]);

  useEffect(() => {
    if (!stationActive) return;
    const pollIfVisible = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        void pollAndAutoPrint(false);
      }
    };
    pollIfVisible();
    const id = setInterval(pollIfVisible, 15000);
    document.addEventListener('visibilitychange', pollIfVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', pollIfVisible);
    };
  }, [stationActive, pollAndAutoPrint]);

  const refresh = async () => {
    const [p, d] = await Promise.all([neonDb.getPickingList(), neonDb.getDeliveryBoard()]);
    setPicking(p); setBoard(d);
  };
  useEffect(() => { refresh(); }, []);
  useEffect(() => { if (tab === 'refusals') neonDb.getAllRefusals().then(setRefusals); }, [tab]);

  // Packing-bench keyboard shortcuts: F2 focuses the scan input, F9 confirms packing.
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'F2') { event.preventDefault(); scanInput.current?.focus(); }
      else if (event.key === 'F9' && active) { event.preventDefault(); confirmPack(false); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [active, scanned]);

  const openOrder = (order: Order) => { setActive(order); setScanned([]); setScan(''); setError(''); };
  const addScan = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || !scan.trim()) return;
    event.preventDefault();
    setScanned(previous => [...previous, scan.trim()]); setScan('');
  };

  const confirmPack = async (override: boolean) => {
    if (!active) return;
    let reason = '';
    if (override) {
      reason = prompt('سبب تجاوز عدم تطابق المسح:') || '';
      if (!reason) { setError('اذكري سبب التجاوز.'); return; }
    }
    const result = await neonDb.confirmPacking(active.id, scanned, { override, reason, actor });
    if (!result.success) {
      if (!override && confirm(`${result.error}\nهل تريدين تجاوز المدير؟`)) { await confirmPack(true); return; }
      setError(result.error || 'تعذر تأكيد التعبئة.');
      return;
    }
    setPrinted(active); setActive(null); setError(''); await refresh();
  };

  const assignCourier = async (order: Order) => {
    const courierName = prompt('اسم المندوب / شركة الشحن:', order.courier_name || '');
    if (courierName === null) return;
    const targetStatus = order.order_status === 'processing' ? 'shipped' : order.order_status;
    const result = await neonDb.updateOrderStatus(order.id, targetStatus, { courierName, actor });
    if (!result.success && result.code === 'PAYMENT_HOLD') {
      const overrideReason = prompt(`${result.error}\nاكتبي سبب التجاوز أو اتركيه فارغًا للإلغاء:`);
      if (overrideReason?.trim()) await neonDb.updateOrderStatus(order.id, 'shipped', { courierName, override: true, overrideReason, actor });
    } else if (!result.success) {
      setError(result.error || 'تعذر التحديث.');
    }
    await refresh();
  };

  const recordRefusal = async (order: Order) => {
    const reasonKey = prompt(`سبب رفض الاستلام (${Object.entries(REASONS).map(([k, v]) => `${k}=${v}`).join(' | ')}):`, 'not_available');
    if (!reasonKey || !REASONS[reasonKey]) { if (reasonKey !== null) alert('اكتبي أحد المفاتيح الموضحة بالضبط.'); return; }
    if (!confirm(`سيتم تسجيل الرفض وإلغاء الطلب #${order.order_number}. متابعة؟`)) return;
    const result = await neonDb.recordDeliveryRefusal(order.id, reasonKey, order.courier_name, actor);
    if (!result.success) { setError(result.error || 'تعذر تسجيل الرفض.'); return; }
    await refresh();
  };

  const loadRefusalHistory = async () => {
    if (!refusalPhone.trim()) return;
    setRefusals(await neonDb.getRefusalHistory(refusalPhone.trim()));
  };

  const grouped = board.reduce<Record<string, Order[]>>((groups, order) => {
    const key = order.courier_name || 'غير محدد';
    (groups[key] ||= []).push(order);
    return groups;
  }, {});

  return <div className="space-y-6 font-cairo">
    {/* Branch Live Auto-Print Station */}
    <div className="rounded-2xl border-2 border-amber-300/80 bg-gradient-to-l from-amber-50 via-white to-white p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-black ${stationActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}`}>
            <Radio className={`w-3.5 h-3.5 ${stationActive ? 'animate-pulse text-emerald-600' : ''}`} />
            <span>{stationActive ? 'محطة الطباعة الفورية تعمل (فحص كل 4.5 ث)' : 'محطة الطباعة التلقائية متوقفة مؤقتاً'}</span>
          </span>
          <span className="text-[11px] font-bold text-slate-600 font-mono" dir="ltr">
            {resolvedPrint.paper_width_mm}×{resolvedPrint.paper_height_mm}mm · {resolvedPrint.template_mode}
          </span>
          {pendingPrintCount > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-amber-500 text-black text-[11px] font-black">
              {pendingPrintCount} طلب في انتظار الطباعة
            </span>
          )}
        </div>
        <p className="text-xs text-slate-600">
          {resolvedPrint.auto_print_enabled
            ? 'عند إتمام أي طلب جديد من العميل سيتم سحب أمر الطباعة وإرساله فوراً لطابعة هذا الجهاز. (شغّل المتصفح بـ --kiosk-printing أو استخدم وكيل الطابعة الصامت على ويندوز).'
            : 'تنبيه: «الطباعة التلقائية» غير مفعلة في تبويب الإعدادات ← يمكنك تفعيلها من هناك أو الضغط على فحص وطباعة يدوياً.'}
        </p>
        {recentPrintedLog.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] font-bold text-slate-500">آخِر ما طُبع:</span>
            {recentPrintedLog.map(item => (
              <span key={item.id} className="px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-[10px] font-mono">
                #{item.order_number} ({item.at})
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={toggleStation}
          className={`px-3.5 py-2 rounded-xl font-black text-xs inline-flex items-center gap-1.5 ${stationActive ? 'bg-slate-900 text-amber-400 hover:bg-slate-800' : 'bg-emerald-600 text-white hover:bg-emerald-500'}`}
        >
          {stationActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          <span>{stationActive ? 'إيقاف المحطة' : 'تشغيل المحطة الفورية'}</span>
        </button>
        <button
          type="button"
          disabled={pollingNow}
          onClick={() => pollAndAutoPrint(true)}
          className={button}
        >
          <RefreshCw className={`w-3.5 h-3.5 inline ms-1 ${pollingNow ? 'animate-spin' : ''}`} />
          <span>سحب وطباعة الطلبات الجديدة</span>
        </button>
      </div>
    </div>

    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex gap-2">
        <button onClick={() => setTab('packing')} className={`${button} ${tab === 'packing' ? 'bg-amber-100 border-amber-300' : ''}`}>شاشة التجهيز والتعبئة</button>
        <button onClick={() => setTab('delivery')} className={`${button} ${tab === 'delivery' ? 'bg-amber-100 border-amber-300' : ''}`}><Truck className="w-4 h-4 inline ms-1" />لوحة الشحن العامة</button>
        <button onClick={() => setTab('refusals')} className={`${button} ${tab === 'refusals' ? 'bg-amber-100 border-amber-300' : ''}`}>سجل رفض الاستلام</button>
      </div>
      {printed && <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2">
        <span className="text-xs text-emerald-800">تم تجهيز الطلب #{printed.order_number}</span>
        <button onClick={() => { printOrderDocument(printed, settings); void neonDb.markOrderPrinted(printed.id, 'printed'); }} className={button}><Printer className="w-3.5 h-3.5 inline ms-1" />طباعة بوليصة الشحن</button>
      </div>}
    </div>
    {error && <p role="alert" className="text-rose-700 text-sm">{error}</p>}

    {tab === 'packing' && <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="space-y-2">
        {!picking.length && <p className="text-slate-500 text-sm">لا توجد طلبات بانتظار التجهيز.</p>}
        {picking.map(order => <button key={order.id} onClick={() => openOrder(order)}
          className={`w-full text-right rounded-xl border p-3 ${active?.id === order.id ? 'border-amber-400 bg-amber-50' : 'border-slate-200 bg-white'}`}>
          <div className="flex justify-between text-sm"><strong>#{order.order_number}</strong><span className="text-slate-500">{order.items?.length || 0} صنف</span></div>
          <p className="text-xs text-slate-500 mt-1">{order.customer_name} · {order.governorate}</p>
        </button>)}
      </div>
      <div className={box}>
        {!active ? <p className="text-slate-500 text-sm">اختاري طلبًا من القائمة لبدء التعبئة.</p> : <div className="space-y-3">
          <h3 className="font-bold flex items-center gap-2"><PackageCheck className="w-4 h-4 text-amber-700" />تعبئة الطلب #{active.order_number}</h3>
          <ul className="text-xs space-y-1">{active.items.map((item: any, index: number) =>
            <li key={index} className="flex justify-between"><span>{item.product?.name_ar}</span><span className="font-outfit">{item.product?.sku || item.product?.id} × {item.quantity}</span></li>)}</ul>
          <input ref={scanInput} autoFocus value={scan} onChange={e => setScan(e.target.value)} onKeyDown={addScan}
            placeholder="امسحي الباركود أو SKU ثم Enter (F2 للتركيز، F9 للتأكيد)" className="w-full p-2 rounded-lg border border-amber-300 text-sm" />
          <div className="flex flex-wrap gap-1">{scanned.map((code, index) => <span key={index} className="px-2 py-1 rounded bg-emerald-50 text-emerald-700 text-[10px] font-outfit border border-emerald-200">{code}</span>)}</div>
          <div className="flex gap-2">
            <button onClick={() => confirmPack(false)} className="flex-1 bg-amber-500 hover:bg-amber-400 text-black p-2.5 rounded-xl font-bold text-sm">تأكيد التعبئة ومطابقة الأصناف</button>
            <button onClick={() => setActive(null)} className={button}>إلغاء</button>
          </div>
        </div>}
      </div>
    </div>}

    {tab === 'delivery' && <div className="space-y-4">
      {Object.entries(grouped).map(([courier, orders]) => <div key={courier} className={box}>
        <h3 className="font-bold text-sm mb-2"><button type="button" className="detail-info-button" onClick={() => openDetails({ title: `شحنات ${courier}`, description: 'الشحنات الحالية المسندة لهذا المندوب. اضغط على الطلب للاطلاع على أصنافه وعنوانه؛ العرض لا يعيّن مندوبًا أو يغيّر الحالة.', rows: orderRows(orders, formatPrice, o => openDetails(orderDetail(o, formatPrice))) })}>{courier} · {orders.length} شحنة</button></h3>
        <div className="space-y-1">{orders.map(order => <div key={order.id} className="flex flex-wrap items-center justify-between gap-2 text-xs border-t border-slate-100 pt-2 mt-2 first:border-0 first:pt-0 first:mt-0">
          <div><InfoButton className="font-bold" details={orderDetail(order, formatPrice)}>#{order.order_number}</InfoButton><span className="text-slate-500 mx-2">{order.customer_name}</span><span className="text-slate-500">{order.governorate}</span></div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                printOrderDocument(order, settings);
                void neonDb.markOrderPrinted(order.id, 'printed');
              }}
              className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold inline-flex items-center gap-1"
              title="طباعة البوليصة والفاتورة"
            >
              <Printer className="w-3 h-3" />
              <span>طباعة</span>
            </button>
            <span className="px-2 py-0.5 rounded bg-slate-100">{order.order_status}</span>
            <button onClick={() => assignCourier(order)} className="text-amber-700 font-bold">تعيين مندوب / شحن</button>
            <button onClick={() => recordRefusal(order)} className="text-rose-700 font-bold">تسجيل رفض استلام</button></div>
        </div>)}</div>
      </div>)}
      {!board.length && <p className="text-slate-500 text-sm">لا توجد شحنات نشطة حاليًا.</p>}
    </div>}

    {tab === 'refusals' && <div className="space-y-4">
      <div className="flex gap-2">
        <input value={refusalPhone} onChange={e => setRefusalPhone(e.target.value)} placeholder="ابحثي برقم هاتف العميل" className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        <button onClick={loadRefusalHistory} className={button}><Search className="w-4 h-4 inline ms-1" />بحث</button>
        <button onClick={() => neonDb.getAllRefusals().then(setRefusals)} className={button}>كل السجلات</button>
      </div>
      <div className={box}>
        {!refusals.length ? <p className="text-slate-500 text-sm">لا توجد حالات رفض مسجلة.</p> : <table className="w-full text-right text-xs">
          <thead className="text-slate-500 border-b border-slate-200"><tr><th className="p-2">التاريخ</th><th className="p-2">الطلب</th><th className="p-2">الهاتف</th><th className="p-2">السبب</th><th className="p-2">المندوب</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{refusals.map(row => <tr key={row.id}>
            <td className="p-2 whitespace-nowrap text-slate-500">{new Date(row.created_at).toLocaleString('ar-EG-u-nu-latn')}</td>
            <td className="p-2 font-outfit">#{row.order_id}</td>
            <td className="p-2 font-outfit">{row.customer_phone}</td>
            <td className="p-2">{REASONS[row.reason] || row.reason}</td>
            <td className="p-2">{row.courier_name || '-'}</td>
          </tr>)}</tbody>
        </table>}
      </div>
    </div>}

    {printed && <div className="hidden print:block" id="fulfillment-label">
      <h1>JOE STORE</h1><p>#{printed.order_number}</p><p>{printed.customer_name}</p><p>{printed.governorate}</p><p>{printed.customer_phone}</p>
    </div>}
    <style>{`@media print{body *{visibility:hidden!important}#fulfillment-label,#fulfillment-label *{visibility:visible!important}
      #fulfillment-label{display:block!important;position:absolute;top:0;right:0;width:10cm;height:15cm;background:white;color:black;padding:5mm;font:14px Arial}}`}</style>
  </div>;
};
