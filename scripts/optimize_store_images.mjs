import { neon } from '@neondatabase/serverless';
import sharp from 'sharp';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PRODUCT_IMAGES_DIR = path.resolve('public/product-images');
const THUMBS_DIR = path.join(PRODUCT_IMAGES_DIR, 'thumbs');
const OPT_DIR = path.join(PRODUCT_IMAGES_DIR, 'opt');

function loadDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL.trim();
  if (fs.existsSync('.env')) {
    const env = fs.readFileSync('.env', 'utf8');
    const match = env.match(/^DATABASE_URL=([^\r\n]+)/m);
    if (match) return match[1].trim().replace(/^['"]|['"]$/g, '');
  }
  return '';
}

function isExternalHttpUrl(val) {
  return typeof val === 'string' && /^https?:\/\//i.test(val.trim());
}

function toFastFetchUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname === 'cdn.shopify.com') {
      parsed.searchParams.set('width', '1000');
      return parsed.toString();
    }
    if (
      parsed.hostname === 'static.wixstatic.com' &&
      parsed.pathname.startsWith('/media/') &&
      !parsed.pathname.includes('/v1/')
    ) {
      parsed.pathname = `${parsed.pathname.replace(/\/+$/, '')}/v1/fit/w_1000,h_1000,q_85/file.webp`;
      return parsed.toString();
    }
  } catch {}
  return rawUrl;
}

async function fetchImageBuffer(url, attempt = 1) {
  const targetUrl = attempt === 1 ? toFastFetchUrl(url) : url;
  const controller = new AbortController();
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('Fetch timeout (8s)'));
    }, 8000);
  });
  try {
    let origin = '';
    try {
      origin = new URL(url).origin + '/';
    } catch {}
    const res = await Promise.race([
      fetch(targetUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          ...(origin ? { Referer: origin } : {}),
        },
      }),
      timeoutPromise,
    ]);
    if (!res.ok) {
      await res.body?.cancel?.().catch(() => {});
      throw new Error(`HTTP ${res.status}`);
    }
    const arrayBuf = await Promise.race([res.arrayBuffer(), timeoutPromise]);
    const buf = Buffer.from(arrayBuf);
    if (buf.length < 100) throw new Error('Empty or invalid response body');
    const meta = await sharp(buf, { failOn: 'none' }).metadata();
    if (!meta.width || !meta.height) throw new Error('Unreadable image dimensions');
    return buf;
  } catch (err) {
    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 250));
      return fetchImageBuffer(url, attempt + 1);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, worker));
  return results;
}

async function localizeExternalImages(sql) {
  const products = await sql`SELECT id, images, specs FROM products`;
  const [settingsRow] = await sql`SELECT id, settings FROM store_settings WHERE id = 'main' LIMIT 1`;

  const externalUrls = new Set();
  for (const p of products) {
    if (Array.isArray(p.images)) {
      for (const img of p.images) if (isExternalHttpUrl(img)) externalUrls.add(img.trim());
    }
    const pd = p.specs?.__product_data;
    if (Array.isArray(pd?.recorded_images)) {
      for (const img of pd.recorded_images) if (isExternalHttpUrl(img)) externalUrls.add(img.trim());
    }
    if (Array.isArray(pd?.feature_banners)) {
      for (const b of pd.feature_banners) {
        if (isExternalHttpUrl(b?.image_url)) externalUrls.add(b.image_url.trim());
      }
    }
  }

  const settings = settingsRow?.settings || {};
  for (const s of settings.hero_slides || []) {
    if (isExternalHttpUrl(s?.image)) externalUrls.add(s.image.trim());
  }
  for (const c of settings.custom_categories || []) {
    if (isExternalHttpUrl(c?.image)) externalUrls.add(c.image.trim());
  }

  const urlList = [...externalUrls];
  console.log(`🌐 Found ${urlList.length} unique external image URLs to localize.`);

  const urlMap = new Map();
  const failures = [];
  let downloaded = 0;
  let reused = 0;
  let bytesIn = 0;
  let bytesOut = 0;

  let doneCount = 0;

  await runPool(urlList, 20, async (url) => {
    const hash = crypto.createHash('sha1').update(url).digest('hex').slice(0, 16);
    const filename = `ext-${hash}.webp`;
    const localRel = `/product-images/${filename}`;
    const mainDest = path.join(PRODUCT_IMAGES_DIR, filename);
    const thumbDest = path.join(THUMBS_DIR, `${filename}.webp`);

    if (fs.existsSync(mainDest) && fs.statSync(mainDest).size > 100 && fs.existsSync(thumbDest) && fs.statSync(thumbDest).size > 100) {
      urlMap.set(url, localRel);
      reused++;
      doneCount++;
      if (doneCount % 100 === 0 || doneCount === urlList.length) {
        console.log(`  ... external progress ${doneCount}/${urlList.length} (dl=${downloaded}, reused=${reused}, fail=${failures.length})`);
      }
      return;
    }

    try {
      const rawBuf = await fetchImageBuffer(url);
      bytesIn += rawBuf.length;
      const [mainBuf, thumbBuf] = await Promise.all([
        sharp(rawBuf, { failOn: 'none' })
          .rotate()
          .resize({ width: 960, height: 960, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 80, effort: 4 })
          .toBuffer(),
        sharp(rawBuf, { failOn: 'none' })
          .rotate()
          .resize({ width: 420, height: 420, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 74, effort: 4 })
          .toBuffer(),
      ]);
      fs.writeFileSync(mainDest, mainBuf);
      fs.writeFileSync(thumbDest, thumbBuf);
      bytesOut += mainBuf.length + thumbBuf.length;
      urlMap.set(url, localRel);
      downloaded++;
    } catch (err) {
      failures.push({ url, error: err?.message || String(err) });
    } finally {
      doneCount++;
      if (doneCount % 100 === 0 || doneCount === urlList.length) {
        console.log(`  ... external progress ${doneCount}/${urlList.length} (dl=${downloaded}, reused=${reused}, fail=${failures.length})`);
      }
    }
  });

  console.log(`✅ Localized external images: ${downloaded} downloaded (${(bytesIn / 1048576).toFixed(2)} MB -> ${(bytesOut / 1048576).toFixed(2)} MB), ${reused} reused, ${failures.length} failed.`);
  if (failures.length > 0) {
    console.warn('⚠️ Failed external URLs:', failures.slice(0, 15));
  }

  const updates = [];
  for (const p of products) {
    let changed = false;
    const nextImages = Array.isArray(p.images)
      ? p.images.map((img) => {
          const k = typeof img === 'string' ? img.trim() : img;
          if (typeof k === 'string' && urlMap.has(k)) {
            changed = true;
            return urlMap.get(k);
          }
          return img;
        })
      : p.images;

    const specs = p.specs && typeof p.specs === 'object' ? { ...p.specs } : {};
    const pd = specs.__product_data && typeof specs.__product_data === 'object' ? { ...specs.__product_data } : null;
    if (pd) {
      if (Array.isArray(pd.recorded_images)) {
        const nextRec = pd.recorded_images.map((img) => {
          const k = typeof img === 'string' ? img.trim() : img;
          if (typeof k === 'string' && urlMap.has(k)) {
            changed = true;
            return urlMap.get(k);
          }
          return img;
        });
        pd.recorded_images = nextRec;
      }
      if (Array.isArray(pd.feature_banners)) {
        pd.feature_banners = pd.feature_banners.map((b) => {
          const k = typeof b?.image_url === 'string' ? b.image_url.trim() : '';
          if (k && urlMap.has(k)) {
            changed = true;
            return { ...b, image_url: urlMap.get(k) };
          }
          return b;
        });
      }
      specs.__product_data = pd;
    }

    if (changed) {
      updates.push({ id: p.id, nextImages, specs });
    }
  }

  await runPool(updates, 8, async (u) => {
    await sql`
      UPDATE products
      SET images = ${JSON.stringify(u.nextImages)}::jsonb,
          specs = ${JSON.stringify(u.specs)}::jsonb,
          updated_at = NOW()
      WHERE id = ${u.id};
    `;
  });
  const updatedProducts = updates.length;

  if (settingsRow?.settings) {
    let settingsChanged = false;
    const nextSettings = { ...settingsRow.settings };
    if (Array.isArray(nextSettings.hero_slides)) {
      nextSettings.hero_slides = nextSettings.hero_slides.map((s) => {
        const k = typeof s?.image === 'string' ? s.image.trim() : '';
        if (k && urlMap.has(k)) {
          settingsChanged = true;
          return { ...s, image: urlMap.get(k) };
        }
        return s;
      });
    }
    if (Array.isArray(nextSettings.custom_categories)) {
      nextSettings.custom_categories = nextSettings.custom_categories.map((c) => {
        const k = typeof c?.image === 'string' ? c.image.trim() : '';
        if (k && urlMap.has(k)) {
          settingsChanged = true;
          return { ...c, image: urlMap.get(k) };
        }
        return c;
      });
    }
    if (settingsChanged) {
      await sql`UPDATE store_settings SET settings = ${JSON.stringify(nextSettings)}::jsonb, updated_at = NOW() WHERE id = 'main';`;
      console.log('✅ Updated store_settings with localized image paths.');
    }
  }

  console.log(`✅ Updated ${updatedProducts} product rows in Neon Postgres.`);
}

async function optimizeLocalProductImages() {
  const entries = fs.readdirSync(PRODUCT_IMAGES_DIR, { withFileTypes: true });
  const files = entries
    .filter((e) => e.isFile() && /\.(jpe?g|png|webp|avif)$/i.test(e.name))
    .map((e) => e.name);

  let origBeforeBytes = 0;
  let origAfterBytes = 0;
  let thumbsBytes = 0;
  let optBytes = 0;
  let optimizedOriginals = 0;
  let thumbsGenerated = 0;
  let optGenerated = 0;
  let errors = 0;

  await runPool(files, 8, async (file) => {
    const srcPath = path.join(PRODUCT_IMAGES_DIR, file);
    const thumbPath = path.join(THUMBS_DIR, `${file}.webp`);
    const isWebp = /\.webp$/i.test(file);
    const optPath = path.join(OPT_DIR, `${file}.webp`);

    try {
      const origBuf = fs.readFileSync(srcPath);
      origBeforeBytes += origBuf.length;
      const meta = await sharp(origBuf, { failOn: 'none' }).metadata();
      const isWideBanner = (meta.width || 0) >= 1200 && (meta.width || 0) / Math.max(1, meta.height || 1) >= 1.4;
      const targetMaxW = isWideBanner ? 1280 : 960;
      const targetMaxH = 960;
      const needsResize = (meta.width || 0) > targetMaxW || (meta.height || 0) > targetMaxH;

      // 1. Optimize original file in-place (preserving exact filename/extension)
      let workingBuf = origBuf;
      if (needsResize || origBuf.length > 55 * 1024) {
        let pipe = sharp(origBuf, { failOn: 'none' }).rotate();
        if (needsResize) {
          pipe = pipe.resize({ width: targetMaxW, height: targetMaxH, fit: 'inside', withoutEnlargement: true });
        }
        let encoded = null;
        if (/\.jpe?g$/i.test(file)) {
          encoded = await pipe.jpeg({ quality: 80, mozjpeg: true, progressive: true }).toBuffer();
        } else if (/\.png$/i.test(file)) {
          try {
            encoded = await pipe.png({ compressionLevel: 9, palette: true, quality: 85, effort: 8 }).toBuffer();
          } catch {
            encoded = await pipe.png({ compressionLevel: 9 }).toBuffer();
          }
        } else if (isWebp) {
          encoded = await pipe.webp({ quality: 80, effort: 5 }).toBuffer();
        } else if (/\.avif$/i.test(file)) {
          encoded = await pipe.avif({ quality: 65, effort: 4 }).toBuffer();
        }
        if (encoded && encoded.length > 0 && (needsResize || encoded.length < origBuf.length * 0.96)) {
          if (encoded.length < origBuf.length) {
            fs.writeFileSync(srcPath, encoded);
            workingBuf = encoded;
            optimizedOriginals++;
          }
        }
      }
      origAfterBytes += workingBuf.length;

      // 2. Generate 420x420 WebP thumbnail
      if (!fs.existsSync(thumbPath) || fs.statSync(thumbPath).size === 0 || fs.statSync(srcPath).mtimeMs > fs.statSync(thumbPath).mtimeMs) {
        const tBuf = await sharp(workingBuf, { failOn: 'none' })
          .rotate()
          .resize({ width: 420, height: 420, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 74, effort: 5 })
          .toBuffer();
        fs.writeFileSync(thumbPath, tBuf);
        thumbsGenerated++;
      }
      thumbsBytes += fs.statSync(thumbPath).size;

      // 3. Generate 960x960 (or 1280x960 banner) WebP detail/hero version for non-WebP originals
      if (!isWebp) {
        if (!fs.existsSync(optPath) || fs.statSync(optPath).size === 0 || fs.statSync(srcPath).mtimeMs > fs.statSync(optPath).mtimeMs) {
          const oBuf = await sharp(workingBuf, { failOn: 'none' })
            .rotate()
            .resize({ width: targetMaxW, height: targetMaxH, fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 80, effort: 5 })
            .toBuffer();
          fs.writeFileSync(optPath, oBuf);
          optGenerated++;
        }
        optBytes += fs.statSync(optPath).size;
      }
    } catch (err) {
      errors++;
      console.warn(`⚠️ Failed optimizing ${file}:`, err?.message || err);
    }
  });

  console.log(JSON.stringify({
    totalLocalFiles: files.length,
    optimizedOriginals,
    thumbsGenerated,
    optGenerated,
    errors,
    origBeforeMB: +(origBeforeBytes / 1048576).toFixed(2),
    origAfterMB: +(origAfterBytes / 1048576).toFixed(2),
    thumbsTotalMB: +(thumbsBytes / 1048576).toFixed(2),
    optTotalMB: +(optBytes / 1048576).toFixed(2),
    combinedProductImagesMB: +((origAfterBytes + thumbsBytes + optBytes) / 1048576).toFixed(2)
  }, null, 2));
}

async function optimizeRootBrandingAssets() {
  const logoSrc = fs.existsSync('public/logo.png') ? 'public/logo.png' : 'public/logo.webp';
  if (fs.existsSync(logoSrc)) {
    const smBuf = await sharp(logoSrc)
      .resize({ width: 128, height: 136, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85, effort: 6 })
      .toBuffer();
    fs.writeFileSync('public/logo-sm.webp', smBuf);
    console.log(`✅ Generated public/logo-sm.webp (${(smBuf.length / 1024).toFixed(1)} KB)`);
  }

  const wmSrc = fs.existsSync('public/logo-watermark.png') ? 'public/logo-watermark.png' : 'public/logo-watermark.webp';
  if (fs.existsSync(wmSrc)) {
    const wmSmBuf = await sharp(wmSrc)
      .resize({ width: 96, height: 102, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80, effort: 6 })
      .toBuffer();
    fs.writeFileSync('public/logo-watermark-sm.webp', wmSmBuf);
    console.log(`✅ Generated public/logo-watermark-sm.webp (${(wmSmBuf.length / 1024).toFixed(1)} KB)`);
  }

  const inPlaceTargets = [
    { file: 'public/logo-og.jpg', fn: (p) => p.jpeg({ quality: 82, mozjpeg: true, progressive: true }) },
    { file: 'public/logo.webp', fn: (p) => p.resize({ width: 320, height: 340, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82, effort: 6 }) },
    { file: 'public/logo-watermark.webp', fn: (p) => p.resize({ width: 160, height: 170, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80, effort: 6 }) },
    { file: 'public/logo.png', fn: (p) => p.resize({ width: 320, height: 340, fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9, palette: true, quality: 85 }) },
    { file: 'public/logo-icon.png', fn: (p) => p.resize({ width: 192, height: 192, fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9, palette: true, quality: 85 }) },
    { file: 'public/pwa/icon-192.png', fn: (p) => p.png({ compressionLevel: 9, palette: true, quality: 85 }) },
    { file: 'public/pwa/icon-512.png', fn: (p) => p.png({ compressionLevel: 9, palette: true, quality: 85 }) },
  ];

  for (const t of inPlaceTargets) {
    if (!fs.existsSync(t.file)) continue;
    try {
      const orig = fs.readFileSync(t.file);
      const out = await t.fn(sharp(orig)).toBuffer();
      if (out.length < orig.length) {
        fs.writeFileSync(t.file, out);
        console.log(`✅ Compressed ${t.file}: ${(orig.length / 1024).toFixed(1)} KB -> ${(out.length / 1024).toFixed(1)} KB`);
      }
    } catch (err) {
      console.warn(`⚠️ Skipped ${t.file}:`, err?.message || err);
    }
  }
}

async function main() {
  fs.mkdirSync(PRODUCT_IMAGES_DIR, { recursive: true });
  fs.mkdirSync(THUMBS_DIR, { recursive: true });
  fs.mkdirSync(OPT_DIR, { recursive: true });

  const skipDb = process.argv.includes('--local-only');
  const dbUrl = loadDatabaseUrl();
  if (!skipDb && dbUrl) {
    const sql = neon(dbUrl);
    await localizeExternalImages(sql);
  } else if (!skipDb) {
    console.warn('⚠️ DATABASE_URL not found; skipping external image localization.');
  }

  await optimizeLocalProductImages();
  await optimizeRootBrandingAssets();
}

main().catch((err) => {
  console.error('❌ optimize_store_images failed:', err);
  process.exit(1);
});
