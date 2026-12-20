#!/usr/bin/env python3
"""
Multi-site supplier catalog scraper for JOE Store staging (`scraped_products`).
Scrapes full product details, ALL gallery images, categories, brands, features,
specifications, and variants from:
  1. https://www.hainoteko.com/
  2. https://elmaktabatech.com/
  3. https://www.anker.com/
  4. https://eg.oraimo.com/
  5. https://zoka.co/collections/sounds

Never touches live `products` table; outputs structured JSON to `data/scraped_catalog/`.
"""

import argparse
import hashlib
import html
import json
import os
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import urljoin, urlparse, unquote

import requests
from bs4 import BeautifulSoup

# Ensure UTF-8 output on Windows consoles
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "scraped_catalog")

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,application/json,*/*;q=0.8",
    "Accept-Language": "ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7",
}

KNOWN_BRANDS = [
    "Haino Teko", "HainoTeko", "Soundcore", "AnkerWork", "AnkerMake", "Anker", "eufy", "Nebula",
    "Oraimo", "Baseus", "Joyroom", "JBL", "Sony", "Samsung", "Apple", "Xiaomi", "Redmi",
    "Mibro", "Kieslect", "Kospet", "QCY", "Yesido", "Hoco", "Ugreen", "Acer", "Lenovo",
    "itel", "Blisbond", "Porodo", "Green Lion", "WiWU", "Aukey", "Belkin", "Spigen",
    "Riversong", "Haylou", "Amazfit", "Huawei", "Honor", "Skullcandy", "Bose", "Beats",
    "Marshall", "Sennheiser", "Edifier", "Logitech", "Razer", "HyperX", "Earldom", "LDNIO",
    "W&O", "Telzeal", "Recci", "Celebrat", "SODO", "Borofone", "Remax", "X-Inova"
]


def make_id(site: str, key: str) -> str:
    slug = re.sub(r"[^a-z0-9-]+", "-", key.lower()).strip("-")
    h = hashlib.sha256(key.encode("utf-8")).hexdigest()[:10]
    if len(slug) > 70:
        slug = slug[:70].strip("-")
    return f"scr-{site}-{slug}-{h}" if slug else f"scr-{site}-{h}"


def clean_text(raw: str, max_len: int = 8000) -> str:
    if not raw:
        return ""
    txt = html.unescape(str(raw))
    txt = re.sub(r"<[^>]+>", " ", txt)
    txt = re.sub(r"[ \t\r\f\v]+", " ", txt)
    txt = re.sub(r"\n{3,}", "\n\n", txt)
    return txt.strip()[:max_len]


def dedupe_urls(urls: list[str]) -> list[str]:
    seen = set()
    out = []
    for u in urls:
        if not u or not isinstance(u, str):
            continue
        u = u.strip()
        if u.startswith("//"):
            u = "https:" + u
        if not re.match(r"^https?://", u, re.I):
            continue
        if any(bad in u.lower() for bad in ["placeholder", "blank.gif", "loading", "1x1.", "favicon", "discount.png", "logo_final", "icon-play", "icon-pause", "cdn-static.oraimo.com/img/"]):
            continue
        if re.search(r"\.svg(?:\?.*)?$", u, re.I):
            continue
        if u not in seen:
            seen.add(u)
            out.append(u)
    return out


def detect_brand(title: str, explicit_brand: str = "", categories: list[str] | None = None, default_brand: str = "Generic") -> str:
    if explicit_brand and explicit_brand.strip().lower() not in ("", "none", "generic", "unknown", "zoka", "elmaktabatech"):
        b = explicit_brand.strip()
        if b.lower() == "hainoteko":
            return "Haino Teko"
        if b.lower() == "anker":
            return "Anker"
        if b.lower() == "soundcore":
            return "Soundcore"
        if b.lower() == "oraimo":
            return "Oraimo"
        return b
    haystack = " ".join([title or "", explicit_brand or "", " ".join(categories or [])])
    lower = haystack.lower()
    for brand in KNOWN_BRANDS:
        if re.search(r"(?<![a-z0-9])" + re.escape(brand.lower()) + r"(?![a-z0-9])", lower):
            if brand.lower() == "hainoteko":
                return "Haino Teko"
            return brand
    return default_brand


def map_category(title: str, source_cats: list[str] | None = None, source_url: str = "") -> str:
    text = " ".join([title or "", " ".join(source_cats or []), source_url or ""]).lower()
    if any(k in text for k in ["smart watch", "smartwatch", "watch", "ساعة", "ساعات", "ساعه"]):
        if any(k in text for k in ["strap", "band", "سوار", "استيك", "أساور"]):
            return "straps_bands"
        return "smartwatches"
    if any(k in text for k in ["tasbih", "ring", "خاتم"]):
        return "smart_rings"
    if any(k in text for k in ["power bank", "powerbank", "power-bank", "باور بانك", "باوربانك", "maggo battery", "magnetic battery"]):
        return "powerbanks"
    if any(k in text for k in ["speaker", "soundbar", "سبيكر", "مكبر صوت", "مكبرات صوت", "boom 2", "motion ", "rave ", "spacebox"]):
        return "speakers"
    if any(k in text for k in ["over-ear", "over ear", "headphone", "هيدفون", "سماعة رأس", "space one", "space q45", "life q", "boompop"]):
        return "headphones"
    if any(k in text for k in ["earbud", "earphone", "tws", "ows", "open-ear", "neckband", "airpod", "هيدسيت", "ايربود", "سماعة", "سماعات", "liberty", "spacebuds", "freepods", "p30i", "r50i", "c30i", "a30i"]):
        return "headsets"
    if any(k in text for k in ["car charger", "شاحن سيارة", "شواحن سيارات", "car-charger"]):
        return "car_chargers"
    if any(k in text for k in ["wireless charger", "wireless charging", "magsafe", "qi2", "شاحن لاسلكي", "شواحن لاسلكية"]):
        return "wireless_chargers"
    if any(k in text for k in ["power strip", "charging station", "desktop charger", "مشترك"]):
        return "desktop_chargers"
    if any(k in text for k in ["charger", "wall charger", "adapter", "شاحن", "شواحن", "رأس شاحن", "nano ", "prime "]) and "cable" not in text:
        return "chargers"
    if any(k in text for k in ["cable", "cord", "كابل", "كابلات", "وصلة", "usb-c to", "lightning"]):
        return "cables"
    if any(k in text for k in ["hub", "dock", "otg", "converter", "adapter", "محول", "هاب"]):
        return "adapters"
    if any(k in text for k in ["mic", "microphone", "gimbal", "tripod", "مايك", "تصوير"]):
        return "photography_mics"
    if any(k in text for k in ["holder", "stand", "mount", "حامل", "ترايبود"]):
        return "holders_stands"
    if any(k in text for k in ["screen protector", "tempered glass", "اسكرين"]):
        return "screen_protectors"
    if any(k in text for k in ["case", "cover", "كفر", "جراب"]):
        return "cases_protection"
    if any(k in text for k in ["tracker", "smarttag", "smart tag", "airtag", "find my"]):
        return "trackers"
    if any(k in text for k in ["gaming", "controller", "ألعاب"]):
        return "gaming"
    if any(k in text for k in ["vacuum", "kettle", "blender", "iron", "scale", "mifi", "router"]):
        return "accessories"
    return "accessories"


def fetch_with_retry(session: requests.Session, url: str, timeout: int = 25, retries: int = 3) -> requests.Response | None:
    for attempt in range(retries):
        try:
            r = session.get(url, timeout=timeout)
            if r.status_code == 429:
                wait = int(r.headers.get("Retry-After", 10) or 10)
                time.sleep(min(wait, 65))
                continue
            if r.status_code >= 500 and attempt < retries - 1:
                time.sleep(1.5 * (attempt + 1))
                continue
            return r
        except Exception:
            if attempt < retries - 1:
                time.sleep(1.0 * (attempt + 1))
    return None


def parse_html_bullets_and_specs(raw_html: str) -> tuple[str, list[str], dict[str, str]]:
    if not raw_html:
        return "", [], {}
    soup = BeautifulSoup(raw_html, "html.parser")
    features: list[str] = []
    specs: dict[str, str] = {}

    for tr in soup.select("table tr"):
        cells = [clean_text(c.get_text(" ", strip=True), 300) for c in tr.select("th, td")]
        cells = [c for c in cells if c]
        if len(cells) >= 2 and len(cells[0]) <= 100:
            specs[cells[0].rstrip(":：")] = " | ".join(cells[1:])

    for li in soup.select("li"):
        txt = clean_text(li.get_text(" ", strip=True), 600)
        if txt and len(txt) >= 4:
            if ":" in txt and len(txt.split(":", 1)[0]) <= 40:
                k, v = txt.split(":", 1)
                if k.strip() and v.strip():
                    specs.setdefault(k.strip(), v.strip())
            features.append(txt)

    full_text = clean_text(soup.get_text("\n", strip=True), 8000)
    for line in full_text.split("\n"):
        l = line.strip()
        if not l:
            continue
        if ":" in l and len(l.split(":", 1)[0]) <= 45:
            k, v = l.split(":", 1)
            k_clean, v_clean = k.strip(), v.strip()
            if len(k_clean) >= 2 and v_clean and not re.match(r"^https?$", k_clean, re.I):
                specs.setdefault(k_clean, v_clean[:350])
        if re.match(r"^(?:[✅🔥⚡⭐🎧🔋•●▪\-–—]|\d+[.,)])\s*", l) and len(l) >= 6:
            cleaned = re.sub(r"^(?:[✅🔥⚡⭐🎧🔋•●▪\-–—]|\d+[.,)])\s*", "", l).strip()
            if cleaned:
                features.append(cleaned[:500])

    # Deduplicate features preserving order
    seen_f = set()
    uniq_features = []
    for f in features:
        if f not in seen_f:
            seen_f.add(f)
            uniq_features.append(f)

    return full_text, uniq_features[:35], specs


# ==============================================================================
# 1. HAINO TEKO (https://www.hainoteko.com/)
# ==============================================================================
def scrape_hainoteko() -> list[dict]:
    print("\n🔍 [1/5] Scraping Haino Teko (www.hainoteko.com)...")
    s = requests.Session()
    s.headers.update(HEADERS)

    # Discover category pages -> slug mapping
    cat_pages = {
        "https://www.hainoteko.com/smart-watch-sim": "Smart Watch SIM",
        "https://www.hainoteko.com/smart-watch-bt-call": "Smart Watch BT Call",
        "https://www.hainoteko.com/smart-watch-built-in-tws": "Smart Watch Built-in TWS",
        "https://www.hainoteko.com/ows": "OWS Open-Ear Earphone",
        "https://www.hainoteko.com/headphone": "Headphones",
        "https://www.hainoteko.com/neckband-earphone": "Neckband Earphone",
        "https://www.hainoteko.com/tws": "TWS Earbuds",
        "https://www.hainoteko.com/powerbank": "Power Bank",
        "https://www.hainoteko.com/cable": "Charging Cable",
        "https://www.hainoteko.com/speaker": "Bluetooth Speaker",
        "https://www.hainoteko.com/smartglasses": "Smart Glasses",
        "https://www.hainoteko.com/gift-package": "Gift Package",
    }
    slug_to_cats: dict[str, list[str]] = {}
    for c_url, c_label in cat_pages.items():
        rc = fetch_with_retry(s, c_url, timeout=20, retries=2)
        if rc and rc.ok:
            for slug in set(re.findall(r"/product-page/([a-z0-9-]+)", rc.text)):
                slug_to_cats.setdefault(slug, []).append(c_label)

    # Fetch sitemap of all products
    r_sm = fetch_with_retry(s, "https://www.hainoteko.com/store-products-sitemap.xml", timeout=25)
    urls = re.findall(r"<loc>(https://www\.hainoteko\.com/product-page/[^<]+)</loc>", r_sm.text) if r_sm and r_sm.ok else []
    urls = list(dict.fromkeys(urls))
    print(f"   Found {len(urls)} Haino Teko product URLs.")

    def parse_one(url: str) -> dict | None:
        slug = url.rstrip("/").split("/")[-1]
        r = fetch_with_retry(s, url, timeout=25, retries=2)
        if not r or not r.ok:
            return None

        product_json = None
        wm = re.search(r'<script type="application/json" id="wix-warmup-data"[^>]*>(.*?)</script>', r.text, re.S)
        if wm:
            try:
                wdata = json.loads(wm.group(1))
                app = wdata.get("appsWarmupData", {}).get("1380b703-ce81-ff05-f115-39571d94dfcd", {})
                for val in app.values():
                    if isinstance(val, dict) and "catalog" in val and isinstance(val["catalog"], dict) and "product" in val["catalog"]:
                        product_json = val["catalog"]["product"]
                        break
            except Exception:
                pass

        ld_json = None
        for m_ld in re.findall(r'<script type="application/ld\+json"[^>]*>(.*?)</script>', r.text, re.S):
            try:
                obj = json.loads(m_ld)
                if obj.get("@type") == "Product":
                    ld_json = obj
                    break
            except Exception:
                pass

        if not product_json and not ld_json:
            return None

        name = (product_json or {}).get("name") or (ld_json or {}).get("name") or slug
        name = clean_text(name, 300)

        # ALL photos at full Wix resolution
        images: list[str] = []
        for m in (product_json or {}).get("media", []):
            if m.get("mediaType") == "PHOTO":
                tok = m.get("url") or ""
                if tok and not tok.startswith("http"):
                    images.append(f"https://static.wixstatic.com/media/{tok}")
                elif m.get("fullUrl"):
                    images.append(re.sub(r"/v1/fit/.*$", "", m["fullUrl"]))
        if not images and ld_json and isinstance(ld_json.get("image"), list):
            for im in ld_json["image"]:
                cu = im.get("contentUrl") if isinstance(im, dict) else im
                if cu:
                    images.append(re.sub(r"/v1/fit/.*$", "", str(cu)))
        if not images:
            for m in (product_json or {}).get("media", []):
                fu = m.get("thumbnailFullUrl") or m.get("fullUrl")
                if fu:
                    images.append(re.sub(r"/v1/fit/.*$", "", fu))
        images = dedupe_urls(images)

        raw_desc_html = (product_json or {}).get("description") or (ld_json or {}).get("description") or ""
        desc_text, features, specs = parse_html_bullets_and_specs(raw_desc_html)

        # Extract Haino Teko specific "Selling Point" / "Brand:" / "Type:" / "Battery life:" lines
        for sec in (product_json or {}).get("additionalInfo", []) or []:
            stitle = clean_text(sec.get("title", ""), 120)
            sdesc = clean_text(sec.get("description", ""), 1000)
            if stitle and sdesc:
                specs[stitle] = sdesc

        if desc_text:
            # Parse lines like "Battery life: 10 days" or "1, Smart Watch-BT call,"
            for line in re.split(r"[\n]|(?=\d+,)", desc_text):
                l = line.strip(" ,;")
                if not l:
                    continue
                m_num = re.match(r"^\d+[,.)]\s*(.+)$", l)
                if m_num:
                    feat = m_num.group(1).strip()
                    if feat and feat not in features:
                        features.append(feat)
                if "：" in l or ":" in l:
                    sep = "：" if "：" in l else ":"
                    k, v = l.split(sep, 1)
                    k = re.sub(r"^\d+[,.)]\s*", "", k).strip()
                    v = v.strip()
                    if 2 <= len(k) <= 45 and v and not k.lower().startswith("selling point") and not re.match(r"^https?$", k, re.I):
                        specs.setdefault(k, v[:300])

        variants = []
        for opt in (product_json or {}).get("options", []) or []:
            oname = opt.get("name") or "Option"
            for ch in opt.get("choices", []) or []:
                variants.append({
                    "title": f"{oname}: {ch.get('description') or ch.get('value') or ''}".strip(),
                    "color": ch.get("description") or ch.get("value") or "",
                    "color_hex": ch.get("value") if str(ch.get("value", "")).startswith("#") else None
                })

        raw_cats = list(dict.fromkeys(slug_to_cats.get(slug, []) + ([specs["Type"]] if "Type" in specs else [])))
        if not raw_cats:
            raw_cats = ["Haino Teko Catalog"]

        price_val = (product_json or {}).get("discountedPrice") or (product_json or {}).get("price") or None
        if price_val == 0:
            price_val = None

        return {
            "id": make_id("hainoteko", slug),
            "source_site": "hainoteko",
            "source_domain": "www.hainoteko.com",
            "source_url": url,
            "source_product_id": str((product_json or {}).get("id") or slug),
            "sku": clean_text((product_json or {}).get("sku") or slug.upper(), 120),
            "model_name": name,
            "name_ar": name,
            "name_en": name,
            "brand": "Haino Teko",
            "source_category": " / ".join(raw_cats),
            "source_categories": raw_cats,
            "suggested_category": map_category(name, raw_cats, url),
            "source_price": float(price_val) if price_val else None,
            "source_currency": str((product_json or {}).get("currency") or "USD"),
            "source_in_stock": (product_json or {}).get("isInStock", True) is not False,
            "images": images,
            "description_ar": desc_text,
            "description_en": desc_text,
            "features": features[:35],
            "specs": specs,
            "variants": variants[:30],
            "extra_data": {}
        }

    results = []
    with ThreadPoolExecutor(max_workers=10) as pool:
        futs = [pool.submit(parse_one, u) for u in urls]
        for idx, f in enumerate(as_completed(futs), 1):
            res = f.result()
            if res and res["images"]:
                results.append(res)
            if idx % 80 == 0 or idx == len(urls):
                print(f"   Haino Teko progress: {idx}/{len(urls)} (valid={len(results)})")
    return results


# ==============================================================================
# 2. ELMAKTABATECH (https://elmaktabatech.com/)
# ==============================================================================
def scrape_elmaktabatech() -> list[dict]:
    print("\n🔍 [2/5] Scraping Elmaktabatech (elmaktabatech.com)...")
    s = requests.Session()
    s.headers.update(HEADERS)

    product_urls: list[str] = []
    seen_urls = set()

    # Crawl /shop/page/1..25 until 404 or empty
    for pg in range(1, 30):
        page_url = "https://elmaktabatech.com/shop/" if pg == 1 else f"https://elmaktabatech.com/shop/page/{pg}/"
        r = fetch_with_retry(s, page_url, timeout=20, retries=2)
        if not r or r.status_code == 404:
            break
        links = re.findall(r'href="(https://elmaktabatech\.com/product/[^"#?]+/?)"', r.text)
        new_found = 0
        for lk in links:
            norm = lk.rstrip("/") + "/"
            if norm not in seen_urls:
                seen_urls.add(norm)
                product_urls.append(norm)
                new_found += 1
        if new_found == 0 and pg > 1:
            break

    print(f"   Found {len(product_urls)} Elmaktabatech product URLs.")

    def upgrade_wp_img(url: str) -> str:
        # Remove WordPress dimension suffix like -300x300.jpg or -600x600.webp if full image pattern
        return re.sub(r"-\d{2,4}x\d{2,4}(?=\.(?:jpg|jpeg|png|webp|avif)(?:\?.*)?$)", "", url, flags=re.I)

    def parse_one(url: str) -> dict | None:
        r = fetch_with_retry(s, url, timeout=25, retries=2)
        if not r or not r.ok:
            return None
        soup = BeautifulSoup(r.text, "html.parser")
        h1 = soup.select_one("h1.product_title, h1.entry-title, h1")
        title = clean_text(h1.get_text(" ", strip=True) if h1 else "", 300)
        if not title:
            return None

        # Gather ALL gallery images
        raw_imgs: list[str] = []
        for el in soup.select(".woocommerce-product-gallery__image a"):
            if el.get("href"):
                raw_imgs.append(el["href"])
        for img in soup.select(".woocommerce-product-gallery__image img, .product-images img, .woocommerce-product-gallery img"):
            for attr in ("data-large_image", "data-src", "src"):
                val = img.get(attr)
                if val and not val.startswith("data:"):
                    raw_imgs.append(upgrade_wp_img(val))
                    break

        # Deduplicate keeping exact gallery order
        images = dedupe_urls(raw_imgs)

        cats = [clean_text(a.get_text(" ", strip=True), 100) for a in soup.select(".posted_in a")]
        tags = [clean_text(a.get_text(" ", strip=True), 100) for a in soup.select(".tagged_as a")]
        cats = [c for c in cats if c]

        specs: dict[str, str] = {}
        for tr in soup.select(".woocommerce-product-attributes tr, table.shop_attributes tr"):
            th = tr.select_one("th")
            td = tr.select_one("td")
            if th and td:
                k = clean_text(th.get_text(" ", strip=True), 120)
                v = clean_text(td.get_text(" ", strip=True), 350)
                if k and v:
                    specs[k] = v

        short_el = soup.select_one(".woocommerce-product-details__short-description")
        full_el = soup.select_one("#tab-description, .woocommerce-Tabs-panel--description")
        short_text, short_feats, short_specs = parse_html_bullets_and_specs(str(short_el) if short_el else "")
        full_text, full_feats, full_specs = parse_html_bullets_and_specs(str(full_el) if full_el else "")
        for k, v in {**short_specs, **full_specs}.items():
            specs.setdefault(k, v)

        features = list(dict.fromkeys(short_feats + full_feats))[:35]
        desc_ar = "\n\n".join([x for x in [short_text, full_text] if x]).strip()

        # Brand extraction
        explicit_brand = specs.get("البراند") or specs.get("الماركة") or specs.get("Brand") or ""
        if not explicit_brand:
            for c in cats:
                if c.upper() in ("ANKER", "BASEUS", "ORAIMO", "JOYROOM", "MIBRO", "KIESLECT", "KOSPET", "QCY", "YESIDO", "ITEL", "BLISBOND", "HOCO", "JBL"):
                    explicit_brand = c
                    break
        brand = detect_brand(title, explicit_brand, cats, default_brand="Generic")

        # Price parsing
        price_val = None
        price_el = soup.select_one(".summary .price ins .woocommerce-Price-amount, .summary .price .woocommerce-Price-amount, p.price .amount")
        if price_el:
            num_txt = re.sub(r"[^\d.]", "", price_el.get_text())
            try:
                if num_txt:
                    price_val = float(num_txt)
            except ValueError:
                pass

        sku_el = soup.select_one(".sku")
        sku = clean_text(sku_el.get_text(strip=True) if sku_el else "", 100)
        if sku.lower() in ("n/a", "غير متوفر"):
            sku = ""

        in_stock = soup.select_one(".out-of-stock") is None
        slug = unquote(url.rstrip("/").split("/")[-1])

        return {
            "id": make_id("elmaktabatech", slug),
            "source_site": "elmaktabatech",
            "source_domain": "elmaktabatech.com",
            "source_url": url,
            "source_product_id": slug,
            "sku": sku or slug[:60],
            "model_name": title,
            "name_ar": title,
            "name_en": title,
            "brand": brand,
            "source_category": " / ".join(cats) if cats else "Elmaktabatech",
            "source_categories": cats,
            "suggested_category": map_category(title, cats + tags, url),
            "source_price": price_val,
            "source_currency": "EGP",
            "source_in_stock": in_stock,
            "images": images,
            "description_ar": desc_ar,
            "description_en": "",
            "features": features,
            "specs": specs,
            "variants": [],
            "extra_data": {"tags": tags[:20]}
        }

    results = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        futs = [pool.submit(parse_one, u) for u in product_urls]
        for idx, f in enumerate(as_completed(futs), 1):
            res = f.result()
            if res and res["images"]:
                results.append(res)
            if idx % 50 == 0 or idx == len(product_urls):
                print(f"   Elmaktabatech progress: {idx}/{len(product_urls)} (valid={len(results)})")
    return results


# ==============================================================================
# 3. ANKER (https://www.anker.com/)
# ==============================================================================
def scrape_anker() -> list[dict]:
    print("\n🔍 [3/5] Scraping Anker (www.anker.com)...")
    s = requests.Session()
    s.headers.update(HEADERS)

    r_sm = fetch_with_retry(s, "https://www.anker.com/server-sitemap-index-products.xml", timeout=25)
    all_urls = re.findall(r"<loc>(.*?)</loc>", r_sm.text) if r_sm and r_sm.ok else []
    urls = [u for u in all_urls if re.match(r"^https://www\.anker\.com/products/[^/]+$", u)]
    urls = list(dict.fromkeys(urls))
    print(f"   Found {len(urls)} canonical Anker product URLs.")

    promo_noise = re.compile(r"halloween|earth day|prime|checkout edm|black friday|holiday|sale|deal|newsletter|vip", re.I)

    def parse_one(url: str) -> dict | None:
        slug = url.rstrip("/").split("/")[-1]
        r = fetch_with_retry(s, url, timeout=25, retries=2)
        if not r or not r.ok:
            return None
        m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', r.text, re.S)
        if not m:
            return None
        try:
            pp = json.loads(m.group(1))["props"]["pageProps"]
        except Exception:
            return None
        p = pp.get("product")
        if not p or not isinstance(p, dict):
            return None

        title = clean_text(p.get("title") or p.get("name") or slug, 300)
        if not title:
            return None

        # ALL gallery + variant images
        raw_imgs: list[str] = []
        for im in p.get("images") or []:
            if isinstance(im, dict) and im.get("url"):
                raw_imgs.append(im["url"])
            elif isinstance(im, str):
                raw_imgs.append(im)
        for v in p.get("variants") or []:
            vim = v.get("image") or {}
            if isinstance(vim, dict) and vim.get("url"):
                raw_imgs.append(vim["url"])
        images = dedupe_urls(raw_imgs)

        desc_html = p.get("descriptionHtml") or ""
        desc_text, features, specs = parse_html_bullets_and_specs(desc_html)
        if not desc_text and p.get("description"):
            desc_text = clean_text(p.get("description"), 6000)

        # Extract metafields specs/info cleanly
        mf = pp.get("metafields") or {}
        if isinstance(mf.get("productInfos"), dict):
            for k, v in mf["productInfos"].items():
                if isinstance(v, (str, int, float)) and str(v).strip():
                    specs.setdefault(str(k), clean_text(str(v), 300))
        if isinstance(p.get("productType"), str) and p["productType"].strip():
            specs.setdefault("Product Type", p["productType"].strip())

        colls = []
        for c in (p.get("collections") or {}).get("nodes", []) or []:
            ctitle = clean_text(c.get("title") or "", 120)
            if ctitle and not promo_noise.search(ctitle):
                colls.append(ctitle)
        if p.get("productType"):
            colls.insert(0, clean_text(p["productType"], 100))
        colls = list(dict.fromkeys(colls))

        variants = []
        for v in (p.get("variants") or [])[:30]:
            v_price = (v.get("price") or {}).get("value") if isinstance(v.get("price"), dict) else None
            variants.append({
                "title": clean_text(v.get("title") or "", 150),
                "sku": clean_text(v.get("sku") or "", 100),
                "in_stock": bool(v.get("availableForSale", True)),
                "price": float(v_price) if v_price else None,
                "image": (v.get("image") or {}).get("url") if isinstance(v.get("image"), dict) else None
            })

        sku = clean_text((p.get("variants") or [{}])[0].get("sku") or slug.upper(), 100)
        price_obj = p.get("price") or {}
        price_val = price_obj.get("value") if isinstance(price_obj, dict) else None
        curr = price_obj.get("currencyCode") if isinstance(price_obj, dict) else "USD"
        brand = detect_brand(title, p.get("vendor") or "Anker", colls, default_brand="Anker")

        return {
            "id": make_id("anker", slug),
            "source_site": "anker",
            "source_domain": "www.anker.com",
            "source_url": url,
            "source_product_id": str(p.get("id") or slug),
            "sku": sku,
            "model_name": slug.upper(),
            "name_ar": title,
            "name_en": title,
            "brand": brand,
            "source_category": " / ".join(colls[:4]) if colls else (p.get("productType") or "Anker"),
            "source_categories": colls[:10],
            "suggested_category": map_category(title, colls, url),
            "source_price": float(price_val) if price_val else None,
            "source_currency": str(curr or "USD"),
            "source_in_stock": bool(p.get("availableForSale", True)),
            "images": images,
            "description_ar": desc_text,
            "description_en": desc_text,
            "features": features[:35],
            "specs": specs,
            "variants": variants,
            "extra_data": {"tags": (p.get("tags") or [])[:15]}
        }

    results = []
    with ThreadPoolExecutor(max_workers=10) as pool:
        futs = [pool.submit(parse_one, u) for u in urls]
        for idx, f in enumerate(as_completed(futs), 1):
            res = f.result()
            if res and res["images"]:
                results.append(res)
            if idx % 60 == 0 or idx == len(urls):
                print(f"   Anker progress: {idx}/{len(urls)} (valid={len(results)})")
    return results


# ==============================================================================
# 4. ORAIMO EGYPT (https://eg.oraimo.com/)
# ==============================================================================
def scrape_oraimo() -> list[dict]:
    print("\n🔍 [4/5] Scraping Oraimo Egypt (eg.oraimo.com)...")
    s = requests.Session()
    s.headers.update(HEADERS)

    home = fetch_with_retry(s, "https://eg.oraimo.com/", timeout=20)
    colls = sorted(set(re.findall(r"/collections/[a-z0-9-]+", home.text))) if home and home.ok else []

    url_to_cats: dict[str, list[str]] = {}
    if home and home.ok:
        for path in re.findall(r'href="((?:https://eg\.oraimo\.com)?/product/[^"#]+)"', home.text):
            full = urljoin("https://eg.oraimo.com", path).split("?")[0]
            url_to_cats.setdefault(full, [])

    for c_path in colls:
        c_url = urljoin("https://eg.oraimo.com", c_path)
        rc = fetch_with_retry(s, c_url, timeout=20, retries=2)
        if not rc or not rc.ok:
            continue
        soup_c = BeautifulSoup(rc.text, "html.parser")
        c_title = clean_text(soup_c.select_one("h1").get_text(" ", strip=True) if soup_c.select_one("h1") else c_path.split("/")[-1], 100)
        for path in re.findall(r'href="((?:https://eg\.oraimo\.com)?/product/[^"#]+)"', rc.text):
            full = urljoin("https://eg.oraimo.com", path).split("?")[0]
            url_to_cats.setdefault(full, []).append(c_title)

    prod_urls = sorted(url_to_cats.keys())
    print(f"   Found {len(prod_urls)} unique Oraimo Egypt product URLs across {len(colls)} collections.")

    def clean_oraimo_img(u: str) -> str:
        if not u:
            return ""
        if u.startswith("/"):
            u = "https://cdn-img.oraimo.com/" + u.lstrip("/")
        # Strip /fit-in/WxH/ to get original high-res CDN image
        u = re.sub(r"https://cdn-img\.oraimo\.com/fit-in/\d+x\d+/", "https://cdn-img.oraimo.com/", u)
        return u

    def parse_one(url: str) -> dict | None:
        r = fetch_with_retry(s, url, timeout=25, retries=2)
        if not r or not r.ok:
            return None
        soup = BeautifulSoup(r.text, "html.parser")

        ld_json = None
        for sc in soup.select('script[type="application/ld+json"]'):
            try:
                obj = json.loads(sc.string or "{}")
                if obj.get("@type") == "Product":
                    ld_json = obj
                    break
            except Exception:
                pass

        h1 = soup.select_one("h1")
        title = clean_text(h1.get_text(" ", strip=True) if h1 else (ld_json or {}).get("name") or "", 300)
        if not title:
            return None

        # Parse var PRODUCTS = [...]
        products_var = []
        m_p = re.search(r"var\s+PRODUCTS\s*=\s*(\[.*?\]);", r.text, re.S)
        if m_p:
            try:
                products_var = json.loads(m_p.group(1))
            except Exception:
                pass

        # Collect ALL gallery images from .goods-swiper and PRODUCTS[].main_image
        raw_imgs: list[str] = []
        for img in soup.select(".goods-swiper img"):
            src = img.get("data-src") or img.get("src") or ""
            if src:
                raw_imgs.append(clean_oraimo_img(src))
        for pv in products_var:
            mi = pv.get("main_image")
            if mi:
                raw_imgs.append(clean_oraimo_img(mi if mi.startswith("http") else f"https://cdn-img.oraimo.com/{mi.lstrip('/')}"))
        if not raw_imgs and ld_json and ld_json.get("image"):
            raw_imgs.append(clean_oraimo_img(str(ld_json["image"])))

        # Feature banners in .goods-desc-content
        feature_banners = []
        for bimg in soup.select(".goods-desc-content img"):
            bsrc = bimg.get("data-src") or bimg.get("src") or ""
            if bsrc:
                clean_b = clean_oraimo_img(bsrc)
                if clean_b and clean_b not in raw_imgs:
                    feature_banners.append({"title": title, "description": "", "image_url": clean_b})
                    # If gallery only had 1 image, also enrich gallery with clean feature images
                    if len(raw_imgs) < 4:
                        raw_imgs.append(clean_b)

        images = dedupe_urls(raw_imgs)

        # Specs & features from description / detail tabs & .goods-points
        desc_container = soup.select_one(".goods-desc-content, .product-detail-desc")
        desc_text, features, specs = parse_html_bullets_and_specs(str(desc_container) if desc_container else "")
        for pt in soup.select(".goods-points li, .goods-points p"):
            pt_txt = clean_text(pt.get_text(" ", strip=True), 400)
            if pt_txt and pt_txt not in features:
                features.append(pt_txt)
        if not desc_text and ld_json and ld_json.get("description"):
            desc_text = clean_text(ld_json["description"], 4000)

        # Also check any specification ul/div outside goods-desc-content
        for ul in soup.select("ul"):
            if ul.find_parent(class_="header-nav-wrap") or ul.find_parent("header") or ul.find_parent("footer"):
                continue
            txt = clean_text(ul.get_text("\n", strip=True), 2000)
            if any(w in txt for w in ["البلوتوث", "البطارية", "Bluetooth", "Battery", "mAh", "واط", "الشحن"]):
                for line in txt.split("\n"):
                    l = line.strip()
                    if ":" in l and len(l.split(":", 1)[0]) <= 45:
                        k, v = l.split(":", 1)
                        specs.setdefault(k.strip(), v.strip())
                    elif len(l) >= 6 and l not in features:
                        features.append(l)

        # Category from GA4 dataLayer or breadcrumb or collection discovery
        cats = list(url_to_cats.get(url, []))
        m_cat = re.search(r'item_category:\s*"([^"]+)"', r.text)
        if m_cat and m_cat.group(1).strip():
            cats.insert(0, clean_text(m_cat.group(1), 100))
        cats = list(dict.fromkeys([c for c in cats if c]))

        variants = []
        price_val = None
        sku = ""
        ean = ""
        in_stock = True
        for pv in products_var:
            fp_raw = str(pv.get("final_price") or pv.get("shop_price") or "")
            fp_num = re.sub(r"[^\d.]", "", fp_raw)
            v_price = float(fp_num) if fp_num else None
            if price_val is None and v_price:
                price_val = v_price
            if not sku and pv.get("sku"):
                sku = str(pv["sku"])
            if not ean and pv.get("ean"):
                ean = str(pv["ean"])
            if pv.get("qty") == 0:
                in_stock = False
            color_attr = ""
            for a in pv.get("attribute") or []:
                if "color" in str(a.get("attribute_name", "")).lower():
                    color_attr = str(a.get("attribute_option_name") or "")
            variants.append({
                "title": color_attr or str(pv.get("sku") or ""),
                "sku": str(pv.get("sku") or ""),
                "color": color_attr,
                "price": v_price,
                "in_stock": (pv.get("qty", 1) or 0) > 0,
                "image": clean_oraimo_img(f"https://cdn-img.oraimo.com/{pv['main_image'].lstrip('/')}") if pv.get("main_image") else None
            })

        if price_val is None and ld_json:
            offers = ld_json.get("offers") or {}
            if isinstance(offers, dict) and offers.get("price"):
                try:
                    price_val = float(offers["price"])
                except Exception:
                    pass

        slug = url.rstrip("/").split("/")[-1]
        return {
            "id": make_id("oraimo", slug),
            "source_site": "oraimo",
            "source_domain": "eg.oraimo.com",
            "source_url": url,
            "source_product_id": sku or slug,
            "sku": sku or slug.upper()[:80],
            "model_name": sku or title,
            "name_ar": title,
            "name_en": slug.replace("-", " ").title(),
            "brand": "Oraimo",
            "source_category": " / ".join(cats) if cats else "Oraimo Egypt",
            "source_categories": cats,
            "suggested_category": map_category(title + " " + slug, cats, url),
            "source_price": price_val,
            "source_currency": "EGP",
            "source_in_stock": in_stock,
            "images": images,
            "description_ar": desc_text,
            "description_en": "",
            "features": list(dict.fromkeys(features))[:35],
            "specs": specs,
            "variants": variants[:25],
            "extra_data": {"feature_banners": feature_banners[:10], "ean": ean}
        }

    results = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        futs = [pool.submit(parse_one, u) for u in prod_urls]
        for idx, f in enumerate(as_completed(futs), 1):
            res = f.result()
            if res and res["images"]:
                results.append(res)
            if idx % 30 == 0 or idx == len(prod_urls):
                print(f"   Oraimo progress: {idx}/{len(prod_urls)} (valid={len(results)})")
    return results


# ==============================================================================
# 5. ZOKA SOUNDS (https://zoka.co/collections/sounds)
# ==============================================================================
def scrape_zoka_sounds() -> list[dict]:
    print("\n🔍 [5/5] Scraping Zoka Sounds (zoka.co/collections/sounds)...")
    s = requests.Session()
    s.headers.update({
        "User-Agent": "JOEStoreCatalogSync/1.0 (+https://joestore-eg.com)",
        "Accept": "application/json"
    })

    all_products = []
    for page in range(1, 20):
        url = f"https://zoka.co/collections/sounds/products.json?limit=250&page={page}"
        raw_text = ""
        try:
            proc = subprocess.run(
                ["node", "-e", f"fetch({json.dumps(url)}).then(async r => {{ if (!r.ok) process.exit(2); process.stdout.write(await r.text()); }})"],
                capture_output=True, text=True, encoding="utf-8", timeout=25
            )
            if proc.returncode == 0 and proc.stdout:
                raw_text = proc.stdout
        except Exception:
            raw_text = ""
        if not raw_text:
            r = fetch_with_retry(s, url, timeout=25, retries=2)
            if r and r.ok:
                raw_text = r.text
        if not raw_text:
            print(f"   ⚠️ Zoka page {page} unavailable")
            break
        batch = json.loads(raw_text).get("products") or []
        if not batch:
            break
        all_products.extend(batch)
        if len(batch) < 250:
            break
        time.sleep(0.6)

    print(f"   Found {len(all_products)} products in Zoka Sounds collection.")
    results = []
    for p in all_products:
        handle = str(p.get("handle") or p.get("id") or "")
        title = clean_text(p.get("title") or "", 300)
        if not title or not handle:
            continue

        # ALL gallery images from Shopify product JSON
        images = dedupe_urls([im.get("src") for im in (p.get("images") or []) if isinstance(im, dict) and im.get("src")])
        if not images:
            continue

        desc_text, features, specs = parse_html_bullets_and_specs(p.get("body_html") or "")
        ptype = clean_text(p.get("product_type") or "Audio & Sounds", 120)
        tags = [clean_text(t, 80) for t in (p.get("tags") or []) if str(t).strip()]
        cats = list(dict.fromkeys([c for c in [ptype, "Sounds"] + tags[:4] if c]))

        brand = detect_brand(title, p.get("vendor") or "", tags, default_brand="Generic")

        variants = []
        price_val = None
        sku = ""
        in_stock = False
        for v in p.get("variants") or []:
            try:
                vp = float(v["price"]) if v.get("price") else None
            except Exception:
                vp = None
            if price_val is None and vp:
                price_val = vp
            if not sku and v.get("sku"):
                sku = str(v["sku"])
            if v.get("available"):
                in_stock = True
            variants.append({
                "title": clean_text(v.get("title") or "", 120),
                "sku": clean_text(v.get("sku") or "", 100),
                "color": clean_text(v.get("option1") or "", 80),
                "price": vp,
                "in_stock": bool(v.get("available", True))
            })

        is_arabic = bool(re.search(r"[\u0600-\u06FF]", title + desc_text))
        results.append({
            "id": make_id("zoka", handle),
            "source_site": "zoka",
            "source_domain": "zoka.co/collections/sounds",
            "source_url": f"https://zoka.co/products/{handle}",
            "source_product_id": str(p.get("id") or handle),
            "sku": sku or handle.upper()[:80],
            "model_name": title,
            "name_ar": title,
            "name_en": title,
            "brand": brand,
            "source_category": " / ".join(cats[:4]),
            "source_categories": cats,
            "suggested_category": map_category(title, cats, handle),
            "source_price": price_val,
            "source_currency": "EGP",
            "source_in_stock": in_stock,
            "images": images,
            "description_ar": desc_text if is_arabic else "",
            "description_en": desc_text,
            "features": features[:35],
            "specs": specs,
            "variants": variants[:25],
            "extra_data": {"tags": tags[:20]}
        })
    return results


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--sites", nargs="*", default=["hainoteko", "elmaktabatech", "anker", "oraimo", "zoka"])
    args = parser.parse_args()

    os.makedirs(OUT_DIR, exist_ok=True)
    runners = {
        "hainoteko": scrape_hainoteko,
        "elmaktabatech": scrape_elmaktabatech,
        "anker": scrape_anker,
        "oraimo": scrape_oraimo,
        "zoka": scrape_zoka_sounds,
    }

    summary = {}
    for site in args.sites:
        fn = runners.get(site)
        if not fn:
            continue
        t0 = time.time()
        items = fn()
        elapsed = round(time.time() - t0, 1)
        out_path = os.path.join(OUT_DIR, f"{site}.json")
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(items, f, ensure_ascii=False, indent=2)

        avg_imgs = round(sum(len(x["images"]) for x in items) / len(items), 2) if items else 0
        multi_img = sum(1 for x in items if len(x["images"]) >= 3)
        summary[site] = {
            "count": len(items),
            "avg_images": avg_imgs,
            "products_with_3plus_images": multi_img,
            "elapsed_sec": elapsed,
            "file": out_path,
        }
        print(f"✅ [{site}] Saved {len(items)} products (avg {avg_imgs} imgs/product, {multi_img} with 3+ imgs) in {elapsed}s -> {out_path}")

    summary_path = os.path.join(OUT_DIR, "summary.json")
    with open(summary_path, "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)
    print("\n📊 Scrape Summary:", json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
