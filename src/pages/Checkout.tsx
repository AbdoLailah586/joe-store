import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ShieldCheck,
  Truck,
  CreditCard,
  CheckCircle,
  AlertCircle,
  Lock,
  Receipt,
  MapPin,
  ExternalLink,
  Home,
  Phone,
  Check,
  Tag,
  X,
  ShoppingCart,
  Map as MapIcon,
  Navigation,
  Wallet,
  Coins,
  MessageCircle
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useLanguage } from '../context/LanguageContext';
import { egyptianGovernorates, findAddressGovernorate } from '../data/governorates';
import { PaymentMethod, PaymentScope, DiscountCoupon, CustomerPointsSummary } from '../types';
import { useAuth } from '../context/AuthContext';
import confetti from 'canvas-confetti';
import { InfoButton, useDetails } from '../components/DetailsDialog';
import { productDetail } from '../utils/detailModels';
import { normalizeProductImage } from '../utils/imageUrl';
import { normalizePhone, isEgyptianPhone, isGoogleMapsUrl, coordsToGoogleMapsUrl, isSyntheticPhoneEmail } from '../utils/deliveryAddress';
import { calculateDepositAmount, resolveClientDepositSettings } from '../utils/deposit';
import { reverseGeocodeCoords } from '../utils/egyptLocation';
import { initMetaPixel, trackMetaEvent } from '../utils/metaPixel';
import { generateWhatsAppWebLink } from '../utils/whatsappService';
import { ASK_PRICE_WHATSAPP_AR, ASK_PRICE_WHATSAPP_EN } from '../utils/amazonEnricher';
import { hasAnalyticsConsent, initGa4, trackGa4BeginCheckout } from '../utils/analytics';
import { getOrCaptureVisitorAttribution } from '../utils/visitorAttribution';
import { neonDb } from '../services/neonDb';

const LocationPickerMap = React.lazy(() =>
  import('../components/LocationPickerMap').then(m => ({ default: m.LocationPickerMap }))
);

export const Checkout: React.FC = () => {
  const { cart, cartSubtotal, createOrder, navigate, settings, updateSettings, isOfflineCatalog, sessionId } = useStore();
  const { t, language, formatPrice, isRTL } = useLanguage();
  const { openDetails } = useDetails();
  const { user, isAuthenticated, openAuthModal, addAddress } = useAuth();
  const gateway = settings.payment_gateway_public;

  // Selected Address from profile or 'new'
  const [selectedAddressId, setSelectedAddressId] = useState<string>('new');

  // Customer Contact States
  const [customerName, setCustomerName] = useState(user?.name || '');
  const [customerPhone, setCustomerPhone] = useState(user?.phone || '');
  const [customerSecondaryPhone, setCustomerSecondaryPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState(user?.email || '');

  // Discount Coupon States
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<DiscountCoupon | null>(null);
  const [couponError, setCouponError] = useState('');
  const [couponSuccess, setCouponSuccess] = useState('');

  // Loyalty Points States
  const [pointsSummary, setPointsSummary] = useState<CustomerPointsSummary | null>(null);
  const [usePoints, setUsePoints] = useState(false);

  const pointsCfg = useMemo(() => ({
    enabled: settings.points_settings?.enabled !== false,
    points_per_100_egp: Number(settings.points_settings?.points_per_100_egp ?? 5),
    min_order_amount_for_points: Number(settings.points_settings?.min_order_amount_for_points ?? 0),
    egp_per_point: Number(settings.points_settings?.egp_per_point ?? 1),
    min_redeem_points: Number(settings.points_settings?.min_redeem_points ?? 20),
    max_redeem_percent_of_order: Number(settings.points_settings?.max_redeem_percent_of_order ?? 50),
    award_order_on: settings.points_settings?.award_order_on === 'delivered' ? 'delivered' : 'order_placed'
  }), [settings.points_settings]);

  useEffect(() => {
    let active = true;
    if (!user?.id || !pointsCfg.enabled) {
      setPointsSummary(null);
      setUsePoints(false);
      return;
    }
    neonDb.getMyPoints().then((res) => {
      if (active && res) setPointsSummary(res);
    }).catch(() => {});
    return () => { active = false; };
  }, [user?.id, pointsCfg.enabled]);

  // Address States
  const [selectedGovId, setSelectedGovId] = useState(egyptianGovernorates[0].id);
  const [customCity, setCustomCity] = useState(false);
  const [selectedCity, setSelectedCity] = useState('');
  const [addressDetails, setAddressDetails] = useState('');
  const [saveAddress, setSaveAddress] = useState(false);
  const loadedAddressFor = useRef<string | null>(null);

  // Google Maps GPS & Interactive Map Picker States
  const [googleMapsUrl, setGoogleMapsUrl] = useState('');
  const [latitude, setLatitude] = useState<number | undefined>(undefined);
  const [longitude, setLongitude] = useState<number | undefined>(undefined);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [locationSuccess, setLocationSuccess] = useState('');
  const [locationError, setLocationError] = useState('');

  // Payment States (Deposit vs Full Payment + Paymob Card / E-Wallet, plus optional Admin Test Mode)
  const allowNoPaymentTest = settings.deposit_settings?.allow_cod === true;
  const [paymentScope, setPaymentScope] = useState<PaymentScope>('deposit');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(() =>
    gateway?.methods?.card
      ? 'credit_card'
      : gateway?.methods?.wallet
        ? 'vodafone_cash'
        : settings.deposit_settings?.allow_cod === true
          ? 'cod'
          : 'credit_card'
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const checkoutAttemptKeyRef = useRef<string>('');
  const submittingRef = useRef(false);

  const hasAnyGatewayMethod = Boolean(gateway?.methods?.card || gateway?.methods?.wallet);
  const isNoPaymentTestSelected = allowNoPaymentTest && paymentMethod === 'cod';
  const canSubmitPayment = hasAnyGatewayMethod || allowNoPaymentTest;

  useEffect(() => {
    if (allowNoPaymentTest && paymentMethod === 'cod') return;
    if (!allowNoPaymentTest && paymentMethod === 'cod') {
      setPaymentMethod(gateway?.methods?.card ? 'credit_card' : gateway?.methods?.wallet ? 'vodafone_cash' : 'credit_card');
      return;
    }
    if (!hasAnyGatewayMethod && allowNoPaymentTest) {
      setPaymentMethod('cod');
      return;
    }
    if (paymentMethod === 'credit_card' && !gateway?.methods?.card && gateway?.methods?.wallet) {
      setPaymentMethod('vodafone_cash');
    } else if (paymentMethod === 'vodafone_cash' && !gateway?.methods?.wallet && gateway?.methods?.card) {
      setPaymentMethod('credit_card');
    } else if (paymentMethod !== 'credit_card' && paymentMethod !== 'vodafone_cash') {
      setPaymentMethod(gateway?.methods?.card ? 'credit_card' : gateway?.methods?.wallet ? 'vodafone_cash' : 'credit_card');
    }
  }, [gateway?.methods?.card, gateway?.methods?.wallet, paymentMethod, allowNoPaymentTest, hasAnyGatewayMethod]);

  const cartSignature = useMemo(
    () =>
      cart
        .map((i) => `${i.product.id}:${i.quantity}:${i.product.price}:${i.selected_color || ''}:${i.selected_storage || ''}`)
        .join('|'),
    [cart]
  );

  const attemptStorageKey = useMemo(
    () => `joe_idem_${cartSignature}|${paymentScope}|${paymentMethod}|${appliedCoupon?.code || ''}|${selectedGovId}|${selectedCity}`,
    [cartSignature, paymentScope, paymentMethod, appliedCoupon?.code, selectedGovId, selectedCity]
  );

  useEffect(() => {
    checkoutAttemptKeyRef.current = '';
    if (typeof window !== 'undefined') {
      try {
        const stored = window.sessionStorage.getItem('joe_checkout_attempt_map');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed?.sig === attemptStorageKey && typeof parsed?.key === 'string') {
            checkoutAttemptKeyRef.current = parsed.key;
          }
        }
      } catch {}
    }
  }, [attemptStorageKey]);

  // Pre-fill user data when user changes
  useEffect(() => {
    if (user) {
      if (!customerName) setCustomerName(user.name);
      if (!customerPhone) setCustomerPhone(user.phone);
      if (!customerEmail && user.email) setCustomerEmail(user.email);

      if (user.addresses?.length && loadedAddressFor.current !== user.id) {
        loadedAddressFor.current = user.id;
        const defaultAddr = user.addresses.find(a => a.isDefault) || user.addresses[0];
        if (defaultAddr) {
          setSelectedAddressId(defaultAddr.id);
          setGoogleMapsUrl(defaultAddr.google_maps_url || '');
          setAddressDetails(defaultAddr.details || defaultAddr.extra_details || [defaultAddr.district, defaultAddr.street].filter(Boolean).join('، '));
          setSelectedCity(defaultAddr.city);
          const foundGov = findAddressGovernorate(defaultAddr.governorate, defaultAddr.city);
          setSelectedGovId(foundGov?.id || '');
          setCustomCity(false);
        }
      }
    }
  }, [user]);

  if (settings?.hide_all_prices === true) {
    const waUrl = generateWhatsAppWebLink(
      settings?.store_whatsapp || '201554826209',
      language === 'ar'
        ? 'أهلاً، عاوز أسأل عن أسعار المنتجات وإتمام طلبي عبر الواتساب.'
        : "Hi, I'd like to ask about product prices and complete my order via WhatsApp."
    );
    return (
      <div className="max-w-md mx-auto my-16 p-8 rounded-3xl bg-white border border-emerald-200 text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-700 mx-auto">
          <MessageCircle className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 font-cairo">
          {language === 'ar' ? ASK_PRICE_WHATSAPP_AR : ASK_PRICE_WHATSAPP_EN}
        </h2>
        <p className="text-xs text-slate-600 font-cairo leading-relaxed">
          {language === 'ar'
            ? 'الأسعار غير معروضة حالياً على المتجر. تواصل معنا عبر الواتساب وسنرد عليك بأحدث الأسعار وتأكيد طلبك فوراً.'
            : 'Prices are currently not listed on the store. Message us on WhatsApp for the latest prices and to confirm your order.'}
        </p>
        <div className="flex flex-col gap-2">
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-2"
          >
            <MessageCircle className="w-4 h-4" />
            <span>{language === 'ar' ? ASK_PRICE_WHATSAPP_AR : ASK_PRICE_WHATSAPP_EN}</span>
          </a>
          <button
            onClick={() => navigate('catalog')}
            className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs"
          >
            {language === 'ar' ? 'العودة لتصفح المنتجات' : 'Back to Catalog'}
          </button>
        </div>
      </div>
    );
  }

  if (cart.length === 0) {
    return (
      <div className="max-w-md mx-auto my-16 p-8 rounded-3xl bg-white border border-slate-200 text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 mx-auto">
          <ShoppingCart className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 font-cairo">
          {language === 'ar' ? 'عربة التسوق فارغة' : 'Your shopping cart is empty'}
        </h2>
        <p className="text-xs text-slate-600 font-cairo">
          {language === 'ar'
            ? 'يرجى إضافة هواتف أو ملحقات إلى عربة التسوق أولاً لإتمام الطلب.'
            : 'Please add phones or accessories to your cart first to complete your order.'}
        </p>
        <button
          onClick={() => navigate('catalog')}
          className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs shadow-glow-gold"
        >
          {language === 'ar' ? 'تصفح المتجر الآن' : 'Browse Store Now'}
        </button>
      </div>
    );
  }

  // Selected Governorate calculations
  const currentGov = egyptianGovernorates.find(g => g.id === selectedGovId) || egyptianGovernorates[0];

  // Dynamic Cities list (defaults from currentGov + custom_cities - disabled_cities)
  const availableCities = useMemo(() => {
    if (!currentGov) return [];
    let list = [...currentGov.cities];
    if (settings.custom_cities && settings.custom_cities.length > 0) {
      const added = settings.custom_cities
        .filter(c => c.governorate_id === currentGov.id)
        .map(c => ({ name_ar: c.name_ar, name_en: c.name_en || c.name_ar }));
      list = [...list, ...added];
    }
    if (settings.disabled_cities && settings.disabled_cities.length > 0) {
      list = list.filter(c => !settings.disabled_cities!.includes(c.name_ar));
    }
    return list;
  }, [currentGov, settings.custom_cities, settings.disabled_cities]);

  // Dynamic Shipping Fee calculation (City-specific > Governorate-specific > Base Default)
  const freeShippingThreshold = settings.free_shipping_threshold ?? 2500;
  const freeShippingEnabled = settings.free_shipping_enabled !== false && freeShippingThreshold > 0;
  const isFreeShipping = freeShippingEnabled && cartSubtotal >= freeShippingThreshold;
  const shippingFee = useMemo(() => {
    if (isFreeShipping) return 0;
    if (settings.custom_shipping_rates && settings.custom_shipping_rates.length > 0) {
      if (selectedCity) {
        const cityRate = settings.custom_shipping_rates.find(
          r => r.governorate_id === selectedGovId && r.city_name === selectedCity && r.is_active !== false
        );
        if (cityRate) return cityRate.shipping_fee;
      }
      const govRate = settings.custom_shipping_rates.find(
        r => r.governorate_id === selectedGovId && (!r.city_name || r.city_name === '*') && r.is_active !== false
      );
      if (govRate) return govRate.shipping_fee;
    }
    return currentGov.shipping_fee ?? settings.shipping_fee_default ?? 35;
  }, [isFreeShipping, settings.custom_shipping_rates, settings.shipping_fee_default, selectedGovId, selectedCity, currentGov]);

  // Discount Calculation based on applied coupon
  const couponDiscount = useMemo(() => {
    if (!appliedCoupon) return 0;
    let disc = 0;
    if (appliedCoupon.discount_type === 'percentage') {
      disc = (cartSubtotal * appliedCoupon.discount_value) / 100;
      if (appliedCoupon.max_discount_amount) {
        disc = Math.min(disc, appliedCoupon.max_discount_amount);
      }
    } else {
      disc = Math.min(cartSubtotal, appliedCoupon.discount_value);
    }
    return Math.round(disc);
  }, [appliedCoupon, cartSubtotal]);

  const pointsRedemption = useMemo(() => {
    const subtotalAfterCoupon = Math.max(0, cartSubtotal - couponDiscount);
    const activeBalance = Math.max(0, Math.floor(Number(pointsSummary?.active_balance || 0)));
    if (!pointsCfg.enabled || !user?.id || activeBalance < pointsCfg.min_redeem_points) {
      return { maxRedeemablePoints: 0, pointsRedeemed: 0, pointsDiscount: 0 };
    }
    const maxDiscByPercent = Math.floor((subtotalAfterCoupon * pointsCfg.max_redeem_percent_of_order) / 100);
    const maxPtsByOrder = Math.floor(maxDiscByPercent / (pointsCfg.egp_per_point || 1));
    const allowedPts = Math.min(activeBalance, maxPtsByOrder);
    if (!usePoints || allowedPts < pointsCfg.min_redeem_points) {
      return { maxRedeemablePoints: allowedPts, pointsRedeemed: 0, pointsDiscount: 0 };
    }
    const discountEgp = Math.max(0, Math.min(subtotalAfterCoupon, Math.round(allowedPts * (pointsCfg.egp_per_point || 1))));
    return { maxRedeemablePoints: allowedPts, pointsRedeemed: allowedPts, pointsDiscount: discountEgp };
  }, [cartSubtotal, couponDiscount, pointsCfg, pointsSummary?.active_balance, usePoints, user?.id]);

  const expectedEarnedPoints = useMemo(() => {
    if (!pointsCfg.enabled || pointsCfg.points_per_100_egp <= 0) return 0;
    const eligible = Math.max(0, cartSubtotal - couponDiscount - pointsRedemption.pointsDiscount);
    if (eligible < pointsCfg.min_order_amount_for_points) return 0;
    return Math.max(0, Math.floor((eligible / 100) * pointsCfg.points_per_100_egp));
  }, [cartSubtotal, couponDiscount, pointsRedemption.pointsDiscount, pointsCfg]);

  const grandTotal = Math.max(0, cartSubtotal - couponDiscount - pointsRedemption.pointsDiscount + shippingFee);

  const depositCfg = useMemo(() => resolveClientDepositSettings(settings), [settings.deposit_settings]);
  const computedDepositAmount = useMemo(
    () =>
      calculateDepositAmount({
        total: grandTotal,
        shippingFee,
        governorateIdOrName: selectedGovId,
        city: selectedCity,
        settings,
      }),
    [grandTotal, shippingFee, selectedGovId, selectedCity, settings]
  );
  const hasDepositSplit = computedDepositAmount > 0 && computedDepositAmount < grandTotal;
  const effectivePaymentScope: PaymentScope =
    paymentScope === 'deposit' && hasDepositSplit ? 'deposit' : 'full';
  const amountDueNow = isNoPaymentTestSelected ? 0 : (effectivePaymentScope === 'deposit' ? computedDepositAmount : grandTotal);
  const remainingDueOnDelivery = isNoPaymentTestSelected ? grandTotal : Math.max(0, grandTotal - amountDueNow);

  // Coupon Handlers
  const handleApplyCoupon = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setCouponError('');
    setCouponSuccess('');
    const code = couponInput.trim().toUpperCase();
    if (!code) {
      setCouponError(language === 'ar' ? 'يرجى كتابة كود الخصم.' : 'Please enter coupon code.');
      return;
    }
    const found = (settings.coupons || []).find(
      (c) => c.code.trim().toUpperCase() === code && c.is_active !== false
    );
    if (!found) {
      setCouponError(language === 'ar' ? 'كود الخصم غير صحيح أو غير متاح حالياً.' : 'Invalid or inactive coupon code.');
      return;
    }
    if (found.min_order_amount && cartSubtotal < found.min_order_amount) {
      setCouponError(
        language === 'ar'
          ? `الحد الأدنى لقيمة المنتجات لتفعيل هذا الكود هو ${formatPrice(found.min_order_amount)}.`
          : `Minimum order amount for this coupon is ${formatPrice(found.min_order_amount)}.`
      );
      return;
    }
    // Check if user already used this coupon
    const userIdentifier = user?.id || user?.email || normalizePhone(customerPhone) || '';
    const alreadyUsed = (found.used_by || []).some((id) =>
      (user?.id && id === user.id) ||
      (user?.email && id.toLowerCase() === user.email.toLowerCase()) ||
      (customerPhone && id === normalizePhone(customerPhone))
    );
    if (alreadyUsed) {
      setCouponError(
        language === 'ar'
          ? 'عذراً، لقد تم استخدام كود الخصم هذا مسبقاً بواسطة هذا الحساب.'
          : 'This coupon has already been redeemed by your account.'
      );
      return;
    }
    setAppliedCoupon(found);
    setCouponSuccess(
      language === 'ar'
        ? `تم تطبيق الخصم بنجاح! كود (${found.code})`
        : `Coupon (${found.code}) applied successfully!`
    );
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponSuccess('');
    setCouponError('');
  };

  const handlePhoneChange = (val: string) => {
    setCustomerPhone(val);
  };

  const trackedCheckoutMetaRef = React.useRef('');
  const trackedCheckoutGaRef = React.useRef('');
  const [consentTick, setConsentTick] = React.useState(0);
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const bump = () => setConsentTick(c => c + 1);
    window.addEventListener('joe-cookie-consent-changed', bump);
    return () => window.removeEventListener('joe-cookie-consent-changed', bump);
  }, []);

  // Early guest/customer capture + InitiateCheckout Pixel & GA4
  useEffect(() => {
    if (cart.length === 0 || !hasAnalyticsConsent()) return;
    if (settings.meta_pixel_enabled !== false && settings.meta_pixel_id) {
      const mKey = `${settings.meta_pixel_id}:${cart.length}:${cartSubtotal}`;
      if (!trackedCheckoutMetaRef.current && initMetaPixel(settings.meta_pixel_id)) {
        trackedCheckoutMetaRef.current = mKey;
        trackMetaEvent('InitiateCheckout', {
          value: cartSubtotal,
          currency: 'EGP',
          num_items: cart.reduce((s, i) => s + i.quantity, 0),
          content_ids: cart.map(i => i.product.id)
        });
      }
    }
    if (settings.ga4_measurement_id && !trackedCheckoutGaRef.current) {
      trackedCheckoutGaRef.current = settings.ga4_measurement_id;
      initGa4(settings.ga4_measurement_id);
      trackGa4BeginCheckout(cart, cartSubtotal, appliedCoupon?.code);
    }
  }, [cart.length, cartSubtotal, settings.meta_pixel_id, settings.meta_pixel_enabled, settings.ga4_measurement_id, consentTick]);

  useEffect(() => {
    if (!customerPhone.trim() && !customerName.trim() && !customerEmail.trim()) return;
    const timer = window.setTimeout(() => {
      const gov = egyptianGovernorates.find(g => g.id === selectedGovId);
      neonDb.syncActiveCart({
        sessionId,
        customerId: user?.id,
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        customerEmail: customerEmail.trim() || undefined,
        items: cart,
        subtotal: cartSubtotal,
        attribution: {
          ...getOrCaptureVisitorAttribution(),
          ...(gov?.name_ar ? { governorate: gov.name_ar } : {}),
          ...(selectedCity.trim() ? { city: selectedCity.trim() } : {})
        }
      }).catch(() => {});
    }, 900);
    return () => window.clearTimeout(timer);
  }, [customerName, customerPhone, customerEmail, selectedGovId, selectedCity, sessionId, user?.id, cart, cartSubtotal]);

  const applySelectedCoordinates = async (lat: number, lng: number, source: 'gps' | 'map') => {
    const url = coordsToGoogleMapsUrl(lat, lng);
    setLatitude(lat);
    setLongitude(lng);
    setGoogleMapsUrl(url);
    setLocationError('');
    setLocationSuccess(
      language === 'ar'
        ? `${source === 'gps' ? 'تم التقاط موقعك تلقائياً' : 'تم تثبيت الدبوس على الخريطة'} (${lat.toFixed(4)}, ${lng.toFixed(4)})`
        : `${source === 'gps' ? 'Location acquired automatically' : 'Map pin set'} (${lat.toFixed(4)}, ${lng.toFixed(4)})`
    );

    const rev = await reverseGeocodeCoords(lat, lng);
    if (rev.governorate) {
      setSelectedGovId(rev.governorate.id);
      if (rev.city) {
        const govCities = rev.governorate.cities || [];
        const revCityLower = rev.city.toLowerCase();
        const matchedCity = govCities.find(
          c =>
            c.name_ar.includes(rev.city!) ||
            rev.city!.includes(c.name_ar) ||
            (c.name_en && (c.name_en.toLowerCase().includes(revCityLower) || revCityLower.includes(c.name_en.toLowerCase())))
        );
        if (matchedCity) {
          setSelectedCity(matchedCity.name_ar);
          setCustomCity(false);
        } else {
          setSelectedCity(rev.city);
          setCustomCity(true);
        }
      }
    }
    const autoParts = [rev.district, rev.street].filter(Boolean).join('، ');
    if (autoParts) {
      setAddressDetails((prev) => (prev.trim() ? prev : autoParts));
    }
  };

  // Free Google Maps GPS Location Fetcher (Auto GPS + Open Interactive Map Fallback)
  const handleGetLocation = () => {
    if (!navigator.geolocation) {
      setShowMapPicker(true);
      setLocationError(
        language === 'ar'
          ? 'المتصفح لا يدعم GPS التلقائي — يمكنك تحديد موقعك يدوياً من الخريطة التفاعلية بالأسفل.'
          : 'Geolocation unavailable — pin your location manually on the map below.'
      );
      return;
    }
    setIsLocating(true);
    setLocationError('');
    setLocationSuccess('');

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        void applySelectedCoordinates(pos.coords.latitude, pos.coords.longitude, 'gps');
      },
      () => {
        setIsLocating(false);
        setShowMapPicker(true);
        setLocationError(
          language === 'ar'
            ? 'تعذر التقاط GPS تلقائياً — يمكنك الضغط مباشرة على الخريطة لتحديد مكان التوصيل بدقة.'
            : 'Could not read GPS automatically — click directly on the map below to pin your location.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setErrorMsg('');

    if (isOfflineCatalog || navigator.onLine === false) {
      setErrorMsg(language==='ar'?'اتصل بالإنترنت وحدّث الكتالوج قبل تأكيد الطلب. سلتك محفوظة.':'Reconnect and refresh the catalog before confirming. Your cart is saved.');return;
    }

    if (!customerName.trim()) {
      setErrorMsg(language === 'ar' ? 'يرجى كتابة الاسم بالكامل.' : 'Please enter your full name.');
      return;
    }
    if (!isEgyptianPhone(customerPhone)) {
      setErrorMsg(language === 'ar' ? 'يرجى إدخال رقم هاتف مصري صحيح للتواصل.' : 'Please enter a valid phone number.');
      return;
    }
    if (!selectedGovId || !selectedCity.trim() || !addressDetails.trim()) {
      setErrorMsg(language === 'ar' ? 'يرجى اختيار المحافظة والمدينة وكتابة العنوان بالتفصيل.' : 'Please select your governorate/city and enter your full delivery address.');
      return;
    }

    if (customerSecondaryPhone.trim() && !isEgyptianPhone(customerSecondaryPhone)) {
      setErrorMsg(language === 'ar' ? 'رقم الهاتف البديل غير صحيح.' : 'The alternative phone number is invalid.'); return;
    }
    if (!isGoogleMapsUrl(googleMapsUrl)) {
      setErrorMsg(language === 'ar' ? 'يرجى إدخال رابط صحيح من Google Maps.' : 'Please enter a valid Google Maps link.'); return;
    }
    if (!isNoPaymentTestSelected) {
      if (!hasAnyGatewayMethod) {
        setErrorMsg(language === 'ar' ? 'بوابة الدفع الإلكتروني Paymob غير جاهزة حالياً. يرجى المحاولة لاحقاً.' : 'Paymob online payment gateway is currently unavailable. Please try again later.');
        return;
      }
      if (paymentMethod === 'credit_card' && !gateway?.methods?.card) {
        setErrorMsg(language === 'ar' ? 'الدفع بالبطاقة البنكية أونلاين غير مفعل حالياً.' : 'Online card payment is currently unavailable.');
        return;
      }
      if (paymentMethod === 'vodafone_cash' && !gateway?.methods?.wallet) {
        setErrorMsg(language === 'ar' ? 'الدفع بالمحفظة الإلكترونية عبر Paymob غير مفعل حالياً.' : 'Online wallet payment via Paymob is currently unavailable.');
        return;
      }
      if (paymentMethod !== 'credit_card' && paymentMethod !== 'vodafone_cash') {
        setErrorMsg(language === 'ar' ? 'الدفع متاح فقط عبر البطاقة البنكية أو المحفظة الإلكترونية من خلال Paymob.' : 'Payment is available via Card or E-Wallet through Paymob only.');
        return;
      }
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    let redirectingToGateway = false;

    try {
      const cleanAddressDetails = addressDetails.trim();
      if (user && saveAddress && selectedAddressId === 'new') {
        const saved = await addAddress({
          address_type: 'home',
          extra_details: cleanAddressDetails,
          google_maps_url: googleMapsUrl || undefined,
          latitude,
          longitude,
          title: language === 'ar' ? 'العنوان' : 'Address',
          governorate: currentGov.name_ar,
          city: selectedCity,
          details: cleanAddressDetails,
          isDefault: !user?.addresses?.length,
        });
        if (!saved.success) throw new Error(saved.error || (language === 'ar' ? 'تعذّر حفظ العنوان.' : 'Could not save address.'));
      }

      if (!checkoutAttemptKeyRef.current) {
        checkoutAttemptKeyRef.current =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? `idem-${crypto.randomUUID()}`
            : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        if (typeof window !== 'undefined') {
          try {
            window.sessionStorage.setItem(
              'joe_checkout_attempt_map',
              JSON.stringify({ sig: attemptStorageKey, key: checkoutAttemptKeyRef.current })
            );
          } catch {}
        }
      }

      const normalizedPrimaryPhone = normalizePhone(customerPhone);
      const order = await createOrder({
        extra_details: cleanAddressDetails,
        customer_name: customerName.trim(),
        customer_phone: normalizedPrimaryPhone,
        customer_whatsapp: normalizedPrimaryPhone,
        customer_email: customerEmail || undefined,
        customer_secondary_phone: customerSecondaryPhone ? normalizePhone(customerSecondaryPhone) : undefined,
        governorate: currentGov.name_ar,
        city: selectedCity.trim(),
        address_details: cleanAddressDetails,
        google_maps_url: googleMapsUrl || undefined,
        latitude,
        longitude,
        session_id: sessionId,
        idempotency_key: checkoutAttemptKeyRef.current,
        items: cart,
        subtotal: cartSubtotal,
        shipping_fee: shippingFee,
        discount: couponDiscount,
        coupon_code: appliedCoupon ? appliedCoupon.code : undefined,
        use_points: pointsRedemption.pointsRedeemed > 0,
        points_redeemed: pointsRedemption.pointsRedeemed,
        points_discount: pointsRedemption.pointsDiscount,
        points_earned: expectedEarnedPoints,
        total: grandTotal,
        payment_method: paymentMethod,
        payment_scope: isNoPaymentTestSelected ? 'full' : effectivePaymentScope,
        deposit_amount: isNoPaymentTestSelected ? 0 : amountDueNow,
        remaining_amount: isNoPaymentTestSelected ? grandTotal : remainingDueOnDelivery,
        payment_status: 'unpaid',
        order_status: 'pending',
      });

      if (order.checkout_url && typeof window !== 'undefined') {
        redirectingToGateway = true;
        window.location.assign(order.checkout_url);
        return;
      }

      checkoutAttemptKeyRef.current = '';
      if (typeof window !== 'undefined') {
        try { window.sessionStorage.removeItem('joe_checkout_attempt_map'); } catch {}
      }

      // Confetti celebration
      try {
        confetti({
          particleCount: 100,
          spread: 80,
          origin: { y: 0.6 }
        });
      } catch (err) {}

      navigate('order-success');
    } catch (err: any) {
      const safeMsg = err?.message && !/sql|postgres|syntax|ECONN|stack/i.test(String(err.message))
        ? err.message
        : (language === 'ar' ? 'تعذر إتمام الطلب الآن. سلتك محفوظة، حاول مرة أخرى.' : 'Could not complete order right now. Your cart is saved.');
      setErrorMsg(safeMsg);
    } finally {
      if (!redirectingToGateway) {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <div className="mb-8">
        <h1 className="text-2xl sm:text-3xl font-black text-slate-900 font-cairo flex items-center gap-2">
          <span>{t('checkoutTitle')}</span>
          <span className="w-2 h-2 rounded-full bg-amber-400"></span>
        </h1>
        <p className="text-xs text-slate-600 font-cairo mt-1">
          {language === 'ar'
            ? 'أدخل بيانات التوصيل الدقيقة واختر طريقة الدفع المناسبة لاستلام طلبك فوراً مع شهادة الضمان'
            : 'Enter precise delivery details and select your preferred payment method.'}
        </p>
      </div>

      <form onSubmit={handleSubmitOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Optional Returning Customer Hint / Active Account Banner */}
        {!isAuthenticated ? (
          <div
            data-testid="guest-checkout-banner"
            className="lg:col-span-12 px-5 py-3.5 rounded-2xl bg-slate-100/80 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs font-cairo"
          >
            <div className="flex items-center gap-2 text-slate-700">
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                {language === 'ar'
                  ? 'يمكنك إتمام الطلب مباشرة دون تسجيل دخول — سيتم فتح حساب لك تلقائياً ببيانات الطلب لمتابعة الشحنة والضمان.'
                  : 'Order directly without signing in — an account will be created automatically from your order details.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => openAuthModal(undefined, 'checkout')}
              className="text-amber-700 hover:underline font-bold shrink-0 text-start sm:text-end"
            >
              {language === 'ar' ? 'لديك حساب مسجل؟ تسجيل الدخول' : 'Have an account? Sign in'}
            </button>
          </div>
        ) : (
          <div className="lg:col-span-12 p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between text-xs font-cairo">
            <div className="flex items-center gap-3">
              <CheckCircle className="w-5 h-5 text-emerald-700" />
              <div>
                <span className="text-slate-900 font-bold">{language === 'ar' ? 'طلبك مسجل باسم العميل:' : 'Order registered to:'} {user?.name}</span>
                <span className="text-slate-600 text-[11px] block">
                  {isSyntheticPhoneEmail(user?.email)
                    ? user?.phone
                    : [user?.email, user?.phone].filter(Boolean).join(' • ')}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('profile')}
              className="text-amber-700 hover:underline font-bold"
            >
              {language === 'ar' ? 'عرض ملفي الشخصي' : 'View Profile'}
            </button>
          </div>
        )}

        {/* Left 7 Columns: Shipping Info & Payment Methods */}
        <div className="lg:col-span-7 space-y-6">

          {/* Step 1: Recipient & Shipping Information */}
          <div className="p-6 rounded-3xl bg-white border border-slate-200 space-y-5">
            <h2 className="text-base font-bold text-slate-900 font-cairo flex items-center gap-2 border-b border-slate-200 pb-3">
              <Truck className="w-5 h-5 text-amber-700" />
              <span>{language === 'ar' ? '1. بيانات المستلم وعنوان التوصيل' : '1. Recipient & Shipping Address'}</span>
            </h2>

            {/* Saved Addresses Picker for Logged-In Users */}
            {user?.addresses && user.addresses.length > 0 && (
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 space-y-3 font-cairo">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-700 text-xs flex items-center gap-1.5">
                    <Home className="w-4 h-4 text-amber-700" />
                    {language === 'ar' ? 'اختر من عناوينك المسجلة:' : 'Select from saved addresses:'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAddressId('new');
                      setAddressDetails('');
                      setSelectedCity('');
                      setCustomCity(false);
                      setGoogleMapsUrl('');
                    }}
                    className={`text-[11px] font-bold px-2 py-1 rounded transition-all ${
                      selectedAddressId === 'new'
                        ? 'bg-amber-500 text-black'
                        : 'text-amber-700 hover:underline'
                    }`}
                  >
                    + {language === 'ar' ? 'كتابة عنوان جديد' : 'Enter new address'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {user.addresses.map((addr) => {
                    const isSelected = selectedAddressId === addr.id;
                    return (
                      <button
                        key={addr.id}
                        type="button"
                        onClick={() => {
                          setSelectedAddressId(addr.id);
                          setGoogleMapsUrl(addr.google_maps_url || '');
                          setAddressDetails(addr.details || addr.extra_details || [addr.district, addr.street].filter(Boolean).join('، '));
                          setSelectedCity(addr.city);
                          const foundGov = findAddressGovernorate(addr.governorate, addr.city);
                          setSelectedGovId(foundGov?.id || '');
                          setCustomCity(false);
                        }}
                        className={`p-3 rounded-xl border text-right transition-all flex flex-col justify-between ${
                          isSelected
                            ? 'bg-amber-500/20 border-amber-400 text-slate-900 shadow-md'
                            : 'bg-slate-100/80 border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <div className="flex items-center justify-between w-full">
                          <span className="font-bold text-xs text-amber-700 flex items-center gap-1">
                            <span>{addr.title}</span>
                            {addr.isDefault && <span className="text-[9px] px-1 rounded bg-amber-400/20 text-amber-700">{language === 'ar' ? 'افتراضي' : 'Default'}</span>}
                          </span>
                          {isSelected && <CheckCircle className="w-4 h-4 text-amber-700" />}
                        </div>
                        <p className="text-[11px] text-slate-800 mt-1 line-clamp-2 leading-relaxed">{addr.details}</p>
                        <span className="text-[10px] text-slate-600 mt-1">
                          {(() => {
                            const g = findAddressGovernorate(addr.governorate);
                            const gLabel = language === 'ar' ? (g?.name_ar || addr.governorate) : (g?.name_en || addr.governorate);
                            const cObj = g?.cities.find(c => c.name_ar === addr.city);
                            const cLabel = language === 'ar' ? (cObj?.name_ar || addr.city) : (cObj?.name_en || addr.city);
                            return [gLabel, cLabel].filter(Boolean).join(' - ');
                          })()}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-4 text-xs font-cairo">
              {/* Full Name */}
              <div>
                <label className="block text-slate-600 font-semibold mb-1">
                  {language === 'ar' ? 'الاسم الكامل للمستلم *' : 'Recipient Full Name *'}
                </label>
                <input
                  type="text"
                  required
                  autoComplete="name" aria-label={language === 'ar' ? 'الاسم الكامل للمستلم' : 'Recipient Full Name'} value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder={language === 'ar' ? 'مثال: أحمد محمد عبد الله' : 'e.g. Ahmed Mohamed Abdallah'}
                  className="w-full bg-slate-100 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 placeholder-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              {/* Primary Phone & Secondary Backup Phone */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 font-semibold mb-1 flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 text-amber-700" />
                    <span>{language === 'ar' ? 'رقم الهاتف الأساسي *' : 'Primary Phone Number *'}</span>
                  </label>
                  <input
                    type="tel"
                    required
                    autoComplete="tel" dir="ltr" aria-label={language === 'ar' ? 'رقم الهاتف الأساسي' : 'Primary Phone Number'} value={customerPhone}
                    onChange={(e) => handlePhoneChange(e.target.value)}
                    placeholder="010XXXXXXXX"
                    className="w-full bg-slate-100 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 font-outfit placeholder-slate-500 focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label className="block text-slate-600 font-semibold mb-1 flex items-center justify-between">
                    <span className="flex items-center gap-1">
                      <Phone className="w-3.5 h-3.5 text-slate-600" />
                      <span>
                        {language === 'ar'
                          ? <>رقم هاتف بديل <span className="text-slate-500 font-normal">(اختياري)</span></>
                          : <>Backup Phone <span className="text-slate-500 font-normal">(Optional)</span></>}
                      </span>
                    </span>
                  </label>
                  <input
                    type="tel"
                    dir="ltr" aria-label={language === 'ar' ? 'رقم الهاتف البديل اختياري' : 'Backup Phone Optional'} value={customerSecondaryPhone}
                    onChange={(e) => setCustomerSecondaryPhone(e.target.value)}
                    placeholder={language === 'ar' ? '011XXXXXXXX (اختياري)' : '011XXXXXXXX (optional)'}
                    className="w-full bg-slate-100 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 font-outfit placeholder-slate-500 focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>

              {/* Governorate & City */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 font-semibold mb-1">
                    {language === 'ar' ? 'المحافظة *' : 'Governorate *'}
                  </label>
                  <select
                    required
                    aria-label={language === 'ar' ? 'المحافظة' : 'Governorate'}
                    value={selectedGovId}
                    onChange={(e) => {
                      setSelectedGovId(e.target.value);
                      setSelectedCity('');
                      setCustomCity(false);
                    }}
                    className="w-full bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 font-cairo focus:outline-none focus:border-amber-400 cursor-pointer"
                  >
                    <option value="">{language === 'ar' ? 'اختر المحافظة...' : 'Select governorate...'}</option>
                    {egyptianGovernorates.map((gov) => (
                      <option key={gov.id} value={gov.id} className="bg-slate-100">
                        {language === 'ar'
                          ? `${gov.name_ar}${gov.id === 'daqahlia' ? ' (المنصورة ومراكزها)' : ''}`
                          : `${gov.name_en}${gov.id === 'daqahlia' ? ' (Mansoura & Centers)' : ''}`}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-600 font-semibold mb-1">
                    {language === 'ar' ? 'المدينة / المركز / المنطقة *' : 'City / District / Area *'}
                  </label>
                  <select
                    aria-label={language === 'ar' ? 'المدينة / المركز' : 'City'}
                    required
                    value={customCity ? '__other__' : selectedCity}
                    onChange={(e) => { if (e.target.value === '__other__') { setCustomCity(true); setSelectedCity(''); } else { setSelectedCity(e.target.value); } }}
                    className="w-full bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 font-cairo focus:outline-none focus:border-amber-400 cursor-pointer"
                  >
                    <option value="">{language === 'ar' ? 'اختر المنطقة / المركز...' : 'Select city / area...'}</option>
                    {selectedCity && !availableCities.some(c => c.name_ar === selectedCity) && <option value={selectedCity}>{selectedCity}</option>}
                    <option value="__other__">{language === 'ar' ? 'اكتب مدينة / قرية أخرى' : 'Enter another city / village'}</option>
                    {availableCities.map((c, i) => (
                      <option key={i} value={c.name_ar} className="bg-slate-100">
                        {language === 'ar' ? c.name_ar : (c.name_en || c.name_ar)}
                      </option>
                    ))}
                  </select>
                  {customCity && <input required aria-label={language === 'ar' ? 'اسم المدينة أو القرية' : 'City or village name'} value={selectedCity} maxLength={100} onChange={e => setSelectedCity(e.target.value)} placeholder={language === 'ar' ? 'اكتب اسم المدينة / القرية' : 'Type city or village name'} className="w-full mt-2 bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-slate-900" />}
                </div>
              </div>

              <div>
                <label htmlFor="address-details" className="block text-slate-700 font-semibold mb-1">
                  {language === 'ar' ? 'العنوان بالتفصيل *' : 'Detailed Address *'}
                </label>
                <textarea
                  id="address-details"
                  required
                  rows={3}
                  maxLength={500}
                  value={addressDetails}
                  onChange={e => setAddressDetails(e.target.value)}
                  placeholder={language === 'ar' ? 'اكتب العنوان بالتفصيل (اسم الشارع، رقم العمارة أو المنزل، الدور، الشقة، وأقرب علامة مميزة)...' : 'Enter street name, building/house number, floor, apartment, and nearest landmark...'}
                  className="w-full bg-slate-100 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 placeholder-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>
              {selectedAddressId === 'new' && user && <label className="flex items-center gap-2 text-slate-700">
                <input type="checkbox" className="accent-amber-600" checked={saveAddress} onChange={e => setSaveAddress(e.target.checked)} />
                {language === 'ar' ? 'احفظ هذا العنوان في حسابي للطلبات القادمة' : 'Save this address for future orders'}
              </label>}

              {/* Google Maps Location Integration (Auto GPS + Interactive Leaflet Map) */}
              <div className="p-4 rounded-2xl bg-gradient-to-r from-blue-50/40 via-slate-100 to-blue-50/20 border border-blue-500/30 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="font-bold text-blue-700 text-xs flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-blue-700" />
                      <span>{language === 'ar' ? 'تحديد موقع التوصيل بدقة (GPS تلقائي أو اختيار من الخريطة)' : 'Pinpoint Delivery Location (Auto GPS or Map)'}</span>
                    </span>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      {language === 'ar'
                        ? 'حدّد مكان منزلك تلقائياً أو اضغط «تحديد من الخريطة يدوياً» لتحريك الدبوس إلى موقعك بالضبط.'
                        : 'Detect your home automatically or click "Select manually on map" to drag the pin.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 flex-shrink-0">
                    <button
                      type="button"
                      onClick={handleGetLocation}
                      disabled={isLocating}
                      className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all active:scale-95 disabled:opacity-50"
                    >
                      {isLocating ? (
                        <>
                          <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          <span>{language === 'ar' ? 'جاري الالتقاط...' : 'Locating...'}</span>
                        </>
                      ) : (
                        <>
                          <Navigation className="w-3.5 h-3.5" />
                          <span>{language === 'ar' ? 'تحديد تلقائي (GPS)' : 'Auto Detect (GPS)'}</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowMapPicker(prev => !prev)}
                      className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-blue-300 text-blue-800 font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all"
                    >
                      <MapIcon className="w-3.5 h-3.5" />
                      <span>{showMapPicker ? (language === 'ar' ? 'إخفاء الخريطة' : 'Hide Map') : (language === 'ar' ? 'تحديد من الخريطة يدوياً' : 'Select manually on map')}</span>
                    </button>
                  </div>
                </div>

                {showMapPicker && (
                  <React.Suspense
                    fallback={
                      <div className="h-[260px] rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-xs text-slate-500">
                        {language === 'ar' ? 'جاري تحميل الخريطة التفاعلية...' : 'Loading interactive map...'}
                      </div>
                    }
                  >
                    <LocationPickerMap
                      governorate={currentGov.name_ar}
                      latitude={latitude}
                      longitude={longitude}
                      onSelectCoords={(lat, lng) => void applySelectedCoordinates(lat, lng, 'map')}
                    />
                  </React.Suspense>
                )}

                {locationSuccess && (
                  <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 text-xs flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <CheckCircle className="w-4 h-4 text-emerald-700 flex-shrink-0" />
                      <span>{locationSuccess}</span>
                    </div>
                    {googleMapsUrl && (
                      <a
                        href={googleMapsUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-amber-700 hover:underline flex items-center gap-1 text-[11px] font-bold"
                      >
                        <span>{language === 'ar' ? 'معاينة على الخريطة' : 'Preview on Map'}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}

                {locationError && (
                  <div className="p-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-700 text-[11px]">
                    {locationError}
                  </div>
                )}

              </div>
            </div>
          </div>

          {/* Step 2: Two-Tier Payment Method (Deposit vs Full Payment + Card / InstaPay / Wallets) */}
          <div className="p-6 rounded-3xl bg-white border border-slate-200 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <h2 className="text-base font-bold text-slate-900 font-cairo flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-amber-700" />
                <span>{language === 'ar' ? '2. طريقة الدفع' : '2. Payment Method'}</span>
              </h2>
              <span className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold font-cairo ${isNoPaymentTestSelected ? 'bg-rose-100 text-rose-800 border border-rose-200' : 'bg-amber-100 text-amber-900'}`}>
                {isNoPaymentTestSelected
                  ? (language === 'ar' ? 'وضع الاختبار مفعّل — بدون دفع' : 'Test Mode Active — No Payment')
                  : (language === 'ar' ? 'يتطلب سداد عربون مبدئي أو القيمة كاملة' : 'Requires upfront deposit or full payment')}
              </span>
            </div>

            {/* Tier Selector: Partial Deposit vs Full Payment */}
            {!isNoPaymentTestSelected && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-cairo">
              <button
                type="button"
                disabled={!hasDepositSplit}
                onClick={() => setPaymentScope('deposit')}
                className={`p-4 rounded-2xl border-2 text-start transition-all space-y-1.5 ${
                  !hasDepositSplit
                    ? 'border-slate-200 bg-slate-50 opacity-50 cursor-not-allowed'
                    : effectivePaymentScope === 'deposit'
                      ? 'border-amber-500 bg-amber-50 shadow-glow-gold'
                      : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-slate-900 font-black text-sm flex items-center gap-1.5">
                    <Wallet className="w-4 h-4 text-amber-700" />
                    <span>{language === 'ar' ? 'دفع عربون مبدئي' : 'Pay Deposit Upfront'}</span>
                  </strong>
                  <span className="px-2 py-0.5 rounded-lg bg-amber-500 text-black text-[11px] font-black font-outfit">
                    {formatPrice(computedDepositAmount)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  {hasDepositSplit
                    ? depositCfg.mode === 'shipping_fee'
                      ? (language === 'ar'
                        ? `سداد قيمة الشحن لمحافظة ${currentGov.name_ar} الآن (${formatPrice(computedDepositAmount)})، والباقي (${formatPrice(grandTotal - computedDepositAmount)}) عند الاستلام.`
                        : `Pay ${currentGov.name_en} shipping fee now (${formatPrice(computedDepositAmount)}), and pay the remaining ${formatPrice(grandTotal - computedDepositAmount)} on delivery.`)
                      : depositCfg.mode === 'percentage'
                        ? (language === 'ar'
                          ? `سداد ${depositCfg.percentage}% عربون لتأكيد الطلب (${formatPrice(computedDepositAmount)})، والباقي (${formatPrice(grandTotal - computedDepositAmount)}) عند الاستلام.`
                          : `Pay a ${depositCfg.percentage}% deposit now (${formatPrice(computedDepositAmount)}), and ${formatPrice(grandTotal - computedDepositAmount)} on delivery.`)
                        : (language === 'ar'
                          ? `سداد الحد الأدنى للعربون الآن (${formatPrice(computedDepositAmount)})، والباقي (${formatPrice(grandTotal - computedDepositAmount)}) عند الاستلام.`
                          : `Pay minimum deposit now (${formatPrice(computedDepositAmount)}), and ${formatPrice(grandTotal - computedDepositAmount)} on delivery.`)
                    : (language === 'ar'
                      ? 'قيمة هذا الطلب تساوي أو تقل عن الحد الأدنى للعربون، لذلك يُسدد بالكامل.'
                      : 'This order total does not exceed the minimum deposit, so full payment applies.')}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setPaymentScope('full')}
                className={`p-4 rounded-2xl border-2 text-start transition-all space-y-1.5 ${
                  effectivePaymentScope === 'full'
                    ? 'border-slate-900 bg-slate-900 text-white shadow-lg'
                    : 'border-slate-200 bg-slate-50 text-slate-900 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="font-black text-sm flex items-center gap-1.5">
                    <ShieldCheck className={`w-4 h-4 ${effectivePaymentScope === 'full' ? 'text-amber-400' : 'text-emerald-700'}`} />
                    <span>{language === 'ar' ? 'الدفع الكلي مقدماً' : 'Pay Full Amount Now'}</span>
                  </strong>
                  <span
                    className={`px-2 py-0.5 rounded-lg text-[11px] font-black font-outfit ${
                      effectivePaymentScope === 'full'
                        ? 'bg-amber-400 text-black'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {formatPrice(grandTotal)}
                  </span>
                </div>
                <p className={`text-[11px] leading-relaxed ${effectivePaymentScope === 'full' ? 'text-slate-300' : 'text-slate-600'}`}>
                  {language === 'ar'
                    ? 'سداد قيمة الطلب بالكامل الآن إلكترونياً — ولن يُطلب منك أي مبلغ عند الاستلام (0 ج.م).'
                    : 'Pay your entire order online now — zero cash due upon delivery (0 EGP).'}
                </p>
              </button>
            </div>
            )}

            {/* Sub-Method Picker for Selected Scope */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-cairo">
                <span className="font-bold text-slate-800">
                  {language === 'ar'
                    ? (isNoPaymentTestSelected
                        ? 'وضع الاختبار: إتمام الطلب مباشرة بدون دفع:'
                        : effectivePaymentScope === 'deposit'
                          ? `اختر وسيلة دفع العربون (${formatPrice(amountDueNow)}):`
                          : `اختر وسيلة الدفع الكلي (${formatPrice(amountDueNow)}):`)
                    : (isNoPaymentTestSelected
                        ? 'Test Mode: Complete order directly without payment:'
                        : effectivePaymentScope === 'deposit'
                          ? `Choose deposit payment method (${formatPrice(amountDueNow)}):`
                          : `Choose full payment method (${formatPrice(amountDueNow)}):`)}
                </span>
              </div>

              {allowNoPaymentTest && (
                <label
                  data-testid="checkout-payment-test-no-pay"
                  className={`flex items-start gap-3 p-4 rounded-2xl border-2 transition-all cursor-pointer ${
                    paymentMethod === 'cod'
                      ? 'border-amber-500 bg-amber-50 shadow-md'
                      : 'border-amber-200 bg-amber-50/50 hover:bg-amber-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="payment"
                    value="cod"
                    checked={paymentMethod === 'cod'}
                    onChange={() => setPaymentMethod('cod')}
                    className="mt-1 accent-amber-600"
                  />
                  <div className="flex-1 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-slate-900 font-black text-sm flex items-center gap-1.5">
                        <CheckCircle className="w-4 h-4 text-amber-700" />
                        <span>
                          {language === 'ar'
                            ? 'إتمام الطلب بدون دفع (وضع الاختبار)'
                            : 'Complete Order Without Payment (Test Mode)'}
                        </span>
                      </strong>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200 font-black">
                        {language === 'ar' ? 'للاختبار فقط — 0 ج.م الآن' : 'Test Only — 0 EGP Now'}
                      </span>
                    </div>
                    <p className="text-slate-700 text-[11px] mt-1">
                      {language === 'ar'
                        ? 'مفعّل مؤقتاً من لوحة الإدارة لاختبار تسجيل الطلبات بدون التحويل لبوابة الدفع الإلكتروني.'
                        : 'Temporarily enabled from Admin Dashboard to test placing orders without redirecting to the payment gateway.'}
                    </p>
                  </div>
                </label>
              )}

              {/* 1. Credit / Debit Card */}
              <label
                className={`flex items-start gap-3 p-4 rounded-2xl border transition-all ${
                  !gateway?.methods?.card
                    ? 'border-slate-200 bg-slate-50 opacity-75 cursor-not-allowed'
                    : paymentMethod === 'credit_card'
                      ? 'border-indigo-400 bg-indigo-500/10 shadow-md cursor-pointer'
                      : 'border-slate-200 bg-slate-100/60 hover:bg-slate-100 cursor-pointer'
                }`}
              >
                <input
                  type="radio"
                  name="payment"
                  value="credit_card"
                  disabled={!gateway?.methods?.card}
                  checked={paymentMethod === 'credit_card'}
                  onChange={() => gateway?.methods?.card && setPaymentMethod('credit_card')}
                  className="mt-1 accent-indigo-600"
                />
                <div className="flex-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-slate-900 font-bold text-sm flex items-center gap-1.5">
                      <CreditCard className="w-4 h-4 text-indigo-700" />
                      <span>
                        {language === 'ar'
                          ? (effectivePaymentScope === 'deposit'
                              ? 'دفع العربون بالبطاقة البنكية (Visa / Mastercard / Meeza)'
                              : 'الدفع الكلي بالبطاقة البنكية (Visa / Mastercard / Meeza)')
                          : (effectivePaymentScope === 'deposit'
                              ? 'Pay Deposit by Card (Visa / Mastercard / Meeza)'
                              : 'Pay Full Amount by Card (Visa / Mastercard / Meeza)')}
                      </span>
                    </strong>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded font-bold ${
                        gateway?.methods?.card
                          ? 'bg-emerald-500/20 text-emerald-700'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {gateway?.methods?.card
                        ? (language === 'ar' ? `متاح أونلاين (${gateway.provider === 'paymob' ? 'Paymob' : 'Kashier'})` : `Available online (${gateway.provider === 'paymob' ? 'Paymob' : 'Kashier'})`)
                        : (language === 'ar' ? 'قريباً — جاهز للتفعيل من لوحة الإدارة' : 'Coming soon — ready to enable in admin')}
                    </span>
                  </div>
                  <p className="text-slate-600 text-[11px] mt-1">
                    {gateway?.methods?.card
                      ? (effectivePaymentScope === 'deposit'
                          ? (language === 'ar' ? `سيتم تحويلك لبوابة الدفع المشفرة لسداد العربون فقط (${formatPrice(amountDueNow)}).` : `Redirecting to encrypted checkout for deposit only (${formatPrice(amountDueNow)}).`)
                          : (language === 'ar' ? `سيتم تحويلك لبوابة الدفع المشفرة لسداد كامل قيمة الطلب (${formatPrice(amountDueNow)}).` : `Redirecting to encrypted checkout for full order amount (${formatPrice(amountDueNow)}).`))
                      : (language === 'ar'
                          ? 'بمجرد إضافة مفاتيح Kashier أو Paymob من الإعدادات، سيعمل الدفع بالبطاقات تلقائياً.'
                          : 'Card payments activate automatically once Kashier or Paymob keys are configured.')}
                  </p>
                </div>
              </label>

              {/* 2. Electronic Wallets via Paymob ONLY (Vodafone Cash / Orange / Etisalat / WE) */}
              <label
                className={`flex items-start gap-3 p-4 rounded-2xl border transition-all ${
                  !gateway?.methods?.wallet
                    ? 'border-slate-200 bg-slate-50 opacity-75 cursor-not-allowed'
                    : paymentMethod === 'vodafone_cash'
                      ? 'border-red-400 bg-red-500/10 shadow-md cursor-pointer'
                      : 'border-slate-200 bg-slate-100/60 hover:bg-slate-100 cursor-pointer'
                }`}
              >
                <input
                  type="radio"
                  name="payment"
                  value="vodafone_cash"
                  disabled={!gateway?.methods?.wallet}
                  checked={paymentMethod === 'vodafone_cash'}
                  onChange={() => gateway?.methods?.wallet && setPaymentMethod('vodafone_cash')}
                  className="mt-1 accent-red-500"
                />
                <div className="flex-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-slate-900 font-bold text-sm flex items-center gap-1.5">
                      <Receipt className="w-4 h-4 text-red-600" />
                      <span>
                        {language === 'ar'
                          ? (effectivePaymentScope === 'deposit'
                              ? 'دفع العربون بالمحافظ الإلكترونية (Vodafone Cash / Orange / WE / Etisalat)'
                              : 'الدفع الكلي بالمحافظ الإلكترونية (Vodafone Cash / Orange / WE / Etisalat)')
                          : (effectivePaymentScope === 'deposit'
                              ? 'Pay Deposit via E-Wallets (Vodafone Cash / Orange / WE / Etisalat)'
                              : 'Pay Full via E-Wallets (Vodafone Cash / Orange / WE / Etisalat)')}
                      </span>
                    </strong>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded font-bold ${
                        gateway?.methods?.wallet
                          ? 'bg-emerald-500/20 text-emerald-700'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {gateway?.methods?.wallet
                        ? (language === 'ar' ? 'متاح أونلاين (Paymob)' : 'Available online (Paymob)')
                        : (language === 'ar' ? 'غير متاح حالياً' : 'Currently unavailable')}
                    </span>
                  </div>
                  <p className="text-slate-600 text-[11px] mt-1">
                    {gateway?.methods?.wallet
                      ? (language === 'ar' ? `سيتم تحويلك لبوابة Paymob المشفرة للدفع بالمحفظة الإلكترونية (${formatPrice(amountDueNow)}).` : `Redirecting to encrypted Paymob wallet checkout for ${formatPrice(amountDueNow)}.`)
                      : (language === 'ar' ? 'الدفع بالمحافظ الإلكترونية يتم حصرياً عبر بوابة Paymob بمجرد اكتمال تفعيل المفاتيح.' : 'E-wallet payments are processed exclusively through Paymob once keys are active.')}
                  </p>
                </div>
              </label>

              {!hasAnyGatewayMethod && !allowNoPaymentTest && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-cairo flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    {language === 'ar'
                      ? 'بوابة الدفع الإلكتروني Paymob قيد استكمال التفعيل حالياً. الدفع متاح فقط عبر البطاقات البنكية والمحافظ الإلكترونية عبر Paymob.'
                      : 'Paymob online payment gateway is currently being activated. Only Paymob Card and E-Wallet payments are accepted.'}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right 5 Columns: Order Summary Card & Submit */}
        <div className="lg:col-span-5 space-y-6 lg:sticky self-start" style={{ top: 'calc(var(--store-header-height, 150px) + 16px)' }}>
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-1.5">
            <h3 className="font-bold text-slate-900 text-xs">{language === 'ar' ? 'ملخص عنوان التسليم' : 'Delivery Destination'}</h3>
            <p className="text-sm text-slate-700 leading-relaxed">
              {[
                language === 'ar' ? currentGov.name_ar : currentGov.name_en,
                language === 'ar' ? selectedCity : (availableCities.find(c => c.name_ar === selectedCity)?.name_en || selectedCity),
                addressDetails.trim()
              ].filter(Boolean).join(' • ') || (language === 'ar' ? 'يرجى تحديد المحافظة والمدينة والعنوان بالتفصيل' : 'Please enter your delivery address')}
            </p>
          </div>
          <div className="p-6 rounded-3xl bg-white border border-amber-500/30 shadow-2xl space-y-5">
            <h2 className="text-base font-bold text-slate-900 font-cairo border-b border-slate-200 pb-3 flex items-center justify-between">
              <span>{language === 'ar' ? 'ملخص الطلب' : 'Order Summary'} ({cart.reduce((s, i) => s + i.quantity, 0)})</span>
              <span className="text-xs text-amber-700 font-outfit">{cart.length} {language === 'ar' ? 'أصناف' : 'Items'}</span>
            </h2>

            {/* Items mini list */}
            <div className="max-h-60 overflow-y-auto space-y-3 divide-y divide-slate-200 pr-1">
              {cart.map((item, idx) => (
                <div key={idx} className="pt-2 flex items-center gap-3">
                  <img
                    src={normalizeProductImage(item.product.images[0])}
                    alt=""
                    className="w-12 h-12 rounded-xl object-cover bg-slate-100 border border-slate-200 flex-shrink-0"
                  />
                  <div className="flex-1 min-w-0 text-xs font-cairo">
                    <h4 className="font-bold text-slate-900 truncate"><InfoButton details={productDetail(item.product, language, formatPrice)}>{language === 'ar' ? item.product.name_ar : item.product.name_en}</InfoButton></h4>
                    <p className="text-[10px] text-slate-600">
                      {[item.selected_storage || item.product.storage, language === 'ar' ? (item.selected_color || item.product.color_ar) : (item.selected_color || item.product.color_en)].filter(Boolean).join(' • ')}{([item.selected_storage || item.product.storage, item.selected_color || item.product.color_ar || item.product.color_en].some(Boolean)) ? ` × ${item.quantity}` : `${language === 'ar' ? 'الكمية:' : 'Qty:'} ${item.quantity}`}
                    </p>
                    <span className="text-amber-700 font-outfit font-bold">
                      {formatPrice(item.product.price * item.quantity)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Coupon Code Section */}
            <div className="pt-3 border-t border-slate-200 space-y-2">
              <label className="block text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-amber-600" />
                <span>{language === 'ar' ? 'هل لديك كود خصم؟' : 'Have a promo code?'}</span>
              </label>

              {appliedCoupon ? (
                <div className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-800 font-bold font-outfit uppercase">
                      {appliedCoupon.code}
                    </span>
                    <span className="text-emerald-800 font-semibold">
                      {language === 'ar'
                        ? `خصم ${appliedCoupon.discount_type === 'percentage' ? `${appliedCoupon.discount_value}%` : `${appliedCoupon.discount_value} ج.م`} (-${formatPrice(couponDiscount)})`
                        : `Discount (-${formatPrice(couponDiscount)})`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleRemoveCoupon}
                    className="p-1 rounded-lg hover:bg-emerald-500/20 text-rose-600 transition-colors"
                    title={language === 'ar' ? 'إلغاء كود الخصم' : 'Remove coupon'}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder={language === 'ar' ? 'أدخل كود الخصم (مثال: JOE2026)' : 'Enter promo code (e.g. JOE2026)'}
                    className="flex-1 bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-amber-500 uppercase font-outfit font-semibold"
                  />
                  <button
                    type="button"
                    onClick={() => handleApplyCoupon()}
                    className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition-colors cursor-pointer"
                  >
                    {language === 'ar' ? 'تطبيق' : 'Apply'}
                  </button>
                </div>
              )}

              {couponError && (
                <p className="text-[11px] text-rose-600 font-semibold">{couponError}</p>
              )}
              {couponSuccess && (
                <p className="text-[11px] text-emerald-700 font-semibold">{couponSuccess}</p>
              )}
            </div>

            {/* Loyalty Points Redemption Box */}
            {pointsCfg.enabled && (
              <div className="pt-3 border-t border-slate-200 space-y-2 text-xs font-cairo">
                {user?.id && pointsSummary && pointsSummary.active_balance >= pointsCfg.min_redeem_points && pointsRedemption.maxRedeemablePoints >= pointsCfg.min_redeem_points && (
                  <label className="flex items-start justify-between gap-3 p-3 rounded-2xl border border-amber-200 bg-amber-50/70 cursor-pointer">
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={usePoints}
                        onChange={(e) => setUsePoints(e.target.checked)}
                        data-testid="checkout-use-points-checkbox"
                        className="mt-1 rounded border-slate-300 text-amber-600"
                      />
                      <div>
                        <strong className="text-slate-900 flex items-center gap-1.5">
                          <Coins className="w-3.5 h-3.5 text-amber-600" />
                          <span>{language === 'ar' ? `استخدم ${pointsRedemption.maxRedeemablePoints} نقطة لخصم فوري` : `Redeem ${pointsRedemption.maxRedeemablePoints} points`}</span>
                        </strong>
                        <span className="text-[11px] text-slate-600 block">
                          {language === 'ar'
                            ? `رصيدك المتاح: ${pointsSummary.active_balance} نقطة (خصم حتى ${pointsCfg.max_redeem_percent_of_order}%)`
                            : `Available: ${pointsSummary.active_balance} pts`}
                        </span>
                      </div>
                    </div>
                    <span className="font-outfit font-black text-emerald-700 shrink-0">
                      -{formatPrice(Math.round(pointsRedemption.maxRedeemablePoints * (pointsCfg.egp_per_point || 1)))}
                    </span>
                  </label>
                )}
                {expectedEarnedPoints > 0 && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50/80 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                    <span className="flex items-center gap-1.5">
                      <Coins className="w-3.5 h-3.5 text-emerald-600" />
                      <span>{language === 'ar' ? 'ستحصل مع هذا الطلب على:' : 'Points earned with this order:'}</span>
                    </span>
                    <span className="font-outfit font-black">+{expectedEarnedPoints} {language === 'ar' ? 'نقطة' : 'pts'}</span>
                  </div>
                )}
              </div>
            )}

            {/* Calculations Breakdown */}
            <div className="space-y-2 pt-3 border-t border-slate-200 text-xs font-cairo">
              <div className="flex justify-between text-slate-600">
                <span>{language === 'ar' ? 'المجموع الفرعي:' : 'Subtotal:'}</span>
                <InfoButton className="font-outfit text-slate-900 font-semibold" details={{ title: language === 'ar' ? 'تفاصيل قيمة المنتجات' : 'Basket subtotal', description: language === 'ar' ? 'مجموع سعر كل قطعة مضروبًا في كميتها، قبل رسوم الشحن.' : 'The sum of each item price multiplied by its quantity, before shipping.', rows: cart.map((item, i) => ({ id: String(i), label: language === 'ar' ? (item.product.name_ar || item.product.name_en) : (item.product.name_en || item.product.name_ar), value: formatPrice(item.product.price * item.quantity), facts: [{ label: language === 'ar' ? 'الكمية' : 'Quantity', value: item.quantity }] })) }}>{formatPrice(cartSubtotal)}</InfoButton>
              </div>

              {couponDiscount > 0 && appliedCoupon && (
                <div className="flex justify-between text-emerald-700 font-bold">
                  <span>{language === 'ar' ? `خصم الكوبون (${appliedCoupon.code}):` : `Coupon Discount (${appliedCoupon.code}):`}</span>
                  <span className="font-outfit">-{formatPrice(couponDiscount)}</span>
                </div>
              )}

              {pointsRedemption.pointsDiscount > 0 && (
                <div className="flex justify-between text-amber-800 font-bold">
                  <span>{language === 'ar' ? `خصم استبدال النقاط (${pointsRedemption.pointsRedeemed} نقطة):` : `Points Redemption (${pointsRedemption.pointsRedeemed} pts):`}</span>
                  <span className="font-outfit">-{formatPrice(pointsRedemption.pointsDiscount)}</span>
                </div>
              )}

              <div className="flex justify-between text-slate-600">
                <span>{language === 'ar' ? `مصاريف الشحن (${currentGov.name_ar}):` : `Shipping (${currentGov.name_en}):`}</span>
                <button type="button" className="font-outfit detail-info-button" onClick={() => openDetails({ title: language === 'ar' ? 'حساب رسوم الشحن' : 'Shipping calculation', description: language === 'ar' ? 'تُحسب الرسوم حسب المحافظة المحددة وقيمة المنتجات في السلة. هذا عرض للتكلفة الحالية ولا يغيّر العنوان أو الطلب.' : 'Fees depend on your selected governorate and basket subtotal. Viewing this does not change your address or order.', facts: [{ label: language === 'ar' ? 'المحافظة' : 'Governorate', value: language === 'ar' ? currentGov.name_ar : currentGov.name_en }, ...(freeShippingEnabled ? [{ label: language === 'ar' ? 'حد الشحن المجاني' : 'Free-delivery threshold', value: formatPrice(freeShippingThreshold) }] : []), { label: language === 'ar' ? 'الشحن الحالي' : 'Current shipping fee', value: formatPrice(shippingFee) }] })}>
                  {isFreeShipping ? (
                    <span className="text-emerald-700 font-bold">{language === 'ar' ? 'شحن مجاني' : 'Free Shipping'}</span>
                  ) : (
                    <span>{formatPrice(shippingFee)}</span>
                  )}
                </button>
              </div>

              <div className="flex justify-between text-base font-black text-slate-900 pt-3 border-t border-slate-200">
                <span>{language === 'ar' ? 'الإجمالي النهائي للطلب:' : 'Order Total:'}</span>
                <InfoButton className="font-outfit text-slate-900 text-lg" details={{ title: language === 'ar' ? 'تفاصيل الإجمالي' : 'Total breakdown', description: language === 'ar' ? 'الإجمالي = قيمة المنتجات + رسوم الشحن الحالية. فتح التفاصيل لا يرسل طلبًا.' : 'Total = basket subtotal + current shipping fee. Opening details does not place an order.', facts: [{ label: language === 'ar' ? 'المنتجات' : 'Products', value: formatPrice(cartSubtotal) }, { label: language === 'ar' ? 'الشحن' : 'Shipping', value: formatPrice(shippingFee) }, { label: language === 'ar' ? 'الإجمالي' : 'Total', value: formatPrice(grandTotal) }] }}>{formatPrice(grandTotal)}</InfoButton>
              </div>

              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 space-y-1">
                <div className="flex justify-between font-black text-amber-900 text-sm">
                  <span>
                    {language === 'ar'
                      ? (isNoPaymentTestSelected
                          ? 'المطلوب دفعه الآن (وضع الاختبار):'
                          : effectivePaymentScope === 'deposit' ? 'المطلوب دفعه الآن (العربون):' : 'المطلوب دفعه الآن (بالكامل):')
                      : (isNoPaymentTestSelected
                          ? 'Due Now (Test Mode):'
                          : effectivePaymentScope === 'deposit' ? 'Due Now (Deposit):' : 'Due Now (Full Amount):')}
                  </span>
                  <span className="font-outfit">{formatPrice(amountDueNow)}</span>
                </div>
                {remainingDueOnDelivery > 0 && (
                  <div className="flex justify-between text-[11px] font-bold text-slate-600">
                    <span>{language === 'ar' ? 'المتبقي عند الاستلام للمندوب:' : 'Remaining due on delivery:'}</span>
                    <span className="font-outfit">{formatPrice(remainingDueOnDelivery)}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Error banner if any */}
            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-500/30 text-rose-700 text-xs flex items-center gap-2 font-cairo">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Confirm & Submit Button */}
            <button
              type="submit"
              disabled={isSubmitting || isOfflineCatalog || !canSubmitPayment}
              data-testid="checkout-submit-button"
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-black text-sm flex items-center justify-center gap-2 shadow-glow-gold transition-all active:scale-95 disabled:opacity-50 cursor-pointer font-cairo"
            >
              {isSubmitting ? (
                <>
                  <div className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin" />
                  <span>
                    {isNoPaymentTestSelected
                      ? (language === 'ar' ? 'جاري تأكيد الطلب...' : 'Confirming order...')
                      : (language === 'ar' ? 'جاري تحويلك لبوابة الدفع...' : 'Redirecting to payment...')}
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle className="w-5 h-5" />
                  <span>
                    {isNoPaymentTestSelected
                      ? (language === 'ar'
                          ? 'تأكيد الطلب بدون دفع (وضع الاختبار)'
                          : 'Confirm Order Without Payment (Test Mode)')
                      : (language === 'ar'
                          ? `تأكيد الطلب الآن (${formatPrice(amountDueNow)})`
                          : `Confirm Order Now (${formatPrice(amountDueNow)})`)}
                  </span>
                </>
              )}
            </button>

            {/* Compact legal notice below button (no checkbox gate) */}
            <p
              data-testid="checkout-policy-notice"
              className="text-[11px] text-slate-500 text-center leading-relaxed font-cairo"
            >
              {language === 'ar' ? (
                <>
                  بتأكيد طلبك، فإنك توافق على{' '}
                  <button type="button" onClick={() => navigate('terms')} className="text-amber-700 font-bold hover:underline">شروط الاستخدام</button>
                  ،{' '}
                  <button type="button" onClick={() => navigate('privacy')} className="text-amber-700 font-bold hover:underline">الخصوصية</button>
                  ،{' '}
                  <button type="button" onClick={() => navigate('refund')} className="text-amber-700 font-bold hover:underline">الاسترجاع والضمان</button>
                  ، و<button type="button" onClick={() => navigate('shipping')} className="text-amber-700 font-bold hover:underline">الشحن</button>.
                </>
              ) : (
                <>
                  By confirming your order, you agree to our{' '}
                  <button type="button" onClick={() => navigate('terms')} className="text-amber-700 font-bold hover:underline">Terms</button>
                  ,{' '}
                  <button type="button" onClick={() => navigate('privacy')} className="text-amber-700 font-bold hover:underline">Privacy</button>
                  ,{' '}
                  <button type="button" onClick={() => navigate('refund')} className="text-amber-700 font-bold hover:underline">Returns</button>
                  , &amp; <button type="button" onClick={() => navigate('shipping')} className="text-amber-700 font-bold hover:underline">Shipping</button>.
                </>
              )}
            </p>

            {/* Guarantees Badges */}
            <div className="pt-2 grid grid-cols-2 gap-2 text-[10px] text-slate-600 text-center font-cairo">
              <div className="p-2 rounded-xl bg-slate-100 border border-slate-200">
                {language === 'ar' ? 'راجع تفاصيل الطلب قبل التأكيد' : 'Review your order before confirming'}
              </div>
              <div className="p-2 rounded-xl bg-slate-100 border border-slate-200">
                {language === 'ar' ? 'ضمان استبدال رسمي' : 'Official Warranty'}
              </div>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
};
