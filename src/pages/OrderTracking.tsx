import React, { useState } from 'react';
import {
  Search,
  Package,
  Truck,
  CheckCircle2,
  Clock,
  MapPin,
  Phone,
  MessageCircle,
  AlertCircle,
  ShieldCheck,
  ChevronRight,
  ChevronLeft,
  Receipt
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useLanguage } from '../context/LanguageContext';
import { Order, OrderStatus } from '../types';
import { generateWhatsAppWebLink } from '../utils/whatsappService';
import { neonDb } from '../services/neonDb';
import { InfoButton, useDetails } from '../components/DetailsDialog';
import { orderDetail, orderStatusNames, orderStatusNamesEn } from '../utils/detailModels';
import { formatDeliveryAddress, normalizeDigits } from '../utils/deliveryAddress';
import { InvoiceModal } from '../components/InvoiceModal';

export const OrderTracking: React.FC = () => {
  const { currentOrder, settings } = useStore();
  const { language, formatPrice, isRTL } = useLanguage();
  const ar = language === 'ar';
  const { openDetails } = useDetails();

  const [searchVal, setSearchVal] = useState(currentOrder?.order_number || '');
  const [searchedOrder, setSearchedOrder] = useState<Order | null>(currentOrder || null);
  const [hasSearched, setHasSearched] = useState(false);
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false), [error, setError] = useState('');
  const [showInvoice, setShowInvoice] = useState(false);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchVal.trim()) return;

    const query = normalizeDigits(searchVal).trim().replace(/^#/, '');
    setLoading(true);setError('');
    try { setSearchedOrder(await neonDb.trackOrder(query,phone)); setHasSearched(true); }
    catch (e:any) { setSearchedOrder(null); setError(e.message||(ar?'تعذر البحث عن الطلب.':'Unable to search for the order.')); }
    finally { setLoading(false); }
  };

  const steps: { key: OrderStatus; title: string; desc: string }[] = ar
    ? [
        { key: 'pending', title: 'تم استلام الطلب', desc: 'جاري مراجعة الطلب مع خدمة العملاء' },
        { key: 'confirmed', title: 'تم التأكيد وتجهيز الفاتورة', desc: 'تم حجز المنتجات ومراجعة بيانات التوصيل' },
        { key: 'processing', title: 'التغليف والفحص النهائي', desc: 'فحص الجهاز واختبار البطارية قبل التغليف' },
        { key: 'shipped', title: 'تم التسليم لشركة الشحن', desc: 'الشحنة بحوزة شركة الشحن والمندوب' },
        { key: 'out_for_delivery', title: 'جاري التوصيل اليوم', desc: 'المندوب في طريقه لعنوانك للتسليم' },
        { key: 'delivered', title: 'تم التوصيل بنجاح', desc: 'تم استلام الجهاز ومطابقة المواصفات' }
      ]
    : [
        { key: 'pending', title: 'Order Received', desc: 'Our customer care team is reviewing your order' },
        { key: 'confirmed', title: 'Confirmed & Invoiced', desc: 'Items reserved and delivery details verified' },
        { key: 'processing', title: 'Inspection & Packing', desc: 'Final device testing and protective packaging' },
        { key: 'shipped', title: 'Handed to Courier', desc: 'Shipment dispatched with delivery partner' },
        { key: 'out_for_delivery', title: 'Out for Delivery Today', desc: 'Courier is on the way to your address' },
        { key: 'delivered', title: 'Delivered Successfully', desc: 'Order received and verified' }
      ];

  const getStepIndex = (status: OrderStatus) => {
    const orderMap: Record<OrderStatus, number> = {
      pending: 0,
      confirmed: 1,
      processing: 2,
      shipped: 3,
      out_for_delivery: 4,
      delivered: 5,
      cancelled: -1
    };
    return orderMap[status] ?? 0;
  };

  const currentStepIdx = searchedOrder ? getStepIndex(searchedOrder.order_status) : 0;

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-8 font-cairo">
      {/* Header & Search Bar */}
      <div className="text-center space-y-4">
        <h1 className="text-2xl sm:text-3xl font-black text-slate-900">
          {ar ? 'تتبع حالة شحنتك المباشرة' : 'Live Order & Shipment Tracking'}
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto">
          {ar ? 'أدخل رقم الطلب ورقم الهاتف المسجل معه لمعرفة حالة الشحنة.' : 'Enter your order number and registered phone number to track your shipment.'}
        </p>

        <form onSubmit={handleSearch} className="max-w-md mx-auto flex flex-wrap items-center rounded-2xl bg-white border border-amber-500/30 overflow-hidden shadow-xl p-1">
          <input
            type="text"
            value={searchVal}
            onChange={(e) => setSearchVal(e.target.value)}
            aria-label={ar ? 'رقم الطلب' : 'Order number'} placeholder={ar ? 'رقم الطلب: JOE-84291' : 'Order No: JOE-84291'} required
            className="w-full bg-transparent px-4 py-2.5 text-xs text-slate-900 placeholder-slate-500 focus:outline-none font-cairo"
          />
          <input aria-label={ar ? 'رقم هاتف الطلب' : 'Order phone number'} required inputMode="tel" value={phone} onChange={e=>setPhone(e.target.value)} placeholder={ar ? 'رقم الهاتف المسجل في الطلب' : 'Phone number used for the order'} className="w-full border-t border-slate-200 px-4 py-3 text-sm bg-white text-slate-900"/>
          <button
            type="submit"
            disabled={loading}
            className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-extrabold text-xs flex items-center gap-1.5 shadow-glow-gold transition-all"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{loading ? (ar ? 'جارٍ البحث…' : 'Searching...') : (ar ? 'بحث' : 'Track')}</span>
          </button>
        </form>
        {error&&<p role="alert" className="text-sm text-rose-700">{error}</p>}
      </div>

      {/* Order Results */}
      {searchedOrder ? (
        <div className="space-y-6">
          {/* Header Card */}
          <div className="p-6 rounded-3xl bg-white border border-amber-500/30 shadow-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-3">
                <InfoButton className="text-base font-black text-slate-900 font-outfit" details={orderDetail(searchedOrder, formatPrice, undefined, language)}>#{searchedOrder.order_number}</InfoButton>
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                  searchedOrder.order_status === 'cancelled'
                    ? 'bg-rose-500/20 text-rose-700 border-rose-500/30'
                    : searchedOrder.order_status === 'delivered'
                    ? 'bg-emerald-500/20 text-emerald-700 border-emerald-500/30'
                    : 'bg-amber-500/20 text-amber-700 border-amber-500/30'
                }`}>
                  {(ar ? orderStatusNames : orderStatusNamesEn)[searchedOrder.order_status] || searchedOrder.order_status}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1">
                {ar ? 'تاريخ التسجيل:' : 'Order Date:'} {new Date(searchedOrder.created_at).toLocaleDateString(ar ? 'ar-EG-u-nu-latn' : 'en-US')} • {ar ? 'العميل:' : 'Customer:'} {searchedOrder.customer_name}
              </p>
              {searchedOrder.order_status === 'cancelled' && (
                <div className="mt-2 p-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-700 text-xs">
                  <strong>{ar ? 'تم إلغاء هذا الطلب:' : 'This order was cancelled:'}</strong> {searchedOrder.cancellation_reason || (ar ? 'بناءً على طلب العميل' : 'Upon customer request')}
                </div>
              )}
            </div>

            <div className={isRTL ? 'text-right sm:text-left' : 'text-left sm:text-right'}>
              <span className="text-xs text-slate-600 block">{ar ? 'الإجمالي المطلوب:' : 'Order Total:'}</span>
              <strong className="text-lg font-black text-amber-700 font-outfit">
                {formatPrice(searchedOrder.total)}
              </strong>
            </div>
          </div>

          {/* Timeline Visualizer */}
          <div className="p-6 rounded-3xl bg-white border border-slate-200 space-y-6">
            <h3 className="font-bold text-sm text-slate-900 border-b border-slate-200 pb-3">
              {ar ? 'مسار وتحديثات الشحنة' : 'Shipment Timeline & Updates'}
            </h3>

            <div className={`space-y-6 relative before:absolute before:inset-y-0 ${isRTL ? 'before:right-4' : 'before:left-4'} before:w-0.5 before:bg-slate-100`}>
              {steps.map((step, idx) => {
                const isPassed = currentStepIdx >= idx;
                const isCurrent = currentStepIdx === idx;

                return (
                  <div key={step.key} className="relative flex items-start gap-4">
                    {/* Step Icon Indicator */}
                    <div className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all shadow-md ${
                      isCurrent
                        ? 'bg-amber-500 text-black shadow-glow-gold ring-4 ring-amber-500/20'
                        : isPassed
                        ? 'bg-emerald-500 text-black'
                        : 'bg-slate-100 text-slate-500 border border-slate-200'
                    }`}>
                      {isPassed ? '✓' : idx + 1}
                    </div>

                    {/* Step Content */}
                    <div className="flex-1 text-xs">
                      <div className="flex items-center gap-2">
                        <strong className={`font-bold ${isCurrent ? 'text-amber-700 text-sm' : isPassed ? 'text-slate-900' : 'text-slate-500'}`}>
                          <button type="button" className="detail-info-button text-start" onClick={() => openDetails({ title: step.title, description: step.desc, facts: [{ label: ar ? 'وضع هذه الخطوة' : 'Stage status', value: searchedOrder.order_status === 'cancelled' ? (ar ? 'الطلب ملغى' : 'Order cancelled') : isCurrent ? (ar ? 'الحالة الحالية للطلب' : 'Current order stage') : isPassed ? (ar ? 'تم تجاوز هذه المرحلة' : 'Stage completed') : (ar ? 'لم يصل الطلب لهذه المرحلة بعد' : 'Pending stage') }, { label: ar ? 'رقم الطلب' : 'Order No.', value: searchedOrder.order_number }, ...(step.key === 'shipped' && searchedOrder.courier_name ? [{ label: ar ? 'شركة الشحن' : 'Carrier', value: searchedOrder.courier_name }] : [])] })}>{step.title}</button>
                        </strong>
                        {isCurrent && (
                          <span className="px-2 py-0.2 rounded bg-amber-500/20 text-amber-700 text-[10px] font-bold animate-pulse">
                            {ar ? 'الحالة الحالية' : 'Current Status'}
                          </span>
                        )}
                      </div>
                      <p className={`mt-0.5 ${isPassed ? 'text-slate-600' : 'text-slate-600'}`}>
                        {step.desc}
                      </p>
                      {step.key === 'shipped' && searchedOrder.courier_name && isPassed && (
                        <div className="mt-1 text-[11px] text-amber-700">
                          {ar ? 'شركة الشحن:' : 'Courier:'} {searchedOrder.courier_name} {searchedOrder.tracking_number && `(${ar ? 'بوليصة:' : 'Waybill:'} ${searchedOrder.tracking_number})`}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Customer & Items Card */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            {/* Delivery address */}
            <div className="p-4 rounded-2xl bg-slate-100 border border-slate-200 space-y-2">
              <span className="font-bold text-slate-600 flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-amber-700" />
                <span>{ar ? 'عنوان التوصيل المسجل:' : 'Registered Delivery Address:'}</span>
              </span>
              <p className="text-slate-900 font-bold">{[searchedOrder.governorate, searchedOrder.city].filter(Boolean).join(' - ')}</p>
              <p className="text-slate-600">{formatDeliveryAddress({ ...searchedOrder, governorate: undefined, city: undefined }, language)}</p>
            </div>

            {/* WhatsApp Contact */}
            <div className="p-4 rounded-2xl bg-slate-100 border border-slate-200 space-y-2 flex flex-col justify-between">
              <div>
                <span className="font-bold text-slate-600 flex items-center gap-1.5">
                  <Phone className="w-4 h-4 text-emerald-700" />
                  <span>{ar ? 'هاتف العميل والواتساب:' : 'Customer Phone & WhatsApp:'}</span>
                </span>
                <p className="text-slate-900 font-outfit font-bold" dir="ltr">{searchedOrder.customer_phone}</p>
                <p className="text-[11px] text-slate-600">{ar ? 'تصلك كافة إشعارات الشحن عبر واتساب' : 'Receive shipment notifications via WhatsApp'}</p>
              </div>

              <a
                href={generateWhatsAppWebLink(
                  settings.store_whatsapp,
                  ar
                    ? `مرحباً متجر JOE Store، أود الاستفسار عن موعد وصول طلبي رقم #${searchedOrder.order_number}`
                    : `Hello JOE Store, I would like to inquire about delivery time for order #${searchedOrder.order_number}`
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 py-2 px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-700 border border-emerald-500/40 text-[11px] font-bold flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>{ar ? 'الاستفسار عن الشحنة عبر واتساب' : 'Ask About Shipment via WhatsApp'}</span>
              </a>
            </div>
          </div>

          {/* Cancellation Request Section */}
          {searchedOrder.order_status !== 'cancelled' && searchedOrder.order_status !== 'delivered' && (
            <div className="p-4 sm:p-5 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
              <div className="space-y-1">
                <span className="font-bold text-rose-700 text-sm flex items-center gap-1.5 font-cairo">
                  <span>{ar ? 'هل ترغب في إلغاء هذا الطلب أو تعديله؟' : 'Need to cancel or modify this order?'}</span>
                </span>
                <p className="text-[11px] text-slate-600 font-cairo">
                  {ar
                    ? 'يمكنك التواصل مباشرة مع خدمة عملاء JOE Store عبر واتساب لطلب إلغاء الأوردر أو استبدال أي صنف قبل شحنه.'
                    : 'Contact JOE Store customer care on WhatsApp to request cancellation or item changes before dispatch.'}
                </p>
              </div>

              <a
                href={generateWhatsAppWebLink(
                  settings.store_whatsapp,
                  ar
                    ? `مرحباً متجر JOE Store بالمنصورة، أود تقديم طلب لإلغاء طلبي رقم #${searchedOrder.order_number} لسبب: `
                    : `Hello JOE Store Mansoura, I would like to cancel order #${searchedOrder.order_number} because: `
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2 px-4 rounded-xl bg-rose-500 hover:bg-rose-600 text-on-brand font-bold text-xs font-cairo flex items-center gap-2 transition-all flex-shrink-0 shadow-md"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{ar ? 'طلب إلغاء الأوردر عبر واتساب' : 'Request Order Cancellation'}</span>
              </a>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setShowInvoice(true)}
              className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-400 font-extrabold text-xs inline-flex items-center gap-2"
            >
              <Receipt className="w-4 h-4" />
              <span>{ar ? 'عرض الفاتورة الإلكترونية (QR / PDF)' : 'View Electronic Invoice (QR / PDF)'}</span>
            </button>
          </div>
        </div>
      ) : hasSearched ? (
        <div className="p-8 rounded-3xl bg-white border border-slate-200 text-center space-y-3">
          <AlertCircle className="w-10 h-10 text-amber-700 mx-auto" />
          <h3 className="font-bold text-base text-slate-900">{ar ? 'لم يتم العثور على طلب مطابق' : 'No matching order found'}</h3>
          <p className="text-xs text-slate-600 max-w-sm mx-auto">
            {ar
              ? 'تأكد من كتابة رقم الطلب بصورة صحيحة (مثال: JOE-84291) أو رقم هاتفك الذي سجلت به الطلب.'
              : 'Please double-check your order number (e.g. JOE-84291) and the phone number registered on the order.'}
          </p>
        </div>
      ) : null}
      <InvoiceModal
        order={showInvoice ? searchedOrder : null}
        settings={settings}
        onClose={() => setShowInvoice(false)}
      />
    </div>
  );
};
