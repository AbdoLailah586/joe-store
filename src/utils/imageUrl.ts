/**
 * Utility functions for normalizing, sanitizing, and optimizing product image URLs.
 */

export type ImageVariant = 'thumb' | 'card' | 'detail' | 'hero';

const SAFE_RASTER_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/=\s]+$/i;

export function normalizeProductImage(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '/product-placeholder.svg';
  let url = raw.trim();
  if (!url || /[\u0000-\u001f\u007f]/.test(url)) return '/product-placeholder.svg';

  // Reject dangerous active-content schemes (javascript:, vbscript:, data:image/svg+xml, data:text/html)
  if (/^(javascript|vbscript):/i.test(url)) return '/product-placeholder.svg';

  // Strip trailing slashes (e.g., 'image.png/' -> 'image.png')
  url = url.replace(/\/+$/, '');

  if (/^data:/i.test(url)) {
    return SAFE_RASTER_DATA_IMAGE_RE.test(url) ? url : '/product-placeholder.svg';
  }

  if (/^blob:/i.test(url)) {
    return url;
  }

  if (/^https?:/i.test(url)) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
    } catch {}
    return '/product-placeholder.svg';
  }

  // Ensure single leading slash for relative asset paths (block protocol-relative //evil.com)
  if (url.startsWith('//')) return '/product-placeholder.svg';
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

export interface CompressedImageResult {
  blob: Blob;
  contentType: string;
  width: number;
  height: number;
}

export interface ImageCompressionOptions {
  maxDimension?: number;
  quality?: number;
  targetMaxBytes?: number;
}

export interface PresignedMediaUploadTicket {
  configured: boolean;
  uploadUrl?: string;
  publicUrl?: string;
  key?: string;
  method?: 'PUT';
  headers?: Record<string, string>;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') {
      reject(new Error('FileReader unavailable'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('فشل قراءة الصورة المضغوطة'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(blob);
  });
}

function encodeCanvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      try {
        canvas.toBlob((b) => resolve(b), mime, quality);
        return;
      } catch {}
    }
    try {
      const url = canvas.toDataURL(mime, quality);
      const match = /^data:([^;]+);base64,(.+)$/.exec(url);
      if (!match) { resolve(null); return; }
      const raw = atob(match[2]);
      const arr = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
      resolve(new Blob([arr], { type: match[1] }));
    } catch {
      resolve(null);
    }
  });
}

function drawScaledImage(img: HTMLImageElement, maxDim: number, fillWhite: boolean): { canvas: HTMLCanvasElement; width: number; height: number } | null {
  let { width, height } = img;
  if (!width || !height) return null;
  if (width > height) {
    if (width > maxDim) {
      height = Math.max(1, Math.round((height * maxDim) / width));
      width = maxDim;
    }
  } else if (height > maxDim) {
    width = Math.max(1, Math.round((width * maxDim) / height));
    height = maxDim;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  if (fillWhite) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(img, 0, 0, width, height);
  return { canvas, width, height };
}

/**
 * Aggressively compresses any image file on the client using adaptive WebP encoding:
 * downscales to maxDimension (default 760px) and steps quality to target <= ~35 KB
 * while keeping crisp product clarity.
 */
export async function compressImageToBlob(
  file: File,
  options: ImageCompressionOptions = {}
): Promise<CompressedImageResult> {
  const maxDimension = Math.max(240, Math.min(2000, Math.round(options.maxDimension ?? 760)));
  const initialQuality = Math.max(0.3, Math.min(0.95, options.quality ?? 0.78));
  const targetMaxBytes = Math.max(8 * 1024, Math.round(options.targetMaxBytes ?? 35 * 1024));

  if (typeof window === 'undefined' || typeof FileReader === 'undefined') {
    throw new Error('Browser environment required for image processing');
  }

  const dataUrl = await blobToDataUrl(file);
  if (typeof Image === 'undefined') {
    return {
      blob: file,
      contentType: file.type || 'image/webp',
      width: maxDimension,
      height: maxDimension
    };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onerror = () => reject(new Error('تعذر تحميل بيانات الصورة'));
    el.onload = () => resolve(el);
    el.src = dataUrl;
  });

  if (
    img.width <= maxDimension &&
    img.height <= maxDimension &&
    file.size <= targetMaxBytes &&
    file.type === 'image/webp'
  ) {
    return { blob: file, contentType: 'image/webp', width: img.width, height: img.height };
  }

  let best: CompressedImageResult | null = null;
  const passes = [
    { dim: maxDimension, qualities: Array.from(new Set([initialQuality, 0.64, 0.52, 0.42])) },
    ...(maxDimension > 580 ? [{ dim: 580, qualities: [0.56, 0.45] }] : [])
  ];

  for (const pass of passes) {
    const webpDraw = drawScaledImage(img, pass.dim, false);
    if (!webpDraw) break;
    for (const q of pass.qualities) {
      let candidate = await encodeCanvasToBlob(webpDraw.canvas, 'image/webp', q);
      let mime = candidate?.type === 'image/webp' ? 'image/webp' : '';
      if (!candidate || !mime) {
        const jpgDraw = drawScaledImage(img, pass.dim, true);
        if (jpgDraw) {
          candidate = await encodeCanvasToBlob(jpgDraw.canvas, 'image/jpeg', q);
          mime = candidate?.type || 'image/jpeg';
        }
      }
      if (!candidate || candidate.size <= 0) continue;
      if (!best || candidate.size < best.blob.size) {
        best = {
          blob: candidate,
          contentType: mime || 'image/webp',
          width: webpDraw.width,
          height: webpDraw.height
        };
      }
      if (candidate.size <= targetMaxBytes) {
        return best;
      }
    }
  }

  if (best && best.blob.size < file.size) return best;
  return {
    blob: file,
    contentType: file.type || 'image/jpeg',
    width: img.width,
    height: img.height
  };
}

/**
 * Optimizes an uploaded image file on the client side into a compact WebP Data URL.
 */
export async function compressImageFile(file: File, maxDimension = 760, quality = 0.78): Promise<string> {
  try {
    const result = await compressImageToBlob(file, { maxDimension, quality });
    return await blobToDataUrl(result.blob);
  } catch {
    return await blobToDataUrl(file);
  }
}

/**
 * Compresses the image in the browser to ~20-35 KB WebP, requests an admin presigned PUT URL,
 * and uploads directly to cloud Object Storage (bypassing Vercel transfer limits completely).
 */
export async function uploadOptimizedImage(
  file: File,
  requestUploadUrl: (params: { folder?: string; contentType: string }) => Promise<PresignedMediaUploadTicket>,
  options: ImageCompressionOptions & { folder?: string } = {}
): Promise<{ url: string; source: 'cloud' | 'inline'; sizeBytes: number }> {
  const compressed = await compressImageToBlob(file, options);
  const ticket = await requestUploadUrl({
    folder: options.folder || 'products',
    contentType: compressed.contentType
  });

  if (ticket?.configured && ticket.uploadUrl && ticket.publicUrl) {
    let lastStatus = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(ticket.uploadUrl, {
          method: ticket.method || 'PUT',
          headers: ticket.headers || { 'Content-Type': compressed.contentType },
          body: compressed.blob
        });
        lastStatus = res.status;
        if (res.ok) {
          return {
            url: ticket.publicUrl,
            source: 'cloud',
            sizeBytes: compressed.blob.size
          };
        }
        if (res.status < 500) break;
      } catch {
        // Retry once on transient network error
      }
    }
    throw new Error(`تعذر رفع الصورة إلى التخزين السحابي (HTTP ${lastStatus || 'network'})`);
  }

  return {
    url: await blobToDataUrl(compressed.blob),
    source: 'inline',
    sizeBytes: compressed.blob.size
  };
}
