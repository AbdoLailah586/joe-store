export type ListingTab =
  | 'home'
  | 'catalog'
  | 'wishlist'
  | 'deals'
  | 'recent'
  | 'brands'
  | 'finder'
  | 'bundles';

export interface ListingReturnSnapshot {
  url: string;
  tab: string;
  productId: string;
  scrollY: number;
  page: number;
  savedAt: number;
}

export const LISTING_RETURN_STORAGE_KEY = 'joe_listing_return_v1';
export const LISTING_RETURN_MAX_AGE_MS = 30 * 60 * 1000;

const LISTING_TABS = new Set<string>([
  'home',
  'catalog',
  'wishlist',
  'deals',
  'recent',
  'brands',
  'finder',
  'bundles',
]);

const CATALOG_TABS = new Set<string>(['catalog', 'wishlist', 'deals', 'recent']);

/** Checks whether the given tab represents a browsable product listing page. */
export function isListingTab(tab: string | undefined | null): tab is ListingTab {
  return typeof tab === 'string' && LISTING_TABS.has(tab);
}

/** Checks whether the given tab renders the paginated Catalog component. */
export function isCatalogTab(tab: string | undefined | null): boolean {
  return typeof tab === 'string' && CATALOG_TABS.has(tab);
}

/** Extracts the 1-based page number from a path + query URL string. */
export function extractPageFromUrl(url: string): number {
  if (!url) return 1;
  try {
    const queryIndex = url.indexOf('?');
    if (queryIndex === -1) return 1;
    const params = new URLSearchParams(url.slice(queryIndex + 1));
    const parsed = Number.parseInt(params.get('page') || '1', 10);
    return Number.isFinite(parsed) && parsed > 1 ? parsed : 1;
  } catch {
    return 1;
  }
}

/** Checks whether a DOM pathname belongs to the catalog view routes. */
export function isCatalogPathname(pathname: string): boolean {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/';
  return (
    clean === '/catalog' ||
    clean === '/products' ||
    clean === '/shop' ||
    clean === '/wishlist' ||
    clean === '/deals' ||
    clean === '/recent' ||
    clean.startsWith('/category/')
  );
}

/** Builds a validated return snapshot when navigating away from a listing page to a product. */
export function buildListingSnapshot(input: {
  url: string;
  tab: string;
  productId: string;
  scrollY?: number;
  page?: number;
  now?: number;
}): ListingReturnSnapshot | null {
  if (!isListingTab(input.tab) || !input.productId) return null;
  const url = input.url || '/';
  const derivedPage = extractPageFromUrl(url);
  const page =
    typeof input.page === 'number' && Number.isFinite(input.page) && input.page >= 1
      ? Math.floor(input.page)
      : derivedPage;
  const scrollY =
    typeof input.scrollY === 'number' && Number.isFinite(input.scrollY) && input.scrollY > 0
      ? Math.round(input.scrollY)
      : 0;
  return {
    url,
    tab: input.tab,
    productId: input.productId,
    scrollY,
    page,
    savedAt: typeof input.now === 'number' ? input.now : Date.now(),
  };
}

/** Persists the active listing return snapshot in sessionStorage without throwing in restricted modes. */
export function saveListingReturnSnapshot(snapshot: ListingReturnSnapshot | null): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (!snapshot) {
      window.sessionStorage.removeItem(LISTING_RETURN_STORAGE_KEY);
      return true;
    }
    window.sessionStorage.setItem(LISTING_RETURN_STORAGE_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

/** Reads a non-expired listing return snapshot from sessionStorage. */
export function readListingReturnSnapshot(
  maxAgeMs = LISTING_RETURN_MAX_AGE_MS,
  now = Date.now()
): ListingReturnSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(LISTING_RETURN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ListingReturnSnapshot> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.url !== 'string' ||
      typeof parsed.productId !== 'string' ||
      !isListingTab(parsed.tab)
    ) {
      return null;
    }
    if (typeof parsed.savedAt === 'number' && now - parsed.savedAt > maxAgeMs) {
      return null;
    }
    return buildListingSnapshot({
      url: parsed.url,
      tab: parsed.tab,
      productId: parsed.productId,
      scrollY: parsed.scrollY,
      page: parsed.page,
      now: typeof parsed.savedAt === 'number' ? parsed.savedAt : now,
    });
  } catch {
    return null;
  }
}

/** Clears any persisted listing return snapshot cleanly. */
export function clearListingReturnSnapshot(): void {
  saveListingReturnSnapshot(null);
}

/** Verifies whether an element bounding rect sits comfortably within the visible viewport. */
export function isElementVisibleInViewport(
  rect: { top: number; bottom: number },
  viewportHeight: number,
  headerClearance = 80
): boolean {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) return false;
  return rect.bottom > headerClearance && rect.top < viewportHeight - 48;
}

/** Finds a rendered product card element in the DOM by exact product ID. */
export function findProductCardElement(productId?: string | null): HTMLElement | null {
  if (!productId || typeof document === 'undefined') return null;
  const nodes = document.querySelectorAll<HTMLElement>('[data-product-id]');
  for (let i = 0; i < nodes.length; i += 1) {
    if (nodes[i].getAttribute('data-product-id') === productId) {
      return nodes[i];
    }
  }
  return null;
}

/**
 * Restores the saved scroll offset and ensures the target product card is visible.
 * Schedules across two animation frames so newly mounted grids finish layout first.
 */
export function restoreScrollAndProductPosition(
  target: { scrollY: number; productId?: string | null },
  onHighlighted?: (productId: string) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  let cancelled = false;
  let raf1 = 0;
  let raf2 = 0;

  const applyRestore = () => {
    if (cancelled) return;
    const cardEl = findProductCardElement(target.productId);
    if (target.scrollY > 0) {
      window.scrollTo({ top: target.scrollY, behavior: 'auto' });
    }
    if (cardEl) {
      const rect = cardEl.getBoundingClientRect();
      const visible = isElementVisibleInViewport(rect, window.innerHeight || 0);
      if (target.scrollY <= 0 || !visible) {
        if (typeof cardEl.scrollIntoView === 'function') {
          cardEl.scrollIntoView({ behavior: 'auto', block: 'center' });
        }
      }
      if (target.productId && onHighlighted) {
        onHighlighted(target.productId);
      }
    }
  };

  if (typeof window.requestAnimationFrame === 'function') {
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(applyRestore);
    });
  } else {
    applyRestore();
  }

  return () => {
    cancelled = true;
    if (typeof window.cancelAnimationFrame === 'function') {
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    }
  };
}
