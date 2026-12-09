import React, { useEffect } from 'react';
import { X, Trash2, ShoppingBag, ArrowRight, ArrowLeft, Plus, Minus, Truck } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useLanguage } from '../context/LanguageContext';
import { InfoButton } from './DetailsDialog';
import { productDetail } from '../utils/detailModels';
import { getOptimizedImageUrl, getImageFallbackUrl } from '../utils/imageUrl';
import { ProductWatermark } from './ProductWatermark';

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
    settings
  } = useStore();

  const { t, language, formatPrice, isRTL } = useLanguage();
  const estimatedShipping = cartSubtotal >= (settings.free_shipping_threshold ?? 2500) ? 0 : (settings.shipping_fee_default ?? 35);
  const basketDetails = { title: language === 'ar' ? 'تفاصيل قيمة السلة' : 'Basket breakdown', description: language === 'ar' ? 'المجموع الفرعي هو مجموع أسعار القطع × الكميات. رسوم الشحن هنا مبدئية، وتتحدد حسب المحافظة في صفحة إتمام الطلب.' : 'Subtotal is the sum of item prices multiplied by quantities. Shipping shown here is provisional; the exact fee depends on your governorate at checkout.', facts: [{ label: language === 'ar' ? 'قيمة المنتجات' : 'Subtotal', value: formatPrice(cartSubtotal) }, { label: language === 'ar' ? 'الشحن المبدئي' : 'Provisional shipping', value: formatPrice(estimatedShipping) }, { label: language === 'ar' ? 'الإجمالي المبدئي' : 'Provisional total', value: formatPrice(cartSubtotal + estimatedShipping) }, { label: language === 'ar' ? 'حد الشحن المجاني' : 'Free-delivery threshold', value: formatPrice(settings.free_shipping_threshold ?? 2500) }], rows: cart.map((item, i) => ({ id: String(i), label: item.product.name_ar, value: formatPrice(item.product.price * item.quantity), facts: [{ label: language === 'ar' ? 'الكمية' : 'Quantity', value: item.quantity }] })) };

  useEffect(() => {
    if (!isCartOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsCartOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCartOpen, setIsCartOpen]);

  if (!isCartOpen) return null;

  const freeShippingThreshold = settings.free_shipping_threshold ?? 2500;
  const progressPercent = Math.min(100, Math.round((cartSubtotal / freeShippingThreshold) * 100));
  const remainingForFreeShipping = Math.max(0, freeShippingThreshold - cartSubtotal);

  return (
    <div className="fixed inset-0 z-50 overflow-hidden">
      {/* Backdrop */}
      <div
        aria-label="إغلاق" onClick={() => setIsCartOpen(false)}
        className="absolute inset-0 bg-black/75 backdrop-blur-sm transition-opacity"
      />

      <div className={`fixed inset-y-0 ${isRTL ? 'left-0' : 'right-0'} max-w-full flex pl-0`}>
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('cart')}
          className="w-screen max-w-md bg-white dark:bg-slate-900 border-r border-amber-500/20 shadow-2xl flex flex-col justify-between text-slate-900 dark:text-slate-100"
        >

          {/* Header */}
          <div className="p-4 bg-white border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-5 h-5 text-amber-700" />
              <h2 className="font-bold text-base font-cairo text-slate-900">
                {t('cart')} ({cart.reduce((s, i) => s + i.quantity, 0)})
              </h2>
            </div>
            <button
              aria-label="إغلاق" onClick={() => setIsCartOpen(false)}
              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-100 text-slate-600 hover:text-slate-900"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Free Shipping Progress Indicator */}
          <div className="px-4 py-3 bg-amber-500/10 border-b border-amber-500/20 text-xs">
            <div className="flex items-center justify-between font-cairo mb-1.5">
              <span className="flex items-center gap-1.5 text-amber-700 font-semibold">
                <Truck className="w-4 h-4 text-amber-700" />
                {remainingForFreeShipping === 0 ? (
                  <span className="text-emerald-700 font-bold">
                    {language === 'ar' ? 'مبروك! حصلت على شحن مجاني لطلبك' : 'Congrats! Free shipping unlocked'}
                  </span>
                ) : (
                  <span>
                    {language === 'ar' ? (
                      <>تبقّى <strong className="text-slate-900 font-outfit">{formatPrice(remainingForFreeShipping)}</strong> للحصول على شحن مجاني</>
                    ) : (
                      <>Add <strong className="text-slate-900 font-outfit">{formatPrice(remainingForFreeShipping)}</strong> for free shipping</>
                    )}
                  </span>
                )}
              </span>
              <span className="text-slate-600 font-outfit">{progressPercent}%</span>
            </div>
            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {/* Cart Items List */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 divide-y divide-slate-200">
            {cart.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-4">
                <div className="w-20 h-20 rounded-full bg-slate-100 flex items-center justify-center border border-slate-200">
                  <ShoppingBag className="w-9 h-9 text-slate-400" />
                </div>
                <h3 className="font-bold text-base text-slate-800 font-cairo">{t('emptyCart')}</h3>
                <p className="text-xs text-slate-600 max-w-xs leading-relaxed font-cairo">
                  {t('emptyCartSub')}
                </p>
                <button
                  onClick={() => {
                    setIsCartOpen(false);
                    navigate('catalog');
                  }}
                  className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs shadow-glow-gold transition-all"
                >
                  {language === 'ar' ? 'استكشف المنتجات الآن' : 'Explore Products Now'}
                </button>
              </div>
            ) : (
              cart.map((item, idx) => (
                <div key={`${item.product.id}-${idx}`} className="pt-3 flex gap-3 items-center">
                  <div className="relative w-16 h-16 flex-shrink-0 rounded-xl overflow-hidden bg-slate-100 border border-slate-200">
                    <img
                      src={getOptimizedImageUrl(item.product.images[0], 'thumb')}
                      onError={e => {
                        const next = getImageFallbackUrl(e.currentTarget.src, item.product.images[0]);
                        if (next === '/product-placeholder.svg') e.currentTarget.onerror = null;
                        e.currentTarget.src = next;
                      }}
                      alt={item.product.name_ar}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                    <ProductWatermark size="xs" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="text-xs font-bold text-slate-900 line-clamp-1">
                      <InfoButton details={productDetail(item.product, language, formatPrice)}>{language === 'ar' ? item.product.name_ar : item.product.name_en}</InfoButton>
                    </h4>

                    {/* Selected Options (Storage & Color) */}
                    <div className="flex items-center gap-2 text-[10px] text-slate-600 mt-0.5">
                      {item.selected_storage && (
                        <span className="font-outfit font-semibold text-amber-700">
                          {item.selected_storage}
                        </span>
                      )}
                      {item.selected_color && (
                        <span>• {item.selected_color}</span>
                      )}
                      {item.product.battery_health && (
                        <span className="text-emerald-700">بطارية {item.product.battery_health}%</span>
                      )}
                    </div>

                    <div className="flex items-center justify-between mt-2">
                      <span className="text-xs font-bold text-amber-700 font-outfit">
                        {formatPrice(item.product.price)}
                      </span>

                      {/* Quantity Controls */}
                      <div className="flex items-center gap-1.5 bg-slate-100 border border-slate-200 rounded-lg p-0.5">
                        <button
                          onClick={() => updateCartQuantity(item.product.id, item.quantity - 1, item.selected_storage, item.selected_color)}
                          className="w-5 h-5 rounded flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="text-xs font-bold px-1.5 font-outfit text-slate-900">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateCartQuantity(item.product.id, item.quantity + 1, item.selected_storage, item.selected_color)}
                          disabled={item.quantity >= item.product.stock}
                          className="w-5 h-5 rounded flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed"
                          title={item.quantity >= item.product.stock ? `الحد الأقصى للمخزون (${item.product.stock})` : undefined}
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      {/* Remove Button */}
                      <button
                        onClick={() => removeFromCart(item.product.id, item.selected_storage, item.selected_color)}
                        className="text-slate-500 hover:text-rose-700 transition-colors p-1"
                        title={language === 'ar' ? 'حذف من السلة' : 'Remove from cart'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Footer & Checkout Action */}
          {cart.length > 0 && (
            <div className="p-4 bg-white border-t border-slate-200 space-y-3">
              <div className="space-y-1.5 text-xs font-cairo">
                <div className="flex justify-between text-slate-600">
                  <span>{t('subtotal')}</span>
                  <InfoButton details={basketDetails} className="font-outfit font-semibold text-slate-900">{formatPrice(cartSubtotal)}</InfoButton>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>{t('shippingFee')}</span>
                  <span className="font-outfit">
                    {remainingForFreeShipping === 0 ? (
                      <span className="text-emerald-700 font-bold">{t('freeShipping')}</span>
                    ) : (
                      <span>{formatPrice(settings.shipping_fee_default ?? 35)}</span>
                    )}
                  </span>
                </div>
                <div className="flex justify-between text-sm font-bold text-slate-900 pt-2 border-t border-slate-200">
                  <span>{t('total')}</span>
                  <InfoButton details={basketDetails} className="font-outfit text-amber-700 text-base">{formatPrice(cartSubtotal + (remainingForFreeShipping === 0 ? 0 : (settings.shipping_fee_default ?? 35)))}</InfoButton>
                </div>
              </div>

              {/* Checkout Button */}
              <button
                onClick={() => {
                  setIsCartOpen(false);
                  navigate('checkout');
                }}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-extrabold text-sm flex items-center justify-center gap-2 shadow-glow-gold active:scale-95 transition-all"
              >
                <span>{t('proceedToCheckout')}</span>
                {isRTL ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
