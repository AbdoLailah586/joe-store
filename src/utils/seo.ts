import type { Product, StoreSettings } from '../types';

export interface PageSeoPayload {
  title: string;
  description: string;
  path?: string;
  image?: string;
  type?: 'website' | 'product';
  jsonLd?: Record<string, any> | Record<string, any>[];
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function applyVerificationTag(metaName: string, rawToken?: string) {
  if (typeof document === 'undefined') return;
  const cleaned = String(rawToken || '').trim();
  const existing = document.head.querySelector(`meta[name="${metaName}"]`);
  if (!cleaned) {
    if (existing?.getAttribute('data-dynamic') === 'true') {
      existing.remove();
    }
    return;
  }
  const match = cleaned.match(/content=["']([^"']+)["']/i);
  const contentVal = match ? match[1].trim() : cleaned;
  if (contentVal) {
    upsertMeta('name', metaName, contentVal);
    const el = document.head.querySelector(`meta[name="${metaName}"]`);
    if (el && !existing) el.setAttribute('data-dynamic', 'true');
  }
}

export function syncSiteVerificationMeta(googleToken?: string, metaToken?: string) {
  applyVerificationTag('google-site-verification', googleToken);
  applyVerificationTag('facebook-domain-verification', metaToken);
}

function upsertCanonical(href: string) {
  if (typeof document === 'undefined') return;
  let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function upsertJsonLd(data?: Record<string, any> | Record<string, any>[]) {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById('joe-dynamic-jsonld');
  if (!data) {
    existing?.remove();
    return;
  }
  const script = existing || document.createElement('script');
  script.id = 'joe-dynamic-jsonld';
  script.setAttribute('type', 'application/ld+json');
  script.textContent = JSON.stringify(data);
  if (!existing) document.head.appendChild(script);
}

export function applyPageSeo(payload: PageSeoPayload) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const origin = window.location.origin;
  const canonicalUrl = `${origin}${payload.path || window.location.pathname}`;
  const imageUrl = payload.image
    ? payload.image.startsWith('http')
      ? payload.image
      : `${origin}${payload.image}`
    : `${origin}/logo-og.jpg`;

  document.title = payload.title;
  upsertCanonical(canonicalUrl);
  upsertMeta('name', 'description', payload.description);
  upsertMeta('property', 'og:type', payload.type || 'website');
  upsertMeta('property', 'og:title', payload.title);
  upsertMeta('property', 'og:description', payload.description);
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('property', 'og:image', imageUrl);
  upsertMeta('name', 'twitter:card', 'summary_large_image');
  upsertMeta('name', 'twitter:title', payload.title);
  upsertMeta('name', 'twitter:description', payload.description);
  upsertMeta('name', 'twitter:image', imageUrl);
  upsertJsonLd(payload.jsonLd);
}

export function buildStoreJsonLd(origin: string, settings: Partial<StoreSettings>, language: string = 'ar') {
  const ar = language === 'ar';
  const storeName = ar
    ? (settings.store_name_ar || 'JOE Store | جو ستور')
    : (settings.store_name_en || 'JOE Store');
  const sameAs = [settings.tiktok_url, settings.instagram_url, settings.facebook_url].filter(
    (l): l is string => typeof l === 'string' && l.startsWith('http')
  );

  return [
    {
      '@context': 'https://schema.org',
      '@type': 'ElectronicsStore',
      name: storeName,
      alternateName: 'JOE Store',
      url: origin,
      image: `${origin}/logo-og.jpg`,
      telephone: settings.store_phone || '+201554826209',
      email: String(settings.store_email || '').trim() || 'abdolailah586@gmail.com',
      address: {
        '@type': 'PostalAddress',
        streetAddress: ar
          ? (settings.store_address_ar || 'شارع الإمام محمد عبده – ناصية آمون')
          : (settings.store_address_en || 'Imam Mohamed Abdo St – Amon Corner'),
        addressLocality: ar ? 'المنصورة' : 'El Mansoura',
        addressRegion: ar ? 'الدقهلية' : 'Dakahlia',
        addressCountry: 'EG'
      },
      sameAs
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: storeName,
      url: origin,
      potentialAction: {
        '@type': 'SearchAction',
        target: `${origin}/catalog?q={search_term_string}`,
        'query-input': 'required name=search_term_string'
      }
    }
  ];
}

export function buildProductJsonLd(origin: string, product: Product, settings: Partial<StoreSettings>, language: string = 'ar') {
  const ar = language === 'ar';
  const imgs = (product.images?.length ? product.images : ['/logo-og.jpg']).map(img =>
    img.startsWith('http') ? img : `${origin}${img}`
  );
  const productUrl = `${origin}/product/${encodeURIComponent(product.id)}`;
  const displayName = ar ? (product.name_ar || product.name_en) : (product.name_en || product.name_ar);
  const alternateName = ar ? (product.name_en || undefined) : (product.name_ar || undefined);
  const fallbackDesc = ar
    ? (product.warranty_months > 0
      ? `${product.name_ar} متوفر بضمان ${product.warranty_months} شهر لدى متجر جو ستور بالمنصورة.`
      : `${product.name_ar} متوفر لدى متجر جو ستور بالمنصورة.`)
    : (product.warranty_months > 0
      ? `${displayName} available with ${product.warranty_months}-month warranty at JOE Store, El Mansoura.`
      : `${displayName} available at JOE Store, El Mansoura.`);
  const hideAllPrices = settings.hide_all_prices === true;
  const schema: Record<string, any> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: displayName,
    alternateName,
    description: (ar ? product.description_ar : product.description_en) || fallbackDesc,
    sku: product.sku || product.id,
    image: imgs,
    brand: {
      '@type': 'Brand',
      name: product.brand || 'JOE Store'
    },
    category: product.category,
    offers: {
      '@type': 'Offer',
      url: productUrl,
      ...(hideAllPrices ? {} : { priceCurrency: 'EGP', price: Number(product.price || 0) }),
      availability: product.in_stock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      seller: { '@type': 'Organization', name: ar ? (settings.store_name_ar || 'جو ستور') : (settings.store_name_en || 'JOE Store') }
    }
  };

  if ((product.reviews_count || 0) > 0 && (product.rating || 0) > 0) {
    schema.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: Number(product.rating || 5),
      reviewCount: product.reviews_count
    };
  }

  return [
    schema,
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: ar ? 'الرئيسية' : 'Home', item: `${origin}/` },
        { '@type': 'ListItem', position: 2, name: ar ? 'الكتالوج' : 'Catalog', item: `${origin}/catalog` },
        { '@type': 'ListItem', position: 3, name: displayName, item: productUrl }
      ]
    }
  ];
}
