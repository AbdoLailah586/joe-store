/**
 * Utility functions for normalizing, sanitizing, and optimizing product image URLs.
 */

export type ImageVariant = 'thumb' | 'card' | 'detail' | 'hero';

export function normalizeProductImage(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '/product-placeholder.svg';
  let url = raw.trim();
  if (!url) return '/product-placeholder.svg';

  // Strip trailing slashes (e.g., 'image.png/' -> 'image.png')
  url = url.replace(/\/+$/, '');

  // Keep absolute web URLs, data URIs, and object URLs as-is
  if (/^(https?:|data:|blob:)/i.test(url)) {
    return url;
  }

  // Ensure single leading slash for relative asset paths
  url = '/' + url.replace(/^\/+/, '');

  return url;
}

export function normalizeProductImages(images: (string | undefined | null)[] | undefined | null): string[] {
  if (!images || !Array.isArray(images)) return [];
  return images
    .map(normalizeProductImage)
    .filter(url => url && url !== '/product-placeholder.svg');
}

/**
 * Returns the fastest CDN-ready URL for a given display slot:
 * - 'thumb' / 'card': 420px WebP thumbnail under /product-images/thumbs/
 * - 'detail' / 'hero': 960px/1280px WebP under /product-images/opt/ (or native .webp)
 * - Supported third-party CDNs (Shopify, Wix) receive explicit resize/WebP params.
 */
export function getOptimizedImageUrl(
  raw: string | undefined | null,
  variant: ImageVariant = 'card',
): string {
  const url = normalizeProductImage(raw);
  if (
    url === '/product-placeholder.svg' ||
    url.startsWith('data:') ||
    url.startsWith('blob:')
  ) {
    return url;
  }

  if (url.startsWith('/product-images/')) {
    const rest = url.slice('/product-images/'.length);
    const [cleanRel, query] = rest.split('?');
    if (
      !cleanRel ||
      cleanRel.includes('/') ||
      /\.svg$/i.test(cleanRel) ||
      !/\.(jpe?g|png|webp|avif)$/i.test(cleanRel)
    ) {
      return url;
    }
    const suffix = query ? `?${query}` : '';
    if (variant === 'thumb' || variant === 'card') {
      return `/product-images/thumbs/${cleanRel}.webp${suffix}`;
    }
    if (/\.webp$/i.test(cleanRel)) {
      return `/product-images/${cleanRel}${suffix}`;
    }
    return `/product-images/opt/${cleanRel}.webp${suffix}`;
  }

  if (/^https?:\/\//i.test(url)) {
    try {
      const parsed = new URL(url);
      const targetWidth = variant === 'thumb' || variant === 'card' ? 420 : 960;
      if (parsed.hostname === 'cdn.shopify.com') {
        parsed.searchParams.set('width', String(targetWidth));
        return parsed.toString();
      }
      if (
        parsed.hostname === 'static.wixstatic.com' &&
        parsed.pathname.startsWith('/media/') &&
        !parsed.pathname.includes('/v1/')
      ) {
        const cleanPath = parsed.pathname.replace(/\/+$/, '');
        parsed.pathname = `${cleanPath}/v1/fit/w_${targetWidth},h_${targetWidth},q_80/file.webp`;
        return parsed.toString();
      }
    } catch {}
  }

  return url;
}

/**
 * Resolves the next fallback URL when an optimized image fails to load:
 * first tries the original normalized URL if different, then the SVG placeholder.
 */
export function getImageFallbackUrl(
  currentSrc: string,
  raw: string | undefined | null,
): string {
  const original = normalizeProductImage(raw);
  if (
    original &&
    original !== '/product-placeholder.svg' &&
    currentSrc !== original &&
    !currentSrc.endsWith(original)
  ) {
    return original;
  }
  return '/product-placeholder.svg';
}

/**
 * Optimizes an uploaded image file on the client side:
 * Resizes large photos to maxDimension (default 1000px) and compresses to lightweight WebP Data URL.
 */
export async function compressImageFile(file: File, maxDimension = 1000, quality = 0.8): Promise<string> {
  return new Promise((resolve, reject) => {
    // If not in a browser environment or FileReader unavailable, fallback
    if (typeof window === 'undefined' || typeof FileReader === 'undefined') {
      reject(new Error('Browser environment required for image processing'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('فشل قراءة ملف الصورة'));
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      if (!dataUrl) {
        reject(new Error('لم يتم قراءة بيانات الصورة'));
        return;
      }

      // Check if image constructor is available (browser)
      if (typeof Image === 'undefined') {
        resolve(dataUrl);
        return;
      }

      const img = new Image();
      img.onerror = () => resolve(dataUrl); // fallback to raw data URL
      img.onload = () => {
        try {
          let { width, height } = img;
          if (
            width <= maxDimension &&
            height <= maxDimension &&
            file.size < 45 * 1024 &&
            file.type === 'image/webp'
          ) {
            // Already small optimized WebP
            resolve(dataUrl);
            return;
          }

          // Calculate scaled dimensions
          if (width > height) {
            if (width > maxDimension) {
              height = Math.round((height * maxDimension) / width);
              width = maxDimension;
            }
          } else {
            if (height > maxDimension) {
              width = Math.round((width * maxDimension) / height);
              height = maxDimension;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(dataUrl);
            return;
          }

          // Draw and compress
          ctx.drawImage(img, 0, 0, width, height);

          // Export as lightweight WebP when supported, fallback to JPEG
          let compressed = '';
          try {
            compressed = canvas.toDataURL('image/webp', quality);
          } catch {}
          if (!compressed || !compressed.startsWith('data:image/webp')) {
            const fallbackMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
            compressed = canvas.toDataURL(fallbackMime, quality);
          }
          resolve(compressed);
        } catch {
          resolve(dataUrl);
        }
      };
      img.src = dataUrl;
    };

    reader.readAsDataURL(file);
  });
}
