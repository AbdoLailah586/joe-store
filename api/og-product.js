import { neon } from '@neondatabase/serverless';
import { handleSitemap, handleMetaFeed } from '../server/feeds.js';
import { currentUser, sessionToken } from '../lib/session.js';
import { isFullAdmin, canAccessSection } from '../lib/access.js';
import {
  BOT_SHIELD_HEADERS,
  buildBotChallengeHtml,
  classifyIncomingBot,
  isAllowedCatalogFeedCrawler
} from '../lib/botShield.js';
import {
  escapeHtml,
  resolveSafeOrigin,
  safeJsonForHtmlScript,
  sanitizeExternalHttpUrl
} from '../lib/security.js';

// Instant in-memory fallback for key products to ensure 0ms latency and high reliability
const FALLBACK_PRODUCTS = {
  'prod-onmust-zolo-30w-1006': {
    id: 'prod-onmust-zolo-30w-1006',
    sku: 'ONMUST-ZOLO-30W-BLK',
    name_ar: 'رأس شاحن أون موست ONMUST Zolo السريع بقوة 30 واط منفذ Type-C - موديل 1006',
    name_en: 'ONMUST Zolo 30W Fast Wall Charger (Type-C, PD 3.0, Model 1006)',
    brand: 'ONMUST',
    price: 350,
    original_price: 450,
    images: [
      '/product-images/onmust-zolo-30w-og.jpg',
      '/product-images/onmust-zolo-30w-studio.jpg',
      '/product-images/onmust-zolo-30w-box-clean.png'
    ],
    description_ar: 'شاحن جداري فائق السرعة ONMUST Zolo بقدرة 30 واط مع منفذ Type-C متطور يدعم بروتوكولات الشحن السريع PD 3.0 و PPS ومقاوم لارتفاع الحرارة مع فيشة ثنائية مصرية وضمان 12 شهراً لدى متجر جو ستور.'
  }
};

function sanitizeOgImageUrl(rawImage, baseUrl) {
  const safe = sanitizeExternalHttpUrl(rawImage, true);
  if (!safe) return `${baseUrl}/logo-og.jpg`;
  return safe.startsWith('http') ? safe : `${baseUrl}${safe.startsWith('/') ? '' : '/'}${safe}`;
}

export default async function handler(req, res) {
  const reqUrl = new URL(req.url || '/api/og-product', 'http://localhost');
  const kind = String(req.query?.kind || reqUrl.searchParams.get('kind') || '').trim().toLowerCase();
  const ua = String(req.headers?.['user-agent'] || '');

  for (const [hk, hv] of Object.entries(BOT_SHIELD_HEADERS)) {
    res.setHeader(hk, hv);
  }

  const bot = ua ? classifyIncomingBot(ua) : { allowedBot: false, blocked: false, reason: null };
  if (bot.blocked) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet, noai, noimageai');
    return res.status(403).send(buildBotChallengeHtml(bot.reason || 'bot_blocked', reqUrl.pathname));
  }

  if (kind === 'sitemap') return handleSitemap(req, res);
  if (kind === 'feed') {
    if (!isAllowedCatalogFeedCrawler(ua)) {
      const hasToken = Boolean(sessionToken(req));
      const user = hasToken ? await currentUser(req).catch(() => null) : null;
      const canReadFeed = Boolean(user && (isFullAdmin(user) || canAccessSection(user, 'products') || canAccessSection(user, 'overview')));
      if (!canReadFeed) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, private');
        return res.status(403).send(buildBotChallengeHtml('catalog_feed_restricted', reqUrl.pathname));
      }
    }
    return handleMetaFeed(req, res);
  }
  if (kind === 'img') {
    const imgProdId = String(req.query?.id || reqUrl.searchParams.get('id') || '').trim();
    const imgIdx = Math.max(0, Math.min(20, Number.parseInt(String(req.query?.idx ?? reqUrl.searchParams.get('idx') ?? '0'), 10) || 0));
    const DB_URL_IMG = process.env.DATABASE_URL || process.env.VITE_DATABASE_URL || '';
    if (!imgProdId || !DB_URL_IMG) {
      return res.redirect(302, '/product-placeholder.svg');
    }
    try {
      const sqlImg = neon(DB_URL_IMG);
      const rows = await sqlImg`
        SELECT
          images->>${imgIdx} AS chosen_img,
          images->>0 AS first_img
        FROM products
        WHERE id = ${imgProdId} AND is_active = true
        LIMIT 1
      `;
      const chosen = String(rows?.[0]?.chosen_img || rows?.[0]?.first_img || '').trim();
      const b64Match = chosen.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif|avif));base64,([A-Za-z0-9+/=\s]+)$/i);
      if (b64Match) {
        const mime = b64Match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : b64Match[1].toLowerCase();
        const buf = Buffer.from(b64Match[2].replace(/\s+/g, ''), 'base64');
        res.setHeader('Content-Type', mime);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        return res.status(200).send(buf);
      }
      if (/^https?:\/\//i.test(chosen) || (chosen.startsWith('/') && !chosen.startsWith('//'))) {
        res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
        return res.redirect(302, chosen);
      }
    } catch {}
    return res.redirect(302, '/product-placeholder.svg');
  }

  const { id } = req.query || {};
  const productId = (id || reqUrl.searchParams.get('id') || '').trim();

  // Resolve canonical origin safely to prevent Host Header Injection & Web Cache Poisoning
  const baseUrl = resolveSafeOrigin(req);
  const canonicalUrl = `${baseUrl}/product/${encodeURIComponent(productId)}`;

  // Default product lookup
  let product = FALLBACK_PRODUCTS[productId] || null;

  // Query Neon DB if product not in fallback dictionary and DATABASE_URL is available
  let hideAllPrices = false;
  const DB_URL = process.env.DATABASE_URL || process.env.VITE_DATABASE_URL || '';
  if (DB_URL) {
    try {
      const sql = neon(DB_URL);
      const settingsRows = await sql`
        SELECT settings->'hide_all_prices' AS hide_all_prices
        FROM store_settings
        WHERE id = 'main'
        LIMIT 1;
      `.catch(() => []);
      hideAllPrices = settingsRows?.[0]?.hide_all_prices === true;
      if (!product && productId) {
        const rows = await sql`
          SELECT
            id,
            name_ar,
            name_en,
            brand,
            price,
            old_price AS original_price,
            images,
            COALESCE(specs->'__product_data'->>'sku', id) AS sku,
            COALESCE(specs->'__product_data'->>'description_ar', specs->>'description_ar', name_ar) AS description_ar
          FROM products
          WHERE is_active = true
            AND (id = ${productId} OR specs->'__product_data'->>'sku' = ${productId})
          LIMIT 1;
        `;
        if (rows && rows.length > 0) {
          product = rows[0];
        }
      }
    } catch (err) {
      console.error('Error fetching product for OG:', err.message);
    }
  }

  // Detect verified search & social crawlers using shared botShield helper
  const isCrawler = bot.allowedBot;

  // If a regular user/browser directly requested /api/og-product?id=..., redirect them to the real product page
  if (!isCrawler && req.url && req.url.startsWith('/api/')) {
    return res.redirect(302, `/product/${encodeURIComponent(productId)}`);
  }

  // If product not found, fallback to store general metadata
  if (!product) {
    const defaultTitle = 'متجر جو ستور | JOE Store - المنصورة';
    const defaultDesc = 'متجر جو ستور بالمنصورة: أحدث الهواتف الذكية والإكسسوارات الأصلية، شواحن وسماعات معتمدة بأفضل سعر وضمان حقيقي.';
    const defaultImage = `${baseUrl}/logo-og.jpg`;
    const safeBaseUrl = escapeHtml(baseUrl);
    const safeDefaultImage = escapeHtml(defaultImage);

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
    return res.status(200).send(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(defaultTitle)}</title>
  <meta name="description" content="${escapeHtml(defaultDesc)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="JOE Store | متجر جو ستور">
  <meta property="og:title" content="${escapeHtml(defaultTitle)}">
  <meta property="og:description" content="${escapeHtml(defaultDesc)}">
  <meta property="og:image" content="${safeDefaultImage}">
  <meta property="og:image:secure_url" content="${safeDefaultImage}">
  <meta property="og:image:type" content="image/jpeg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:url" content="${safeBaseUrl}/">
  <meta name="twitter:card" content="summary_large_image">
  <meta http-equiv="refresh" content="0;url=${safeBaseUrl}/">
</head>
<body>
  <h1>متجر جو ستور</h1>
  <p><a href="${safeBaseUrl}/">اضغط هنا لزيارة متجر جو ستور</a></p>
</body>
</html>`);
  }

  // Format product title and price
  const title = `${product.name_ar} | متجر جو ستور`;
  const formattedPrice = hideAllPrices
    ? 'اسأل عن السعر عبر الواتساب'
    : (product.price ? `${Number(product.price).toLocaleString('en-US')} ج.م` : '');
  const desc = hideAllPrices
    ? `اسأل عن السعر عبر الواتساب - ${product.description_ar || product.name_ar} - متوفر الآن لدى متجر جو ستور بالمنصورة.`
    : `السعر: ${formattedPrice} - ${product.description_ar || product.name_ar} - متوفر الآن لدى متجر جو ستور بالمنصورة مع ضمان معتمد.`;

  // Select primary image
  let rawImage = '';
  if (productId === 'prod-onmust-zolo-30w-1006') {
    rawImage = '/product-images/onmust-zolo-30w-og.jpg';
  } else if (Array.isArray(product.images) && product.images.length > 0) {
    rawImage = product.images[0];
  } else if (typeof product.images === 'string') {
    try {
      const parsed = JSON.parse(product.images);
      rawImage = Array.isArray(parsed) ? parsed[0] : parsed;
    } catch {
      rawImage = product.images;
    }
  }

  if (!rawImage) {
    rawImage = '/logo-og.jpg';
  }

  const imageUrl = sanitizeOgImageUrl(rawImage, baseUrl);
  const imageType = imageUrl.endsWith('.png') ? 'image/png' : 'image/jpeg';
  const safeImageUrl = escapeHtml(imageUrl);
  const safeCanonicalUrl = escapeHtml(canonicalUrl);
  const safePrice = !hideAllPrices && Number.isFinite(Number(product.price)) ? Number(product.price) : 0;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  // Cache response for 1 hour on Vercel CDN Edge nodes
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');

  const jsonLdPayload = {
    '@context': 'https://schema.org/',
    '@type': 'Product',
    name: product.name_ar,
    image: [imageUrl],
    description: desc,
    sku: product.sku || product.id,
    brand: {
      '@type': 'Brand',
      name: product.brand || 'JOE Store'
    },
    offers: {
      '@type': 'Offer',
      url: canonicalUrl,
      ...(hideAllPrices ? {} : { priceCurrency: 'EGP', price: String(safePrice) }),
      itemCondition: 'https://schema.org/NewCondition',
      availability: 'https://schema.org/InStock',
      seller: {
        '@type': 'Organization',
        name: 'JOE Store'
      }
    }
  };

  // All dynamic values below pass through escapeHtml, sanitizeOgImageUrl, resolveSafeOrigin, safeJsonForHtmlScript, or numeric guards.
  const html = [
    '<!doctype html>',
    '<html lang="ar" dir="rtl">',
    '<head>',
    '  <meta charset="UTF-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1.0">',
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `  <title>${escapeHtml(title)}</title>`,
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `  <meta name="description" content="${escapeHtml(desc)}">`,
    '  <meta name="robots" content="index, follow, noai, noimageai">',
    '  <meta name="GPTBot" content="noindex, nofollow, noarchive, nosnippet, noai, noimageai">',
    '  <meta name="ClaudeBot" content="noindex, nofollow, noarchive, nosnippet, noai, noimageai">',
    '  <meta name="CCBot" content="noindex, nofollow, noarchive, nosnippet">',
    '  <meta name="Google-Extended" content="noindex, nofollow, noai, noimageai">',
    '  <meta name="tdm-reservation" content="1">',
    '  <meta name="ai-content-declaration" content="no-training, no-scraping, no-automated-harvesting">',
    '',
    '  <!-- Open Graph / WhatsApp / Facebook / Telegram -->',
    '  <meta property="og:type" content="product">',
    '  <meta property="og:site_name" content="JOE Store | متجر جو ستور">',
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `  <meta property="og:title" content="${escapeHtml(title)}">`,
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `  <meta property="og:description" content="${escapeHtml(desc)}">`,
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `  <meta property="og:image" content="${safeImageUrl}">`,
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `  <meta property="og:image:secure_url" content="${safeImageUrl}">`,
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `  <meta property="og:image:type" content="${imageType}">`,
    '  <meta property="og:image:width" content="1200">',
    '  <meta property="og:image:height" content="630">',
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `  <meta property="og:image:alt" content="${escapeHtml(product.name_ar)}">`,
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `  <meta property="og:url" content="${safeCanonicalUrl}">`,
    '  <meta property="og:locale" content="ar_EG">',
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `  ${safePrice > 0 ? `<meta property="product:price:amount" content="${safePrice}">\n  <meta property="product:price:currency" content="EGP">` : ''}`,
    '',
    '  <!-- Twitter Card -->',
    '  <meta name="twitter:card" content="summary_large_image">',
    '  <meta name="twitter:site" content="@joestore">',
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `  <meta name="twitter:title" content="${escapeHtml(title)}">`,
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `  <meta name="twitter:description" content="${escapeHtml(desc)}">`,
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `  <meta name="twitter:image" content="${safeImageUrl}">`,
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `  <meta name="twitter:image:alt" content="${escapeHtml(product.name_ar)}">`,
    '',
    '  <!-- Canonical Link -->',
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `  <link rel="canonical" href="${safeCanonicalUrl}">`,
    '',
    '  <!-- Schema.org Product Structured Data -->',
    '  <script type="application/ld+json">',
    `  ${safeJsonForHtmlScript(jsonLdPayload)}`,
    '  </script>',
    '',
    '  <!-- Redirect regular visitors smoothly to the SPA view -->',
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `  <meta http-equiv="refresh" content="0;url=${safeCanonicalUrl}">`,
    '  <script>',
    '    if (!navigator.userAgent.match(/bot|spider|crawl|whatsapp|facebook|twitter|telegram/i)) {',
    `      window.location.replace(${safeJsonForHtmlScript(canonicalUrl)});`,
    '    }',
    '  </script>',
    '</head>',
    '<body style="font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, Helvetica, Arial, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 20px; direction: rtl; text-align: center;">',
    '  <div style="max-width: 600px; margin: 40px auto; background: white; padding: 30px; border-radius: 24px; box-shadow: 0 4px 20px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;">',
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `    <h1 style="font-size: 20px; margin-bottom: 12px; color: #0f172a;">${escapeHtml(product.name_ar)}</h1>`,
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `    <p style="font-size: 18px; font-weight: bold; color: #b45309; margin: 8px 0;">${escapeHtml(formattedPrice)}</p>`,
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `    <p style="font-size: 14px; color: #475569; line-height: 1.6;">${escapeHtml(desc)}</p>`,
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `    <img src="${safeImageUrl}" alt="${escapeHtml(product.name_ar)}" style="max-width: 100%; height: auto; border-radius: 16px; margin: 20px 0; border: 1px solid #e2e8f0;" />`,
    '    <div style="margin-top: 20px;">',
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
    `      <a href="${safeCanonicalUrl}" style="display: inline-block; background: #f59e0b; color: #000; font-weight: bold; text-decoration: none; padding: 12px 28px; border-radius: 14px;">فتح المنتج في متجر جو ستور</a>`,
    '    </div>',
    '  </div>',
    '</body>',
    '</html>'
  ].join('\n');

  return res.status(200).send(html);
}
