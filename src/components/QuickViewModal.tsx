import React, { useState, useEffect } from 'react';
import { X, ShoppingCart, Heart, ShieldCheck, BatteryMedium, Star, Check, ChevronLeft, ChevronRight, MessageCircle } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useLanguage } from '../context/LanguageContext';
import { canPurchaseProduct, productNotice, priceLabel } from '../utils/amazonEnricher';
import { buildWhatsAppPriceInquiryUrl } from '../utils/whatsappService';
import { useProductInfo } from './useProductInfo';
import { formatProductWarranty, hasProductWarranty, isExplicitNoWarranty } from '../utils/detailModels';
import { ProductSocialPostButtons } from './SocialIcons';
import { normalizeProductImage, getOptimizedImageUrl, getImageFallbackUrl } from '../utils/imageUrl';
import { ProductWatermark } from './ProductWatermark';

export const QuickViewModal: React.FC = () => {
  const {
    quickViewProduct,
    setQuickViewProduct,
    addToCart,
    isInWishlist,
    toggleWishlist,
    navigate,
    trackActivity,
    settings
  } = useStore();

  const { t, language, formatPrice } = useLanguage();
  const { showProductInfo, showPrice, showWarranty } = useProductInfo(quickViewProduct!);

  const [selectedImage, setSelectedImage] = useState(0);
  const [selectedStorage, setSelectedStorage] = useState('');
  const [selectedColor, setSelectedColor] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [addedAnimation, setAddedAnimation] = useState(false);
  useEffect(() => {
    setSelectedImage(0);
    setSelectedStorage(quickViewProduct?.available_storages?.[0] || quickViewProduct?.storage || '');
    setSelectedColor(quickViewProduct?.available_colors?.[0]?.name_ar || quickViewProduct?.color_ar || '');
    setQuantity(1);
    setAddedAnimation(false);
    if (quickViewProduct?.id) {
      trackActivity?.('view_product', quickViewProduct.id, {
        product_name: quickViewProduct.name_ar,
        brand: quickViewProduct.brand,
        category: quickViewProduct.category,
        via: 'quick_view'
      });
    }
  }, [quickViewProduct?.id]);

  useEffect(() => {
    if (!quickViewProduct) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setQuickViewProduct(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [quickViewProduct, setQuickViewProduct]);

  if (!quickViewProduct || quickViewProduct.is_active === false) return null;
  const product = quickViewProduct;
  const galleryImages = product.images && product.images.length > 0 ? product.images : ['/product-placeholder.svg'];
  const isLiked = isInWishlist(product.id);
  const hideAllPrices = settings?.hide_all_prices === true;
  const canPurchase = canPurchaseProduct(product, hideAllPrices);
  const priceInquiryUrl = hideAllPrices
    ? buildWhatsAppPriceInquiryUrl(settings?.store_whatsapp || '201554826209', product, language)
    : '';
  const notice = productNotice(product, language);

  const handleAddToCart = () => {
    if (!canPurchase || quantity > product.stock) return;
    addToCart(product, quantity, selectedStorage, selectedColor);
    setAddedAnimation(true);
    setTimeout(() => {
      setAddedAnimation(false);
      setQuickViewProduct(null);
    }, 600);
  };

  return (
    <div
      onClick={() => setQuickViewProduct(null)}
      className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={language === 'ar' ? product.name_ar : (product.name_en || product.name_ar)}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-3xl bg-white dark:bg-slate-900 border border-amber-500/30 rounded-3xl shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100 flex flex-col md:flex-row max-h-[90vh]"
      >
        {/* Close Button */}
        <button
          aria-label="إغلاق" onClick={() => setQuickViewProduct(null)}
          className="absolute top-4 left-4 z-10 p-2 rounded-full bg-slate-100/80 hover:bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Product Images Side */}
        <div className="md:w-1/2 p-6 bg-slate-100/60 flex flex-col items-center justify-between border-b md:border-b-0 md:border-l border-slate-200">
          <div className="w-full aspect-square rounded-2xl overflow-hidden bg-slate-100 border border-slate-200 mb-4 relative group">
            {galleryImages.map((img, idx) => {
              const n = galleryImages.length;
              const shouldRenderImg = idx === selectedImage || idx === (selectedImage + 1) % n || idx === (selectedImage - 1 + n) % n;
              return (
              <div
                key={`${product.id}-qv-${idx}`}
                className={`absolute inset-0 flex items-center justify-center p-3 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  selectedImage === idx
                    ? 'opacity-100 scale-100 translate-x-0 z-[1]'
                    : idx < selectedImage
                      ? 'opacity-0 scale-95 -translate-x-4 pointer-events-none z-0'
                      : 'opacity-0 scale-95 translate-x-4 pointer-events-none z-0'
                }`}
              >
                {shouldRenderImg && (
                  <img
                    src={getOptimizedImageUrl(img, 'detail')}
                    onError={event => {
                      const next = getImageFallbackUrl(event.currentTarget.src, img);
                      if (next === '/product-placeholder.svg') event.currentTarget.onerror = null;
                      event.currentTarget.src = next;
                    }}
                    alt={selectedImage === idx ? product.name_ar : ''}
                    loading={idx === selectedImage ? 'eager' : 'lazy'}
                    decoding="async"
                    draggable={false}
                    className="w-full h-full object-contain mix-blend-multiply"
                  />
                )}
              </div>
            );})}
            <ProductWatermark size="md" />
            {galleryImages.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setSelectedImage(prev => (prev - 1 + galleryImages.length) % galleryImages.length)}
                  aria-label={language === 'ar' ? 'الصورة السابقة' : 'Previous image'}
                  className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 text-slate-900 shadow-md flex items-center justify-center z-10 md:opacity-0 md:group-hover:opacity-100 transition-all duration-300"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedImage(prev => (prev + 1) % galleryImages.length)}
                  aria-label={language === 'ar' ? 'الصورة التالية' : 'Next image'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 text-slate-900 shadow-md flex items-center justify-center z-10 md:opacity-0 md:group-hover:opacity-100 transition-all duration-300"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}
            {product.battery_health > 0 && (
              <div className="absolute top-3 right-3 z-10 px-2.5 py-1 rounded-lg bg-emerald-950/90 text-emerald-700 border border-emerald-500/40 text-xs font-bold flex items-center gap-1.5 backdrop-blur-md">
                <BatteryMedium className="w-4 h-4 text-emerald-700" />
                <span>{language === 'ar' ? `صحة البطارية: ${product.battery_health}%` : `Battery: ${product.battery_health}%`}</span>
              </div>
            )}
          </div>

          {/* Thumbnails */}
          {galleryImages.length > 1 && (
            <div className="flex gap-2 overflow-x-auto w-full justify-center">
              {galleryImages.map((img, i) => (
                <button
                  key={i}
                  onClick={() => setSelectedImage(i)}
                  className={`w-14 h-14 rounded-xl overflow-hidden border-2 transition-all ${
                    selectedImage === i ? 'border-amber-400 scale-105' : 'border-transparent opacity-60 hover:opacity-100'
                  }`}
                >
                  <img src={getOptimizedImageUrl(img, 'thumb')} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Product Info Side */}
        <div className="md:w-1/2 p-6 overflow-y-auto space-y-4">
          <div>
            <div className="flex items-center justify-between text-xs text-slate-600 mb-1">
              {product.brand ? (
                <span className="font-bold text-amber-700 uppercase tracking-wider font-outfit">{product.brand}</span>
              ) : (
                <span />
              )}
              {product.reviews_count > 0 && product.rating > 0 && <div className="flex items-center gap-1 text-amber-700">
                <Star className="w-4 h-4 fill-amber-400" />
                <span className="font-bold text-xs text-slate-900">{product.rating}</span>
                <span className="text-[11px] text-slate-500 font-outfit">
                  ({product.reviews_count} {language === 'ar' ? 'تقييم' : 'reviews'})
                </span>
              </div>}
            </div>

            <h2 className="text-lg font-bold text-slate-900 font-cairo leading-snug">
              {language === 'ar' ? product.name_ar : product.name_en}
            </h2>
            {notice && <p className="mt-2 p-2 rounded-lg border border-amber-500/40 bg-amber-500/10 text-[11px] leading-relaxed text-amber-700 font-semibold">{notice}</p>}

            {/* Price Row */}
            <div className="flex items-baseline gap-3 mt-2 flex-wrap">
              {hideAllPrices ? (
                <a
                  href={priceInquiryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm sm:text-base font-black text-emerald-700 hover:text-emerald-800 hover:underline"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span>{priceLabel(product, language, formatPrice, true)}</span>
                </a>
              ) : (
                <>
                  <span className="text-2xl font-black text-amber-700 font-outfit">
                    {priceLabel(product, language, formatPrice)}
                  </span>
                  {product.original_price > product.price && product.price > 0 && (
                    <span className="text-sm text-slate-500 line-through font-outfit">
                      {formatPrice(product.original_price)}
                    </span>
                  )}
                  {product.discount_percentage > 0 && (
                    <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-700 border border-rose-500/30 text-xs font-bold font-outfit">
                      {language === 'ar' ? `وفر ${product.discount_percentage}%` : `Save ${product.discount_percentage}%`}
                    </span>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Condition and Warranty (only shown when explicitly set) */}
          {(product.condition || hasProductWarranty(product) || isExplicitNoWarranty(product)) && (
            <div className={`grid ${product.condition && (hasProductWarranty(product) || isExplicitNoWarranty(product)) ? 'grid-cols-2' : 'grid-cols-1'} gap-2 text-xs`}>
              {product.condition && (
                <div className="p-2.5 rounded-xl bg-slate-100 border border-slate-200">
                  <span className="text-slate-600 block text-[10px]">{language === 'ar' ? 'حالة الجهاز' : 'Condition'}</span>
                  <button type="button" onClick={showProductInfo} className="detail-info-button text-start text-slate-900 mt-0.5 block font-bold">
                    {product.condition === 'mint'
                      ? (language === 'ar' ? 'كسر زيرو ممتاز' : 'Mint Like-New')
                      : product.condition === 'brand_new'
                      ? (language === 'ar' ? 'جديد متبرشم' : 'Brand New Sealed')
                      : product.condition === 'used_good' ? (language === 'ar' ? 'استعمال خفيف' : 'Light Use') : (language === 'ar' ? 'تحتاج تأكيد' : 'Confirm condition')}
                  </button>
                </div>
              )}
              {hasProductWarranty(product) ? (
                <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
                  <span className="text-slate-600 block text-[10px]">{language === 'ar' ? 'الضمان المعتمد' : 'Certified Warranty'}</span>
                  <button type="button" onClick={showWarranty} className="detail-info-button text-start text-emerald-700 mt-0.5 block font-bold">
                    {formatProductWarranty(product, language === 'ar', '', '', 'شهور جو ستور', 'Mo JOE STORE')}
                  </button>
                </div>
              ) : isExplicitNoWarranty(product) ? (
                <div className="p-2.5 rounded-xl bg-slate-100 border border-slate-200">
                  <span className="text-slate-600 block text-[10px]">{language === 'ar' ? 'الضمان' : 'Warranty'}</span>
                  <button type="button" onClick={showWarranty} className="detail-info-button text-start text-slate-600 mt-0.5 block font-bold">
                    {language === 'ar' ? 'بدون ضمان' : 'No warranty'}
                  </button>
                </div>
              ) : null}
            </div>
          )}

          {/* Storages Selection */}
          {product.available_storages && product.available_storages.length > 0 && (
            <div>
              <label className="block text-xs text-slate-600 font-semibold mb-1.5">{t('storage')}</label>
              <div className="flex flex-wrap gap-2">
                {product.available_storages.map(st => (
                  <button
                    key={st}
                    onClick={() => setSelectedStorage(st)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold font-outfit transition-all border ${
                      selectedStorage === st
                        ? 'bg-amber-500 text-black border-amber-400 shadow-glow-gold'
                        : 'bg-slate-100 text-slate-600 border-slate-200 hover:border-slate-200'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Color Selection */}
          {product.available_colors && product.available_colors.length > 0 && (
            <div>
              <label className="block text-xs text-slate-600 font-semibold mb-1.5">
                {t('color')}: <span className="text-amber-700 font-bold">{selectedColor}</span>
              </label>
              <div className="flex flex-wrap gap-2">
                {product.available_colors.map((c, idx) => (
                  <button
                    key={idx}
                    onClick={() => setSelectedColor(c.name_ar)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                      selectedColor === c.name_ar
                        ? 'border-amber-400 bg-amber-500/10 text-slate-900'
                        : 'border-slate-200 bg-slate-100 text-slate-600'
                    }`}
                  >
                    <span
                      style={{ backgroundColor: c.hex }}
                      className="w-3.5 h-3.5 rounded-full border border-slate-200 shadow-sm"
                    />
                    <span>{language === 'ar' ? c.name_ar : c.name_en}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Description snippet */}
          <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">
            {language === 'ar' ? product.description_ar : product.description_en}
          </p>

          {/* Action CTAs */}
          <div className="pt-3 border-t border-slate-200 space-y-2">
            <div className="flex gap-2">
              {hideAllPrices ? (
                <a
                  href={priceInquiryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs flex items-center justify-center gap-2 transition-all shadow-md"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{language === 'ar' ? 'اسأل عن السعر عبر الواتساب' : 'Ask for price via WhatsApp'}</span>
                </a>
              ) : (
              <button
                onClick={handleAddToCart}
                disabled={addedAnimation || !canPurchase}
                className="flex-1 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-extrabold text-xs flex items-center justify-center gap-2 shadow-glow-gold transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {addedAnimation ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>{language === 'ar' ? 'تمت الإضافة بنجاح!' : 'Added Successfully!'}</span>
                  </>
                ) : (
                  <>
                    <ShoppingCart className="w-4 h-4" />
                    <span>{canPurchase ? t('addToCart') : product.price <= 0 ? (language === 'ar' ? 'اسأل عن السعر' : 'Ask for price') : (language === 'ar' ? 'غير متوفر' : 'Out of stock')}</span>
                  </>
                )}
              </button>
              )}

              <button
                onClick={() => toggleWishlist(product.id)}
                className="p-3 rounded-xl bg-slate-100 hover:bg-slate-100 text-slate-600 hover:text-rose-700 border border-slate-200 transition-colors"
                title={t('wishlist')}
              >
                <Heart className={`w-5 h-5 ${isLiked ? 'fill-rose-500 text-rose-700' : ''}`} />
              </button>
            </div>

            <div className="flex gap-2">
              {/* View Full Page */}
              <button
                onClick={() => {
                  setQuickViewProduct(null);
                  navigate('product', product.id);
                }}
                className="w-full px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs text-slate-700 font-bold transition-colors"
              >
                {language === 'ar' ? 'عرض الصفحة الكاملة ←' : 'View Full Page →'}
              </button>
            </div>

            <ProductSocialPostButtons product={product} language={language} compact />
          </div>
        </div>
      </div>
    </div>
  );
};
