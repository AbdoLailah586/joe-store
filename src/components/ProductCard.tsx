import React, { useState, useEffect, useRef } from "react";
import {
  Heart,
  Eye,
  ShoppingBag,
  BatteryMedium,
  ShieldCheck,
  Star,
  ArrowUpLeft,
  ArrowUpRight,
  MessageCircle,
} from "lucide-react";
import { Product } from "../types";
import { useStore } from "../context/StoreContext";
import { useLanguage } from "../context/LanguageContext";
import {
  canPurchaseProduct,
  productNotice,
  priceLabel,
} from "../utils/amazonEnricher";
import { useProductInfo } from "./useProductInfo";
import { hasProductWarranty, formatProductWarranty } from "../utils/detailModels";
import { normalizeProductImage, getOptimizedImageUrl, getImageFallbackUrl } from "../utils/imageUrl";
import { ProductWatermark } from "./ProductWatermark";
import { generateWhatsAppWebLink, buildWhatsAppPriceInquiryUrl } from "../utils/whatsappService";

export const ProductCard: React.FC<{ product: Product; priority?: boolean; highlighted?: boolean }> = React.memo(({ product, priority = false, highlighted = false }) => {
  const {
    addToCart,
    isInWishlist,
    toggleWishlist,
    setQuickViewProduct,
    navigate,
    settings,
  } = useStore();
  const { t, language, formatPrice, isRTL } = useLanguage();
  const { showProductInfo, showPrice, showStock, showWarranty, showReviews } = useProductInfo(product);
  if (product.is_active === false) return null;
  const ar = language === "ar";
  const name = (ar ? product.name_ar : product.name_en) || product.name_ar;
  const liked = isInWishlist(product.id);
  const hideAllPrices = settings?.hide_all_prices === true;
  const purchasable = canPurchaseProduct(product, hideAllPrices);
  const notice = productNotice(product, language);
  const displayedPrice = priceLabel(product, language, formatPrice, hideAllPrices);
  const priceInquiryUrl = hideAllPrices
    ? buildWhatsAppPriceInquiryUrl(settings?.store_whatsapp || '201554826209', product, language)
    : '';
  const stock = product.stock > 0 && product.in_stock !== false;
  const outOfStockMode = settings?.out_of_stock_mode;
  if (!stock && outOfStockMode === 'hide') return null;
  const whatsappInquiryUrl = !stock
    ? generateWhatsAppWebLink(
        settings?.store_whatsapp || '201554826209',
        ar
          ? `أهلاً، عاوز أستفسر عن توفر المنتج ده في المخزن:\n${name}\nكود المنتج: ${product.id}\n${typeof window !== 'undefined' ? `${window.location.origin}/product/${product.id}` : ''}`
          : `Hi, I'd like to ask about availability for:\n${name}\nID: ${product.id}\n${typeof window !== 'undefined' ? `${window.location.origin}/product/${product.id}` : ''}`
      )
    : '';
  const condition = {
    brand_new: t("brandNew"),
    mint: t("mint"),
    used_good: t("usedGood"),
    unknown: ar ? "الحالة تحتاج تأكيد" : "Confirm condition",
  }[product.condition];
  const rawInitial = product.images?.[0];
  const initialImg = getOptimizedImageUrl(rawInitial, "card");
  const rawSecond = product.images?.[1] ? normalizeProductImage(product.images[1]) : null;
  const secondaryImg = rawSecond && rawSecond !== normalizeProductImage(rawInitial) && rawSecond !== "/product-placeholder.svg"
    ? getOptimizedImageUrl(rawSecond, "card")
    : null;
  const [imgSrc, setImgSrc] = useState(initialImg);
  const [secondOk, setSecondOk] = useState(true);
  const [secondArmed, setSecondArmed] = useState(false);
  const fallbackTriedRef = useRef(false);

  useEffect(() => {
    setImgSrc(getOptimizedImageUrl(product.images?.[0], "card"));
    setSecondOk(true);
    setSecondArmed(false);
    fallbackTriedRef.current = false;
  }, [product.images]);

  const handleImageError = () => {
    if (!fallbackTriedRef.current) {
      fallbackTriedRef.current = true;
      const next = getImageFallbackUrl(imgSrc, rawInitial);
      if (next !== imgSrc) {
        setImgSrc(next);
        return;
      }
    }
    setImgSrc("/product-placeholder.svg");
  };

  const armSecondary = () => {
    if (secondaryImg && secondOk && !secondArmed) {
      setSecondArmed(true);
    }
  };

  const Arrow = isRTL ? ArrowUpLeft : ArrowUpRight;
  const hasSecondary = Boolean(secondaryImg && secondOk);
  return (
    <article
      data-product-id={product.id}
      onMouseEnter={armSecondary}
      onFocus={armSecondary}
      className={`joe-product-card group ${hasSecondary ? "is-multi-img" : ""} ${highlighted ? "ring-2 ring-amber-500 ring-offset-2 shadow-lg transition-all duration-300" : ""}`}
    >
      <div className="joe-product-media">
        <button
          className="joe-product-image block"
          onClick={() => navigate("product", product.id)}
          aria-label={ar ? `عرض ${name}` : `View ${name}`}
        >
          <span className="relative block w-full h-full">
            <img
              src={imgSrc}
              onError={handleImageError}
              alt={name}
              loading={priority ? "eager" : "lazy"}
              {...(priority ? ({ fetchpriority: "high" } as Record<string, string>) : {})}
              decoding="async"
              width="400"
              height="400"
              className="joe-primary-img absolute inset-0 w-full h-full object-contain"
              draggable={false}
            />
            {hasSecondary && secondArmed && (
              <img
                src={secondaryImg!}
                onError={(e) => {
                  const fallback = getImageFallbackUrl(e.currentTarget.src, rawSecond);
                  if (fallback !== "/product-placeholder.svg" && e.currentTarget.src !== fallback) {
                    e.currentTarget.src = fallback;
                  } else {
                    setSecondOk(false);
                  }
                }}
                alt=""
                aria-hidden="true"
                loading="lazy"
                decoding="async"
                width="400"
                height="400"
                draggable={false}
                className="joe-secondary-img absolute inset-0 w-full h-full object-contain"
              />
            )}
            <ProductWatermark size="sm" />
          </span>
        </button>
        {hasSecondary && (
          <div className="joe-card-img-dots pointer-events-none" aria-hidden="true">
            <span className="dot-first" />
            <span className="dot-second" />
          </div>
        )}
        <div className="joe-product-badges">
          {!hideAllPrices && product.discount_percentage > 0 ? (
            <button type="button" onClick={showPrice} className="joe-discount" aria-label={ar ? "تفاصيل الخصم" : "Discount details"}>−{product.discount_percentage}%</button>
          ) : (
            condition && <button type="button" onClick={showProductInfo}>{condition}</button>
          )}
          {product.battery_health > 0 && product.battery_health < 100 && (
            <button type="button" onClick={showProductInfo} aria-label={ar ? "تفاصيل حالة البطارية" : "Battery details"}><BatteryMedium size={12} />{product.battery_health}%</button>
          )}
        </div>
        <button
          className={`joe-product-like ${liked ? "is-liked" : ""}`}
          aria-label={`${t("wishlist")}: ${name}`}
          aria-pressed={liked}
          onClick={() => toggleWishlist(product.id)}
        >
          <Heart size={18} fill={liked ? "currentColor" : "none"} />
        </button>
        <button
          className="joe-quick-view"
          onClick={() => setQuickViewProduct(product)}
          aria-label={`${t("quickView")}: ${name}`}
        >
          <Eye size={15} />
          <span>{t("quickView")}</span>
        </button>
        {product.storage && (
          <button type="button" onClick={showProductInfo} className="joe-product-storage">{product.storage}</button>
        )}
      </div>
      <div className="joe-product-content">
        <div className="joe-product-meta">
          {product.brand ? (
            <button type="button" onClick={() => navigate("catalog", undefined, { category: "all", search: product.brand || "" })}>{product.brand}</button>
          ) : (
            <span />
          )}
          {product.reviews_count > 0 && product.rating > 0 && (
            <button type="button" onClick={showReviews} className="joe-product-rating" aria-label={ar ? "عرض التقييمات" : "View reviews"}>
              <Star size={12} fill="currentColor" />
              {product.rating}
              <small>({product.reviews_count})</small>
            </button>
          )}
        </div>
        <h3>
          <button onClick={() => navigate("product", product.id)}>
            {name}
          </button>
        </h3>
        {product.available_colors?.length > 0 && (
          <div className="joe-product-colors" aria-label={t("color")}>
            {product.available_colors.slice(0, 4).map((color, i) => (
              <button
                type="button"
                onClick={showProductInfo}
                aria-label={ar ? color.name_ar : color.name_en}
                key={i}
                style={{ backgroundColor: color.hex }}
                title={ar ? color.name_ar : color.name_en}
              />
            ))}
          </div>
        )}
        {notice && <button type="button" onClick={showProductInfo} className="joe-product-notice text-start">{notice}</button>}
        {hasProductWarranty(product) && (
          <button type="button" onClick={showWarranty} className="joe-product-warranty text-start">
            <ShieldCheck size={13} />
            {product.warranty_months > 0
              ? (ar
                ? `ضمان ${product.warranty_months} شهر`
                : `${product.warranty_months} month warranty`)
              : formatProductWarranty(product, ar, "", "")}
          </button>
        )}
        <div className="joe-product-purchase">
          <div className="joe-product-price">
            {hideAllPrices ? (
              <a
                href={priceInquiryUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-700 hover:text-emerald-800 hover:underline font-extrabold text-[11px] sm:text-xs leading-snug inline-flex items-center gap-1"
              >
                <MessageCircle size={13} className="shrink-0" />
                <span>{displayedPrice}</span>
              </a>
            ) : (
              <>
                <button type="button" onClick={showPrice} aria-label={ar ? `تفاصيل سعر ${name}` : `Price details for ${name}`}><strong>{displayedPrice}</strong></button>
                {product.original_price > product.price && product.price > 0 && (
                  <button type="button" onClick={showPrice}><del>{formatPrice(product.original_price)}</del></button>
                )}
              </>
            )}
          </div>
          <button type="button" onClick={showStock} className={`joe-product-stock ${stock ? "is-available" : ""}`}>
            {stock
              ? ar
                ? `متوفر (${product.stock})`
                : `In stock (${product.stock})`
              : outOfStockMode === 'whatsapp_inquiry'
                ? (ar ? "متاح بالاستعلام" : "Ask on WhatsApp")
                : (ar ? "غير متوفر" : "Out of stock")}
          </button>
        </div>
        <div className="joe-product-actions">
          {hideAllPrices ? (
            <a
              href={priceInquiryUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs py-2.5 px-3 transition"
            >
              <MessageCircle size={15} />
              <span>{ar ? "اسأل عن السعر عبر الواتساب" : "Ask for price via WhatsApp"}</span>
            </a>
          ) : !stock && outOfStockMode === 'whatsapp_inquiry' ? (
            <a
              href={whatsappInquiryUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs py-2.5 px-3 transition"
            >
              <MessageCircle size={15} />
              <span>{ar ? "اسأل على واتساب" : "Ask on WhatsApp"}</span>
            </a>
          ) : (
            <button
              onClick={() => {
                if (purchasable) addToCart(product, 1);
              }}
              disabled={!purchasable}
            >
              <ShoppingBag size={15} />
              <span>{t("addToCart")}</span>
              <Arrow size={15} />
            </button>
          )}
        </div>
      </div>
    </article>
  );
});
