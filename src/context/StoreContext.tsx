import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import {
  Product,
  ProductCondition,
  CartItem,
  Order,
  OrderStatus,
  CategoryKey,
  StoreSettings,
  WhatsAppNotification
} from '../types';
import { initialProducts } from '../data/seedProducts';
import {
  defaultSettings,
  sendWhatsAppMessage,
  recordWhatsAppNotification,
  getWhatsAppLogs,
  buildOrderConfirmationMessage,
  buildPaymentConfirmedMessage,
  buildShippedMessage,
  buildOutForDeliveryMessage,
  buildDeliveredMessage,
  buildReviewRequestMessage
} from '../utils/whatsappService';
import { neonDb, ActiveCartRecord } from '../services/neonDb';
import { useAuth } from './AuthContext';
import { deviceIsOnline, readOfflineCatalog, saveOfflineCatalog } from '../services/offlineCatalog';
import {
  readStorage, writeStorage, removeStorage, writeStoredJson, readStoredArray, readStoredSettings,
  isStoredProduct, isStoredCartItem, isStoredOrder
} from '../utils/browserStorage';
import { normalizeProductImages } from '../utils/imageUrl';
import {
  BulkProductPatch,
  applyBulkPatchToProduct,
  validateBulkProductPatch
} from '../utils/bulkProductUpdate';
import { getOrCaptureVisitorAttribution } from '../utils/visitorAttribution';
import { clearStoreThemePreview, getStoreThemeMeta, normalizeStoreTheme, resolveEffectiveStoreTheme } from '../utils/storeThemes';
import {
  ListingReturnSnapshot,
  buildListingSnapshot,
  clearListingReturnSnapshot,
  extractPageFromUrl,
  isListingTab,
  readListingReturnSnapshot,
  saveListingReturnSnapshot,
} from '../utils/catalogReturn';

function sanitizeProductSocialLinks(input: any): Product['social_links'] {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const out: NonNullable<Product['social_links']> = {};
  for (const key of ['facebook', 'tiktok', 'instagram'] as const) {
    const raw = typeof input[key] === 'string' ? input[key].trim() : '';
    if (!raw) continue;
    const withScheme = /^(https?:)?\/\//i.test(raw) ? (raw.startsWith('//') ? `https:${raw}` : raw) : `https://${raw}`;
    try {
      const u = new URL(withScheme);
      if (u.protocol === 'http:' || u.protocol === 'https:') out[key] = u.toString();
    } catch {}
  }
  return Object.keys(out).length ? out : undefined;
}
import { applyPageSeo, buildProductJsonLd, buildStoreJsonLd } from '../utils/seo';
import { disableMetaPixel, initMetaPixel, trackMetaEvent } from '../utils/metaPixel';
import {
  hasAnalyticsConsent,
  initGa4,
  revokeAnalyticsIfDeclined,
  trackGa4AddToCart,
  trackGa4PageView,
  trackGa4Purchase
} from '../utils/analytics';
import { syncSiteVerificationMeta } from '../utils/seo';
import { startWebVitalsObserver } from '../utils/webVitals';

const getActiveLang = (): 'ar' | 'en' => {
  if (typeof document !== 'undefined' && document.documentElement?.lang === 'en') return 'en';
  return readStorage('joe_store_lang') === 'en' ? 'en' : 'ar';
};

function readClientTelemetry(): Record<string, any> {
  if (typeof window === 'undefined') return {};
  const consented = hasAnalyticsConsent();
  if (!consented) {
    return {
      path: window.location.pathname,
      cookie_consent: 'essential'
    };
  }
  let timezone = '';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {}
  return {
    path: `${window.location.pathname}${window.location.search}`,
    user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    screen_size: typeof window.screen !== 'undefined' ? `${window.screen.width}x${window.screen.height}` : '',
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    browser_lang: typeof navigator !== 'undefined' ? navigator.language : '',
    timezone,
    cookie_consent: 'accepted'
  };
}

export type AppTab =
  | 'home'
  | 'catalog'
  | 'product'
  | 'cart'
  | 'checkout'
  | 'order-success'
  | 'track-order'
  | 'profile'
  | 'points'
  | 'admin'
  | 'terms' | 'privacy' | 'refund' | 'shipping'
  | 'wishlist' | 'deals' | 'recent' | 'brands' | 'finder' | 'help' | 'contact' | 'bundles';
export type DiscoveryTab = 'wishlist' | 'deals' | 'recent' | 'brands' | 'finder' | 'help' | 'contact' | 'bundles';

interface StoreContextType {
  products: Product[];
  isCatalogLoading: boolean;
  isCatalogReadyForReports: boolean;
  isCatalogError?: boolean;
  isOfflineCatalog: boolean;
  catalogSavedAt?: number;
  refreshCatalog: () => void;
  addProduct: (product: Partial<Product>) => Promise<boolean>;
  bulkAddProducts: (newProducts: Partial<Product>[]) => void;
  updateProduct: (id: string, updated: Partial<Product>) => Promise<boolean>;
  bulkUpdateProducts: (
    productIds: string[],
    patch: BulkProductPatch
  ) => Promise<{ success: boolean; updatedCount?: number; error?: string }>;
  deleteProduct: (id: string) => Promise<boolean>;
  duplicateProduct: (id: string) => void;
  toggleProductVisibility: (id: string, isActive: boolean) => Promise<boolean>;

  // Cart
  cart: CartItem[];
  addToCart: (product: Product, quantity?: number, storage?: string, color?: string) => void;
  removeFromCart: (productId: string, storage?: string, color?: string) => void;
  updateCartQuantity: (productId: string, quantity: number, storage?: string, color?: string) => void;
  clearCart: () => void;
  cartCount: number;
  cartSubtotal: number;
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;

  // Wishlist
  wishlist: string[];
  toggleWishlist: (productId: string) => void;
  isInWishlist: (productId: string) => boolean;

  // Orders & Cancellation
  orders: Order[];
  currentOrder: Order | null;
  createOrder: (orderData: Omit<Order, 'id' | 'order_number' | 'created_at' | 'updated_at' | 'whatsapp_notification_sent'>) => Promise<Order>;
  cancelOrder: (orderId: string, reason: string, cancelledBy?: 'customer_whatsapp' | 'admin') => Promise<boolean>;
  updateOrderStatus: (orderId: string, newStatus: OrderStatus, courier?: string, trackingNo?: string, override?: { override: boolean; overrideReason: string }) => Promise<{success:boolean; error?:string; code?:string}>;
  updatePaymentStatus: (orderId: string, status: 'unpaid' | 'deposit_paid' | 'paid' | 'verified') => Promise<void>;
  getOrderById: (orderIdOrNumber: string) => Order | undefined;

  // Analytics & Personalization
  sessionId: string;
  recentlyViewedIds: string[];
  trackActivity: (actionType: 'search' | 'view_product' | 'view_category' | 'add_to_cart' | 'visit' | 'wishlist', targetId?: string, metadata?: Record<string, any>) => void;
  activeCarts: ActiveCartRecord[];
  refreshActiveCarts: () => Promise<void>;

  // Navigation & Search
  currentTab: AppTab;
  navigate: (tab: AppTab, productId?: string, options?: { replace?: boolean; category?: CategoryKey; search?: string; section?: string; brand?: string; sub?: string; device?: string; model?: string }) => void;
  goBackToListing?: () => void;
  listingReturn?: ListingReturnSnapshot | null;
  consumePendingListingRestore?: (tab: AppTab, currentPage?: number) => { url: string; tab: AppTab; productId?: string; scrollY: number; page?: number } | null;
  registerActiveListingPage?: (tab: AppTab, page: number) => void;
  selectedProductId: string | null;
  quickViewProduct: Product | null;
  setQuickViewProduct: (prod: Product | null) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  selectedCategory: CategoryKey;
  setSelectedCategory: (cat: CategoryKey) => void;

  // Settings & WhatsApp
  settings: StoreSettings;
  updateSettings: (newSettings: Partial<StoreSettings>) => Promise<boolean>;
  syncLocalSettings: (patch: Partial<StoreSettings>) => void;
  themeMode: 'light' | 'dark';
  toggleThemeMode: () => void;
  whatsappLogs: WhatsAppNotification[];
  refreshWhatsAppLogs: () => void;
  manualSendWhatsAppNotification: (order: Order, type: WhatsAppNotification['type'], customText?: string) => Promise<{ success: boolean; simulated?: boolean; error?: string }>;
}

const StoreContext = createContext<StoreContextType | undefined>(undefined);

interface ParsedRoute {
  tab: AppTab;
  productId?: string;
  category?: CategoryKey;
  search?: string;
}

export const parseRouteFromLocation = (customUrl?: string): ParsedRoute => {
  if (typeof window === 'undefined') return { tab: 'home' };

  let pathname = window.location.pathname.replace(/\/+$/, '') || '/';
  let searchParams = new URLSearchParams(window.location.search);
  if (customUrl) {
    try {
      const parsed = new URL(customUrl, window.location.origin);
      pathname = parsed.pathname.replace(/\/+$/, '') || '/';
      searchParams = parsed.searchParams;
    } catch {}
  }

  // 1. /product/:id or /p/:id
  const productMatch = pathname.match(/^\/(?:product|p)\/([^/]+)/);
  if (productMatch) {
    return {
      tab: 'product',
      productId: decodeURIComponent(productMatch[1])
    };
  }

  if (['/wishlist', '/deals', '/recent', '/brands', '/finder', '/help', '/contact', '/bundles'].includes(pathname)) {
    return { tab: pathname.slice(1) as AppTab, category: (searchParams.get('category') || 'all') as CategoryKey, search: searchParams.get('q') || '' };
  }

  // Policy routes
  if (pathname === '/terms') return { tab: 'terms' };
  if (pathname === '/privacy-policy' || pathname === '/privacy') return { tab: 'privacy' };
  if (pathname === '/return-policy' || pathname === '/refund') return { tab: 'refund' };
  if (pathname === '/shipping-policy' || pathname === '/shipping') return { tab: 'shipping' };

  // 2. /catalog or /products or /shop
  if (pathname === '/catalog' || pathname === '/products' || pathname === '/shop') {
    const cat = (searchParams.get('category') || 'all') as CategoryKey;
    const q = searchParams.get('q') || searchParams.get('search') || '';
    return {
      tab: 'catalog',
      category: cat,
      search: q
    };
  }

  // 3. /category/:catKey
  const categoryMatch = pathname.match(/^\/category\/([^/]+)/);
  if (categoryMatch) {
    return {
      tab: 'catalog',
      category: decodeURIComponent(categoryMatch[1]) as CategoryKey
    };
  }

  // 4. Standalone tabs
  if (pathname === '/checkout') return { tab: 'checkout' };
  if (pathname === '/order-success') return { tab: 'order-success' };
  if (pathname === '/track-order' || pathname === '/tracking') return { tab: 'track-order' };
  if (pathname === '/profile' || pathname === '/account') return { tab: 'profile' };
  if (pathname === '/points' || pathname === '/rewards') return { tab: 'points' };
  if (pathname === '/admin') return { tab: 'admin' };
  if (pathname === '/cart') return { tab: 'cart' };

  return { tab: 'home' };
};

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user: account, sessionReady, adminSections: accountSections = [], adoptSessionUser } = useAuth();
  const [seoLang, setSeoLang] = useState<'ar' | 'en'>(() => getActiveLang());
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const onLangChange = (ev: Event) => {
      const next = (ev as CustomEvent)?.detail;
      setSeoLang(next === 'en' ? 'en' : getActiveLang());
    };
    window.addEventListener('joe-lang-change', onLangChange);
    return () => window.removeEventListener('joe-lang-change', onLangChange);
  }, []);
  const accountAccessKey = `${account?.id || ''}:${account?.role || ''}:${accountSections.join(',')}`;
  const CURRENT_VERSION = 'v15_ac_202_cases_and_device_filters';
  const productCacheDirty = useRef(false);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [isCatalogLoading, setIsCatalogLoading] = useState(true);
  const [isCatalogError, setIsCatalogError] = useState(false);
  const [isOfflineCatalog, setIsOfflineCatalog] = useState(() => !deviceIsOnline());
  const [catalogSavedAt, setCatalogSavedAt] = useState<number | undefined>();
  const [connectionVersion, setConnectionVersion] = useState(0);
  const locallyEditedIds = useRef(new Set<string>());
  const locallyDeletedIds = useRef(new Set(readStoredArray('joe_store_product_deletions',
    (value): value is string => typeof value === 'string')));

  const [products, setProducts] = useState<Product[]>(() => {
    if (!deviceIsOnline()) return [];
    const savedVersion = readStorage('joe_store_catalog_ver');
    if (savedVersion && savedVersion !== CURRENT_VERSION) {
      removeStorage('joe_store_products');
      writeStorage('joe_store_catalog_ver', CURRENT_VERSION);
      return initialProducts.filter(product => !locallyDeletedIds.current.has(product.id));
    }
    const saved = readStoredArray('joe_store_products', isStoredProduct).filter(product =>
      !product.id.startsWith('prod-pos-') || product.catalog_status !== undefined);
    if (saved.length) {
      const seedById = new Map(initialProducts.map(product => [product.id, product]));
      for (const product of saved) {
        if (JSON.stringify(product) !== JSON.stringify(seedById.get(product.id))) {
          locallyEditedIds.current.add(product.id);
        }
      }
      if (saved.length === initialProducts.length && locallyEditedIds.current.size === 0
        && locallyDeletedIds.current.size === 0) {
        // This is an exact duplicate of the bundled seed, not administrator data.
        removeStorage('joe_store_products');
        return initialProducts;
      }
      if (savedVersion === CURRENT_VERSION && saved.length >= 2200) {
        const savedIds = new Set(saved.map(product => product.id));
        initialProducts.forEach(product => {
          if (!savedIds.has(product.id)) locallyDeletedIds.current.add(product.id);
        });
        return saved;
      }
      const cachedById = new Map(saved.map(product => [product.id, product]));
      const seededIds = new Set(initialProducts.map(product => product.id));
      return [
        ...saved.filter(product => !seededIds.has(product.id)),
        ...initialProducts.filter(product => !locallyDeletedIds.current.has(product.id))
          .map(product => cachedById.get(product.id) || product)
      ];
    }
    return initialProducts.filter(product => !locallyDeletedIds.current.has(product.id));
  });

  useEffect(() => {
    if (productCacheDirty.current) {
      if (writeStoredJson('joe_store_products', products.filter(product => locallyEditedIds.current.has(product.id)))) {
        writeStorage('joe_store_catalog_ver', CURRENT_VERSION);
      }
      writeStoredJson('joe_store_product_deletions', [...locallyDeletedIds.current]);
      productCacheDirty.current = false;
    }
  }, [products]);

  // Session ID for behavioral personalization & active cart signals
  const [sessionId] = useState<string>(() => {
    let sid = readStorage('joe_session_id');
    if (!sid) {
      const rand = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
        : Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
      sid = `sess_${rand}_${Date.now()}`;
      writeStorage('joe_session_id', sid);
    }
    return sid;
  });

  // Cart State
  const [cart, setCart] = useState<CartItem[]>(() => readStoredArray('joe_store_cart', isStoredCartItem));
  const hadCartItemsRef = useRef<boolean>(cart.length > 0);

  useEffect(() => {
    writeStoredJson('joe_store_cart', cart);
    if (!deviceIsOnline()) return;
    if (cart.length === 0 && !hadCartItemsRef.current) return;
    hadCartItemsRef.current = cart.length > 0;
    const subtotal = cart.reduce((sum, item) => sum + (item.product.price * item.quantity), 0);
    const attribution = {
      ...getOrCaptureVisitorAttribution(),
      ...readClientTelemetry()
    };
    neonDb.syncActiveCart({
      sessionId,
      customerId: account?.id,
      customerName: account?.name,
      customerPhone: account?.phone,
      items: cart,
      subtotal,
      attribution
    }).catch(console.warn);
  }, [cart, sessionId, account?.id]);

  // Wishlist State
  const [wishlist, setWishlist] = useState<string[]>(() =>
    readStoredArray('joe_store_wishlist', (value): value is string => typeof value === 'string'));

  useEffect(() => {
    writeStoredJson('joe_store_wishlist', wishlist);
  }, [wishlist]);

  // Orders State
  const [orders, setOrders] = useState<Order[]>([]);

  useEffect(() => {
    removeStorage('joe_store_orders');
  }, [orders]);

  // Active & Abandoned Carts State for Admin CRM
  const [activeCarts, setActiveCarts] = useState<ActiveCartRecord[]>([]);

  const refreshActiveCarts = async () => {
    try {
      const carts = await neonDb.getActiveCarts();
      setActiveCarts(carts);
    } catch (e) {
      console.warn('Could not fetch active carts from Neon:', e);
    }
  };

  useEffect(()=>{
    const connected=()=>setConnectionVersion(value=>value+1);
    const disconnected=()=>{setIsOfflineCatalog(true);setConnectionVersion(value=>value+1)};
    window.addEventListener('online',connected);window.addEventListener('offline',disconnected);
    return()=>{window.removeEventListener('online',connected);window.removeEventListener('offline',disconnected)};
  },[]);
  useEffect(()=>{
    if(!isOfflineCatalog)return;
    const retry=()=>{if(deviceIsOnline())setConnectionVersion(value=>value+1)};
    window.addEventListener('focus',retry);return()=>window.removeEventListener('focus',retry);
  },[isOfflineCatalog]);

  const canViewHiddenProducts = sessionReady !== false &&
    ['products', 'inventory', 'quality', 'stocktake', 'reorder', 'labels', 'suppliers']
      .some(section => accountSections.includes(section));

  // Only the complete public product projection is persisted for offline browsing.
  useEffect(() => {
    let cancelled = false;
    setIsCatalogLoading(true); setCatalogLoaded(false); setIsCatalogError(false);
    const sanitize = (p: Product): Product => ({
      ...p,
      images: normalizeProductImages(p.images)
    });
    const offlineFallback=async()=>{
      const snapshot=await readOfflineCatalog();
      if(!cancelled){
        setProducts(prev => prev.length > 0 ? prev : (snapshot?.products || []));
        setCatalogSavedAt(snapshot?.savedAt);
        setIsCatalogError(true);
        if (!deviceIsOnline()) setIsOfflineCatalog(true);
      }
    };
    // 1. Fetch public catalog immediately in parallel with session check; render Page 1 progressively while remaining pages load
    const catalogRequest = deviceIsOnline()
      ? neonDb.getAllProducts({
          includeHidden: canViewHiddenProducts,
          summary: !canViewHiddenProducts,
          onFirstPage: (firstProducts, total) => {
            if (!cancelled && firstProducts.length > 0) {
              setProducts(firstProducts.map(sanitize));
              setIsOfflineCatalog(false);
              setIsCatalogLoading(false);
              if (firstProducts.length >= total) {
                setCatalogLoaded(true);
              }
            }
          }
        })
      : Promise.reject(new Error('Offline'));
    catalogRequest.then(dbProds => {
      if (!cancelled && dbProds && dbProds.length > 0) {
        setProducts(dbProds.map(sanitize));
        setCatalogLoaded(true);
        setIsOfflineCatalog(false);
      }
    }).catch(offlineFallback).finally(() => { if (!cancelled) setIsCatalogLoading(false); });

    return () => { cancelled = true; };
  }, [canViewHiddenProducts, connectionVersion]);

  useEffect(() => {
    if (sessionReady === false) return;
    let cancelled = false;
    setOrders([]); setActiveCarts([]);
    // 2. Fetch live orders from Neon only for signed-in users
    if(deviceIsOnline() && account) neonDb.getOrders().then(dbOrders => {
      if (!cancelled && dbOrders) {
        setOrders(dbOrders);
      }
    }).catch(console.warn);

    // 3. Load active carts for CRM
    if (deviceIsOnline() && accountSections.includes('crm')) refreshActiveCarts();
    return () => { cancelled = true; };
  }, [sessionReady, accountAccessKey, connectionVersion]);

  // Old carts contain product snapshots. Reconcile only after the complete live
  // catalog arrives so a temporary seed/fetch failure cannot erase valid items.
  useEffect(() => {
    if (!catalogLoaded) return;
    const currentById = new Map(products.map(product => [product.id, product]));
    setCart(previous => {
      const next = previous.flatMap(item => {
        const current = currentById.get(item.product.id);
        if (!current || current.is_active === false || !current.in_stock || current.price <= 0 || current.stock <= 0) return [];
        return [{ ...item, product: current, quantity: Math.min(item.quantity, current.stock) }];
      });
      return JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
    });
  }, [products, catalogLoaded]);

  const [themeMode, setThemeMode] = useState<'light' | 'dark'>(() => {
    try {
      const saved = typeof window !== 'undefined' ? window.localStorage.getItem('joe_theme_mode') : null;
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  // Settings State
  const [settings, setSettings] = useState<StoreSettings>(() => {
    const merged = readStoredSettings(defaultSettings);
    if (!merged.tiktok_url || (merged.tiktok_url.includes('@joestore') && !merged.tiktok_url.includes('2026'))) {
      merged.tiktok_url = 'https://www.tiktok.com/@joestore2026';
      writeStoredJson('joe_store_settings', merged);
    }
    return { ...merged, theme_mode: themeMode };
  });
  const settingsRef = useRef<StoreSettings>(settings);
  settingsRef.current = settings;

  // Synchronize settings with database across all devices (mobile, laptop, and customers)
  const applyRemoteSettings = (remoteSettings: any) => {
    if (!remoteSettings || typeof remoteSettings !== 'object') return;
    setSettings(prev => {
      const merged = {
        ...defaultSettings,
        ...prev,
        ...remoteSettings,
        store_email:
          typeof remoteSettings.store_email === 'string' && remoteSettings.store_email.trim()
            ? remoteSettings.store_email.trim()
            : prev.store_email || defaultSettings.store_email,
        active_theme: normalizeStoreTheme(remoteSettings.active_theme ?? prev.active_theme),
        theme_mode: themeMode,
      };
      settingsRef.current = merged;
      writeStoredJson('joe_store_settings', merged);
      return merged;
    });
  };

  useEffect(() => {
    let active = true;
    let bypassCache = false;
    try {
      if (typeof window !== 'undefined') {
        const p = window.location.pathname || '';
        const dirtyAt = Number(window.localStorage?.getItem('joe_store_settings_dirty_at') || 0);
        const recentlySaved = Number.isFinite(dirtyAt) && dirtyAt > 0 && Date.now() - dirtyAt < 30 * 60 * 1000;
        bypassCache = p.startsWith('/admin') || p.startsWith('/checkout') || recentlySaved;
      }
    } catch {}
    neonDb.getStoreSettings(bypassCache ? { bypassCache: true } : undefined).then(remoteSettings => {
      if (!active || !remoteSettings || typeof remoteSettings !== 'object') return;
      applyRemoteSettings(remoteSettings);
    }).catch(err => {
      console.warn('⚠️ Could not fetch remote store settings:', err);
    });
    return () => { active = false; };
  }, []);

  const syncLocalSettings = (patch: Partial<StoreSettings>) => {
    const current = settingsRef.current || settings;
    const nextUpdated: StoreSettings = { ...current, ...patch };
    settingsRef.current = nextUpdated;
    setSettings(nextUpdated);
    writeStoredJson('joe_store_settings', nextUpdated);
  };

  const updateSettings = async (newSettings: Partial<StoreSettings>): Promise<boolean> => {
    // Compute merged settings synchronously from settingsRef because React 18+ batches
    // setSettings(prev => ...) callbacks and defers running them until render.
    if (newSettings.active_theme !== undefined) {
      clearStoreThemePreview();
    }
    const current = settingsRef.current || settings;
    const nextMode = newSettings.theme_mode === 'dark' || newSettings.theme_mode === 'light'
      ? newSettings.theme_mode
      : current.theme_mode || themeMode;
    const nextUpdated: StoreSettings = {
      ...current,
      ...newSettings,
      active_theme: normalizeStoreTheme(newSettings.active_theme ?? current.active_theme),
      theme_mode: nextMode,
    };
    settingsRef.current = nextUpdated;
    setSettings(nextUpdated);
    writeStoredJson('joe_store_settings', nextUpdated);
    try {
      const res = await neonDb.updateStoreSettings(nextUpdated);
      if (res?.success === false) {
        console.warn('⚠️ Server rejected settings update:', res.error);
        return false;
      }
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem('joe_store_settings_dirty_at', String(Date.now()));
        }
      } catch {}
      return true;
    } catch (err) {
      console.warn('⚠️ Could not sync settings to database:', err);
      return false;
    }
  };

  const toggleThemeMode = () => {
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      root.classList.add('joe-theme-switching');
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          root.classList.remove('joe-theme-switching');
        });
      });
    }
    setThemeMode(prev => {
      const next: 'light' | 'dark' = prev === 'dark' ? 'light' : 'dark';
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('dark', next === 'dark');
        document.documentElement.style.colorScheme = next;
      }
      try {
        window.localStorage.setItem('joe_theme_mode', next);
      } catch {
        // Ignore storage restrictions
      }
      const nextSettings: StoreSettings = { ...(settingsRef.current || settings), theme_mode: next };
      settingsRef.current = nextSettings;
      setSettings(nextSettings);
      return next;
    });
  };

  // Theme synchronization effect moved below currentTab initialization.

  // WhatsApp Logs
  const [whatsappLogs, setWhatsappLogs] = useState<WhatsAppNotification[]>(getWhatsAppLogs);
  const refreshWhatsAppLogs = () => {
    setWhatsappLogs(getWhatsAppLogs());
  };

  // Navigation State with URL Deep Linking
  const initialRoute = parseRouteFromLocation();
  const [currentTab, setCurrentTab] = useState<AppTab>(initialRoute.tab);

  useEffect(() => {
    if (currentTab !== 'checkout' && currentTab !== 'admin') return;
    let active = true;
    neonDb.getStoreSettings({ bypassCache: true }).then(remoteSettings => {
      if (active && remoteSettings && typeof remoteSettings === 'object') {
        applyRemoteSettings(remoteSettings);
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [currentTab]);
  const currentTabRef = useRef<AppTab>(initialRoute.tab);
  currentTabRef.current = currentTab;
  const listingSnapshotRef = useRef<ListingReturnSnapshot | null>(readListingReturnSnapshot());
  const pendingRestoreRef = useRef<{ url: string; tab: AppTab; productId?: string; scrollY: number; page?: number } | null>(null);
  const activeListingPageRef = useRef<{ tab: AppTab; page: number } | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.history && 'scrollRestoration' in window.history) {
      try {
        window.history.scrollRestoration = 'manual';
      } catch {}
    }
  }, []);

  useEffect(() => {
    const resolvedTheme = resolveEffectiveStoreTheme(settings.active_theme);
    const meta = getStoreThemeMeta(resolvedTheme);
    const isStorefront = currentTab !== 'admin';
    document.documentElement.setAttribute('data-theme', resolvedTheme);
    document.documentElement.setAttribute('data-storefront-active', isStorefront ? 'true' : 'false');
    document.documentElement.classList.toggle('dark', themeMode === 'dark');
    document.documentElement.style.colorScheme = themeMode === 'dark' ? 'dark' : 'light';
    const metaThemeEl = document.querySelector('meta[name="theme-color"]');
    if (metaThemeEl) {
      metaThemeEl.setAttribute(
        'content',
        isStorefront
          ? (themeMode === 'dark' ? meta.metaThemeColorDark : meta.metaThemeColorLight)
          : '#f8fafc'
      );
    }
  }, [settings.active_theme, themeMode, currentTab]);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(initialRoute.productId || null);
  const [quickViewProduct, setQuickViewProduct] = useState<Product | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(initialRoute.tab === 'cart');
  const loadedCartTokenRef = useRef<string>('');
  useEffect(() => {
    if (typeof window === 'undefined' || !deviceIsOnline()) return;
    const params = new URLSearchParams(window.location.search);
    const token = (params.get('c') || '').trim();
    if (!token || !/^[A-Za-z0-9_-]{8,64}$/.test(token) || loadedCartTokenRef.current === token) return;
    loadedCartTokenRef.current = token;
    fetch(`/api/whatsapp-ai?action=resolve-cart&token=${encodeURIComponent(token)}`)
      .then(r => r.json().then(d => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (!ok || !d?.ok || !Array.isArray(d.items) || !d.items.length) return;
        setCart(
          d.items.map((item: any) => ({
            product: item.product,
            quantity: Number(item.quantity) || 1,
            selected_color: item.selected_color || undefined,
            selected_storage: item.selected_storage || undefined,
          }))
        );
        setIsCartOpen(true);
        try {
          if (d.coupon_code) writeStorage('joe_ai_cart_coupon', String(d.coupon_code));
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete('c');
          window.history.replaceState({}, '', `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
        } catch {}
      })
      .catch(() => {});
  }, []);
  const [searchQuery, setSearchQuery] = useState(initialRoute.search || '');
  const [selectedCategory, setSelectedCategory] = useState<CategoryKey>(initialRoute.category || 'all');
  const [currentOrder, setCurrentOrder] = useState<Order | null>(null);
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>(() =>
    readStoredArray('joe_recent_products', (v): v is string => typeof v === 'string')
  );
  const lastPixelRouteRef = useRef<string>('');
  const lastVisitTrackedRef = useRef<string>('');

  // Schedule a single browser reminder ONLY for anonymous visitors whose phone we do NOT have
  useEffect(() => {
    const hasPhone = Boolean(account?.phone && account.phone.replace(/\D/g, '').length >= 10);
    if (hasPhone || !cart.length || typeof window === 'undefined' || !('Notification' in window)) return;
    let cancelled = false;
    let cleanup = () => {};
    void import('../utils/abandonedCartNotifier')
      .then(({ scheduleAnonymousCartBrowserReminder }) => {
        if (cancelled) return;
        cleanup = scheduleAnonymousCartBrowserReminder({
          items: cart,
          hasCustomerPhone: hasPhone,
          language: seoLang,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [cart, account?.phone, seoLang]);

  const [consentVersion, setConsentVersion] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onConsentChange = () => setConsentVersion(v => v + 1);
    const onStorageChange = (event: StorageEvent) => {
      if (event.key === null || event.key === 'joe_cookie_consent_v1') {
        setConsentVersion(v => v + 1);
      }
    };
    window.addEventListener('joe-cookie-consent-changed', onConsentChange);
    window.addEventListener('storage', onStorageChange);
    return () => {
      window.removeEventListener('joe-cookie-consent-changed', onConsentChange);
      window.removeEventListener('storage', onStorageChange);
    };
  }, []);

  // Track attribution & visitor session on load and navigation automatically in the background (storefront only)
  useEffect(() => {
    if (!deviceIsOnline() || !hasAnalyticsConsent()) return;
    if (currentTab === 'admin' || account?.role === 'admin') return;
    const attr = getOrCaptureVisitorAttribution();
    const visitKey = `${sessionId}:${account?.id || 'guest'}:${currentTab}:${selectedProductId || ''}`;
    if (lastVisitTrackedRef.current === visitKey) return;
    lastVisitTrackedRef.current = visitKey;
    neonDb.trackActivity({
      sessionId,
      customerId: account?.id,
      actionType: 'visit',
      metadata: {
        ...attr,
        ...readClientTelemetry()
      }
    }).catch(() => {});
  }, [sessionId, account?.id, account?.role, currentTab, selectedProductId, consentVersion]);

  // Merge recently viewed products from server DB once per session
  useEffect(() => {
    if (!deviceIsOnline()) return;
    if (!account?.id && typeof window !== 'undefined') {
      try {
        if (window.sessionStorage?.getItem('joe_recent_synced') === sessionId) return;
        window.sessionStorage?.setItem('joe_recent_synced', sessionId);
      } catch {}
    }
    let cancelled = false;
    neonDb.getRecentlyViewedProductIds(sessionId, account?.id, 12).then(remoteIds => {
      if (cancelled || !Array.isArray(remoteIds) || !remoteIds.length) return;
      setRecentlyViewedIds(prev => {
        const merged = Array.from(new Set([...prev, ...remoteIds])).slice(0, 24);
        writeStoredJson('joe_recent_products', merged);
        return merged;
      });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [sessionId, account?.id]);

  // Record product view locally + remotely
  useEffect(() => {
    if (currentTab !== 'product' || !selectedProductId || isCatalogLoading || !products.some(p => p.id === selectedProductId && p.is_active !== false)) return;
    setRecentlyViewedIds(prev => {
      const next = [selectedProductId, ...prev.filter(id => id !== selectedProductId)].slice(0, 24);
      writeStoredJson('joe_recent_products', next);
      return next;
    });
  }, [currentTab, selectedProductId, isCatalogLoading, products]);

  // Initialize Core Web Vitals observer once per storefront session after consent
  useEffect(() => {
    if (currentTab === 'admin' || !hasAnalyticsConsent()) return;
    return startWebVitalsObserver();
  }, [consentVersion, currentTab === 'admin']);

  // Initialize Meta Pixel & GA4 (strictly after analytics consent, excluding search keystrokes and admin)
  useEffect(() => {
    syncSiteVerificationMeta(settings.gsc_verification_token, settings.meta_domain_verification_token);

    if (currentTab === 'admin') return;
    if (hasAnalyticsConsent()) {
      const pixelActive = settings.meta_pixel_enabled !== false && initMetaPixel(settings.meta_pixel_id);
      if (!pixelActive) {
        disableMetaPixel();
      }
      initGa4(settings.ga4_measurement_id);
      const routeKey = `${currentTab}:${selectedProductId || ''}:${selectedCategory || ''}`;
      if (lastPixelRouteRef.current !== routeKey) {
        lastPixelRouteRef.current = routeKey;
        if (pixelActive) trackMetaEvent('PageView');
        if (typeof window !== 'undefined') {
          trackGa4PageView(`${window.location.pathname}${window.location.search}`);
        }
      }
    } else {
      disableMetaPixel();
      revokeAnalyticsIfDeclined(settings.ga4_measurement_id);
    }
  }, [
    settings.meta_pixel_id,
    settings.meta_pixel_enabled,
    settings.ga4_measurement_id,
    settings.gsc_verification_token,
    settings.meta_domain_verification_token,
    consentVersion,
    currentTab,
    selectedProductId,
    selectedCategory
  ]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const origin = window.location.origin;
    const isAr = seoLang === 'ar';
    const storeName = isAr
      ? (settings.store_name_ar || 'JOE Store | جو ستور')
      : (settings.store_name_en || 'JOE Store');

    if (currentTab === 'product' && selectedProductId) {
      const prod = products.find(p => p.id === selectedProductId);
      if (prod) {
        const displayName = isAr ? (prod.name_ar || prod.name_en) : (prod.name_en || prod.name_ar);
        const displayDesc = isAr
          ? (prod.description_ar || `اشترِ ${displayName} بأفضل سعر في مصر مع ضمان معتمد من JOE Store وتوصيل سريع لكافة المحافظات.`)
          : (prod.description_en || `Shop ${displayName} at the best price in Egypt with verified warranty from JOE Store and fast nationwide delivery.`);
        applyPageSeo({
          title: `${displayName} | ${storeName}`,
          description: displayDesc,
          path: `/product/${encodeURIComponent(prod.id)}`,
          image: prod.images?.[0],
          type: 'product',
          jsonLd: buildProductJsonLd(origin, prod, settings, seoLang)
        });
        return;
      }
    }

    const tabTitles: Partial<Record<AppTab, [string, string]>> = isAr
      ? {
          home: [storeName, 'متجر JOE Store بالمنصورة للإلكترونيات والأجهزة الذكية وهواتف iPhone والإكسسوارات الأصلية بضمان معتمد وتوصيل لكل محافظات مصر.'],
          catalog: [`الكتالوج الشامل | ${storeName}`, 'تصفح أحدث الهواتف الذكية والسماعات والشواحن والساعات الذكية والجرابات الأصلية في JOE Store.'],
          deals: [`العروض والخصومات | ${storeName}`, 'أقوى عروض وتخفيضات JOE Store على الهواتف والإكسسوارات الأصلية.'],
          finder: [`دليل اختيار الجراب والاسكرينة | ${storeName}`, 'اعثر على الجراب وواقي الشاشة المناسب لهاتفك في ثوانٍ في JOE Store.'],
          'track-order': [`تتبع طلبك | ${storeName}`, 'تابع حالة شحنتك وطلبك لحظة بلحظة من JOE Store.'],
          points: [`النقاط والمكافآت | ${storeName}`, 'اجمع نقاط مع كل طلب وتقييم وحوّلها لخصومات فورية في متجر JOE Store.'],
          checkout: [`إتمام الطلب | ${storeName}`, 'أكمل طلبك مع تحديد موقعك بدقة والدفع عند الاستلام أو أونلاين بأمان.'],
          terms: [`الشروط والأحكام | ${storeName}`, 'الشروط والأحكام المنظمة للتسوق والاستخدام في متجر JOE Store.'],
          privacy: [`سياسة الخصوصية | ${storeName}`, 'كيف نحمي بياناتك وموقع التوصيل وسرية معاملاتك في JOE Store.'],
          refund: [`سياسة الاسترجاع والاستبدال | ${storeName}`, 'شروط الاستبدال والاسترجاع والضمان لمنتجات JOE Store.'],
          shipping: [`سياسة الشحن والتوصيل | ${storeName}`, 'مواعيد ورسوم التوصيل لجميع محافظات مصر من المنصورة.']
        }
      : {
          home: [storeName, 'JOE Store in El Mansoura for electronics, iPhones, and genuine smart accessories with verified warranty and nationwide shipping across Egypt.'],
          catalog: [`Full Catalog | ${storeName}`, 'Browse genuine smartphones, earbuds, chargers, smartwatches, and phone cases at JOE Store.'],
          deals: [`Deals & Offers | ${storeName}`, 'Latest discounts and special offers from JOE Store on phones and genuine accessories.'],
          finder: [`Case & Screen Guide | ${storeName}`, 'Find the exact compatible case and screen protector for your phone at JOE Store.'],
          'track-order': [`Track Order | ${storeName}`, 'Track your order and shipment status live at JOE Store.'],
          points: [`Points & Rewards | ${storeName}`, 'Earn loyalty points on orders and reviews and redeem them for instant discounts at JOE Store.'],
          checkout: [`Checkout | ${storeName}`, 'Complete your order with accurate GPS delivery location and cash or online payment.'],
          terms: [`Terms & Conditions | ${storeName}`, 'Terms and conditions governing shopping and usage at JOE Store.'],
          privacy: [`Privacy Policy | ${storeName}`, 'How we protect your personal data, delivery location, and transactions at JOE Store.'],
          refund: [`Warranty & Return Policy | ${storeName}`, 'Warranty coverage, replacement, and return conditions at JOE Store.'],
          shipping: [`Shipping Policy | ${storeName}`, 'Delivery timeframes and shipping rates across all Egyptian governorates from El Mansoura.']
        };
    const [title, description] = tabTitles[currentTab] || [storeName, tabTitles.home![1]];
    applyPageSeo({
      title,
      description,
      path: `${window.location.pathname}${window.location.search}`,
      jsonLd: currentTab === 'home' ? buildStoreJsonLd(origin, settings, seoLang) : undefined
    });
  }, [currentTab, selectedProductId, selectedCategory, searchQuery, products, settings, seoLang]);

  // Sync state when user clicks Browser Back/Forward buttons
  useEffect(() => {
    const handlePopState = (event?: PopStateEvent) => {
      const route = parseRouteFromLocation();
      const currentFullUrl = `${window.location.pathname}${window.location.search}`;
      const state = ((event && event.state) || window.history?.state || {}) as Record<string, any>;
      const saved = listingSnapshotRef.current || readListingReturnSnapshot();

      let restoreY: number | null = typeof state.scrollY === 'number' ? state.scrollY : null;
      let restoreProductId: string | undefined = typeof state.productId === 'string' ? state.productId : undefined;
      let restorePage: number | undefined = typeof state.page === 'number' ? state.page : undefined;

      if (saved && saved.url === currentFullUrl) {
        if (restoreY === null) restoreY = saved.scrollY;
        if (!restoreProductId) restoreProductId = saved.productId;
        if (restorePage === undefined) restorePage = saved.page;
      }

      if (isListingTab(route.tab) && (restoreY !== null || restoreProductId)) {
        pendingRestoreRef.current = {
          url: currentFullUrl,
          tab: route.tab,
          scrollY: restoreY ?? 0,
          productId: restoreProductId,
          page: restorePage ?? extractPageFromUrl(currentFullUrl),
        };
      } else {
        pendingRestoreRef.current = null;
      }

      setCurrentTab(route.tab);
      if (route.productId) {
        setSelectedProductId(route.productId);
      }
      if (route.category) {
        setSelectedCategory(route.category);
      }
      if (route.search !== undefined) {
        setSearchQuery(route.search);
      }
      if (window.location.pathname === '/cart') {
        setIsCartOpen(true);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = (tab: AppTab, productId?: string, options?: { replace?: boolean; category?: CategoryKey; search?: string; section?: string; brand?: string; sub?: string; device?: string; model?: string }) => {
    const previousTab = currentTabRef.current;
    let pushedFromListing = false;
    let capturedReturnUrl = '';
    let capturedReturnPage = 1;

    if (
      typeof window !== 'undefined' &&
      tab === 'product' &&
      productId &&
      isListingTab(previousTab)
    ) {
      capturedReturnUrl = `${window.location.pathname}${window.location.search}`;
      const activePage =
        activeListingPageRef.current?.tab === previousTab
          ? activeListingPageRef.current.page
          : extractPageFromUrl(capturedReturnUrl);
      capturedReturnPage = Math.max(1, activePage);
      const currentScrollY = Math.round(window.scrollY || window.pageYOffset || 0);
      const snapshot = buildListingSnapshot({
        url: capturedReturnUrl,
        tab: previousTab,
        productId,
        scrollY: currentScrollY,
        page: capturedReturnPage,
      });
      if (snapshot) {
        listingSnapshotRef.current = snapshot;
        saveListingReturnSnapshot(snapshot);
        pushedFromListing = true;
        try {
          window.history.replaceState(
            {
              ...(window.history.state || {}),
              tab: previousTab,
              productId,
              scrollY: snapshot.scrollY,
              page: snapshot.page,
              catalogUrl: snapshot.url,
            },
            '',
            capturedReturnUrl
          );
        } catch {}
      }
    } else if (tab !== 'product') {
      pendingRestoreRef.current = null;
      if (isListingTab(tab)) {
        listingSnapshotRef.current = null;
        clearListingReturnSnapshot();
      }
    }

    setCurrentTab(tab);
    let targetProductId = selectedProductId;
    if (productId) {
      setSelectedProductId(productId);
      targetProductId = productId;
    }
    if (options?.category) {
      setSelectedCategory(options.category);
    }
    if (options?.search !== undefined) {
      setSearchQuery(options.search);
    }

    let targetPath = '/';
    if (tab === 'product' && (productId || targetProductId)) {
      targetPath = `/product/${encodeURIComponent(productId || targetProductId || '')}`;
    } else if (tab === 'catalog' || tab === 'wishlist' || tab === 'deals' || tab === 'recent') {
      const cat = options?.category || selectedCategory;
      const q = options?.search !== undefined ? options.search : searchQuery;
      const params = new URLSearchParams();
      if (cat && cat !== 'all') params.set('category', cat);
      if (q) params.set('q', q);
      if (options?.brand) params.set('brand', options.brand);
      if (options?.sub) params.set('sub', options.sub);
      if (options?.device) params.set('device', options.device);
      if (options?.model) params.set('model', options.model);
      const queryStr = params.toString();
      targetPath = queryStr ? `/${tab}?${queryStr}` : `/${tab}`;
    } else if (tab === 'checkout') {
      targetPath = '/checkout';
      setIsCartOpen(false);
    } else if (tab === 'order-success') {
      targetPath = '/order-success';
    } else if (tab === 'track-order') {
      targetPath = '/track-order';
    } else if (tab === 'profile') {
      targetPath = options?.section ? `/profile?tab=${encodeURIComponent(options.section)}` : '/profile';
    } else if (tab === 'points') {
      targetPath = '/points';
    } else if (tab === 'admin') {
      targetPath = '/admin';
    } else if (tab === 'terms') {
      targetPath = '/terms';
    } else if (tab === 'privacy') {
      targetPath = '/privacy-policy';
    } else if (tab === 'refund') {
      targetPath = '/return-policy';
    } else if (tab === 'shipping') {
      targetPath = '/shipping-policy';
    } else if (['brands', 'finder', 'help', 'contact', 'bundles'].includes(tab)) {
      targetPath = `/${tab}`;
    } else if (tab === 'cart') {
      targetPath = '/catalog';
      setIsCartOpen(true);
    } else {
      targetPath = '/';
    }

    if (typeof window !== 'undefined') {
      const currentFullUrl = window.location.pathname + window.location.search;
      if (currentFullUrl !== targetPath) {
        const nextState = pushedFromListing
          ? {
              tab,
              productId: targetProductId,
              fromListing: true,
              returnUrl: capturedReturnUrl,
              returnPage: capturedReturnPage,
            }
          : { tab, productId: targetProductId };
        if (options?.replace) {
          window.history?.replaceState?.(nextState, '', targetPath);
        } else {
          window.history?.pushState?.(nextState, '', targetPath);
        }
      }
      if (typeof window.dispatchEvent === 'function') window.dispatchEvent(new Event('joe:navigate'));
      if (typeof window.scrollTo === 'function') window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const goBackToListing = () => {
    if (typeof window === 'undefined') {
      navigate('catalog');
      return;
    }
    const currentState = (window.history?.state || {}) as Record<string, any>;
    const snapshot = listingSnapshotRef.current || readListingReturnSnapshot();

    if (currentState.fromListing && typeof window.history?.back === 'function') {
      window.history.back();
      return;
    }

    if (snapshot) {
      const route = parseRouteFromLocation(snapshot.url);
      pendingRestoreRef.current = {
        url: snapshot.url,
        tab: route.tab,
        scrollY: snapshot.scrollY,
        productId: snapshot.productId,
        page: snapshot.page,
      };
      setCurrentTab(route.tab);
      if (route.category) {
        setSelectedCategory(route.category);
      }
      if (route.search !== undefined) {
        setSearchQuery(route.search);
      }
      try {
        window.history.pushState(
          {
            tab: route.tab,
            scrollY: snapshot.scrollY,
            productId: snapshot.productId,
            page: snapshot.page,
            catalogUrl: snapshot.url,
          },
          '',
          snapshot.url
        );
      } catch {}
      if (typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new Event('joe:navigate'));
      }
      return;
    }

    navigate('catalog');
  };

  const consumePendingListingRestore = (tab: AppTab, currentPage?: number) => {
    const pending = pendingRestoreRef.current;
    if (!pending || pending.tab !== tab) return null;
    if (
      typeof currentPage === 'number' &&
      typeof pending.page === 'number' &&
      pending.page > 1 &&
      currentPage !== pending.page
    ) {
      return null;
    }
    pendingRestoreRef.current = null;
    return pending;
  };

  const registerActiveListingPage = (tab: AppTab, page: number) => {
    activeListingPageRef.current = {
      tab,
      page: Math.max(1, Math.floor(page) || 1),
    };
  };

  // Product Operations
  const persistSyncedProductEdit = (id: string) => {
    locallyEditedIds.current.delete(id);
    if (locallyEditedIds.current.size === 0) {
      removeStorage('joe_store_products');
    } else {
      writeStoredJson('joe_store_products', products.filter(p => locallyEditedIds.current.has(p.id)));
    }
  };

  const addProduct = async (newProd: Partial<Product>): Promise<boolean> => {
    if (!accountSections.includes('products')) return false;
    const isActive = newProd.is_active !== false;
    const stockQty = Math.max(0, Number(newProd.stock ?? 0) || 0);
    const priceVal = Number(newProd.price ?? 0) || 0;
    const cleanedImages = normalizeProductImages(newProd.images);
    const cleanedColors = Array.isArray(newProd.available_colors) ? newProd.available_colors : [];
    const socialLinks = sanitizeProductSocialLinks(newProd.social_links);
    const fullProd: Product = {
      id: newProd.id || `prod-${Date.now()}`,
      sku: newProd.sku || `JOE-${Math.floor(1000 + Math.random() * 9000)}`,
      name_ar: (newProd.name_ar || '').trim() || 'منتج جديد',
      name_en: (newProd.name_en || '').trim(),
      brand: (newProd.brand || '').trim(),
      category: (newProd.category || 'accessories') as CategoryKey,
      condition: (newProd.condition ?? '') as ProductCondition,
      battery_health: newProd.battery_health ?? null,
      storage: newProd.storage || '',
      color_ar: newProd.color_ar ?? cleanedColors[0]?.name_ar ?? '',
      color_en: newProd.color_en ?? cleanedColors[0]?.name_en ?? '',
      color_hex: newProd.color_hex ?? cleanedColors[0]?.hex ?? '',
      available_colors: cleanedColors,
      price: priceVal,
      original_price: newProd.original_price,
      discount_percentage: newProd.discount_percentage,
      stock: stockQty,
      recorded_stock: stockQty,
      recorded_images: cleanedImages,
      in_stock: isActive && stockQty > 0 && priceVal > 0,
      is_active: isActive,
      images: cleanedImages,
      description_ar: newProd.description_ar ?? '',
      description_en: newProd.description_en ?? '',
      specs: newProd.specs || {},
      ...(newProd.quick_specs ? { quick_specs: newProd.quick_specs } : {}),
      ...(Array.isArray(newProd.about_item) && newProd.about_item.length > 0 ? { about_item: newProd.about_item } : {}),
      ...(newProd.catalog_status !== undefined ? { catalog_status: newProd.catalog_status } : {}),
      ...(newProd.image_is_illustrative !== undefined ? { image_is_illustrative: newProd.image_is_illustrative } : {}),
      ...(socialLinks ? { social_links: socialLinks } : {}),
      warranty_months: Math.max(0, Number(newProd.warranty_months ?? 0) || 0),
      rating: newProd.rating ?? 0,
      reviews_count: newProd.reviews_count ?? 0,
      is_featured: !!newProd.is_featured,
      is_flash_sale: !!newProd.is_flash_sale,
      is_best_seller: !!newProd.is_best_seller,
      created_at: new Date().toISOString().split('T')[0]
    };

    productCacheDirty.current = true;
    locallyEditedIds.current.add(fullProd.id);
    locallyDeletedIds.current.delete(fullProd.id);
    setProducts(prev => [fullProd, ...prev]);
    try {
      const res = await neonDb.bulkInsertProducts([fullProd]);
      if (res && res.inserted > 0 && res.errors === 0) {
        persistSyncedProductEdit(fullProd.id);
        return true;
      }
      return false;
    } catch (err) {
      console.warn(err);
      return false;
    }
  };

  const bulkAddProducts = (newProducts: Partial<Product>[]) => {
    if (!accountSections.includes('products')) return;
    const fullProducts: Product[] = newProducts.map((p, idx) => {
      const cleanedImages = normalizeProductImages(p.images);
      const cleanedColors = Array.isArray(p.available_colors) ? p.available_colors : [];
      const stockQty = Math.max(0, Number(p.stock ?? 0) || 0);
      const priceVal = Number(p.price ?? 0) || 0;
      const isActive = p.is_active !== false;
      return {
        id: p.id || `prod-bulk-${Date.now()}-${idx}`,
        sku: p.sku || `JOE-BULK-${Math.floor(1000 + Math.random() * 9000)}`,
        name_ar: p.name_ar || 'منتج غير مسمى',
        name_en: p.name_en || '',
        brand: (p.brand || '').trim(),
        category: (p.category || 'accessories') as CategoryKey,
        condition: (p.condition ?? '') as ProductCondition,
        battery_health: p.battery_health ?? null,
        storage: p.storage || '',
        color_ar: p.color_ar ?? cleanedColors[0]?.name_ar ?? '',
        color_en: p.color_en ?? cleanedColors[0]?.name_en ?? '',
        color_hex: p.color_hex ?? cleanedColors[0]?.hex ?? '',
        available_colors: cleanedColors,
        price: priceVal,
        original_price: p.original_price,
        discount_percentage: p.discount_percentage,
        stock: stockQty,
        recorded_stock: stockQty,
        recorded_images: cleanedImages,
        in_stock: isActive && stockQty > 0 && priceVal > 0,
        is_active: isActive,
        images: cleanedImages,
        description_ar: p.description_ar || '',
        description_en: p.description_en || '',
        specs: p.specs || {},
        ...(p.catalog_status !== undefined ? { catalog_status: p.catalog_status } : {}),
        warranty_months: Math.max(0, Number(p.warranty_months ?? 0) || 0),
        rating: p.rating ?? 0,
        reviews_count: p.reviews_count ?? 0,
        created_at: new Date().toISOString().split('T')[0]
      };
    });

    productCacheDirty.current = true;
    fullProducts.forEach(product => {
      locallyEditedIds.current.add(product.id);
      locallyDeletedIds.current.delete(product.id);
    });
    setProducts(prev => [...fullProducts, ...prev]);
    neonDb.bulkInsertProducts(fullProducts).then(res => {
      if (res && res.errors === 0) {
        fullProducts.forEach(product => locallyEditedIds.current.delete(product.id));
        if (locallyEditedIds.current.size === 0) removeStorage('joe_store_products');
      }
    }).catch(console.warn);
  };

  const updateProduct = async (id: string, updated: Partial<Product>): Promise<boolean> => {
    if (!accountSections.includes('products')) return false;
    const sanitizedImages = Array.isArray(updated.images) ? normalizeProductImages(updated.images) : undefined;
    const changes = { ...updated,
      ...(sanitizedImages ? { images: sanitizedImages } : {}),
      ...(typeof updated.stock === 'number' ? { recorded_stock: updated.stock } : {}),
      ...(sanitizedImages ? { recorded_images: sanitizedImages } : {}) };
    productCacheDirty.current = true;
    locallyEditedIds.current.add(id);
    setProducts(prev => prev.map(p => p.id === id ? { ...p, ...changes } : p));
    try {
      const ok = await neonDb.updateProduct(id, {
        price: updated.price,
        old_price: updated.original_price,
        stock_quantity: updated.stock,
        is_active: updated.is_active,
        is_featured: updated.is_featured,
        product: changes
      });
      if (ok) persistSyncedProductEdit(id);
      return ok;
    } catch (err) {
      console.warn(err);
      return false;
    }
  };

  const bulkUpdateProducts = async (
    productIds: string[],
    patch: BulkProductPatch
  ): Promise<{ success: boolean; updatedCount?: number; error?: string }> => {
    if (!accountSections.includes('products')) {
      return { success: false, error: getActiveLang() === 'ar' ? 'ليس لديك صلاحية تعديل المنتجات.' : 'You do not have permission to edit products.' };
    }
    const cleanIds = Array.from(new Set(productIds.map(id => String(id || '').trim()).filter(Boolean)));
    if (cleanIds.length === 0) {
      return { success: false, error: getActiveLang() === 'ar' ? 'اختر منتجًا واحدًا على الأقل.' : 'Select at least one product.' };
    }
    const check = validateBulkProductPatch(patch);
    if (!check.valid || !('patch' in check)) {
      return { success: false, error: 'error' in check ? check.error : (getActiveLang() === 'ar' ? 'بيانات التعديل الجماعي غير صالحة.' : 'Invalid bulk update payload.') };
    }

    const idSet = new Set(cleanIds);
    const previousSnapshots = new Map<string, Product>();
    products.forEach(p => {
      if (idSet.has(p.id)) previousSnapshots.set(p.id, p);
    });

    productCacheDirty.current = true;
    cleanIds.forEach(id => locallyEditedIds.current.add(id));
    setProducts(prev =>
      prev.map(p => (idSet.has(p.id) ? applyBulkPatchToProduct(p, check.patch) : p))
    );

    try {
      const res = await neonDb.bulkUpdateProducts(cleanIds, check.patch);
      if (!res?.success) {
        setProducts(prev => prev.map(p => previousSnapshots.get(p.id) ?? p));
        cleanIds.forEach(id => locallyEditedIds.current.delete(id));
        return {
          success: false,
          error: res?.error || (getActiveLang() === 'ar' ? 'تعذر تنفيذ التعديل الجماعي في قاعدة البيانات.' : 'Unable to apply bulk update in the database.')
        };
      }
      cleanIds.forEach(id => locallyEditedIds.current.delete(id));
      if (locallyEditedIds.current.size === 0) removeStorage('joe_store_products');
      return { success: true, updatedCount: res.updatedCount ?? cleanIds.length };
    } catch (err: any) {
      setProducts(prev => prev.map(p => previousSnapshots.get(p.id) ?? p));
      cleanIds.forEach(id => locallyEditedIds.current.delete(id));
      return {
        success: false,
        error: err?.message || (getActiveLang() === 'ar' ? 'حدث خطأ أثناء الاتصال بالخادم.' : 'A server connection error occurred.')
      };
    }
  };

  const toggleProductVisibility = async (id: string, isActive: boolean): Promise<boolean> => {
    const previous = products.find(p => p.id === id);
    productCacheDirty.current = true;
    locallyEditedIds.current.add(id);
    setProducts(prev => prev.map(p => p.id === id ? { ...p, is_active: isActive, in_stock: isActive && p.stock > 0 && p.price > 0 } : p));
    try {
      const ok = await neonDb.toggleProductVisibility(id, isActive);
      if (!ok && previous) {
        setProducts(prev => prev.map(p => p.id === id ? previous : p));
      }
      return ok;
    } catch {
      if (previous) {
        setProducts(prev => prev.map(p => p.id === id ? previous : p));
      }
      return false;
    }
  };

  const trackActivity = (
    actionType: 'search' | 'view_product' | 'view_category' | 'add_to_cart' | 'visit' | 'wishlist',
    targetId?: string,
    metadata?: Record<string, any>
  ) => {
    if (!hasAnalyticsConsent()) return;
    const attr = getOrCaptureVisitorAttribution();
    neonDb.trackActivity({
      sessionId,
      customerId: account?.id,
      actionType,
      targetId,
      metadata: { ...attr, ...readClientTelemetry(), ...(metadata || {}) }
    });
  };

  const deleteProduct = async (id: string): Promise<boolean> => {
    if (!accountSections.includes('products')) return false;
    const previous = products.find(p => p.id === id);
    const wasLocallyEdited = locallyEditedIds.current.has(id);
    productCacheDirty.current = true;
    locallyDeletedIds.current.add(id);
    locallyEditedIds.current.delete(id);
    setProducts(prev => prev.filter(p => p.id !== id));
    try {
      const ok = await neonDb.deleteProduct(id);
      if (!ok) {
        locallyDeletedIds.current.delete(id);
        if (wasLocallyEdited) locallyEditedIds.current.add(id);
        if (previous) {
          productCacheDirty.current = true;
          setProducts(prev => prev.some(p => p.id === id) ? prev : [previous, ...prev]);
        }
        return false;
      }
      setCart(prev => prev.filter(item => item.product.id !== id));
      setWishlist(prev => prev.filter(wid => wid !== id));
      setRecentlyViewedIds(prev => prev.filter(rid => rid !== id));
      return true;
    } catch {
      locallyDeletedIds.current.delete(id);
      if (wasLocallyEdited) locallyEditedIds.current.add(id);
      if (previous) {
        productCacheDirty.current = true;
        setProducts(prev => prev.some(p => p.id === id) ? prev : [previous, ...prev]);
      }
      return false;
    }
  };

  const duplicateProduct = (id: string) => {
    if (!accountSections.includes('products')) return;
    const target = products.find(p => p.id === id);
    if (!target) return;
    const clone: Product = {
      ...target,
      id: `prod-copy-${Date.now()}`,
      sku: `${target.sku || 'JOE'}-COPY`,
      name_ar: `${target.name_ar} (نسخة)`,
      name_en: `${target.name_en} (Copy)`,
      created_at: new Date().toISOString().split('T')[0]
    };
    productCacheDirty.current = true;
    locallyEditedIds.current.add(clone.id);
    setProducts(prev => [clone, ...prev]);
    neonDb.bulkInsertProducts([clone]).catch(console.warn);
  };

  // Cart Operations
  const addToCart = (product: Product, quantity = 1, storage?: string, color?: string) => {
    if (settingsRef.current?.hide_all_prices === true) return;
    if (product.is_active === false || !product.in_stock || product.price <= 0 || product.stock <= 0 || quantity <= 0) return;
    setCart(prev => {
      const matchIndex = prev.findIndex(item =>
        item.product.id === product.id &&
        item.selected_storage === (storage || product.storage) &&
        item.selected_color === (color || product.color_ar)
      );

      if (matchIndex > -1) {
        const next = [...prev];
        next[matchIndex].quantity = Math.min(product.stock, next[matchIndex].quantity + quantity);
        return next;
      } else {
        return [...prev, {
          product,
          quantity: Math.min(quantity, product.stock),
          selected_storage: storage || product.storage,
          selected_color: color || product.color_ar
        }];
      }
    });
    trackActivity('add_to_cart', product.id, { quantity });
    if (hasAnalyticsConsent()) {
      if (settings.meta_pixel_enabled !== false && initMetaPixel(settings.meta_pixel_id)) {
        trackMetaEvent('AddToCart', {
          content_ids: [product.id],
          content_name: product.name_ar,
          content_type: 'product',
          value: product.price * quantity,
          currency: 'EGP'
        });
      }
      initGa4(settings.ga4_measurement_id);
      trackGa4AddToCart(product, quantity);
    }
    setIsCartOpen(true);
  };

  const removeFromCart = (productId: string, storage?: string, color?: string) => {
    setCart(prev => prev.filter(item =>
      !(item.product.id === productId &&
        item.selected_storage === storage &&
        item.selected_color === color)
    ));
  };

  const updateCartQuantity = (productId: string, quantity: number, storage?: string, color?: string) => {
    if (quantity <= 0) {
      removeFromCart(productId, storage, color);
      return;
    }
    setCart(prev => prev.map(item => {
      if (item.product.id === productId &&
          item.selected_storage === storage &&
          item.selected_color === color) {
        return { ...item, quantity: Math.min(quantity, item.product.stock) };
      }
      return item;
    }));
  };

  const clearCart = () => setCart([]);

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartSubtotal = cart.reduce((sum, item) => sum + (item.product.price * item.quantity), 0);

  // Wishlist
  const toggleWishlist = (productId: string) => {
    if (!wishlist.includes(productId)) {
      if (account) void neonDb.logWishlistEvent(account.id, productId).catch(console.warn);
      const prod = products.find(p => p.id === productId);
      trackActivity('wishlist', productId, { product_name: prod?.name_ar, brand: prod?.brand, category: prod?.category });
    }
    setWishlist(prev =>
      prev.includes(productId) ? prev.filter(id => id !== productId) : [...prev, productId]
    );
  };

  const isInWishlist = (productId: string) => wishlist.includes(productId);

  // Order Operations
  const createOrder = async (
    orderData: Omit<Order, 'id' | 'order_number' | 'created_at' | 'updated_at' | 'whatsapp_notification_sent'>
  ): Promise<Order> => {
    const isAr = getActiveLang() === 'ar';
    if (!deviceIsOnline() || isOfflineCatalog) {
      throw new Error(
        isAr
          ? 'اتصل بالإنترنت وحدّث الكتالوج قبل تأكيد الطلب. سلتك محفوظة ولن يتم إرسال الطلب تلقائيًا.'
          : 'Connect to the internet and refresh the catalog before placing your order. Your cart is saved and was not submitted.'
      );
    }
    const checkedItems = orderData.items.map(item => {
      const current = products.find(product => product.id === item.product.id);
      if (!current || current.is_active === false || !current.in_stock || current.price <= 0
        || item.quantity <= 0 || item.quantity > current.stock) {
        throw new Error(
          isAr
            ? 'أحد المنتجات غير متاح بهذه الكمية. راجع عربة التسوق قبل تأكيد الطلب.'
            : 'One of the products is unavailable in the requested quantity. Please review your cart.'
        );
      }
      if (current.price !== item.product.price) {
        throw new Error(
          isAr
            ? 'تم تحديث سعر أحد المنتجات. راجع عربة التسوق ثم أكد الطلب.'
            : 'A product price was updated. Please review your cart before confirming.'
        );
      }
      return { ...item, product: current };
    });
    if (!checkedItems.length) throw new Error(isAr ? 'عربة التسوق فارغة.' : 'Your cart is empty.');
    const orderNumber = `JOE-${Math.floor(10000 + Math.random() * 90000)}`;
    const idempotencyKey =
      orderData.idempotency_key ||
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `idem-${crypto.randomUUID()}`
        : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
    const newOrder: Order = {
      ...orderData,
      idempotency_key: idempotencyKey,
      items: checkedItems,
      id: `ord-${Date.now()}`,
      order_number: orderNumber,
      invoice_number: `INV-${orderNumber}`,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      whatsapp_notification_sent: false
    };

    const persisted: any = await neonDb.createOrder(newOrder);
    if (!persisted || (typeof persisted === 'object' && persisted.success === false)) {
      throw new Error(
        isAr
          ? 'تعذّر حفظ الطلب. سلتك محفوظة، حاول مرة أخرى.'
          : 'Unable to save your order. Your cart is saved, please try again.'
      );
    }
    if (typeof persisted === 'object') {
      if (persisted.id) newOrder.id = persisted.id;
      if (persisted.order_number) newOrder.order_number = persisted.order_number;
      if (persisted.invoice_number) newOrder.invoice_number = persisted.invoice_number;
      if (Number.isFinite(persisted.subtotal)) newOrder.subtotal = persisted.subtotal;
      if (Number.isFinite(persisted.discount)) newOrder.discount = persisted.discount;
      if (Number.isFinite(persisted.points_redeemed)) newOrder.points_redeemed = persisted.points_redeemed;
      if (Number.isFinite(persisted.points_discount)) newOrder.points_discount = persisted.points_discount;
      if (Number.isFinite(persisted.points_earned)) newOrder.points_earned = persisted.points_earned;
      if (Number.isFinite(persisted.shipping_fee)) newOrder.shipping_fee = persisted.shipping_fee;
      if (Number.isFinite(persisted.total)) newOrder.total = persisted.total;
      if (persisted.payment_scope) newOrder.payment_scope = persisted.payment_scope;
      if (Number.isFinite(persisted.deposit_amount)) newOrder.deposit_amount = persisted.deposit_amount;
      if (Number.isFinite(persisted.remaining_amount)) newOrder.remaining_amount = persisted.remaining_amount;
      if (persisted.checkout_url) newOrder.checkout_url = persisted.checkout_url;
      if (persisted.user) {
        adoptSessionUser?.(persisted.user);
      }
    }

    // Deduct stock
    setProducts(prev => prev.map(p => {
      const orderedItem = orderData.items.find(item => item.product.id === p.id);
      if (orderedItem) {
        const nextStock = Math.max(0, p.stock - orderedItem.quantity);
        return { ...p, stock: nextStock, recorded_stock: nextStock, in_stock: nextStock > 0 };
      }
      return p;
    }));

    // Server handles automatic customer & admin WhatsApp notifications via WhatsApp Pro CRM
    newOrder.whatsapp_notification_sent = true;

    try {
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem('joe_last_order', JSON.stringify(newOrder));
      }
    } catch {}

    if (!newOrder.checkout_url && hasAnalyticsConsent()) {
      if (settings.meta_pixel_enabled !== false) {
        trackMetaEvent(
          'Purchase',
          {
            value: newOrder.total,
            currency: 'EGP',
            content_ids: newOrder.items.map(i => i.product.id),
            content_type: 'product',
            num_items: newOrder.items.reduce((sum, i) => sum + i.quantity, 0)
          },
          newOrder.order_number
        );
      }
      trackGa4Purchase(newOrder);
      try {
        if (typeof window !== 'undefined') {
          window.sessionStorage.setItem(`joe_purchase_tracked_${newOrder.order_number}`, '1');
        }
      } catch {}
    }

    setOrders(prev => [newOrder, ...prev]);
    setCurrentOrder(newOrder);
    if (!newOrder.checkout_url) {
      clearCart();
    }

    return newOrder;
  };

  const cancelOrder = async (
    orderId: string,
    reason: string,
    cancelledBy: 'customer_whatsapp' | 'admin' = 'admin'
  ): Promise<boolean> => {
    const success = await neonDb.cancelOrder(orderId, reason, cancelledBy);
    if (!success) return false;
    setOrders(prev => prev.map(o => (o.id === orderId || o.order_number === orderId) ? {
      ...o,
      order_status: 'cancelled',
      cancellation_reason: reason,
      cancelled_by: cancelledBy,
      cancelled_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    } : o));

    // Restock items in local products state
    const target = orders.find(o => o.id === orderId || o.order_number === orderId);
    if (target) {
      setProducts(prev => prev.map(p => {
        const item = target.items.find(i => i.product.id === p.id);
        if (item) {
          const newStock = p.stock + item.quantity;
          return { ...p, stock: newStock, recorded_stock: newStock, in_stock: newStock > 0 };
        }
        return p;
      }));
    }
    return success;
  };

  const updateOrderStatus = async (
    orderId: string,
    newStatus: OrderStatus,
    courier?: string,
    trackingNo?: string,
    override?: { override: boolean; overrideReason: string }
  ) => {
    if (!accountSections.includes('orders')) throw new Error(getActiveLang() === 'ar' ? 'هذا الإجراء يحتاج صلاحية الطلبات.' : 'Orders permission is required for this action.');
    const persisted = await neonDb.updateOrderStatus(orderId,newStatus,{courierName:courier,override:override?.override,overrideReason:override?.overrideReason});
    if(!persisted.success) return persisted;

    setOrders(prev => prev.map(o => {
      if (o.id === orderId) {
        return {
          ...o,
          order_status: newStatus,
          courier_name: courier || o.courier_name,
          tracking_number: trackingNo || o.tracking_number,
          updated_at: new Date().toISOString()
        };
      }
      return o;
    }));
    return {success:true};
  };

  const updatePaymentStatus = async (orderId: string, status: 'unpaid' | 'deposit_paid' | 'paid' | 'verified') => {
    if (!accountSections.includes('orders')) throw new Error(getActiveLang() === 'ar' ? 'هذا الإجراء يحتاج صلاحية الطلبات.' : 'Orders permission is required for this action.');
    await neonDb.updateOrderState(orderId, { payment_status: status });

    setOrders(prev => prev.map(o => {
      if (o.id === orderId) {
        return { ...o, payment_status: status, updated_at: new Date().toISOString() };
      }
      return o;
    }));
  };

  const manualSendWhatsAppNotification = async (
    order: Order,
    type: WhatsAppNotification['type'],
    customText?: string
  ) => {
    let fallbackText = customText || '';
    if (!fallbackText) {
      if (type === 'order_confirmed') fallbackText = buildOrderConfirmationMessage(order, settings);
      else if (type === 'payment_verified') fallbackText = buildPaymentConfirmedMessage(order, settings);
      else if (type === 'shipped') fallbackText = buildShippedMessage(order, order.courier_name, order.tracking_number);
      else if (type === 'out_for_delivery') fallbackText = buildOutForDeliveryMessage(order);
      else if (type === 'delivered') fallbackText = buildDeliveredMessage(order);
      else if (type === 'review_request') fallbackText = buildReviewRequestMessage(order);
    }

    const recipient = order.customer_whatsapp || order.customer_phone;
    const res = await neonDb.sendOrderWhatsApp({
      orderId: order.id,
      type,
      customText: fallbackText,
      recipient
    });
    recordWhatsAppNotification({
      id: `notif-${Date.now()}`,
      order_id: order.id,
      phone: recipient,
      type,
      text: fallbackText,
      sent_at: new Date().toISOString(),
      status: res.success ? 'sent' : 'failed',
      error_message: res.error
    });
    refreshWhatsAppLogs();
    return { success: Boolean(res.success), simulated: !res.success, error: res.error };
  };

  const getOrderById = (idOrNumber: string): Order | undefined => {
    const clean = idOrNumber.trim().toUpperCase().replace('#', '');
    return orders.find(o =>
      o.id === idOrNumber ||
      o.order_number.toUpperCase() === clean ||
      o.customer_phone.includes(idOrNumber)
    );
  };

  const contextPayload: StoreContextType = {
    products,
    isCatalogLoading,
    isOfflineCatalog,
    isCatalogError,
    catalogSavedAt,
    refreshCatalog: () => setConnectionVersion(value => value + 1),
    isCatalogReadyForReports: catalogLoaded,
    addProduct,
    bulkAddProducts,
    updateProduct,
    bulkUpdateProducts,
    deleteProduct,
    duplicateProduct,
    toggleProductVisibility,
    cart,
    addToCart,
    removeFromCart,
    updateCartQuantity,
    clearCart,
    cartCount,
    cartSubtotal,
    isCartOpen,
    setIsCartOpen,
    wishlist,
    toggleWishlist,
    isInWishlist,
    orders,
    currentOrder,
    createOrder,
    cancelOrder,
    updateOrderStatus,
    updatePaymentStatus,
    getOrderById,
    sessionId,
    recentlyViewedIds,
    trackActivity,
    activeCarts,
    refreshActiveCarts,
    currentTab,
    navigate,
    goBackToListing,
    listingReturn: listingSnapshotRef.current,
    consumePendingListingRestore,
    registerActiveListingPage,
    selectedProductId,
    quickViewProduct,
    setQuickViewProduct,
    searchQuery,
    setSearchQuery,
    selectedCategory,
    setSelectedCategory,
    settings,
    updateSettings,
    syncLocalSettings,
    themeMode,
    toggleThemeMode,
    whatsappLogs,
    refreshWhatsAppLogs,
    manualSendWhatsAppNotification
  };

  return (
    <StoreContext.Provider value={contextPayload}>
      {children}
    </StoreContext.Provider>
  );
};

export const useOptionalStore = () => useContext(StoreContext);

export const useStore = () => {
  const context = useContext(StoreContext);
  if (!context) {
    throw new Error('useStore must be used within a StoreProvider');
  }
  return context;
};
