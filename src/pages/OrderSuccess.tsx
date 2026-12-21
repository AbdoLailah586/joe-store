import { formatDeliveryAddress } from '../utils/deliveryAddress';
import { getOptimizedImageUrl, getImageFallbackUrl } from '../utils/imageUrl';
import React from 'react';
import {
  CheckCircle,
  MessageCircle,
  Package,
  Truck,
  ArrowLeft,
  ArrowRight,
  Copy,
  Check,
  Clock,
  MapPin,
  Receipt,
  Coins
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { InfoButton } from '../components/DetailsDialog';
import { orderDetail, productDetail } from '../utils/detailModels';
import { generateWhatsAppWebLink, buildOrderConfirmationMessage } from '../utils/whatsappService';
import { InvoiceModal } from '../components/InvoiceModal';
import { initMetaPixel, trackMetaEvent } from '../utils/metaPixel';
import { hasAnalyticsConsent, initGa4, trackGa4Purchase } from '../utils/analytics';
import { neonDb } from '../services/neonDb';

export const OrderSuccess: React.FC = () => {
  const { currentOrder, navigate, settings, clearCart } = useStore();
  const { user } = useAuth();
  const { t, formatPrice, language, isRTL } = useLanguage();
  const ar = language === 'ar';
  const [copied, setCopied] = React.useState(false);
  const [showInvoice, setShowInvoice] = React.useState(false);
  const [retryingMethod, setRetryingMethod] = React.useState<'credit_card' | 'vodafone_cash' | null>(null);
  const [retryError, setRetryError] = React.useState('');
  const gateway = settings.payment_gateway_public;

  const searchParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const gatewayStatus = searchParams?.get('payment') || '';
  const queryOrderNumber = searchParams?.get('order') || '';

  const fallbackOrder = React.useMemo(() => {
    if (currentOrder || typeof window === 'undefined') return null;
    try {
      const raw = window.sessionStorage.getItem('joe_last_order');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (queryOrderNumber && parsed?.order_number && parsed.order_number !== queryOrderNumber) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }, [currentOrder, queryOrderNumber]);

  const activeOrder = currentOrder || fallbackOrder;
  const orderNumber = activeOrder?.order_number || queryOrderNumber;

  React.useEffect(() => {
    if (gatewayStatus !== 'paid' || !orderNumber || typeof window === 'undefined') return;
    try {
      clearCart();
      window.sessionStorage.removeItem('joe_checkout_attempt_map');
    } catch {}
    if (!hasAnalyticsConsent()) return;
    const metaEnabled = settings.meta_pixel_enabled !== false && Boolean(settings.meta_pixel_id);
    if (!metaEnabled && !settings.ga4_measurement_id) return;
    const guardKey = `joe_purchase_tracked_${orderNumber}`;
    try {
      if (window.sessionStorage.getItem(guardKey) === '1') return;
      window.sessionStorage.setItem(guardKey, '1');
    } catch {}

    if (metaEnabled && initMetaPixel(settings.meta_pixel_id)) {
      const items = Array.isArray(activeOrder?.items) ? activeOrder.items : [];
      trackMetaEvent(
        'Purchase',
        {
          value: Number(activeOrder?.total || 0),
          currency: 'EGP',
          content_ids: items.map((i: any) => i?.product?.id).filter(Boolean),
          content_type: 'product',
          num_items: items.reduce((sum: number, i: any) => sum + Number(i?.quantity || 0), 0)
        },
        orderNumber
      );
    }
    if (activeOrder && settings.ga4_measurement_id) {
      initGa4(settings.ga4_measurement_id);
      trackGa4Purchase(activeOrder);
    }
  }, [gatewayStatus, orderNumber, activeOrder, settings.meta_pixel_id, settings.meta_pixel_enabled, settings.ga4_measurement_id]);

  if (!activeOrder && !queryOrderNumber) {
    return (
      <div className="max-w-md mx-auto my-16 p-8 rounded-3xl bg-white border border-slate-200 text-center space-y-4">
        <h2 className="text-xl font-bold text-slate-900 font-cairo">{ar ? 'لا يوجد طلب حالي' : 'No Active Order'}</h2>
        <button
          onClick={() => navigate('home')}
          className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs"
        >
          {ar ? 'العودة للتسوق' : 'Back to Shop'}
        </button>
      </div>
    );
  }

  const handleCopyOrderNumber = () => {
    navigator.clipboard.writeText(orderNumber);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const whatsappText = activeOrder
    ? buildOrderConfirmationMessage(activeOrder, settings)
    : (ar ? `مرحباً JOE Store، أتابع حالة طلبي رقم #${orderNumber}` : `Hello JOE Store, following up on my order #${orderNumber}`);
  const whatsappUrl = generateWhatsAppWebLink(
    activeOrder?.customer_whatsapp || activeOrder?.customer_phone || settings.store_whatsapp,
    whatsappText
  );

  const handleRetryPayment = async (method: 'credit_card' | 'vodafone_cash') => {
    if (!orderNumber || retryingMethod) return;
    setRetryError('');
    setRetryingMethod(method);
    try {
      const res = await neonDb.retryOrderPayment(orderNumber, activeOrder?.customer_phone || user?.phone, method);
      if (res?.already_paid && typeof window !== 'undefined') {
        window.location.assign(`/order-success?order=${encodeURIComponent(orderNumber)}&payment=paid`);
        return;
      }
      if (res?.checkout_url && typeof window !== 'undefined') {
        window.location.assign(res.checkout_url);
        return;
      }
      setRetryError(res?.error || (ar ? 'تعذر إعادة فتح صفحة الدفع حالياً. حاول بعد قليل.' : 'Could not reopen payment page right now.'));
    } catch (err: any) {
      setRetryError(err?.message || (ar ? 'تعذر إعادة فتح صفحة الدفع.' : 'Could not reopen payment page.'));
    } finally {
      setRetryingMethod(null);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-12 space-y-8 text-center font-cairo">
      {/* 1. Celebratory Success Icon & Title */}
      <div className="space-y-3">
        <div
          className={`w-20 h-20 rounded-full text-white flex items-center justify-center mx-auto shadow-2xl ${
            gatewayStatus === 'failed' || gatewayStatus === 'unverified'
              ? 'bg-gradient-to-tr from-amber-500 to-rose-500 shadow-rose-500/30'
              : gatewayStatus === 'pending'
                ? 'bg-gradient-to-tr from-amber-500 to-yellow-400 shadow-amber-500/30'
                : 'bg-gradient-to-tr from-emerald-500 to-teal-400 shadow-emerald-500/30 animate-bounce'
          }`}
        >
          {gatewayStatus === 'pending' ? <Clock className="w-10 h-10" /> : <CheckCircle className="w-10 h-10" />}
        </div>
        <h1 className="text-2xl sm:text-4xl font-black text-slate-900">
          {gatewayStatus === 'paid'
            ? (ar ? 'تم تأكيد الطلب والدفع الإلكتروني بنجاح!' : 'Order & Online Payment Confirmed!')
            : gatewayStatus === 'pending'
              ? (ar ? 'جاري انتظار تأكيد عملية الدفع' : 'Payment Confirmation Pending')
              : gatewayStatus === 'failed' || gatewayStatus === 'unverified'
                ? (ar ? 'تم تسجيل الطلب وبانتظار إتمام الدفع' : 'Order Saved — Awaiting Payment Completion')
                : t('orderPlacedSuccess')}
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 max-w-lg mx-auto leading-relaxed">
          {gatewayStatus === 'paid' ? (
            ar
              ? <>شكراً لاختيارك <strong>JOE Store</strong>! تم توثيق عملية الدفع الإلكتروني وجاري تجهيز شحنتك.</>
              : <>Thank you for choosing <strong>JOE Store</strong>! Your online payment is verified and we are preparing your shipment.</>
          ) : gatewayStatus === 'pending' ? (
            ar
              ? <>عملية الدفع للطلب <strong>#{orderNumber}</strong> قيد التأكيد من البنك أو المحفظة الإلكترونية حالياً. لا تقم بالدفع مرتين — سيتم تأكيد الطلب وخصم المخزون تلقائياً فور وصول إشعار الدفع.</>
              : <>Payment for order <strong>#{orderNumber}</strong> is awaiting confirmation from your bank or wallet. Please do not pay twice — your order will be confirmed automatically once verified.</>
          ) : gatewayStatus === 'failed' || gatewayStatus === 'unverified' ? (
            ar
              ? <>لم يكتمل الدفع الإلكتروني للطلب <strong>#{orderNumber}</strong>، ولم يتم تأكيد الطلب أو خصم أي كميات من المخزون بعد. يمكنك إعادة المحاولة مباشرة عبر Paymob.</>
              : <>Online payment for <strong>#{orderNumber}</strong> did not complete — no order was confirmed and no inventory was deducted. Retry securely via Paymob below.</>
          ) : (
            ar
              ? <>شكراً لاختيارك متجر <strong>JOE Store</strong>! تم تسجيل طلبك بنجاح وجاري تجهيزه وتسليمه لشركة التوصيل.</>
              : <>Thank you for choosing <strong>JOE Store</strong>! Your order has been placed and is being prepared for delivery.</>
          )}
        </p>

        {(gatewayStatus === 'failed' || gatewayStatus === 'unverified') && (gateway?.methods?.card || gateway?.methods?.wallet) && (
          <div className="max-w-md mx-auto p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-3">
            <p className="text-xs font-bold text-amber-900">
              {ar ? 'أعد محاولة الدفع لنفس الطلب عبر Paymob:' : 'Retry payment for this order via Paymob:'}
            </p>
            <div className="flex flex-wrap gap-2 justify-center">
              {gateway?.methods?.card && (
                <button
                  type="button"
                  disabled={Boolean(retryingMethod)}
                  onClick={() => handleRetryPayment('credit_card')}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold disabled:opacity-50"
                >
                  {retryingMethod === 'credit_card' ? (ar ? 'جاري التحويل...' : 'Redirecting...') : (ar ? 'إعادة الدفع بالبطاقة' : 'Retry with Card')}
                </button>
              )}
              {gateway?.methods?.wallet && (
                <button
                  type="button"
                  disabled={Boolean(retryingMethod)}
                  onClick={() => handleRetryPayment('vodafone_cash')}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold disabled:opacity-50"
                >
                  {retryingMethod === 'vodafone_cash' ? (ar ? 'جاري التحويل...' : 'Redirecting...') : (ar ? 'إعادة الدفع بالمحفظة' : 'Retry with Wallet')}
                </button>
              )}
            </div>
            {retryError && <p className="text-[11px] font-bold text-rose-700">{retryError}</p>}
          </div>
        )}

        {gatewayStatus === 'paid' && (
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
            {ar ? '✓ تم التحقق من الدفع الإلكتروني وحماية المعاملة' : '✓ Online payment verified & secured'}
          </div>
        )}

        {user && (
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold">
            {ar ? `✓ تم ربط الطلب وتوثيق بياناتك بحسابك (${user.name}) لمتابعته في أي وقت` : `✓ Order linked to your account (${user.name}) for anytime tracking`}
          </div>
        )}

        {/* Order Number Badge */}
        <div className="inline-flex items-center gap-3 px-5 py-2.5 rounded-2xl bg-white border border-amber-500/40 text-amber-700 shadow-md">
          <span className="text-xs text-slate-600 font-semibold">{t('orderNumber')}:</span>
          {activeOrder ? (
            <InfoButton className="text-base font-black font-outfit text-slate-900" details={orderDetail(activeOrder, formatPrice, undefined, language)}>#{orderNumber}</InfoButton>
          ) : (
            <span className="text-base font-black font-outfit text-slate-900">#{orderNumber}</span>
          )}
          <button
            onClick={handleCopyOrderNumber}
            className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900"
            title={ar ? 'نسخ رقم الطلب' : 'Copy Order Number'}
          >
            {copied ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* 2. WhatsApp Notification Callout Box */}
      <div className={`p-6 rounded-3xl bg-gradient-to-r from-emerald-50/80 to-teal-50/80 border border-emerald-500/30 ${isRTL ? 'text-right' : 'text-left'} space-y-4 shadow-sm`}>
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-2xl bg-emerald-500/20 text-emerald-700 border border-emerald-500/30 flex-shrink-0">
            <MessageCircle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-bold text-sm text-emerald-800">
              {ar ? 'إشعار واتساب فوري لطلبك (WhatsApp Receipt)' : 'Instant WhatsApp Receipt & Order Updates'}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {activeOrder?.customer_whatsapp || activeOrder?.customer_phone ? (
                ar
                  ? <>تم تسجيل إشعار <strong>الواتساب</strong> على هاتفك (<strong>{activeOrder.customer_whatsapp || activeOrder.customer_phone}</strong>) وإبلاغ فريق المبيعات لتأكيد الطلب ومتابعة الشحن.</>
                  : <>WhatsApp notifications are linked to your phone (<strong dir="ltr">{activeOrder.customer_whatsapp || activeOrder.customer_phone}</strong>) for order confirmation and shipping updates.</>
              ) : (
                ar
                  ? <>يمكنك فتح محادثة واتساب مباشرة مع فريق JOE Store لمتابعة طلبك رقم <strong>#{orderNumber}</strong>.</>
                  : <>Start a direct WhatsApp chat with JOE Store team to follow up on order <strong>#{orderNumber}</strong>.</>
              )}
            </p>
          </div>
        </div>

        <div className="pt-2 flex flex-col sm:flex-row gap-3 items-center justify-between border-t border-emerald-500/20">
          <span className="text-[11px] text-emerald-800">
            {ar ? 'هل ترغب في فتح محادثة الواتساب مع متجر JOE Store الآن للتواصل مع الدعم الفني؟' : 'Would you like to open a WhatsApp chat with JOE Store support now?'}
          </span>
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md transition-all active:scale-95"
          >
            <MessageCircle className="w-4 h-4" />
            <span>{ar ? 'فتح المحادثة على واتساب' : 'Open Chat on WhatsApp'}</span>
          </a>
        </div>
      </div>

      {/* 3. Order Details Summary Card */}
      {activeOrder && (
      <div className={`p-6 rounded-3xl bg-white border border-slate-200 ${isRTL ? 'text-right' : 'text-left'} space-y-5`}>
        <h3 className="font-bold text-sm text-slate-900 border-b border-slate-200 pb-3 flex items-center justify-between">
          <span>{ar ? 'تفاصيل الطلب والمنتجات' : 'Order Items & Summary'}</span>
          <span className="text-xs text-amber-700 font-outfit">{ar ? `${activeOrder.items.length} أصناف` : `${activeOrder.items.length} item(s)`}</span>
        </h3>

        <div className="space-y-3 divide-y divide-slate-200">
          {activeOrder.items.map((item: any, idx: number) => (
            <div key={idx} className="pt-2 flex items-center justify-between gap-4 text-xs">
              <div className="flex items-center gap-3">
                <img
                  src={getOptimizedImageUrl(item.product.images[0], 'thumb')}
                  onError={e => {
                    const next = getImageFallbackUrl(e.currentTarget.src, item.product.images[0]);
                    if (next === '/product-placeholder.svg') e.currentTarget.onerror = null;
                    e.currentTarget.src = next;
                  }}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="w-12 h-12 rounded-xl object-cover bg-slate-100 border border-slate-200"
                />
                <div>
                  <h4 className="font-bold text-slate-900">{ar ? (item.product.name_ar || item.product.name_en) : (item.product.name_en || item.product.name_ar)}</h4>
                  <p className="text-[11px] text-slate-600">
                    {[
                      item.selected_storage || item.product.storage,
                      item.selected_color || (ar ? item.product.color_ar : (item.product.color_en || item.product.color_ar))
                    ].filter(Boolean).join(' • ')} × {item.quantity}
                  </p>
                </div>
              </div>
              <span className="font-bold text-amber-700 font-outfit">
                {formatPrice(item.product.price * item.quantity)}
              </span>
            </div>
          ))}
        </div>

        {/* Pricing Summary */}
        <div className="space-y-1.5 pt-4 border-t border-slate-200 text-xs">
          <div className="flex justify-between text-slate-600">
            <span>{ar ? 'المجموع الفرعي:' : 'Subtotal:'}</span>
            <span className="font-outfit text-slate-900">{formatPrice(activeOrder.subtotal)}</span>
          </div>
          {Number(activeOrder.discount || 0) > 0 && (
            <div className="flex justify-between text-emerald-700">
              <span>{ar ? 'الخصم:' : 'Discount:'}</span>
              <span className="font-outfit">-{formatPrice(activeOrder.discount)}</span>
            </div>
          )}
          {Number(activeOrder.points_discount || 0) > 0 && (
            <div className="flex justify-between text-amber-700 font-bold">
              <span>{ar ? `خصم النقاط (${Number(activeOrder.points_redeemed || 0)} نقطة):` : `Points Discount (${Number(activeOrder.points_redeemed || 0)} pts):`}</span>
              <span className="font-outfit">-{formatPrice(Number(activeOrder.points_discount))}</span>
            </div>
          )}
          {Number(activeOrder.points_earned || 0) > 0 && (
            <div className="flex justify-between items-center p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
              <span className="flex items-center gap-1.5">
                <Coins className="w-4 h-4 text-emerald-600" />
                <span>{ar ? 'نقاط المكافأة المكتسبة من الطلب:' : 'Loyalty Points Earned:'}</span>
              </span>
              <span className="font-outfit">+{activeOrder.points_earned} {ar ? 'نقطة' : 'pts'}</span>
            </div>
          )}
          <div className="flex justify-between text-slate-600">
            <span>{ar ? `الشحن والتوصيل (${activeOrder.governorate}):` : `Shipping (${activeOrder.governorate}):`}</span>
            <span className="font-outfit text-slate-900">
              {activeOrder.shipping_fee === 0 ? (ar ? 'مجاني' : 'Free') : formatPrice(activeOrder.shipping_fee)}
            </span>
          </div>
          <div className="flex justify-between text-sm font-black text-slate-900 pt-2 border-t border-slate-200">
            <span>{ar ? 'المبلغ الإجمالي المطلوب:' : 'Order Total:'}</span>
            <InfoButton className="font-outfit text-amber-700 text-lg" details={orderDetail(activeOrder, formatPrice, undefined, language)}>{formatPrice(activeOrder.total)}</InfoButton>
          </div>
          {activeOrder.payment_scope === 'deposit' && Number(activeOrder.deposit_amount || 0) > 0 && (
            <>
              <div className="flex justify-between text-emerald-700 font-bold pt-1">
                <span>{ar ? 'العربون المبدئي المطلوب الآن:' : 'Initial Deposit Required Now:'}</span>
                <span className="font-outfit">{formatPrice(Number(activeOrder.deposit_amount))}</span>
              </div>
              <div className="flex justify-between text-slate-700 font-bold">
                <span>{ar ? 'المتبقي عند الاستلام للمندوب:' : 'Balance Due on Delivery:'}</span>
                <span className="font-outfit">{formatPrice(Number(activeOrder.remaining_amount ?? Math.max(0, activeOrder.total - Number(activeOrder.deposit_amount))))}</span>
              </div>
            </>
          )}
        </div>

        {/* Delivery Address & Payment */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-200 text-xs">
          <div className="p-3 rounded-xl bg-slate-100 border border-slate-200 space-y-1">
            <span className="text-slate-600 block text-[11px]">{ar ? 'عنوان التوصيل:' : 'Delivery Address:'}</span>
            <strong className="text-slate-900 block">
              {[activeOrder.governorate, activeOrder.city].filter(Boolean).join(' - ')}
            </strong>
            <p className="text-[11px] text-slate-600">{formatDeliveryAddress({ ...activeOrder, governorate: undefined, city: undefined }, language)}</p>
            {activeOrder.google_maps_url && (
              <a
                href={activeOrder.google_maps_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-amber-700 font-bold hover:underline pt-1"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>{ar ? 'عرض الموقع على خرائط Google' : 'View Location on Google Maps'}</span>
              </a>
            )}
          </div>

          <div className="p-3 rounded-xl bg-slate-100 border border-slate-200 space-y-1">
            <span className="text-slate-600 block text-[11px]">{ar ? 'طريقة الدفع المحددة:' : 'Selected Payment Method:'}</span>
            <strong className="text-slate-900 block">
              {ar
                ? (activeOrder.payment_method === 'cod'
                    ? 'الدفع عند الاستلام (COD)'
                    : activeOrder.payment_method === 'instapay'
                      ? 'InstaPay'
                      : activeOrder.payment_method === 'vodafone_cash'
                        ? 'Vodafone Cash'
                        : 'بطاقة بنكية أونلاين')
                : (activeOrder.payment_method === 'cod'
                    ? 'Cash on Delivery (COD)'
                    : activeOrder.payment_method === 'instapay'
                      ? 'InstaPay'
                      : activeOrder.payment_method === 'vodafone_cash'
                        ? 'Vodafone Cash'
                        : 'Online Card Payment')}
            </strong>
            <span className="text-[10px] text-emerald-700">
              {gatewayStatus === 'paid' || activeOrder.payment_status === 'paid'
                ? (ar ? '✓ مدفوع إلكترونياً وموثق' : '✓ Paid online & verified')
                : activeOrder.payment_method === 'cod'
                  ? (ar ? '✓ يحق لك المعاينة قبل الدفع' : '✓ Inspect before paying allowed')
                  : (ar ? '✓ تم تسجيل بيانات العملية' : '✓ Transaction details recorded')}
            </span>
          </div>
        </div>
      </div>
      )}

      {/* 4. Action Buttons */}
      <div className="flex flex-col sm:flex-row gap-3 justify-center pt-4">
        {activeOrder && (
          <button
            type="button"
            onClick={() => setShowInvoice(true)}
            className="px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-400 font-extrabold text-xs inline-flex items-center justify-center gap-2 transition-all"
          >
            <Receipt className="w-4 h-4" />
            <span>{ar ? 'عرض الفاتورة الإلكترونية (QR / PDF)' : 'View Electronic Invoice (QR / PDF)'}</span>
          </button>
        )}

        <button
          onClick={() => navigate('track-order')}
          className="px-8 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-extrabold text-xs shadow-glow-gold transition-all"
        >
          {t('trackLive')}
        </button>

        <button
          onClick={() => navigate('home')}
          className="px-6 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 text-xs font-bold"
        >
          {t('backToHome')}
        </button>
      </div>

      <InvoiceModal
        order={showInvoice ? activeOrder : null}
        settings={settings}
        onClose={() => setShowInvoice(false)}
      />
    </div>
  );
};
