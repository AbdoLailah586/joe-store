import React, { useState, useRef, useEffect, useMemo } from 'react';
import { AnimateStorefront } from '../components/motion/AnimateStorefront';
import { normalizeProductImage, getOptimizedImageUrl, getImageFallbackUrl, compressImageFile } from '../utils/imageUrl';
import { validateImageFile } from '../utils/fileValidation';
import { ProductDetailsSkeleton } from '../components/Skeletons';
import {
  ShieldCheck,
  BatteryMedium,
  Truck,
  CheckCircle,
  ShoppingCart,
  Heart,
  Share2,
  Star,
  Sparkles,
  Check,
  Zap,
  Info,
  ExternalLink,
  Lock,
  RotateCcw,
  Flame,
  Maximize2,
  X,
  Clock,
  Plus,
  ThumbsUp,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Layers,
  SlidersHorizontal,
  ChevronRight,
  ChevronLeft,
  Eye,
  MessageCircle,
  Award,
  Camera,
  Upload,
  Coins,
  Tag
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { useStore } from '../context/StoreContext';
import { useLanguage } from '../context/LanguageContext';
import { ProductCard } from '../components/ProductCard';
import { enrichProductData, canPurchaseProduct, productNotice, priceLabel, publicSpecs, getCategoryComparisonRows } from '../utils/amazonEnricher';
import { generateWhatsAppWebLink, buildWhatsAppPriceInquiryUrl } from '../utils/whatsappService';
import { sortCatalogProducts } from '../utils/productSorting';
import { neonDb } from '../services/neonDb';
import {
  filterDisplaySpecs,
  formatProductWarranty,
  hasProductWarranty,
  isExplicitNoWarranty
} from '../utils/detailModels';
import { PaymentMethodsStrip } from '../components/PaymentMethodsStrip';
import { Product } from '../types';
import { ProductSocialPostButtons } from '../components/SocialIcons';
import { ProductWatermark } from '../components/ProductWatermark';
import { initMetaPixel, trackMetaEvent } from '../utils/metaPixel';
import { hasAnalyticsConsent, initGa4, trackGa4ViewItem } from '../utils/analytics';

function getClientSessionId(): string {
  try {
    let sid = localStorage.getItem('joe_session_id');
    if (!sid) {
      const rand = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
        : Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
      sid = `ses-${Date.now()}-${rand}`;
      localStorage.setItem('joe_session_id', sid);
    }
    return sid;
  } catch {
    return 'ses-guest';
  }
}

function getLocalSubmittedReviews(productId: string): any[] {
  try {
    const raw = localStorage.getItem(`joe_submitted_reviews_${productId}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalSubmittedReview(productId: string, review: any) {
  try {
    const list = getLocalSubmittedReviews(productId);
    const updated = [review, ...list.filter(r => r.id !== review.id)];
    localStorage.setItem(`joe_submitted_reviews_${productId}`, JSON.stringify(updated.slice(0, 20)));
  } catch {
    // ignore
  }
}

export const ProductDetails: React.FC = () => {
  const {
    selectedProductId,
    products,
    isCatalogLoading,
    addToCart,
    isInWishlist,
    toggleWishlist,
    navigate,
    goBackToListing,
    listingReturn,
    trackActivity,
    settings
  } = useStore();

  const { t, language, formatPrice, isRTL } = useLanguage();

  const catalogProduct = products.find(p => p.id === selectedProductId && p.is_active !== false) || null;
  const [fetchedProduct, setFetchedProduct] = useState<Product | null>(null);
  const [isSingleProductLoading, setIsSingleProductLoading] = useState(false);

  useEffect(() => {
    const id = selectedProductId?.trim();
    if (!id) {
      setFetchedProduct(null);
      setIsSingleProductLoading(false);
      return;
    }
    const needsFullDetails = !catalogProduct || (
      !catalogProduct.about_item?.length &&
      !catalogProduct.about_item_ar?.length &&
      !catalogProduct.about_item_en?.length &&
      !catalogProduct.feature_banners?.length &&
      !catalogProduct.data_sources?.length
    );
    if (!needsFullDetails || typeof neonDb?.getProductById !== 'function') return;
    let cancelled = false;
    if (!catalogProduct) setIsSingleProductLoading(true);
    neonDb.getProductById(id)
      .then((item) => {
        if (!cancelled && item && item.id === id && item.is_active !== false) {
          setFetchedProduct(item);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsSingleProductLoading(false);
      });
    return () => { cancelled = true; };
  }, [selectedProductId, Boolean(catalogProduct)]);

  const rawProduct = (fetchedProduct && fetchedProduct.id === selectedProductId)
    ? fetchedProduct
    : catalogProduct;

  const [selectedImage, setSelectedImage] = useState(0);
  const [selectedStorage, setSelectedStorage] = useState('');
  const [selectedColor, setSelectedColor] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [addedToast, setAddedToast] = useState(false);
  const [shareToast, setShareToast] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  // Zoom magnifier states
  const [isZooming, setIsZooming] = useState(false);
  const [zoomPos, setZoomPos] = useState({ x: 50, y: 50 });
  const imageContainerRef = useRef<HTMLDivElement>(null);
  const detailRoot = useRef<HTMLDivElement>(null);

  // Mobile touch swipe for image gallery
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
    if (touchStartX === null || touchEndX === null || !product?.images?.length) return;
    const distance = touchStartX - touchEndX;
    const minSwipeDistance = 40;
    if (product.images.length > 1) {
      if (distance > minSwipeDistance) {
        setSelectedImage((prev) => (prev + 1) % product.images.length);
      } else if (distance < -minSwipeDistance) {
        setSelectedImage((prev) => (prev - 1 + product.images.length) % product.images.length);
      }
    }
    setTouchStartX(null);
    setTouchEndX(null);
  };

  // Frequently Bought Together Bundle Selection state
  const [bundleSelected, setBundleSelected] = useState<{ [id: string]: boolean }>({});
  const [bundleToast, setBundleToast] = useState(false);

  // Review Filter & Helpful counters
  const [reviewFilter, setReviewFilter] = useState<'all' | '5' | '4'>('all');
  const [helpfulCounts, setHelpfulCounts] = useState<{ [id: string]: number }>({});
  const [userVotedHelpful, setUserVotedHelpful] = useState<{ [id: string]: boolean }>({});

  // Customer Reviews & Shadow Moderation State
  const [dbReviews, setDbReviews] = useState<any[]>([]);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [showAllReviewsModal, setShowAllReviewsModal] = useState(false);
  const [previewReviewImage, setPreviewReviewImage] = useState<string | null>(null);
  const [reviewImages, setReviewImages] = useState<string[]>([]);
  const [newReviewAuthor, setNewReviewAuthor] = useState('');
  const [newReviewPhone, setNewReviewPhone] = useState('');
  const [newReviewCity, setNewReviewCity] = useState('');
  const [newReviewRating, setNewReviewRating] = useState(5);
  const [newReviewTitle, setNewReviewTitle] = useState('');
  const [newReviewComment, setNewReviewComment] = useState('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [reviewSubmittedToast, setReviewSubmittedToast] = useState(false);

  // Enrich product data using our intelligent engine
  const enriched = rawProduct ? enrichProductData(rawProduct, products, language) : null;
  const product = rawProduct;
  const displayProductName = product
    ? (language === 'ar' ? (product.name_ar || product.name_en) : (product.name_en || product.name_ar))
    : '';

  // Dynamic category-specific specifications comparison
  const comparisonRows = useMemo(() => {
    if (!product || !enriched?.comparison_items?.length) return [];
    return getCategoryComparisonRows(product, enriched.comparison_items, language);
  }, [product, enriched?.comparison_items, language]);

  const trackedActivityRef = useRef<string>('');
  const trackedMetaViewRef = useRef<string>('');
  const trackedGaViewRef = useRef<string>('');
  const [consentTick, setConsentTick] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const bump = () => setConsentTick(c => c + 1);
    window.addEventListener('joe-cookie-consent-changed', bump);
    return () => window.removeEventListener('joe-cookie-consent-changed', bump);
  }, []);

  // Initialize bundle selection when product changes
  useEffect(() => {
    if (product && enriched) {
      setSelectedImage(0);
      setQuantity(1);
      setSelectedStorage(product.available_storages?.[0] || product.storage || '');
      const firstColor = product.available_colors?.[0];
      const localizedFirstColor = firstColor
        ? ((language === 'ar' ? (firstColor.name_ar || firstColor.name_en) : (firstColor.name_en || firstColor.name_ar)) || firstColor.hex || '')
        : (language === 'ar' ? (product.color_ar || product.color_en || '') : (product.color_en || product.color_ar || ''));
      setSelectedColor(localizedFirstColor);
      const pageTitle = language === 'ar' ? enriched.detailed_title_ar : enriched.detailed_title_en;
      document.title = `${pageTitle.slice(0, 60)} | ${language === 'ar' ? 'متجر JOE Store' : 'JOE Store'}`;

      // Select all bundle items by default
      const initialBundleMap: { [id: string]: boolean } = { [product.id]: true };
      enriched.bundle_accessories.forEach(acc => {
        initialBundleMap[acc.id] = true;
      });
      setBundleSelected(initialBundleMap);
    }
  }, [product?.id, language]);

  // Track product view, Meta ViewContent & GA4 view_item reliably after consent & settings hydrate
  useEffect(() => {
    if (!product || !enriched || !hasAnalyticsConsent()) return;
    if (trackedActivityRef.current !== product.id) {
      trackedActivityRef.current = product.id;
      trackActivity('view_product', product.id, { product_name: product.name_ar, brand: product.brand, category: product.category });
    }
    if (settings.meta_pixel_enabled !== false && settings.meta_pixel_id) {
      const metaKey = `${product.id}:${settings.meta_pixel_id}`;
      if (trackedMetaViewRef.current !== metaKey && initMetaPixel(settings.meta_pixel_id)) {
        trackedMetaViewRef.current = metaKey;
        trackMetaEvent('ViewContent', {
          content_ids: [product.id],
          content_name: product.name_ar,
          content_category: product.category,
          content_type: 'product',
          value: product.price,
          currency: 'EGP'
        });
      }
    }
    if (settings.ga4_measurement_id) {
      const gaKey = `${product.id}:${settings.ga4_measurement_id}`;
      if (trackedGaViewRef.current !== gaKey) {
        trackedGaViewRef.current = gaKey;
        initGa4(settings.ga4_measurement_id);
        trackGa4ViewItem(product);
      }
    }
  }, [product?.id, Boolean(enriched), settings.meta_pixel_id, settings.meta_pixel_enabled, settings.ga4_measurement_id, consentTick]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxOpen) setLightboxOpen(false);
        if (showReviewModal) setShowReviewModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxOpen, showReviewModal]);

  // Fetch reviews for current product (including author's pending reviews)
  useEffect(() => {
    if (!rawProduct?.id) return;
    const local = getLocalSubmittedReviews(rawProduct.id);
    setDbReviews(local);

    const sessionId = getClientSessionId();
    neonDb.getProductReviews(rawProduct.id, sessionId).then(serverReviews => {
      if (Array.isArray(serverReviews)) {
        const combined = [...serverReviews];
        local.forEach(loc => {
          if (!combined.some(s => s.id === loc.id)) {
            combined.unshift(loc);
          }
        });
        setDbReviews(combined);
      }
    }).catch(err => console.warn('Could not fetch reviews:', err));
  }, [rawProduct?.id]);

  const allReviews = useMemo(() => {
    const list: any[] = [];
    const seen = new Set<string>();

    dbReviews.forEach(r => {
      if (r && r.id && !seen.has(r.id)) {
        seen.add(r.id);
        list.push({
          id: r.id,
          author: r.author_name || r.author,
          location: r.author_phone ? (language === 'ar' ? 'مصر' : 'Egypt') : (r.location || (language === 'ar' ? 'مصر' : 'Egypt')),
          rating: Number(r.rating) || 5,
          date: r.created_at
            ? new Date(r.created_at).toLocaleDateString(language === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric' })
            : (language === 'ar' ? 'اليوم' : 'Today'),
          title: r.title || (language === 'ar' ? 'تقييم العميل' : 'Customer Review'),
          comment: r.comment,
          images: Array.isArray(r.images) ? r.images : [],
          verified_purchase: Boolean(r.verified_purchase ?? true),
          helpful_count: Number(r.helpful_count) || 0
        });
      }
    });

    (enriched?.customer_reviews || []).forEach(r => {
      if (r && r.id && !seen.has(r.id)) {
        seen.add(r.id);
        list.push(r);
      }
    });

    return list;
  }, [dbReviews, enriched?.customer_reviews, language]);

  const filteredReviews = useMemo(() => {
    return allReviews.filter(r => {
      if (reviewFilter === '5') return r.rating === 5;
      if (reviewFilter === '4') return r.rating === 4;
      return true;
    });
  }, [allReviews, reviewFilter]);

  if (!product || !enriched) {
    if (isCatalogLoading || isSingleProductLoading) {
      return <ProductDetailsSkeleton />;
    }
    return (
      <div className="max-w-4xl mx-auto px-4 py-24 text-center space-y-5">
        <h2 className="text-xl font-bold text-slate-900 font-cairo">
          {language === 'ar' ? 'عفواً، هذا المنتج غير موجود أو غير متاح حالياً' : 'This product could not be found or is currently unavailable'}
        </h2>
        <button
          onClick={() => navigate('catalog')}
          className="px-6 py-2.5 rounded-xl bg-amber-500 text-black font-bold font-cairo hover:bg-amber-400 transition-colors shadow-glow-gold"
        >
          {language === 'ar' ? 'تصفح جميع المنتجات المتاحة في المتجر' : 'Browse all available store products'}
        </button>
      </div>
    );
  }

  const hideAllPrices = settings?.hide_all_prices === true;
  const isLiked = isInWishlist(product.id);
  const canPurchase = canPurchaseProduct(product, hideAllPrices);
  const isOutOfStock = !(product.stock > 0 && product.in_stock !== false);
  const outOfStockMode: 'hide' | 'whatsapp_inquiry' =
    settings?.out_of_stock_mode === 'whatsapp_inquiry' ? 'whatsapp_inquiry' : 'hide';
  const priceInquiryUrl = hideAllPrices
    ? buildWhatsAppPriceInquiryUrl(
        settings?.store_whatsapp || '201554826209',
        product,
        language,
        typeof window !== 'undefined' ? window.location.href : undefined
      )
    : '';
  const whatsappInquiryUrl = isOutOfStock
    ? generateWhatsAppWebLink(
        settings?.store_whatsapp || '201554826209',
        language === 'ar'
          ? `أهلاً، عاوز أستفسر عن توفر المنتج ده في المخزن:\n${product.name_ar || product.name_en}\nكود المنتج: ${product.id}\n${typeof window !== 'undefined' ? window.location.href : ''}`
          : `Hi, I'd like to check availability for:\n${product.name_en || product.name_ar}\nID: ${product.id}\n${typeof window !== 'undefined' ? window.location.href : ''}`
      )
    : '';
  const notice = productNotice(product, language);
  const displayedPrice = priceLabel(product, language, formatPrice, hideAllPrices);
  const hasWarranty = hasProductWarranty(product);
  const explicitNoWarranty = isExplicitNoWarranty(product);
  const warrantyText = hasWarranty
    ? formatProductWarranty(product, language === 'ar', '', '', 'شهور', 'months')
    : '';
  const activeRawSpecs = language !== 'ar' && product.specs_en && Object.keys(product.specs_en).length > 0
    ? product.specs_en
    : (product.specs_ar && Object.keys(product.specs_ar).length > 0 ? product.specs_ar : product.specs);
  const displayedQuickSpecs = filterDisplaySpecs(enriched.quick_specs, hasWarranty);
  const displayedSpecs = filterDisplaySpecs(publicSpecs(activeRawSpecs), hasWarranty);

  // Zoom handlers
  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!imageContainerRef.current) return;
    const rect = imageContainerRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
    setZoomPos({ x, y });
  };

  const handleAddToCart = () => {
    if (!canPurchase || quantity < 1 || quantity > product.stock) return;
    addToCart(product, quantity, selectedStorage, selectedColor);
    setAddedToast(true);
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      confetti({ particleCount: 35, spread: 60, origin: { y: 0.8 } });
    }
    setTimeout(() => setAddedToast(false), 2500);
  };

  const handleBuyNow = () => {
    if (!canPurchase || quantity < 1 || quantity > product.stock) return;
    addToCart(product, quantity, selectedStorage, selectedColor);
    navigate('checkout');
  };

  const handleShareProduct = async () => {
    const shareUrl = window.location.href;
    const shareTitle = `${displayProductName} | ${language === 'ar' ? 'متجر JOE Store' : 'JOE Store'}`;
    const shareText = language === 'ar'
      ? `شاهد تفاصيل وسعر ${displayProductName} في متجر JOE Store:`
      : `Check out the details and price of ${displayProductName} at JOE Store:`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
        });
        return;
      } catch (_) {}
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareToast(true);
      setTimeout(() => setShareToast(false), 2500);
    } catch (_) {
      window.prompt(language === 'ar' ? 'انسخ رابط المنتج المباشر:' : 'Copy direct product link:', shareUrl);
    }
  };

  // Bundle pricing calculation
  const selectedBundleItems: Product[] = [
    ...(bundleSelected[product.id] ? [product] : []),
    ...enriched.bundle_accessories.filter(item => bundleSelected[item.id])
  ];

  const bundleRawTotal = selectedBundleItems.reduce((sum, item) => sum + item.price, 0);
  const bundleDiscount = 0;
  const bundleFinalTotal = bundleRawTotal - bundleDiscount;

  const handleAddBundleToCart = () => {
    if (!selectedBundleItems.length || !selectedBundleItems.every(item => canPurchaseProduct(item, hideAllPrices))) return;
    selectedBundleItems.forEach(item => {
      addToCart(item, 1);
    });
    setBundleToast(true);
    confetti({ particleCount: 60, spread: 80, origin: { y: 0.6 } });
    setTimeout(() => setBundleToast(false), 3000);
  };

  // Review helpful voter
  const handleHelpfulVote = (reviewId: string, initialCount: number) => {
    if (userVotedHelpful[reviewId]) return;
    setUserVotedHelpful(prev => ({ ...prev, [reviewId]: true }));
    setHelpfulCounts(prev => ({
      ...prev,
      [reviewId]: (prev[reviewId] ?? initialCount) + 1
    }));
  };

  // Image upload handler for customer review (max 3 images)
  const handleReviewImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || !files.length) return;
    const currentCount = reviewImages.length;
    const remaining = 3 - currentCount;
    if (remaining <= 0) {
      alert(language === 'ar' ? 'الحد الأقصى لرفع الصور هو 3 صور فقط' : 'You can upload up to 3 images only');
      return;
    }
    const toProcess = Array.from(files).slice(0, remaining);
    for (const file of toProcess) {
      const check = validateImageFile(file);
      if (!check.valid) {
        alert(check.error);
        continue;
      }
      try {
        const dataUrl = await compressImageFile(file, 800, 0.78);
        setReviewImages(prev => prev.length < 3 ? [...prev, dataUrl] : prev);
      } catch {
        alert(language === 'ar' ? 'تعذر معالجة صورة التقييم.' : 'Unable to process review image.');
      }
    }
    e.target.value = '';
  };

  // Add customer review handler (shadow moderation)
  const handleAddReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newReviewAuthor.trim() || !newReviewComment.trim() || !product?.id) return;
    if (newReviewComment.trim().length > 500) {
      alert(language === 'ar' ? 'الحد الأقصى للتعليق هو 500 حرف' : 'Comment maximum length is 500 characters');
      return;
    }

    setIsSubmittingReview(true);
    const sessionId = getClientSessionId();

    const reviewPayload = {
      product_id: product.id,
      product_name_ar: product.name_ar,
      author_name: newReviewAuthor.trim(),
      author_phone: newReviewPhone.trim() || undefined,
      session_id: sessionId,
      rating: newReviewRating,
      comment: newReviewComment.trim(),
      images: reviewImages
    };

    try {
      const res = await neonDb.submitProductReview(reviewPayload);
      const savedReview = res.success && res.review ? res.review : {
        id: `rev-local-${Date.now()}`,
        ...reviewPayload,
        status: 'pending',
        created_at: new Date().toISOString()
      };

      saveLocalSubmittedReview(product.id, savedReview);
      setDbReviews(prev => [savedReview, ...prev.filter(r => r.id !== savedReview.id)]);
      setShowReviewModal(false);
      setReviewSubmittedToast(true);
      setNewReviewAuthor('');
      setNewReviewPhone('');
      setNewReviewCity('');
      setNewReviewTitle('');
      setNewReviewComment('');
      setReviewImages([]);
      setNewReviewRating(5);
      setTimeout(() => setReviewSubmittedToast(false), 4000);
    } catch (err) {
      console.error('Error submitting review:', err);
      const fallbackReview = {
        id: `rev-local-${Date.now()}`,
        ...reviewPayload,
        status: 'pending',
        created_at: new Date().toISOString()
      };
      saveLocalSubmittedReview(product.id, fallbackReview);
      setDbReviews(prev => [fallbackReview, ...prev.filter(r => r.id !== fallbackReview.id)]);
      setShowReviewModal(false);
      setReviewSubmittedToast(true);
      setTimeout(() => setReviewSubmittedToast(false), 4000);
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const galleryImages = product.images && product.images.length > 0 ? product.images : ['/product-placeholder.svg'];

  const handleBackToCatalog = () => {
    if (typeof goBackToListing === 'function') {
      goBackToListing();
    } else {
      navigate('catalog');
    }
  };

  return (
    <div ref={detailRoot} className="joe-product-page w-full bg-slate-50 text-slate-900 font-cairo">
      <AnimateStorefront root={detailRoot} motionKey={`${product.id}-${language}`} />
      {/* 1. Amazon Top Breadcrumbs & Brand Store Strip */}
      <div className="bg-white/95 backdrop-blur-md border-b border-slate-200 shadow-xs py-3 px-4 sm:px-6 text-xs text-slate-600">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          {/* Back button & Breadcrumbs */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={handleBackToCatalog}
              data-testid="product-back-button"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-amber-50 hover:border-amber-400 text-slate-900 hover:text-amber-800 font-extrabold shadow-xs transition-all cursor-pointer shrink-0"
            >
              {isRTL ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
              <span>
                {listingReturn && listingReturn.page > 1
                  ? (language === 'ar' ? `رجوع (صفحة ${listingReturn.page})` : `Back (Page ${listingReturn.page})`)
                  : (language === 'ar' ? 'رجوع' : 'Back')}
              </span>
            </button>
            <nav className="flex items-center gap-1.5 flex-wrap">
              <button onClick={() => navigate('home')} className="hover:text-amber-700 font-semibold transition-colors">{language === 'ar' ? 'الرئيسية' : 'Home'}</button>
              <span className="text-slate-400">/</span>
              <button
                onClick={() => (listingReturn && ['catalog', 'wishlist', 'deals', 'recent'].includes(listingReturn.tab) ? handleBackToCatalog() : navigate('catalog'))}
                className="hover:text-amber-700 font-semibold transition-colors"
              >
                {language === 'ar' ? 'الهواتف والإكسسوارات' : 'Phones & Accessories'}
              </button>
              <span className="text-slate-400">/</span>
              {product.brand && (
                <>
                  <button type="button" className="text-amber-700 hover:text-amber-800 font-bold hover:underline cursor-pointer" onClick={() => navigate('catalog', undefined, { category: 'all', brand: product.brand, search: '' })}>{product.brand}</button>
                  <span className="text-slate-400">/</span>
                </>
              )}
              <span className="text-slate-900 font-bold truncate max-w-xs">{displayProductName}</span>
            </nav>
          </div>

          {/* Jump Links & Store Banner */}
          <div className="flex items-center gap-2 text-[11px]">
            <a
              href="#about-item"
              className="px-2.5 py-1 rounded-full bg-slate-50 border border-slate-200 text-slate-700 hover:border-amber-400 hover:text-amber-800 font-bold hidden md:inline-flex transition-colors"
            >
              {language === 'ar' ? 'عن السلعة' : 'About this item'}
            </a>
            <a
              href="#features-showcase"
              className="px-2.5 py-1 rounded-full bg-slate-50 border border-slate-200 text-slate-700 hover:border-amber-400 hover:text-amber-800 font-bold hidden md:inline-flex transition-colors"
            >
              {language === 'ar' ? 'ميزات المنتج' : 'Features'}
            </a>
            <a
              href="#customer-reviews"
              className="px-2.5 py-1 rounded-full bg-slate-50 border border-slate-200 text-slate-700 hover:border-amber-400 hover:text-amber-800 font-bold transition-colors inline-flex items-center gap-1"
            >
              <span>{language === 'ar' ? `التقييمات (${product.reviews_count})` : `Reviews (${product.reviews_count})`}</span>
            </a>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-12">
        {/* ==============================================================
            MAIN AMAZON 3-COLUMN PRODUCT VIEW (Gallery | Details | Buy Box)
           ============================================================== */}
        <div className="joe-product-layout grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

          {/* ------------------------------------------------------------
              COLUMN 1: Left Gallery & Mobile Buy Flow (5 cols on lg)
             ------------------------------------------------------------ */}
          <div className="lg:col-span-5 flex flex-col gap-4 items-start lg:sticky self-start" style={{ top: 'calc(var(--store-header-height, 150px) + 16px)' }}>

            {/* Gallery Wrapper (Unified Elevated Studio Card) */}
            <div className="w-full rounded-3xl bg-white border border-slate-200/90 p-3.5 sm:p-5 shadow-md space-y-3.5">
              <div className="w-full flex flex-col md:flex-row gap-3.5 items-start">
                {/* Vertical Thumbnails (Desktop/Tablet) */}
                {galleryImages.length > 1 && (
                  <div className="flex md:flex-col gap-2.5 overflow-x-auto md:overflow-y-auto max-h-[480px] scrollbar-none order-2 md:order-1 flex-shrink-0">
                    {galleryImages.map((img, idx) => (
                      <button
                        key={idx}
                        onMouseEnter={() => setSelectedImage(idx)}
                        onClick={() => setSelectedImage(idx)}
                        className={`w-14 h-14 md:w-16 md:h-16 rounded-xl overflow-hidden border-2 bg-slate-50 transition-all flex-shrink-0 relative ${
                          selectedImage === idx
                            ? 'border-amber-500 shadow-glow-gold scale-105'
                            : 'border-slate-200 opacity-75 hover:opacity-100 hover:border-slate-400'
                        }`}
                      >
                        <img
                          src={getOptimizedImageUrl(img, 'thumb')}
                          onError={e => {
                            const next = getImageFallbackUrl(e.currentTarget.src, img);
                            if (next === '/product-placeholder.svg') e.currentTarget.onerror = null;
                            e.currentTarget.src = next;
                          }}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}

                {/* Main Image with Zoom Magnifier & Mobile Swipe */}
                <div className="flex-1 w-full order-1 md:order-2 space-y-3">
                  <div
                    ref={imageContainerRef}
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleTouchEnd}
                    onMouseEnter={() => setIsZooming(true)}
                    onMouseLeave={() => setIsZooming(false)}
                    onMouseMove={handleMouseMove}
                    onClick={() => setLightboxOpen(true)}
                    className="joe-detail-gallery aspect-square w-full rounded-2xl overflow-hidden bg-slate-50 border border-slate-200 relative cursor-crosshair group select-none shadow-sm touch-pan-y"
                  >
                  {galleryImages.map((img, idx) => {
                    const n = galleryImages.length;
                    const shouldRenderImg = idx === selectedImage || idx === (selectedImage + 1) % n || idx === (selectedImage - 1 + n) % n;
                    return (
                    <div
                      key={`${product.id}-main-${idx}`}
                      className={`joe-gallery-slide absolute inset-0 flex items-center justify-center transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        selectedImage === idx
                          ? 'opacity-100 scale-100 translate-x-0 z-[1]'
                          : idx < selectedImage
                            ? 'opacity-0 scale-[0.96] -translate-x-5 pointer-events-none z-0'
                            : 'opacity-0 scale-[0.96] translate-x-5 pointer-events-none z-0'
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
                          alt={selectedImage === idx ? displayProductName : ''}
                          loading={idx === selectedImage ? 'eager' : 'lazy'}
                          {...(idx === selectedImage ? ({ fetchpriority: 'high' } as Record<string, string>) : {})}
                          decoding="async"
                          draggable={false}
                          className={`w-full h-full object-contain p-4 mix-blend-multiply transition-transform duration-200 will-change-transform ${
                            selectedImage === idx && isZooming ? 'scale-125' : 'scale-100'
                          }`}
                          style={
                            selectedImage === idx && isZooming
                              ? {
                                  transformOrigin: `${zoomPos.x}% ${zoomPos.y}%`,
                                }
                              : undefined
                          }
                        />
                      )}
                    </div>
                  );})}
                  <ProductWatermark size="lg" className="bottom-11 end-3" />

                  {/* Badges on Main Image */}
                  <div className="absolute top-3 right-3 flex flex-col gap-1.5 pointer-events-none z-10">
                    {!hideAllPrices && product.discount_percentage > 0 && (
                      <span className="joe-discount-badge px-3 py-1 rounded-xl bg-gradient-to-l from-rose-600 to-rose-500 text-white font-black text-[11px] shadow-md tracking-tight">
                        {language === 'ar' ? `خصم ${product.discount_percentage}%` : `${product.discount_percentage}% OFF`}
                      </span>
                    )}
                    {product.is_best_seller && (
                      <span className="px-3 py-1 rounded-xl bg-amber-500 text-black font-extrabold text-[11px] shadow-md flex items-center gap-1">
                        <Flame className="w-3.5 h-3.5 fill-current" />
                        {language === 'ar' ? 'الأكثر مبيعاً' : 'Best Seller'}
                      </span>
                    )}
                  </div>

                  {/* Image counter indicator (Mobile like Dubai Phone) */}
                  {galleryImages.length > 1 && (
                    <div className="md:hidden absolute top-3 left-3 bg-black/60 text-white text-[11px] font-bold px-2.5 py-0.5 rounded-full backdrop-blur-md z-10 pointer-events-none font-outfit">
                      {selectedImage + 1} / {galleryImages.length}
                    </div>
                  )}

                  {/* Gallery Navigation Arrows (Mobile always visible + Desktop gentle reveal on hover) */}
                  {galleryImages.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedImage((prev) => (prev - 1 + galleryImages.length) % galleryImages.length);
                        }}
                        aria-label={language === 'ar' ? 'الصورة السابقة' : 'Previous image'}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 md:w-9 md:h-9 rounded-full bg-white/90 hover:bg-white text-slate-800 shadow-md flex items-center justify-center z-10 md:opacity-0 md:group-hover:opacity-100 transition-all duration-300 active:scale-90"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedImage((prev) => (prev + 1) % galleryImages.length);
                        }}
                        aria-label={language === 'ar' ? 'الصورة التالية' : 'Next image'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 md:w-9 md:h-9 rounded-full bg-white/90 hover:bg-white text-slate-800 shadow-md flex items-center justify-center z-10 md:opacity-0 md:group-hover:opacity-100 transition-all duration-300 active:scale-90"
                      >
                        <ChevronRight className="w-5 h-5" />
                      </button>
                    </>
                  )}

                  {/* Mobile Pagination Dots Indicator */}
                  {galleryImages.length > 1 && (
                    <div className="md:hidden absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 z-10 bg-black/50 backdrop-blur-sm px-2.5 py-1 rounded-full pointer-events-none">
                      {galleryImages.map((_, i) => (
                        <span
                          key={i}
                          className={`h-1.5 rounded-full transition-all duration-300 ${
                            selectedImage === i ? 'w-4 bg-amber-400' : 'w-1.5 bg-white/60'
                          }`}
                        />
                      ))}
                    </div>
                  )}

                  {/* Expand Fullscreen Button */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightboxOpen(true);
                    }}
                    className="hidden md:flex absolute bottom-3 left-3 p-2 rounded-xl bg-white/95 hover:bg-white text-slate-900 backdrop-blur-md border border-slate-200 transition-all opacity-80 group-hover:opacity-100 z-10"
                    title={language === 'ar' ? 'تكبير الصورة بالحجم الكامل' : 'View full size'}
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>

                  {/* Hover zoom hint */}
                  <div className="absolute bottom-3 right-3 px-2 py-1 rounded-md bg-white/95 text-slate-600 text-[10px] pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity">
                    {language === 'ar' ? 'حرك المؤشر للتكبير' : 'Move pointer to zoom'}
                  </div>
                </div>

                {/* Share and Wishlist below image */}
                <div className="grid grid-cols-2 gap-2.5 text-xs pt-1">
                  <button
                    onClick={handleShareProduct}
                    className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-slate-200 bg-slate-50/90 hover:bg-white hover:border-amber-400 text-slate-700 hover:text-amber-700 font-bold shadow-xs transition-all cursor-pointer"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>{language === 'ar' ? 'مشاركة رابط السلعة' : 'Share product link'}</span>
                  </button>

                  <button
                    onClick={() => toggleWishlist(product.id)}
                    className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border font-bold shadow-xs transition-all cursor-pointer ${
                      isLiked
                        ? 'border-rose-300 bg-rose-50 text-rose-700'
                        : 'border-slate-200 bg-slate-50/90 hover:bg-white hover:border-rose-300 text-slate-700 hover:text-rose-700'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${isLiked ? 'fill-rose-500 text-rose-700' : ''}`} />
                    <span>{isLiked ? (language === 'ar' ? 'في قائمة الرغبات' : 'In wishlist') : (language === 'ar' ? 'إضافة للرغبات' : 'Add to wishlist')}</span>
                  </button>
                </div>
              </div>
            </div>
            </div>

            {/* MOBILE ONLY: Brand Link, Title, Rating, Social Proof */}
            <div className="lg:hidden rounded-3xl bg-white border border-slate-200/90 p-4 shadow-sm space-y-2.5 w-full">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                {product.brand ? (
                  <button
                    type="button"
                    onClick={() => navigate('catalog', undefined, { category: 'all', brand: product.brand, search: '' })}
                    className="text-xs font-bold text-amber-700 hover:text-amber-800 hover:underline cursor-pointer flex items-center gap-1 transition-colors"
                    title={language === 'ar' ? `عرض جميع منتجات ماركة ${product.brand}` : `View all ${product.brand} products`}
                  >
                    <Award className="w-3.5 h-3.5 text-amber-700" />
                    <span>{product.brand}</span>
                  </button>
                ) : (
                  <span />
                )}

                {product.reviews_count > 0 && product.rating > 0 ? (
                  <a href="#customer-reviews" className="flex items-center gap-1 text-amber-700 hover:underline">
                    <span className="font-extrabold font-outfit text-sm text-slate-900">{product.rating}</span>
                    <div className="flex">
                      {[...Array(5)].map((_, i) => (
                        <Star
                          key={i}
                          className={`w-3 h-3 ${i < Math.floor(product.rating) ? 'fill-amber-400 text-amber-700' : 'text-slate-300'}`}
                        />
                      ))}
                    </div>
                    <span className="text-slate-600 text-[11px]">({product.reviews_count})</span>
                  </a>
                ) : (
                  <span className="text-[11px] text-slate-500">{language === 'ar' ? 'لا توجد تقييمات بعد' : 'No reviews yet'}</span>
                )}
              </div>

              <h1 className="text-base sm:text-xl font-black text-slate-900 font-cairo leading-snug">
                {language === 'ar' ? enriched.detailed_title_ar : enriched.detailed_title_en}
              </h1>

              {notice && (
                <p role="note" className="p-2.5 rounded-xl border border-amber-500/50 bg-amber-500/10 text-[11px] leading-relaxed text-amber-700 font-bold">
                  {notice}
                </p>
              )}

              {!!product.data_sources?.length && (
                <div className="text-[11px] text-slate-600 flex flex-wrap gap-2">
                  <span>{language === 'ar' ? 'مصادر معلومات المنتج:' : 'Product sources:'}</span>
                  {product.data_sources.filter(source => /^https?:\/\//.test(source.url)).map(source => (
                    <a key={source.url} href={source.url} target="_blank" rel="noopener noreferrer" className="text-amber-700 underline">
                      {source.title || source.url}
                    </a>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {product.is_featured && (
                  <span className="px-2 py-0.5 rounded bg-white border border-amber-500/40 text-[11px] font-bold text-amber-700 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-amber-700" />
                    <span>{language === 'ar' ? 'اختيار JOE Store' : 'JOE Store Pick'}</span>
                  </span>
                )}
              </div>
            </div>

            {/* MOBILE ONLY: Price + Stock + Action Buttons (Directly attached under image, Amazon-style) */}
            <div className="lg:hidden w-full mt-1 p-4 rounded-3xl bg-white border border-slate-200 space-y-3.5 shadow-md">
              {/* Price row */}
              <div className="space-y-2">
                {hideAllPrices ? (
                  <a
                    href={priceInquiryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 text-base sm:text-lg font-black text-emerald-700 hover:text-emerald-800 hover:underline"
                  >
                    <MessageCircle className="w-5 h-5 shrink-0" />
                    <span>{displayedPrice}</span>
                  </a>
                ) : (
                <div className="flex items-center gap-2.5 flex-wrap">
                  {product.discount_percentage > 0 && (
                    <span className="joe-discount-badge px-2.5 py-0.5 rounded-lg bg-rose-600 text-white text-sm font-black font-outfit">
                      -{product.discount_percentage}%
                    </span>
                  )}
                  <span className="text-2xl font-black text-slate-900 font-outfit">{displayedPrice}</span>
                  {product.original_price > product.price && product.price > 0 && (
                    <>
                      <span className="text-xs text-slate-500 line-through font-outfit">
                        {language === 'ar' ? `سعر القائمة: ${formatPrice(product.original_price)}` : `List price: ${formatPrice(product.original_price)}`}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-extrabold">
                        <Tag className="w-3 h-3" />
                        <span>{language === 'ar' ? <>وفر {formatPrice(product.original_price - product.price)}</> : <>Save {formatPrice(product.original_price - product.price)}</>}</span>
                      </span>
                    </>
                  )}
                </div>
                )}
                {hasWarranty && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                    <ShieldCheck className="w-3.5 h-3.5 flex-shrink-0" />
                    <span>{language === 'ar' ? `ضمان معتمد: ${warrantyText}` : `Certified warranty: ${warrantyText}`}</span>
                  </div>
                )}
                <p className="text-[11px] text-slate-600">
                  {hasWarranty
                    ? (language === 'ar'
                      ? 'تأكد من الملحقات والضمان والتوافق مع المحل قبل الشراء.'
                      : 'Confirm included items, warranty and compatibility with the store before buying.')
                    : (language === 'ar'
                      ? 'تأكد من الملحقات والتوافق مع المحل قبل الشراء.'
                      : 'Confirm included items and compatibility with the store before buying.')}
                </p>
                <PaymentMethodsStrip language={language} compact />
              </div>

              {/* Stock status */}
              <div className="space-y-1">
                <div className={`${!isOutOfStock ? 'text-emerald-700' : 'text-amber-700'} font-black text-xs sm:text-sm flex items-center gap-1.5`}>
                  <CheckCircle className="w-4 h-4" />
                  <span>
                    {!isOutOfStock
                      ? (language === 'ar'
                          ? `متوفر في المخزون: ${product.stock} قطعة`
                          : `In stock: ${product.stock} units`)
                      : outOfStockMode === 'whatsapp_inquiry'
                        ? (language === 'ar'
                            ? 'نفد من الفرع حالياً — اسأل عن توفره في المخزن عبر واتساب'
                            : 'Out of stock in store — ask on WhatsApp for warehouse availability')
                        : (language === 'ar' ? 'غير متوفر حالياً' : 'Out of stock')}
                  </span>
                </div>
                {product.stock > 0 && product.stock <= 20 && (
                  <p className="text-[11px] text-amber-700 font-bold">
                    {language === 'ar' ? `متبقي فقط ${product.stock} قطع — اطلب قريباً!` : `Only ${product.stock} left — order soon!`}
                  </p>
                )}
              </div>

              {/* Quantity Selector */}
              {!hideAllPrices && (
              <div className="space-y-1 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 font-bold">{language === 'ar' ? 'الكمية المطلوبة:' : 'Quantity:'}</span>
                  <div className="flex items-center bg-slate-100 border border-slate-200 rounded-xl px-1.5 py-1">
                    <button
                      type="button"
                      onClick={() => setQuantity(Math.max(1, quantity - 1))}
                      disabled={!canPurchase || quantity <= 1}
                      className="w-7 h-7 flex items-center justify-center text-slate-600 hover:text-slate-900 font-bold text-base disabled:opacity-30 rounded-lg hover:bg-slate-200"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={product.stock}
                      value={quantity}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        if (isNaN(val)) setQuantity(1);
                        else setQuantity(Math.max(1, Math.min(product.stock, val)));
                      }}
                      className="w-12 text-center bg-transparent font-outfit font-bold text-slate-900 text-sm focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setQuantity(Math.min(product.stock, quantity + 1))}
                      disabled={!canPurchase || quantity >= product.stock}
                      className="w-7 h-7 flex items-center justify-center text-slate-600 hover:text-slate-900 font-bold text-base disabled:opacity-30 rounded-lg hover:bg-slate-200"
                    >
                      +
                    </button>
                  </div>
                </div>
                {product.stock > 0 && quantity >= product.stock && (
                  <p className="text-[10px] text-amber-700 font-bold text-end">
                    {language === 'ar' ? `أقصى كمية يمكنك طلبها هي ${product.stock} قطع (حد المخزون المتوفر).` : `Maximum order quantity is ${product.stock} units (available stock limit).`}
                  </p>
                )}
              </div>
              )}

              {/* Action Buttons: Add to Cart & Buy Now */}
              <div className="space-y-2.5 pt-1">
                {hideAllPrices ? (
                  <a
                    href={priceInquiryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-all shadow-md"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>{displayedPrice}</span>
                  </a>
                ) : (
                <>
                {/* Add to Cart (Primary Action) */}
                <button
                  onClick={handleAddToCart}
                  disabled={!canPurchase}
                  className="joe-cta-cart w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-extrabold text-sm flex items-center justify-center gap-2 shadow-glow-gold transition-all active:scale-95 cursor-pointer"
                >
                  <ShoppingCart className="w-4 h-4" />
                  <span>{language === 'ar' ? 'أضف إلى عربة التسوق' : 'Add to Cart'}</span>
                </button>

                {/* Buy Now (Instant Checkout - Distinct Secondary CTA) */}
                {isOutOfStock && outOfStockMode === 'whatsapp_inquiry' ? (
                  <a
                    href={whatsappInquiryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-all shadow-md"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>{language === 'ar' ? 'اسأل على واتساب عن التوفر أو لتوفيره' : 'Ask on WhatsApp for availability'}</span>
                  </a>
                ) : (
                  <button
                    onClick={handleBuyNow}
                    disabled={!canPurchase}
                    className="joe-cta-buy w-full py-3.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-extrabold text-sm flex items-center justify-center gap-2 transition-all active:scale-95 shadow-md cursor-pointer"
                  >
                    <Zap className="w-4 h-4 fill-current" />
                    <span>{language === 'ar' ? 'شراء الآن (إتمام فوري)' : 'Buy Now (Instant Checkout)'}</span>
                  </button>
                )}
                </>
                )}

                <ProductSocialPostButtons product={product} language={language} />
              </div>

              {/* Toast Alerts for Mobile */}
              {addedToast && (
                <div className="p-2.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-700 text-xs font-bold flex items-center gap-2 animate-fadeIn">
                  <Check className="w-4 h-4" />
                  <span>{language === 'ar' ? 'تمت إضافة المنتج إلى عربة التسوق بنجاح!' : 'Product added to your cart successfully!'}</span>
                </div>
              )}

              {shareToast && (
                <div className="p-2.5 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-700 text-xs font-bold flex items-center gap-2 animate-fadeIn">
                  <CheckCircle className="w-4 h-4 text-amber-700" />
                  <span>{language === 'ar' ? 'تم نسخ الرابط بنجاح! يمكنك مشاركته الآن' : 'Link copied! Ready to share'}</span>
                </div>
              )}
            </div>
          </div>

          {/* ------------------------------------------------------------
              COLUMN 2: Center Product Details (4 cols on lg — Modular Elevated Cards)
             ------------------------------------------------------------ */}
          <div className="lg:col-span-4 space-y-4">
            {/* DESKTOP ONLY: Card 2A — Brand, Title, SKU & Social Proof */}
            <div className="hidden lg:block rounded-3xl bg-white border border-slate-200/90 p-5 shadow-md space-y-4">
              {/* Brand Store Pill + SKU Chip */}
              <div>
                <div className="flex items-center justify-between gap-2 flex-wrap mb-2.5">
                  {product.brand ? (
                    <button
                      type="button"
                      onClick={() => navigate('catalog', undefined, { category: 'all', brand: product.brand, search: '' })}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-50 border border-slate-200 hover:border-amber-400 text-xs font-extrabold text-slate-800 hover:text-amber-700 cursor-pointer transition-all shadow-xs"
                      title={language === 'ar' ? `عرض جميع منتجات ماركة ${product.brand}` : `View all ${product.brand} products`}
                    >
                      <Award className="w-3.5 h-3.5 text-amber-600" />
                      <span>{product.brand}</span>
                    </button>
                  ) : (
                    <span />
                  )}

                  <div className="flex items-center gap-2 text-[11px] font-outfit">
                    {enriched.asin && (
                      <span className="px-2 py-0.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-600 font-semibold">
                        ASIN: <strong className="text-slate-900">{enriched.asin}</strong>
                      </span>
                    )}
                    <span className="px-2.5 py-0.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-600 font-semibold">
                      SKU: <strong className="text-slate-900">{product.sku || product.id}</strong>
                    </span>
                  </div>
                </div>

                {/* Detailed Title */}
                <h1 key={`${product.id}-${language}`} data-split-title className="text-xl xl:text-[22px] font-black text-slate-900 font-cairo leading-snug">
                  {language === 'ar' ? enriched.detailed_title_ar : enriched.detailed_title_en}
                </h1>
                {notice && <p role="note" className="mt-3 p-3 rounded-xl border border-amber-500/50 bg-amber-500/10 text-xs leading-relaxed text-amber-800 font-bold">{notice}</p>}
                {!!product.data_sources?.length && <div className="mt-2.5 text-[11px] text-slate-600 flex flex-wrap gap-2">
                  <span>{language === 'ar' ? 'مصادر معلومات المنتج:' : 'Product sources:'}</span>
                  {product.data_sources.filter(source => /^https?:\/\//.test(source.url)).map(source =>
                    <a key={source.url} href={source.url} target="_blank" rel="noopener noreferrer" className="text-amber-700 font-bold underline">{source.title || source.url}</a>)}
                </div>}
              </div>

              {/* Ratings & Social Proof Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200/80 text-xs">
                {product.reviews_count > 0 && product.rating > 0 ? (
                  <a href="#customer-reviews" className="flex items-center gap-1.5 hover:underline">
                    <span className="font-extrabold font-outfit text-sm text-slate-900">{product.rating}</span>
                    <div className="flex">
                      {[...Array(5)].map((_, i) => (
                        <Star
                          key={i}
                          className={`joe-star-icon w-4 h-4 ${i < Math.floor(product.rating) ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}`}
                        />
                      ))}
                    </div>
                    <span className="text-slate-600 text-[11px] font-bold ms-1">({language === 'ar' ? `${product.reviews_count} تقييم` : `${product.reviews_count} ratings`})</span>
                  </a>
                ) : (
                  <a href="#customer-reviews" className="flex items-center gap-2 text-slate-600 hover:text-slate-900 text-xs font-semibold">
                    <div className="flex">
                      {[...Array(5)].map((_, i) => (
                        <Star key={i} className="w-3.5 h-3.5 text-slate-300" />
                      ))}
                    </div>
                    <span className="text-[11px]">{language === 'ar' ? 'لا توجد تقييمات بعد' : 'No reviews yet'}</span>
                  </a>
                )}

                {product.is_featured && (
                  <span className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-300 text-[11px] font-extrabold text-amber-800 flex items-center gap-1 shadow-xs">
                    <Sparkles className="w-3 h-3 text-amber-600" />
                    <span>{language === 'ar' ? 'اختيار JOE Store' : 'JOE Store Pick'}</span>
                  </span>
                )}
              </div>
            </div>

            {/* DESKTOP ONLY: Card 2B — Price, Savings, Rewards, Options & Payment Strip */}
            <div className="hidden lg:block rounded-3xl bg-white border border-slate-200/90 p-5 shadow-md space-y-4">
              <div className="space-y-3">
                {hideAllPrices ? (
                  <a
                    href={priceInquiryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 text-lg xl:text-xl font-black text-emerald-700 hover:text-emerald-800 hover:underline"
                  >
                    <MessageCircle className="w-5 h-5 shrink-0" />
                    <span>{displayedPrice}</span>
                  </a>
                ) : (
                <div className="flex items-center gap-2.5 flex-wrap">
                  {product.discount_percentage > 0 && (
                    <span className="joe-discount-badge px-2.5 py-1 rounded-xl bg-rose-600 text-white text-sm font-black font-outfit shadow-xs">
                      -{product.discount_percentage}%
                    </span>
                  )}
                  <span className="text-3xl font-black text-slate-900 font-outfit tracking-tight">{displayedPrice}</span>
                  {product.original_price > product.price && product.price > 0 && (
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs text-slate-500 line-through font-outfit">
                        {language === 'ar' ? `سعر القائمة: ${formatPrice(product.original_price)}` : `List price: ${formatPrice(product.original_price)}`}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-extrabold">
                        <Tag className="w-3 h-3" />
                        <span>{language === 'ar' ? <>وفر {formatPrice(product.original_price - product.price)}</> : <>Save {formatPrice(product.original_price - product.price)}</>}</span>
                      </span>
                    </div>
                  )}
                </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {hasWarranty && (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-extrabold">
                      <ShieldCheck className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>{language === 'ar' ? `ضمان معتمد: ${warrantyText}` : `Certified warranty: ${warrantyText}`}</span>
                    </div>
                  )}

                  {!hideAllPrices && product.price > 0 && canPurchase && settings.points_settings?.enabled !== false && (settings.points_settings?.points_per_100_egp ?? 5) > 0 && product.price >= Number(settings.points_settings?.min_order_amount_for_points ?? 0) && Math.floor((product.price / 100) * Number(settings.points_settings?.points_per_100_egp ?? 5)) > 0 && (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-extrabold">
                      <Coins className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>
                        +{Math.floor((product.price / 100) * Number(settings.points_settings?.points_per_100_egp ?? 5))} {language === 'ar' ? 'نقطة مكافأة' : 'reward points'}
                      </span>
                    </div>
                  )}
                </div>

                <p className="text-[11px] text-slate-600 font-medium">
                  {hasWarranty
                    ? (language === 'ar'
                      ? 'تأكد من الملحقات والضمان والتوافق مع المحل قبل الشراء.'
                      : 'Confirm included items, warranty and compatibility with the store before buying.')
                    : (language === 'ar'
                      ? 'تأكد من الملحقات والتوافق مع المحل قبل الشراء.'
                      : 'Confirm included items and compatibility with the store before buying.')}
                </p>

                {/* Live Animated Payment Options */}
                <div className="pt-2.5 border-t border-slate-200/80">
                  <PaymentMethodsStrip language={language} />
                </div>
              </div>
            </div>

            {/* Variants / Colors / Storage Container (Shown cleanly on Desktop & Mobile inside crisp Card when options exist) */}
            {((product.model_variants && product.model_variants.length > 0) ||
              (product.available_colors && product.available_colors.length > 0) ||
              (product.available_storages && product.available_storages.length > 0)) && (
              <div className="rounded-3xl bg-white border border-slate-200/90 p-4 sm:p-5 shadow-md space-y-4">
                {/* Model Variants */}
                {product.model_variants && product.model_variants.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-700">{language === 'ar' ? 'الطراز المختار:' : 'Model:'}</span>
                      <strong className="text-slate-900 font-extrabold px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200">
                        {product.model_name || (language === 'ar' ? 'النموذج القياسي' : 'Standard Model')}
                      </strong>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {product.model_variants.map((v, i) => (
                        <button
                          key={i}
                          onClick={() => {
                            if (v.id) navigate('product', v.id);
                          }}
                          className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                            v.id === product.id
                              ? 'joe-option-selected border-amber-500 bg-amber-50 text-slate-900 shadow-xs'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50'
                          }`}
                        >
                          <span>{v.name}</span>
                          {!hideAllPrices && v.price && <span className="text-[10px] text-amber-700/90 mr-1.5 font-outfit">({formatPrice(v.price)})</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Colors Selection Swatches */}
                {product.available_colors && product.available_colors.length > 0 && (
                  <div className={`${product.model_variants?.length ? 'pt-3 border-t border-slate-200/80' : ''} space-y-2`}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-700">{language === 'ar' ? 'اللون:' : 'Color:'}</span>
                      {selectedColor && (
                        <strong className="text-slate-900 font-extrabold px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200">
                          {selectedColor}
                        </strong>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {product.available_colors.map((c, i) => {
                        const colorLabel = (language === 'ar' ? (c.name_ar || c.name_en) : (c.name_en || c.name_ar)) || c.hex || (language === 'ar' ? `لون ${i + 1}` : `Color ${i + 1}`);
                        const matchKey = colorLabel;
                        const isActive = selectedColor === matchKey || selectedColor === c.name_ar || selectedColor === c.name_en;
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setSelectedColor(matchKey)}
                            className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                              isActive
                                ? 'joe-option-selected border-amber-500 bg-amber-50 text-slate-900 ring-1 ring-amber-400 shadow-xs'
                                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50'
                            }`}
                          >
                            <span
                              style={{ backgroundColor: c.hex || '#64748b' }}
                              className="w-4 h-4 rounded-full border border-slate-900/25 shadow-inner shrink-0"
                            />
                            <span>{colorLabel}</span>
                            {isActive && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Storages Selection (for phones) */}
                {product.available_storages && product.available_storages.length > 0 && (
                  <div className={`${(product.model_variants?.length || product.available_colors?.length) ? 'pt-3 border-t border-slate-200/80' : ''} space-y-2`}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-700">{language === 'ar' ? 'سعة التخزين:' : 'Storage capacity:'}</span>
                      {selectedStorage && (
                        <strong className="text-slate-900 font-extrabold px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 font-outfit">
                          {selectedStorage}
                        </strong>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {product.available_storages.map(st => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setSelectedStorage(st)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-extrabold font-outfit transition-all border cursor-pointer ${
                            selectedStorage === st
                              ? 'joe-option-selected bg-amber-500 text-black border-amber-500 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400 hover:bg-slate-50'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Card 2C — Quick Specs Attribute Card */}
            {displayedQuickSpecs.length > 0 && (
              <div className="rounded-3xl border border-slate-200/90 bg-white shadow-md overflow-hidden">
                <div className="px-4 py-3 bg-slate-50/90 border-b border-slate-200 flex items-center gap-2">
                  <span className="w-7 h-7 rounded-xl bg-white border border-slate-200 flex items-center justify-center shadow-xs">
                    <Layers className="w-3.5 h-3.5 text-amber-700" />
                  </span>
                  <h3 className="text-xs font-black text-slate-900">{language === 'ar' ? 'المواصفات الأساسية' : 'Key Specifications'}</h3>
                </div>
                <div className="divide-y divide-slate-200/80 text-xs">
                  {displayedQuickSpecs.map(([key, val], idx) => (
                    <div
                      key={key}
                      className={`w-full text-start grid grid-cols-12 px-4 py-2.5 items-center ${
                        idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'
                      }`}
                    >
                      <span className="col-span-5 text-slate-600 font-semibold">{key}</span>
                      <span className="col-span-7 text-slate-900 font-extrabold">{val}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Card 2D — About This Item (Bullet Points inside crisp Card) */}
            <div id="about-item" className="rounded-3xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-md space-y-3">
              <div className="flex items-center gap-2 pb-2.5 border-b border-slate-200/80">
                <span className="w-7 h-7 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center">
                  <Info className="w-4 h-4 text-amber-700" />
                </span>
                <h3 className="text-sm font-black text-slate-900">{language === 'ar' ? 'عن هذه السلعة' : 'About this item'}</h3>
              </div>
              <ul className="space-y-2 text-xs text-slate-700 leading-relaxed list-none">
                {enriched.about_item.map((bullet, idx) => {
                  const parts = bullet.split(']:');
                  if (parts.length === 2) {
                    return (
                      <li key={idx} className="flex items-start gap-2.5 p-2.5 rounded-2xl bg-slate-50/80 border border-slate-200/70">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <div>
                          <strong className="text-slate-900 font-extrabold">{parts[0].replace('[', '')}:</strong>
                          <span className="text-slate-700 ms-1">{parts[1]}</span>
                        </div>
                      </li>
                    );
                  }
                  return (
                    <li key={idx} className="flex items-start gap-2.5 p-2.5 rounded-2xl bg-slate-50/80 border border-slate-200/70">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span className="text-slate-700 font-medium">{bullet}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          {/* ------------------------------------------------------------
              COLUMN 3: Right Amazon Buy Box (3 cols on lg - Desktop Only)
             ------------------------------------------------------------ */}
          <div className="hidden lg:block lg:col-span-3 lg:sticky self-start" style={{ top: 'calc(var(--store-header-height, 150px) + 16px)' }}>
            <div className="joe-buy-box rounded-3xl bg-white border border-slate-200/95 p-5 space-y-4 shadow-lg relative overflow-hidden">
              {/* Price & Availability Header inside Buy Box */}
              <div className="pb-3.5 border-b border-slate-200/80 space-y-2">
                {hideAllPrices ? (
                  <>
                    <a
                      href={priceInquiryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 text-base font-black text-emerald-700 hover:text-emerald-800 hover:underline leading-snug"
                    >
                      <MessageCircle className="w-5 h-5 shrink-0" />
                      <span>{displayedPrice}</span>
                    </a>
                    <p className="text-[11px] text-slate-600 font-medium">
                      {language === 'ar' ? 'تواصل معنا مباشرة لمعرفة السعر والعروض الحالية' : 'Contact us directly for current price and offers'}
                    </p>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-2xl font-black text-slate-900 font-outfit">
                        {displayedPrice}
                      </span>
                      {product.discount_percentage > 0 && (
                        <span className="joe-discount-badge px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[11px] font-black font-outfit">
                          -{product.discount_percentage}%
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 font-medium">
                      {language === 'ar' ? 'سعر البيع المسجل لدى المحل' : 'Store-listed selling price'}
                    </p>
                  </>
                )}
              </div>

              {/* Delivery info */}
              <div className="space-y-2 text-xs">
                <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-slate-50 border border-slate-200/80 text-slate-800">
                  <Truck className="w-4 h-4 text-emerald-700 mt-0.5 flex-shrink-0" />
                  <div className="space-y-0.5">
                    <span className="font-extrabold text-emerald-700 block">{language === 'ar' ? 'التوصيل حسب المحافظة' : 'Delivery depends on your location'}</span>
                    <p className="text-[11px] text-slate-600">
                      {language === 'ar' ? 'التكلفة والموعد عند تأكيد الطلب' : 'Cost and timing are confirmed with your order'}
                    </p>
                    <div className="text-[11px] text-slate-600 flex items-center gap-1 pt-0.5">
                      <span>{language === 'ar' ? 'التوصيل إلى:' : 'Deliver to:'}</span>
                      <strong className="text-slate-900">{language === 'ar' ? 'مصر (كافة المحافظات)' : 'Egypt (All Governorates)'}</strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* Stock status Pill */}
              <div className="space-y-1.5">
                <div
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-black w-full ${
                    !isOutOfStock
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : outOfStockMode === 'whatsapp_inquiry'
                        ? 'bg-amber-50 border-amber-200 text-amber-800'
                        : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}
                >
                  <CheckCircle className="w-4 h-4 shrink-0" />
                  <span>
                    {!isOutOfStock
                      ? (language === 'ar'
                          ? `متوفر في المخزون: ${product.stock} قطعة — جاهز للشحن`
                          : `In stock: ${product.stock} units — ready to ship`)
                      : outOfStockMode === 'whatsapp_inquiry'
                        ? (language === 'ar'
                            ? 'نفد من الفرع حالياً — اسأل على واتساب عن التوفر'
                            : 'Out of stock in store — ask on WhatsApp')
                        : (language === 'ar' ? 'غير متوفر حالياً' : 'Out of stock')}
                  </span>
                </div>
                {product.stock > 0 && product.stock <= 20 && (
                  <p className="text-[11px] text-amber-700 font-bold px-1">
                    {language === 'ar' ? `متبقي فقط ${product.stock} قطع — اطلب قريباً!` : `Only ${product.stock} left — order soon!`}
                  </p>
                )}
              </div>

              {/* Quantity Selector */}
              {!hideAllPrices && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs p-2.5 rounded-2xl bg-slate-50 border border-slate-200">
                  <span className="text-slate-700 font-extrabold">{language === 'ar' ? 'الكمية المطلوبة:' : 'Quantity:'}</span>
                  <div className="flex items-center bg-white border border-slate-200 rounded-xl px-1 py-0.5 shadow-xs">
                    <button
                      type="button"
                      onClick={() => setQuantity(Math.max(1, quantity - 1))}
                      disabled={!canPurchase || quantity <= 1}
                      className="w-7 h-7 flex items-center justify-center text-slate-700 hover:text-slate-950 font-bold text-base disabled:opacity-30 rounded-lg hover:bg-slate-100 cursor-pointer"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={product.stock}
                      value={quantity}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        if (isNaN(val)) setQuantity(1);
                        else setQuantity(Math.max(1, Math.min(product.stock, val)));
                      }}
                      className="w-11 text-center bg-transparent font-outfit font-black text-slate-900 text-sm focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setQuantity(Math.min(product.stock, quantity + 1))}
                      disabled={!canPurchase || quantity >= product.stock}
                      className="w-7 h-7 flex items-center justify-center text-slate-700 hover:text-slate-950 font-bold text-base disabled:opacity-30 rounded-lg hover:bg-slate-100 cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
                {product.stock > 0 && quantity >= product.stock && (
                  <p className="text-[10px] text-amber-700 font-bold text-end">
                    {language === 'ar' ? `أقصى كمية يمكنك طلبها هي ${product.stock} قطع (حد المخزون المتوفر).` : `Maximum order quantity is ${product.stock} units (available stock limit).`}
                  </p>
                )}
              </div>
              )}

              {/* Action Buttons */}
              <div className="space-y-2.5 pt-1">
                {hideAllPrices ? (
                  <a
                    href={priceInquiryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shadow-md"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    <span>{displayedPrice}</span>
                  </a>
                ) : (
                <>
                {/* Add to Cart (Primary Action) */}
                <button
                  onClick={handleAddToCart}
                  disabled={!canPurchase}
                  className="joe-cta-cart w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-glow-gold transition-all active:scale-95 cursor-pointer"
                >
                  <ShoppingCart className="w-4 h-4" />
                  <span>{language === 'ar' ? 'أضف إلى عربة التسوق' : 'Add to Cart'}</span>
                </button>

                {/* Buy Now (Instant Checkout - Distinct Secondary Action) */}
                {isOutOfStock && outOfStockMode === 'whatsapp_inquiry' ? (
                  <a
                    href={whatsappInquiryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shadow-md"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>{language === 'ar' ? 'اسأل على واتساب عن التوفر أو لتوفيره' : 'Ask on WhatsApp for availability'}</span>
                  </a>
                ) : (
                  <button
                    onClick={handleBuyNow}
                    disabled={!canPurchase}
                    className="joe-cta-buy w-full py-3.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all active:scale-95 shadow-md cursor-pointer"
                  >
                    <Zap className="w-4 h-4 fill-current" />
                    <span>{language === 'ar' ? 'شراء الآن (إتمام فوري)' : 'Buy Now (Instant Checkout)'}</span>
                  </button>
                )}
                </>
                )}

                <ProductSocialPostButtons product={product} language={language} />
              </div>

              {/* Guarantees & Seller info */}
              <div className="p-3.5 rounded-2xl bg-slate-50/90 border border-slate-200/80 text-[11px] text-slate-600 space-y-2">
                <div className="flex items-center justify-between">
                  <span>{language === 'ar' ? 'يُشحن من:' : 'Ships from:'}</span>
                  <strong className="text-slate-900">{language === 'ar' ? 'متجر JOE Store الرسمي' : 'JOE Store Official'}</strong>
                </div>
                <div className="flex items-center justify-between">
                  <span>{language === 'ar' ? 'يباع بواسطة:' : 'Sold by:'}</span>
                  <strong className="text-slate-900">JOE Store</strong>
                </div>
                <div className="flex items-center gap-1.5 text-emerald-700 font-bold pt-1.5 border-t border-slate-200/80">
                  <ShieldCheck className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>{language === 'ar' ? 'تأكد من تفاصيل المنتج مع المحل' : 'Confirm product details with the store'}</span>
                </div>
                <div className="flex items-center gap-1.5 text-slate-600 font-medium">
                  <RotateCcw className="w-3.5 h-3.5 text-amber-700 flex-shrink-0" />
                  <span>{language === 'ar' ? 'تطبق سياسة الاستبدال والاسترجاع الخاصة بالمحل' : 'Store return and exchange policies apply'}</span>
                </div>
              </div>

              {/* Toast Alerts */}
              {addedToast && (
                <div className="p-2.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-700 text-xs font-bold flex items-center gap-2 animate-fadeIn">
                  <Check className="w-4 h-4" />
                  <span>{language === 'ar' ? 'تمت إضافة المنتج إلى عربة التسوق بنجاح!' : 'Product added to your cart successfully!'}</span>
                </div>
              )}

              {shareToast && (
                <div className="p-2.5 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-700 text-xs font-bold flex items-center gap-2 animate-fadeIn">
                  <CheckCircle className="w-4 h-4 text-amber-700" />
                  <span>{language === 'ar' ? 'تم نسخ الرابط بنجاح! يمكنك مشاركته الآن' : 'Link copied! Ready to share'}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ==============================================================
            2. FREQUENTLY BOUGHT TOGETHER (عادة ما يتم شراؤها معًا - نمط أمازون)
           ============================================================== */}
        {!hideAllPrices && enriched.bundle_accessories.length > 0 && (
          <div className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-200 space-y-5">
            <h2 className="text-lg sm:text-xl font-black text-slate-900 font-cairo">
              {language === 'ar' ? 'عادة ما يتم شراؤها معًا' : 'Frequently bought together'}
            </h2>

            <div className="flex flex-col lg:flex-row items-center justify-between gap-6">
              {/* Product cards row */}
              <div className="flex flex-wrap items-center gap-3 sm:gap-4 justify-center sm:justify-start">
                {/* Main Product Card */}
                <div className="w-36 sm:w-44 flex-shrink-0 space-y-2">
                  <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-2xl bg-white border border-slate-200 p-3 flex items-center justify-center relative shadow-sm hover:shadow transition-shadow">
                    <label className="absolute top-2.5 left-2.5 cursor-pointer z-10">
                      <input
                        type="checkbox"
                        checked={!!bundleSelected[product.id]}
                        onChange={(e) => setBundleSelected(prev => ({ ...prev, [product.id]: e.target.checked }))}
                        className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
                        title={displayProductName}
                      />
                    </label>
                    <img
                      src={getOptimizedImageUrl(product.images[0], 'card')}
                      loading="lazy"
                      decoding="async"
                      onError={e => {
                        const next = getImageFallbackUrl(e.currentTarget.src, product.images[0]);
                        if (next === '/product-placeholder.svg') e.currentTarget.onerror = null;
                        e.currentTarget.src = next;
                      }}
                      alt={displayProductName}
                      className={`max-w-full max-h-28 sm:max-h-36 object-contain transition-opacity ${bundleSelected[product.id] ? 'opacity-100' : 'opacity-40'}`}
                    />
                    <ProductWatermark size="xs" />
                  </div>
                  <p className="text-xs text-slate-800 line-clamp-2 leading-snug">
                    <strong className="text-slate-900">{language === 'ar' ? 'هذا المنتج:' : 'This item:'}</strong> {displayProductName}
                  </p>
                  <p className="text-sm font-black text-slate-900 font-outfit">
                    {displayedPrice}
                  </p>
                </div>

                {/* Companions */}
                {enriched.bundle_accessories.map((acc) => (
                  <React.Fragment key={acc.id}>
                    <div className="text-slate-400 font-bold text-2xl flex items-center justify-center self-center px-1">
                      +
                    </div>

                    <div className="w-36 sm:w-44 flex-shrink-0 space-y-2">
                      <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-2xl bg-white border border-slate-200 p-3 flex items-center justify-center relative shadow-sm hover:shadow transition-shadow">
                        <label className="absolute top-2.5 left-2.5 cursor-pointer z-10">
                          <input
                            type="checkbox"
                            checked={!!bundleSelected[acc.id]}
                            onChange={(e) => setBundleSelected(prev => ({ ...prev, [acc.id]: e.target.checked }))}
                            className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
                            title={language === 'ar' ? (acc.name_ar || acc.name_en) : (acc.name_en || acc.name_ar)}
                          />
                        </label>
                        <img
                          src={getOptimizedImageUrl(acc.images[0], 'card')}
                          loading="lazy"
                          decoding="async"
                          onError={e => {
                            const next = getImageFallbackUrl(e.currentTarget.src, acc.images[0]);
                            if (next === '/product-placeholder.svg') e.currentTarget.onerror = null;
                            e.currentTarget.src = next;
                          }}
                          alt={language === 'ar' ? (acc.name_ar || acc.name_en) : (acc.name_en || acc.name_ar)}
                          className={`max-w-full max-h-28 sm:max-h-36 object-contain transition-opacity ${bundleSelected[acc.id] ? 'opacity-100' : 'opacity-40'}`}
                        />
                        <ProductWatermark size="xs" />
                      </div>
                      <p className="text-xs text-slate-800 line-clamp-2 leading-snug">
                        {language === 'ar' ? (acc.name_ar || acc.name_en) : (acc.name_en || acc.name_ar)}
                      </p>
                      <p className="text-sm font-black text-slate-900 font-outfit">
                        {formatPrice(acc.price)}
                      </p>
                    </div>
                  </React.Fragment>
                ))}
              </div>

              {/* Amazon Total & Action Container */}
              <div className="w-full lg:w-72 flex-shrink-0 p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-center sm:text-start">
                <div className="text-sm text-slate-800">
                  <span>{language === 'ar' ? 'إجمالي السعر: ' : 'Total price: '}</span>
                  <strong className="text-lg sm:text-xl font-black font-outfit text-slate-900">
                    {formatPrice(bundleFinalTotal)}
                  </strong>
                </div>

                <button
                  onClick={handleAddBundleToCart}
                  disabled={selectedBundleItems.length === 0 || !selectedBundleItems.every(item => canPurchaseProduct(item, hideAllPrices))}
                  className="w-full py-2.5 px-4 rounded-full bg-[#FFD814] hover:bg-[#F7CA00] active:scale-95 text-slate-950 font-bold text-xs sm:text-sm shadow-sm transition-all disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                >
                  {language === 'ar'
                    ? (selectedBundleItems.length === 1
                        ? 'إضافة سلعة واحدة إلى عربة التسوق'
                        : selectedBundleItems.length === 2
                        ? 'إضافة سلعتين إلى عربة التسوق'
                        : `إضافة ${selectedBundleItems.length} سلع إلى عربة التسوق`)
                    : (selectedBundleItems.length === 1
                        ? 'Add item to Cart'
                        : `Add all ${selectedBundleItems.length} items to Cart`)}
                </button>

                {bundleToast && (
                  <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold text-center">
                    {language === 'ar' ? '✓ تمت إضافة السلع المختارة إلى سلتك بنجاح!' : '✓ Selected items added to your cart!'}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==============================================================
            3. A+ ENHANCED BRAND CONTENT & VISUAL FEATURE SHOWCASE
           ============================================================== */}
        {enriched.feature_banners && enriched.feature_banners.length > 0 && (
          <div id="features-showcase" className="space-y-6 pt-4">
            <div className="border-b border-slate-200 pb-3 flex items-center justify-between flex-wrap gap-2">
              <div>
                <div className="text-xs font-bold text-amber-700 uppercase tracking-wider font-outfit">
                  {language === 'ar' ? 'تفاصيل الكتالوج' : 'CATALOG DETAILS'}
                </div>
                <h2 className="text-xl sm:text-2xl font-black text-slate-900 font-cairo">
                  {language === 'ar' ? 'ميزات وتفاصيل المنتج' : 'Product features and details'}
                </h2>
              </div>
              <span className="px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-xs text-slate-600">
                {product.catalog_status === 'estimated' ? (language === 'ar' ? 'محتوى تقديري يحتاج مراجعة' : 'Estimated content for review') : (language === 'ar' ? 'محتوى المنتج المسجل' : 'Saved product content')}
              </span>
            </div>

            {/* Feature Banners Grid & Visual Cards */}
            <div className="space-y-8">
              {enriched.feature_banners.map((feat, idx) => (
                <div
                  key={idx}
                  className={`rounded-2xl bg-white border border-slate-200 overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-center gap-6 p-6 sm:p-8 ${
                    idx % 2 === 1 ? 'lg:flex-row-reverse' : ''
                  }`}
                >
                  {/* Text Content (6 cols) */}
                  <div className={`space-y-3 ${idx % 2 === 1 ? 'lg:col-span-6 lg:order-2' : 'lg:col-span-6 lg:order-1'}`}>
                    {feat.tag && (
                      <span className="px-3 py-1 rounded-lg bg-amber-500/10 text-amber-700 border border-amber-500/20 text-xs font-bold font-cairo">
                        {feat.tag}
                      </span>
                    )}
                    <h3 className="text-lg sm:text-xl font-black text-slate-900 font-cairo leading-snug">
                      {feat.title}
                    </h3>
                    {feat.subtitle && (
                      <p className="text-xs font-semibold text-amber-700/80 font-outfit">
                        {feat.subtitle}
                      </p>
                    )}
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed pt-1">
                      {feat.description}
                    </p>
                  </div>

                  {/* Image (6 cols) */}
                  <div className={`aspect-video lg:aspect-[4/3] rounded-xl overflow-hidden bg-slate-100 border border-slate-200 relative group ${
                    idx % 2 === 1 ? 'lg:col-span-6 lg:order-1' : 'lg:col-span-6 lg:order-2'
                  }`}>
                    <img
                      src={getOptimizedImageUrl(feat.image_url, 'detail')}
                      alt={feat.title}
                      loading="lazy"
                      decoding="async"
                      onError={(e) => {
                        const next = getImageFallbackUrl(e.currentTarget.src, feat.image_url);
                        if (next !== '/product-placeholder.svg' && e.currentTarget.src !== next) {
                          e.currentTarget.src = next;
                        } else {
                          e.currentTarget.style.display = 'none';
                        }
                      }}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ==============================================================
            4. PRODUCT COMPARISON TABLE (مقارنة المنتجات المشابهة)
           ============================================================== */}
        {enriched.comparison_items.length > 0 && (
          <div className="space-y-4 pt-6">
            <div className="flex items-center gap-3">
              <span className="w-9 h-9 rounded-2xl bg-white border border-slate-200 flex items-center justify-center shadow-xs">
                <SlidersHorizontal className="w-4 h-4 text-amber-700" />
              </span>
              <div>
                <h2 className="text-lg sm:text-xl font-black text-slate-900 font-cairo">
                  {language === 'ar' ? 'مقارنة مع منتجات مشابهة من نفس الفئة' : 'Compare with similar items'}
                </h2>
                <p className="text-[11px] text-slate-600">{language === 'ar' ? 'مقارنة سريعة للمواصفات والسعر لتختار الأنسب لاحتياجك' : 'Quick specs and price comparison to pick what fits best'}</p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-3xl border border-slate-200 bg-white shadow-md">
              <table className={`w-full text-xs ${isRTL ? 'text-right' : 'text-left'} border-collapse`}>
                <thead>
                  <tr className="bg-slate-50 border-b-2 border-slate-200">
                    <th className="p-4 text-slate-700 font-black min-w-[140px]">{language === 'ar' ? 'المواصفة / المنتج' : 'Spec / Product'}</th>
                    {/* Current Product */}
                    <th className="p-4 text-center min-w-[180px] bg-amber-50/70 border-x border-amber-200">
                      <div className="space-y-2">
                        <div className="w-16 h-16 mx-auto rounded-xl overflow-hidden bg-white border border-slate-200 p-1 shadow-xs">
                          <img src={getOptimizedImageUrl(galleryImages[0], 'thumb')} loading="lazy" decoding="async" alt="" className="w-full h-full object-contain" />
                        </div>
                        <span className="text-slate-900 font-extrabold block truncate max-w-[160px] mx-auto">{displayProductName}</span>
                        <span className="inline-block px-2.5 py-0.5 rounded-full bg-amber-500 text-black font-extrabold text-[10px] shadow-xs">{language === 'ar' ? 'المنتج الحالي' : 'This Item'}</span>
                      </div>
                    </th>

                    {/* Comparison items */}
                    {enriched.comparison_items.map(comp => (
                      <th key={comp.id} className="p-4 text-center min-w-[180px]">
                        <div className="space-y-2">
                          <div className="w-16 h-16 mx-auto rounded-xl overflow-hidden bg-white border border-slate-200 p-1 shadow-xs">
                            <img src={getOptimizedImageUrl(comp.images[0], 'thumb')} loading="lazy" decoding="async" alt="" className="w-full h-full object-contain" />
                          </div>
                          <button
                            onClick={() => navigate('product', comp.id)}
                            className="text-slate-900 hover:text-amber-700 font-extrabold block truncate max-w-[160px] mx-auto text-center cursor-pointer"
                          >
                            {language === 'ar' ? (comp.name_ar || comp.name_en) : (comp.name_en || comp.name_ar)}
                          </button>
                          <span className="text-slate-600 text-[10px] font-semibold block">{comp.brand}</span>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {/* Price */}
                  <tr>
                    <td className="p-3 text-slate-600 font-semibold">{language === 'ar' ? 'السعر' : 'Price'}</td>
                    <td className="p-3 text-center font-black font-outfit text-amber-700 bg-amber-500/5 border-x border-amber-500/20">
                      {displayedPrice}
                    </td>
                    {enriched.comparison_items.map(comp => (
                      <td key={comp.id} className="p-3 text-center font-bold font-outfit text-slate-900">
                        {priceLabel(comp, language, formatPrice, hideAllPrices)}
                      </td>
                    ))}
                  </tr>

                  {/* Rating */}
                  <tr>
                    <td className="p-3 text-slate-600 font-semibold">{language === 'ar' ? 'التقييم' : 'Rating'}</td>
                    <td className="p-3 text-center bg-amber-500/5 border-x border-amber-500/20">
                      {product.reviews_count > 0 && product.rating > 0 ? <><span className="font-bold text-slate-900 font-outfit">★ {product.rating}</span><span className="text-[10px] text-slate-600 block font-outfit">({product.reviews_count})</span></> : <span>{language === 'ar' ? 'لا توجد تقييمات' : 'No reviews'}</span>}
                    </td>
                    {enriched.comparison_items.map(comp => (
                      <td key={comp.id} className="p-3 text-center">
                        {comp.reviews_count > 0 && comp.rating > 0 ? <><span className="font-bold text-slate-900 font-outfit">★ {comp.rating}</span><span className="text-[10px] text-slate-600 block font-outfit">({comp.reviews_count})</span></> : <span>{language === 'ar' ? 'لا توجد تقييمات' : 'No reviews'}</span>}
                      </td>
                    ))}
                  </tr>

                  {/* Dynamic Category-Specific Specifications */}
                  {comparisonRows.map((row, idx) => (
                    <tr key={idx}>
                      <td className="p-3 text-slate-600 font-semibold">{row.label}</td>
                      <td className="p-3 text-center bg-amber-500/5 border-x border-amber-500/20">
                        {row.currentValue ? (
                          <span className="text-emerald-700 font-bold">{row.currentValue}</span>
                        ) : (
                          <span className="text-slate-400 text-[11px] font-normal">{language === 'ar' ? 'غير مذكور' : 'Not specified'}</span>
                        )}
                      </td>
                      {row.compValues.map(comp => (
                        <td key={comp.id} className="p-3 text-center text-slate-700">
                          {comp.value ? (
                            <span className="font-medium text-slate-800">{comp.value}</span>
                          ) : (
                            <span className="text-slate-400 text-[11px] font-normal">{language === 'ar' ? 'غير مذكور' : 'Not specified'}</span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}

                  {/* Action row */}
                  <tr>
                    <td className="p-3 text-slate-600 font-semibold">{language === 'ar' ? 'الإجراء' : 'Action'}</td>
                    <td className="p-3 text-center bg-amber-500/5 border-x border-amber-500/20">
                      {hideAllPrices ? (
                        <a
                          href={priceInquiryUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-[11px]"
                        >
                          <MessageCircle className="w-3 h-3" />
                          <span>{language === 'ar' ? 'واتساب' : 'WhatsApp'}</span>
                        </a>
                      ) : (
                        <button
                          onClick={handleAddToCart}
                          disabled={!canPurchase}
                          className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs"
                        >
                          {language === 'ar' ? 'أضف للسلة' : 'Add to Cart'}
                        </button>
                      )}
                    </td>
                    {enriched.comparison_items.map(comp => (
                      <td key={comp.id} className="p-3 text-center">
                        {hideAllPrices ? (
                          <a
                            href={buildWhatsAppPriceInquiryUrl(settings?.store_whatsapp || '201554826209', comp, language)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px]"
                          >
                            <MessageCircle className="w-3 h-3" />
                            <span>{language === 'ar' ? 'واتساب' : 'WhatsApp'}</span>
                          </a>
                        ) : (
                          <button
                            onClick={() => {
                              if (!canPurchaseProduct(comp)) return;
                              addToCart(comp, 1);
                              setAddedToast(true);
                              setTimeout(() => setAddedToast(false), 2000);
                            }}
                            disabled={!canPurchaseProduct(comp)}
                            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-100 text-slate-900 font-bold text-xs"
                          >
                            {language === 'ar' ? 'أضف للسلة' : 'Add to Cart'}
                          </button>
                        )}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ==============================================================
            5. TECHNICAL SPECIFICATIONS TABLE (المواصفات الفنية)
           ============================================================== */}
        <div className="space-y-4 pt-6">
          <div className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-2xl bg-white border border-slate-200 flex items-center justify-center shadow-xs">
              <Layers className="w-4 h-4 text-amber-700" />
            </span>
            <div>
              <h2 className="text-lg sm:text-xl font-black text-slate-900 font-cairo">
                {language === 'ar' ? 'المواصفات والتفاصيل الفنية الكاملة' : 'Full Technical Specifications'}
              </h2>
              <p className="text-[11px] text-slate-600">{language === 'ar' ? 'كل البيانات الفنية المسجلة للمنتج بوضوح' : 'All recorded technical details for this product'}</p>
            </div>
          </div>
          <div className="rounded-3xl border border-slate-200/95 bg-white p-5 sm:p-6 shadow-md space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {displayedSpecs.map(([key, val]) => (
                <div key={key} className="w-full text-start flex justify-between gap-3 items-center p-3.5 rounded-2xl bg-slate-50/90 border border-slate-200 border-s-4 border-s-amber-400">
                  <span className="text-slate-600 font-semibold">{key}</span>
                  <span className="text-slate-900 font-extrabold">{val}</span>
                </div>
              ))}
              <div className="flex justify-between items-center p-3.5 rounded-2xl bg-slate-50/90 border border-slate-200 border-s-4 border-s-slate-400">
                <span className="text-slate-600 font-semibold">{language === 'ar' ? 'كود المنتج' : 'Product code'}</span>
                <span className="text-slate-900 font-mono font-extrabold">{product.sku || product.id}</span>
              </div>
              {hasWarranty ? (
                <div className="flex justify-between items-center p-3.5 rounded-2xl bg-emerald-50/80 border border-emerald-200 border-s-4 border-s-emerald-500">
                  <span className="text-slate-700 font-semibold">{language === 'ar' ? 'الضمان المعتمد' : 'Certified Warranty'}</span>
                  <span className="text-emerald-700 font-extrabold">{warrantyText}</span>
                </div>
              ) : explicitNoWarranty && !displayedSpecs.some(([k]) => ['الضمان', 'warranty'].includes(k.trim().toLowerCase())) ? (
                <div className="flex justify-between items-center p-3.5 rounded-2xl bg-slate-50/90 border border-slate-200">
                  <span className="text-slate-600 font-semibold">{language === 'ar' ? 'الضمان' : 'Warranty'}</span>
                  <span className="text-slate-700 font-bold">{language === 'ar' ? 'بدون ضمان' : 'No warranty'}</span>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/* ==============================================================
            6. CUSTOMER REVIEWS & RATINGS BREAKDOWN (تقييمات وآراء العملاء)
           ============================================================== */}
        <div id="customer-reviews" className="space-y-6 pt-6 border-t border-slate-200">
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 font-cairo">
                {language === 'ar' ? 'تقييمات وآراء العملاء المسجلة' : 'Customer Reviews & Ratings'}
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                {language === 'ar' ? 'المراجعات الحقيقية من مشتري المنتج وعملاء المتجر.' : 'Verified feedback from product buyers and store customers.'}
              </p>
              {settings.points_settings?.enabled !== false && (settings.points_settings?.review_bonus_points ?? 20) > 0 && (
                <p className="inline-flex items-center gap-1.5 mt-2 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                  <Award className="w-3.5 h-3.5 text-amber-600" />
                  <span>
                    {language === 'ar'
                      ? <>اكسب +{settings.points_settings?.review_bonus_points ?? 20} نقطة مكافأة عند كتابة تقييمك وتعليقك{(settings.points_settings?.award_review_on_approval ?? true) ? ' ونشره من الإدارة' : ''}</>
                      : <>Earn +{settings.points_settings?.review_bonus_points ?? 20} bonus points when writing your review{(settings.points_settings?.award_review_on_approval ?? true) ? ' once approved' : ''}</>}
                  </span>
                </p>
              )}
            </div>

            <button
              onClick={() => setShowReviewModal(true)}
              className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs flex items-center gap-2 transition-all shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{language === 'ar' ? 'اكتب تقييمك وتجربتك' : 'Write a review'}</span>
            </button>
          </div>

          {allReviews.length > 0 ? (

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left Breakdown Column (4 cols) */}
            <div className="lg:col-span-4 p-6 rounded-2xl bg-white border border-slate-200 space-y-6">
              {/* Big Score */}
              <div className="flex items-center gap-4">
                <div className="text-5xl font-black text-slate-900 font-outfit">
                  {product.rating}
                </div>
                <div>
                  <div className="flex text-amber-700 mb-1">
                    {[...Array(5)].map((_, i) => (
                      <Star key={i} className="joe-star-icon w-4 h-4 fill-amber-400 text-amber-500" />
                    ))}
                  </div>
                  <span className="text-xs text-slate-600 font-outfit">
                    {language === 'ar' ? `${product.reviews_count} تقييم مسجل` : `${product.reviews_count} ratings`}
                  </span>
                </div>
              </div>

              {/* Rating Bars */}
              <div className="space-y-2 text-xs">
                {[
                  { stars: 5, pct: enriched.rating_breakdown.five_star },
                  { stars: 4, pct: enriched.rating_breakdown.four_star },
                  { stars: 3, pct: enriched.rating_breakdown.three_star },
                  { stars: 2, pct: enriched.rating_breakdown.two_star },
                  { stars: 1, pct: enriched.rating_breakdown.one_star }
                ].map(({ stars, pct }) => (
                  <div key={stars} className="flex items-center gap-3">
                    <span className="w-12 text-slate-600 font-medium">{language === 'ar' ? `${stars} نجوم` : `${stars} stars`}</span>
                    <div className="flex-1 h-3 rounded-full bg-slate-100 overflow-hidden relative">
                      <div
                        style={{ width: `${pct}%` }}
                        className="joe-rating-fill h-full bg-amber-400 rounded-full transition-all duration-500"
                      />
                    </div>
                    <span className="w-9 text-slate-600 font-outfit text-end">{pct}%</span>
                  </div>
                ))}
              </div>

            </div>

            {/* Right Reviews List Column (8 cols) - Max 3 in main page */}
            <div className="lg:col-span-8 space-y-4">
              {/* Review Filter Pills */}
              <div className="flex gap-2 pb-2 overflow-x-auto text-xs">
                <button
                  onClick={() => setReviewFilter('all')}
                  className={`px-3 py-1.5 rounded-xl font-bold transition-all ${
                    reviewFilter === 'all'
                      ? 'bg-amber-500 text-black'
                      : 'bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200'
                  }`}
                >
                  {language === 'ar' ? `جميع المراجعات (${allReviews.length})` : `All reviews (${allReviews.length})`}
                </button>
                <button
                  onClick={() => setReviewFilter('5')}
                  className={`px-3 py-1.5 rounded-xl font-bold transition-all ${
                    reviewFilter === '5'
                      ? 'bg-amber-500 text-black'
                      : 'bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200'
                  }`}
                >
                  {language === 'ar' ? '5 نجوم فقط' : '5 stars only'}
                </button>
                <button
                  onClick={() => setReviewFilter('4')}
                  className={`px-3 py-1.5 rounded-xl font-bold transition-all ${
                    reviewFilter === '4'
                      ? 'bg-amber-500 text-black'
                      : 'bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200'
                  }`}
                >
                  {language === 'ar' ? '4 نجوم فقط' : '4 stars only'}
                </button>
              </div>

              {/* Review Items: Max 3 displayed */}
              <div className="space-y-3">
                {filteredReviews.slice(0, 3).map(rev => {
                  const currentHelpful = helpfulCounts[rev.id] ?? rev.helpful_count;
                  const isVoted = !!userVotedHelpful[rev.id];

                  return (
                    <div key={rev.id} className="p-5 rounded-2xl bg-white border border-slate-200 space-y-3">
                      <div className="flex items-center justify-between text-xs flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-full bg-slate-100 text-amber-700 font-bold flex items-center justify-center border border-slate-200 text-xs">
                            {rev.author.charAt(0)}
                          </div>
                          <div>
                            <strong className="text-slate-900 block font-bold">{rev.author}</strong>
                            <span className="text-[11px] text-slate-600">{rev.location ? (language !== 'ar' && rev.location === 'مصر' ? 'Egypt' : rev.location) : (language === 'ar' ? 'مصر' : 'Egypt')}</span>
                          </div>
                        </div>

                        <span className="text-[11px] text-slate-600 font-outfit">{rev.date}</span>
                      </div>

                      {/* Stars & Verified Badge */}
                      <div className="flex items-center gap-3">
                        <div className="flex text-amber-700">
                          {[...Array(Math.max(1, Math.min(5, Math.round(Number(rev.rating) || 5))))].map((_, i) => (
                            <Star key={i} className="joe-star-icon w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                          ))}
                        </div>
                        {rev.verified_purchase && (
                          <span className="text-[11px] text-emerald-700 font-bold flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{language === 'ar' ? 'شراء موثق من JOE Store' : 'Verified Purchase'}</span>
                          </span>
                        )}
                      </div>

                      {/* Title & Comment */}
                      <div className="space-y-1">
                        {rev.title && <h4 className="text-sm font-bold text-slate-900">{rev.title}</h4>}
                        <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">{rev.comment}</p>
                      </div>

                      {/* Photos Thumbnail Gallery (Up to 3 images) */}
                      {Array.isArray(rev.images) && rev.images.length > 0 && (
                        <div className="flex items-center gap-2 pt-1 flex-wrap">
                          {rev.images.map((img: string, idx: number) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setPreviewReviewImage(img)}
                              className="w-16 h-16 rounded-xl overflow-hidden border border-slate-200 hover:border-amber-500 transition-all p-0.5 bg-slate-50 cursor-pointer shadow-sm hover:scale-105"
                              title={language === 'ar' ? 'انقر لتكبير الصورة' : 'Click to enlarge image'}
                            >
                              <img src={img} alt={language === 'ar' ? `صورة التقييم ${idx + 1}` : `Review photo ${idx + 1}`} className="w-full h-full object-cover rounded-lg" />
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Helpful Button */}
                      <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                        <span>{language === 'ar' ? 'هل كانت هذه المراجعة مفيدة لك؟' : 'Was this review helpful to you?'}</span>
                        <button
                          onClick={() => handleHelpfulVote(rev.id, rev.helpful_count)}
                          className={`flex items-center gap-1.5 px-3 py-1 rounded-lg border transition-all ${
                            isVoted
                              ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700'
                              : 'border-slate-200 bg-slate-100 hover:border-slate-200 text-slate-600'
                          }`}
                        >
                          <ThumbsUp className="w-3.5 h-3.5" />
                          <span>{language === 'ar' ? `مفيد (${currentHelpful})` : `Helpful (${currentHelpful})`}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Read More button if more than 3 reviews */}
              {allReviews.length > 3 && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAllReviewsModal(true)}
                    className="w-full py-3 px-4 rounded-xl bg-white border border-slate-300 hover:border-amber-500 hover:bg-amber-50/50 text-slate-800 hover:text-amber-800 font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-sm cursor-pointer"
                  >
                    <span>{language === 'ar' ? `قراءة المزيد من التقييمات (عرض كافة الـ ${allReviews.length} تقييم)` : `Read more reviews (View all ${allReviews.length})`}</span>
                    {isRTL ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="p-8 rounded-3xl bg-white border border-slate-200 shadow-sm text-center space-y-3">
            <Star className="joe-star-icon w-9 h-9 text-amber-500 fill-amber-400 mx-auto" />
            <h3 className="font-bold text-slate-900 text-sm">
              {language === 'ar' ? 'لا توجد مراجعات مسجلة لهذا المنتج بعد.' : 'No recorded reviews for this product yet.'}
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {language === 'ar' ? 'كن أول من يكتب تقييماً ويشارك تجربته حول أداء المنتج وجودته لمساعدة باقي المشترين.' : 'Be the first to write a review and share your experience with the product quality and performance.'}
            </p>
            <button
              onClick={() => setShowReviewModal(true)}
              className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs inline-flex items-center gap-2 transition-all shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{language === 'ar' ? 'أضف تقييمك الآن' : 'Add your review now'}</span>
            </button>
          </div>
        )}
      </div>

        {/* ==============================================================
            7. RELATED PRODUCTS CAROUSEL / GRID
           ============================================================== */}
        <div className="space-y-4 pt-6 border-t border-slate-200">
          <div className="flex items-center justify-between">
            <h2 className="text-lg sm:text-xl font-black text-slate-900 font-cairo">
              {language === 'ar' ? 'منتجات متعلقة بهذه السلعة' : 'Related Products'}
            </h2>
            <button
              onClick={() => navigate('catalog')}
              className="text-xs text-amber-700 hover:underline flex items-center gap-1 font-bold"
            >
              <span>{language === 'ar' ? 'مشاهدة الكل في الكتالوج' : 'View all in catalog'}</span>
              {isRTL ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {sortCatalogProducts(
              products.filter(p => p.id !== product.id && p.is_active !== false)
                .sort((a, b) => (b.category === product.category ? 1 : 0) - (a.category === product.category ? 1 : 0)),
              'newest'
            )
              .slice(0, 4)
              .map(p => (
                <ProductCard key={p.id} product={p} />
              ))}
          </div>
        </div>
      </div>

      {/* ==============================================================
          FULL-SCREEN LIGHTBOX GALLERY MODAL
         ============================================================== */}
      {lightboxOpen && (
        <div className="fixed inset-0 z-50 bg-white/95 backdrop-blur-xl flex flex-col p-4 sm:p-6 animate-fadeIn">
          {/* Top bar */}
          <div className="flex items-center justify-between text-slate-900 pb-4 border-b border-slate-200">
            <span className="text-sm font-bold truncate max-w-md">{displayProductName}</span>
            <button
              aria-label={language === 'ar' ? 'إغلاق الصورة المكبرة' : 'Close enlarged image'} onClick={() => setLightboxOpen(false)}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-100 text-slate-900"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Main big image with smooth transitions */}
          <div className="flex-1 flex items-center justify-center p-4 overflow-hidden relative group">
            {galleryImages.map((img, idx) => {
              const n = galleryImages.length;
              const shouldRenderImg = idx === selectedImage || idx === (selectedImage + 1) % n || idx === (selectedImage - 1 + n) % n;
              return (
              <div
                key={`${product.id}-lb-${idx}`}
                className={`absolute inset-4 flex items-center justify-center transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  selectedImage === idx
                    ? 'opacity-100 scale-100 translate-x-0 z-[1]'
                    : idx < selectedImage
                      ? 'opacity-0 scale-95 -translate-x-6 pointer-events-none z-0'
                      : 'opacity-0 scale-95 translate-x-6 pointer-events-none z-0'
                }`}
              >
                {shouldRenderImg && (
                  <img
                    src={getOptimizedImageUrl(img, 'detail')}
                    onError={e => {
                      const next = getImageFallbackUrl(e.currentTarget.src, img);
                      if (next === '/product-placeholder.svg') e.currentTarget.onerror = null;
                      e.currentTarget.src = next;
                    }}
                    alt=""
                    decoding="async"
                    draggable={false}
                    className="max-h-[75vh] max-w-full object-contain drop-shadow-2xl"
                  />
                )}
              </div>
            );})}
            <ProductWatermark size="lg" className="bottom-6 end-6" />
            {galleryImages.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setSelectedImage((prev) => (prev - 1 + galleryImages.length) % galleryImages.length)}
                  aria-label={language === 'ar' ? 'الصورة السابقة' : 'Previous image'}
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/90 hover:bg-white text-slate-900 shadow-lg flex items-center justify-center z-10 transition-transform active:scale-90"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedImage((prev) => (prev + 1) % galleryImages.length)}
                  aria-label={language === 'ar' ? 'الصورة التالية' : 'Next image'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/90 hover:bg-white text-slate-900 shadow-lg flex items-center justify-center z-10 transition-transform active:scale-90"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          {/* Bottom Thumbnails */}
          {galleryImages.length > 1 && (
            <div className="flex items-center justify-center gap-3 overflow-x-auto pt-4 border-t border-slate-200">
              {galleryImages.map((img, idx) => (
              <button
                key={idx}
                onClick={() => setSelectedImage(idx)}
                className={`w-16 h-16 rounded-xl overflow-hidden border-2 transition-all flex-shrink-0 ${
                  selectedImage === idx ? 'border-amber-400 scale-105 shadow-glow-gold' : 'border-slate-200 opacity-50 hover:opacity-100'
                }`}
              >
                <img src={getOptimizedImageUrl(img, 'thumb')} loading="lazy" decoding="async" alt="" className="w-full h-full object-cover" />
              </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==============================================================
          WRITE A REVIEW MODAL
         ============================================================== */}
      {showReviewModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-3xl p-6 space-y-4 shadow-2xl relative">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-bold text-base text-slate-900">{language === 'ar' ? 'إضافة تقييم جديد للمنتج' : 'Add a New Product Review'}</h3>
              <button onClick={() => setShowReviewModal(false)} className="text-slate-600 hover:text-slate-900">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddReview} className="space-y-3 text-xs">
              {settings.points_settings?.enabled !== false && (settings.points_settings?.review_bonus_points ?? 20) > 0 && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold flex items-center gap-2">
                  <Award className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{language === 'ar' ? `سجّل تقييمك واحصل على +${settings.points_settings?.review_bonus_points ?? 20} نقطة في رصيد مكافآتك!` : `Submit your review and earn +${settings.points_settings?.review_bonus_points ?? 20} reward points!`}</span>
                </div>
              )}
              <div>
                <label className="block text-slate-700 font-bold mb-1">{language === 'ar' ? 'اسمك الكامل *:' : 'Full Name *:'}</label>
                <input
                  type="text"
                  required
                  value={newReviewAuthor}
                  onChange={(e) => setNewReviewAuthor(e.target.value)}
                  placeholder={language === 'ar' ? 'مثال: أحمد محمود' : 'e.g. Ahmed Mahmoud'}
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-900 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">{language === 'ar' ? 'رقم الهاتف للتواصل (اختياري):' : 'Contact Phone (Optional):'}</label>
                <input
                  type="tel"
                  value={newReviewPhone}
                  onChange={(e) => setNewReviewPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-900 focus:border-amber-400 focus:outline-none font-mono"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">{language === 'ar' ? 'تقييمك بالنجوم:' : 'Your Star Rating:'}</label>
                <div className="flex gap-2">
                  {[1, 2, 3, 4, 5].map(st => (
                    <button
                      type="button"
                      key={st}
                      onClick={() => setNewReviewRating(st)}
                      className="p-1 text-amber-700 hover:scale-110 transition-transform cursor-pointer"
                    >
                      <Star className={`w-7 h-7 ${st <= newReviewRating ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}`} />
                    </button>
                  ))}
                  <span className="text-xs font-bold text-slate-700 self-center ms-2">
                    {language === 'ar' ? `${newReviewRating} من 5 نجوم` : `${newReviewRating} of 5 stars`}
                  </span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-slate-700 font-bold">{language === 'ar' ? 'تفاصيل تجربتك ورأيك بالمنتج *:' : 'Your Review Details *:'}</label>
                  <span className={`text-[10px] font-mono ${newReviewComment.length > 450 ? 'text-amber-700 font-bold' : 'text-slate-500'}`}>
                    {newReviewComment.length} / 500 {language === 'ar' ? 'حرف' : 'chars'}
                  </span>
                </div>
                <textarea
                  required
                  rows={3}
                  maxLength={500}
                  value={newReviewComment}
                  onChange={(e) => setNewReviewComment(e.target.value)}
                  placeholder={language === 'ar' ? 'اكتب رأيك بصراحة في جودة المنتج، البطارية، الشحن، وسرعة التوصيل...' : 'Share honest feedback on product quality, battery, charging, and delivery speed...'}
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-900 focus:border-amber-400 focus:outline-none"
                />
              </div>

              {/* Upload up to 3 images */}
              <div>
                <label className="block text-slate-700 font-bold mb-1.5">
                  {language === 'ar' ? 'إرفاق صور للمنتج من جهازك (اختياري - حتى 3 صور):' : 'Attach product photos (Optional - up to 3):'}
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  {reviewImages.map((img, idx) => (
                    <div key={idx} className="relative w-16 h-16 rounded-xl border border-slate-300 overflow-hidden group shadow-xs">
                      <img src={img} alt={language === 'ar' ? `مرفق ${idx + 1}` : `Attachment ${idx + 1}`} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setReviewImages(prev => prev.filter((_, i) => i !== idx))}
                        className="absolute top-1 right-1 w-5 h-5 bg-rose-600 text-white rounded-full flex items-center justify-center text-xs hover:bg-rose-700 shadow-md cursor-pointer"
                        title={language === 'ar' ? 'حذف الصورة' : 'Remove image'}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}

                  {reviewImages.length < 3 && (
                    <label className="w-16 h-16 rounded-xl border-2 border-dashed border-slate-300 hover:border-amber-500 bg-slate-50 hover:bg-amber-50/50 flex flex-col items-center justify-center cursor-pointer transition-colors text-slate-500 hover:text-amber-700">
                      <Camera className="w-5 h-5 mb-0.5" />
                      <span className="text-[10px] font-bold">{language === 'ar' ? 'إضافة صورة' : 'Add photo'}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        className="hidden"
                        onChange={handleReviewImageUpload}
                      />
                    </label>
                  )}
                </div>
                <p className="text-[10px] text-slate-500 mt-1">
                  {language === 'ar' ? 'يمكنك رفع صور حية للمنتج مباشرة من الكاميرا أو ألبوم الصور على جهازك.' : 'Upload live product photos directly from your camera or gallery.'}
                </p>
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="submit"
                  disabled={isSubmittingReview}
                  className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:bg-slate-300 text-black font-extrabold transition-all shadow-sm cursor-pointer"
                >
                  {isSubmittingReview ? (language === 'ar' ? 'جاري النشر...' : 'Submitting...') : (language === 'ar' ? 'نشر التقييم' : 'Submit Review')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowReviewModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  {language === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Read More / All Reviews Modal */}
      {showAllReviewsModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden animate-fadeIn">
            {/* Header */}
            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="font-black text-slate-900 text-base sm:text-lg">
                  {language === 'ar' ? `جميع تقييمات المشترين (${allReviews.length} تقييم)` : `All Customer Reviews (${allReviews.length})`}
                </h3>
                <p className="text-xs text-slate-600 truncate max-w-md">
                  {displayProductName}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setShowAllReviewsModal(false);
                    setShowReviewModal(true);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs flex items-center gap-1 shadow-sm cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{language === 'ar' ? 'أضف تقييمك' : 'Write a review'}</span>
                </button>
                <button
                  onClick={() => setShowAllReviewsModal(false)}
                  className="p-2 rounded-full text-slate-500 hover:text-slate-900 hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Content List */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {/* Rating summary bar */}
              <div className="p-4 rounded-2xl bg-amber-50/60 border border-amber-200 flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-3">
                  <span className="text-3xl font-black text-slate-900 font-outfit">
                    {product.rating > 0 ? product.rating : (allReviews.length ? (allReviews.reduce((s, r) => s + (Number(r.rating) || 5), 0) / allReviews.length).toFixed(1) : '5.0')}
                  </span>
                  <div>
                    <div className="flex text-amber-500">
                      {[...Array(5)].map((_, i) => (
                        <Star key={i} className="w-4 h-4 fill-amber-400 text-amber-500" />
                      ))}
                    </div>
                    <span className="text-xs text-slate-600">{language === 'ar' ? `${allReviews.length} تقييم مسجل` : `${allReviews.length} recorded reviews`}</span>
                  </div>
                </div>

                <div className="flex gap-1.5 text-xs">
                  <button
                    onClick={() => setReviewFilter('all')}
                    className={`px-3 py-1 rounded-lg font-bold transition-all ${
                      reviewFilter === 'all'
                        ? 'bg-amber-500 text-black'
                        : 'bg-white text-slate-600 border border-slate-200'
                    }`}
                  >
                    {language === 'ar' ? `الكل (${allReviews.length})` : `All (${allReviews.length})`}
                  </button>
                  <button
                    onClick={() => setReviewFilter('5')}
                    className={`px-3 py-1 rounded-lg font-bold transition-all ${
                      reviewFilter === '5'
                        ? 'bg-amber-500 text-black'
                        : 'bg-white text-slate-600 border border-slate-200'
                    }`}
                  >
                    {language === 'ar' ? '5 نجوم' : '5 stars'}
                  </button>
                  <button
                    onClick={() => setReviewFilter('4')}
                    className={`px-3 py-1 rounded-lg font-bold transition-all ${
                      reviewFilter === '4'
                        ? 'bg-amber-500 text-black'
                        : 'bg-white text-slate-600 border border-slate-200'
                    }`}
                  >
                    {language === 'ar' ? '4 نجوم' : '4 stars'}
                  </button>
                </div>
              </div>

              {/* All reviews list */}
              <div className="space-y-3">
                {filteredReviews.map(rev => (
                  <div key={rev.id} className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-full bg-slate-100 text-amber-700 font-bold flex items-center justify-center border border-slate-200 text-xs">
                          {rev.author.charAt(0)}
                        </div>
                        <div>
                          <strong className="text-slate-900 block font-bold">{rev.author}</strong>
                          <span className="text-[11px] text-slate-500">{rev.location ? (language !== 'ar' && rev.location === 'مصر' ? 'Egypt' : rev.location) : (language === 'ar' ? 'مصر' : 'Egypt')}</span>
                        </div>
                      </div>
                      <span className="text-[11px] text-slate-500 font-outfit">{rev.date}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="flex text-amber-500">
                        {[...Array(Math.max(1, Math.min(5, Math.round(Number(rev.rating) || 5))))].map((_, i) => (
                          <Star key={i} className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                        ))}
                      </div>
                      {rev.verified_purchase && (
                        <span className="text-[10px] text-emerald-700 font-bold flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>{language === 'ar' ? 'شراء موثق' : 'Verified Purchase'}</span>
                        </span>
                      )}
                    </div>

                    {rev.title && <h4 className="text-xs font-bold text-slate-900">{rev.title}</h4>}
                    <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">{rev.comment}</p>

                    {Array.isArray(rev.images) && rev.images.length > 0 && (
                      <div className="flex items-center gap-2 pt-1 flex-wrap">
                        {rev.images.map((img: string, idx: number) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setPreviewReviewImage(img)}
                            className="w-16 h-16 rounded-xl overflow-hidden border border-slate-200 hover:border-amber-500 transition-all p-0.5 bg-slate-50 cursor-pointer shadow-sm hover:scale-105"
                          >
                            <img src={img} alt={language === 'ar' ? `مرفق ${idx + 1}` : `Attachment ${idx + 1}`} className="w-full h-full object-cover rounded-lg" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                onClick={() => setShowAllReviewsModal(false)}
                className="px-5 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-xs cursor-pointer"
              >
                {language === 'ar' ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Image Lightbox Modal */}
      {previewReviewImage && (
        <div
          className="fixed inset-0 z-60 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setPreviewReviewImage(null)}
        >
          <div className="relative max-w-2xl max-h-[85vh] bg-transparent" onClick={e => e.stopPropagation()}>
            <button
              onClick={() => setPreviewReviewImage(null)}
              className="absolute -top-10 left-0 text-white bg-slate-800/80 hover:bg-slate-700 p-2 rounded-full cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={previewReviewImage}
              alt={language === 'ar' ? 'صورة التقييم مكبرة' : 'Enlarged review photo'}
              className="max-h-[80vh] max-w-full rounded-2xl object-contain shadow-2xl border border-white/20"
            />
          </div>
        </div>
      )}

      {/* Review Submitted Toast */}
      {reviewSubmittedToast && (
        <div className="fixed bottom-6 right-6 z-50 p-4 rounded-2xl bg-white border-2 border-emerald-500 text-emerald-800 text-xs font-bold shadow-2xl flex items-center gap-2 animate-fadeIn">
          <CheckCircle className="w-5 h-5 text-emerald-600" />
          <span>{language === 'ar' ? 'تم تسجيل تقييمك ومشاركته بنجاح! شكراً لرأيك الصادق.' : 'Your review has been submitted! Thank you for your honest feedback.'}</span>
        </div>
      )}
    </div>
  );
};
