import React, { useEffect, useState } from 'react';
import { X, Trash2, ShoppingBag, Plus, Minus, Truck, CheckCircle2, Bell, MessageCircle } from 'lucide-react';
import {
  getBrowserNotificationPermission,
  requestCartBrowserNotificationPermission,
} from '../utils/abandonedCartNotifier';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { useLanguage } from '../context/LanguageContext';
import { InfoButton } from './DetailsDialog';
import { productDetail } from '../utils/detailModels';
import { getOptimizedImageUrl, getImageFallbackUrl } from '../utils/imageUrl';
import { ProductWatermark } from './ProductWatermark';
import { ASK_PRICE_WHATSAPP_AR, ASK_PRICE_WHATSAPP_EN } from '../utils/amazonEnricher';
import { generateWhatsAppWebLink } from '../utils/whatsappService';

export const CartDrawer: React.FC = () => {
  const {
    cart,
    isCartOpen,
    setIsCartOpen,
    removeFromCart,
    updateCartQuantity,
    cartSubtotal,
    clearCart,
    navigate,
    currentTab,
    settings
  } = useStore();

  const { t, language, formatPrice, isRTL } = useLanguage();
  const { user: authUser } = useAuth();
  const [showSummary, setShowSummary] = useState(false);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() => getBrowserNotificationPermission());
  const hasCustomerPhone = Boolean(authUser?.phone && authUser.phone.replace(/\D/g, '').length >= 10);

  const totalCount = cart.reduce((s, i) => s + i.quantity, 0);
  const hideAllPrices = settings?.hide_all_prices === true;
  const freeShippingThreshold = settings.free_shipping_threshold ?? 2500;
  const freeShippingEnabled = settings.free_shipping_enabled !== false && freeShippingThreshold > 0;
  const remainingForFreeShipping = freeShippingEnabled ? Math.max(0, freeShippingThreshold - cartSubtotal) : Number.POSITIVE_INFINITY;
  const estimatedShipping = freeShippingEnabled && remainingForFreeShipping === 0 ? 0 : (settings.shipping_fee_default ?? 35);
  const progressPercent = freeShippingEnabled ? Math.min(100, Math.round((cartSubtotal / Math.max(1, freeShippingThreshold)) * 100)) : 0;

  const basketDetails = {
    title: language === 'ar' ? 'تفاصيل قيمة السلة' : 'Basket breakdown',
    description:
      language === 'ar'
        ? 'المجموع الفرعي هو مجموع أسعار القطع × الكميات. رسوم الشحن هنا مبدئية، وتتحدد حسب المحافظة في صفحة إتمام الطلب.'
        : 'Subtotal is the sum of item prices multiplied by quantities. Shipping shown here is provisional; the exact fee depends on your governorate at checkout.',
    facts: [
      { label: language === 'ar' ? 'قيمة المنتجات' : 'Subtotal', value: formatPrice(cartSubtotal) },
      { label: language === 'ar' ? 'الشحن المبدئي' : 'Provisional shipping', value: formatPrice(estimatedShipping) },
      { label: language === 'ar' ? 'الإجمالي المبدئي' : 'Provisional total', value: formatPrice(cartSubtotal + estimatedShipping) },
      ...(freeShippingEnabled ? [{ label: language === 'ar' ? 'حد الشحن المجاني' : 'Free-delivery threshold', value: formatPrice(freeShippingThreshold) }] : [])
    ],
    rows: cart.map((item, i) => ({
      id: String(i),
      label: language === 'ar' ? (item.product.name_ar || item.product.name_en) : (item.product.name_en || item.product.name_ar),
      value: formatPrice(item.product.price * item.quantity),
      facts: [{ label: language === 'ar' ? 'الكمية' : 'Quantity', value: item.quantity }]
    }))
  };

  useEffect(() => {
    if (!isCartOpen) {
      setShowSummary(false);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsCartOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCartOpen, setIsCartOpen]);

  if (!isCartOpen || currentTab === 'checkout' || currentTab === 'admin') return null;

  const positionClass = isRTL
    ? 'md:right-5 md:left-auto'
    : 'md:left-5 md:right-auto';

  return (
    <div
      className={`fixed inset-x-3 bottom-[calc(86px+env(safe-area-inset-bottom))] md:bottom-5 ${positionClass} md:w-[400px] z-50 pointer-events-none flex justify-center md:block`}
    >
      <section
        role="dialog"
        aria-modal="false"
        aria-label={t('cart')}
        data-testid="floating-cart-box"
        className="pointer-events-auto w-full max-w-[420px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-[0_20px_50px_-12px_rgba(15,23,42,0.28)] overflow-hidden text-slate-900 dark:text-slate-100 animate-in fade-in slide-in-from-bottom-4 duration-200 font-cairo"
      >
        {/* Compact Header */}
        <div className="px-3.5 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {cart.length > 0 ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <ShoppingBag className="w-4 h-4 text-amber-700 shrink-0" />
            )}
            <h2 className="font-bold text-xs sm:text-sm text-slate-900 truncate">
              {cart.length > 0
                ? language === 'ar'
                  ? `تمت الإضافة إلى السلة (${totalCount})`
                  : `Added to cart (${totalCount})`
                : t('cart')}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {cart.length > 0 && !hideAllPrices && (
              <InfoButton
                details={basketDetails}
                className="font-outfit font-extrabold text-xs sm:text-sm text-amber-700"
              >
                {formatPrice(cartSubtotal)}
              </InfoButton>
            )}
            <button
              type="button"
              aria-label={language === 'ar' ? 'إغلاق السلة' : 'Close cart'}
              onClick={() => setIsCartOpen(false)}
              className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Slim Free-Shipping Progress */}
        {cart.length > 0 && !hideAllPrices && freeShippingEnabled && (
          <div className="px-3.5 py-1.5 bg-amber-500/10 border-b border-amber-500/20 text-[11px]">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="flex items-center gap-1.5 text-amber-800 font-semibold truncate">
                <Truck className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                {remainingForFreeShipping === 0 ? (
                  <span className="text-emerald-700 font-bold truncate">
                    {language === 'ar' ? 'مبروك! حصلت على شحن مجاني' : 'Free shipping unlocked!'}
                  </span>
                ) : (
                  <span className="truncate">
                    {language === 'ar' ? (
                      <>تبقّى <strong className="font-outfit text-slate-900">{formatPrice(remainingForFreeShipping)}</strong> للشحن المجاني</>
                    ) : (
                      <>Add <strong className="font-outfit text-slate-900">{formatPrice(remainingForFreeShipping)}</strong> for free shipping</>
                    )}
                  </span>
                )}
              </span>
              <span className="text-[10px] text-slate-600 font-outfit shrink-0">{progressPercent}%</span>
            </div>
            <div className="w-full h-1 bg-slate-200/80 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-amber-500 to-emerald-500 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        )}

        {/* Items List / Empty State */}
        {cart.length === 0 ? (
          <div className="p-4 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center border border-slate-200 mx-auto">
              <ShoppingBag className="w-5 h-5 text-slate-400" />
            </div>
            <div className="space-y-1">
              <h3 className="font-bold text-sm text-slate-800">{t('emptyCart')}</h3>
              <p className="text-[11px] text-slate-600 leading-relaxed">{t('emptyCartSub')}</p>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setIsCartOpen(false);
                  navigate('catalog');
                }}
                className="flex-1 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs shadow-glow-gold transition-all"
              >
                {language === 'ar' ? 'تصفح المنتجات' : 'Browse Products'}
              </button>
              <button
                type="button"
                onClick={() => setIsCartOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs border border-slate-200 transition-all"
              >
                {language === 'ar' ? 'استمرار' : 'Continue'}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="max-h-[168px] sm:max-h-[210px] overflow-y-auto px-3.5 divide-y divide-slate-100 dark:divide-slate-800">
              {cart.map((item, idx) => (
                <div key={`${item.product.id}-${item.selected_storage || ''}-${item.selected_color || ''}-${idx}`} className="py-2.5 flex items-center gap-2.5">
                  <div className="relative w-11 h-11 shrink-0 rounded-lg overflow-hidden bg-slate-100 border border-slate-200">
                    <img
                      src={getOptimizedImageUrl(item.product.images[0], 'thumb')}
                      onError={e => {
                        const next = getImageFallbackUrl(e.currentTarget.src, item.product.images[0]);
                        if (next === '/product-placeholder.svg') e.currentTarget.onerror = null;
                        e.currentTarget.src = next;
                      }}
                      alt={language === 'ar' ? (item.product.name_ar || item.product.name_en) : (item.product.name_en || item.product.name_ar)}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                    <ProductWatermark size="xs" />
                  </div>

                  <div className="flex-1 min-w-0">
                    <h4 className="text-xs font-bold text-slate-900 line-clamp-1">
                      <InfoButton details={productDetail(item.product, language, formatPrice, false, hideAllPrices)}>
                        {language === 'ar' ? item.product.name_ar : item.product.name_en}
                      </InfoButton>
                    </h4>
                    <div className="flex items-center flex-wrap gap-x-1.5 text-[11px] text-slate-600 mt-0.5">
                      {item.selected_storage && (
                        <span className="font-outfit font-semibold text-amber-700">{item.selected_storage}</span>
                      )}
                      {item.selected_color && <span>• {item.selected_color}</span>}
                      <span className={hideAllPrices ? 'font-bold text-emerald-700' : 'font-outfit font-bold text-slate-800'}>
                        {hideAllPrices
                          ? (language === 'ar' ? ASK_PRICE_WHATSAPP_AR : ASK_PRICE_WHATSAPP_EN)
                          : formatPrice(item.product.price)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <div className="flex items-center gap-1 bg-slate-100 border border-slate-200 rounded-lg p-0.5">
                      <button
                        type="button"
                        aria-label={language === 'ar' ? 'تقليل الكمية' : 'Decrease quantity'}
                        onClick={() => updateCartQuantity(item.product.id, item.quantity - 1, item.selected_storage, item.selected_color)}
                        className="w-5 h-5 rounded flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-white transition-colors"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="text-xs font-bold px-1 font-outfit text-slate-900 min-w-[16px] text-center">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={language === 'ar' ? 'زيادة الكمية' : 'Increase quantity'}
                        onClick={() => updateCartQuantity(item.product.id, item.quantity + 1, item.selected_storage, item.selected_color)}
                        disabled={item.quantity >= item.product.stock}
                        className="w-5 h-5 rounded flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                        title={item.quantity >= item.product.stock ? (language === 'ar' ? `الحد الأقصى للمخزون (${item.product.stock})` : `Stock limit (${item.product.stock})`) : undefined}
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    <button
                      type="button"
                      aria-label={language === 'ar' ? 'حذف من السلة' : 'Remove from cart'}
                      onClick={() => removeFromCart(item.product.id, item.selected_storage, item.selected_color)}
                      className="text-slate-400 hover:text-rose-700 transition-colors p-1"
                      title={language === 'ar' ? 'حذف من السلة' : 'Remove from cart'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Expandable Cart Breakdown */}
            {showSummary && !hideAllPrices && (
              <div
                data-testid="floating-cart-summary"
                className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700 space-y-1.5 text-[11px]"
              >
                <div className="flex justify-between text-slate-600">
                  <span>{t('subtotal')}</span>
                  <span className="font-outfit font-semibold text-slate-900">{formatPrice(cartSubtotal)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>{t('shippingFee')}</span>
                  <span className="font-outfit">
                    {remainingForFreeShipping === 0 ? (
                      <span className="text-emerald-700 font-bold">{t('freeShipping')}</span>
                    ) : (
                      <span>{formatPrice(estimatedShipping)}</span>
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1.5 border-t border-slate-200 dark:border-slate-700">
                  <span className="font-bold text-xs text-slate-900">
                    {t('total')}: <span className="font-outfit text-amber-700">{formatPrice(cartSubtotal + estimatedShipping)}</span>
                  </span>
                  <button
                    type="button"
                    onClick={clearCart}
                    className="text-[11px] font-bold text-rose-700 hover:underline"
                  >
                    {language === 'ar' ? 'إفراغ السلة' : 'Clear cart'}
                  </button>
                </div>
              </div>
            )}

            {/* Opt-in Browser Notification for anonymous shoppers without a phone number */}
            {!hasCustomerPhone && notifPerm === 'default' && (
              <div className="px-3.5 py-2 bg-amber-50/80 dark:bg-amber-950/30 border-t border-amber-200/70 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-amber-900 dark:text-amber-200 font-semibold flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5 shrink-0" />
                  {language === 'ar' ? 'نذكّرك بسلتك بإشعار متصفح؟' : 'Remind you via browser notification?'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void requestCartBrowserNotificationPermission().then(p => setNotifPerm(p));
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold shrink-0"
                >
                  {language === 'ar' ? 'تفعيل' : 'Enable'}
                </button>
              </div>
            )}

            {/* Compact Footer Actions */}
            <div className="px-3.5 py-2.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
              {hideAllPrices ? (
                <a
                  href={generateWhatsAppWebLink(
                    settings?.store_whatsapp || '201554826209',
                    language === 'ar'
                      ? `أهلاً، عاوز أسأل عن أسعار المنتجات دي في سلتي:\n${cart.map(i => `- ${i.product.name_ar} (×${i.quantity})`).join('\n')}`
                      : `Hi, I'd like to ask about prices for items in my cart:\n${cart.map(i => `- ${i.product.name_en || i.product.name_ar} (×${i.quantity})`).join('\n')}`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>{language === 'ar' ? ASK_PRICE_WHATSAPP_AR : ASK_PRICE_WHATSAPP_EN}</span>
                </a>
              ) : (
                <>
                  <button
                    type="button"
                    data-testid="floating-cart-checkout"
                    onClick={() => {
                      setIsCartOpen(false);
                      navigate('checkout');
                    }}
                    className="flex-1 py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-glow-gold active:scale-95 transition-all"
                  >
                    <span>{language === 'ar' ? 'إتمام الطلب' : 'Checkout'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="floating-cart-preview"
                    aria-expanded={showSummary}
                    onClick={() => setShowSummary(prev => !prev)}
                    className={`py-2 px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1 transition-all ${
                      showSummary
                        ? 'border-amber-500 bg-amber-50 text-amber-800'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <ShoppingBag className="w-3.5 h-3.5" />
                    <span>{language === 'ar' ? 'معاينة السلة' : 'Preview'}</span>
                  </button>
                </>
              )}

              <button
                type="button"
                data-testid="floating-cart-continue"
                onClick={() => setIsCartOpen(false)}
                className="py-2 px-3 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-all"
              >
                {language === 'ar' ? 'استمرار' : 'Continue'}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
