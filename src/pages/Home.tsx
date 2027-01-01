import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpLeft,
  ArrowUpRight,
  ArrowLeft,
  ArrowRight,
  Headphones,
  Watch,
  Cable,
  BatteryCharging,
  ShieldCheck,
  Camera,
  MapPin,
  SlidersHorizontal,
  Layers3,
  History,
  Truck,
  CreditCard,
  PackageCheck,
  Sparkles,
  Flame,
  Award,
  Zap,
  Smartphone,
  CheckCircle,
  Coins,
  Gift,
  MessageCircle,
} from "lucide-react";
import { useStore } from "../context/StoreContext";
import { useLanguage } from "../context/LanguageContext";
import { ProductCard } from "../components/ProductCard";
import { ProductGridSkeleton } from "../components/Skeletons";
import { ProductWatermark } from "../components/ProductWatermark";
import { InfiniteCarouselMarquee } from "../components/InfiniteCarouselMarquee";
import { CategoryKey, Product, HeroSlide } from "../types";
import { neonDb } from "../services/neonDb";
import { SpotlightCard } from "../components/motion/SpotlightCard";
import { AnimateStorefront } from "../components/motion/AnimateStorefront";
import { useDetails } from "../components/DetailsDialog";
import { readStoredArray, writeStoredJson } from "../utils/browserStorage";
import { getOptimizedImageUrl, getImageFallbackUrl } from "../utils/imageUrl";
import { sortCatalogProducts } from "../utils/productSorting";
import { ASK_PRICE_WHATSAPP_AR, ASK_PRICE_WHATSAPP_EN } from "../utils/amazonEnricher";
import { generateWhatsAppWebLink } from "../utils/whatsappService";
import {
  CHARGING_SUBSECTIONS,
  STORE_CATEGORIES,
  countProductsInCategory,
  productMatchesCategory,
} from "../utils/categories";

const dubaiCategories: {
  key: CategoryKey;
  ar: string;
  en: string;
  image: string;
}[] = STORE_CATEGORIES.map((c) => ({
  key: c.key as CategoryKey,
  ar: c.name_ar,
  en: c.name_en || c.name_ar,
  image: c.image,
}));

// Default high-converting slides if none configured in admin dashboard
const defaultHeroSlides: HeroSlide[] = [
  {
    id: "slide-hunter-banner",
    slide_type: "banner",
    badge: "جديد وحصري في JOE Store 🔥",
    badge_en: "New & Exclusive at JOE Store 🔥",
    title_ar: "سلسلة شواحن HUNTER الأصلية Fast Charging Series",
    title_en: "HUNTER Fast Charging Series (GaN 20W / 25W / 45W / 67W)",
    subtitle_ar: "تقنيات شحن ذكية GaN III فائقة السرعة مع ضمان استبدال رسمي 12 شهر",
    subtitle_en: "Next-gen GaN III ultra-fast charging with 12-month official replacement warranty",
    price: "280",
    oldPrice: "360",
    tag: "شواحن HUNTER الأصلية",
    tag_en: "Original HUNTER Chargers",
    image: "/product-images/banner-hunter-charging-series.jpg",
    cat: "chargers" as CategoryKey,
    link_type: "search",
    link_target: "HUNTER",
  },
  {
    id: "slide-case-bmw",
    slide_type: "product",
    badge: "الأكثر طلباً ومبيعاً ⚡",
    badge_en: "Best Seller ⚡",
    title_ar: "جراب كفر BMW M Power جلد طبيعي فاخر - iPhone 17 Pro Max",
    title_en: "BMW M Power Luxury Real Leather Case - iPhone 17 Pro Max",
    subtitle_ar: "جلد طبيعي مثقب عالي الجودة مع شريط سباقات M وشعار معدني ثلاثي الأبعاد",
    subtitle_en: "Premium perforated leather with iconic BMW M tri-color racing stripes",
    price: "75",
    oldPrice: "100",
    tag: "جلد طبيعي فاخر",
    tag_en: "Luxury Genuine Leather",
    image: "/product-images/case-bmw-m-ip17promax-isolated.png",
    product_id: "prod-case-bmw-m-ip17promax",
    cat: "cases_protection" as CategoryKey,
  },
  {
    id: "slide-onmust-30w",
    slide_type: "product",
    badge: "تقنية الشحن فائق السرعة",
    badge_en: "Ultra-Fast Charging Tech",
    title_ar: "رأس شاحن ONMUST الأصلي 30W بتقنية PD و Zolo",
    title_en: "Original ONMUST 30W PD Fast Charger (Zolo Series)",
    subtitle_ar: "شحن 60% في 30 دقيقة بتقنية التبريد الذكي وحماية البطارية",
    subtitle_en: "60% charge in 30 mins with smart low-temperature battery protection",
    price: "350",
    oldPrice: "450",
    tag: "منفذ Type-C فائق السرعة",
    tag_en: "High-Speed USB-C Port",
    image: "/product-images/onmust-zolo-30w-studio.jpg",
    product_id: "prod-onmust-zolo-30w-1006",
    cat: "chargers_cables" as CategoryKey,
  },
  {
    id: "slide-oraimo-freepods",
    slide_type: "product",
    badge: "صوت نقي وباس عميق",
    badge_en: "Pure Audio & Deep Bass",
    title_ar: "سماعة Oraimo FreePods 3C اللاسلكية الأصلية",
    title_en: "Oraimo FreePods 3C True Wireless Earbuds",
    subtitle_ar: "عمر بطارية 36 ساعة مع علبة الشحن وميكروفونات عزل الضوضاء ENC",
    subtitle_en: "36-hour total battery life, 4-mic ENC noise reduction",
    price: "750",
    oldPrice: "950",
    tag: "Bluetooth 5.3 رسمي",
    tag_en: "Official Bluetooth 5.3",
    image: "/product-images/oraimo-freepods-3c-box.jpg",
    product_id: "prod-oraimo-freepods-3c",
    cat: "audio" as CategoryKey,
  },
];

export const Home: React.FC = () => {
  const { products: allProducts, isCatalogLoading, navigate, settings, sessionId, recentlyViewedIds } = useStore();
  const { language, isRTL, t } = useLanguage();
  const ar = language === "ar";
  const { openDetails } = useDetails();
  const root = useRef<HTMLDivElement>(null);
  const products = useMemo(
    () => sortCatalogProducts(allProducts.filter((p) => p.is_active !== false), 'newest'),
    [allProducts],
  );
  const [recommendations, setRecommendations] = useState<Product[]>([]);
  const [personalized, setPersonalized] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);
  const [activeCollection, setActiveCollection] = useState<CategoryKey>("all");

  // Determine slides from admin settings or default
  const slides = useMemo(() => {
    return settings.hero_slides && settings.hero_slides.length > 0
      ? settings.hero_slides
      : defaultHeroSlides;
  }, [settings.hero_slides]);

  // Determine categories dynamically from settings or curated real-image list
  const activeCategories = useMemo(() => {
    if (settings.custom_categories && settings.custom_categories.length >= 10) {
      return settings.custom_categories.map((c) => ({
        key: c.key as CategoryKey,
        ar: c.name_ar,
        en: c.name_en || c.name_ar,
        image: c.image || '/product-placeholder.svg',
      }));
    }
    return dubaiCategories;
  }, [settings.custom_categories]);

  const currentSlide = slides[slideIndex % slides.length];
  const slideTextEn = (slide: HeroSlide, field: 'badge' | 'tag'): string => {
    const explicit = field === 'badge' ? slide.badge_en : slide.tag_en;
    if (explicit?.trim()) return explicit.trim();
    const raw = String((field === 'badge' ? slide.badge : slide.tag) || '').trim();
    if (!raw || !/[\u0600-\u06FF]/.test(raw)) return raw;
    const known: [RegExp, string][] = [
      [/عزل ضوضاء|ANC/i, 'Pure Audio & ANC'],
      [/شواحن|HUNTER|GaN/i, 'Original Fast Chargers'],
      [/iPhone|آيفون/i, 'iPhone Collection'],
      [/تسبيح|Tasbih/i, 'Smart Tasbih Collection'],
      [/ضمان.*12|12.*شهر/i, '12-Month Official Warranty'],
      [/ضمان/i, 'Verified Warranty'],
      [/جديد|حصري/i, 'New & Exclusive'],
      [/الأكثر مبيعاً|الأكثر طلباً/i, 'Best Seller'],
      [/عرض|تخفيض|خصم/i, 'Special Offer'],
    ];
    for (const [re, label] of known) {
      if (re.test(raw)) return label;
    }
    return '';
  };
  const Arrow = isRTL ? ArrowLeft : ArrowRight;
  const DiagonalArrow = isRTL ? ArrowUpLeft : ArrowUpRight;
  const shop = (category: CategoryKey = "all") =>
    navigate("catalog", undefined, { category, search: "" });

  // Navigate directly to the product or banner target represented in the slide
  const handleSlideClick = (slide: HeroSlide) => {
    // 1. Explicit link type if configured (e.g. brand, category, search, product, or custom URL)
    if (slide.link_type === 'brand') {
      navigate("catalog", undefined, { category: "all", search: slide.link_target || "" });
      return;
    }
    if (slide.link_type === 'category') {
      navigate("catalog", undefined, { category: (slide.link_target as CategoryKey) || "all", search: "" });
      return;
    }
    if (slide.link_type === 'search') {
      navigate("catalog", undefined, { category: "all", search: slide.link_target || "" });
      return;
    }
    if (slide.link_type === 'product' && slide.link_target) {
      navigate("product", slide.link_target);
      return;
    }
    if (slide.link_type === 'url' && slide.link_target) {
      const target = slide.link_target.trim();
      if (/^https?:\/\//i.test(target)) {
        window.open(target, '_blank', 'noopener,noreferrer');
      } else if (target.startsWith('/') && !target.startsWith('//')) {
        window.location.assign(target);
      }
      return;
    }

    // 2. Direct product ID
    const targetId = slide.product_id || slide.linked_product_id;
    if (targetId) {
      navigate("product", targetId);
      return;
    }
    // 3. Match by title or image in product catalog
    const matched = products.find(p =>
      p.name_ar === slide.title_ar ||
      p.name_en === slide.title_en ||
      (slide.title_ar && p.name_ar.includes(slide.title_ar.slice(0, 15))) ||
      (slide.image && p.images?.includes(slide.image))
    );
    if (matched) {
      navigate("product", matched.id);
      return;
    }
    shop(slide.cat || "all");
  };

  // Auto-play hero slider every 5 seconds (pauses gently while hovering)
  useEffect(() => {
    if (slides.length <= 1) return;
    const interval = setInterval(() => {
      if (root.current?.querySelector('section:first-of-type:hover')) return;
      setSlideIndex((prev) => (prev + 1) % slides.length);
    }, 5000);
    return () => clearInterval(interval);
  }, [slides.length]);

  // Touch Swipe for Hero Slider on Mobile
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [touchEndX, setTouchEndX] = useState<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStartX(e.targetTouches[0].clientX);
    setTouchEndX(null);
  };
  const handleTouchMove = (e: React.TouchEvent) => {
    setTouchEndX(e.targetTouches[0].clientX);
  };
  const handleTouchEnd = () => {
    if (touchStartX === null || touchEndX === null || slides.length <= 1) return;
    const distance = touchStartX - touchEndX;
    if (distance > 40) {
      setSlideIndex((prev) => (prev + 1) % slides.length);
    } else if (distance < -40) {
      setSlideIndex((prev) => (prev - 1 + slides.length) % slides.length);
    }
    setTouchStartX(null);
    setTouchEndX(null);
  };

  useEffect(() => {
    let cancelled = false;
    neonDb
      .getPersonalizedRecommendations(sessionId)
      .then((result) => {
        if (cancelled || !result?.recommendedProducts?.length) return;
        setRecommendations(
          result.recommendedProducts.filter((p) => p.is_active !== false),
        );
        setPersonalized(!!result.hasHistory);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  // 1. User's recently viewed products synced with server DB + browser storage
  const [recentVersion, setRecentVersion] = useState(0);
  const recentProductIds = useMemo(() => {
    const local = readStoredArray('joe_recent_products', (v): v is string => typeof v === 'string');
    return Array.from(new Set([...(recentlyViewedIds || []), ...local]));
  }, [recentVersion, recentlyViewedIds]);

  const recentlyViewed = useMemo(() => {
    if (!recentProductIds.length) return [];
    return recentProductIds
      .map((id) => products.find((p) => p.id === id))
      .filter((p): p is Product => Boolean(p && p.is_active !== false))
      .slice(0, 8);
  }, [recentProductIds, products]);

  // 2. Determine user's top favorite brand from their browsing history
  const userPreferredBrand = useMemo(() => {
    if (!recentlyViewed.length) return null;
    const counts: Record<string, number> = {};
    recentlyViewed.forEach((p) => {
      if (p.brand && p.brand.trim() && !/unknown|unbranded|غير/i.test(p.brand)) {
        counts[p.brand] = (counts[p.brand] || 0) + 1;
      }
    });
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    return sorted.length ? sorted[0][0] : null;
  }, [recentlyViewed]);

  // 3. Recommended other products from that favorite brand
  const brandAffinityProducts = useMemo(() => {
    if (!userPreferredBrand) return [];
    return products
      .filter(
        (p) =>
          p.brand?.toLowerCase() === userPreferredBrand.toLowerCase() &&
          !recentProductIds.includes(p.id)
      )
      .slice(0, 8);
  }, [userPreferredBrand, products, recentProductIds]);

  // 4. Admin-configured default homepage products (or null if none)
  const defaultHomepageProducts = useMemo(() => {
    if (settings.homepage_featured_ids && settings.homepage_featured_ids.length > 0) {
      const pinned = settings.homepage_featured_ids
        .map((id) => products.find((p) => p.id === id))
        .filter((p): p is Product => Boolean(p && p.is_active !== false));
      if (pinned.length > 0) return pinned.slice(0, 8);
    }
    return null;
  }, [settings.homepage_featured_ids, products]);

  // 5. Featured collection (Personalized recommendations > Admin default > Category picks)
  const featured = useMemo(() => {
    if (activeCollection !== "all") {
      return products.filter((p) => productMatchesCategory(p, activeCollection)).slice(0, 8);
    }
    if (recommendations.length > 0) {
      return sortCatalogProducts(recommendations, 'newest').slice(0, 8);
    }
    if (defaultHomepageProducts && defaultHomepageProducts.length > 0) {
      return defaultHomepageProducts;
    }
    const base = sortCatalogProducts(products, 'featured');
    const picks: Product[] = [];
    for (const category of [
      "chargers",
      "headsets",
      "smartwatches",
      "powerbanks",
      "smart_rings",
      "cases_protection",
      "holders_stands",
      "photography_mics",
    ] as CategoryKey[]) {
      const item = base.find((p) => productMatchesCategory(p, category));
      if (item && !picks.some((x) => x.id === item.id)) picks.push(item);
    }
    return [
      ...picks,
      ...base.filter((p) => !picks.some((item) => item.id === p.id)),
    ].slice(0, 8);
  }, [products, recommendations, activeCollection, defaultHomepageProducts]);

  // Flash deals & offers (Up to 8 items)
  const offers = useMemo(() => {
    return products
      .filter((p) => p.is_flash_sale || (p.discount_percentage ?? 0) > 0)
      .slice(0, 8);
  }, [products]);

  // Smartphones collection (Up to 8 items)
  const phones = useMemo(() => {
    return products
      .filter((p) => productMatchesCategory(p, "smartphones"))
      .slice(0, 8);
  }, [products]);

  // Collect all unique brands from products for the animated marquee
  const allBrands = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.brand && p.brand.trim() && !/unknown|unbranded|غير|متنوع/i.test(p.brand)) {
        set.add(p.brand.trim());
      }
    });
    // Ensure verified store brands are featured
    ["Apple", "ONMUST", "Anker", "Joyroom", "Samsung", "Oraimo", "Pitaka", "Xiaomi"].forEach((b) =>
      set.add(b)
    );
    return Array.from(set);
  }, [products]);

  const branchMapsUrl =
    settings.store_maps_url || "https://maps.app.goo.gl/3zBufAuroNUgESUF8";

  return (
    <div ref={root} className="joe-home font-cairo">
      <AnimateStorefront
        root={root}
        motionKey={`${language}-${products.length}`}
      />

      {/* ==============================================================
          0. DUBAI PHONE STYLE TOP STORE HIGHLIGHTS STRIP (No scrolling ticker)
         ============================================================== */}
      <div
        className="joe-top-highlights"
        aria-label={ar ? "مزايا متجر جو ستور" : "JOE STORE Highlights"}
      >
        <div className="joe-top-highlights-inner joe-container">
          <div className="joe-top-highlight-item">
            <span className="joe-top-highlight-icon">
              <ShieldCheck size={20} strokeWidth={2.2} />
            </span>
            <div>
              <strong>{ar ? "ضمان استبدال وفاتورة معتمدة" : "Official Warranty & Invoice"}</strong>
              <span>{ar ? "ضمان حقيقي وفحص شامل" : "Verified & tested devices"}</span>
            </div>
          </div>

          <div className="joe-top-highlight-item">
            <span className="joe-top-highlight-icon">
              <Truck size={20} strokeWidth={2.2} />
            </span>
            <div>
              <strong>{ar ? "شحن سريع لكل محافظات مصر" : "Fast Nationwide Shipping"}</strong>
              <span>{ar ? "توصيل آمن حتى باب البيت" : "Safe door-to-door delivery"}</span>
            </div>
          </div>

          <div className="joe-top-highlight-item">
            <span className="joe-top-highlight-icon">
              <CheckCircle size={20} strokeWidth={2.2} />
            </span>
            <div>
              <strong>{ar ? "منتجات أصلية 100%" : "100% Genuine Products"}</strong>
              <span>{ar ? "كاش · InstaPay · Vodafone Cash" : "COD · InstaPay · Vodafone Cash"}</span>
            </div>
          </div>

          <a
            href={branchMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="joe-top-highlight-item hover:opacity-90 transition-opacity"
          >
            <span className="joe-top-highlight-icon">
              <MapPin size={20} strokeWidth={2.2} />
            </span>
            <div>
              <strong>{ar ? "فرعنا الرئيسي بالمنصورة" : "Mansoura Main Branch"}</strong>
              <span>{ar ? "شارع الإمام محمد عبده · افتح الخريطة" : "Imam Mohamed Abdo St. · Map"}</span>
            </div>
          </a>
        </div>
      </div>

      {/* ==============================================================
          1. DUBAI PHONE STYLE HERO SLIDER (At the very top)
         ============================================================== */}
      <section
        className="w-full bg-white border-b border-slate-100"
        aria-label={ar ? "عروض المتجر الرئيسية" : "Store Hero Banner Slider"}
      >
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          className="relative group/hero w-full max-w-7xl mx-auto overflow-hidden bg-transparent text-slate-900"
        >
          {/* Smooth Layered Hero Banner Stack */}
          <div className="grid">
            {slides.map((slide, idx) => {
              const activeIdx = slideIndex % slides.length;
              const isActive = idx === activeIdx;
              const isBefore = idx < activeIdx;
              return (
                <div
                  key={slide.id || idx}
                  aria-hidden={!isActive}
                  style={{ gridArea: "1 / 1" }}
                  className={`transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
                    isActive
                      ? "opacity-100 scale-100 translate-x-0 z-10 pointer-events-auto"
                      : isBefore
                        ? "opacity-0 scale-[0.985] -translate-x-8 z-0 pointer-events-none"
                        : "opacity-0 scale-[0.985] translate-x-8 z-0 pointer-events-none"
                  }`}
                >
                  {slide.slide_type === "banner" ? (
                    <div
                      onClick={() => isActive && handleSlideClick(slide)}
                      className="relative w-full cursor-pointer group overflow-hidden flex items-center justify-center select-none bg-slate-950 min-h-[180px] xs:min-h-[220px] sm:min-h-[300px] md:min-h-[380px]"
                    >
                      <img
                        src={getOptimizedImageUrl(slide.image, "hero")}
                        alt={ar ? slide.title_ar : slide.title_en}
                        loading={idx === 0 ? "eager" : "lazy"}
                        {...(isActive ? ({ fetchpriority: "high" } as Record<string, string>) : {})}
                        decoding="async"
                        onError={(e) => {
                          const next = getImageFallbackUrl(e.currentTarget.src, slide.image);
                          if (next === "/product-placeholder.svg") e.currentTarget.onerror = null;
                          e.currentTarget.src = next;
                        }}
                        className="w-full h-auto max-h-[260px] xs:max-h-[320px] sm:max-h-[420px] md:max-h-[480px] object-cover sm:object-contain mx-auto transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.015]"
                      />
                      <ProductWatermark size="md" className="bottom-4 end-4" />
                      {slide.badge && (ar || slideTextEn(slide, 'badge')) && (
                        <div className="absolute top-3 start-4 sm:top-5 sm:start-8 z-10 pointer-events-none">
                          <span className="joe-shimmer-badge inline-block px-3 py-1 rounded-full bg-slate-900/90 backdrop-blur-md text-amber-400 text-xs sm:text-sm font-black shadow-lg border border-amber-400/40 font-cairo">
                            {ar ? slide.badge : slideTextEn(slide, 'badge')}
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="relative min-h-[220px] xs:min-h-[250px] sm:min-h-[320px] md:min-h-[420px] flex flex-row items-center justify-between px-4 py-5 xs:px-6 xs:py-6 sm:px-10 sm:py-10 md:px-14 md:py-14 gap-3 sm:gap-8 select-none">
                      {/* Left/Start: Promotional Text & Action */}
                      <div className="w-[58%] sm:w-[58%] md:w-3/5 space-y-2 xs:space-y-2.5 sm:space-y-4 z-10 text-start">
                        <h2
                          onClick={() => isActive && handleSlideClick(slide)}
                          className="text-sm xs:text-base sm:text-2xl md:text-4xl font-black font-cairo text-slate-900 leading-snug sm:leading-tight line-clamp-2 cursor-pointer hover:text-amber-700 transition-colors"
                        >
                          {ar ? slide.title_ar : slide.title_en}
                        </h2>

                        <p className="text-xs sm:text-sm md:text-base text-slate-600 leading-relaxed line-clamp-1 sm:line-clamp-2 hidden xs:block">
                          {ar ? slide.subtitle_ar : slide.subtitle_en}
                        </p>

                        <div className="flex items-center gap-2 sm:gap-3 pt-0.5 sm:pt-1 flex-wrap">
                          {settings?.hide_all_prices === true ? (
                            <a
                              href={generateWhatsAppWebLink(
                                settings?.store_whatsapp || '201554826209',
                                ar
                                  ? `أهلاً، عاوز أسأل عن السعر والعروض المتاحة:\n${slide.title_ar || ''}`
                                  : `Hi, I'd like to ask about prices and offers for:\n${slide.title_en || slide.title_ar || ''}`
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-black text-emerald-700 hover:text-emerald-800 hover:underline"
                            >
                              <MessageCircle className="w-4 h-4 shrink-0" />
                              <span>{ar ? ASK_PRICE_WHATSAPP_AR : ASK_PRICE_WHATSAPP_EN}</span>
                            </a>
                          ) : slide.price && (
                            <div className="flex items-baseline gap-1.5 sm:gap-2">
                              <strong className="text-sm xs:text-base sm:text-2xl md:text-3xl font-black text-slate-950 font-outfit">
                                {slide.price} {ar ? "ج.م" : "EGP"}
                              </strong>
                              {slide.oldPrice && (
                                <del className="text-[10px] xs:text-xs sm:text-sm md:text-base text-slate-400 font-outfit">
                                  {slide.oldPrice} {ar ? "ج.م" : "EGP"}
                                </del>
                              )}
                            </div>
                          )}
                          {slide.tag && (ar || slideTextEn(slide, 'tag')) && (
                            <span className="hidden sm:inline-block px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-xs font-semibold border border-slate-200">
                              {ar ? slide.tag : slideTextEn(slide, 'tag')}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 sm:gap-3 pt-1.5 sm:pt-2">
                          <button
                            type="button"
                            onClick={() => isActive && handleSlideClick(slide)}
                            className="px-4 sm:px-6 py-2 sm:py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs sm:text-sm md:text-base flex items-center gap-1.5 sm:gap-2 shadow-sm transition-all active:scale-95 cursor-pointer"
                          >
                            <span>{ar ? "تسوق العرض" : "Shop Offer"}</span>
                            <Arrow size={14} className="sm:w-4 sm:h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => shop()}
                            className="hidden md:flex px-5 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm items-center gap-2 border border-slate-200 transition-all cursor-pointer"
                          >
                            <span>{ar ? "اكتشف الكتالوج" : "Explore Catalog"}</span>
                            <DiagonalArrow size={16} />
                          </button>
                        </div>
                      </div>

                      {/* Right/End: Large Prominent Product Cutout Image */}
                      <div className="w-[42%] sm:w-[42%] md:w-2/5 flex items-center justify-center z-10 shrink-0">
                        <button
                          type="button"
                          onClick={() => isActive && handleSlideClick(slide)}
                          className="relative group cursor-pointer focus:outline-none flex items-center justify-center p-1 sm:p-2"
                        >
                          <img
                            src={getOptimizedImageUrl(slide.image, "hero")}
                            alt={ar ? slide.title_ar : slide.title_en}
                            loading={idx === 0 ? "eager" : "lazy"}
                            {...(isActive ? ({ fetchpriority: "high" } as Record<string, string>) : {})}
                            decoding="async"
                            onError={(e) => {
                              const next = getImageFallbackUrl(e.currentTarget.src, slide.image);
                              if (next === "/product-placeholder.svg") e.currentTarget.onerror = null;
                              e.currentTarget.src = next;
                            }}
                            className={`max-h-[160px] xs:max-h-[190px] sm:max-h-[270px] md:max-h-[360px] w-auto object-contain transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] drop-shadow-md ${
                              isActive ? "joe-hero-float scale-100 group-hover:scale-105" : "scale-95"
                            }`}
                          />
                          <ProductWatermark size="md" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Subtle Desktop Prev/Next Banner Controls */}
          {slides.length > 1 && (
            <>
              <button
                type="button"
                aria-label={ar ? "البانر السابق" : "Previous banner"}
                onClick={() => setSlideIndex((prev) => (prev - 1 + slides.length) % slides.length)}
                className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/85 hover:bg-white text-slate-900 backdrop-blur-md border border-slate-200/80 shadow-md items-center justify-center z-20 opacity-0 group-hover/hero:opacity-100 transition-all duration-300 hover:scale-105 active:scale-95"
              >
                <ArrowLeft size={18} />
              </button>
              <button
                type="button"
                aria-label={ar ? "البانر التالي" : "Next banner"}
                onClick={() => setSlideIndex((prev) => (prev + 1) % slides.length)}
                className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/85 hover:bg-white text-slate-900 backdrop-blur-md border border-slate-200/80 shadow-md items-center justify-center z-20 opacity-0 group-hover/hero:opacity-100 transition-all duration-300 hover:scale-105 active:scale-95"
              >
                <ArrowRight size={18} />
              </button>
            </>
          )}

          {/* Dots Pagination + Animated Progress Bar */}
          {slides.length > 1 && (
            <>
              <div className="absolute bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1.5 sm:gap-2 z-20 bg-white/85 backdrop-blur-md px-3 py-1 rounded-full border border-slate-200/70 shadow-xs">
                {slides.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={ar ? `انتقل إلى العرض ${idx + 1}` : `Go to slide ${idx + 1}`}
                    onClick={() => setSlideIndex(idx)}
                    className={`h-2 rounded-full transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      (slideIndex % slides.length) === idx
                        ? "w-6 bg-slate-900"
                        : "w-2 bg-slate-300 hover:bg-slate-400"
                    }`}
                  />
                ))}
              </div>
              <div key={`prog-${slideIndex % slides.length}`} className="joe-hero-progress" aria-hidden="true">
                <div className="joe-hero-progress-fill" />
              </div>
            </>
          )}
        </div>
      </section>

      {/* ==============================================================
          2. STORE TRUST STRIP (Dubai Phone style trust signals)
         ============================================================== */}
      <div className="joe-service-strip mt-6">
        <div className="joe-container joe-service-items">
          {[
            {
              icon: PackageCheck,
              a: "فحص فني وأجهزة أصلية",
              e: "100% Tested & Genuine",
            },
            {
              icon: Truck,
              a: "توصيل سريع لكافة المحافظات",
              e: "Fast Delivery Nationwide",
            },
            {
              icon: CreditCard,
              a: "دفع عند الاستلام · InstaPay · Vodafone Cash",
              e: "COD · InstaPay · Vodafone Cash",
            },
            {
              icon: ShieldCheck,
              a: "قطع أصلية ومعتمدة 100%",
              e: "100% Original & Certified",
            },
          ].map(({ icon: Icon, a, e }, index) => (
            <button
              type="button"
              key={e}
              className="text-start"
              onClick={() =>
                openDetails({
                  title: ar ? a : e,
                  description:
                    index === 0
                      ? ar
                        ? "تخضع الأجهزة لفحص فني دقيق لأكثر من 30 نقطة، مع إرفاق تفاصيل الضمان للمنتجات المشمولة بالضمان وفاتورة شراء معتمدة."
                        : "Devices undergo a 30-point technical inspection, with warranty terms listed on warranted items and an official receipt."
                      : index === 1
                      ? ar
                        ? "شحن سريع لكافة محافظات مصر. يتم تأكيد الموعد والتفاصيل هاتفياً قبل خروج الشحنة."
                        : "Fast shipping to all Egyptian governorates with phone confirmation."
                      : index === 2
                      ? ar
                        ? "خيارات دفع مرنة تشمل الدفع نقداً عند الاستلام، أو التحويل الفوري عبر InstaPay ومحافظ Vodafone Cash."
                        : "Flexible payment options: Cash on delivery, InstaPay, and Vodafone Cash."
                      : ar
                      ? "منتجات أصلية من كبرى الشركات العالمية مثل Apple وAnker وONMUST وJoyroom."
                      : "Genuine products from leading global brands.",
                  facts:
                    index === 1 && settings.free_shipping_enabled !== false && (settings.free_shipping_threshold ?? 2500) > 0
                      ? [
                          {
                            label: ar ? "حد الشحن المجاني" : "Free Shipping Threshold",
                            value: `${settings.free_shipping_threshold ?? 2500} ${ar ? "ج.م" : "EGP"}`,
                          },
                        ]
                      : [],
                  actions: [
                    {
                      label: ar ? "المساعدة والتواصل" : "Help & Contact",
                      run: () => navigate("help"),
                    },
                  ],
                })
              }
            >
              <Icon size={19} strokeWidth={1.5} className="text-amber-600" />
              <span>{ar ? a : e}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ==============================================================
          2B. LOYALTY POINTS & REWARDS SPOTLIGHT (نظام النقاط والمكافآت)
          ============================================================== */}
      {settings.points_settings?.enabled !== false && (
        <section className="joe-container my-5" data-testid="home-points-banner">
          <div className="rounded-3xl bg-gradient-to-l from-slate-950 via-slate-900 to-amber-950 text-white p-5 sm:p-6 shadow-md border border-amber-500/30 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0 shadow-sm">
                <Coins className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-[11px] font-black">
                    {ar ? "جديد • نظام النقاط والمكافآت" : "NEW • Rewards Program"}
                  </span>
                  {settings.points_settings?.welcome_discount_code && (
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[11px] font-bold font-outfit">
                      {ar ? `كود ترحيب: ${settings.points_settings.welcome_discount_code}` : `Code: ${settings.points_settings.welcome_discount_code}`}
                    </span>
                  )}
                </div>
                <h2 className="text-base sm:text-lg font-black text-white">
                  {ar
                    ? `اجمع نقاطك من أول حساب (+${settings.points_settings?.welcome_bonus_points ?? 50} نقطة)، وكل طلب، وكل تعليق!`
                    : `Earn +${settings.points_settings?.welcome_bonus_points ?? 50} welcome points, order points & review rewards!`}
                </h2>
                <p className="text-xs text-slate-300">
                  {ar
                    ? `${settings.points_settings?.points_per_100_egp ?? 5} نقاط لكل 100 ج.م على طلباتك + ${settings.points_settings?.review_bonus_points ?? 20} نقطة على تقييم المنتجات — حوّلها لخصم مباشر في طلبك القادم.`
                    : `${settings.points_settings?.points_per_100_egp ?? 5} pts per 100 EGP + ${settings.points_settings?.review_bonus_points ?? 20} pts per product review.`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                data-testid="home-points-cta"
                onClick={() => navigate("points")}
                className="px-5 py-3 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs sm:text-sm inline-flex items-center gap-2 shadow-sm transition-transform active:scale-95 cursor-pointer"
              >
                <Gift className="w-4 h-4" />
                <span>{ar ? "صفحة نقاطي ومكافآتي" : "Open My Points & Rewards"}</span>
                <ArrowUpLeft className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ==============================================================
          3. SHOP BY CATEGORY (تسوق حسب الفئات - Dubai Phone Style)
         ============================================================== */}
      <section className="joe-container joe-section" data-reveal>
        <div className="joe-section-heading">
          <div>
            <span className="joe-eyebrow">
              {ar ? "اكتشف الأقسام" : "BROWSE CATEGORIES"}
            </span>
            <h2 className="text-xl sm:text-2xl md:text-3xl font-black text-slate-900">
              {ar ? "تسوق حسب الفئات" : "Shop by Category"}
            </h2>
          </div>
          <button onClick={() => shop()} className="joe-text-link">
            {ar ? "كل الأقسام" : "All categories"}
            <Arrow size={17} />
          </button>
        </div>

        {/* Animated, Bidirectional Touch-Swipeable Category Carousel */}
        <InfiniteCarouselMarquee
          ariaLabel={ar ? "تسوق حسب الفئات" : "Shop by Category"}
          cycleDurationSec={52}
          itemsCount={activeCategories.length}
          trackClassName="gap-4"
          ar={ar}
          stepPx={280}
          renderCopy={(copyIdx) =>
            activeCategories.map(({ key, ar: title, en, image }) => {
              const count = countProductsInCategory(products, key);
              return (
                <button
                  key={`${key}-${copyIdx}`}
                  type="button"
                  onClick={() => shop(key)}
                  className="joe-category-circle group focus:outline-none"
                >
                  <div className="joe-category-circle-img">
                    <img
                      src={getOptimizedImageUrl(image, "thumb")}
                      alt={ar ? title : en}
                      width={72}
                      height={72}
                      decoding="async"
                      onError={(e) => {
                        const next = getImageFallbackUrl(e.currentTarget.src, image);
                        if (next === "/product-placeholder.svg") e.currentTarget.onerror = null;
                        e.currentTarget.src = next;
                      }}
                      className="w-full h-full object-contain p-1.5 group-hover:scale-110 transition-transform duration-300"
                      loading="lazy"
                    />
                  </div>
                  <strong className="text-xs sm:text-sm font-bold text-slate-800 group-hover:text-amber-700 transition-colors line-clamp-1">
                    {ar ? title : en}
                  </strong>
                  <span className="text-[11px] text-slate-500 font-outfit">
                    {count > 0 ? `${count} ${ar ? "منتج" : "items"}` : (ar ? "تصفح القسم" : "Explore")}
                  </span>
                </button>
              );
            })
          }
        />

        {/* Dedicated Chargers & Cables Interactive Subsections Showcase */}
        <div className="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
          {/* Wall, Car, Wireless & Desktop Chargers */}
          <div className="rounded-3xl border border-amber-200/80 bg-gradient-to-br from-amber-50/75 via-white to-slate-50 p-4 sm:p-5 shadow-xs space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-2xl bg-amber-500 text-black flex items-center justify-center shadow-sm">
                  <BatteryCharging className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-sm sm:text-base font-black text-slate-900">
                    {ar ? "أقسام الشواحن بكل أنواعها" : "Chargers by Type & Power"}
                  </h3>
                  <p className="text-[11px] text-slate-600">
                    {ar ? "شواحن جدارية GaN، ميني، شواحن سيارات ولاسلكية MagSafe" : "GaN Wall, Compact Mini, Car PD & Wireless MagSafe"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => shop("chargers")}
                className="text-xs font-bold text-amber-700 hover:underline whitespace-nowrap flex items-center gap-1"
              >
                <span>{ar ? "كل الشواحن" : "All chargers"}</span>
                <Arrow size={14} />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {CHARGING_SUBSECTIONS.filter((s) => s.group === "chargers").map((sub) => (
                <button
                  key={sub.key}
                  type="button"
                  onClick={() =>
                    navigate("catalog", undefined, {
                      category: sub.targetCategory,
                      sub: sub.key,
                      search: "",
                    })
                  }
                  className="group/sub flex items-center gap-2.5 p-2 rounded-2xl bg-white border border-slate-200/90 hover:border-amber-400 hover:bg-amber-50/40 text-start transition-all duration-200 hover:-translate-y-0.5 hover:shadow-sm"
                >
                  <img
                    src={getOptimizedImageUrl(sub.image, "thumb")}
                    alt={ar ? sub.ar : sub.en}
                    width={40}
                    height={40}
                    decoding="async"
                    onError={(e) => {
                      const next = getImageFallbackUrl(e.currentTarget.src, sub.image);
                      if (next === "/product-placeholder.svg") e.currentTarget.onerror = null;
                      e.currentTarget.src = next;
                    }}
                    className="w-10 h-10 rounded-xl object-contain bg-slate-50 p-0.5 shrink-0 border border-slate-100 group-hover/sub:scale-105 transition-transform"
                    loading="lazy"
                  />
                  <span className="text-[11px] font-bold text-slate-800 group-hover/sub:text-amber-800 leading-snug line-clamp-2">
                    {ar ? sub.ar : sub.en}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Cables Subsections (iPhone Lightning, C-to-C, USB-A to C, Micro, 3-in-1) */}
          <div className="rounded-3xl border border-slate-200 bg-gradient-to-br from-slate-50 via-white to-amber-50/40 p-4 sm:p-5 shadow-xs space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-2xl bg-slate-900 text-amber-400 flex items-center justify-center shadow-sm">
                  <Cable className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-sm sm:text-base font-black text-slate-900">
                    {ar ? "أقسام الكابلات حسب السوكيت" : "Cables by Connector"}
                  </h3>
                  <p className="text-[11px] text-slate-600">
                    {ar ? "كابلات iPhone Lightning وUSB-C إلى USB-C وUSB-A وMicro و3×1" : "Lightning, Type-C to Type-C, USB-A to Type-C, Micro & 3-in-1"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => shop("cables")}
                className="text-xs font-bold text-slate-900 hover:text-amber-700 hover:underline whitespace-nowrap flex items-center gap-1"
              >
                <span>{ar ? "كل الكابلات" : "All cables"}</span>
                <Arrow size={14} />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {CHARGING_SUBSECTIONS.filter((s) => s.group === "cables").map((sub) => (
                <button
                  key={sub.key}
                  type="button"
                  onClick={() =>
                    navigate("catalog", undefined, {
                      category: sub.targetCategory,
                      sub: sub.key,
                      search: "",
                    })
                  }
                  className="group/sub flex items-center gap-2.5 p-2 rounded-2xl bg-white border border-slate-200/90 hover:border-amber-400 hover:bg-amber-50/40 text-start transition-all duration-200 hover:-translate-y-0.5 hover:shadow-sm"
                >
                  <img
                    src={getOptimizedImageUrl(sub.image, "thumb")}
                    alt={ar ? sub.ar : sub.en}
                    width={40}
                    height={40}
                    decoding="async"
                    onError={(e) => {
                      const next = getImageFallbackUrl(e.currentTarget.src, sub.image);
                      if (next === "/product-placeholder.svg") e.currentTarget.onerror = null;
                      e.currentTarget.src = next;
                    }}
                    className="w-10 h-10 rounded-xl object-contain bg-slate-50 p-0.5 shrink-0 border border-slate-100 group-hover/sub:scale-105 transition-transform"
                    loading="lazy"
                  />
                  <span className="text-[11px] font-bold text-slate-800 group-hover/sub:text-amber-800 leading-snug line-clamp-2">
                    {ar ? sub.ar : sub.en}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ==============================================================
          4. SHOP BY BRAND (تسوق حسب الماركة مع أنيميشن متحرك مستمر)
         ============================================================== */}
      {allBrands.length > 0 && (
        <section className="joe-container joe-section" data-reveal>
          <div className="joe-section-heading">
            <div>
              <span className="joe-eyebrow">
                {ar ? "العلامات التجارية المعتمدة" : "OFFICIAL PARTNERS"}
              </span>
              <h2 className="text-xl sm:text-2xl md:text-3xl font-black text-slate-900">
                {ar ? "تسوق حسب العلامة التجارية" : "Shop by Brand"}
              </h2>
            </div>
            <button onClick={() => navigate("brands")} className="joe-text-link">
              {ar ? "كل الماركات" : "All brands"}
              <Arrow size={17} />
            </button>
          </div>

          {/* Continuous Infinite Gliding Marquee (Bidirectional touch-swipe, drag & arrow buttons) */}
          <InfiniteCarouselMarquee
            ariaLabel={ar ? "تسوق حسب العلامة التجارية" : "Shop by Brand"}
            cycleDurationSec={80}
            itemsCount={allBrands.length}
            trackClassName="gap-3.5"
            ar={ar}
            stepPx={260}
            renderCopy={(copyIdx) =>
              allBrands.map((brand) => (
                <button
                  key={`${brand}-${copyIdx}`}
                  type="button"
                  onClick={() =>
                    navigate("catalog", undefined, {
                      category: "all",
                      brand,
                      search: "",
                    })
                  }
                  className="joe-brand-pill"
                  title={
                    ar
                      ? `عرض جميع منتجات ماركة ${brand}`
                      : `View all ${brand} products`
                  }
                >
                  <Award className="w-4 h-4 text-amber-500 flex-shrink-0" />
                  <span>{brand}</span>
                </button>
              ))
            }
          />
        </section>
      )}

      {/* ==============================================================
          5. FLASH DEALS & OFFERS (عروض وتخفيضات حصرية - 2 منتجات بالموبايل)
         ============================================================== */}
      {offers.length > 0 && (
        <section className="joe-container joe-section" data-reveal>
          <div className="joe-section-heading">
            <div>
              <span className="joe-eyebrow flex items-center gap-1.5 text-rose-600 font-bold">
                <Flame className="w-4 h-4 text-rose-600 fill-rose-600 animate-pulse" />
                <span>{ar ? "عروض لفترة محدودة" : "LIMITED TIME DEALS"}</span>
              </span>
              <h2 className="text-xl sm:text-2xl md:text-3xl font-black text-slate-900">
                {ar ? "أقوى عروض وتخفيضات جو ستور" : "Top Store Offers & Deals"}
              </h2>
            </div>
            <button
              onClick={() =>
                navigate("deals", undefined, { category: "all", search: "" })
              }
              className="joe-text-link text-rose-600 font-bold hover:underline"
            >
              {ar ? "جميع العروض" : "All deals"}
              <Arrow size={17} />
            </button>
          </div>

          {/* Guaranteed 2 products per row on mobile (grid-cols-2) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 sm:gap-4 md:gap-6">
            {offers.map((product, idx) => (
              <ProductCard key={product.id} product={product} priority={idx < 4} />
            ))}
          </div>
        </section>
      )}

      {/* ==============================================================
          6. THE JOE SELECTION (الأكثر طلباً ومبيعاً - 2 منتجات بالموبايل)
         ============================================================== */}
      <section className="joe-container joe-section" data-reveal>
        <div className="joe-section-heading">
          <div>
            <span className="joe-eyebrow">
              {personalized
                ? ar
                  ? "على ذوقك"
                  : "JUST FOR YOU"
                : ar
                  ? "من تشكيلة JOE Store"
                  : "THE JOE SELECTION"}
            </span>
            <h2 className="text-xl sm:text-2xl md:text-3xl font-black text-slate-900">
              {ar ? "اختيارات تستاهل تبص عليها" : "Worth a closer look"}
            </h2>
          </div>
          <button
            className="joe-text-link"
            onClick={() => shop(activeCollection)}
          >
            {ar ? "تسوق الكل" : "Shop all"}
            <Arrow size={17} />
          </button>
        </div>

        {/* Category Filter Tabs */}
        <div
          className="joe-collection-tabs"
          role="group"
          aria-label={ar ? "تصفية اختيارات المتجر" : "Filter store picks"}
        >
          {[
            { key: "all", a: "اختياراتنا", e: "Our picks" },
            { key: "headsets", a: "سماعات لاسلكية وAirPods", e: "Headsets" },
            { key: "chargers", a: "شواحن سريعة", e: "Chargers" },
            { key: "smartwatches", a: "ساعات ذكية", e: "Watches" },
            { key: "powerbanks", a: "بنوك طاقة", e: "Power banks" },
            { key: "smart_rings", a: "خواتم التسبيح", e: "Smart Rings" },
            { key: "cases_protection", a: "جرابات وحماية", e: "Cases" },
          ].map(({ key, a, e }) => (
            <button
              key={key}
              aria-pressed={activeCollection === key}
              onClick={() => setActiveCollection(key as CategoryKey)}
            >
              {ar ? a : e}
            </button>
          ))}
        </div>

        {/* Guaranteed 2 products per row on mobile (grid-cols-2) */}
        {isCatalogLoading && featured.length === 0 ? (
          <ProductGridSkeleton count={8} />
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 sm:gap-4 md:gap-6">
            {featured.map((product, idx) => (
              <ProductCard key={product.id} product={product} priority={offers.length === 0 && idx < 4} />
            ))}
          </div>
        )}
        {!isCatalogLoading && !featured.length && (
          <p className="joe-empty-note">
            {ar ? "بنجهّز لك التشكيلة…" : "Getting the collection ready…"}
          </p>
        )}
      </section>

      {/* ==============================================================
          7. SMARTPHONES COLLECTION (قسم الموبايلات - 2 منتجات بالموبايل)
         ============================================================== */}
      {phones.length > 0 && (
        <section className="joe-container joe-section" data-reveal>
          <div className="joe-section-heading">
            <div>
              <span className="joe-eyebrow">
                {ar ? "جاهز للتغيير؟" : "READY FOR AN UPGRADE?"}
              </span>
              <h2 className="text-xl sm:text-2xl md:text-3xl font-black text-slate-900">
                {ar ? "أحدث الموبايلات والهواتف الذكية" : "Latest Smartphones"}
              </h2>
            </div>
            <button
              className="joe-text-link"
              onClick={() => shop("smartphones")}
            >
              {ar ? "كل الموبايلات" : "All phones"}
              <Arrow size={17} />
            </button>
          </div>

          {/* Guaranteed 2 products per row on mobile (grid-cols-2) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 sm:gap-4 md:gap-6">
            {phones.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        </section>
      )}

      {/* ==============================================================
          7.B. BRAND AFFINITY (ترشيحات ذكية بناءً على الماركة المفضلة للعميل)
         ============================================================== */}
      {brandAffinityProducts.length > 0 && userPreferredBrand && (
        <section className="joe-container joe-section" data-reveal>
          <div className="joe-section-heading">
            <div>
              <span className="joe-eyebrow">
                {ar ? `لأنك مهتم بمنتجات ${userPreferredBrand}` : `MORE FROM ${userPreferredBrand.toUpperCase()}`}
              </span>
              <h2 className="text-xl sm:text-2xl md:text-3xl font-black text-slate-900">
                {ar ? `تشكيلة مختارة من ${userPreferredBrand}` : `Recommended from ${userPreferredBrand}`}
              </h2>
            </div>
            <button
              className="joe-text-link"
              onClick={() =>
                navigate("catalog", undefined, {
                  category: "all",
                  brand: userPreferredBrand,
                  search: "",
                })
              }
            >
              {ar ? `كل منتجات ${userPreferredBrand}` : `All ${userPreferredBrand}`}
              <Arrow size={17} />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 sm:gap-4 md:gap-6">
            {brandAffinityProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        </section>
      )}

      {/* ==============================================================
          7.C. RECENTLY VIEWED (منتجات شاهدها العميل مؤخراً)
         ============================================================== */}
      {recentlyViewed.length > 0 && (
        <section className="joe-container joe-section" data-testid="home-recently-viewed" data-reveal>
          <div className="joe-section-heading">
            <div>
              <span className="joe-eyebrow">
                {ar ? "سجل تصفحك" : "RECENTLY VIEWED"}
              </span>
              <h2 className="text-xl sm:text-2xl md:text-3xl font-black text-slate-900">
                {ar ? "منتجات شاهدتها مؤخراً" : "Recently Viewed Products"}
              </h2>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  writeStoredJson("joe_recent_products", []);
                  setRecentVersion((v) => v + 1);
                }}
                className="text-xs text-slate-500 hover:text-rose-600 transition-colors font-medium"
              >
                {ar ? "مسح السجل" : "Clear"}
              </button>
              <button
                className="joe-text-link"
                onClick={() => navigate("catalog", undefined, { search: "" })}
              >
                {ar ? "الكتالوج" : "Catalog"}
                <Arrow size={17} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 sm:gap-4 md:gap-6">
            {recentlyViewed.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        </section>
      )}

      {/* ==============================================================
          8. ASSISTANT & BUNDLES (مساعد الشراء وتجميع الباقات)
         ============================================================== */}
      <section
        className="joe-container joe-section joe-discovery-grid"
        data-reveal
      >
        <SpotlightCard className="joe-discovery-card joe-discovery-a">
          <div>
            <span className="joe-eyebrow">
              {ar ? "اختيار أسهل" : "FIND YOUR FIT"}
            </span>
            <h2 className="text-xl sm:text-2xl font-bold">
              {ar ? (
                <>
                  مش عارف تبدأ
                  <br />
                  منين؟
                </>
              ) : (
                <>
                  Not sure
                  <br />
                  where to start?
                </>
              )}
            </h2>
            <p>
              {ar
                ? "نوع المنتج وميزانيتك… ونقرّب لك الاختيارات."
                : "Tell us your category and budget. We’ll narrow it down."}
            </p>
            <button
              onClick={() => navigate("finder")}
              className="joe-button joe-button-dark"
            >
              {ar ? "جرّب مساعد الشراء" : "Try the buying assistant"}
              <Arrow size={17} />
            </button>
          </div>
          <SlidersHorizontal
            className="joe-discovery-graphic"
            strokeWidth={0.7}
            aria-hidden="true"
          />
        </SpotlightCard>
        <SpotlightCard className="joe-discovery-card joe-discovery-b">
          <div>
            <span className="joe-eyebrow">
              {ar ? "كل حاجة بتكمل التانية" : "BETTER TOGETHER"}
            </span>
            <h2 className="text-xl sm:text-2xl font-bold">
              {ar ? (
                <>
                  موبايلك.
                  <br />
                  على ذوقك.
                </>
              ) : (
                <>
                  Your phone.
                  <br />
                  Your way.
                </>
              )}
            </h2>
            <p>
              {ar
                ? "اختار القطع اللي تناسبك وجمّعها في سلة واحدة."
                : "Put your everyday essentials together in one basket."}
            </p>
            <button
              onClick={() => navigate("bundles")}
              className="joe-text-link"
            >
              {ar ? "جمّع باقتك" : "Build your set"}
              <DiagonalArrow size={19} />
            </button>
          </div>
          <Layers3
            className="joe-discovery-graphic"
            strokeWidth={0.7}
            aria-hidden="true"
          />
        </SpotlightCard>
      </section>

      {/* ==============================================================
          9. VISIT US IN STORE (نوّرنا في المحل - المنصورة)
         ============================================================== */}
      <section className="joe-container joe-section" data-reveal>
        <div className="joe-visit">
          <div className="joe-visit-mark" aria-hidden="true">
            <MapPin size={65} strokeWidth={1} />
            <span dir="ltr">
              MANSOURA,
              <br />
              EGYPT.
            </span>
          </div>
          <div>
            <span className="joe-eyebrow">
              {ar ? "قريبين منك" : "COME SAY HELLO"}
            </span>
            <h2>
              {ar
                ? "منوّرنا أونلاين. نوّرنا في المحل."
                : "Great online. Even better in person."}
            </h2>
            <p>{ar ? settings.store_address_ar : settings.store_address_en}</p>
            <p className="joe-visit-hours">
              {ar ? settings.working_hours_ar : settings.working_hours_en}
            </p>
          </div>
          <a
            href={branchMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="joe-button joe-button-dark"
          >
            <MapPin size={18} />
            {ar ? "موقع الفرع على الخريطة" : "Branch Location on Maps"}
          </a>
        </div>
      </section>

      {/* ==============================================================
          10. RECENTLY VIEWED & DISCOVERY LINKS
         ============================================================== */}
      <div className="joe-container joe-last-links">
        <button
          onClick={() =>
            navigate("recent", undefined, { category: "all", search: "" })
          }
        >
          <History size={17} />
          {ar ? "ارجع للي شوفته مؤخرًا" : "Your recently viewed products"}
          <Arrow size={16} />
        </button>
        <button onClick={() => navigate("brands")}>
          {ar ? "استكشف كل الماركات" : "Explore all brands"}
          <Arrow size={16} />
        </button>
      </div>
    </div>
  );
};
