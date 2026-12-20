#!/usr/bin/env python3
"""
Scrape the exact individual direct product URLs requested for immediate insertion
into JOE Store's live `products` table, capturing ALL gallery images, specs,
descriptions, brands, categories, and prices.
"""

import html as html_lib
import json
import os
import re
import sys
import time
from urllib.parse import unquote, urljoin, urlparse

import requests
from bs4 import BeautifulSoup

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(SCRIPT_DIR)
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

from scrape_suppliers import clean_text, dedupe_urls, fetch_with_retry, parse_html_bullets_and_specs  # noqa: E402
from scrape_batch2 import map_batch2_category, normalize_brand  # noqa: E402

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
    "Accept-Language": "ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7",
}

DIRECT_PRODUCT_URLS = [
    "https://ma.oraimo.com/ar/product/oraimo-powergan-251-25w-gan-fast-mini-charger-ocw-5251e-black",
    "https://cm.oraimo.com/en/product/oraimo-powercube-201-eu-type-plug-pd3.0-and-qc3.0-compatible-charger-kit-ocw-5203e",
    "https://targetstoreg.com/products/dadu-dc-299c-25w-pd-adapter-super-fast-charger-5a-usb-c-cable?srsltid=AY6E962an4osquLYSiE0q7-eDn2M6FWL2YcmFRejquwzNLQyb5UkIHZG",
    "https://www.elshennawy.com/index.php?route=product/product&product_id=2247&srsltid=AY6E960KJXIXrpiGsrBwRK9pzZIj6cOQ0C0UYKg_wZevV49tMlqRYt_b",
    "https://kimostore.net/products/x-scoot-xs-711-clip-on-type-c-earphone-black?srsltid=AY6E961pk2MKlrqyRwryy-sKI7LbqF3uCfIsE2pGKmdO1PB7wnzfedJR",
    "https://vontx.com/products/anker-zolo-20w-charger-usb-c-cable?srsltid=AY6E962WW9f1cMeWb5-IsYMOnvAjQFbLS1cg0YFfABIYC_xuQ4UzCqAw&variant=48821268906182",
    "https://www.3rafoty.com/product/x-scoot-ch-266-45w-super-fast-gan-charger-with-cable-type-c-pd-25w-usb-20w/",
    "https://kimostore.net/products/earldom-eh210-bicycle-motorcycle-phone-holder?srsltid=AY6E963OL0jD7Km5BXvslfxc1GzsUFGWRYDANtnR3nJ_F-nXyesDkM8H",
    "https://juomla.net/en/products/%D8%A7%D8%B3%D8%AA%D8%A7%D9%86%D8%AF-%D9%85%D9%83%D8%AA%D8%A8-%D9%85%D8%B9%D8%AF%D9%86-xscoot-xs807?srsltid=AY6E962nG8pMq2HvPEw7PpIRSFB_k-i4aNMkBcp_RlhggR0qdxWT6IpZ",
    "https://gelius.ua/en/p/holder-xo-c143-desktop-white/?srsltid=AY6E963yS7_gKNiexjQGPWsBQrqTiTr4A_ZHTBUCzKcTN0nRw8dlKHWW",
    "https://hardwaremarket.net/product/earldom-eh161-adjustable-foldable-smartphone-stand-made-from-durable-polypropylene-multi-angle-viewing-for-desk-compatible-with-all-smartphones-and-tablets/",
    "https://handasia.net/ar/plokama-pk-400s-softbox.html",
    "https://three-egypt.com/products/x-scoot-magnetic-suction-cup-holder-xs-812?srsltid=AY6E96268EwYvwrkh1wjGgipdNuaJxHHGXw841lHYNxo9x7FNZ17ihqT",
    "https://three-egypt.com/products/lito-magnetic-power-bank-5000mah-lp08?variant=52101213258040",
    "https://makerselectronics.com/product/plokama-cx-60-neck-bracket-for-sport/?srsltid=AY6E960IiuTTJ0jwgbg848jN9lXUbv9ns1OIVvRPooEoRsHFxWH09JRq",
    "https://www.raneen.com/ar/ran-m5ns5qr-conf?srsltid=AY6E960zvMolv_l3tSn6pzKDbUW78xSznrmjBiaPtApRpl6PQkzYDzrL",
]


def make_live_product_id(url: str, sku: str = "") -> str:
    parsed = urlparse(url)
    slug = unquote(parsed.path.rstrip("/").split("/")[-1] or sku or "item")
    slug = re.sub(r"[^a-z0-9-]+", "-", slug.lower()).strip("-")
    if parsed.query and "product_id=" in parsed.query:
        m = re.search(r"product_id=(\d+)", parsed.query)
        if m:
            slug = f"oc-{m.group(1)}"
    if not slug:
        import hashlib
        slug = hashlib.sha256(url.encode("utf-8")).hexdigest()[:10]
    dom_tag = re.sub(r"[^a-z0-9]", "", parsed.netloc.replace("www.", "").split(".")[0].lower())[:12]
    return f"prod-{dom_tag}-{slug[:55]}"[:90].strip("-")


def shopify_get_json(sess: requests.Session, url: str) -> dict | None:
    for attempt in range(4):
        r = sess.get(url, timeout=25)
        if r.status_code == 429:
            wait = int(float(r.headers.get("Retry-After", 60) or 60)) + 3 + (attempt * 3)
            print(f"    [429] Shopify rate limit on {url[:60]}, waiting {wait}s...")
            time.sleep(min(wait, 75))
            continue
        if r.status_code == 200:
            try:
                return r.json()
            except Exception:
                return None
        return None
    return None


def parse_oraimo_product(sess: requests.Session, url: str) -> dict | None:
    r = fetch_with_retry(sess, url, timeout=25)
    if not r or not r.ok:
        return None
    soup = BeautifulSoup(r.text, "html.parser")
    ld = None
    for sc in soup.select('script[type="application/ld+json"]'):
        try:
            obj = json.loads(sc.string or "{}")
            if obj.get("@type") == "Product":
                ld = obj
                break
        except Exception:
            pass

    h1 = soup.select_one("h1")
    title = clean_text(h1.get_text(" ", strip=True) if h1 else (ld or {}).get("name") or "", 300)
    sku = clean_text(str((ld or {}).get("sku") or ""), 80)

    def clean_oraimo_img(u: str) -> str:
        u = u.strip()
        if u.startswith("/"):
            u = "https://cdn-img.oraimo.com/" + u.lstrip("/")
        return re.sub(r"https://cdn-img\.oraimo\.com/fit-in/\d+x\d+/", "https://cdn-img.oraimo.com/", u)

    raw_imgs: list[str] = []
    # Match exact gallery assets matching this product SKU/code if available
    products_var = []
    m_p = re.search(r"var\s+PRODUCTS\s*=\s*(\[.*?\]);", r.text, re.S)
    if m_p:
        try:
            products_var = json.loads(m_p.group(1))
        except Exception:
            pass
    for img in soup.select(".goods-swiper img"):
        src = img.get("data-src") or img.get("src") or ""
        if src:
            raw_imgs.append(clean_oraimo_img(src))
    for pv in products_var:
        if pv.get("main_image"):
            raw_imgs.append(clean_oraimo_img(str(pv["main_image"])))
    if ld and ld.get("image"):
        ld_img = ld["image"]
        if isinstance(ld_img, list):
            raw_imgs.extend([clean_oraimo_img(str(x)) for x in ld_img])
        else:
            raw_imgs.append(clean_oraimo_img(str(ld_img)))
    # Also include matching SKU gallery CDN images from HTML (`OCW-5251E` / `OCW-5203`)
    model_prefix = sku.split("-")[0] + "-" + sku.split("-")[1][:4] if "-" in sku and len(sku.split("-")) > 1 else ""
    if model_prefix:
        for m_url in re.findall(r'https://cdn-img\.oraimo\.com/[^\s"\'<>\\]+?\.(?:jpg|jpeg|png|webp)', r.text, re.I):
            if model_prefix.lower() in m_url.lower():
                raw_imgs.append(clean_oraimo_img(m_url))
    for bimg in soup.select(".goods-desc-content img"):
        bsrc = bimg.get("data-src") or bimg.get("src") or ""
        if bsrc:
            raw_imgs.append(clean_oraimo_img(bsrc))

    images = dedupe_urls(raw_imgs)[:15]
    offers = (ld or {}).get("offers") if isinstance((ld or {}).get("offers"), dict) else {}
    orig_currency = str(offers.get("priceCurrency") or ("MAD" if "ma.oraimo" in url else "XAF"))
    orig_price = offers.get("price")

    desc_box = soup.select_one(".goods-desc-content, .product-detail-desc")
    desc_text, features, specs = parse_html_bullets_and_specs(str(desc_box) if desc_box else "")
    if not desc_text and ld and ld.get("description"):
        desc_text = clean_text(ld["description"], 4000)
    for pt in soup.select(".goods-points li, .goods-points p"):
        t = clean_text(pt.get_text(" ", strip=True), 400)
        if t and t not in features:
            features.append(t)

    if orig_price:
        specs["سعر المصدر الأصلي"] = f"{orig_price} {orig_currency}"
    specs["مصدر المنتج"] = url.split("?")[0]

    return {
        "id": make_live_product_id(url, sku),
        "sku": sku or make_live_product_id(url).upper(),
        "name_ar": title,
        "name_en": title,
        "brand": "Oraimo",
        "category": map_batch2_category(title, ["Chargers"], url),
        "condition": "brand_new",
        "price": 0,  # Foreign currency (MAD/XAF) -> keep hidden until Admin sets EGP price
        "original_price": None,
        "stock": 0,
        "is_active": False,
        "images": images,
        "description_ar": desc_text or title,
        "description_en": clean_text((ld or {}).get("description") or title, 4000),
        "features": features[:20],
        "specs": specs,
        "colors": [],
        "source_currency_note": f"{orig_price} {orig_currency}",
    }


def parse_shopify_product(sess: requests.Session, url: str) -> dict | None:
    parsed = urlparse(url)
    base = f"{parsed.scheme}://{parsed.netloc}"
    handle = parsed.path.rstrip("/").split("/")[-1]
    clean_url = f"{base}/products/{handle}"
    data = shopify_get_json(sess, f"{clean_url}.json")
    if not data or not data.get("product"):
        # Fallback HTML JSON
        r = fetch_with_retry(sess, url, timeout=25)
        if not r or not r.ok:
            return None
        soup = BeautifulSoup(r.text, "html.parser")
        h1 = soup.select_one("h1")
        title = clean_text(h1.get_text(" ", strip=True) if h1 else soup.title.get_text(" ", strip=True), 300)
        imgs = dedupe_urls([im.get("src") or im.get("data-src") or "" for im in soup.select(".product img, .product-gallery img")])
        return {
            "id": make_live_product_id(clean_url),
            "sku": handle.upper()[:60],
            "name_ar": title,
            "name_en": title,
            "brand": normalize_brand(title, "", [], "Generic"),
            "category": map_batch2_category(title, [], clean_url),
            "condition": "brand_new",
            "price": 0,
            "original_price": None,
            "stock": 5,
            "is_active": False,
            "images": imgs,
            "description_ar": title,
            "description_en": title,
            "features": [],
            "specs": {},
            "colors": [],
        }

    p = data["product"]
    title = clean_text(p.get("title") or handle, 350)
    variants = p.get("variants") or []
    v0 = variants[0] if variants else {}
    # Match specific ?variant= if specified
    if "variant=" in url:
        m_v = re.search(r"variant=(\d+)", url)
        if m_v:
            for v in variants:
                if str(v.get("id")) == m_v.group(1):
                    v0 = v
                    break

    try:
        price = float(v0.get("price") or 0)
    except Exception:
        price = 0
    try:
        old_p = float(v0.get("compare_at_price") or 0) or None
        if old_p and old_p <= price:
            old_p = None
    except Exception:
        old_p = None

    raw_imgs = [im.get("src") for im in (p.get("images") or []) if isinstance(im, dict) and im.get("src")]
    images = dedupe_urls(raw_imgs)
    body_html = p.get("body_html") or ""
    desc_text, features, specs = parse_html_bullets_and_specs(body_html)
    vendor = clean_text(p.get("vendor") or "", 100)
    brand = normalize_brand(title, vendor, [p.get("product_type") or ""], default_brand=vendor or "Generic")
    sku = clean_text(str(v0.get("sku") or handle.upper()), 80)

    colors = []
    for v in variants:
        vt = clean_text(str(v.get("title") or ""), 60)
        if vt and vt.lower() != "default title" and vt not in colors:
            colors.append(vt)

    in_stock = any(v.get("available", True) for v in variants) if variants else True
    return {
        "id": make_live_product_id(clean_url, sku),
        "sku": sku or make_live_product_id(clean_url).upper(),
        "name_ar": title,
        "name_en": title,
        "brand": brand,
        "category": map_batch2_category(title, [p.get("product_type") or "", *(str(p.get("tags") or "").split(","))], clean_url),
        "condition": "brand_new",
        "price": price,
        "original_price": old_p,
        "stock": 5 if in_stock else 0,
        "is_active": price > 0,
        "images": images,
        "description_ar": desc_text or title,
        "description_en": desc_text or title,
        "features": features[:25],
        "specs": specs,
        "colors": colors[:10],
    }


def parse_elshennawy_product(sess: requests.Session, url: str) -> dict | None:
    r = fetch_with_retry(sess, url, timeout=25)
    if not r or not r.ok:
        return None
    sp = BeautifulSoup(r.text, "html.parser")
    h1 = sp.select_one("#content h1") or sp.select_one("h1")
    title = clean_text(h1.get_text(" ", strip=True) if h1 else "", 350)

    main_c = sp.select_one("#content") or sp
    raw_imgs: list[str] = []
    for a in main_c.select("a.thumbnail[href*='/image/'], .thumbnails a[href*='/image/'], .additional-images a[href*='/image/'], a[data-image]"):
        raw_imgs.append(a.get("data-image") or a.get("href") or "")
    for im in main_c.select("img[src*='/image/'], img[data-src*='/image/']"):
        src = im.get("data-src") or im.get("src") or ""
        if "no_image" in src or "50x50" in src or "125x125" in src:
            continue
        raw_imgs.append(src)
    # Upgrade OpenCart cached image sizes like -500x500 -> -800x800 if matching, dedupe cleanly by filename base
    deduped = dedupe_urls([urljoin("https://www.elshennawy.com/", u) for u in raw_imgs if u and "no_image" not in u])
    seen_bases = set()
    images = []
    for u in deduped:
        b = re.sub(r"-\d+x\d+(?=\.[a-z]+$)", "", u, flags=re.I)
        if b not in seen_bases:
            seen_bases.add(b)
            images.append(u)

    price = 0.0
    old_p = None
    p_el = sp.select_one("#content .price-new, #content ul.list-unstyled li h2, #content .product-price")
    if p_el:
        m = re.search(r"(\d[\d,]*\.?\d*)", p_el.get_text(" ", strip=True).replace(",", ""))
        if m:
            price = float(m.group(1))
    old_el = sp.select_one("#content .price-old")
    if old_el:
        m2 = re.search(r"(\d[\d,]*\.?\d*)", old_el.get_text(" ", strip=True).replace(",", ""))
        if m2 and float(m2.group(1)) > price:
            old_p = float(m2.group(1))

    desc_box = sp.select_one("#tab-description")
    desc_text, features, specs = parse_html_bullets_and_specs(str(desc_box) if desc_box else "")
    for li in sp.select("#content ul.list-unstyled li"):
        t = clean_text(li.get_text(" ", strip=True), 200)
        if ":" in t:
            k, v = t.split(":", 1)
            specs.setdefault(k.strip(), v.strip())

    brand = normalize_brand(title, specs.get("الماركة") or specs.get("Brand") or "", [], "Generic")
    sku = clean_text(specs.get("الموديل") or specs.get("كود المنتج") or "", 80) or make_live_product_id(url).upper()

    return {
        "id": make_live_product_id(url, sku),
        "sku": sku,
        "name_ar": title,
        "name_en": title,
        "brand": brand,
        "category": map_batch2_category(title, [], url),
        "condition": "brand_new",
        "price": price,
        "original_price": old_p,
        "stock": 5,
        "is_active": price > 0,
        "images": images,
        "description_ar": desc_text or title,
        "description_en": desc_text or title,
        "features": features[:25],
        "specs": specs,
        "colors": [],
    }


def parse_3rafoty_product(sess: requests.Session, url: str) -> dict | None:
    r = fetch_with_retry(sess, url, timeout=25)
    if not r or not r.ok:
        return None
    sp = BeautifulSoup(r.text, "html.parser")
    sec = sp.select_one("section.htc__product__details") or sp
    h2s = [clean_text(h.get_text(" ", strip=True), 300) for h in sec.select("h2") if not h.get("class")]
    title = h2s[0] if h2s else clean_text(sp.select_one("h2.bradcaump-title").get_text(" ", strip=True) if sp.select_one("h2.bradcaump-title") else "", 300)

    raw_imgs = []
    for im in sec.select(".product-img-left img, #prod_scroll img, .product-thumbnail-grid [data-img], .zoom-image"):
        src = im.get("data-img") or im.get("href") or im.get("src") or ""
        if src and "logo" not in src.lower():
            raw_imgs.append(urljoin("https://www.3rafoty.com/", src))
    images = dedupe_urls(raw_imgs)

    price = 0.0
    old_p = None
    p_el = sec.select_one("#prodPrice")
    if p_el:
        m = re.search(r"(\d[\d,]*\.?\d*)", p_el.get_text(" ", strip=True).replace(",", ""))
        if m:
            price = float(m.group(1))
    old_el = sec.select_one(".pro__dtl__prize .old__prize, ul.pro__dtl__prize")
    if old_el:
        nums = [float(x) for x in re.findall(r"\d[\d,]*\.?\d*", old_el.get_text(" ", strip=True).replace(",", ""))]
        if not price and nums:
            price = min(nums)
        if nums and max(nums) > price:
            old_p = max(nums)

    desc_box = sec.select_one("#description, .pro__details, .product__details__tab")
    desc_text, features, specs = parse_html_bullets_and_specs(str(desc_box) if desc_box else "")
    brand = normalize_brand(title, "", [], "X-Scoot")
    return {
        "id": make_live_product_id(url),
        "sku": make_live_product_id(url).upper(),
        "name_ar": title,
        "name_en": title,
        "brand": brand,
        "category": map_batch2_category(title, [], url),
        "condition": "brand_new",
        "price": price,
        "original_price": old_p,
        "stock": 5,
        "is_active": price > 0,
        "images": images,
        "description_ar": desc_text or title,
        "description_en": title,
        "features": features[:25],
        "specs": specs,
        "colors": [],
    }


def parse_wc_product(sess: requests.Session, url: str) -> dict | None:
    parsed = urlparse(url)
    base = f"{parsed.scheme}://{parsed.netloc}"
    slug = parsed.path.rstrip("/").split("/")[-1]
    api_url = f"{base}/wp-json/wc/store/v1/products?slug={slug}"
    r = fetch_with_retry(sess, api_url, timeout=25)
    if r and r.ok:
        try:
            arr = r.json()
            if isinstance(arr, list) and arr:
                p = arr[0]
                title = clean_text(p.get("name") or slug, 350)
                prices = p.get("prices") or {}
                minor = int(prices.get("currency_minor_unit") or 2)
                raw_p = prices.get("price") or prices.get("sale_price") or "0"
                raw_old = prices.get("regular_price") or "0"
                price = round(float(raw_p) / (10 ** minor), 2)
                old_p = round(float(raw_old) / (10 ** minor), 2)
                if old_p <= price:
                    old_p = None
                images = dedupe_urls([im.get("src") for im in (p.get("images") or []) if isinstance(im, dict) and im.get("src")])
                desc_html = "\n".join(filter(None, [p.get("short_description") or "", p.get("description") or ""]))
                desc_text, features, specs = parse_html_bullets_and_specs(desc_html)
                for attr in p.get("attributes") or []:
                    k = clean_text(attr.get("name") or "", 80)
                    v = ", ".join(clean_text(t.get("name") or "", 80) for t in (attr.get("terms") or []) if t.get("name"))
                    if k and v:
                        specs[k] = v
                cats = [clean_text(c.get("name") or "", 80) for c in (p.get("categories") or []) if c.get("name")]
                brand = normalize_brand(title, specs.get("Brand") or specs.get("الماركة") or "", cats, "Generic")
                sku = clean_text(str(p.get("sku") or slug.upper()), 80)
                return {
                    "id": make_live_product_id(url, sku),
                    "sku": sku,
                    "name_ar": title,
                    "name_en": title,
                    "brand": brand,
                    "category": map_batch2_category(title, cats, url),
                    "condition": "brand_new",
                    "price": price,
                    "original_price": old_p,
                    "stock": 5 if p.get("is_in_stock", True) else 0,
                    "is_active": price > 0,
                    "images": images,
                    "description_ar": desc_text or title,
                    "description_en": desc_text or title,
                    "features": features[:25],
                    "specs": specs,
                    "colors": [],
                }
        except Exception:
            pass
    return None


def parse_magento_product(sess: requests.Session, url: str) -> dict | None:
    clean_u = url.split("?")[0]
    r = fetch_with_retry(sess, clean_u, timeout=25)
    if not r or not r.ok:
        return None
    idx_main = r.text.find("<main")
    end_main = r.text.find("</main>", idx_main) + 7 if idx_main != -1 else -1
    html_slice = r.text[idx_main:end_main] if (idx_main != -1 and end_main > idx_main) else r.text
    sp = BeautifulSoup(html_slice, "html.parser")
    h1 = sp.select_one("h1.page-title, h1")
    title = clean_text(h1.get_text(" ", strip=True) if h1 else "", 350)

    # Gallery JSON or media URLs
    raw_imgs: list[str] = []
    m_gal = re.search(r'"mage/gallery/gallery"\s*:\s*\{.*?"data"\s*:\s*(\[.*?\])', html_slice, re.S)
    if m_gal:
        try:
            gal = json.loads(m_gal.group(1))
            for item in gal:
                u = item.get("full") or item.get("img")
                if u:
                    raw_imgs.append(u)
        except Exception:
            pass

    if not raw_imgs:
        # Raneen / Hyva media extraction: zero-backtrack domain prefix, deduplicate by asset hash & prefer 700x700
        dom = urlparse(clean_u).netloc
        pat = re.compile(
            r'https?:\\?/\\?/(?:www\.)?' + re.escape(dom.replace("www.", "")) +
            r'\\?/media\\?/catalog\\?/product\\?/[^"\'\s<>\\]+\.(?:jpe?g|png|webp|avif)(?:\?[^"\'\s<>\\]*)?',
            re.I,
        )
        candidates = [html_lib.unescape(u.replace("\\/", "/")) for u in pat.findall(r.text)]
        by_path = {}
        for cu in candidates:
            low_cu = cu.lower()
            if "height=80" in low_cu or "width=80" in low_cu or "height=265" in low_cu or "placeholder" in low_cu:
                continue
            base_p = cu.split("?")[0]
            if base_p not in by_path or "height=700" in low_cu:
                by_path[base_p] = cu
        raw_imgs = list(by_path.values())

    images = dedupe_urls(raw_imgs)

    price = 0.0
    m_p = re.search(r'data-price-amount="([\d.]+)"', r.text) or re.search(r'"price"\s*:\s*"?([\d.]+)"?', r.text)
    if m_p:
        price = float(m_p.group(1))

    desc_box = sp.select_one(".product.attribute.description .value, #description, .product.info.detailed .description")
    desc_text, features, specs = parse_html_bullets_and_specs(str(desc_box) if desc_box else "")
    for tr in sp.select("#product-attribute-specs-table tr"):
        th, td = tr.select_one("th"), tr.select_one("td")
        if th and td:
            k, v = clean_text(th.get_text(" ", strip=True), 80), clean_text(td.get_text(" ", strip=True), 200)
            if k and v:
                specs[k] = v

    brand = normalize_brand(title, specs.get("الماركة") or specs.get("Brand") or "", [], "Generic")
    sku_el = sp.select_one('[itemprop="sku"]')
    sku = clean_text(sku_el.get_text(strip=True) if sku_el else urlparse(clean_u).path.rstrip("/").split("/")[-1], 80)

    return {
        "id": make_live_product_id(clean_u, sku),
        "sku": sku,
        "name_ar": title,
        "name_en": title,
        "brand": brand,
        "category": map_batch2_category(title, [], clean_u),
        "condition": "brand_new",
        "price": price,
        "original_price": None,
        "stock": 5,
        "is_active": price > 0,
        "images": images,
        "description_ar": desc_text or title,
        "description_en": desc_text or title,
        "features": features[:25],
        "specs": specs,
        "colors": [],
    }


def lookup_shopify_from_batch3_cache(url: str) -> dict | None:
    parsed = urlparse(url)
    dom = parsed.netloc.lower()
    handle = unquote(parsed.path.rstrip("/").split("/")[-1]).lower()
    site_map = {
        "targetstoreg.com": "targetstoreg",
        "kimostore.net": "kimostore",
        "vontx.com": "vontx",
        "juomla.net": "juomla",
        "three-egypt.com": "three_egypt",
    }
    site_key = next((v for k, v in site_map.items() if k in dom), None)
    if not site_key:
        return None
    cache_path = os.path.join(ROOT_DIR, "data", "scraped_catalog", f"{site_key}.json")
    if not os.path.exists(cache_path):
        return None

    with open(cache_path, "r", encoding="utf-8") as f:
        payload = json.load(f)
    rows = payload if isinstance(payload, list) else (payload.get("products") or [])

    for sp in rows:
        su = unquote(str(sp.get("source_url") or "")).rstrip("/").lower()
        sh = su.split("/")[-1]
        if sh == handle or handle in su:
            clean_u = f"{parsed.scheme}://{parsed.netloc}/products/{parsed.path.rstrip('/').split('/')[-1]}"
            imgs = dedupe_urls(sp.get("images") or [])
            price = float(sp.get("source_price") or 0)
            sku = clean_text(str(sp.get("sku") or handle.upper()), 80)
            old_p = sp.get("extra_data", {}).get("compare_at_price") if isinstance(sp.get("extra_data"), dict) else None
            # Honor ?variant= pricing/sku if variants were captured
            variants = sp.get("variants") or []
            colors = [clean_text(str(v.get("title") or ""), 60) for v in variants if v.get("title") and str(v.get("title")).lower() != "default title"]
            m_var = re.search(r"variant=(\d+)", url)
            if m_var:
                raw_path = os.path.join(ROOT_DIR, "data", "scraped_catalog", f"_raw_shopify_{site_key}.json")
                if os.path.exists(raw_path):
                    try:
                        with open(raw_path, "r", encoding="utf-8") as rf:
                            raw_list = json.load(rf)
                        for rp in raw_list:
                            if unquote(str(rp.get("handle") or "")).lower() == handle:
                                for rv in rp.get("variants") or []:
                                    if str(rv.get("id")) == m_var.group(1):
                                        if rv.get("price"):
                                            price = float(rv["price"])
                                        if rv.get("sku"):
                                            sku = clean_text(str(rv["sku"]), 80)
                                        if rv.get("compare_at_price"):
                                            old_p = float(rv["compare_at_price"])
                                        break
                                break
                    except Exception:
                        pass
            try:
                old_p = float(old_p) if old_p and float(old_p) > price else None
            except Exception:
                old_p = None
            return {
                "id": make_live_product_id(clean_u, sku),
                "sku": sku or make_live_product_id(clean_u).upper(),
                "name_ar": sp.get("name_ar") or sp.get("name_en") or handle,
                "name_en": sp.get("name_en") or sp.get("name_ar") or handle,
                "brand": sp.get("brand") or "Generic",
                "category": sp.get("suggested_category") or map_batch2_category(sp.get("name_ar") or "", [], clean_u),
                "condition": "brand_new",
                "price": price,
                "original_price": old_p,
                "stock": 5 if sp.get("source_in_stock", True) else 0,
                "is_active": price > 0,
                "images": imgs,
                "description_ar": sp.get("description_ar") or sp.get("name_ar") or "",
                "description_en": sp.get("description_en") or sp.get("name_en") or "",
                "features": (sp.get("features") or [])[:25],
                "specs": sp.get("specs") or {},
                "colors": colors[:10],
            }
    return None


def parse_gelius_product(sess: requests.Session, url: str) -> dict | None:
    clean_u = url.split("?")[0]
    r = fetch_with_retry(sess, clean_u, timeout=25)
    if not r or not r.ok:
        return None
    src = None
    idx = r.text.find("window.__INITIAL_STATE__")
    if idx != -1:
        eq = r.text.find("{", idx)
        if eq != -1:
            try:
                state, _ = json.JSONDecoder().raw_decode(r.text, eq)
                for q in state.get("queryState", {}).get("initialState", {}).get("queries", []):
                    cand = ((q.get("state") or {}).get("data") or {}).get("source")
                    if isinstance(cand, dict) and cand.get("slug") and cand.get("media"):
                        src = cand
                        break
            except Exception:
                src = None

    sp = BeautifulSoup(r.text, "html.parser")
    if src:
        title = clean_text(src.get("nameEn") or src.get("name") or "", 350)
        sku = clean_text(str(src.get("code") or src.get("qrCode") or ""), 80) or make_live_product_id(clean_u).upper()
        brand_val = (src.get("brand") or {}).get("value") if isinstance(src.get("brand"), dict) else ""
        brand = normalize_brand(title, brand_val or "", [], "XO")
        raw_imgs = [
            "https://media.gelius.ua/" + str(m.get("value")).lstrip("/")
            for m in (src.get("media") or [])
            if isinstance(m, dict) and m.get("value")
        ]
        if not raw_imgs and src.get("baseImage"):
            raw_imgs = ["https://media.gelius.ua/" + str(src["baseImage"]).lstrip("/")]
        images = dedupe_urls(raw_imgs)
        desc_text, features, specs = parse_html_bullets_and_specs(src.get("descriptionHtml") or "")
        if not desc_text:
            desc_text = clean_text(src.get("description") or title, 4000)
        for prop in src.get("properties") or []:
            k = clean_text(str(prop.get("name") or ""), 80)
            v = clean_text(str(prop.get("value") or ""), 200)
            if k and v:
                specs[k] = v
        uah_price = src.get("rrcPrice")
        if uah_price:
            specs["سعر المصدر الأصلي"] = f"{uah_price} UAH"
        specs["مصدر المنتج"] = clean_u
        return {
            "id": make_live_product_id(clean_u, sku),
            "sku": sku,
            "name_ar": title,
            "name_en": title,
            "brand": brand,
            "category": map_batch2_category(title, [], clean_u),
            "condition": "brand_new",
            "price": 0,  # Foreign currency (UAH) -> hidden until Admin sets EGP price
            "original_price": None,
            "stock": 5 if (src.get("rest") or 0) > 0 else 0,
            "is_active": False,
            "images": images,
            "description_ar": desc_text or title,
            "description_en": desc_text or title,
            "features": features[:25],
            "specs": specs,
            "colors": [specs["Color"]] if specs.get("Color") else [],
            "source_currency_note": f"{uah_price} UAH" if uah_price else "UAH",
        }

    h1 = sp.select_one("h1")
    title = clean_text(h1.get_text(" ", strip=True) if h1 else "", 300)
    if not title:
        return None
    return {
        "id": make_live_product_id(clean_u),
        "sku": make_live_product_id(clean_u).upper(),
        "name_ar": title,
        "name_en": title,
        "brand": normalize_brand(title, "", [], "XO"),
        "category": map_batch2_category(title, [], clean_u),
        "condition": "brand_new",
        "price": 0,
        "original_price": None,
        "stock": 5,
        "is_active": False,
        "images": [],
        "description_ar": title,
        "description_en": title,
        "features": [],
        "specs": {"مصدر المنتج": clean_u},
        "colors": [],
    }


def main():
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--skip-shopify", action="store_true", help="Skip live Shopify network calls (use Batch 3 cache if present)")
    args = ap.parse_args()

    sess = requests.Session()
    sess.headers.update(HEADERS)
    out = []
    failed = []

    for u in DIRECT_PRODUCT_URLS:
        dom = urlparse(u).netloc.lower()
        print(f"Fetching: {u[:85]}")
        item = None
        if "oraimo.com" in dom:
            item = parse_oraimo_product(sess, u)
        elif any(d in dom for d in ("targetstoreg.com", "kimostore.net", "vontx.com", "juomla.net", "three-egypt.com")):
            item = lookup_shopify_from_batch3_cache(u)
            if item:
                print("    (loaded from Batch 3 cache)")
            elif not args.skip_shopify:
                time.sleep(2.5)
                item = parse_shopify_product(sess, u)
            else:
                failed.append({"url": u, "reason": "skipped_shopify_waiting_cache"})
                continue
        elif "elshennawy.com" in dom:
            item = parse_elshennawy_product(sess, u)
        elif "3rafoty.com" in dom:
            item = parse_3rafoty_product(sess, u)
        elif any(d in dom for d in ("hardwaremarket.net", "makerselectronics.com")):
            item = parse_wc_product(sess, u)
        elif any(d in dom for d in ("handasia.net", "raneen.com")):
            item = parse_magento_product(sess, u)
        elif "gelius.ua" in dom:
            item = parse_gelius_product(sess, u)

        if item and item.get("name_ar"):
            out.append(item)
            print(f"  -> OK: {item['id']} | {item['name_ar'][:45]} | price={item['price']} | active={item['is_active']} | imgs={len(item['images'])}")
        else:
            failed.append({"url": u, "reason": "empty_or_failed"})
            print(f"  -> FAILED: {u}")

    os.makedirs(os.path.join(ROOT_DIR, "data", "scraped_catalog"), exist_ok=True)
    out_path = os.path.join(ROOT_DIR, "data", "scraped_catalog", "_direct_part_a.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump({"products": out, "failed": failed}, f, ensure_ascii=False, indent=2)
    print(f"\nSaved {len(out)} direct products (failed: {len(failed)}) to {out_path}")


if __name__ == "__main__":
    main()
